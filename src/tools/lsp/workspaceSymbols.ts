import { toFileUri, type LSPClient } from "@internal/lsp-client";
import { existsSync } from "fs";
import { readFile } from "fs/promises";
import { dirname, join } from "path";
import { withLSPDocument } from "./common.ts";
import { findProjectFiles } from "./rename.ts";
import { z } from "zod";
import { SymbolInformation, SymbolKind } from "@internal/types";
import type { McpToolDef } from "@internal/types";
import { fileURLToPath } from "url";

const schemaShape = {
  query: z
    .string()
    .describe("Search query for symbols (e.g., class name, function name)"),
  root: z
    .string()
    .describe("Root directory for resolving relative paths")
    .optional(),
};

const schema = z.object(schemaShape);

function getSymbolKindName(kind: SymbolKind): string {
  const symbolKindNames: Record<SymbolKind, string> = {
    [SymbolKind.File]: "File",
    [SymbolKind.Module]: "Module",
    [SymbolKind.Namespace]: "Namespace",
    [SymbolKind.Package]: "Package",
    [SymbolKind.Class]: "Class",
    [SymbolKind.Method]: "Method",
    [SymbolKind.Property]: "Property",
    [SymbolKind.Field]: "Field",
    [SymbolKind.Constructor]: "Constructor",
    [SymbolKind.Enum]: "Enum",
    [SymbolKind.Interface]: "Interface",
    [SymbolKind.Function]: "Function",
    [SymbolKind.Variable]: "Variable",
    [SymbolKind.Constant]: "Constant",
    [SymbolKind.String]: "String",
    [SymbolKind.Number]: "Number",
    [SymbolKind.Boolean]: "Boolean",
    [SymbolKind.Array]: "Array",
    [SymbolKind.Object]: "Object",
    [SymbolKind.Key]: "Key",
    [SymbolKind.Null]: "Null",
    [SymbolKind.EnumMember]: "EnumMember",
    [SymbolKind.Struct]: "Struct",
    [SymbolKind.Event]: "Event",
    [SymbolKind.Operator]: "Operator",
    [SymbolKind.TypeParameter]: "TypeParameter",
  };
  return symbolKindNames[kind] || "Unknown";
}

function formatSymbolInformation(
  symbol: SymbolInformation,
  root?: string,
): string {
  const kind = getSymbolKindName(symbol.kind);
  const deprecated = symbol.deprecated ? " (deprecated)" : "";
  const container = symbol.containerName ? ` in ${symbol.containerName}` : "";

  // Convert file URI to relative path if possible
  let filePath = symbol.location.uri;
  try {
    const absolutePath = fileURLToPath(symbol.location.uri);
    if (root) {
      // Make path relative to root
      filePath = absolutePath.startsWith(root + "/")
        ? absolutePath.substring(root.length + 1)
        : absolutePath;
    } else {
      filePath = absolutePath;
    }
  } catch {
    // Keep original URI if conversion fails
  }

  return `${symbol.name} [${kind}]${deprecated}${container}
  File: ${filePath}
  Range: ${symbol.location.range.start.line + 1}:${
    symbol.location.range.start.character + 1
  } - ${symbol.location.range.end.line + 1}:${
    symbol.location.range.end.character + 1
  }`;
}

/** One of the files of each project, preferably with TypeScript code */
function findFilePerProject(root: string): string[] {
  const byProject = new Map<string, string>();
  const isSource = (path: string) => /(?<!\.d)\.[cm]?tsx?$/.test(path);
  for (const path of findProjectFiles(root)) {
    let project = dirname(path);
    while (
      project.length > root.length &&
      !existsSync(join(project, "tsconfig.json")) &&
      !existsSync(join(project, "jsconfig.json"))
    ) {
      project = dirname(project);
    }
    const found = byProject.get(project);
    if (!found || (!isSource(found) && isSource(path))) {
      byProject.set(project, path);
    }
  }
  return [...byProject.values()];
}

/**
 * tsserver only searches the project of an open file, and fails when no file
 * is open. One of each project is opened for it then.
 */
async function searchSymbols(
  client: LSPClient,
  query: string,
): Promise<{ symbols: SymbolInformation[]; unreadable: string[] }> {
  try {
    return {
      symbols: await client.getWorkspaceSymbols(query),
      unreadable: [],
    };
  } catch (error) {
    if (!(error instanceof Error && error.message.includes("No Project"))) {
      throw error;
    }
  }
  const symbols = new Map<string, SymbolInformation>();
  const unreadable: string[] = [];
  for (const file of findFilePerProject(client.rootPath)) {
    let content: string;
    try {
      content = await readFile(file, "utf-8");
    } catch {
      unreadable.push(file);
      continue;
    }
    const found = await withLSPDocument(client, toFileUri(file), content, () =>
      client.getWorkspaceSymbols(query),
    );
    for (const symbol of found) {
      // Projects can share files
      symbols.set(JSON.stringify([symbol.name, symbol.location]), symbol);
    }
  }
  return { symbols: [...symbols.values()], unreadable };
}

async function handleGetWorkspaceSymbols(
  { query, root }: z.infer<typeof schema>,
  client: LSPClient,
): Promise<string> {
  if (!client) {
    throw new Error("LSP client not initialized");
  }

  // Check if the server supports workspace symbols
  const capabilities = client.getServerCapabilities();
  if (!capabilities?.workspaceSymbolProvider) {
    // Special handling for TypeScript servers
    if (
      client.languageId === "typescript" ||
      client.languageId === "javascript"
    ) {
      throw new Error(
        "Workspace symbols search is temporarily disabled for TypeScript/JavaScript. " +
          "This feature requires proper project initialization which is not yet implemented for tsserver. " +
          "Consider using document symbols or file search instead.",
      );
    }

    throw new Error(
      "Workspace symbols search is not supported by this language server. " +
        "This feature requires a language server with workspace symbol support.",
    );
  }

  // Get workspace symbols
  const { symbols, unreadable } = await searchSymbols(client, query);
  const note = unreadable
    .map((file) => `\n\nProject not searched, cannot read ${file}`)
    .join("");

  if (symbols.length === 0) {
    return `No symbols found matching "${query}"${note}`;
  }

  // Sort symbols by file and then by line number
  const sortedSymbols = symbols.sort((a: any, b: any) => {
    const fileCompare = a.location.uri.localeCompare(b.location.uri);
    if (fileCompare !== 0) return fileCompare;

    const lineCompare =
      a.location.range.start.line - b.location.range.start.line;
    if (lineCompare !== 0) return lineCompare;

    return a.location.range.start.character - b.location.range.start.character;
  });

  // Format the symbols
  let result = `Found ${symbols.length} symbol(s) matching "${query}":\n\n`;

  let currentFile = "";
  for (const symbol of sortedSymbols) {
    // Add file header when switching files
    if (symbol.location.uri !== currentFile) {
      currentFile = symbol.location.uri;
      let displayPath = currentFile;
      try {
        const absolutePath = fileURLToPath(currentFile);
        displayPath =
          root && absolutePath.startsWith(root + "/")
            ? absolutePath.substring(root.length + 1)
            : absolutePath;
      } catch {
        // Keep original URI
      }
      result += `\n=== ${displayPath} ===\n\n`;
    }

    result += formatSymbolInformation(symbol, root) + "\n\n";
  }

  return result.trim() + note;
}

/**
 * Create workspace symbols tool with injected LSP client
 */
export function createWorkspaceSymbolsTool(
  client: LSPClient,
): McpToolDef<typeof schema> {
  return {
    name: "lsp_get_workspace_symbols",
    description:
      "Search for symbols across the entire workspace using LSP. " +
      "Note: Feature availability depends on language server support.",
    schema,
    execute: async (args) => {
      return handleGetWorkspaceSymbols(args, client);
    },
  };
}
