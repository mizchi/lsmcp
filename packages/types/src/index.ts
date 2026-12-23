// Main entry point for @internal/types package

// LSP types
export * from "./lsp/index.ts";

// Domain types
export * from "./domain/index.ts";

export * from "./constants/indexer.ts";

// Validators (Zod schemas) - but avoid conflicts
export { commonSchemas, fileLocationSchema } from "./validators/index.ts";

export { diagnosticMessageText } from "./shared/resultBuilders.ts";
export {
  // Builders
  DiagnosticResultBuilder,
  type SimpleDiagnostic,
} from "./shared/resultBuilders.ts";

export type {
  // File system
  FileSystemApi,
} from "./domain/filesystem.ts";

export type {
  // MCP types
  McpContext,
  McpToolDef,
} from "./domain/mcp.ts";
