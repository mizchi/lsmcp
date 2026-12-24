import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");

// Stands in for other languages, which need their own server: the default
// patterns do not contain .cts
describe("index of configured files", () => {
  let root: string;
  let client: Client;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-files-"));
    await mkdir(join(root, ".lsmcp"));
    await writeFile(join(root, "tsconfig.json"), "{}");
    await writeFile(
      join(root, ".lsmcp/config.json"),
      JSON.stringify({ preset: "typescript", files: ["**/*.cts"] }),
    );
    await writeFile(join(root, "a.cts"), "export function first() {}\n");
    await writeFile(join(root, "tool.js"), "export function script() {}\n");
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
        {
          cwd: root,
        },
      );
    git("init", "-q");
    git("add", ".");
    git("commit", "-q", "-m", "init");

    client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [LSMCP],
        cwd: root,
      }),
    );
  });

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

  it("should be created by get_project_overview", async () => {
    expect(await call("get_project_overview")).toContain("**Files:** 1");
    expect(await call("search_symbols", { name: "first" })).toContain("a.cts");
    expect(await call("search_symbols", { name: "script" })).not.toContain(
      "tool.js",
    );
  });

  it("should contain the files of all patterns, with braces or not", async () => {
    await writeFile(
      join(root, ".lsmcp/config.json"),
      JSON.stringify({
        preset: "typescript",
        files: ["**/*.{ts,cts}", "**/*.js"],
      }),
    );
    expect(await call("search_symbols", { name: "first" })).toContain("a.cts");
    expect(await call("search_symbols", { name: "script" })).toContain(
      "tool.js",
    );
  });

  it("should contain the files given on the command line when the configuration lists none", async () => {
    await writeFile(
      join(root, ".lsmcp/config.json"),
      JSON.stringify({ files: [] }),
    );
    await client.close();
    client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [LSMCP, "-p", "typescript", "--files", "**/*.cts"],
        cwd: root,
      }),
    );
    expect(await call("search_symbols", { name: "first" })).toContain("a.cts");
  });

  it("should follow changed and new files", async () => {
    expect(await call("search_symbols", { name: "first" })).toContain("a.cts");
    await writeFile(join(root, "a.cts"), "export function second() {}\n");
    await writeFile(join(root, "b.cts"), "export function third() {}\n");
    await writeFile(join(root, "new.js"), "export function script() {}\n");
    expect(await call("search_symbols", { name: "second" })).toContain("a.cts");
    expect(await call("search_symbols", { name: "third" })).toContain("b.cts");
    expect(await call("search_symbols", { name: "script" })).not.toContain(
      "new.js",
    );
  });
});
