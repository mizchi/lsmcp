import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
  CallToolResult,
  GetPromptResult,
} from "@modelcontextprotocol/sdk/types.js";
import { ZodObject, type ZodType } from "zod";
import { createCompatibleTransport } from "./compatibleTransport.ts";
import type { McpToolDef, McpContext } from "@internal/types";
import { debugLogWithPrefix } from "./debugLog.ts";
import type { McpPromptDef } from "../mcp/prompts/promptDefinitions.ts";

/** An MCP server with the tools and prompts of lsmcp */
export class McpServerManager {
  private server: McpServer;
  private context?: McpContext;

  constructor(options: { name: string; version: string }) {
    this.server = new McpServer(options);
  }

  /** Set the context passed to every tool */
  setContext(context: McpContext): void {
    this.context = context;
  }

  registerTools(tools: McpToolDef<any>[]): void {
    for (const tool of tools) {
      this.server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: (tool.schema as ZodObject).shape,
        },
        (args) => this.callTool(tool, args),
      );
    }
  }

  private async callTool(
    tool: McpToolDef<any>,
    args: unknown,
  ): Promise<CallToolResult> {
    try {
      const text = await tool.execute(args, this.context);
      return { content: [{ type: "text", text }] };
    } catch (error) {
      debugLogWithPrefix(
        "MCP",
        `Tool execution error in ${tool.name}: ${error}`,
      );
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: `Error: ${message}` }],
        isError: true,
      };
    }
  }

  registerPrompts(prompts: McpPromptDef[]): void {
    for (const { name, description, argsShape, render } of prompts) {
      const toResult = (text: string): GetPromptResult => ({
        description,
        messages: [{ role: "user", content: { type: "text", text } }],
      });
      if (Object.keys(argsShape).length === 0) {
        this.server.registerPrompt(name, { description }, () =>
          toResult(render({})),
        );
      } else {
        this.server.registerPrompt(
          name,
          {
            description,
            // MCP prompt arguments are always strings
            argsSchema: argsShape as Record<
              string,
              ZodType<string | undefined>
            >,
          },
          (args) => toResult(render(args)),
        );
      }
    }
  }

  /** Start the server, over stdio unless another transport is given */
  async start(
    // The default handles protocol version format differences
    transport: Parameters<
      McpServer["connect"]
    >[0] = createCompatibleTransport(),
  ): Promise<void> {
    await this.server.connect(transport);
  }
}
