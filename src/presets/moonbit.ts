import type { Preset } from "../config/schema.ts";

/**
 * MoonBit language server adapter
 *
 * Known issues:
 * - May have slower response times for some operations
 * - Hover operations may timeout on large files
 */
export const moonbitAdapter: Preset = {
  presetId: "moonbit",
  bin: "moonbit-lsp",
  args: [],
  files: ["**/*.mbt", "**/*.mbti"],
  binFindStrategy: {
    strategies: [
      // Ships with the MoonBit toolchain; replaces the npm package, which is
      // no longer supported and crashes on current toolchains
      { type: "global", names: ["moon-lsp"], args: ["--stdio"] },
      { type: "node_modules", names: ["@moonbit/moonbit-lsp"] },
      { type: "global", names: ["moonbit-lsp"] },
    ],
  },
  disable: [
    // "get_hover", // May be slow/timeout on some files
  ],
};
