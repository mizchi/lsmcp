import { describe, expect, it } from "vite-plus/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { LSPClient } from "@internal/lsp-client";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { getAllAvailableTools } from "../../tools/getAllTools.ts";
import { createGetSymbolDetailsTool } from "../../tools/highlevel/indexTools.ts";
import { createMcpServerManager } from "../../utils/mcpServerHelpers.ts";
import { promptHandlers } from "./promptHandlers.ts";

describe("MCP prompts", () => {
  it("only refer to tools that exist", async () => {
    const tools = [
      ...(await getAllAvailableTools()),
      // Registered separately by the server runner
      createGetSymbolDetailsTool({} as LSPClient),
    ].map((tool) => tool.name);
    for (const prompt of promptHandlers) {
      const mentioned = [
        ...prompt.render({}).matchAll(/`([a-z]+(?:_[a-z]+)+)`/g),
      ].map((match) => match[1]);
      expect(mentioned.length).toBeGreaterThan(0);
      for (const name of mentioned) {
        expect(tools).toContain(name);
      }
    }
  });

  it("are listed and rendered over MCP", async () => {
    const manager = createMcpServerManager({ name: "test", version: "0.0.0" });
    manager.registerPrompts(promptHandlers);
    const client = new Client({ name: "client", version: "0.0.0" });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await manager.getServer().connect(serverSide);
    await client.connect(clientSide);

    const { prompts } = await client.listPrompts();
    expect(prompts.map((prompt) => prompt.name)).toEqual([
      "lsmcp_onboarding",
      "analyze_code",
      "symbol_search_guide",
    ]);

    const result = await client.getPrompt({
      name: "analyze_code",
      arguments: { projectPath: "/work/app", goal: "Find dead code" },
    });
    expect(result.messages[0].content).toMatchObject({
      type: "text",
      text: expect.stringMatching(/\/work\/app[\s\S]*Find dead code/),
    });

    // `arguments` is optional in the protocol
    for (const { name } of prompts) {
      expect((await client.getPrompt({ name })).messages).toHaveLength(1);
    }
    await client.close();
  });
});
