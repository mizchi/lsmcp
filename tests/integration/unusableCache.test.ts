import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

describe("a symbol cache that cannot be opened", () => {
  let root: string;
  let client: Client;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-unusable-cache-"));
    await mkdir(join(root, ".lsmcp/cache/symbols.db"), { recursive: true });
    await writeFile(join(root, "tsconfig.json"), "{}");
    client = new Client({ name: "test", version: "1.0.0" });
    // Without VITEST in the environment, for the cache of a real server
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [
          join(import.meta.dirname, "../../dist/lsmcp.js"),
          "-p",
          "typescript",
        ],
        cwd: root,
      }),
    );
  });

  afterEach(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });

  it("should not keep the tools from giving the current symbols", async () => {
    for (const name of ["alpha", "beta"]) {
      await writeFile(join(root, "a.ts"), `export function ${name}() {}\n`);
      const result = await client.callTool({
        name: "get_symbols_overview",
        arguments: { root, relativePath: "a.ts" },
      });
      expect((result.content as Array<{ text: string }>)[0].text).toContain(
        name,
      );
    }
  });
});
