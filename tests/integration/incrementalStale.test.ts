import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");
const NONE = "No symbols found";

describe("incremental update of the index", () => {
  let root: string;
  let client: Client;

  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      { cwd: root },
    );

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-stale-"));
    await writeFile(join(root, "tsconfig.json"), "{}");
    await writeFile(join(root, "a.ts"), "export function first() {}\n");
    await writeFile(join(root, "日本語.ts"), "export function before() {}\n");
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
    expect(await search("first")).toContain("a.ts");
  });

  afterEach(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });

  async function search(name: string): Promise<string> {
    const result = await client.callTool({
      name: "search_symbols",
      arguments: { root, name },
    });
    return (result.content as Array<{ text: string }>)[0].text;
  }

  it("should drop the symbols of a file that has none any more", async () => {
    await writeFile(join(root, "a.ts"), "");
    expect(await search("first")).toContain(NONE);
  });

  it("should drop the old path of a renamed file", async () => {
    git("mv", "a.ts", "b.ts");
    const staged = await search("first");
    expect(staged).toContain("b.ts");
    expect(staged).not.toContain("a.ts");

    git("mv", "b.ts", "c.ts");
    git("commit", "-q", "-m", "rename");
    const committed = await search("first");
    expect(committed).toContain("c.ts");
    expect(committed).not.toContain("b.ts");
  });

  it("should follow changes that are undone", async () => {
    await writeFile(join(root, "a.ts"), "export function second() {}\n");
    await writeFile(join(root, "new.ts"), "export function added() {}\n");
    expect(await search("second")).toContain("a.ts");
    expect(await search("added")).toContain("new.ts");

    git("checkout", "-q", "a.ts");
    await rm(join(root, "new.ts"));
    expect(await search("second")).toContain(NONE);
    expect(await search("first")).toContain("a.ts");
    expect(await search("added")).toContain(NONE);
  });

  it("should update files with non-ASCII names", async () => {
    await writeFile(join(root, "日本語.ts"), "export function after() {}\n");
    await writeFile(join(root, "追加.ts"), "export function added() {}\n");
    expect(await search("after")).toContain("日本語.ts");
    expect(await search("before")).toContain(NONE);
    expect(await search("added")).toContain("追加.ts");
  });
});
