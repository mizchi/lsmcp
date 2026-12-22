import { spawn } from "child_process";
import { join } from "path";
import { readFileSync } from "fs";
import { createLSPClient } from "@internal/lsp-client"; // from "lspClient.ts";
import type { LspClientConfig } from "../../src/config/schema.ts";
import {
  adapterCandidates,
  resolveAdapterCommand,
} from "../../src/presets/utils.ts";
import { spawnFirstWorking } from "../../src/utils/binFinder.ts";
import {
  processDefaultDiagnostics,
  processDeduplicatedDiagnostics,
} from "./diagnosticProcessors.ts";
import { waitForDiagnosticsWithRetry, isLargeFile } from "@internal/lsp-client"; // from "diagnosticUtils.ts";

// Helper to convert adapter to language config
function adapterToLanguageConfig(adapter: LspClientConfig): LspClientConfig {
  return adapter;
}

// Test helper to verify LSP connection
export async function testLspConnection(
  adapter: LspClientConfig,
  projectPath: string,
  checkFiles: string[],
): Promise<{ connected: boolean; diagnostics?: any[]; error?: string }> {
  // Doctor functionality has been removed

  try {
    // Start LSP server
    const config = adapterToLanguageConfig(adapter);
    const { lspClient: client } = await spawnFirstWorking(
      adapterCandidates(adapter, projectPath),
      { cwd: projectPath, stdio: ["pipe", "pipe", "pipe"] },
      async (lspProcess) => {
        const client = createLSPClient({
          rootPath: projectPath,
          process: lspProcess,
          languageId:
            adapter.baseLanguage || (adapter as any).presetId || "unknown",
          initializationOptions: config.initializationOptions as
            | Record<string, unknown>
            | undefined,
        });
        // This will throw if connection fails
        await client.start();
        return client;
      },
    );

    // Connection successful - wait a bit for initialization
    await new Promise<void>((resolve) => setTimeout(resolve, 2000));

    let allDiagnostics: any[] = [];

    // Open and check each file
    for (const checkFile of checkFiles) {
      const testFile = join(projectPath, checkFile);

      try {
        const fileContent = readFileSync(testFile, "utf8");
        const fileUri = `file://${testFile}`;

        // Use unified diagnostic wait logic
        const languageSpecific = {
          moonbit: { initialWait: 1000, maxPolls: 200, timeout: 5000 },
          deno: { initialWait: 800, maxPolls: 100, timeout: 3000 },
          default: isLargeFile(fileContent)
            ? { initialWait: 500, maxPolls: 100, timeout: 3000 }
            : { initialWait: 200, maxPolls: 60, timeout: 1000 },
        };

        const diagnostics = await waitForDiagnosticsWithRetry(
          client,
          fileUri,
          fileContent,
          adapter.baseLanguage,
          {
            forceRefresh: true,
            languageSpecific,
          },
        );

        // Filter to only errors and warnings
        const errorAndWarningDiagnostics = diagnostics.filter(
          (d: any) => d.severity === 1 || d.severity === 2,
        );

        // Use adapter-specific diagnostic processor if needed
        let processedDiagnostics;
        // Process diagnostics based on adapter configuration
        if (adapter.needsDiagnosticDeduplication) {
          processedDiagnostics = processDeduplicatedDiagnostics(
            errorAndWarningDiagnostics,
            checkFile,
            fileContent,
          );
        } else {
          processedDiagnostics = processDefaultDiagnostics(
            errorAndWarningDiagnostics,
            checkFile,
            fileContent,
          );
        }

        allDiagnostics.push(...processedDiagnostics);

        // Always close the document to avoid caching issues
        client.closeDocument(fileUri);
      } catch (e) {
        console.log(
          `[${adapter.id}] Could not get diagnostics for ${checkFile}: ${e}`,
        );
      }
    }

    await client.stop();

    return { connected: true, diagnostics: allDiagnostics };
  } catch (error: any) {
    return { connected: false, error: error.message || String(error) };
  }
}

// Test helper functions for setting up and tearing down LSP connections
let testClient: any = null;

export async function setupLSPForTest(root: string): Promise<any> {
  const { typescriptAdapter } = await import(
    "../../src/presets/typescript-language-server.ts"
  );
  const { command, args } = resolveAdapterCommand(typescriptAdapter, root);

  const lspProcess = spawn(command, args, {
    cwd: root,
    stdio: ["pipe", "pipe", "pipe"],
    shell: process.platform === "win32", // Use shell on Windows
  });

  testClient = createLSPClient({
    rootPath: root,
    process: lspProcess,
    languageId: "typescript",
    initializationOptions: typescriptAdapter.initializationOptions as
      | Record<string, unknown>
      | undefined,
  });

  await testClient.start();

  // Global client setting no longer needed

  return testClient;
}

export async function teardownLSPForTest(): Promise<void> {
  if (testClient) {
    await testClient.stop();
    testClient = null;

    // Global client clearing no longer needed
  }
}
