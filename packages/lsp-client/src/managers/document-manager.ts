/**
 * LSP document management
 */

import type {
  DidOpenTextDocumentParams,
  DidChangeTextDocumentParams,
  DidCloseTextDocumentParams,
  VersionedTextDocumentIdentifier,
} from "../protocol/types/index.ts";

interface OpenDocument {
  version: number;
  /** The text the server was last given */
  text: string;
}

export class DocumentManager {
  private openDocuments = new Map<string, OpenDocument>();

  /**
   * Open a document in the LSP server, or give it the content when it is
   * already open with another one
   */
  openDocument(
    uri: string,
    content: string,
    sendNotification: (method: string, params: unknown) => void,
    languageId?: string,
  ): void {
    const document = this.openDocuments.get(uri);
    if (document) {
      if (document.text !== content) {
        this.updateDocument(uri, content, sendNotification);
      }
      return;
    }

    const params: DidOpenTextDocumentParams = {
      textDocument: {
        uri,
        languageId: languageId || "typescript",
        version: 1,
        text: content,
      },
    };

    sendNotification("textDocument/didOpen", params);
    this.openDocuments.set(uri, { version: 1, text: content });
  }

  /**
   * Close a document in the LSP server
   */
  closeDocument(
    uri: string,
    sendNotification: (method: string, params: unknown) => void,
  ): void {
    if (!this.openDocuments.has(uri)) {
      return; // Not open
    }

    const params: DidCloseTextDocumentParams = {
      textDocument: { uri },
    };

    sendNotification("textDocument/didClose", params);
    this.openDocuments.delete(uri);
  }

  /**
   * Update document content
   */
  updateDocument(
    uri: string,
    content: string,
    sendNotification: (method: string, params: unknown) => void,
    version?: number,
  ): void {
    const document = this.openDocuments.get(uri);
    if (!document) {
      throw new Error(`Document ${uri} is not open`);
    }

    const newVersion = version ?? document.version + 1;

    const params: DidChangeTextDocumentParams = {
      textDocument: {
        uri,
        version: newVersion,
      } as VersionedTextDocumentIdentifier,
      contentChanges: [{ text: content }],
    };

    sendNotification("textDocument/didChange", params);
    this.openDocuments.set(uri, { version: newVersion, text: content });
  }

  /**
   * Check if a document is open
   */
  isDocumentOpen(uri: string): boolean {
    return this.openDocuments.has(uri);
  }

  getDocumentText(uri: string): string | undefined {
    return this.openDocuments.get(uri)?.text;
  }
}
