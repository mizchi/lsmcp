/**
 * LSP client debug logging, controlled by LSP_DEBUG=1 and separate from the
 * MCP logger
 */
export function debug(...args: unknown[]): void {
  if (process.env.LSP_DEBUG === "1" || process.env.LSP_DEBUG === "true") {
    console.error("[LSP]", ...args);
  }
}
