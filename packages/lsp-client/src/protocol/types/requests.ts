/**
 * LSP Request parameter types
 */

import { DocumentUri, Position, integer } from "@internal/types";

// Base types
export interface TextDocumentIdentifier {
  uri: DocumentUri;
}

export interface TextDocumentPositionParams {
  textDocument: TextDocumentIdentifier;
  position: Position;
}

interface TextDocumentItem {
  uri: DocumentUri;
  languageId: string;
  version: integer;
  text: string;
}

export interface VersionedTextDocumentIdentifier extends TextDocumentIdentifier {
  version: integer;
}

// Initialize params
interface WorkspaceFolder {
  uri: DocumentUri;
  name: string;
}

interface ClientCapabilities {
  textDocument?: {
    synchronization?: {
      dynamicRegistration?: boolean;
      willSave?: boolean;
      willSaveWaitUntil?: boolean;
      didSave?: boolean;
    };
    publishDiagnostics?: {
      relatedInformation?: boolean;
    };
    definition?: {
      linkSupport?: boolean;
    };
    references?: Record<string, unknown>;
    hover?: {
      contentFormat?: string[];
    };
    completion?: {
      completionItem?: {
        snippetSupport?: boolean;
      };
    };
    documentSymbol?: {
      hierarchicalDocumentSymbolSupport?: boolean;
    };
  };
  workspace?: {
    workspaceFolders?: boolean;
    configuration?: boolean;
    applyEdit?: boolean;
  };
}

export interface InitializeParams {
  processId: number | null;
  clientInfo?: {
    name: string;
    version?: string;
  };
  locale?: string;
  rootPath?: string | null;
  rootUri: DocumentUri | null;
  workspaceFolders?: WorkspaceFolder[] | null;
  capabilities: ClientCapabilities;
  initializationOptions?: Record<string, unknown>;
}

// Document change params
export interface DidOpenTextDocumentParams {
  textDocument: TextDocumentItem;
}

interface TextDocumentContentChangeEvent {
  text: string;
}

export interface DidChangeTextDocumentParams {
  textDocument: VersionedTextDocumentIdentifier;
  contentChanges: TextDocumentContentChangeEvent[];
}

export interface DidCloseTextDocumentParams {
  textDocument: TextDocumentIdentifier;
}
