import { describe, expect, it } from "vite-plus/test";
import {
  findEndOfText,
  findSymbolPosition,
  resolveLineParameter,
} from "./position.ts";

describe("resolveLineParameter", () => {
  const lines = ["one", "two", "two"];

  it("should resolve numbers and texts", () => {
    expect(resolveLineParameter(lines, 1)).toBe(0);
    expect(resolveLineParameter(lines, 3)).toBe(2);
    expect(resolveLineParameter(lines, "tw")).toBe(1);
  });

  it("should reject lines that do not exist", () => {
    for (const line of [0, -1, 4, 1.5]) {
      expect(() => resolveLineParameter(lines, line)).toThrow(
        `Invalid line number: ${line}. The file has 3 line(s).`,
      );
    }
    expect(() => resolveLineParameter(lines, "three")).toThrow(
      'Line containing "three" not found',
    );
  });
});

describe("findSymbolPosition", () => {
  const content = "const items = 1;\nitems.map((item) => item + $item);";
  const find = (...args: [string, { line?: number; column?: number }?]) => {
    const { line, character } = findSymbolPosition(content, ...args);
    return [line, character];
  };

  it("should not take a part of a longer name", () => {
    expect(find("item")).toEqual([1, 11]);
    expect(find("item", { line: 2 })).toEqual([1, 11]);
    expect(() => find("item", { line: 1 })).toThrow(
      /^Symbol "item" not found on line 1$/,
    );
    expect(() => find("ite")).toThrow('Symbol "ite" not found');
  });

  it("should take the occurrence that is closest to the column", () => {
    expect(find("item", { line: 2, column: 0 })).toEqual([1, 11]);
    expect(find("item", { line: 2, column: 15 })).toEqual([1, 11]);
    expect(find("item", { line: 2, column: 20 })).toEqual([1, 20]);
    expect(find("item", { line: 2, column: 99 })).toEqual([1, 20]);
  });

  it("should find names that are not words", () => {
    const at = (line: string, symbol: string) =>
      findSymbolPosition(line, symbol).character;
    expect(at("this.#a = a", "#a")).toBe(5);
    expect(at("x >>= y", ">>=")).toBe(2);
    expect(at("変数名 = 変数", "変数")).toBe(6);
    expect(at("item\u0301 = item", "item")).toBe(8);
  });
});

describe("findEndOfText", () => {
  it("should prefer whole words", () => {
    expect(findEndOfText("read(1); add(2)", "ad")).toBe(4);
    expect(findEndOfText("readd(1); add(2)", "add")).toBe(13);
    expect(() => findEndOfText("read(1)", "nothing")).toThrow(
      'Text "nothing" not found on the line',
    );
  });
});
