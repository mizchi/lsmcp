/**
 * Unified debug logging utility for the lsmcp project
 *
 * This file now serves as a compatibility layer that delegates to the MCP logger.
 * Use MCP_DEBUG=1 or LSMCP_DEBUG=1 to enable debug logging for MCP server.
 * Use LSP_DEBUG=1 to enable debug logging for LSP client (handled separately).
 *
 * IMPORTANT: For MCP servers, all debug output must go to stderr (console.error)
 * since stdout is used for MCP protocol communication.
 */

import { mcpDebug, mcpDebugWithPrefix, mcpError } from "./mcp-logger.ts";

/**
 * Debug logging function that respects LSMCP_DEBUG environment variable
 *
 * @param args Arguments to log (same as console.error)
 *
 * @example
 * debugLog("Processing file:", filename);
 * debugLog("[SymbolIndex] Indexed files:", count);
 */
export function debugLog(...args: unknown[]): void {
  mcpDebug(...args);
}

/**
 * Debug logging function with prefix for specific components
 *
 * @param prefix Component prefix (e.g., "SymbolIndex", "LSP", "MCP")
 * @param args Arguments to log
 *
 * @example
 * debugLogWithPrefix("SymbolIndex", "Indexed files:", count);
 * debugLogWithPrefix("LSP", "Server started for", language);
 */
export function debugLogWithPrefix(prefix: string, ...args: unknown[]): void {
  mcpDebugWithPrefix(prefix, ...args);
}

/**
 * Error logging function that always shows errors (ignores LSMCP_DEBUG)
 * Use this for critical errors that should always be visible
 *
 * @param args Arguments to log
 *
 * @example
 * errorLog("Failed to start LSP server:", error.message);
 * errorLog("Critical configuration error:", errorDetails);
 */
export function errorLog(...args: unknown[]): void {
  mcpError(...args);
}
