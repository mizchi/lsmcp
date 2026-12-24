import { describe, expect, it } from "vite-plus/test";
import { SymbolKind } from "vscode-languageserver-types";
import { DEFAULT_SYMBOL_FILTER } from "../../../../src/config/schema.ts";
import { shouldExcludeSymbol } from "./config.ts";

describe("shouldExcludeSymbol with the default filter", () => {
  const isExcluded = (name: string) =>
    shouldExcludeSymbol(
      { name, kind: SymbolKind.Function },
      DEFAULT_SYMBOL_FILTER,
    );

  it.each([
    "my_function",
    "__init__",
    "_private",
    "MAX_SIZE",
    "template",
    "attempt",
    "onCallback",
    "callback",
    "T",
  ])("should keep %s", (name) => {
    expect(isExcluded(name)).toBe(false);
  });

  it.each(["map() callback", 'it("a_b") callback', "_", "tmp", "temp", "x"])(
    "should exclude %s",
    (name) => {
      expect(isExcluded(name)).toBe(true);
    },
  );
});
