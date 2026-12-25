import type { LSPClient } from "@internal/lsp-client";

/**
 * Common LSP operation wrapper for opening document, executing operation, and closing
 */
export async function withLSPDocument<T>(
  client: LSPClient,
  fileUri: string,
  content: string,
  operation: () => Promise<T>,
  delay: number = 500,
): Promise<T> {
  // Open the document in LSP
  client.openDocument(fileUri, content);

  try {
    // Wait a bit for LSP to process the document
    await new Promise((resolve) => setTimeout(resolve, delay));

    // Execute the operation
    return await operation();
  } finally {
    // Close the document
    client.closeDocument(fileUri);
  }
}
