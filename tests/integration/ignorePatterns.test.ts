import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");

describe("ignorePatterns", () => {
  let root: string;
  let client: Client;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-ignore-"));
    await mkdir(join(root, ".lsmcp"));
    await mkdir(join(root, "generated"));
    await writeFile(join(root, "tsconfig.json"), "{}");
    await writeFile(
      join(root, ".lsmcp/config.json"),
      JSON.stringify({
        preset: "typescript",
        files: ["**/*.ts"],
        ignorePatterns: ["generated/**"],
      }),
    );
    await writeFile(join(root, "a.ts"), "export function wanted() {}\n");
    await writeFile(
      join(root, "generated/b.ts"),
      "export function unwanted() {}\n",
    );
  });

  async function start(...args: string[]) {
    client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [LSMCP, ...args],
        cwd: root,
      }),
    );
  }

  afterEach(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });

  async function call(name: string, args: object = {}): Promise<string> {
    const result = await client.callTool({
      name,
      arguments: { root, ...args },
    });
    return (result.content as Array<{ text: string }>)[0].text;
  }

  it("should apply to the index of search_symbols", async () => {
    await start();
    const found = await call("search_symbols", { name: "wanted" });
    expect(found).toContain("a.ts");
    expect(found).not.toContain("b.ts");
  });

  it("should apply to the index of get_project_overview", async () => {
    await start();
    expect(await call("get_project_overview")).toContain("**Files:** 1");
    const found = await call("search_symbols", { name: "wanted" });
    expect(found).toContain("a.ts");
    expect(found).not.toContain("b.ts");
  });

  it("should be read from the file given with --config", async () => {
    await rename(join(root, ".lsmcp/config.json"), join(root, "custom.json"));
    await mkdir(join(root, "dist"));
    await writeFile(
      join(root, "dist/c.ts"),
      "export function wantedToo() {}\n",
    );
    await start("--config", "custom.json");
    // The patterns replace the default ones, which exclude dist
    expect(await call("get_project_overview")).toContain("**Files:** 2");
    const found = await call("search_symbols", { name: "wanted" });
    expect(found).toContain("dist/c.ts");
    expect(found).not.toContain("b.ts");
  });
});
