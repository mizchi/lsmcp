import { describe, expect, it } from "vitest";
import { moonbitAdapter } from "./moonbit.ts";

describe("moonbitAdapter", () => {
  it("prefers the moon-lsp of the toolchain over the npm package", () => {
    const [first, ...rest] = moonbitAdapter.binFindStrategy?.strategies ?? [];
    expect(first).toEqual({
      type: "global",
      names: ["moon-lsp"],
      args: ["--stdio"],
    });
    expect(rest).toContainEqual({ type: "global", names: ["moonbit-lsp"] });
  });
});
