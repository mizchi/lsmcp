import { describe, it, expect, vi, beforeEach } from "vite-plus/test";
import { tsgoAdapter } from "./tsgo.ts";
import { resolveAdapterCommand } from "../utils/binFinder.ts";

// Mock child_process
vi.mock("child_process", () => ({
  execSync: vi.fn(),
}));

describe("tsgoAdapter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("adapter configuration", () => {
    it("should have correct basic configuration", () => {
      expect(tsgoAdapter.presetId).toBe("tsgo");
      expect(tsgoAdapter.bin).toBeUndefined();
      expect(tsgoAdapter.args).toBeUndefined();
      expect(tsgoAdapter.binFindStrategy).toBeDefined();
      expect(tsgoAdapter.binFindStrategy?.strategies).toBeDefined();
      expect(tsgoAdapter.binFindStrategy?.strategies).toHaveLength(3);
      expect(tsgoAdapter.binFindStrategy?.strategies[0]).toEqual({
        type: "node_modules",
        names: ["tsgo"],
      });
      expect(tsgoAdapter.binFindStrategy?.strategies[1]).toEqual({
        type: "global",
        names: ["tsgo"],
      });
      expect(tsgoAdapter.binFindStrategy?.strategies[2]).toEqual({
        type: "npx",
        package: "@typescript/native-preview",
      });
      expect(tsgoAdapter.binFindStrategy?.defaultArgs).toEqual([
        "--lsp",
        "--stdio",
      ]);
    });

    it("should have a readiness timeout", () => {
      expect(tsgoAdapter.serverCharacteristics).toEqual({
        readinessCheckTimeout: 200,
      });
    });

    it("should have initialization options for TypeScript", () => {
      expect(tsgoAdapter.initializationOptions).toEqual({
        preferences: {
          includeInlayParameterNameHints: "none",
          includeInlayParameterNameHintsWhenArgumentMatchesName: false,
          includeInlayFunctionParameterTypeHints: false,
          includeInlayVariableTypeHints: false,
          includeInlayPropertyDeclarationTypeHints: false,
          includeInlayFunctionLikeReturnTypeHints: false,
          includeInlayEnumMemberValueHints: false,
        },
        maxTsServerMemory: 4096,
      });
    });

    it("should enable diagnostic deduplication", () => {
      expect(tsgoAdapter.needsDiagnosticDeduplication).toBe(true);
    });
  });

  describe("resolveAdapterCommand", () => {
    it("should use binFindStrategy to resolve command", () => {
      // The command will be resolved through binFindStrategy
      const result = resolveAdapterCommand(tsgoAdapter, "/project");

      // It should either find tsgo or fallback to npx
      expect(result).toBeDefined();
      expect(result.command).toBeDefined();
      expect(result.args).toContain("--lsp");
      expect(result.args).toContain("--stdio");

      // If npx fallback is used
      if (result.command === "npx") {
        expect(result.args).toContain("-y");
        expect(result.args).toContain("@typescript/native-preview");
      }
    });
  });
});
