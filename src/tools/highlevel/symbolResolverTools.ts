/**
 * MCP tools for symbol resolution
 */

import {
  createLSPSymbolProvider,
  toFilePath,
  withTemporaryDocument,
  type LSPClient,
} from "@internal/lsp-client";
import type { McpContext, McpToolDef } from "@internal/types";
import { z } from "zod";
import { resolve } from "path";
import { readFile } from "fs/promises";
import { pathToFileURL } from "url";
import { SymbolKind, type DocumentSymbol } from "vscode-languageserver-types";
import {
  getAvailableExternalSymbols,
  findImportedName,
  getInitializerKind,
  parseImports,
  resolveModulePath,
  getSymbolKindName,
} from "@internal/code-indexer";
import { debugLog } from "../../utils/debugLog.ts";

/**
 * Tool: Resolve symbol from imports
 */
export const resolveSymbolToolDef: McpToolDef<any> = {
  name: "resolve_symbol",
  description: `Resolve a symbol to its definition in external libraries by analyzing import statements.
For example, if a file imports { ok, Ok, Err } from 'neverthrow', this tool can resolve where these symbols are defined.`,
  schema: z.object({
    root: z.string().describe("Root directory of the project"),
    filePath: z
      .string()
      .describe("File path containing the symbol (relative to root)"),
    symbolName: z
      .string()
      .describe("Name of the symbol to resolve (e.g., 'ok', 'Ok', 'Err')"),
  }),
  execute: handleResolveSymbol,
};

/**
 * Tool: Get available external symbols
 */
export const getAvailableExternalSymbolsToolDef: McpToolDef<any> = {
  name: "get_available_external_symbols",
  description: `Get all symbols available from external libraries imported in a file.
Shows what symbols are imported and from which modules they come from.`,
  schema: z.object({
    root: z.string().describe("Root directory of the project"),
    filePath: z.string().describe("File path to analyze (relative to root)"),
  }),
  execute: handleGetAvailableExternalSymbols,
};

/**
 * Tool: Parse imports from file
 */
export const parseImportsToolDef: McpToolDef<any> = {
  name: "parse_imports",
  description: `Parse and analyze import statements in a TypeScript/JavaScript file.
Shows all imports, their sources, and any aliases used.`,
  schema: z.object({
    root: z.string().describe("Root directory of the project"),
    filePath: z.string().describe("File path to analyze (relative to root)"),
  }),
  execute: handleParseImports,
};

interface ImportDefinition {
  path: string;
  /** 1-based */
  line: number;
  /** Undefined for what is no symbol of its file, such as `export default 1` */
  kind?: SymbolKind;
}

/** The definition of an imported symbol, or null when the server has none */
async function findDefinition(
  client: LSPClient,
  filePath: string,
  localName: string,
): Promise<ImportDefinition | null> {
  const content = await readFile(filePath, "utf-8");
  const position = findImportedName(content, localName);
  if (!position) {
    return null;
  }
  const fileUri = pathToFileURL(filePath).toString();
  const found = await withTemporaryDocument(client, fileUri, content, () =>
    client.getDefinition(fileUri, position),
  );
  const [first] = [found ?? []].flat();
  if (!first) {
    return null;
  }
  const { uri, start } =
    "targetUri" in first
      ? { uri: first.targetUri, start: first.targetSelectionRange.start }
      : { uri: first.uri, start: first.range.start };
  const path = toFilePath(uri);
  // The import itself, when the server cannot follow it
  if (path === filePath) {
    return null;
  }

  const lines = (await readFile(path, "utf-8")).split("\n");
  const symbols = await createLSPSymbolProvider(client, async () =>
    lines.join("\n"),
  ).getDocumentSymbols(uri);
  const isDefined = ({ selectionRange }: DocumentSymbol) =>
    selectionRange?.start.line === start.line &&
    selectionRange.start.character === start.character;
  const find = (symbols: DocumentSymbol[]): DocumentSymbol | undefined =>
    symbols.find(isDefined) ??
    symbols.map((s) => find(s.children ?? [])).find(Boolean);
  const symbol = find(symbols ?? []);
  return {
    path,
    line: start.line + 1,
    kind:
      symbol &&
      getInitializerKind(
        uri,
        lines,
        symbol.kind,
        symbol.range,
        symbol.selectionRange,
      ),
  };
}

/**
 * Handle resolve_symbol tool
 */
async function handleResolveSymbol(args: any, context?: McpContext) {
  const schema = z.object({
    root: z.string(),
    filePath: z.string(),
    symbolName: z.string(),
  });

  const parsed = schema.parse(args);
  const rootPath = resolve(parsed.root);
  const fullPath = resolve(rootPath, parsed.filePath);

  const availableSymbols = await getAvailableExternalSymbols(
    fullPath,
    rootPath,
  );
  const resolution = availableSymbols.get(parsed.symbolName);

  if (!resolution) {
    return JSON.stringify(
      {
        error: `Symbol '${parsed.symbolName}' not found in imports or could not be resolved`,
      },
      null,
      2,
    );
  }

  const isModule = resolution.importedName === "*";
  const definition =
    isModule || !context?.lspClient
      ? null
      : await findDefinition(
          context.lspClient,
          fullPath,
          parsed.symbolName,
        ).catch((error) => {
          // The file that the import reads is known without it
          debugLog("Failed to find the definition:", error);
          return null;
        });
  const kind = isModule ? SymbolKind.Module : definition?.kind;

  return JSON.stringify(
    {
      symbolName: parsed.symbolName,
      sourceModule: resolution.sourceModule,
      resolvedPath: resolution.resolvedPath,
      symbol: {
        name: resolution.importedName,
        // Left out when the server did not tell
        kind: kind && getSymbolKindName(kind),
        location: definition?.path ?? resolution.resolvedPath,
        line: definition?.line,
      },
    },
    null,
    2,
  );
}

/**
 * Handle get_available_external_symbols tool
 */
async function handleGetAvailableExternalSymbols(args: any) {
  const schema = z.object({
    root: z.string(),
    filePath: z.string(),
  });

  const parsed = schema.parse(args);
  const rootPath = resolve(parsed.root);
  const fullPath = resolve(rootPath, parsed.filePath);

  const availableSymbols = await getAvailableExternalSymbols(
    fullPath,
    rootPath,
  );

  const symbols = Array.from(availableSymbols.entries()).map(
    ([local, resolution]) => ({
      localName: local,
      importedName: resolution.importedName,
      sourceModule: resolution.sourceModule,
      resolvedPath: resolution.resolvedPath,
    }),
  );

  return JSON.stringify(
    {
      file: parsed.filePath,
      totalSymbols: symbols.length,
      symbols,
    },
    null,
    2,
  );
}

/**
 * Handle parse_imports tool
 */
async function handleParseImports(args: any) {
  const schema = z.object({
    root: z.string(),
    filePath: z.string(),
  });

  const parsed = schema.parse(args);
  const rootPath = resolve(parsed.root);
  const fullPath = resolve(rootPath, parsed.filePath);

  const sourceCode = await readFile(fullPath, "utf-8");
  const imports = parseImports(sourceCode);

  // Enhance imports with resolved paths
  const enhancedImports = imports.map((imp) => {
    const resolvedPath = resolveModulePath(imp.source, fullPath, rootPath);
    return {
      source: imp.source,
      resolvedPath,
      isTypeOnly: imp.isTypeOnly,
      specifiers: imp.specifiers.map((spec) => ({
        imported: spec.imported,
        local: spec.local,
        isDefault: spec.isDefault,
        isNamespace: spec.isNamespace,
      })),
    };
  });

  return JSON.stringify(
    {
      file: parsed.filePath,
      totalImports: enhancedImports.length,
      imports: enhancedImports,
    },
    null,
    2,
  );
}
