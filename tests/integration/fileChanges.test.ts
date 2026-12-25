import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

const SERVER_PATH = join(import.meta.dirname, "../../dist/lsmcp.js");

// tsgo does not watch the files itself
describe("files changed by others with tsgo", () => {
  let root: string;
  let client: Client;

  async function findReferences(): Promise<string> {
    const result = await client.callTool({
      name: "lsp_find_references",
      arguments: {
        root,
        relativePath: "a.ts",
        line: 1,
        symbolName: "value",
      },
    });
    return (result.content as Array<{ text: string }>)[0].text;
  }

  beforeAll(async () => {
    // Inside the repository, so that the server finds tsgo
    root = await mkdtemp(join(import.meta.dirname, "tmp-changes-"));
    await writeFile(join(root, "tsconfig.json"), "{}");
    await writeFile(join(root, "a.ts"), "export const value = 1;\n");
    await writeFile(
      join(root, "b.ts"),
      'import { value } from "./a";\nvalue;\n',
    );
    client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: "node",
        args: [SERVER_PATH, "-p", "tsgo"],
        cwd: root,
      }),
    );
  });

  afterAll(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });

  it("finds the references where they are now", async () => {
    expect(await findReferences()).toContain("b.ts:2:1");

    const use = 'import { value } from "./a";\nvalue;\n';
    await writeFile(join(root, "b.ts"), `// changed\n${use}`);
    await writeFile(join(root, "c.ts"), use);
    const text = await findReferences();
    expect(text).toContain("b.ts:3:1");
    expect(text).not.toContain("b.ts:2:1\n");
    expect(text).toContain("c.ts:2:1");

    await rm(join(root, "c.ts"));
    expect(await findReferences()).not.toContain("c.ts");
  });
});
