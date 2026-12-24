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
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replaceRangeTool } from "./rangeEditTools.ts";
import { replaceRegexTool } from "./regexEditTools.ts";

vi.mock("@internal/code-indexer", () => ({ scheduleIndexUpdate: vi.fn() }));

describe("tools that edit a file", () => {
  let dir: string;
  let root: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lsmcp-edit-"));
    root = join(dir, "project");
    mkdirSync(root);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const read = (path = "a.ts") => readFileSync(join(root, path), "utf-8");
  const write = (content: string, path = "a.ts") =>
    writeFileSync(join(root, path), content);

  /** Positions as [line, character] */
  const replaceRange = async (
    start: [number, number],
    end: [number, number],
    newContent: string,
    relativePath = "a.ts",
  ) =>
    JSON.parse(
      await replaceRangeTool.execute({
        root,
        relativePath,
        startLine: start[0],
        startCharacter: start[1],
        endLine: end[0],
        endCharacter: end[1],
        newContent,
        preserveIndentation: true,
      }),
    );
  const replaceRegex = async (
    regex: string,
    repl: string,
    relativePath = "a.ts",
  ) =>
    JSON.parse(
      await replaceRegexTool.execute({
        root,
        relativePath,
        regex,
        repl,
        allowMultipleOccurrences: false,
      }),
    );

  it("should not change files outside the root", async () => {
    write("const a = 1;\n", "../outside.ts");
    symlinkSync("../outside.ts", join(root, "link.ts"));
    symlinkSync("..", join(root, "up"));
    for (const path of [
      "../outside.ts",
      join(dir, "outside.ts"),
      "link.ts",
      "up/outside.ts",
    ]) {
      const error = `Outside the project root: ${path}`;
      expect(await replaceRange([1, 0], [1, 5], "let", path)).toEqual({
        success: false,
        error,
      });
      expect(await replaceRegex("const", "let", path)).toEqual({
        success: false,
        error,
      });
    }
    expect(read("../outside.ts")).toBe("const a = 1;\n");
  });

  it("should follow links that stay in the root", async () => {
    write("const a = 1;\n");
    symlinkSync("a.ts", join(root, "link.ts"));
    expect((await replaceRegex("const", "let", "link.ts")).success).toBe(true);
    expect(read()).toBe("let a = 1;\n");
  });

  it("should keep the line ends of the file", async () => {
    write("  one\r\n  two\r\n  three\r\n");
    // The end of the line comes before its \r
    expect((await replaceRange([2, 2], [2, 5], "2\n\n2.5")).success).toBe(true);
    expect(read()).toBe("  one\r\n  2\r\n\r\n  2.5\r\n  three\r\n");
    expect((await replaceRange([1, 0], [1, 6], "")).error).toContain(
      "Line has 5 characters",
    );

    await replaceRegex("three", "3\n4");
    expect(read()).toMatch(/3\r\n4\r\n$/);
  });

  it("should not double the \\r when a regex matches only the \\n", async () => {
    write("one\r\ntwo");
    expect((await replaceRegex("\\n", "\n")).error).toContain(
      "No changes made",
    );
    await replaceRegex("(one.)\\n(t)", "$1\n\n$2");
    expect(read()).toBe("one\r\n\r\ntwo");
  });

  it("should reject a range that ends before it starts", async () => {
    write("abcdef\n");
    expect((await replaceRange([1, 5], [1, 2], "-")).error).toBe(
      "Invalid end character 2. Must be >= 5.",
    );
    expect(read()).toBe("abcdef\n");
  });
});
