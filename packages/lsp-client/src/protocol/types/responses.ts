/**
 * LSP Response types
 */

// Server capabilities
export interface ServerCapabilities {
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

export interface InitializeResult {
  capabilities: ServerCapabilities;
  serverInfo?: {
    name: string;
    version?: string;
  };
}

// Apply workspace edit response
export interface ApplyWorkspaceEditResponse {
  applied: boolean;
  failureReason?: string;
  failedChange?: number;
}

// Type guard helpers
