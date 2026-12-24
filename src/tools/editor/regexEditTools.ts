import { randomUUID } from "node:crypto";
import { z } from "zod";
import { editFile, withLineEndsOf } from "./editFile.ts";
import type { McpToolDef } from "@internal/types";

const replaceRegexSchema = z.object({
  root: z.string().describe("Root directory for resolving relative paths"),
  relativePath: z.string().describe("The relative path to the file"),
  regex: z.string().describe("Python-style regular expression to match"),
  repl: z
    .string()
    .describe("Replacement string with backreferences like $1, $2"),
  allowMultipleOccurrences: z
    .boolean()
    .default(false)
    .describe("Replace all occurrences if true"),
});

export const replaceRegexTool: McpToolDef<typeof replaceRegexSchema> = {
  name: "replace_regex",
  description:
    "Replace content using regular expressions with dotall and multiline flags",
  schema: replaceRegexSchema,
  execute: ({ root, relativePath, regex, repl, allowMultipleOccurrences }) =>
    editFile(root, relativePath, (content) => {
      const pattern = new RegExp(regex, "gms");
      const count = [...content.matchAll(pattern)].length;
      if (count === 0) {
        throw new Error(`No matches found for regex: ${regex}`);
      }
      if (!allowMultipleOccurrences && count > 1) {
        throw new Error(
          `Multiple occurrences found (${count}). Set allowMultipleOccurrences to true or use a more specific regex.`,
        );
      }

      // A "\r" that was not matched may stand before a new line end, so these
      // are only put in once the rest is replaced
      const mark = `\0${randomUUID()}\0`;
      const lineEnd = withLineEndsOf(content, "\n");
      const newContent = content
        .replace(pattern, repl.replace(/\r?\n/g, mark))
        .replaceAll(lineEnd === "\r\n" ? `\r${mark}` : mark, lineEnd)
        .replaceAll(mark, lineEnd);
      if (newContent === content) {
        throw new Error(
          "No changes made - replacement resulted in identical content",
        );
      }
      return newContent;
    }),
};
