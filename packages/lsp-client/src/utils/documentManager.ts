import type { LSPClient } from "../core/client.ts";

/**
 * Execute an operation with a temporarily opened LSP document
 *
 * This function handles the lifecycle of opening and closing a document
 * in the LSP server, ensuring proper cleanup even if the operation fails.
 * A document that was open before stays open.
 *
 * @param client - LSP client instance
 * @param fileUri - File URI for the document
 * @param content - Content of the document
 * @param operation - Async operation to execute while document is open
 * @param language - Optional language ID for the document
 * @returns Result of the operation
 */
export async function withTemporaryDocument<T>(
  client: LSPClient,
  fileUri: string,
  content: string,
  operation: () => Promise<T>,
  language?: string,
): Promise<T> {
  const wasOpen = client.isDocumentOpen(fileUri);
  // Open the document in LSP with language ID if provided
  client.openDocument(fileUri, content, language);

  try {
    // Wait a bit for LSP to process the document
    await new Promise((resolve) => setTimeout(resolve, 500));

    // Execute the operation
    return await operation();
  } finally {
    if (!wasOpen) {
      client.closeDocument(fileUri);
    }
  }
}
