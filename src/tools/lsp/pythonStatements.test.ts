import { describe, expect, it } from "vite-plus/test";
import { findPythonDefinition } from "./pythonStatements.ts";

/** Without the definition of the first x that is a whole name */
function removeDefinition(text: string): string | undefined {
  const start = text.search(/\bx\b/);
  const span = findPythonDefinition(text, { start, end: start + 1 });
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
    expect(removeDefinition(text)).toBe(expected);
  });

  it.each([
    "f(\n  x=1,\n)\n",
    "x, a = 1, 2\n",
    "x = a = 1\n",
    "a = x = 1\n",
    "x += 1\n",
    "x == 1\n",
    "x[0] = 1\n",
    "print(x)\n",
    "a = 1; x = 2\n",
    "def f(x): a\n",
    "from a import x\n",
  ])("should find none in %j", (text) => {
    expect(removeDefinition(text)).toBeUndefined();
  });
});
