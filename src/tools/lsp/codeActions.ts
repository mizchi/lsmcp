import type { LSPClient } from "@internal/lsp-client";
import { resolveLineParameter } from "@internal/lsp-client";
import { z } from "zod";
import path from "path";
import fs from "fs/promises";
import { pathToFileURL } from "url";
import { CodeAction, CodeActionKind, Command } from "@internal/types";
import type { McpToolDef } from "@internal/types";
import { withLSPDocument } from "./common.ts";

const schemaShape = {
  root: z.string().describe("Root directory for resolving relative paths"),
  relativePath: z
    .string()
    .describe("File path to get code actions for (relative to root)"),
  startLine: z
    .union([z.number(), z.string()])
    .describe("Start line number (1-based) or string to match"),
  endLine: z
    .union([z.number(), z.string()])
    .describe("End line number (1-based) or string to match")
    .optional(),
  includeKinds: z
    .array(z.string())
    .describe(
      "Filter for specific code action kinds (e.g., 'quickfix', 'refactor')",
    )
    .optional(),
};

const schema = z.object(schemaShape);

function getCodeActionKindName(kind?: string): string {
  if (!kind) return "General";

  // Handle common code action kinds
  if (kind === CodeActionKind.QuickFix) return "Quick Fix";
  if (kind === CodeActionKind.Refactor) return "Refactor";
  if (kind === CodeActionKind.RefactorExtract) return "Extract";
  if (kind === CodeActionKind.RefactorInline) return "Inline";
  if (kind === CodeActionKind.RefactorRewrite) return "Rewrite";
  if (kind === CodeActionKind.Source) return "Source";
  if (kind === CodeActionKind.SourceOrganizeImports) return "Organize Imports";
  if (kind === CodeActionKind.SourceFixAll) return "Fix All";

  // For custom kinds, return as-is
  return kind;
}

function isCommand(action: Command | CodeAction): action is Command {
  return "command" in action && typeof action.command === "string";
}

function formatCodeAction(action: Command | CodeAction): string {
  if (isCommand(action)) {
    // Format as command
    let result = `Command: ${action.title}`;
    if (action.command) {
      result += ` (${action.command})`;
    }
    return result;
  } else {
    // Format as code action
    const kind = getCodeActionKindName(action.kind);
    let result = `${action.title} [${kind}]`;

    if (action.isPreferred) {
      result += " ★"; // Preferred action
    }

    if (action.disabled) {
      result += ` (disabled: ${action.disabled.reason})`;
    }

    if (action.diagnostics && action.diagnostics.length > 0) {
      result += `\n  Fixes ${action.diagnostics.length} diagnostic(s)`;
    }

    if (action.command) {
      result += `\n  Command: ${action.command.command}`;
    }

    if (action.edit) {
      const changes = action.edit.changes;
      if (changes) {
        const fileCount = Object.keys(changes).length;
        result += `\n  Edits ${fileCount} file(s)`;
      }
    }

    return result;
  }
}

async function handleGetCodeActions(
  {
    root,
    relativePath,
    startLine,
    endLine,
    includeKinds,
  }: z.infer<typeof schema>,
  client: LSPClient,
): Promise<string> {
  if (!client) {
    throw new Error("LSP client not initialized");
  }

  // Convert to absolute path
  const absolutePath = path.isAbsolute(relativePath)
    ? relativePath
    : path.join(root, relativePath);

  // Check if file exists
  await fs.access(absolutePath);

  // Convert to file URI
  const fileUri = pathToFileURL(absolutePath).toString();

  // Read the file content
  const content = await fs.readFile(absolutePath, "utf-8");

  // Resolve line parameters
  const lines = content.split("\n");
  const startLineIndex = resolveLineParameter(lines, startLine);

  // If endLine is not provided, use the same as startLine
  let endLineIndex = startLineIndex;
  if (endLine !== undefined) {
    endLineIndex = resolveLineParameter(lines, endLine);
    if (endLineIndex < startLineIndex) {
      throw new Error(
        `Invalid end line ${endLineIndex + 1}. Must be >= ${startLineIndex + 1}.`,
      );
    }
  }

  // Use common LSP document wrapper
  return await withLSPDocument(client, fileUri, content, async () => {
    // Get diagnostics for the range (to provide context for code actions)
    const diagnostics = client.getDiagnostics(fileUri);
    const rangeDiagnostics = diagnostics.filter((d: any) => {
      const line = d.range.start.line;
      return line >= startLineIndex && line <= endLineIndex;
    });

    // Get code actions
    const range = {
      start: { line: startLineIndex, character: 0 },
      end: {
        line: endLineIndex,
        character: content.split("\n")[endLineIndex]?.length ?? 0,
      },
    };

    const actions = await client.getCodeActions(fileUri, range, {
      diagnostics: rangeDiagnostics,
    });

    if (actions.length === 0) {
      return `No code actions available for ${relativePath}:${startLineIndex + 1}-${
        endLineIndex + 1
      }`;
    }

    // Filter by kinds if specified
    let filteredActions = actions;
    if (includeKinds && includeKinds.length > 0) {
      filteredActions = actions.filter((action: any) => {
        if (isCommand(action)) {
          // Commands don't have kinds, so exclude them when filtering
          return false;
        }
        return (
          action.kind && includeKinds.some((k) => action.kind?.startsWith(k))
        );
      });
    }

    if (filteredActions.length === 0) {
      return `No code actions matching the specified kinds found for ${relativePath}:${
        startLineIndex + 1
      }-${endLineIndex + 1}`;
    }

    // Group actions by kind
    const grouped = new Map<string, (Command | CodeAction)[]>();
    for (const action of filteredActions) {
      const kind = isCommand(action) ? "command" : action.kind || "general";
      if (!grouped.has(kind)) {
        grouped.set(kind, []);
      }
      grouped.get(kind)!.push(action);
    }

    // Format the code actions
    let result = `Code actions for ${relativePath}:${startLineIndex + 1}-${
      endLineIndex + 1
    }:\n\n`;

    for (const [kind, kindActions] of grouped) {
      const kindName = getCodeActionKindName(kind);
      result += `=== ${kindName} ===\n`;

      for (const action of kindActions) {
        result += formatCodeAction(action) + "\n\n";
      }
    }

    return result.trim();
  });
}

/**
 * Create code actions tool with injected LSP client
 */
export function createCodeActionsTool(
  client: LSPClient,
): McpToolDef<typeof schema> {
  return {
    name: "lsp_get_code_actions",
    description:
      "Get available code actions (quick fixes, refactorings) for a specific range using LSP. Requires line range specification.",
    schema,
    execute: async (args) => {
      return handleGetCodeActions(args, client);
    },
  };
}
