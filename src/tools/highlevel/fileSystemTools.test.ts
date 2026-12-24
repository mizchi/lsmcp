import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { listDirTool } from "./fileSystemTools.ts";

describe("listDirTool", () => {
  let dir: string;
  let root: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lsmcp-list-"));
    root = join(dir, "project");
    for (const file of [
      "a.ts",
      ".env.example",
      ".github/ci.yml",
      ".git/config",
      "build/tool.ts",
      "ignored/b.ts",
      "sub/deep/c.ts",
      "sub/d.log",
      "../outside/e.ts",
    ]) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), "");
    }
    mkdirSync(join(root, "empty"));
    writeFileSync(join(root, ".gitignore"), "ignored/\n*.log\n");
    vi.spyOn(process, "cwd").mockReturnValue(root);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  const list = async (relativePath: string, recursive = false) =>
    JSON.parse(
      await listDirTool.execute({
        relativePath,
        recursive,
        maxAnswerChars: 10_000,
      }),
    );

  it("should list what git does not ignore", async () => {
    expect(await list(".")).toEqual({
      directories: [".github", "build", "empty", "sub"],
      files: [".env.example", ".gitignore", "a.ts"],
    });
  });

  it("should list all levels", async () => {
    expect(await list(".", true)).toEqual({
      directories: [".github", "build", "empty", "sub", "sub/deep"],
      files: [
        ".env.example",
        ".github/ci.yml",
        ".gitignore",
        "a.ts",
        "build/tool.ts",
        "sub/deep/c.ts",
      ],
    });
  });

  it("should give paths from the root for another directory", async () => {
    const expected = { directories: ["sub/deep"], files: [] };
    expect(await list("sub")).toEqual(expected);
    expect(await list("./sub/")).toEqual(expected);
    // It was asked for
    expect((await list("ignored")).files).toEqual(["ignored/b.ts"]);
  });

  it("should list links without following them", async () => {
    symlinkSync("..", join(root, "sub/up"));
    symlinkSync("missing", join(root, "sub/broken"));
    expect(await list("sub", true)).toEqual({
      directories: ["sub/deep", "sub/up"],
      files: ["sub/broken", "sub/deep/c.ts"],
    });
  });

  it("should tell why nothing can be listed", async () => {
    expect(await list("missing")).toEqual({
      error: "Directory not found: missing",
    });
    expect(await list("a.ts")).toEqual({ error: "Directory not found: a.ts" });
    expect(await list("../outside")).toEqual({
      error: "Outside the project root: ../outside",
    });
  });
});
