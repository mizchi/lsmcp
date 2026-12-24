// Re-export all tools as a collection
import type { McpToolDef } from "@internal/types";
import { replaceRegexTool } from "./editor/regexEditTools.ts";
import { replaceRangeTool } from "./editor/rangeEditTools.ts";
import {
  listMemoriesTool,
  readMemoryTool,
  writeMemoryTool,
  deleteMemoryTool,
} from "./memory/memoryTools.ts";
// Internal tools - not exported as MCP tools
import { listDirTool } from "./highlevel/fileSystemTools.ts";
import { getSymbolsOverviewTool } from "./highlevel/symbolTools.ts";
import {
  indexExternalLibrariesToolDef,
  getTypescriptDependenciesToolDef,
  searchExternalLibrarySymbolsToolDef,
} from "./highlevel/externalLibraryTools.ts";
import {
  resolveSymbolToolDef,
  getAvailableExternalSymbolsToolDef,
  parseImportsToolDef,
} from "./highlevel/symbolResolverTools.ts";

// Core tools that are always available
const coreTools = {
  // Range and regex editing tools
  replaceRange: replaceRangeTool,
  replaceRegex: replaceRegexTool,

  // Memory tools
  listMemories: listMemoriesTool,
  readMemory: readMemoryTool,
  writeMemory: writeMemoryTool,
  deleteMemory: deleteMemoryTool,

  // File system tools
  listDir: listDirTool,

  // Symbol overview tools
  getSymbolsOverview: getSymbolsOverviewTool,
};

// Tools for TypeScript projects
export const typescriptTools = {
  indexExternalLibraries: indexExternalLibrariesToolDef,
  getTypescriptDependencies: getTypescriptDependenciesToolDef,
  searchExternalLibrarySymbols: searchExternalLibrarySymbolsToolDef,
  resolveSymbol: resolveSymbolToolDef,
  getAvailableExternalSymbols: getAvailableExternalSymbolsToolDef,
  parseImports: parseImportsToolDef,
};

export interface ToolsConfig {
  languageFeatures?: { typescript?: { enabled?: boolean } };
}

/**
 * Get Serenity tools based on configuration. The TypeScript tools are disabled
 * by default.
 */
export function getSerenityTools(
  config?: ToolsConfig,
): Record<string, McpToolDef<any>> {
  return config?.languageFeatures?.typescript?.enabled
    ? { ...coreTools, ...typescriptTools }
    : { ...coreTools };
}

/**
 * Get Serenity tools list based on configuration
 */
export function getSerenityToolsList(config?: ToolsConfig): McpToolDef<any>[] {
  return Object.values(getSerenityTools(config));
}
