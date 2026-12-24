import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { scheduleIndexUpdate } from "@internal/code-indexer";
import { isInsideRoot } from "@internal/lsp-client";

export interface EditResult {
  success: boolean;
  error?: string;
  filesChanged?: string[];
}

/**
 * Change the text of a file in the project. `edit` returns the new text or
 * throws. Returns an EditResult as JSON.
 */
export async function editFile(
  root: string,
  relativePath: string,
  edit: (content: string) => string,
): Promise<string> {
  let result: EditResult;
  try {
    const path = resolve(root, relativePath);
    if (!(await isInsideRoot(path, root))) {
      throw new Error(`Outside the project root: ${relativePath}`);
    }
    await writeFile(path, edit(await readFile(path, "utf-8")), "utf-8");
    scheduleIndexUpdate(root);
    result = { success: true, filesChanged: [relativePath] };
  } catch (error) {
    result = {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  return JSON.stringify(result);
}

/** `text` with the line ends that `content` has, going by its first line */
export function withLineEndsOf(content: string, text: string): string {
  const lineEnd = /\r?\n/.exec(content)?.[0] ?? "\n";
  return text.replace(/\r?\n/g, lineEnd);
}
