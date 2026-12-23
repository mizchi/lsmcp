import type { BinFindStrategyItem, Preset } from "../config/schema.ts";

const languageServer: BinFindStrategyItem[] = [
  { type: "node_modules", names: ["typescript-language-server"] },
  { type: "global", names: ["typescript-language-server"] },
  { type: "npx", package: "typescript-language-server" },
];

const tscLsp = (type: "node_modules" | "global") => ({
  type,
  names: ["tsc"],
  args: ["--lsp", "--stdio"],
});

/**
 * TypeScript adapter (default)
 */
export const typescriptAdapter: Preset = {
  presetId: "typescript",
  binFindStrategy: {
    strategies: [
      // TypeScript 7+ `tsc` answers `--lsp --stdio`; older `tsc` rejects the flag
      { ...tscLsp("node_modules"), ifFail: languageServer },
      { ...tscLsp("global"), ifFail: languageServer },
      ...languageServer,
    ],
    defaultArgs: ["--stdio"],
  },
  files: [
    "**/*.ts",
    "**/*.tsx",
    "**/*.d.ts",
    "**/*.js",
    "**/*.jsx",
    "**/*.mjs",
    "**/*.mts",
    "**/*.cjs",
  ],
  initializationOptions: {
    preferences: {
      includeCompletionsForModuleExports: true,
      includeCompletionsWithInsertText: true,
    },
    // The syntax server answers until the project is loaded, but knows the open
    // files only, so references in other files would be missing
    tsserver: { useSyntaxServer: "never" },
  },
  serverCharacteristics: { readinessCheckTimeout: 1000 },

  // Language-specific features
  languageFeatures: {
    typescript: {
      enabled: true,
      indexNodeModules: true,
      maxFiles: 5000,
    },
  },

  // Unsupported features
  unsupported: [],
};
