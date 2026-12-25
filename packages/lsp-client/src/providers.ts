/**
 * LSP-based symbol provider for code indexing
 */

import type { LSPClient } from "./core/client.ts";
import type { DocumentSymbol } from "@internal/types";
import { fixFSharpSymbolPositions } from "./utils/fsharp-position-fix.ts";

/**
 * Symbol provider interface required by code-indexer
 */
interface SymbolProvider {
  /** The symbols of a file, or null when they could not be found out */
  getDocumentSymbols(uri: string): Promise<DocumentSymbol[] | null>;
}

/**
 * LSP implementation of SymbolProvider
 */
class LSPSymbolProvider implements SymbolProvider {
  constructor(
    private client: LSPClient,
    private fileContentProvider: (uri: string) => Promise<string>,
    private languageId?: string,
  ) {}

  async getDocumentSymbols(uri: string): Promise<DocumentSymbol[] | null> {
    try {
      // Get file content
      const content = await this.fileContentProvider(uri);

      // Open document temporarily, unless it is open for something else
      const wasOpen = this.client.isDocumentOpen(uri);
      this.client.openDocument(uri, content);

      try {
        // Wait a bit for LSP to process
        await new Promise((resolve) => setTimeout(resolve, 200));

        // Get symbols
        let symbols = await this.client.getDocumentSymbols(uri);

        // Apply F# position fix if needed
        if (
          this.languageId === "fsharp" &&
          (uri.endsWith(".fs") || uri.endsWith(".fsi") || uri.endsWith(".fsx"))
        ) {
          symbols = fixFSharpSymbolPositions(
            symbols as DocumentSymbol[],
            content,
          );
        }

        // Cast to DocumentSymbol[] as code-indexer expects
        return symbols as DocumentSymbol[];
      } finally {
        if (!wasOpen) {
          this.client.closeDocument(uri);
        }
      }
    } catch {
      // Not an exception, which would report every such file as an error
      return null;
    }
  }
}

/**
 * Create an LSP-based symbol provider
 */
export function createLSPSymbolProvider(
  client: LSPClient,
  fileContentProvider: (uri: string) => Promise<string>,
  languageId?: string,
): SymbolProvider {
  return new LSPSymbolProvider(client, fileContentProvider, languageId);
}
