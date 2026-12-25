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
  /** How many calls of openDocument have had no closeDocument yet */
  users: number;
}

export class DocumentManager {
  private openDocuments = new Map<string, OpenDocument>();

  /**
   * Open a document in the LSP server, or give it the content when it is
   * already open with another one. Each call needs one of closeDocument: the
   * server uses the content in place of the file for as long as it is open.
   */
  openDocument(
    uri: string,
    content: string,
    sendNotification: (method: string, params: unknown) => void,
    languageId?: string,
  ): void {
    const document = this.openDocuments.get(uri);
    if (document) {
      document.users++;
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
    this.openDocuments.set(uri, { version: 1, text: content, users: 1 });
  }

  /**
   * Close a document in the LSP server, unless others that opened it still
   * use it. Returns whether it is closed.
   */
  closeDocument(
    uri: string,
    sendNotification: (method: string, params: unknown) => void,
  ): boolean {
    const document = this.openDocuments.get(uri);
    if (!document) {
      return true; // Not open
    }
    document.users--;
    if (document.users > 0) {
      return false;
    }

    const params: DidCloseTextDocumentParams = {
      textDocument: { uri },
    };

    sendNotification("textDocument/didClose", params);
    this.openDocuments.delete(uri);
    return true;
  }

  /**
   * Update document content
   */
  updateDocument(
    uri: string,
    content: string,
    sendNotification: (method: string, params: unknown) => void,
  ): void {
    const document = this.openDocuments.get(uri);
    if (!document) {
      throw new Error(`Document ${uri} is not open`);
    }

    const newVersion = document.version + 1;

    const params: DidChangeTextDocumentParams = {
      textDocument: {
        uri,
        version: newVersion,
      } as VersionedTextDocumentIdentifier,
      contentChanges: [{ text: content }],
    };

    sendNotification("textDocument/didChange", params);
    document.version = newVersion;
    document.text = content;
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
