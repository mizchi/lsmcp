/**
 * JSON Schema for .lsmcp/config.json
 */

import { z } from "zod";

/** What is left out of the index, unless the configuration says otherwise */
export const DEFAULT_SYMBOL_FILTER = {
  excludeKinds: [
    "Variable",
    "Constant",
    "String",
    "Number",
    "Boolean",
    "Array",
    "Object",
    "Key",
    "Null",
  ],
  excludePatterns: [
    // How the TypeScript server names functions without one: `map() callback`
    " callback$",
    "^(_|temp|tmp|[a-z])$",
  ],
  includeOnlyTopLevel: false,
};

// Server characteristics schema
const serverCharacteristicsSchema = z.object({
  /** Time to wait for server readiness check (ms) */
  readinessCheckTimeout: z
    .number()
    .optional()
    .describe("Time to wait for server readiness check (ms)"),
});

// Individual binary find strategy types
const venvItemSchema = z.object({
  type: z.literal("venv"),
  names: z.array(z.string()).describe("Binary names to search in venv/bin"),
  venvDirs: z
    .array(z.string())
    .default([".venv", "venv"])
    .describe("Virtual environment directory names"),
});

const uvItemSchema = z.object({
  type: z.literal("uv"),
  tool: z.string().describe("UV tool name (e.g., 'pyright', 'ruff')"),
  command: z
    .string()
    .optional()
    .describe("Specific command to run from the tool"),
});

const npxItemSchema = z.object({
  type: z.literal("npx"),
  package: z.string().describe("NPX package name"),
});

const pathItemSchema = z.object({
  type: z.literal("path"),
  path: z.string().describe("Direct path to binary"),
});

/** Fields shared by the strategies that locate a binary and may probe it */
type ProbedItem = {
  names: string[];
  args?: string[];
  ifFail?: BinFindStrategyItem[];
};

export type BinFindStrategyItem =
  | z.infer<typeof venvItemSchema>
  | ({ type: "node_modules" } & ProbedItem)
  | ({ type: "global" } & ProbedItem)
  | z.infer<typeof uvItemSchema>
  | z.infer<typeof npxItemSchema>
  | z.infer<typeof pathItemSchema>;

const probedFields = {
  args: z
    .array(z.string())
    .optional()
    .describe("Arguments for these binaries, instead of defaultArgs"),
  ifFail: z
    .lazy(() => z.array(binFindStrategyItemSchema))
    .optional()
    .describe(
      "Strategies to try instead when the binary is found but fails to start as a language server with these args",
    ),
};

const nodeModulesItemSchema = z.object({
  type: z.literal("node_modules"),
  names: z
    .array(z.string())
    .describe("Binary names to search in node_modules/.bin"),
  ...probedFields,
});

const globalItemSchema = z.object({
  type: z.literal("global"),
  names: z.array(z.string()).describe("Binary names to search globally"),
  ...probedFields,
});

const binFindStrategyItemSchema: z.ZodType<BinFindStrategyItem> = z.lazy(() =>
  z.discriminatedUnion("type", [
    venvItemSchema,
    nodeModulesItemSchema,
    globalItemSchema,
    uvItemSchema,
    npxItemSchema,
    pathItemSchema,
  ]),
);

// Binary find strategy schema
const binFindStrategySchema = z.object({
  /** Ordered list of strategies to try */
  strategies: z
    .array(binFindStrategyItemSchema)
    .describe("Ordered list of strategies to find the binary"),

  /** Default arguments to pass to the binary */
  defaultArgs: z
    .array(z.string())
    .optional()
    .describe("Default arguments to pass to the LSP server"),
});

export type BinFindStrategy = z.infer<typeof binFindStrategySchema>;

// LSP client config base schema (common fields)
const lspClientConfigBaseSchema = z.object({
  /** Adapter ID */
  id: z.string().optional().describe("Adapter ID"),

  /** LSP server binary command (optional if binFindStrategy is provided) */
  bin: z.string().optional().describe("LSP server binary command"),

  /** Command line arguments for the LSP server */
  args: z
    .array(z.string())
    .optional()
    .describe("Command line arguments for the LSP server"),

  /** Binary find strategy (ignored when bin/args are explicitly set) */
  binFindStrategy: binFindStrategySchema
    .optional()
    .describe("Strategy for finding the LSP server binary"),

  /** LSP initialization options */
  initializationOptions: z
    .unknown()
    .optional()
    .describe("LSP initialization options"),

  /** Analyze targets */
  files: z.array(z.string()).describe("Glob patterns for files to analyze"),

  /** Whether diagnostics need deduplication */
  needsDiagnosticDeduplication: z
    .boolean()
    .optional()
    .describe("Whether diagnostics need deduplication"),

  /** Server-specific behavior characteristics */
  serverCharacteristics: serverCharacteristicsSchema.optional(),

  /** Base language for this adapter */
  baseLanguage: z
    .string()
    .optional()
    .describe("Base language for this adapter"),
});

// Preset schema
const presetSchema = lspClientConfigBaseSchema.extend({
  /** Unique identifier */
  presetId: z.string().describe("Unique preset identifier"),

  /** Display name */
  name: z.string().optional().describe("Display name"),

  /** Description of this preset */
  description: z.string().optional().describe("Description"),

  /** Language-specific features configuration */
  languageFeatures: z
    .unknown()
    .optional()
    .describe("Language-specific features"),

  /** Unsupported features */
  unsupported: z.array(z.string()).optional().describe("Unsupported features"),
});

export type Preset = z.infer<typeof presetSchema>;

// Main config schema
export const configSchema = z
  .object({
    /** JSON Schema reference */
    $schema: z.string().optional().describe("JSON Schema reference"),

    /** Preset adapter name (e.g., "tsgo", "typescript", "rust-analyzer") */
    preset: z.string().optional().describe("Preset adapter to use"),

    /** Glob patterns for files to index (required when no preset) */
    files: z
      .array(z.string())
      .optional()
      .describe("Glob patterns for files to index"),

    /** Additional settings */
    settings: z
      .object({
        /** Index concurrency */
        indexConcurrency: z
          .number()
          .min(1)
          .max(20)
          .default(5)
          .describe("Number of files to index in parallel"),
      })
      .prefault({})
      .describe("Additional settings"),

    /** Ignore patterns (in addition to .gitignore) */
    ignorePatterns: z
      .array(z.string())
      .default(["**/node_modules/**", "**/dist/**", "**/.git/**"])
      .describe(
        "Glob patterns, relative to the project root, of files not to index in addition to those in .gitignore. They replace the default patterns",
      ),

    /** Symbol filter configuration */
    symbolFilter: z
      .object({
        /** Exclude specific symbol kinds */
        excludeKinds: z
          .array(z.string())
          .optional()
          .describe("Symbol kinds to exclude from indexing"),

        /** Exclude symbols matching these patterns */
        excludePatterns: z
          .array(z.string())
          .optional()
          .describe(
            "Regular expressions for the names of symbols to exclude. They match anywhere in a name unless they use ^ and $",
          ),

        /** Only include top-level symbols */
        includeOnlyTopLevel: z
          .boolean()
          .optional()
          .describe("Whether to include only top-level symbols"),
      })
      .optional()
      .describe("Symbol filtering configuration"),

    // LSP adapter fields (when using custom config instead of preset)
    /** LSP server binary command */
    bin: z.string().optional().describe("LSP server binary command"),

    /** Command line arguments for the LSP server */
    args: z.array(z.string()).optional().describe("Command line arguments"),

    /** LSP initialization options */
    initializationOptions: z
      .unknown()
      .optional()
      .describe("LSP initialization options"),

    /** List of unsupported LSP features */
    unsupported: z
      .array(z.string())
      .optional()
      .describe("Unsupported LSP features"),

    /** Server characteristics */
    serverCharacteristics: serverCharacteristicsSchema.optional(),
  })
  .refine(
    (data) => {
      // If no preset is specified, files must be provided
      if (!data.preset && !data.files) {
        return false;
      }
      return true;
    },
    {
      message: "'files' is required when no preset is specified",
      path: ["files"],
    },
  );

// Type exports
export type LSMCPConfig = z.infer<typeof configSchema>;

// Extended config type for runtime (includes preset fields)
export interface ExtendedLSMCPConfig extends LSMCPConfig {
  // Runtime properties from preset
  id?: string;
  name?: string;
  description?: string;
  baseLanguage?: string;
  languageFeatures?: Record<string, any>;
  binFindStrategy?: BinFindStrategy;
}

/** The problems of a value that does not match a schema, in one line */
export function describeIssues({ issues }: z.ZodError, field = ""): string {
  return issues
    .map(({ path, message }) => {
      const at = [field, ...path].filter((part) => part !== "").join(".");
      return at ? `${at}: ${message}` : message;
    })
    .join("; ");
}

/**
 * Validate config against schema
 */
export function validateConfig(config: unknown): LSMCPConfig {
  const result = configSchema.safeParse(config);
  if (!result.success) {
    throw new Error(describeIssues(result.error));
  }
  return result.data;
}
