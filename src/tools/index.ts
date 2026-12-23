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

// Language-specific tools
const languageSpecificTools = {
  typescript: {
    indexExternalLibraries: indexExternalLibrariesToolDef,
    getTypescriptDependencies: getTypescriptDependenciesToolDef,
    searchExternalLibrarySymbols: searchExternalLibrarySymbolsToolDef,
    resolveSymbol: resolveSymbolToolDef,
    getAvailableExternalSymbols: getAvailableExternalSymbolsToolDef,
    parseImports: parseImportsToolDef,
  },
  // Future language-specific tools can be added here
};

/**
 * Get Serenity tools based on configuration
 */
export function getSerenityTools(config?: {
  languageFeatures?: {
    typescript?: { enabled: boolean };
    rust?: { enabled: boolean };
    go?: { enabled: boolean };
    python?: { enabled: boolean };
  };
}): Record<string, McpToolDef<any>> {
  const tools = { ...coreTools };

  // Add TypeScript tools if enabled (default: disabled)
  if (config?.languageFeatures?.typescript?.enabled) {
    Object.assign(tools, languageSpecificTools.typescript);
  }

  // Future: Add other language-specific tools based on config

  return tools;
}

/**
 * Get Serenity tools list based on configuration
 */
export function getSerenityToolsList(config?: {
  languageFeatures?: {
    typescript?: { enabled: boolean };
    rust?: { enabled: boolean };
    go?: { enabled: boolean };
    python?: { enabled: boolean };
  };
}): McpToolDef<any>[] {
  const tools = getSerenityTools(config);
  return Object.values(tools);
}
