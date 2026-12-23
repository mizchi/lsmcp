// Re-export all LSP types
// Export from client.ts first (has the main implementations)
export * from "./client.ts";
export * from "./symbols.ts";
export * from "./diagnostics.ts";

// Re-export commonly used types from vscode-languageserver-types
export {
  Diagnostic,
  Range,
  Position,
  Location,
  LocationLink,
  integer,
  DocumentSymbol,
  SymbolKind,
  SymbolInformation,
  CompletionItem,
  CompletionItemKind,
  TextEdit,
  WorkspaceEdit,
  DocumentUri,
  Hover,
  MarkupContent,
  CodeAction,
  CodeActionKind,
  Command,
  FormattingOptions,
} from "vscode-languageserver-types";

import type { SignatureInformation as SignatureInfo } from "vscode-languageserver-types";
export type SignatureHelp = {
  signatures: SignatureInfo[];
  activeSignature?: number;
  activeParameter?: number;
};
