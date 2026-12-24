import { z } from "zod";
import { applyTextEdits } from "@internal/lsp-client";
import type { McpToolDef } from "@internal/types";
import { editFile, withLineEndsOf } from "./editFile.ts";

const replaceRangeSchema = z.object({
  root: z.string().describe("Root directory for resolving relative paths"),
  relativePath: z.string().describe("File path to edit (relative to root)"),
  startLine: z.number().describe("Start line number (1-based, inclusive)"),
  startCharacter: z
    .number()
    .describe("Start character position in the line (0-based)"),
  endLine: z.number().describe("End line number (1-based, inclusive)"),
  endCharacter: z
    .number()
    .describe("End character position in the line (0-based)"),
  newContent: z
    .string()
    .describe(
      "New content to replace the range with (empty string for deletion)",
    ),
  preserveIndentation: z
    .boolean()
    .default(true)
    .describe("Whether to preserve the indentation of the first line"),
});

/**
 * Replace a range of text in a file with new content
 * This is a more flexible alternative to symbol-based editing
 */
export const replaceRangeTool: McpToolDef<typeof replaceRangeSchema> = {
  name: "replace_range",
  description:
    "Replace a specific range of text in a file. " +
    "Use this after getting position information from lsp_get_definitions or other LSP tools. " +
    "Can be used to: replace symbol bodies, insert before/after symbols, delete ranges, or make precise edits. " +
    "Line numbers are 1-based, character positions are 0-based.",
  schema: replaceRangeSchema,
  execute: ({
    root,
    relativePath,
    startLine,
    startCharacter,
    endLine,
    endCharacter,
    newContent,
    preserveIndentation,
  }) =>
    editFile(root, relativePath, (content) => {
      const lines = content.split(/\r?\n/);

      if (startLine < 1 || startLine > lines.length) {
        throw new Error(
          `Invalid start line ${startLine}. File has ${lines.length} lines.`,
        );
      }
      if (endLine < startLine || endLine > lines.length) {
        throw new Error(
          `Invalid end line ${endLine}. Must be >= ${startLine} and <= ${lines.length}.`,
        );
      }

      const firstLine = lines[startLine - 1];
      const lastLine = lines[endLine - 1];
      if (startCharacter < 0 || startCharacter > firstLine.length) {
        throw new Error(
          `Invalid start character ${startCharacter} on line ${startLine}. Line has ${firstLine.length} characters.`,
        );
      }
      if (endCharacter < 0 || endCharacter > lastLine.length) {
        throw new Error(
          `Invalid end character ${endCharacter} on line ${endLine}. Line has ${lastLine.length} characters.`,
        );
      }
      if (startLine === endLine && endCharacter < startCharacter) {
        throw new Error(
          `Invalid end character ${endCharacter}. Must be >= ${startCharacter}.`,
        );
      }

      const indent = preserveIndentation ? firstLine.match(/^\s*/)![0] : "";
      const newText = newContent
        .split("\n")
        .map((line, index) => {
          // The first line keeps the indentation in front of the range
          const isIndented = index === 0 && startCharacter > 0;
          return line.trim() && !isIndented ? indent + line : line;
        })
        .join("\n");

      return applyTextEdits(content, [
        {
          range: {
            start: { line: startLine - 1, character: startCharacter },
            end: { line: endLine - 1, character: endCharacter },
          },
          newText: withLineEndsOf(content, newText),
        },
      ]);
    }),
};
