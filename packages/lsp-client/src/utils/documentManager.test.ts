import { describe, expect, it, vi } from "vite-plus/test";
import type { LSPClient } from "../core/client.ts";
import { DocumentManager } from "../managers/document-manager.ts";
import { createLSPSymbolProvider } from "../providers.ts";
import { withLSPOperation } from "../client/lspOperations.ts";
import { waitForDiagnosticsWithRetry } from "../diagnostics/utils.ts";
import { withTemporaryDocument } from "./documentManager.ts";

const URI = "file:///a.ts";

function createClient() {
  const documents = new DocumentManager();
  const send = vi.fn();
  const client = {
    openDocument: (uri: string, text: string) =>
      documents.openDocument(uri, text, send),
    closeDocument: (uri: string) => documents.closeDocument(uri, send),
    isDocumentOpen: (uri: string) => documents.isDocumentOpen(uri),
    getDocumentText: (uri: string) => documents.getDocumentText(uri),
    updateDocument: (uri: string, text: string) =>
      documents.updateDocument(uri, text, send),
    getDiagnostics: () => [],
    getDocumentSymbols: async () => [],
  } as unknown as LSPClient;
  const sent = () => send.mock.calls.map(([method]) => method);
  return { client, documents, send, sent };
}

const operations: Array<[string, (client: LSPClient) => Promise<unknown>]> = [
  [
    "withTemporaryDocument",
    (client) => withTemporaryDocument(client, URI, "new", async () => {}),
  ],
  [
    "withLSPOperation",
    (client) =>
      withLSPOperation({
        client,
        fileUri: URI,
        fileContent: "new",
        operation: async () => {},
      }),
  ],
  [
    "waitForDiagnosticsWithRetry",
    async (client) => {
      await waitForDiagnosticsWithRetry(client, URI, "new", undefined, {
        timeout: 20,
      });
      client.closeDocument(URI);
    },
  ],
  [
    "the symbol provider",
    (client) =>
      createLSPSymbolProvider(client, async () => "new").getDocumentSymbols(
        URI,
      ),
  ],
];

describe.each(operations)("%s", (_, run) => {
  it("should close the document that it opened", async () => {
    const { client, sent } = createClient();
    await run(client);
    expect(sent()).toEqual(["textDocument/didOpen", "textDocument/didClose"]);
  });

  it("should give an open document its content and leave it open", async () => {
    const { client, documents, sent } = createClient();
    client.openDocument(URI, "old");
    await run(client);
    expect(sent()).toEqual(["textDocument/didOpen", "textDocument/didChange"]);
    expect(documents.getDocumentText(URI)).toBe("new");
    expect(documents.isDocumentOpen(URI)).toBe(true);
  });

  it("should leave the document open until all are done with it", async () => {
    const { client, documents, sent } = createClient();
    client.openDocument(URI, "new");
    const running = [run(client), run(client)];
    await new Promise((resolve) => setImmediate(resolve)); // Until they open it
    client.closeDocument(URI);
    expect(documents.isDocumentOpen(URI)).toBe(true);
    await Promise.all(running);
    expect(sent()).toEqual(["textDocument/didOpen", "textDocument/didClose"]);
  });
});

it("should not go back to the text it started with while it waits for diagnostics", async () => {
  const { client, documents, sent } = createClient();
  client.openDocument(URI, "old");
  const waiting = waitForDiagnosticsWithRetry(client, URI, "old", undefined, {
    timeout: 1500,
  });
  client.updateDocument(URI, "renamed");
  await waiting;
  expect(sent().length).toBeGreaterThan(2);
  expect(documents.getDocumentText(URI)).toBe("renamed");
});

describe("DocumentManager", () => {
  it("should send nothing for a document that is open as it is", () => {
    const { client, sent } = createClient();
    client.openDocument(URI, "a");
    client.openDocument(URI, "a");
    expect(sent()).toEqual(["textDocument/didOpen"]);
  });
});
