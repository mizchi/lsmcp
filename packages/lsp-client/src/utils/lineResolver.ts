import { formatError } from "./formatError.ts";

/**
 * The 0-based index of a 1-based line number, limited to the file, or of the
 * first line that contains the text `line`
 */
export function resolveLineParameter(
  lines: string[],
  line: string | number,
): number {
  if (typeof line === "number") {
    return Math.max(0, Math.min(line - 1, lines.length - 1));
  }
  const index = lines.findIndex((l) => l.includes(line));
  if (index === -1) {
    throw new Error(`Line containing "${line}" not found`);
  }
  return index;
}

/**
 * Resolve a line parameter to a line index, throwing on error
 *
 * @param content - File content
 * @param line - Line number (1-based) or string to search for
 * @param filePath - File path for error context
 * @returns Zero-based line index
 * @throws Error if line cannot be resolved
 */
export function resolveLineIndexOrThrow(
  content: string,
  line: string | number,
  filePath: string,
): number {
  try {
    return resolveLineParameter(content.split("\n"), line);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      formatError(new Error(`Failed to resolve line: ${reason}`), {
        operation: "line resolution",
        filePath,
        details: { line, error: reason },
      }),
    );
  }
}
