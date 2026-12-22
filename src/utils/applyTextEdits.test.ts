import { describe, expect, it } from "vitest";
import { applyTextEdits } from "./applyTextEdits.ts";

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
});
