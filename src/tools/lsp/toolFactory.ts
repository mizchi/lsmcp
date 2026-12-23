import { z, type ZodType } from "zod";
import type { Result } from "neverthrow";
import type { McpToolDef } from "@internal/types";

/**
 * Options for creating a tool with the factory
 */
interface CreateToolOptions<TSchema extends ZodType, TSuccess> {
  /** Tool name as it appears in MCP */
  name: string;

  /** Tool description */
  description: string;

  /** Zod schema for input validation */
  schema: TSchema;

  /** Main handler function that implements the tool logic */
  handler: (args: z.infer<TSchema>) => Promise<Result<TSuccess, string>>;

  /** Function to format success result into a string */
  formatSuccess: (result: TSuccess) => string;

  /** Language ID for error context */
  language: string;
}

/**
 * Factory function for creating LSP-based tools with language-aware error handling
 */
export function createLSPTool<TSchema extends ZodType, TSuccess>({
  name,
  description,
  schema,
  handler,
  formatSuccess,
  language,
}: CreateToolOptions<TSchema, TSuccess>): McpToolDef<TSchema> {
  return {
    name,
    description,
    schema,
    execute: async (args: z.infer<TSchema>) => {
      const result = await handler(args);
      if (result.isOk()) {
        return formatSuccess(result.value);
      }

      const error = result.error;
      if (error.includes("not running") || error.includes("not initialized")) {
        throw new Error(`LSP not running for ${language}: ${error}`);
      }
      if (error.includes("timeout") || error.includes("timed out")) {
        throw new Error(`LSP operation timeout for ${language}: ${error}`);
      }
      throw new Error(`LSP error for ${language}: ${error}`);
    },
  };
}
