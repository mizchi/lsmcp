import { z } from "zod";
import { statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { walkDirectory } from "@internal/code-indexer";
import { isInsideRoot } from "@internal/lsp-client";
import type { McpToolDef } from "@internal/types";

/** Also true for a link to a directory, and false when there is nothing */
function isDirectory(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

const listDirSchema = z.object({
  relativePath: z
    .string()
    .describe(
      'The relative path to the directory to list; pass "." to scan the project root.',
    ),
  recursive: z
    .boolean()
    .describe("Whether to scan subdirectories recursively."),
  maxAnswerChars: z
    .number()
    .default(200000)
    .describe(
      "If the output is longer than this number of characters,\nno content will be returned. Don't adjust unless there is really no other way to get the content\nrequired for the task.",
    ),
});

export const listDirTool: McpToolDef<typeof listDirSchema> = {
  name: "list_dir",
  description:
    "Lists all non-gitignored files and directories in the given directory (optionally with recursion). Returns a JSON object with the names of directories and files within the given directory.",
  schema: listDirSchema,
  execute: async ({ relativePath, recursive, maxAnswerChars }) => {
    try {
      const rootPath = process.cwd();
      const directory = resolve(rootPath, relativePath);
      if (!(await isInsideRoot(directory, rootPath))) {
        throw new Error(`Outside the project root: ${relativePath}`);
      }
      if (!isDirectory(directory)) {
        throw new Error(`Directory not found: ${relativePath}`);
      }

      const prefix = relative(rootPath, directory).split(sep).join("/");
      const result: { directories: string[]; files: string[] } = {
        directories: [],
        files: [],
      };
      for (const entry of await walkDirectory(directory, { recursive })) {
        const isDirectoryLink =
          entry.isLink && isDirectory(join(directory, entry.path));
        const list =
          entry.isDirectory || isDirectoryLink
            ? result.directories
            : result.files;
        list.push(prefix ? `${prefix}/${entry.path}` : entry.path);
      }
      result.directories.sort();
      result.files.sort();

      const output = JSON.stringify(result, null, 2);
      if (output.length > maxAnswerChars) {
        throw new Error(
          `Output too long (${output.length} chars). Try with a more specific path or without recursion.`,
        );
      }
      return output;
    } catch (error) {
      return JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
};
