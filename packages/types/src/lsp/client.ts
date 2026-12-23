import {
  CodeAction,
  Command,
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  DocumentUri,
  FormattingOptions,
  Hover,
  integer,
  Location,
  LocationLink,
  Position,
  Range,
  SignatureInformation,
  SymbolInformation,
  TextEdit,
  WorkspaceEdit,
} from "vscode-languageserver-types";

export type SignatureHelp = {
  signatures: SignatureInformation[];
  activeSignature?: number;
  activeParameter?: number;
};

// Re-export commonly used types
export {
  CodeAction,
  Command,
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  Location,
  LocationLink,
  Position,
  Range,
  SymbolInformation,
  TextEdit,
  WorkspaceEdit,
};
import type { FileSystemApi } from "../domain/filesystem.ts";

interface PublishDiagnosticsParams {
  uri: DocumentUri;
  diagnostics: Diagnostic[];
}

interface ServerCapabilities {
  textDocumentSync?:
    | number
    | {
        openClose?: boolean;
        change?: number;
        save?: boolean | { includeText?: boolean };
      };
  hoverProvider?: boolean;
  definitionProvider?: boolean;
  referencesProvider?: boolean;
  workspaceSymbolProvider?: boolean;
  documentSymbolProvider?: boolean;
  completionProvider?:
    | boolean
    | {
        resolveProvider?: boolean;
        triggerCharacters?: string[];
      };
  signatureHelpProvider?: {
    triggerCharacters?: string[];
    retriggerCharacters?: string[];
  };
  documentFormattingProvider?: boolean;
  documentRangeFormattingProvider?: boolean;
  renameProvider?:
    | boolean
    | {
        prepareProvider?: boolean;
      };
  codeActionProvider?:
    | boolean
    | {
        codeActionKinds?: string[];
      };
  diagnosticProvider?: {
    identifier?: string;
    interFileDependencies?: boolean;
    workspaceDiagnostics?: boolean;
  };
  textDocument?: {
    diagnostic?: {
      dynamicRegistration?: boolean;
    };
  };
  workspace?: {
    workspaceFolders?: {
      supported?: boolean;
      changeNotifications?: boolean | string;
    };
    fileOperations?: {
      willRename?: {
        filters: Array<{
          scheme?: string;
          pattern: {
            glob: string;
            matches?: string;
          };
        }>;
      };
      didCreate?: any;
      didRename?: any;
      didDelete?: any;
    };
  };
  [key: string]: unknown;
}

interface ApplyWorkspaceEditResponse {
  applied: boolean;
  failureReason?: string;
  failedChange?: integer;
}

// Type aliases
type HoverResult = Hover | null;

/**
 * @deprecated LSPClient is deprecated and will be removed in a future version.
 * TODO: Migrate to the new LSP client API architecture.
 * This type is kept for backward compatibility during the transition period.
 */
export type LSPClient = {
  languageId: string;
  fileSystemApi: FileSystemApi;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  openDocument: (uri: string, text: string, languageId?: string) => void;
  closeDocument: (uri: string) => void;
  updateDocument: (uri: string, text: string, version: number) => void;
  isDocumentOpen: (uri: string) => boolean;
  findReferences: (uri: string, position: Position) => Promise<Location[]>;
  getDefinition: (
    uri: string,
    position: Position,
  ) => Promise<Location | Location[] | LocationLink[]>;
  getHover: (uri: string, position: Position) => Promise<HoverResult>;
  getDiagnostics: (uri: string) => Diagnostic[];
  pullDiagnostics?: (uri: string) => Promise<Diagnostic[]>;
  getDocumentSymbols: (
    uri: string,
  ) => Promise<DocumentSymbol[] | SymbolInformation[]>;
  getWorkspaceSymbols: (query: string) => Promise<SymbolInformation[]>;
  getCompletion: (uri: string, position: Position) => Promise<CompletionItem[]>;
  resolveCompletionItem: (item: CompletionItem) => Promise<CompletionItem>;
  getSignatureHelp: (
    uri: string,
    position: Position,
  ) => Promise<SignatureHelp | null>;
  getCodeActions: (
    uri: string,
    range: Range,
    context?: { diagnostics?: Diagnostic[] },
  ) => Promise<(Command | CodeAction)[]>;
  formatDocument: (
    uri: string,
    options: FormattingOptions,
  ) => Promise<TextEdit[]>;
  formatRange: (
    uri: string,
    range: Range,
    options: FormattingOptions,
  ) => Promise<TextEdit[]>;
  prepareRename: (uri: string, position: Position) => Promise<Range | null>;
  rename: (
    uri: string,
    position: Position,
    newName: string,
  ) => Promise<WorkspaceEdit | null>;
  applyEdit: (edit: WorkspaceEdit) => Promise<ApplyWorkspaceEditResponse>;
  sendRequest: <T = unknown>(
    method: string,
    params?: Record<string, unknown>,
  ) => Promise<T>;
  on(
    event: "diagnostics",
    listener: (params: PublishDiagnosticsParams) => void,
  ): void;
  on(event: string, listener: (...args: unknown[]) => void): void;
  emit(event: "diagnostics", params: PublishDiagnosticsParams): boolean;
  emit(event: string, ...args: unknown[]): boolean;
  waitForDiagnostics: (
    fileUri: string,
    timeout?: number,
  ) => Promise<Diagnostic[]>;
  getDiagnosticSupport: () => {
    pushDiagnostics: boolean;
    pullDiagnostics: boolean;
  };
  getServerCapabilities: () => ServerCapabilities | undefined;
};
