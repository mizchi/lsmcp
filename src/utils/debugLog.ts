/**
 * Logging of the MCP server. The LSP client has its own (LSP_DEBUG=1).
 *
 * IMPORTANT: all output must go to stderr, since stdout is used for MCP
 * protocol communication.
 */

function isDebugEnabled(): boolean {
  return (
    process.env.MCP_DEBUG === "1" ||
    process.env.MCP_DEBUG === "true" ||
    process.env.LSMCP_DEBUG === "1" ||
    process.env.LSMCP_DEBUG === "true"
  );
}

/** Log as is, when LSMCP_DEBUG=1 */
export function debugLog(...args: unknown[]): void {
  if (process.env.LSMCP_DEBUG === "1") {
    console.error(...args);
  }
}

/**
 * Log for a component (e.g. "SymbolIndex"), when MCP_DEBUG or LSMCP_DEBUG is
 * "1" or "true"
 */
export function debugLogWithPrefix(prefix: string, ...args: unknown[]): void {
  if (isDebugEnabled()) {
    console.error(`[MCP:${prefix}]`, ...args);
  }
}

/** Log an error, always shown */
export function errorLog(...args: unknown[]): void {
  console.error("[MCP:ERROR]", ...args);
}
