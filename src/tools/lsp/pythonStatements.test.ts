import { describe, expect, it } from "vite-plus/test";
import {
  fillPythonBlocks,
  findPythonDefinition,
  findPythonImport,
  isPythonTarget,
} from "./pythonStatements.ts";

/** Without what is found for the first x that is a whole name */
function remove(
  text: string,
  find: typeof findPythonDefinition,
): string | undefined {
  const start = text.search(/\bx\b/);
  const span = find(text, { start, end: start + 1 });
  return span && text.slice(0, span.start) + text.slice(span.end);
}

describe("findPythonDefinition", () => {
  it.each([
    ["an assignment", "a\nx = 3  # b\nc\n", "a\nc\n"],
    ["CRLF", "a\r\nx = 3\r\nc\r\n", "a\r\nc\r\n"],
    ["an annotation", "class A:\n  x: int\n  b\n", "class A:\n  b\n"],
    ["an annotated value", "x: dict[str, int] = {}\nb\n", "b\n"],
    [
      "an attribute",
      "def f(self):\n  self.x = 1\n  b\n",
      "def f(self):\n  b\n",
    ],
    ["a value of several lines", "x = [\n1,\n# ]\n']',\n]\nb\n", "b\n"],
    ["a continued line", "x = 1 + \\\n  2\nb\n", "b\n"],
    ["a long string", 'x = """\na = "\n"""\nb\n', "b\n"],
    [
      "the same quotes in an f-string",
      'x = f"{d["["]}" + 1\nb = 2\n',
      "b = 2\n",
    ],
    [
      "other quotes in an f-string",
      "x = rf\"{d['{']:'>{w}}{{' \\\" [\"\nb = 2\n",
      "b = 2\n",
    ],
    ["a long f-string", 'x = F"""{a["\'"]\n} \' " [ """\nb = 2\n', "b = 2\n"],
    ["a \\ before a brace", 'x = f"{a:\\}{{"\nb = 2\n', "b = 2\n"],
    [
      "strings continued after CRLF",
      "x = f'a\\\r\n[' + 'b\\\r\n['\r\nc\r\n",
      "c\r\n",
    ],
    ["a continued line before the =", "x \\\n  = 1\nb\n", "b\n"],
    ["a form feed", "if a:\n  def x():\n    b\n\f  c\n", "if a:\n\f  c\n"],
    ["a name before a string", 'x = xf"{"\nb = 2\n', "b = 2\n"],
    ["a lambda", "x = lambda y=1, z=2: y\nb\n", "b\n"],
    [
      "a decorator of several lines",
      "a\n@b(\n  1,\n)\n# c\n@d\ndef x(): e\nf\n",
      "a\nf\n",
    ],
    ["comparisons", "x = a == b <= c != d\ne\n", "e\n"],
    ["arguments", "x = f(a=1, b=2)\nc\n", "c\n"],
    ["others on the line", "x = 1; b = 2\n", "b = 2\n"],
    ["a function", "a\n@b\nasync def x(c):\n  d\n\n  e  # f\ng\n", "a\ng\n"],
    [
      "low lines in a block",
      'class x:\n  a = """\nb\n"""\n# c\n  d\ne\n',
      "e\n",
    ],
    ["a function on one line", "def x(): a; b\nc\n", "c\n"],
    ["the end of the file", "a\ndef x():\n  b", "a\n"],
  ])("should find %s", (_, text, expected) => {
    expect(remove(text, findPythonDefinition)).toBe(expected);
  });

  it.each([
    "f(\n  x=1,\n)\n",
    "x, a = 1, 2\n",
    "x = a = 1\n",
    "x = a_lambda = 1\n",
    "a = x = 1\n",
    "x += 1\n",
    "x == 1\n",
    "x[0] = 1\n",
    "print(x)\n",
    "a = 1; x = 2\n",
    "def f(x): a\n",
    "from a import x\n",
    "x.a = 1\n",
  ])("should find none in %j", (text) => {
    expect(remove(text, findPythonDefinition)).toBeUndefined();
  });
});

describe("findPythonImport", () => {
  it("should find the same for each import of a name", () => {
    for (const text of [
      "from a import x as b, x as c\n",
      "from a import b, x as c, x as d\n",
      "from a import x as b, x as c, d\n",
    ]) {
      const [first, second] = [...text.matchAll(/\bx\b/g)].map(({ index }) =>
        findPythonImport(text, { start: index, end: index + 1 }),
      );
      expect(first).toBeDefined();
      expect(second).toEqual(first);
    }
  });

  it.each([
    ["the only name", "from a import x  # b\nc\n", "c\n"],
    ["CRLF", "from a import x\r\nc\r\n", "c\r\n"],
    ["the first name", "from .a import x, b\n", "from .a import b\n"],
    ["the last name", "from a import b, x\n", "from a import b\n"],
    [
      "an alias",
      "from a import b as c, x as d, e\n",
      "from a import b as c, e\n",
    ],
    ["the only name with an alias", "from a import x as b\nc\n", "c\n"],
    ["the name after as", "from a import b as x, c\n", "from a import c\n"],
    ["the only name in parentheses", "from a import (\n  x,\n)\nb\n", "b\n"],
    [
      "a name in parentheses",
      "from a import (\n  b,\n  x,\n)\n",
      "from a import (\n  b,\n)\n",
    ],
    [
      "comments",
      "from a import (  # c, d\n  b,  # e\n  x\n)\n",
      "from a import (  # c, d\n  b,  # e\n)\n",
    ],
    [
      "a continued line",
      "from a import b, \\\n  x\nc\n",
      "from a import b\nc\n",
    ],
    [
      "a comma on the next line",
      "from a import x \\\n  , b\n",
      "from a import b\n",
    ],
    [
      "a comma in a comment",
      "from a import (\n  b, # ,\n  x)\n",
      "from a import (\n  b, # ,\n  )\n",
    ],
    [
      "a comment before the comma",
      '__all__ = ["x" # note\n, "b"]\n',
      '__all__ = ["b"]\n',
    ],
    ["a name imported twice", "from a import x as b, x as c\nd\n", "d\n"],
    [
      "a name imported twice after others",
      "from a import b, x as c, x as d\n",
      "from a import b\n",
    ],
    [
      "a name imported twice on continued lines",
      "from a import x\\\n as b, x as c\nd\n",
      "d\n",
    ],
    ["others after it", "from a import x; b\n", "b\n"],
    ["others before it", "b; from a import x\n", "b\n"],
    ["__all__", '__all__ = ["x", "b"]\n', '__all__ = ["b"]\n'],
    ["the end of __all__", "__all__ += ['b', 'x']\n", "__all__ += ['b']\n"],
    ["the only name in __all__", '__all__ = ["x"]\n', "__all__ = []\n"],
  ])("should find %s", (_, text, expected) => {
    expect(remove(text, findPythonImport)).toBe(expected);
  });

  it.each([
    "from x import a\n",
    "import x\n",
    "x()\n",
    "a = ['x', 'b']\n",
    "__all__ = ('x', 'b')\n",
    "__all__ = [*x]\n",
    '__all__ = ["""\'x\'""", \'b\']\n',
    "__all__ = ['b' 'x']\n",
    "if a: from b import x\n",
  ])("should find none in %j", (text) => {
    expect(remove(text, findPythonImport)).toBeUndefined();
  });
});

describe("isPythonTarget", () => {
  const isTarget = (text: string) => {
    const start = text.search(/\bx\b/);
    return isPythonTarget(text, { start, end: start + 1 });
  };

  it.each([
    "x, a = 1, 2\n",
    "a, *x = b\n",
    "a = x = 1\n",
    "[a, (b, x)] = c\n",
    "a, self.x = 1, 2\n",
    "a; x = 1\n",
    "a, \\\n  x \\\n  = 1, 2\n",
    "(a, # b(\n  x) = 1, 2\n",
    "a['['], x = 1, 2\n",
  ])("should be true in %j", (text) => {
    expect(isTarget(text)).toBe(true);
  });

  it.each([
    "a = x\n",
    "a = x, b\n",
    "a = x == 1\n",
    "a[x] = 1\n",
    "a(b, x).c = 1\n",
    "x.a = 1\n",
    "a: x = 1\n",
    "f(x, a=1)\n",
    "a = lambda b, x=1: b\n",
    "x += 1\n",
  ])("should be false in %j", (text) => {
    expect(isTarget(text)).toBe(false);
  });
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
    [
      "a comment after a header of several lines",
      "def a(\n    b,\n    ):  # c\n    x\n",
      "def a(\n    b,\n    ):  # c\n    pass\n",
    ],
    ["a slice", "a = b[\n  :\n  x\n]\n", "a = b[\n  :\n]\n"],
    [
      "a text before it",
      'if a:\n  """b\n  c:\n  """\n  x\n',
      'if a:\n  """b\n  c:\n  """\n',
    ],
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
