import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");
const NONE = "No symbols found";

describe("update of the index where git cannot name the changes", () => {
  let top: string;
  let client: Client | undefined;

  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      { cwd: top },
    );
  const commit = () => {
    git("add", ".");
    git("commit", "-q", "-m", "init");
  };

  beforeEach(async () => {
    top = await mkdtemp(join(tmpdir(), "lsmcp-no-git-"));
  });

  afterEach(async () => {
    await client?.close();
    client = undefined;
    await rm(top, { recursive: true, force: true });
  });

  it.each([
    { name: "outside a repository", dir: ".", setup: async () => {} },
    {
      name: "in a repository without commits",
      dir: ".",
      setup: async () => {
        git("init", "-q");
      },
    },
    {
      name: "in a subdirectory of a repository",
      dir: "pkg",
      setup: async () => {
        git("init", "-q");
        commit();
      },
    },
    {
      name: "in a directory that the repository ignores",
      dir: "ignored",
      setup: async () => {
        await writeFile(join(top, ".gitignore"), "ignored/\n");
        git("init", "-q");
        commit();
      },
    },
  ])("should follow changes $name", async ({ dir, setup }) => {
    const root = join(top, dir);
    const search = async (name: string) => {
      const result = await client!.callTool({
        name: "search_symbols",
        arguments: { root, name },
      });
      return (result.content as Array<{ text: string }>)[0].text;
    };

    await mkdir(join(root, "node_modules/dep"), { recursive: true });
    await writeFile(join(root, "tsconfig.json"), "{}");
    await writeFile(join(root, "a.ts"), "export function first() {}\n");
    await writeFile(join(root, "b.ts"), "export function deleted() {}\n");
    await setup();

    client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [LSMCP, "-p", "typescript"],
        cwd: root,
      }),
    );
    expect(await search("first")).toContain("a.ts");

    await writeFile(join(root, "a.ts"), "export function second() {}\n");
    await writeFile(join(root, "c.ts"), "export function added() {}\n");
    await writeFile(
      join(root, "node_modules/dep/d.ts"),
      "export function dependency() {}\n",
    );
    await rm(join(root, "b.ts"));

    expect(await search("second")).toContain("a.ts");
    expect(await search("first")).toContain(NONE);
    expect(await search("added")).toContain("c.ts");
    expect(await search("deleted")).toContain(NONE);
    expect(await search("dependency")).toContain(NONE);

    // Moved away and back, a file keeps its time and size
    await rename(join(root, "c.ts"), join(root, "c.bak"));
    expect(await search("added")).toContain(NONE);
    await rename(join(root, "c.bak"), join(root, "c.ts"));
    expect(await search("added")).toContain("c.ts");
  });
});
