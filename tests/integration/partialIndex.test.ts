import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");
const NONE = "No symbols found";

describe("what the index knows of the project", () => {
  let root: string;
  let client: Client;

  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      { cwd: root },
    );

  const writeFunction = (file: string, name: string) =>
    writeFile(join(root, file), `export function ${name}() {}\n`);

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-partial-"));
    await writeFile(join(root, "tsconfig.json"), "{}");
    await writeFile(join(root, ".gitignore"), ".lsmcp\n");
    await writeFunction("a.ts", "alpha");
    await writeFunction("b.ts", "beta");
    git("init", "-q");
    git("add", ".");
    git("commit", "-q", "-m", "init");

    client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [LSMCP, "-p", "typescript"],
        cwd: root,
      }),
    );
  });

  afterEach(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });

  async function call(name: string, args: object): Promise<string> {
    const result = await client.callTool({ name, arguments: { ...args } });
    return (result.content as Array<{ text: string }>)[0].text;
  }
  const search = (name: string) => call("search_symbols", { root, name });
  const overview = (relativePath: string) =>
    call("get_symbols_overview", { relativePath });

  it("should index all files after an overview of one", async () => {
    expect(await overview("a.ts")).toContain("alpha");
    expect(await search("beta")).toContain("b.ts");
  });

  it("should count all files after an overview of one", async () => {
    await overview("a.ts");
    expect(await call("get_project_overview", { root })).toContain(
      "**Files:** 2",
    );
  });

  it("should find a commit made before an overview of another file", async () => {
    await search("alpha");
    await writeFunction("b.ts", "gamma");
    git("commit", "-q", "-am", "change");
    await overview("a.ts");
    expect(await search("gamma")).toContain("b.ts");
    expect(await search("beta")).toContain(NONE);
  });

  it("should notice that a change from before the indexing is undone", async () => {
    await writeFunction("b.ts", "draft");
    expect(await search("draft")).toContain("b.ts");
    git("checkout", "-q", "b.ts");
    expect(await search("beta")).toContain("b.ts");
    expect(await search("draft")).toContain(NONE);
  });

  it("should notice that a change shown in an overview is undone", async () => {
    await search("beta");
    await writeFunction("b.ts", "draft");
    expect(await overview("b.ts")).toContain("draft");
    git("checkout", "-q", "b.ts");
    expect(await search("beta")).toContain("b.ts");
    expect(await search("draft")).toContain(NONE);
  });

  it("should forget deleted files when no others are left", async () => {
    await overview("a.ts");
    await rm(join(root, "a.ts"));
    await rm(join(root, "b.ts"));
    expect(await call("get_project_overview", { root })).toContain(
      "**Files:** 0",
    );
    await writeFunction("a.ts", "alpha");
    await overview("a.ts");
    await rm(join(root, "a.ts"));
    expect(await search("alpha")).not.toContain("a.ts");
  });

  it("should refresh a file outside the patterns with the project", async () => {
    await mkdir(join(root, ".lsmcp"));
    await writeFile(
      join(root, ".lsmcp/config.json"),
      JSON.stringify({ preset: "typescript", files: ["a.ts"] }),
    );
    await overview("b.ts");
    await writeFunction("b.ts", "gamma");
    git("commit", "-q", "-am", "change");
    expect(await search("gamma")).toContain("b.ts");
    expect(await search("beta")).toContain(NONE);
  });

  it("should only show the symbols of the file that was asked for", async () => {
    await writeFunction("lib.a.ts", "other");
    await writeFile(join(root, "a.ts"), "");
    await search("other");
    expect(JSON.parse(await overview("a.ts"))).toEqual({ "a.ts": [] });
  });
});
