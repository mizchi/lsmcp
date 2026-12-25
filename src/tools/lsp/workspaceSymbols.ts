import { toFileUri, type LSPClient } from "@internal/lsp-client";
import { readFile } from "fs/promises";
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

/**
 * tsserver only searches the projects of open files, and fails when no file is
 * open. One of the project is opened for it then.
 */
async function searchSymbols(
  client: LSPClient,
  query: string,
  root: string,
): Promise<SymbolInformation[]> {
  try {
    return await client.getWorkspaceSymbols(query);
  } catch (error) {
    if (!(error instanceof Error && error.message.includes("No Project"))) {
      throw error;
    }
    const files = await findProjectFiles(root);
    const file = files.find((f) => /(?<!\.d)\.m?tsx?$/.test(f)) ?? files.at(0);
    if (!file) {
      return [];
    }
    return await withLSPDocument(
      client,
      toFileUri(file),
      await readFile(file, "utf-8"),
      () => client.getWorkspaceSymbols(query),
    );
  }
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
  const symbols = await searchSymbols(client, query, root ?? client.rootPath);

  if (symbols.length === 0) {
    return `No symbols found matching "${query}"`;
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

  return result.trim();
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
