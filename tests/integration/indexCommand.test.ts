import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");

describe("lsmcp index", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-index-"));
    await mkdir(join(root, "src"));
    await mkdir(join(root, ".lsmcp"));
    await writeFile(join(root, "tsconfig.json"), "{}");
    await configure("src/**/*.ts");
    await write("kept", "alpha");
    await write("changed", "beta");
    await write("deleted", "gamma");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  function configure(files: string) {
    return writeFile(
      join(root, ".lsmcp/config.json"),
      JSON.stringify({ preset: "typescript", files: [files] }),
    );
  }

  /** Write src/<file>.ts with one function for each name */
  function write(file: string, ...names: string[]) {
    const code = names.map((name) => `export function ${name}() {}\n`);
    return writeFile(join(root, `src/${file}.ts`), code.join(""));
  }

  async function lsmcp(...args: string[]): Promise<string> {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [LSMCP, ...args],
      { cwd: root },
    );
    return stdout;
  }

  it("should pick up changes when other files are unchanged", async () => {
    const first = await lsmcp("index");
    expect(first).toContain("Total files: 3");
    expect(first).toContain("Total symbols: 3");

    await write("changed", "beta", "delta");
    await write("added", "epsilon");
    await rm(join(root, "src/deleted.ts"));

    const second = await lsmcp("index");
    expect(second).toContain("Detected 2 files to update, 1 files to remove");
    expect(second).toContain("Total files: 3");
    expect(second).toContain("Total symbols: 4");
    expect(second).not.toContain("had errors");

    // The deleted file has left the cache too
    const third = await lsmcp("index");
    expect(third).toContain("Index is up to date");
    expect(third).toContain("Total symbols: 4");
  });

  it("should forget files that no longer match, also with --full", async () => {
    await lsmcp("index");
    await configure("src/kept.ts");
    expect(await lsmcp("index", "--full")).toContain("Total files: 1");
    expect(await lsmcp("index")).toContain("Found 1 files in cache");
  });

  it("should not index files that match ignorePatterns", async () => {
    expect(await lsmcp("index")).toContain("Total files: 3");
    await writeFile(
      join(root, ".lsmcp/config.json"),
      JSON.stringify({
        preset: "typescript",
        files: ["src/**/*.ts"],
        ignorePatterns: ["src/{changed,deleted}.ts"],
      }),
    );
    const result = await lsmcp("index");
    expect(result).toContain("Removed files: 2");
    expect(result).toContain("Total files: 1");
  });

  it("should empty the cache when no file matches", async () => {
    expect(await lsmcp("index")).toContain("Total symbols: 3");
    await configure("none/*.ts");
    expect(await lsmcp("index")).toContain("No files found");
    await configure("src/**/*.ts");
    expect(await lsmcp("index")).toContain("No existing cache found");
  });

  it("should fail when the cache cannot be opened", async () => {
    await mkdir(join(root, ".lsmcp/cache/symbols.db"), { recursive: true });
    await expect(lsmcp("index")).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("unable to open database file"),
    });
    await configure("none/*.ts");
    await expect(lsmcp("index")).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("Failed to clear the symbol cache"),
    });
  });

  it("should change nothing for an unknown preset", async () => {
    const error = {
      code: 1,
      stderr: expect.stringContaining("Unknown preset: nope"),
    };
    await writeFile(join(root, ".lsmcp/config.json"), '{"preset":"nope"}');
    await expect(lsmcp("index")).rejects.toMatchObject(error);
    await rm(join(root, ".lsmcp"), { recursive: true });
    await expect(lsmcp("init", "-p", "nope")).rejects.toMatchObject(error);
    expect((await readdir(root)).sort()).toEqual(["src", "tsconfig.json"]);
  });

  it("should index a changed file when the cache cannot be written", async () => {
    await lsmcp("index");
    const db = new DatabaseSync(join(root, ".lsmcp/cache/symbols.db"));
    db.exec(
      "CREATE TRIGGER locked BEFORE INSERT ON files BEGIN SELECT RAISE(ABORT, 'locked'); END",
    );
    db.close();
    await write("changed", "beta", "delta");

    const output = await lsmcp("index");
    expect(output).toContain("Detected 1 files to update, 0 files to remove");
    expect(output).toContain("Total symbols: 4");
    expect(output).toContain("src/changed.ts: locked");
  });

  it("should index an older version of a file that was put back", async () => {
    expect(await lsmcp("index")).toContain("Total symbols: 3");
    await write("changed", "beta", "delta");
    const earlier = new Date(Date.now() - 86_400_000);
    await utimes(join(root, "src/changed.ts"), earlier, earlier);
    expect(await lsmcp("index")).toContain("Total symbols: 4");
  });

  it("should report the same totals from the cache", async () => {
    await writeFile(join(root, "src/constant.ts"), "export const one = 1;\n");
    await writeFile(
      join(root, "src/twice.ts"),
      "class A { run() { function x() {} } }\nclass B { run() {} }\nfunction o(a: string): void;\nfunction o(a: any) {}\n",
    );
    const totals = (output: string) => output.match(/Total .*/g);
    const first = totals(await lsmcp("index"));
    expect(first).toContain("Total files: 5");

    const second = await lsmcp("index");
    expect(second).toContain("Index is up to date");
    expect(totals(second)).toEqual(first);
  });

  it("should apply a new symbolFilter to unchanged files", async () => {
    await writeFile(
      join(root, "src/kept.ts"),
      "export const one = 1;\nexport class A { run() {} }\n",
    );
    const filter = async (symbolFilter?: object, ...args: string[]) => {
      await writeFile(
        join(root, ".lsmcp/config.json"),
        JSON.stringify({
          preset: "typescript",
          files: ["src/**/*.ts"],
          symbolFilter,
        }),
      );
      return lsmcp("index", ...args);
    };
    // A, run, beta, gamma
    expect(await filter()).toContain("Total symbols: 4");

    const less = await filter({ excludePatterns: ["beta"] });
    expect(less).toContain("Index is up to date");
    expect(less).toContain("Total symbols: 3");
    expect(await filter({ excludeKinds: [] })).toContain("Total symbols: 5");
    expect(await filter({ includeOnlyTopLevel: true })).toContain(
      "Total symbols: 3",
    );
    expect(await filter({ excludePatterns: ["beta"] }, "--full")).toContain(
      "Total symbols: 3",
    );
  });

  it("should index names that only contain a word for a temporary", async () => {
    await configure("src/names.ts");
    await write("names", "my_function", "template", "onCallback", "tmp");
    expect(await lsmcp("index")).toContain("Total symbols: 3");
  });

  it("should index functions and classes that are the value of a const", async () => {
    await configure("src/values.ts");
    await writeFile(
      join(root, "src/values.ts"),
      "export const arrow = () => 1;\nexport const named = function () {};\nexport const Made = class {};\nexport const plain = arrow();\n",
    );
    expect(await lsmcp("index")).toContain("Total symbols: 3");
    expect(await lsmcp("index")).toContain("Total symbols: 3");
  });

  it("should report a file that cannot be read", async () => {
    await symlink("missing.ts", join(root, "src/broken.ts"));
    const output = await lsmcp("index");
    expect(output).toContain("Total files: 3");
    expect(output).toContain("1 files had errors");
    expect(output).toContain("src/broken.ts: ENOENT");
  });

  it("should not fail init when the cache cannot be opened", async () => {
    await writeFile(join(root, ".lsmcp/cache"), "");
    expect(await lsmcp("init", "-p", "typescript", "--auto-index")).toContain(
      "Symbol indexing skipped",
    );
  });
});
