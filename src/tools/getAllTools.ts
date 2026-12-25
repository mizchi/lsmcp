import type { LSPClient } from "@internal/lsp-client";
import type { McpToolDef } from "@internal/types";
import { missingToolsNote } from "../mcp/prompts/missingTools.ts";
import { indexOnboardingTools } from "../features/memory/onboarding/onboardingTools.ts";
import {
  createGetSymbolDetailsTool,
  indexTools,
} from "./highlevel/indexTools.ts";
import { getSerenityToolsList, type ToolsConfig } from "./index.ts";
import { createLSPTools } from "./lsp/createLspTools.ts";

interface ServerToolsConfig extends ToolsConfig {
  /** Names of LSP tools to leave out */
  unsupported?: string[];
}

/** The tools without those named by --disable */
export function withoutDisabled(
  tools: McpToolDef<any>[],
  disabled: string[],
): McpToolDef<any>[] {
  return tools.filter((tool) => !disabled.includes(tool.name));
}

/**
 * The tool, with the language server told beforehand which files were changed
 * by others. It would answer from what it read before, and an edit based on
 * that ends up at the wrong place.
 */
function withFreshFiles(
  tool: McpToolDef<any>,
  client: LSPClient,
): McpToolDef<any> {
  return {
    ...tool,
    execute: async (args, context) => {
      await client.sendFileChanges();
      return tool.execute(args, context);
    },
  };
}

/** The tools that the server has with this configuration */
export function getServerTools(
  lspClient: LSPClient,
  config: ServerToolsConfig,
  disabled: string[] = [],
): McpToolDef<any>[] {
  const tools = withoutDisabled(
    [
      ...createLSPTools(lspClient)
        .filter((tool) => !config.unsupported?.includes(tool.name))
        .map((tool) => withFreshFiles(tool, lspClient)),
      ...indexTools,
      withFreshFiles(createGetSymbolDetailsTool(lspClient), lspClient),
      ...getSerenityToolsList(config),
      ...indexOnboardingTools,
    ],
    disabled,
  );
  const names = tools.map((tool) => tool.name);
  const guides: McpToolDef<any>[] = indexOnboardingTools;
  return tools.map((tool) =>
    guides.includes(tool)
      ? {
          ...tool,
          execute: async (args, context) =>
            (await tool.execute(args, context)) +
            missingToolsNote(await tool.execute({ root: "." }, context), names),
        }
      : tool,
  );
}

/**
 * The tools to be listed but not run, as there is no language server. Without
 * a configuration, every tool.
 */
export function getAvailableTools(
  config: ServerToolsConfig = {
    languageFeatures: { typescript: { enabled: true } },
  },
): McpToolDef<any>[] {
  return getServerTools({} as LSPClient, config);
}
