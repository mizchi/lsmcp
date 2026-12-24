/**
 * Adapter facade for the indexer
 */

import { SymbolIndex } from "../engine/SymbolIndex.ts";
import { nodeFileSystemApi } from "../../../../src/infrastructure/NodeFileSystemApi.ts";
import { SQLiteCache } from "../cache/SQLiteCache.ts";
import { MemoryCache } from "../cache/MemoryCache.ts";
import type { SymbolCache } from "../engine/types.ts";
import { createLSPSymbolProvider } from "@internal/lsp-client";
import { fileURLToPath } from "url";
import { readFile } from "fs/promises";
import type { McpContext } from "@internal/types";
import type {
  IndexedSymbol,
  IndexErrorEvent,
  SymbolQuery,
} from "../engine/types.ts";
import { errorLog } from "../../../../src/utils/debugLog.ts";

/** What is needed to create an index */
type IndexerDeps = Partial<
  Pick<McpContext, "lspClient" | "languageId" | "config">
>;

// Global index instances by root path
const indexInstances = new Map<string, SymbolIndex>();

/** The cache on disk or, where that is not possible, one in memory */
function createCache(rootPath: string): SymbolCache {
  // Use in-memory cache during vitest to avoid FS permissions under /test roots
  if (process.env.VITEST) {
    return new MemoryCache();
  }
  try {
    return new SQLiteCache(rootPath);
  } catch (error) {
    errorLog(
      `[IndexerAdapter] The index will not be kept, as the symbol cache cannot be opened: ${error instanceof Error ? error.message : String(error)}`,
    );
    return new MemoryCache();
  }
}

/**
 * Get or create a symbol index for a root path
 */
export function getOrCreateIndex(
  rootPath: string,
  context?: IndexerDeps | null,
): SymbolIndex | null {
  // Check if we have an existing index
  let index = indexInstances.get(rootPath);
  if (index) {
    return index;
  }

  if (!context?.lspClient) {
    errorLog(`[IndexerAdapter] No LSP client available for ${rootPath}.`);
    return null;
  }

  index = new SymbolIndex(
    rootPath,
    createLSPSymbolProvider(
      context.lspClient,
      (uri) => readFile(fileURLToPath(uri), "utf-8"),
      context.languageId,
    ),
    nodeFileSystemApi,
    createCache(rootPath),
    context.config,
  );

  // Store instance
  indexInstances.set(rootPath, index);

  return index;
}

/**
 * Index all files of a project or, with `partial`, only some that are needed
 */
export async function indexFiles(
  rootPath: string,
  filePaths: string[],
  options?: { concurrency?: number; context?: IndexerDeps; partial?: boolean },
): Promise<{
  success: boolean;
  totalFiles: number;
  totalSymbols: number;
  duration: number;
  errors: Array<{ file: string; error: string }>;
}> {
  const index = getOrCreateIndex(rootPath, options?.context);
  if (!index) {
    return {
      success: false,
      totalFiles: 0,
      totalSymbols: 0,
      duration: 0,
      errors: [{ file: "", error: "LSP client not initialized" }],
    };
  }

  const startTime = Date.now();
  const errors: Array<{ file: string; error: string }> = [];

  // Listen for errors
  const errorHandler = (event: IndexErrorEvent) => {
    errors.push({
      file: fileURLToPath(event.uri),
      error: event.error.message,
    });
  };

  index.on("indexError", errorHandler);

  try {
    // Index files
    if (options?.partial) {
      await index.refreshFiles(filePaths, options.concurrency);
    } else {
      await index.indexFiles(filePaths, options?.concurrency);
    }

    // Get stats
    const stats = index.getStats();

    return {
      success: true,
      totalFiles: stats.totalFiles,
      totalSymbols: stats.totalSymbols,
      duration: Date.now() - startTime,
      errors,
    };
  } finally {
    index.off("indexError", errorHandler);
  }
}

/**
 * Query symbols using the new implementation
 */
export function querySymbols(
  rootPath: string,
  query: SymbolQuery,
): IndexedSymbol[] {
  const index = indexInstances.get(rootPath);
  if (!index) {
    return [];
  }

  return index.querySymbols(query);
}

/**
 * Get index statistics
 */
export function getIndexStats(rootPath: string) {
  const index = indexInstances.get(rootPath);
  if (!index) {
    return {
      totalFiles: 0,
      totalSymbols: 0,
      indexingTime: 0,
      lastUpdated: new Date(),
    };
  }

  return index.getStats();
}

/**
 * Update index incrementally
 */
export async function updateIndexIncremental(
  rootPath: string,
  context?: IndexerDeps,
): Promise<{
  success: boolean;
  updated: string[];
  removed: string[];
  errors: string[];
  message?: string;
}> {
  const index = getOrCreateIndex(rootPath, context);
  if (!index) {
    return {
      success: false,
      updated: [],
      removed: [],
      errors: [],
      message: "Failed to create index",
    };
  }

  try {
    const result = await index.updateIncremental();
    return {
      success: true,
      ...result,
    };
  } catch (error) {
    return {
      success: false,
      updated: [],
      removed: [],
      errors: [error instanceof Error ? error.message : String(error)],
    };
  }
}
