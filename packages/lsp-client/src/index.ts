/**
 * LSP Client Package - Public API
 *
 * This module exports the minimal public API for LSP client functionality.
 */

// ============================================================================
// Core Client API
// ============================================================================
export {
  createLSPClient,
  createAndInitializeLSPClient,
  type LSPClient,
} from "./core/client.ts";

export type { LSPClientConfig } from "./core/state.ts";

// ============================================================================
// Essential Protocol Types
// ============================================================================
export type {
  Position,
  Range,
  Location,
  Diagnostic,
  CompletionItem,
  SymbolInformation,
  DocumentSymbol,
  WorkspaceEdit,
  TextEdit,
  TextDocumentIdentifier,
  TextDocumentPositionParams,
  MarkupContent,
  SignatureHelp,
  Hover,
  CodeAction,
  Command,
  FormattingOptions,
  ServerCapabilities,
} from "./protocol/types/index.ts";

// Export enums and additional types from vscode-languageserver-protocol
export {
  DiagnosticSeverity,
  CompletionItemKind,
  SymbolKind,
  MarkupKind,
  CodeActionKind,
  type SignatureInformation,
  type ParameterInformation,
  type LocationLink,
} from "vscode-languageserver-protocol";

// ============================================================================
// Helpers for the tools and the indexer
// ============================================================================
export { getLanguageIdFromPath } from "./utils/language.ts";
export { createLSPSymbolProvider } from "./providers.ts";
export { debug } from "./utils/debug.ts";
export { toFilePath, toFileUri } from "./utils/uri.ts";
export { findEditOutsideRoot, isInsideRoot } from "./managers/workspace.ts";
export { applyTextEdits } from "./utils/textEdits.ts";
export { withTemporaryDocument } from "./utils/documentManager.ts";
export { validateLineAndSymbol } from "./utils/validation.ts";
export {
  resolveLineIndexOrThrow,
  resolveLineParameter,
} from "./utils/lineResolver.ts";
export { type ErrorContext, formatError } from "./utils/formatError.ts";
export { loadFileContext } from "./utils/fileContext.ts";
export { withLSPOperation } from "./client/lspOperations.ts";
export { DEFAULT_READINESS_DELAY } from "./core/lifecycle.ts";
export { logError } from "./utils/logger.ts";
export { waitForDiagnosticsWithRetry } from "./diagnostics/utils.ts";
export { filterCompletionItems } from "./commands/completion.ts";
