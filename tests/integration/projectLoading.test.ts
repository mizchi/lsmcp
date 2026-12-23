import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPOSITORY = join(import.meta.dirname, "../..");

describe("typescript preset before the project is loaded", () => {
  let root: string;
  let client: Client;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-loading-"));
    await writeFile(join(root, "tsconfig.json"), "{}");
    await writeFile(join(root, "a.ts"), "export const shared = 1;\n");
    await writeFile(
      join(root, "b.ts"),
      'import { shared } from "./a";\nconsole.log(shared);\n',
    );
    const bin = join(root, "node_modules/.bin");
    await mkdir(bin, { recursive: true });
    await symlink(process.execPath, join(bin, "node"));
    await symlink(
      join(REPOSITORY, "node_modules/typescript-language-server/lib/cli.mjs"),
      join(bin, "typescript-language-server"),
    );
    client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [join(REPOSITORY, "dist/lsmcp.js"), "-p", "typescript"],
        // Without a global `tsc`, which the preset may prefer
        env: { PATH: `${bin}:/usr/bin:/bin` },
        cwd: root,
      }),
    );
  });

  afterEach(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });

  it("should delete references in files that are not open", async () => {
    const result = await client.callTool({
      name: "lsp_delete_symbol",
      arguments: { root, relativePath: "a.ts", line: 1, textTarget: "shared" },
    });
    expect((result.content as Array<{ text: string }>)[0].text).toContain(
      "b.ts",
    );
    expect(await readFile(join(root, "b.ts"), "utf-8")).not.toContain("shared");
  });
});
