/**
 * LSP Client Logger - Independent logging system for LSP client
 *
 * This logger is separate from the MCP logger and can be controlled independently.
 * Use LSP_DEBUG=1 environment variable to enable LSP client debug logging.
 */

/**
 * Check if LSP debug logging is enabled
 */
function isLspDebugEnabled(): boolean {
  return process.env.LSP_DEBUG === "1" || process.env.LSP_DEBUG === "true";
}

/**
 * LSP client debug logging function
 *
 * @param args Arguments to log (same as console.error)
 *
 * @example
 * lspDebug("Processing LSP request:", requestType);
 * lspDebug("[LSPClient] Connected to server");
 */
export function lspDebug(...args: unknown[]): void {
  if (isLspDebugEnabled()) {
    console.error("[LSP]", ...args);
  }
}

/**
 * LSP client debug logging with custom prefix
 *
 * @param prefix Component prefix (e.g., "Client", "Server", "Protocol")
 * @param args Arguments to log
 *
 * @example
 * lspDebugWithPrefix("Client", "Sending request:", method);
 * lspDebugWithPrefix("Protocol", "Received response:", data);
 */
export function lspDebugWithPrefix(prefix: string, ...args: unknown[]): void {
  if (isLspDebugEnabled()) {
    console.error(`[LSP:${prefix}]`, ...args);
  }
}
