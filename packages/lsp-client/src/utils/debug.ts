/**
 * Debug and logging utilities
 *
 * This file provides backward compatibility with existing code
 * while using the new independent LSP logger
 */

import { lspDebug, lspDebugWithPrefix } from "./lsp-logger.ts";

export function debug(...args: any[]): void {
  lspDebug(...args);
}

export function debugLog(message: string, data?: any): void {
  if (data) {
    lspDebugWithPrefix("Debug", message, JSON.stringify(data, null, 2));
  } else {
    lspDebugWithPrefix("Debug", message);
  }
}

// Re-export error handling utilities from main utils
export { formatError } from "../../../../src/utils/errorHandler.ts";
