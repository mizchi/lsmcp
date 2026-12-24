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
  ])("should find a function in %j", (declaration) => {
    expect(kindOf(declaration)).toBe(SymbolKind.Function);
  });

  it("should find a class", () => {
    expect(kindOf("x = class extends A {}")).toBe(SymbolKind.Class);
  });

  it.each([
    "x",
    "x: () => void",
    "x = 1",
    "x = (1 + 2)",
    "x = (a) ? b : (c) => d",
    "x = (() => 1)()",
    "x = function () {}()",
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
