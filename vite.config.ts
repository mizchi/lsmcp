import path from "node:path";
import { defineConfig } from "vite-plus";

const root = import.meta.dirname;
const isCI = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";

const IGNORED_FILES = ["tmp/**", "dist/**", "**/node_modules/**"];

export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@internal/code-indexer",
        replacement: path.resolve(root, "packages/code-indexer/src/index.ts"),
      },
      {
        find: "@internal/lsp-client",
        replacement: path.resolve(root, "packages/lsp-client/src/index.ts"),
      },
      {
        find: "@internal/types",
        replacement: path.resolve(root, "packages/types/src/index.ts"),
      },
    ],
  },

  pack: {
    // package.json points bin/exports at dist/lsmcp.js, not .mjs
    fixedExtension: false,
    entry: {
      lsmcp: "src/cli/lsmcp.ts",
    },
    define: {
      "import.meta.vitest": "undefined",
    },
    deps: {
      // Bundle workspace packages to avoid TypeScript enum issues at runtime
      alwaysBundle: [
        "@internal/lsp-client",
        "@internal/code-indexer",
        "@internal/types",
        "vscode-languageserver-types",
        "vscode-languageserver-protocol",
      ],
    },
  },

  test: {
    exclude: IGNORED_FILES,
    setupFiles: ["./tests/setup.ts"],
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          includeSource: ["src/**/*.ts", "packages/**/*.ts"],
          include: [
            "src/**/*.test.ts",
            "packages/**/*.test.ts",
            "tests/unit/**/*.test.ts",
            "tests/indexer/**/*.test.ts",
          ],
          exclude: IGNORED_FILES,
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts", "tests/*.test.ts"],
          exclude: [
            ...IGNORED_FILES,
            "tests/integration/typescript-lsp.test.ts",
          ],
          testTimeout: isCI ? 30000 : 10000, // Longer timeout in CI
          // Retry flaky tests up to 2 times due to timing-sensitive LSP operations
          retry: isCI ? 3 : 2,
        },
      },
      {
        extends: true,
        test: {
          name: "languages",
          include: ["tests/languages/**/*.test.ts"],
          exclude: IGNORED_FILES,
          testTimeout: isCI ? 30000 : 15000, // Longer timeout in CI for language initialization
          retry: 0, // No retry for language tests
        },
      },
      {
        extends: true,
        test: {
          name: "bench",
          include: [],
          benchmark: {
            include: ["src/**/*.bench.ts", "packages/**/*.bench.ts"],
            exclude: IGNORED_FILES,
          },
        },
      },
      {
        extends: true,
        test: {
          name: "lsp-client",
          include: ["packages/lsp-client/**/*.test.ts"],
          exclude: IGNORED_FILES,
          testTimeout: isCI ? 30000 : 10000,
        },
      },
    ],
  },

  lint: {
    ignorePatterns: [
      "dist/**",
      "coverage/**",
      "examples/**",
      "tests/fixtures/**",
      "tests/languages/fixtures/**",
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    categories: { correctness: "error" },
    rules: {
      "typescript/no-floating-promises": "error",
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      // Interpolating errors, URIs and numbers in messages is fine here
      "typescript/restrict-template-expressions": "off",
    },
    overrides: [
      {
        // stdout carries the MCP protocol
        files: ["src/**/*.ts", "packages/*/src/**/*.ts"],
        rules: { "no-console": ["error", { allow: ["error", "warn"] }] },
      },
      {
        // Commands that print their result and exit
        files: ["src/cli/**/*.ts"],
        rules: { "no-console": "off" },
      },
      {
        // expect(mock.method) and method stubs
        files: ["**/*.test.ts", "tests/**/*.ts"],
        rules: { "typescript/unbound-method": "off", "no-console": "off" },
      },
    ],
  },

  fmt: {
    printWidth: 80,
    sortPackageJson: false,
    ignorePatterns: [
      "dist/**",
      "coverage/**",
      "examples/**",
      "tests/fixtures/**",
      "tests/languages/fixtures/**",
      "lsmcp.schema.json", // generated
      "pnpm-lock.yaml",
      "**/*.md",
      "**/*.yml",
      "**/*.yaml",
    ],
  },
});
