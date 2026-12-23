import type { LSPClient } from "../protocol/types/index.ts";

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

  /** Override server characteristics for this operation */
  serverCharacteristics?: any;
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

  if (!client) {
    throw new Error("LSP client not provided");
  }

  // Default characteristics
  const defaultCharacteristics = {
    documentOpenDelay: 100,
    operationTimeout: 5000,
  };

  const characteristics =
    options.serverCharacteristics || defaultCharacteristics;

  const {
    fileUri,
    fileContent,
    languageId,
    waitTime = characteristics.documentOpenDelay,
    timeout = characteristics.operationTimeout,
    operation,
  } = options;

  // Open document with proper language ID
  const actualLanguageId = languageId || client.languageId || "plaintext";
  client.openDocument(fileUri, fileContent, actualLanguageId);

  // Wait for LSP to process the document
  if (waitTime > 0) {
    await new Promise<void>((resolve) => setTimeout(resolve, waitTime));
  }

  // Execute the operation with timeout
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`LSP operation timed out after ${timeout}ms`));
    }, timeout);
  });

  try {
    return await Promise.race([operation(client), timeoutPromise]);
  } finally {
    clearTimeout(timer);
  }
}
