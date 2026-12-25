/**
 * MCP Prompt handlers for lsmcp
 */

import { platform } from "node:os";
import { z } from "zod";
import { missingToolsNote } from "./missingTools.ts";
import { createPrompt, type McpPromptDef } from "./promptDefinitions.ts";
import {
  symbolIndexOnboardingPrompt,
  symbolSearchGuidancePrompt,
} from "../../features/memory/onboarding/onboardingPrompts.ts";

const projectPath = z
  .string()
  .optional()
  .describe("Project root path (defaults to current working directory)");

const lsmcpOnboardingPrompt = createPrompt({
  name: "lsmcp_onboarding",
  description: "Guide for setting up lsmcp symbol indexing in your project",
  argsShape: { projectPath },
  render: (args) =>
    symbolIndexOnboardingPrompt({
      system: `${platform()} ${process.version}`,
      rootPath: args.projectPath || process.cwd(),
    }),
});

const analyzeCodePrompt = createPrompt({
  name: "analyze_code",
  description: "Systematic code analysis workflow using LSP integration",
  argsShape: {
    projectPath,
    goal: z
      .string()
      .optional()
      .describe("Specific analysis goal or focus area"),
    target: z
      .string()
      .optional()
      .describe("Directory or files to focus on (e.g., 'src/tools')"),
  },
  render: (args) => {
    const root = args.projectPath || process.cwd();
    return `Analyze this codebase with the lsmcp tools.

Project: ${root}
Goal: ${args.goal || "Find errors and analyze code quality"}
Target: ${args.target || "the whole project"}

Pass "root": "${root}" to every tool below. File paths are relative to it.

### 1. Understand the structure
- Run \`get_project_overview\` for the main components and statistics
- Run \`lsp_check_capabilities\` to see what the language server supports

### 2. Check for errors
- Run \`lsp_get_diagnostics\` on the files relevant to the goal
- Look at errors before warnings

### 3. Investigate symbols
- Find the relevant classes and functions with \`search_symbols\`
- Run \`get_symbol_details\` for the type, definition and references of a symbol
- Run \`lsp_get_hover\` where a type looks suspicious

### 4. Look for unused code
- Run \`lsp_find_references\` on exported symbols and note those without references

### 5. Report
- Findings grouped by severity, each with file:line and symbol name
- Impact: affected files and cross-module dependencies
- Recommended fixes in priority order`;
  },
});

const symbolSearchGuidePrompt = createPrompt({
  name: "symbol_search_guide",
  description: "Guide for symbol search and navigation in indexed codebases",
  argsShape: {},
  render: () => symbolSearchGuidancePrompt(),
});

export const promptHandlers: McpPromptDef[] = [
  lsmcpOnboardingPrompt,
  analyzeCodePrompt,
  symbolSearchGuidePrompt,
];

/** The prompts of a server that has these tools */
export function getServerPrompts(toolNames: string[]): McpPromptDef[] {
  return promptHandlers.map((prompt) => ({
    ...prompt,
    render: (args) =>
      prompt.render(args) +
      missingToolsNote(prompt.render({ projectPath: "." }), toolNames),
  }));
}
