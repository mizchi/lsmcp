/**
 * Main LSP Client implementation
 */

import type {
  Position,
  Location,
  LocationLink,
  Hover,
  Diagnostic,
  DocumentSymbol,
  SymbolInformation,
  CompletionItem,
  SignatureHelp,
  CodeAction,
  Command,
  TextEdit,
  WorkspaceEdit,
  Range,
  FormattingOptions,
  ServerCapabilities,
} from "../protocol/types/index.ts";
import type { LSPClientConfig } from "./state.ts";
import { createInitialState } from "./state.ts";
import { ConnectionHandler } from "./connection.ts";
import { LifecycleManager } from "./lifecycle.ts";
import { DocumentManager } from "../managers/document-manager.ts";
import { DiagnosticsManager } from "../managers/diagnostics.ts";
import { createFeatureCommands } from "../utils/features.ts";
import {
  applyWorkspaceEdit,
  findEditOutsideRoot,
} from "../managers/workspace.ts";
import { FileChanges } from "../managers/fileChanges.ts";
import { getLanguageIdFromPath } from "../utils/language.ts";
import { debug } from "../utils/debug.ts";
import type { FileSystemApi } from "@internal/types";

export interface LSPClient {
  languageId: string;
  rootPath: string;
  fileSystemApi: FileSystemApi;

  // Lifecycle
  start(): Promise<void>;
  stop(): Promise<void>;

  // Document management
  openDocument(uri: string, text: string, languageId?: string): void;
  closeDocument(uri: string): void;
  updateDocument(uri: string, text: string): void;
  isDocumentOpen(uri: string): boolean;
  getDocumentText(uri: string): string | undefined;
  /** Tell the server which files on disk changed since the last call */
  sendFileChanges(): Promise<void>;

  // LSP features
  findReferences(uri: string, position: Position): Promise<Location[]>;
  getDefinition(
    uri: string,
    position: Position,
  ): Promise<Location | Location[] | LocationLink[]>;
  getHover(uri: string, position: Position): Promise<Hover | null>;
  getDiagnostics(uri: string): Diagnostic[];
  pullDiagnostics(uri: string): Promise<Diagnostic[]>;
  getDocumentSymbols(
    uri: string,
  ): Promise<DocumentSymbol[] | SymbolInformation[]>;
  getWorkspaceSymbols(query: string): Promise<SymbolInformation[]>;
  getCompletion(uri: string, position: Position): Promise<CompletionItem[]>;
  getSignatureHelp(
    uri: string,
    position: Position,
  ): Promise<SignatureHelp | null>;
  getCodeActions(
    uri: string,
    range: Range,
    context?: { diagnostics?: Diagnostic[] },
  ): Promise<(Command | CodeAction)[]>;
  formatDocument(uri: string, options: FormattingOptions): Promise<TextEdit[]>;
  prepareRename(uri: string, position: Position): Promise<Range | null>;
  rename(
    uri: string,
    position: Position,
    newName: string,
  ): Promise<WorkspaceEdit | null>;
  applyEdit(
    edit: WorkspaceEdit,
  ): Promise<{ applied: boolean; failureReason?: string }>;

  // Advanced features
  sendRequest<T = unknown>(method: string, params?: unknown): Promise<T>;
  waitForDiagnostics(fileUri: string, timeout?: number): Promise<Diagnostic[]>;
  getDiagnosticSupport(): {
    pushDiagnostics: boolean;
    pullDiagnostics: boolean;
  };
  getServerCapabilities(): ServerCapabilities | undefined;
}

export function createLSPClient(config: LSPClientConfig): LSPClient {
  const state = createInitialState(config);
  const fileChanges = new FileChanges(config.rootPath);
  const documentManager = new DocumentManager();
  const applyEdit = (edit: WorkspaceEdit) =>
    applyWorkspaceEdit(edit, state.fileSystemApi, documentManager, (m, p) =>
      connection.sendNotification(m, p),
    );
  const connection = new ConnectionHandler(state, {
    // Edits the server asks for on its own must stay inside the project; none
    // of the edit is applied otherwise
    applyEdit: async (edit) => {
      const outside = await findEditOutsideRoot(edit, state.rootPath);
      return outside === undefined
        ? applyEdit(edit)
        : {
            applied: false,
            failureReason: `Outside the project root: ${outside}`,
          };
    },
  });
  const lifecycle = new LifecycleManager(state, connection, config);
  const diagnosticsManager = new DiagnosticsManager(state.eventEmitter);
  const commands = createFeatureCommands();

  // Create the client interface
  const client: LSPClient = {
    languageId: state.languageId,
    rootPath: state.rootPath,
    fileSystemApi: state.fileSystemApi,

    // Lifecycle
    // Look at the files before the server reads any
    start: () => lifecycle.start(() => fileChanges.take()),
    async sendFileChanges() {
      const changes = await fileChanges.take();
      if (changes.length > 0) {
        connection.sendNotification("workspace/didChangeWatchedFiles", {
          changes,
        });
      }
    },
    stop: () => lifecycle.stop(),

    // Document management
    openDocument(uri: string, text: string, languageId?: string): void {
      const actualLanguageId =
        languageId || getLanguageIdFromPath(uri) || state.languageId;
      if (documentManager.getDocumentText(uri) !== text) {
        diagnosticsManager.clearDiagnostics(uri); // They are of another text
      }
      documentManager.openDocument(
        uri,
        text,
        connection.sendNotification.bind(connection),
        actualLanguageId,
      );
    },

    closeDocument(uri: string): void {
      const isClosed = documentManager.closeDocument(
        uri,
        connection.sendNotification.bind(connection),
      );
      if (isClosed) {
        diagnosticsManager.clearDiagnostics(uri);
      }
    },

    updateDocument(uri: string, text: string): void {
      documentManager.updateDocument(
        uri,
        text,
        connection.sendNotification.bind(connection),
      );
    },

    isDocumentOpen(uri: string): boolean {
      return documentManager.isDocumentOpen(uri);
    },

    getDocumentText(uri: string): string | undefined {
      return documentManager.getDocumentText(uri);
    },

    // LSP features - delegated to feature modules
    async findReferences(uri: string, position: Position): Promise<Location[]> {
      const params = commands.references.buildParams({
        uri,
        position,
        includeDeclaration: true,
      });
      const result = await connection.sendRequest<Location[] | null>(
        commands.references.method,
        params,
      );
      return commands.references.processResponse(result);
    },

    async getDefinition(
      uri: string,
      position: Position,
    ): Promise<Location | Location[] | LocationLink[]> {
      const params = commands.definition.buildParams({ uri, position });
      debug(
        "[lspClient] Sending textDocument/definition request:",
        JSON.stringify(params, null, 2),
      );
      const result = await connection.sendRequest(
        commands.definition.method,
        params,
      );
      debug(
        "[lspClient] Received definition response:",
        JSON.stringify(result, null, 2),
      );
      return commands.definition.processResponse(result);
    },

    async getHover(uri: string, position: Position): Promise<Hover | null> {
      const params = commands.hover.buildParams({ uri, position });
      const result = await connection.sendRequest(
        commands.hover.method,
        params,
      );
      return commands.hover.processResponse(result);
    },

    getDiagnostics(uri: string): Diagnostic[] {
      return diagnosticsManager.getDiagnostics(uri);
    },

    async pullDiagnostics(uri: string): Promise<Diagnostic[]> {
      return diagnosticsManager.pullDiagnostics(
        uri,
        connection.sendRequest.bind(connection),
      );
    },

    async getDocumentSymbols(
      uri: string,
    ): Promise<DocumentSymbol[] | SymbolInformation[]> {
      try {
        const params = commands.documentSymbols.buildParams({ uri });
        const result = await connection.sendRequest(
          commands.documentSymbols.method,
          params,
        );
        return commands.documentSymbols.processResponse(result);
      } catch (error: unknown) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        if (
          errorMessage.includes("Unhandled method") ||
          errorMessage.includes("Method not found")
        ) {
          debug("LSP server doesn't support document symbols");
          throw new Error(
            "Document symbols not supported by this language server",
          );
        }
        throw error;
      }
    },

    async getWorkspaceSymbols(query: string): Promise<SymbolInformation[]> {
      const params = { query };
      const result = await connection.sendRequest<SymbolInformation[] | null>(
        "workspace/symbol",
        params,
      );
      return result ?? [];
    },

    async getCompletion(
      uri: string,
      position: Position,
    ): Promise<CompletionItem[]> {
      const params = commands.completion.buildParams({ uri, position });
      const result = await connection.sendRequest(
        commands.completion.method,
        params,
      );
      return commands.completion.processResponse(result);
    },

    async getSignatureHelp(
      uri: string,
      position: Position,
    ): Promise<SignatureHelp | null> {
      const params = commands.signatureHelp.buildParams({ uri, position });
      const result = await connection.sendRequest(
        commands.signatureHelp.method,
        params,
      );
      return commands.signatureHelp.processResponse(result);
    },

    async getCodeActions(
      uri: string,
      range: Range,
      context?: { diagnostics?: Diagnostic[] },
    ): Promise<(Command | CodeAction)[]> {
      const params = commands.codeAction.buildParams({
        uri,
        range,
        diagnostics: context?.diagnostics,
      });
      const result = await connection.sendRequest(
        commands.codeAction.method,
        params,
      );
      return commands.codeAction.processResponse(result);
    },

    async formatDocument(
      uri: string,
      options: FormattingOptions,
    ): Promise<TextEdit[]> {
      const params = commands.formatting.buildParams({ uri, options });
      const result = await connection.sendRequest(
        commands.formatting.method,
        params,
      );
      return commands.formatting.processResponse(result);
    },

    async prepareRename(
      uri: string,
      position: Position,
    ): Promise<Range | null> {
      const params = commands.prepareRename.buildParams({ uri, position });
      try {
        const result = await connection.sendRequest(
          commands.prepareRename.method,
          params,
        );
        return commands.prepareRename.processResponse(result);
      } catch {
        return null;
      }
    },

    async rename(
      uri: string,
      position: Position,
      newName: string,
    ): Promise<WorkspaceEdit | null> {
      const params = commands.rename.buildParams({ uri, position, newName });
      try {
        const result = await connection.sendRequest(
          commands.rename.method,
          params,
        );
        return commands.rename.processResponse(result);
      } catch (error: unknown) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        if (
          errorMessage.includes("Unhandled method") ||
          errorMessage.includes("Method not found")
        ) {
          debug("LSP server doesn't support rename");
          return null;
        }
        throw error;
      }
    },

    applyEdit,

    // Advanced features
    sendRequest: connection.sendRequest.bind(connection),

    waitForDiagnostics(
      fileUri: string,
      timeout: number = 2000,
    ): Promise<Diagnostic[]> {
      return diagnosticsManager.waitForDiagnostics(fileUri, timeout);
    },

    getDiagnosticSupport(): {
      pushDiagnostics: boolean;
      pullDiagnostics: boolean;
    } {
      return DiagnosticsManager.getDiagnosticSupport(state.serverCapabilities);
    },

    getServerCapabilities(): ServerCapabilities | undefined {
      return lifecycle.getServerCapabilities();
    },
  };

  return client;
}

/** Create an LSP client and wait until its server is initialized */
export async function createAndInitializeLSPClient(
  config: LSPClientConfig,
): Promise<LSPClient> {
  const client = createLSPClient(config);
  await client.start();
  return client;
}
