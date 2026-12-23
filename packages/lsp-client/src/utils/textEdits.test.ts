import { describe, expect, it } from "vite-plus/test";
import { applyTextEdits } from "./textEdits.ts";

function edit(start: number, end: number, newText: string) {
  return {
    range: {
      start: { line: 0, character: start },
      end: { line: 0, character: end },
    },
    newText,
  };
}

describe("applyTextEdits", () => {
  it("keeps inserts at the same position in array order", () => {
    expect(applyTextEdits("x", [edit(0, 0, "A"), edit(0, 0, "B")])).toBe("ABx");
  });

  it("applies inserts before a replacement that starts at the same position", () => {
    expect(
      applyTextEdits("xyz", [
        edit(0, 0, "A"),
        edit(0, 1, "B"),
        edit(2, 3, "C"),
      ]),
    ).toBe("AByC");
  });

  it("clamps positions past the end of a line to that end", () => {
    expect(applyTextEdits("x", [edit(0, 10, "A")])).toBe("A");
    expect(applyTextEdits("x", [edit(10, 10, "A"), edit(10, 10, "B")])).toBe(
      "xAB",
    );
    expect(applyTextEdits("x\r\ny", [edit(10, 10, "A")])).toBe("xA\r\ny");
  });

  it("deletes the last line of a text without a final newline", () => {
    const range = {
      start: { line: 1, character: 0 },
      end: { line: 2, character: 0 },
    };
    expect(applyTextEdits("a\nb", [{ range, newText: "" }])).toBe("a\n");
  });

  it("rejects overlapping edits", () => {
    expect(() =>
      applyTextEdits("xyz", [edit(0, 2, "A"), edit(1, 3, "B")]),
    ).toThrow("Overlapping");
  });
});
