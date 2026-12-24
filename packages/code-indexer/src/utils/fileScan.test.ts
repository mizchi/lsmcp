import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { findIndexedFiles } from "./fileScan.ts";

describe("findIndexedFiles", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "lsmcp-scan-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function write(...files: string[]) {
    for (const file of files) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), "");
    }
  }

  async function find(
    config: Parameters<typeof findIndexedFiles>[1] = {},
    directory = ".",
  ) {
    return (await findIndexedFiles(join(root, directory), config)).sort();
  }

  it("should find the files that match a pattern, once each", async () => {
    write("a.ts", "a.d.ts", "src/b.ts", "src/c.js", "other/d.ts", ".x/e.ts");
    expect(await find({ files: ["*.ts", "**/*.d.ts", "src/**/*"] })).toEqual([
      "a.d.ts",
      "a.ts",
      "src/b.ts",
      "src/c.js",
    ]);
    // Without patterns, those for TypeScript and JavaScript apply
    expect(await find({ files: [] })).toHaveLength(5);
  });

  it("should leave out what ignorePatterns match", async () => {
    write("a.ts", "out/b.ts", "src/out/c.ts", "src/d.ts", "src/d.test.ts");
    expect(
      await find({ ignorePatterns: ["**/out/**", "**/*.test.ts"] }),
    ).toEqual(["a.ts", "src/d.ts"]);
    expect(await find({ ignorePatterns: ["!src/**"] })).toEqual([
      "src/d.test.ts",
      "src/d.ts",
      "src/out/c.ts",
    ]);
  });

  it("should not follow links to directories", async () => {
    write("a/b.ts");
    symlinkSync(root, join(root, "a/loop"));
    symlinkSync("missing.ts", join(root, "broken.ts"));
    expect(await find()).toEqual(["a/b.ts", "broken.ts"]);
  });

  it("should leave out the same files as git", async () => {
    write(
      "a.ts",
      "b.ts",
      "dir.ts/x.ts",
      "gen/a.ts",
      "src/a.ts",
      "src/gen/a.ts",
      "src/keep/a.ts",
      "src/keep/b.ts",
      "src/deep/one/a.ts",
      "src/deep/two/three/a.ts",
      "src/{x,y}.ts",
      "src/x.ts",
      "src/#x.ts",
      "src/!x.ts",
      "src/x .ts",
      "nested/a.ts",
      "nested/only/a.ts",
      "nested/sub/only/a.ts",
      "lost/found/a.ts",
    );
    writeFileSync(
      join(root, ".gitignore"),
      [
        "# comment",
        "",
        "/b.ts   ",
        "dir.ts/\r",
        "gen",
        "!/gen",
        "src/keep/*",
        "!src/keep/b.ts",
        "src/deep/**/three",
        "{x,y}.ts",
        "\\#x.ts",
        "\\!x.ts",
        "lost/",
        "!lost/found/a.ts",
      ].join("\n"),
    );
    writeFileSync(join(root, "nested/.gitignore"), "/only\n!only/\n/a.ts\n");

    const withoutGit = await find();
    execFileSync("git", ["init", "-q"], { cwd: root });
    const files = execFileSync(
      "git",
      ["ls-files", "--others", "--exclude-standard", "-z", "*.ts"],
      { cwd: root, encoding: "utf-8" },
    );
    const expected = files.split("\0").filter(Boolean).sort();
    expect(expected).toContain("gen/a.ts");
    expect(withoutGit).toEqual(expected);
    expect(await find()).toEqual(expected);
  });

  it("should apply the .gitignore files above the root", async () => {
    write("package/a.ts", "package/b.gen.ts", "package/out/c.ts");
    writeFileSync(join(root, ".gitignore"), "*.gen.ts\n/package/out\n");
    // They are not those of the project when there is no repository
    expect(await find({}, "package")).toHaveLength(3);
    mkdirSync(join(root, ".git"));
    expect(await find({}, "package")).toEqual(["a.ts"]);

    // A root that is excluded was asked for
    writeFileSync(join(root, ".gitignore"), "*.gen.ts\npackage\n");
    expect(await find({}, "package")).toHaveLength(3);
  });
});
