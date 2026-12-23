import type { LSPClient } from "@internal/lsp-client";
import type { McpToolDef } from "@internal/types";
import { createLSPTools } from "./lsp/createLspTools.ts";
import {
  highLevelTools,
  serenityToolsList,
  onboardingToolsList,
} from "./toolLists.ts";

/** Every tool, to be listed but not run: there is no language server */
export function getAllAvailableTools(): McpToolDef<any>[] {
  return [
    ...highLevelTools,
    ...createLSPTools({} as LSPClient),
    ...serenityToolsList,
    ...onboardingToolsList,
  ];
}
