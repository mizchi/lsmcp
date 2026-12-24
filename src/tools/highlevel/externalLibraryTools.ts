/**
 * MCP tools for external library indexing
 */

import { toFilePath } from "@internal/lsp-client";
import type { McpContext, McpToolDef } from "@internal/types";
import { z } from "zod";
import { resolve } from "path";
import {
  getAvailableTypescriptDependencies,
  updateExternalLibraryIndex,
  queryExternalLibrarySymbols,
  getSymbolKindName,
} from "@internal/code-indexer";
import type { ExternalLibraryConfig } from "@internal/code-indexer";

/**
 * Handle index_external_libraries tool
 */
async function handleIndexExternalLibraries(args: any, context?: McpContext) {
  const schema = z.object({
    root: z.string(),
    maxFiles: z.number().optional(),
    includePatterns: z.array(z.string()).optional(),
    excludePatterns: z.array(z.string()).optional(),
  });

  const parsed = schema.parse(args);
  const rootPath = resolve(parsed.root);

  if (!context?.lspClient) {
    throw new Error("index_external_libraries needs a running LSP server");
  }

  const config: Partial<ExternalLibraryConfig> = {
    maxFiles: parsed.maxFiles,
    includePatterns: parsed.includePatterns,
    excludePatterns: parsed.excludePatterns,
  };

  const result = await updateExternalLibraryIndex(
    rootPath,
    context.lspClient,
    config,
  );

  const libraries = Array.from(result.libraries, ([name, info]) => ({
    name,
    version: info.version,
    filesCount: info.typingsFiles.length,
  }));

  return JSON.stringify(
    {
      librariesIndexed: result.libraries.size,
      filesIndexed: result.files.length,
      totalSymbols: result.totalSymbols,
      indexingTime: `${result.indexingTime}ms`,
      libraries,
    },
    null,
    2,
  );
}

/**
 * Handle get_typescript_dependencies tool
 */
async function handleGetTypescriptDependencies(args: any) {
  const schema = z.object({
    root: z.string(),
  });

  const parsed = schema.parse(args);
  const rootPath = resolve(parsed.root);

  const dependencies = await getAvailableTypescriptDependencies(rootPath);

  return JSON.stringify(
    {
      totalDependencies: dependencies.length,
      dependencies: dependencies.sort(),
    },
    null,
    2,
  );
}

/**
 * Handle search_external_library_symbols tool
 */
async function handleSearchExternalLibrarySymbols(args: any) {
  const schema = z.object({
    root: z.string(),
    libraryName: z.string().optional(),
    symbolName: z.string().optional(),
    kind: z
      .enum([
        "Class",
        "Interface",
        "Function",
        "Variable",
        "Constant",
        "Enum",
        "Module",
        "Namespace",
        "TypeParameter",
      ])
      .optional(),
  });

  const parsed = schema.parse(args);
  const rootPath = resolve(parsed.root);

  let symbols = queryExternalLibrarySymbols(rootPath, parsed.libraryName);

  if (!symbols) {
    throw new Error(
      "External libraries not indexed. Please run index_external_libraries first.",
    );
  }

  // Filter by symbol name if provided
  if (parsed.symbolName) {
    const searchName = parsed.symbolName.toLowerCase();
    symbols = symbols.filter((s) => s.name.toLowerCase().includes(searchName));
  }

  // Filter by kind if provided
  if (parsed.kind) {
    const kindMap: Record<string, number> = {
      Class: 5,
      Interface: 11,
      Function: 12,
      Variable: 13,
      Constant: 14,
      Enum: 10,
      Module: 2,
      Namespace: 3,
      TypeParameter: 26,
    };
    const targetKind = kindMap[parsed.kind];
    if (targetKind !== undefined) {
      symbols = symbols.filter((s) => s.kind === targetKind);
    }
  }

  // Limit results for readability
  const maxResults = 100;
  const truncated = symbols.length > maxResults;
  const displaySymbols = symbols.slice(0, maxResults);

  return JSON.stringify(
    {
      totalResults: symbols.length,
      displayed: displaySymbols.length,
      truncated,
      symbols: displaySymbols.map((s) => ({
        name: s.name,
        kind: getSymbolKindName(s.kind),
        container: s.containerName,
        file: toFilePath(s.location.uri),
        detail: s.detail,
      })),
    },
    null,
    2,
  );
}

/**
 * Export tools as ToolDef for MCP registration
 */

export const indexExternalLibrariesToolDef: McpToolDef<any> = {
  name: "index_external_libraries",
  description: `Index TypeScript declaration files from node_modules to enable symbol search in external dependencies.
This tool scans node_modules for declaration files (.d.ts, .d.mts, .d.cts) and indexes their symbols for fast searching.`,
  schema: z.object({
    root: z.string().describe("Root directory of the project"),
    maxFiles: z
      .number()
      .optional()
      .describe("Maximum number of files to index (default: 5000)"),
    includePatterns: z
      .array(z.string())
      .optional()
      .describe("Glob patterns for files to include"),
    excludePatterns: z
      .array(z.string())
      .optional()
      .describe("Glob patterns for files to exclude"),
  }),
  execute: handleIndexExternalLibraries,
};

export const getTypescriptDependenciesToolDef: McpToolDef<any> = {
  name: "get_typescript_dependencies",
  description: `List all TypeScript dependencies available in the project (from package.json and node_modules).
Shows which external libraries have TypeScript declarations that can be indexed.`,
  schema: z.object({
    root: z.string().describe("Root directory of the project"),
  }),
  execute: handleGetTypescriptDependencies,
};

export const searchExternalLibrarySymbolsToolDef: McpToolDef<any> = {
  name: "search_external_library_symbols",
  description: `Search for symbols in indexed external libraries (node_modules).
Requires running index_external_libraries first.`,
  schema: z.object({
    root: z.string().describe("Root directory of the project"),
    libraryName: z
      .string()
      .optional()
      .describe("Name of the library to search in"),
    symbolName: z
      .string()
      .optional()
      .describe("Name of the symbol to search for"),
    kind: z
      .enum([
        "Class",
        "Interface",
        "Function",
        "Variable",
        "Constant",
        "Enum",
        "Module",
        "Namespace",
        "TypeParameter",
      ])
      .optional()
      .describe("Type of symbol to filter by"),
  }),
  execute: handleSearchExternalLibrarySymbols,
};
