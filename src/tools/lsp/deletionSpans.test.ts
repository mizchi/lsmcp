import { describe, expect, it } from "vite-plus/test";
import {
  fillPythonBlocks,
  findDeclaration,
  findImportOrExport,
  mergeSpans,
  type Span,
} from "./deletionSpans.ts";

function remove(text: string, span: Span | undefined): string | undefined {
  return span && text.slice(0, span.start) + text.slice(span.end);
}

/** `declared` is what the language server gives as the range */
function removeDeclaration(text: string, declared: string, name: string) {
  const start = text.indexOf(declared);
  const nameStart = start + declared.indexOf(name);
  return remove(
    text,
    findDeclaration(
      text,
      { start, end: start + declared.length },
      { start: nameStart, end: nameStart + name.length },
    ),
  );
}

function removeItem(text: string, name: string) {
  const start = text.lastIndexOf(name);
  return remove(
    text,
    findImportOrExport(text, { start, end: start + name.length }),
  );
}

describe("findDeclaration", () => {
  it.each([
    ["keywords", "a;\nexport const x = 1; // one\nb;\n", "x = 1", "a;\nb;\n"],
    [
      "documentation and decorators",
      "a;\n\n/**\n * Doc\n */\n@dec\nclass x {}\n\nb;\n",
      "class x {}",
      "a;\n\nb;\n",
    ],
    ["attributes", "/// Doc\n#[a]\npub fn x() {}\n", "pub fn x() {}", ""],
    ["CRLF", "a;\r\nlet x = 1;\r\nb;\r\n", "x = 1", "a;\r\nb;\r\n"],
    ["the first of a list", "let x = 1, y = 2;", "x = 1", "let y = 2;"],
    ["the last of a list", "let y = 2, x = 1;", "x = 1", "let y = 2;"],
    ["the name in a list", "let x, y;", "x", "let y;"],
    ["an enum member", "enum E {\n  x,\n  y,\n}\n", "x", "enum E {\n  y,\n}\n"],
    ["an open bracket before it", "// :(\nlet x = 1;\n", "x = 1", "// :(\n"],
    ["another comment", "/* a */\nlet x = 1;\n", "x = 1", "/* a */\n"],
  ])("should handle %s", (_, text, declared, expected) => {
    expect(removeDeclaration(text, declared, "x")).toBe(expected);
  });

  it.each([
    ["a name only, with more after it", "x = 1\n", "x"],
    ["a tuple", "x, y = 1, 2\n", "x"],
    ["an array pattern", "const [x, y] = f();", "x"],
    ["a parameter property", "constructor(private x: A, b: B) {}", "x: A"],
    ["the only parameter", "constructor(\n  private x: A\n) {}", "x: A"],
    ["a function in an expression", "f(function x() {});", "function x() {}"],
  ])("should refuse %s", (_, text, declared) => {
    expect(removeDeclaration(text, declared, "x")).toBeUndefined();
  });
});

describe("findImportOrExport", () => {
  it.each([
    ['import { x, y } from "a";\nb;\n', 'import { y } from "a";\nb;\n'],
    ['import { y, x } from "a";\n', 'import { y } from "a";\n'],
    ['import { type x as z, y } from "a";\n', 'import { y } from "a";\n'],
    ['import {\n  y,\n  x,\n} from "a";\n', 'import {\n  y,\n} from "a";\n'],
    ['import { x } from "a";\nb;\n', "b;\n"],
    ["b;\nexport { x };\n", "b;\n"],
    ['import type x from "a";\nb;\n', "b;\n"],
  ])("should change %j", (text, expected) => {
    expect(removeItem(text, "x")).toBe(expected);
  });

  it.each(["f(x);", "const o = { x, y };", "export default x;"])(
    "should not find one in %j",
    (text) => {
      const start = text.lastIndexOf("x");
      expect(
        findImportOrExport(text, { start, end: start + 1 }),
      ).toBeUndefined();
    },
  );
});

describe("fillPythonBlocks", () => {
  // Deletes the lines with an x
  it.each([
    ["the only statement", "class A:\n    x\nb\n", "class A:\n    pass\nb\n"],
    ["the end of the file", "class A:\n\tx", "class A:\n\tpass\n"],
    [
      "comments and empty lines",
      "if a:  # b\n    # c\n\n    x\n# d\nelse:\n    e\n",
      "if a:  # b\n    # c\n\n    pass\n# d\nelse:\n    e\n",
    ],
    [
      "several deletions in a block",
      "if a:\n    x\n\n    # c\n    x\nb\n",
      "if a:\n    pass\n\n    # c\nb\n",
    ],
    [
      "blocks in a block",
      "if a:\n  if b:\n    x\n  else:\n    x\n",
      "if a:\n  if b:\n    pass\n  else:\n    pass\n",
    ],
    [
      "a header of several lines",
      "def a(b,\n      c):\n  x\n",
      "def a(b,\n      c):\n  pass\n",
    ],
    ["text like a header", "if a:\n  'b: # c'\n  x\n", "if a:\n  'b: # c'\n"],
    ["CRLF", "if a:\r\n  x\r\nb\r\n", "if a:\r\n  pass\r\nb\r\n"],
    ["a statement before it", "if a:\n  b\n  x\n", "if a:\n  b\n"],
    ["a statement after it", "if a:\n  x\n  b\n", "if a:\n  b\n"],
    ["a docstring", 'if a:\n  """b:"""\n  x\n', 'if a:\n  """b:"""\n'],
    ["no block", "a\nx\n", "a\n"],
  ])("should handle %s", (_, text, expected) => {
    const spans = [...text.matchAll(/^[ \t]*x\r?(?:\n|$)/gm)].map((match) => ({
      start: match.index,
      end: match.index + match[0].length,
    }));
    const texts = fillPythonBlocks(text, spans);
    let changed = text;
    for (const [i, { start, end }] of [...spans.entries()].reverse()) {
      changed = changed.slice(0, start) + texts[i] + changed.slice(end);
    }
    expect(changed).toBe(expected);
  });
});

describe("mergeSpans", () => {
  it("should sort and join overlapping spans", () => {
    expect(
      mergeSpans([
        { start: 5, end: 9 },
        { start: 0, end: 4 },
        { start: 6, end: 7 },
      ]),
    ).toEqual([
      { start: 0, end: 4 },
      { start: 5, end: 9 },
    ]);
  });
});
