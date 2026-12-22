/**
 * MCP Prompt definitions for lsmcp
 */

import type { z, ZodRawShape } from "zod";

/**
 * MCP prompt definition. Clients send every argument as a string, so the
 * shape must accept strings.
 */
export interface McpPromptDef<S extends ZodRawShape = ZodRawShape> {
  name: string;
  description: string;
  argsShape: S;
  render: (args: z.infer<z.ZodObject<S>>) => string;
}

/**
 * Infer the argument types of a prompt, then erase them so that prompts can
 * be collected in one list
 */
export function createPrompt<S extends ZodRawShape>(
  prompt: McpPromptDef<S>,
): McpPromptDef {
  return prompt as unknown as McpPromptDef;
}
