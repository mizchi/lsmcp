import { describe, expect, it } from "vite-plus/test";
import { SymbolKind } from "vscode-languageserver-types";
import { getInitializerKind } from "./initializerKind.ts";

/** The kind of `x` in `const <declaration>` */
function kindOf(declaration: string, uri = "file:///a.ts") {
  const lines = `const ${declaration}`.split("\n");
  const end = {
    line: lines.length - 1,
    character: lines[lines.length - 1].length,
  };
  return getInitializerKind(
    uri,
    lines,
    SymbolKind.Constant,
    { start: { line: 0, character: 6 }, end },
    { start: { line: 0, character: 6 }, end: { line: 0, character: 7 } },
  );
}

describe("getInitializerKind", () => {
  it.each([
    "x = () => null",
    "x = a => a",
    "x = async a => a",
    "x = async => async",
    "x = async (a: number): Promise<void> => {}",
    "x = <T,>(a: T) => a",
    "x = <T extends () => void>(a: T): T => a",
    'x = (a = ")", b = 1 < 2, { c } = d) => a',
    "x: (a: number) => void = (a) => {}",
    'x: Record<"=", () => void>["="] = () => {}',
    "x = function () {}",
    "x = async function* named() {}",
    "x =\n  // a comment\n  (\n    a,\n  ) => {\n    a();\n  }",
    "x = (a = `a${`(`}`) => a",
    "x = (a = /\\)/, b = [/[/*]/]) => a",
    "x = (a = 4 / 2, b = 4 / 2) => a",
    "x = async /* a */ function () {}",
    "x = async /* a */ => async",
    "x = function (a = {}): { a: number } {}",
    "x = function (): { a: number } | { b: number } {}",
    "x = function () { return /}/; } // a",
    "x = (a): a is { b: () => void } => true",
  ])("should find a function in %j", (declaration) => {
    expect(kindOf(declaration)).toBe(SymbolKind.Function);
  });

  it.each([
    "x = class {}",
    "x = class A<T> extends f({}) implements B { m() {} }",
  ])("should find a class in %j", (declaration) => {
    expect(kindOf(declaration)).toBe(SymbolKind.Class);
  });

  it("should be fast with many regular expressions", () => {
    const start = performance.now();
    kindOf(`x = (a = [${"/[/*]/,".repeat(30_000)}]) => a`);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it.each([
    "x",
    "x: () => void",
    "x = 1",
    "x = (1 + 2)",
    "x = (a) ? b : (c) => d",
    "x = (() => 1)()",
    "x = function () {}()",
    "x = function () {}() || {}",
    "x = class {}.name",
    "x = new (class {})()",
    "x = <b>(text): pending</b>",
    "x = f(() => {})",
    "x = { a: () => {} }",
    "x = [() => {}]",
    "x = <T>(a)",
    "x = <App a={() => {}} />",
    "x = classes",
    "x = functions",
    'x = "() => {}"',
  ])("should keep the kind of %j", (declaration) => {
    expect(kindOf(declaration)).toBe(SymbolKind.Constant);
  });

  it("should only look at JavaScript and TypeScript", () => {
    expect(kindOf("x = () => {}", "file:///a.tsx")).toBe(SymbolKind.Function);
    expect(kindOf("x = () => {}", "file:///a.rs")).toBe(SymbolKind.Constant);
  });
});
