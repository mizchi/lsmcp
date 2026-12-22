import {
  McpServer,
  type ToolCallback,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import type { GetPromptResult } from "@modelcontextprotocol/sdk/types.js";
import { z, ZodObject, type ZodType } from "zod";
import { createCompatibleTransport } from "./compatibleTransport.ts";
import type { McpToolDef, McpContext } from "@internal/types";
import type { FileSystemApi } from "@internal/types";
import { debugLogWithPrefix } from "./debugLog.ts";
import type { McpPromptDef } from "../mcp/prompts/promptDefinitions.ts";

/**
 * MCP Server configuration options
 */
export interface McpServerOptions {
  name: string;
  version: string;
  description?: string;
  capabilities?: {
    tools?: boolean;
    resources?: boolean;
    prompts?: boolean;
  };
  fileSystemApi?: FileSystemApi;
}

/**
 * MCP Server state
 */
export interface McpServerState {
  server: McpServer;
  tools: Map<string, McpToolDef<ZodType>>;
  defaultRoot?: string;
  fileSystemApi?: FileSystemApi;
  context?: McpContext;
}

/**
 * Convert a string-returning handler to MCP response format with error handling
 */
export function toMcpToolHandler<T>(
  handler: (args: T, context?: McpContext) => Promise<string> | string,
  context?: McpContext,
): (args: T, extra?: any) => Promise<any> {
  return async (args: T, _extra?: any) => {
    try {
      const message = await handler(args, context);
      return {
        content: [
          {
            type: "text",
            text: message,
          },
        ],
      };
    } catch (error) {
      debugLogWithPrefix(
        "MCP",
        `Tool execution error in ${
          (handler as any).name || "unknown"
        }: ${error}`,
      );

      const errorMessage =
        error instanceof Error ? error.message : String(error);

      return {
        content: [
          {
            type: "text",
            text: `Error: ${errorMessage}`,
          },
        ],
        isError: true,
      };
    }
  };
}

/**
 * Create an MCP server instance
 */
export function createMcpServer(options: McpServerOptions): McpServerState {
  const server = new McpServer({
    name: options.name,
    version: options.version,
  });

  return {
    server,
    tools: new Map(),
    defaultRoot: undefined,
    fileSystemApi: options.fileSystemApi,
  };
}

/**
 * Set default root directory for tools that accept a root parameter
 */
export function setDefaultRoot(state: McpServerState, root: string): void {
  state.defaultRoot = root;
}

/**
 * Register a tool with the server
 */
export function registerTool<S extends ZodType>(
  state: McpServerState,
  tool: McpToolDef<S>,
): void {
  state.tools.set(tool.name, tool as unknown as McpToolDef<ZodType>);
  _registerToolWithServer(state, tool);
}

/**
 * Register multiple tools at once
 */
export function registerTools(
  state: McpServerState,
  tools: McpToolDef<ZodType>[],
): void {
  for (const tool of tools) {
    registerTool(state, tool);
  }
}

/**
 * Register prompts with the server
 */
export function registerPrompts(
  state: McpServerState,
  prompts: McpPromptDef[],
): void {
  for (const { name, description, argsShape, render } of prompts) {
    const toResult = (text: string): GetPromptResult => ({
      description,
      messages: [{ role: "user", content: { type: "text", text } }],
    });
    if (Object.keys(argsShape).length === 0) {
      state.server.registerPrompt(name, { description }, () =>
        toResult(render({})),
      );
    } else {
      state.server.registerPrompt(
        name,
        {
          description,
          // MCP prompt arguments are always strings
          argsSchema: argsShape as Record<string, ZodType<string | undefined>>,
        },
        (args) => toResult(render(args)),
      );
    }
  }
}

/**
 * Start the server with stdio transport
 */
export async function startServer(state: McpServerState): Promise<void> {
  // Use compatible transport that handles protocol version format differences
  const transport = createCompatibleTransport();
  await state.server.connect(transport);
}

/**
 * Get the underlying MCP server instance
 */
export function getServer(state: McpServerState): McpServer {
  return state.server;
}

/**
 * Internal method to register tool with MCP server
 */
function _registerToolWithServer<S extends ZodType>(
  state: McpServerState,
  tool: McpToolDef<S>,
): void {
  // Check if the schema is a ZodObject to extract shape
  if (tool.schema instanceof ZodObject) {
    const schemaShape = tool.schema.shape;

    // Create a wrapper handler that adds default root if not provided
    const wrappedHandler = (args: z.infer<S>) => {
      if (state.defaultRoot && "root" in schemaShape) {
        const given = args as Record<string, unknown>;
        return tool.execute(
          { ...given, root: given.root || state.defaultRoot } as z.infer<S>,
          state.context,
        );
      }
      return tool.execute(args, state.context);
    };

    state.server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: schemaShape },
      // The SDK infers args from the shape, which is erased for a generic S
      toMcpToolHandler(wrappedHandler, state.context) as ToolCallback<
        typeof schemaShape
      >,
    );
  } else {
    // For non-ZodObject schemas, register without shape
    state.server.registerTool(
      tool.name,
      { description: tool.description },
      toMcpToolHandler(tool.execute) as ToolCallback,
    );
  }
}

/**
 * Create an MCP server manager for convenience
 */
export interface McpServerManager {
  state: McpServerState;
  setDefaultRoot: (root: string) => void;
  setContext: (context: McpContext) => void;
  registerTool: <S extends ZodType>(tool: McpToolDef<S>) => void;
  registerTools: (tools: McpToolDef<ZodType>[]) => void;
  registerPrompts: (prompts: McpPromptDef[]) => void;
  start: () => Promise<void>;
  getServer: () => McpServer;
}

/**
 * Create an MCP server manager with bound methods
 */
export function createMcpServerManager(
  options: McpServerOptions,
): McpServerManager {
  const state = createMcpServer(options);

  return {
    state,
    setDefaultRoot: (root: string) => setDefaultRoot(state, root),
    setContext: (context: McpContext) => {
      state.context = context;
    },
    registerTool: <S extends ZodType>(tool: McpToolDef<S>) =>
      registerTool(state, tool),
    registerTools: (tools: McpToolDef<ZodType>[]) =>
      registerTools(state, tools),
    registerPrompts: (prompts: McpPromptDef[]) =>
      registerPrompts(state, prompts),
    start: () => startServer(state),
    getServer: () => getServer(state),
  };
}
