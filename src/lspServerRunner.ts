/**
 * LSP server runner functions
 */

import packageJson from "../package.json" with { type: "json" };
import { debug as debugLog } from "./utils/mcpHelpers.ts";
import type { McpToolDef, McpContext } from "@internal/types";
import { ErrorContext, formatError } from "./utils/errorHandler.ts";
import { errorLog } from "./utils/debugLog.ts";
import { createLSPTools } from "./tools/lsp/createLspTools.ts";
import {
  filterUnsupportedTools,
  createCapabilityFilter,
} from "./tools/filterTools.ts";
import { highLevelTools, onboardingToolsList } from "./tools/toolLists.ts";
import { getSerenityToolsList } from "./tools/index.ts";
import { createGetSymbolDetailsTool } from "./tools/highlevel/indexTools.ts";
import { adapterCandidates } from "./presets/utils.ts";
import { spawnFirstWorking } from "./utils/binFinder.ts";
import { type ExtendedLSMCPConfig } from "./config/loader.ts";
import type { LspClientConfig } from "./config/schema.ts";
import { promptHandlers } from "./mcp/prompts/promptHandlers.ts";

export async function runLanguageServerWithConfig(
  config: ExtendedLSMCPConfig,
  _positionals: string[] = [],
  customEnv?: Record<string, string | undefined>,
) {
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

    // Convert ServerCharacteristics to IServerCharacteristics (with required fields)
    const serverChars = config.serverCharacteristics
      ? {
          documentOpenDelay:
            (config.serverCharacteristics as any).documentOpenDelay ?? 100,
          operationTimeout:
            (config.serverCharacteristics as any).operationTimeout ?? 30000,
          supportsIncrementalSync: (config.serverCharacteristics as any)
            .supportsIncrementalSync,
          supportsPullDiagnostics: (config.serverCharacteristics as any)
            .supportsPullDiagnostics,
        }
      : undefined;

    const { createAndInitializeLSPClient } =
      await import("@internal/lsp-client");
    const { lspProcess, lspClient, found } = await spawnFirstWorking(
      adapterCandidates(
        {
          id: config.id || config.preset || "custom",
          name: config.name || config.preset || "Custom LSP",
          bin: config.bin,
          args: config.args || [],
          files: config.files || [],
          binFindStrategy: config.binFindStrategy,
        } as LspClientConfig,
        projectRoot,
      ),
      { cwd: projectRoot, env: { ...process.env, ...customEnv } },
      (lspProcess) =>
        createAndInitializeLSPClient(
          projectRoot,
          lspProcess,
          config.id || config.preset || "custom",
          config.initializationOptions,
          serverChars,
        ),
    );

    // Create file system API using Node.js implementation
    const { NodeFileSystemApi } =
      await import("./infrastructure/NodeFileSystemApi.ts");
    const fileSystemApi = new NodeFileSystemApi();

    // Create MCP context
    const mcpContext: McpContext = {
      lspClient: lspClient, // Direct LSPClient instance
      fs: fileSystemApi,
      config: { ...config },
      languageId: config.preset || config.id || "custom",
    };

    // Start MCP server
    const { createMcpServerManager } =
      await import("./utils/mcpServerHelpers.ts");
    const server = createMcpServerManager({
      name: `lsmcp (${config.name})`,
      version: packageJson.version,
    });

    // Set context in server
    server.setContext(mcpContext);

    // Create capability filter
    const capabilityFilter = createCapabilityFilter();

    // Create LSP tools with the adapter
    const lspTools = createLSPTools(lspClient);

    // Register all tools (filtered by unsupported list AND capabilities)
    let filteredLspTools = filterUnsupportedTools(lspTools, config.unsupported);

    // Apply capability-based filtering
    filteredLspTools = capabilityFilter.filterTools(filteredLspTools);

    // Get Serenity tools based on config
    const serenityToolsConfig: any = {};
    if (config.languageFeatures) {
      serenityToolsConfig.languageFeatures = config.languageFeatures;
    }
    const serenityTools = getSerenityToolsList(
      Object.keys(serenityToolsConfig).length > 0
        ? serenityToolsConfig
        : undefined,
    );

    // Create get_symbol_details tool with LSP client
    const symbolDetailsTool = createGetSymbolDetailsTool(lspClient);

    const allTools: McpToolDef<any>[] = [
      ...filteredLspTools,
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
