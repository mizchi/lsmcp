import { describe, expect, it, vi } from "vite-plus/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { getAvailableTools } from "../../tools/getAllTools.ts";
import { McpServerManager } from "../../utils/mcpServerHelpers.ts";
import { getServerPrompts, promptHandlers } from "./promptHandlers.ts";

describe("MCP prompts", () => {
  it("only refer to tools that exist", async () => {
    const tools = getAvailableTools().map((tool) => tool.name);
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

  it("say which of their tools the server does not have", () => {
    const tools = getAvailableTools().map((tool) => tool.name);
    const [onboarding] = getServerPrompts(
      tools.filter((name) => name !== "write_memory"),
    );
    expect(onboarding.render({})).toContain(
      "this server does not have `write_memory`.",
    );
    for (const prompt of getServerPrompts(tools)) {
      expect(prompt.render({})).not.toContain("does not have");
      expect(
        prompt.render({ goal: "Review `parse_config`", projectPath: "`a_b`" }),
      ).not.toContain("does not have");
    }
  });

  it("do not need the working directory where a project is given", () => {
    const cwd = vi.spyOn(process, "cwd").mockImplementation(() => {
      throw new Error("no such directory");
    });
    try {
      for (const prompt of getServerPrompts([])) {
        expect(prompt.render({ projectPath: "/work/app" })).toContain(
          "does not have",
        );
      }
    } finally {
      cwd.mockRestore();
    }
  });

  it("are listed and rendered over MCP", async () => {
    const manager = new McpServerManager({ name: "test", version: "0.0.0" });
    manager.registerPrompts(promptHandlers);
    const client = new Client({ name: "client", version: "0.0.0" });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await manager.start(serverSide);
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
