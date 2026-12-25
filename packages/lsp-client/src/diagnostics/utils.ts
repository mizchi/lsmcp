import type { Diagnostic } from "@internal/types";
import type { LSPClient } from "../core/client.ts";

interface DiagnosticWaitOptions {
  /** How long to wait in ms, in place of the language-specific settings */
  timeout?: number;
  pollInterval?: number;
  maxPolls?: number;
  initialWait?: number;
  forceRefresh?: boolean;
  languageSpecific?: {
    moonbit?: { initialWait: number; maxPolls: number; timeout: number };
    deno?: { initialWait: number; maxPolls: number; timeout: number };
    default?: { initialWait: number; maxPolls: number; timeout: number };
  };
}

/**
 * Wait for diagnostics with language-specific retry logic
 * Unified implementation for both test and production use. Opens the document,
 * which the caller has to close.
 */
export async function waitForDiagnosticsWithRetry(
  client: LSPClient,
  fileUri: string,
  fileContent: string,
  languageId?: string,
  options: DiagnosticWaitOptions = {},
): Promise<Diagnostic[]> {
  const {
    timeout,
    pollInterval = 50,
    forceRefresh = false,
    languageSpecific = {},
  } = options;

  const deadline = timeout ? Date.now() + timeout : Infinity;
  const sleep = (ms: number) =>
    new Promise<void>((resolve) =>
      setTimeout(resolve, Math.max(0, Math.min(ms, deadline - Date.now()))),
    );

  const wasOpen = client.isDocumentOpen(fileUri);
  client.openDocument(fileUri, fileContent, languageId);
  if (forceRefresh && wasOpen) {
    // Others use it, so it cannot be closed. This makes the server look again.
    client.updateDocument(fileUri, fileContent);
  }

  // Get language-specific settings
  const langSettings = getLanguageSettings(client.languageId, languageSpecific);
  const effectiveTimeout = timeout || langSettings.timeout;
  const initialWait = options.initialWait || langSettings.initialWait || 0;
  const maxPolls =
    options.maxPolls ||
    (timeout ? Math.ceil(timeout / pollInterval) : langSettings.maxPolls);

  // Initial wait if specified
  if (initialWait > 0) {
    await sleep(initialWait);
  }

  let diagnostics: Diagnostic[] = [];

  // Try event-driven approach first (if waitForDiagnostics is available)
  if (client.waitForDiagnostics) {
    try {
      const eventTimeout = Math.min(effectiveTimeout * 0.6, 3000);
      diagnostics = await client.waitForDiagnostics(fileUri, eventTimeout);

      // Special handling for Deno (sends empty diagnostics first)
      if (client.languageId === "deno" && diagnostics.length === 0) {
        await sleep(500);
        const currentDiagnostics = client.getDiagnostics(fileUri) || [];
        if (currentDiagnostics.length > 0) {
          diagnostics = currentDiagnostics;
        }
      }
    } catch {
      // Fall back to polling
    }
  }

  // Try pull diagnostics if available and no diagnostics yet
  if (diagnostics.length === 0 && client.pullDiagnostics) {
    try {
      await sleep(200);
      const pulled = client.pullDiagnostics(fileUri);
      diagnostics = timeout
        ? await Promise.race([pulled, sleep(timeout).then(() => [])])
        : await pulled;
    } catch {
      // Fall back to polling
    }
  }

  // Polling fallback
  if (diagnostics.length === 0) {
    for (let poll = 0; poll < maxPolls && Date.now() < deadline; poll++) {
      await sleep(pollInterval);
      diagnostics = client.getDiagnostics(fileUri) || [];

      if (diagnostics.length > 0) {
        break;
      }

      // Force document update every few polls
      if (poll > 0 && poll % 3 === 0) {
        // Another tool may have changed it since
        const text = client.getDocumentText(fileUri) ?? fileContent;
        client.updateDocument(fileUri, text);
      }
    }
  }

  return diagnostics;
}

/**
 * Get language-specific settings for diagnostics
 */
function getLanguageSettings(
  languageId: string | undefined,
  languageSpecific: DiagnosticWaitOptions["languageSpecific"] = {},
) {
  const defaults = {
    initialWait: 200,
    maxPolls: 60,
    timeout: 3000,
  };

  if (languageId === "moonbit" && languageSpecific.moonbit) {
    return languageSpecific.moonbit;
  }

  if (languageId === "deno" && languageSpecific.deno) {
    return languageSpecific.deno;
  }

  return languageSpecific.default || defaults;
}
