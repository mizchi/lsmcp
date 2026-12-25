import type { LSPClient } from "../core/client.ts";

/**
 * Options for LSP operations
 */
interface LSPOperationOptions<T> {
  /** LSP client instance to use */
  client: LSPClient;

  /** File URI for the document */
  fileUri: string;

  /** File content to open in LSP */
  fileContent: string;

  /** Language ID (default: from client) */
  languageId?: string;

  /** Wait time after opening document (ms) */
  waitTime?: number;

  /** Timeout for the operation (ms) */
  timeout?: number;

  /** The actual LSP operation to perform */
  operation: (client: LSPClient) => Promise<T>;
}

/**
 * Executes an LSP operation with proper document lifecycle management
 *
 * @example
 * ```typescript
 * const hover = await withLSPOperation({
 *   client: myLspClient,
 *   fileUri: "file:///path/to/file.ts",
 *   fileContent: content,
 *   operation: (client) => client.getHover(fileUri, position)
 * });
 * ```
 */
export async function withLSPOperation<T>(
  options: LSPOperationOptions<T>,
): Promise<T> {
  const { client } = options;

  const {
    fileUri,
    fileContent,
    languageId,
    waitTime = 100,
    timeout = 5000,
    operation,
  } = options;

  // Open document with proper language ID
  const actualLanguageId = languageId || client.languageId || "plaintext";
  client.openDocument(fileUri, fileContent, actualLanguageId);

  let timer: NodeJS.Timeout | undefined;
  try {
    // Wait for LSP to process the document
    if (waitTime > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, waitTime));
    }

    // Execute the operation with timeout
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`LSP operation timed out after ${timeout}ms`));
      }, timeout);
    });
    return await Promise.race([operation(client), timeoutPromise]);
  } finally {
    clearTimeout(timer);
    client.closeDocument(fileUri);
  }
}
