/**
 * LSP server runner functions
 */

import packageJson from "../package.json" with { type: "json" };
import { debugLog, errorLog } from "./utils/debugLog.ts";
import type { McpToolDef, McpContext } from "@internal/types";
import { ErrorContext, formatError } from "./utils/errorHandler.ts";
import { createLSPTools } from "./tools/lsp/createLspTools.ts";
import { highLevelTools, onboardingToolsList } from "./tools/toolLists.ts";
import { getSerenityToolsList } from "./tools/index.ts";
import { createGetSymbolDetailsTool } from "./tools/highlevel/indexTools.ts";
import { adapterCandidates, spawnFirstWorking } from "./utils/binFinder.ts";
import { type ExtendedLSMCPConfig } from "./config/loader.ts";
import { promptHandlers } from "./mcp/prompts/promptHandlers.ts";

export async function runLanguageServerWithConfig(config: ExtendedLSMCPConfig) {
  debugLog(
    `[lsmcp] runLanguageServerWithConfig called with config: ${JSON.stringify(
      config,
    )}`,
  );

  // Debug binFindStrategy
  if (config.binFindStrategy) {
    debugLog(
      `[lsmcp] binFindStrategy found: ${JSON.stringify(config.binFindStrategy)}`,
    );
  } else {
    debugLog(`[lsmcp] No binFindStrategy in config`);
  }

  try {
    const projectRoot = process.cwd();

    // Check required fields - bin OR binFindStrategy must be present
    if (!config.bin && !config.binFindStrategy) {
      throw new Error(
        `Missing 'bin' field in configuration. Please specify a language server command or binFindStrategy.`,
      );
    }

    const { createAndInitializeLSPClient, DEFAULT_READINESS_DELAY } =
      await import("@internal/lsp-client");
    const { lspProcess, lspClient, found } = await spawnFirstWorking(
      adapterCandidates(config, projectRoot),
      { cwd: projectRoot },
      (lspProcess) =>
        createAndInitializeLSPClient({
          rootPath: projectRoot,
          process: lspProcess,
          languageId: config.id || config.preset || "custom",
          initializationOptions: config.initializationOptions as
            | Record<string, unknown>
            | undefined,
          // The configured readinessCheckTimeout is used by `lsmcp index` only
          readinessDelay: config.serverCharacteristics
            ? DEFAULT_READINESS_DELAY
            : undefined,
        }),
    );

    // Create MCP context
    const mcpContext: McpContext = {
      lspClient: lspClient, // Direct LSPClient instance
      config: { ...config },
      languageId: config.preset || config.id || "custom",
    };

    // Start MCP server
    const { McpServerManager } = await import("./utils/mcpServerHelpers.ts");
    const server = new McpServerManager({
      name: `lsmcp (${config.name})`,
      version: packageJson.version,
    });

    // Set context in server
    server.setContext(mcpContext);

    // Create LSP tools, without those that the config lists as unsupported
    const unsupported = new Set(config.unsupported);
    const lspTools = createLSPTools(lspClient).filter(
      (tool) => !unsupported.has(tool.name),
    );

    const serenityTools = getSerenityToolsList(config);

    // Create get_symbol_details tool with LSP client
    const symbolDetailsTool = createGetSymbolDetailsTool(lspClient);

    const allTools: McpToolDef<any>[] = [
      ...lspTools,
      ...highLevelTools, // Analysis tools are always available
      symbolDetailsTool, // High-level tool for comprehensive symbol details
      ...serenityTools, // Serenity tools for symbol editing and memory (config-based)
      ...onboardingToolsList, // Onboarding tools for symbol indexing
    ];

    // Register tools with the server
    server.registerTools(allTools);

    // Register prompts with the server
    server.registerPrompts(promptHandlers);

    // Start the server
    await server.start();
    debugLog(`lsmcp MCP server connected for: ${config.name}`);

    // Handle LSP process errors
    const fullCommand =
      found.args.length > 0
        ? `${found.command} ${found.args.join(" ")}`
        : found.command;

    lspProcess.on("error", (error) => {
      const context: ErrorContext = {
        operation: "LSP server process",
        language: config.id,
        details: { command: fullCommand },
      };
      errorLog(formatError(error, context));
      process.exit(1);
    });

    lspProcess.on("exit", (code) => {
      if (code !== 0) {
        errorLog(`LSP server exited with code ${code}`);
        process.exit(code || 1);
      }
    });
  } catch (error) {
    const context: ErrorContext = {
      operation: "MCP server startup",
      language: config.id,
      details: { command: `${config.bin} ${config.args?.join(" ") || ""}` },
    };
    errorLog(formatError(error as Error, context));
    process.exit(1);
  }
}
