import type { LSPClient } from "@internal/lsp-client";
import { z } from "zod";
import path from "path";
import fs from "fs/promises";
import { pathToFileURL } from "url";
import type {
  DocumentSymbol,
  Location,
  Position,
  Range,
  SymbolInformation,
  TextEdit,
} from "@internal/types";
import type { McpToolDef } from "@internal/types";
import {
  findEditOutsideRoot,
  findSymbolPosition,
  toFilePath,
} from "@internal/lsp-client";
import {
  findDeclaration,
  findImportOrExport,
  mergeSpans,
  withEmptyLines,
  type Span,
} from "./deletionSpans.ts";
import {
  fillPythonBlocks,
  findPythonDefinition,
  findPythonImport,
  isPythonTarget,
} from "./pythonStatements.ts";

const schemaShape = {
  root: z.string().describe("Root directory for resolving relative paths"),
  relativePath: z
    .string()
    .describe("File path containing the symbol (relative to root)"),
  line: z
    .union([z.number(), z.string()])
    .describe("Line number (1-based) or string to match in the line"),
  textTarget: z.string().describe("Name of the symbol to delete"),
  removeReferences: z
    .boolean()
    .optional()
    .default(true)
    .describe(
      "Also delete all references: the imports and exports, and the name in code that uses it",
    ),
};

const schema = z.object(schemaShape);

type AnySymbol = DocumentSymbol | SymbolInformation;

/** The deletions in one file */
interface FileDeletions {
  spans: Span[];
  declarations: number;
  /** 1-based lines where the name was in other code than imports and exports */
  usages: number[];
}

function toOffset(lines: string[], { line, character }: Position): number {
  let offset = character;
  for (let i = 0; i < line; i++) {
    offset += lines[i].length + 1;
  }
  return offset;
}

function toPosition(content: string, offset: number): Position {
  const lines = content.slice(0, offset).split("\n");
  return { line: lines.length - 1, character: lines.at(-1)!.length };
}

function toSpan(lines: string[], { start, end }: Range): Span {
  return { start: toOffset(lines, start), end: toOffset(lines, end) };
}

/** The ranges of all declarations in a file, with those of their names */
function listDeclarations(
  content: string,
  symbols: AnySymbol[],
): Array<{ span: Span; name: Span }> {
  const lines = content.split("\n");
  return symbols.flatMap((symbol) => {
    if ("selectionRange" in symbol) {
      const { range, selectionRange, children = [] } = symbol;
      return [
        { span: toSpan(lines, range), name: toSpan(lines, selectionRange) },
        ...listDeclarations(content, children),
      ];
    }
    const span = toSpan(lines, symbol.location.range);
    const start = content.indexOf(symbol.name, span.start);
    return start === -1 || start >= span.end
      ? []
      : [{ span, name: { start, end: start + symbol.name.length } }];
  });
}

function findDeletions(
  content: string,
  symbols: AnySymbol[],
  ranges: Range[],
  isPython: boolean,
): FileDeletions {
  const lines = content.split("\n");
  const all = listDeclarations(content, symbols);
  const declarations: Span[] = [];
  const others: Span[] = [];
  const usages: Array<{ line: number; name: Span }> = [];

  for (const range of ranges) {
    const name = toSpan(lines, range);
    const definition = isPython && findPythonDefinition(content, name);
    if (definition) {
      declarations.push(definition);
      continue;
    }
    const declared = all
      .filter((d) => d.name.start <= name.start && name.end <= d.name.end)
      .sort((a, b) => a.name.end - a.name.start - (b.name.end - b.name.start))
      .at(0);
    const line = range.start.line + 1;
    if (declared || (isPython && isPythonTarget(content, name))) {
      const declaration =
        declared && findDeclaration(content, declared.span, name);
      if (!declaration) {
        throw new Error(
          `Cannot tell what to delete for the declaration on line ${line}. Use an edit tool instead.`,
        );
      }
      declarations.push(declaration);
      continue;
    }
    const item = isPython
      ? findPythonImport(content, name)
      : findImportOrExport(content, name);
    others.push(item ?? withEmptyLines(content, name));
    if (!item) {
      usages.push({ line, name });
    }
  }
  return {
    spans: mergeSpans([...declarations, ...others]),
    declarations: declarations.length,
    usages: usages
      .filter(
        ({ name }) =>
          !declarations.some((d) => d.start <= name.start && name.end <= d.end),
      )
      .map(({ line }) => line),
  };
}

async function handleDeleteSymbol(
  {
    root,
    relativePath,
    line,
    textTarget,
    removeReferences,
  }: z.infer<typeof schema>,
  client: LSPClient,
): Promise<string> {
  const absolutePath = path.resolve(root, relativePath);
  const fileUri = pathToFileURL(absolutePath).toString();
  const content = await fs.readFile(absolutePath, "utf-8");
  const opened = new Set([fileUri]);
  client.openDocument(fileUri, content);

  try {
    const start = findSymbolPosition(content, textTarget, { line });
    const end = {
      line: start.line,
      character: start.character + textTarget.length,
    };
    const locations: Location[] = removeReferences
      ? await client.findReferences(fileUri, start)
      : [{ uri: fileUri, range: { start, end } }];
    if (locations.length === 0) {
      return fail("No references found for the symbol");
    }

    const changes: Record<string, TextEdit[]> = {};
    const usages: string[] = [];
    let declarations = 0;
    for (const uri of new Set(locations.map((l) => l.uri))) {
      const file = toFilePath(uri);
      const text = uri === fileUri ? content : await fs.readFile(file, "utf-8");
      if (!opened.has(uri)) {
        client.openDocument(uri, text);
        opened.add(uri);
      }
      const isPython = /\.pyi?$/.test(file);
      const deletions = findDeletions(
        text,
        await client.getDocumentSymbols(uri),
        locations.filter((l) => l.uri === uri).map((l) => l.range),
        isPython,
      );
      declarations += deletions.declarations;
      usages.push(
        ...deletions.usages.map((l) => `${path.relative(root, file)}:${l}`),
      );
      const replacements = isPython
        ? fillPythonBlocks(text, deletions.spans)
        : [];
      changes[uri] = deletions.spans.map((span, i) => ({
        range: {
          start: toPosition(text, span.start),
          end: toPosition(text, span.end),
        },
        newText: replacements[i] ?? "",
      }));
    }

    const outside = await findEditOutsideRoot(
      { changes },
      root,
      client.rootPath,
    );
    if (outside !== undefined) {
      return fail(`Outside the project root: ${outside}`);
    }
    if (declarations === 0) {
      return fail(
        `The language server lists no declaration of "${textTarget}"` +
          (removeReferences ? "" : ` on line ${start.line + 1}`),
      );
    }

    const result = await client.applyEdit({ changes });
    if (!result.applied) {
      return fail(result.failureReason || "Failed to apply workspace edit");
    }

    const files = Object.keys(changes);
    const messages = [
      `Successfully deleted symbol from ${files.length} file(s) with ${locations.length} occurrence(s)`,
      `Modified files:\n  ${files.map(toFilePath).join("\n  ")}`,
    ];
    if (usages.length > 0) {
      messages.push(
        `The name was also deleted from code that used it. Fix these places (lines before the deletion):\n  ${usages.join("\n  ")}`,
      );
    }
    return messages.join("\n\n");
  } finally {
    for (const uri of opened) {
      client.closeDocument(uri);
    }
  }
}

function fail(reason: string): string {
  return `Failed to delete symbol: ${reason}`;
}

export function createDeleteSymbolTool(
  client: LSPClient,
): McpToolDef<typeof schema> {
  return {
    name: "lsp_delete_symbol",
    description:
      "Delete the declaration of a symbol and optionally all its references using LSP. Tells which code that used the symbol has to be fixed.",
    schema,
    execute: (args) => handleDeleteSymbol(args, client),
  };
}
