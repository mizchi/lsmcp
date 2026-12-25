import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";
import type { LSPClient } from "@internal/lsp-client";
import { getAvailableTools, getServerTools } from "./getAllTools.ts";

/** The names of its arguments, with "?" after those that can be left out */
function argumentsOf(schema: z.ZodType): string[] {
  const { properties = {}, required = [] } = z.toJSONSchema(schema, {
    io: "input",
  });
  return Object.keys(properties).map((name) =>
    required.includes(name) ? name : `${name}?`,
  );
}

describe("getAvailableTools", () => {
  it("should only have the TypeScript tools where these are enabled", () => {
    const names = getAvailableTools({}).map((tool) => tool.name);
    expect(names).toContain("get_symbol_details");
    expect(names).not.toContain("resolve_symbol");
    expect(getAvailableTools().map((tool) => tool.name)).toContain(
      "resolve_symbol",
    );
  });

  it("should leave out the LSP tools that are unsupported", () => {
    const names = getAvailableTools({ unsupported: ["lsp_get_hover"] }).map(
      (tool) => tool.name,
    );
    expect(names).not.toContain("lsp_get_hover");
    expect(names).toContain("lsp_get_definitions");
  });
});

describe("getServerTools", () => {
  it("should not send to tools that the server does not have", async () => {
    const guide = async (
      unsupported: string[],
      disabled: string[],
      root = "/work/app",
    ) =>
      await getServerTools({} as LSPClient, { unsupported }, disabled)
        .find((tool) => tool.name === "index_onboarding")
        ?.execute({ root });
    expect(await guide([], [])).not.toContain("does not have");
    expect(await guide([], [], "`a_b`")).not.toContain("does not have");
    expect(
      await guide(["lsp_get_document_symbols"], ["write_memory"]),
    ).toContain(
      "this server does not have `lsp_get_document_symbols`, `write_memory`.",
    );
  });
});

describe("docs/TOOL_REFERENCE.md", () => {
  it("should have each tool with its arguments", () => {
    const text = readFileSync(
      new URL("../../docs/TOOL_REFERENCE.md", import.meta.url),
      "utf-8",
    );
    const documented = Object.fromEntries(
      text
        .split(/^### /m)
        .slice(1)
        .map((section) => [
          section.match(/^`(\w+)`/)?.[1],
          [
            ...(section.match(/^Arguments: (.*)$/m)?.[1] ?? "").matchAll(
              /`(\w+\??)`/g,
            ),
          ].map((match) => match[1]),
        ]),
    );
    expect(documented).toEqual(
      Object.fromEntries(
        getAvailableTools().map((tool) => [
          tool.name,
          argumentsOf(tool.schema),
        ]),
      ),
    );
  });
});
