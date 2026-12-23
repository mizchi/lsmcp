/**
 * Auto-indexing utilities for updating the index after file modifications
 */

import { updateIndexIncremental } from "../mcp/IndexerAdapter.ts";
import { errorLog } from "../../../../src/utils/debugLog.ts";

let updateTimer: NodeJS.Timeout | null = null;

/**
 * Schedule an index update after a file of `rootPath` was modified
 */
export function scheduleIndexUpdate(rootPath: string): void {
  // Cancel existing timer
  if (updateTimer) {
    clearTimeout(updateTimer);
  }

  // Schedule update after a short delay to batch multiple changes
  updateTimer = setTimeout(() => {
    void performAutoIndex(rootPath);
  }, 500); // 500ms delay
}

/**
 * Perform automatic incremental index update
 */
async function performAutoIndex(rootPath: string): Promise<void> {
  try {
    const result = await updateIndexIncremental(rootPath);

    if (!result.success) {
      errorLog("Auto-index failed:", result.errors);
    }
  } catch (error) {
    errorLog("Auto-index error:", error);
  }
}
