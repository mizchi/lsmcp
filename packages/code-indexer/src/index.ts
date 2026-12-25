/**
 * Facade exports for code indexer package
 * Now re-exporting from local implementations under packages/code-indexer/src
 */

// Core engine
export { SymbolIndex } from "./engine/SymbolIndex.ts";
export type { IndexErrorEvent, SymbolQuery } from "./engine/types.ts";

export { MemoryCache } from "./cache/MemoryCache.ts";
export { SQLiteCache } from "./cache/SQLiteCache.ts";

// Adapter facade
export {
  getOrCreateIndex,
  indexFiles,
  querySymbols,
  getIndexStats,
  updateIndexIncremental,
} from "./mcp/IndexerAdapter.ts";

// Engine helpers and config
// Symbol kind utilities are now re-exported from @internal/types
export {
  SYMBOL_KIND_NAMES,
  getSymbolKindName,
  parseSymbolKind,
} from "@internal/types";
export { getAdapterDefaultFiles } from "./engine/adapterDefaults.ts";
export { loadIndexConfig } from "./config/configLoader.ts";

// Utilities
export { findIndexedFiles } from "./utils/fileScan.ts";
export { walkDirectory } from "./utils/walk.ts";
export { scheduleIndexUpdate } from "./utils/autoIndex.ts";

// External libraries (node_modules)
export {
  updateExternalLibraryIndex,
  queryExternalLibrarySymbols,
} from "./externalLibraryIndex.ts";
export { getAvailableTypescriptDependencies } from "./providers/externalLibraryProvider.ts";

export { getInitializerKind } from "./engine/initializerKind.ts";

// Resolver
export {
  resolveModulePath,
  getAvailableExternalSymbols,
  parseImports,
  findImportedName,
} from "./providers/symbolResolver.ts";
export type { ExternalLibraryConfig } from "./providers/externalLibraryProvider.ts";
