import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");

describe("lsmcp index", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-index-"));
    await mkdir(join(root, "src"));
    await mkdir(join(root, ".lsmcp"));
    await writeFile(join(root, "tsconfig.json"), "{}");
    await writeFile(
      join(root, ".lsmcp/config.json"),
      JSON.stringify({ preset: "typescript", files: ["src/**/*.ts"] }),
    );
    await write("kept", "alpha");
    await write("changed", "beta");
    await write("deleted", "gamma");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  /** Write src/<file>.ts with one function for each name */
  function write(file: string, ...names: string[]) {
    const code = names.map((name) => `export function ${name}() {}\n`);
    return writeFile(join(root, `src/${file}.ts`), code.join(""));
  }

  async function runIndex(): Promise<string> {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [LSMCP, "index"],
      { cwd: root },
    );
    return stdout;
  }

  it("should pick up changes when other files are unchanged", async () => {
    const first = await runIndex();
    expect(first).toContain("Total files: 3");
    expect(first).toContain("Total symbols: 3");

    expect(await runIndex()).toContain("Index is up to date");

    await write("changed", "beta", "delta");
    await write("added", "epsilon");
    await rm(join(root, "src/deleted.ts"));

    const second = await runIndex();
    expect(second).toContain("Detected 2 files to update, 1 files to remove");
    expect(second).toContain("Total files: 3");
    expect(second).toContain("Total symbols: 4");
    expect(second).not.toContain("had errors");

    // The deleted file has left the cache too
    const third = await runIndex();
    expect(third).toContain("Index is up to date");
    expect(third).toContain("Total symbols: 4");
  });
});
