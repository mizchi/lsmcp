import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");

describe("--disable", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-disable-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("should leave tools out of the server and of --list-tools", async () => {
    const args = [
      LSMCP,
      "-p",
      "typescript",
      "--disable",
      "write_memory, lsp_rename_symbol",
    ];
    const client = new Client({ name: "test", version: "0.0.0" });
    try {
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args,
          cwd: root,
          stderr: "ignore",
        }),
      );
      const names = (await client.listTools()).tools.map((tool) => tool.name);
      expect(names).toContain("read_memory");
      expect(names).not.toContain("write_memory");
      expect(names).not.toContain("lsp_rename_symbol");
      const result = await client
        .callTool({
          name: "write_memory",
          arguments: { root, memoryName: "a", content: "a" },
        })
        .catch(() => ({ isError: true }));
      expect(result.isError).toBe(true);

      const { messages } = await client.getPrompt({ name: "lsmcp_onboarding" });
      expect(messages[0].content).toMatchObject({
        text: expect.stringContaining("does not have `write_memory`"),
      });

      const { stdout } = spawnSync(
        process.execPath,
        [...args, "--list-tools"],
        { cwd: root, encoding: "utf-8" },
      );
      const listed = [...stdout.matchAll(/• (\w+)/g)].map((match) => match[1]);
      expect(listed.sort()).toEqual(names.sort());
    } finally {
      await client.close();
    }
  });

  it("should warn about names that no tool has", () => {
    const { stderr } = spawnSync(
      process.execPath,
      [LSMCP, "--list-tools", "--disable", "write_memory,writememory"],
      { cwd: root, encoding: "utf-8" },
    );
    expect(stderr).toContain("unknown tools: writememory");
  });
});
