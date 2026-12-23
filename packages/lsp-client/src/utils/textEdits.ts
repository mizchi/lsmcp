/**
 * Text edit utilities
 */

import type { TextEdit, Position } from "../protocol/types/index.ts";

/**
 * Apply edits whose positions all refer to the original text. Positions past
 * the end of a line or of the text mean that end, and inserts at the same
 * position end up in the order given.
 */
export function applyTextEdits(text: string, edits: TextEdit[]): string {
  const lines = text.split("\n");
  const lineStarts = [0];
  for (const line of lines) {
    lineStarts.push(lineStarts[lineStarts.length - 1] + line.length + 1);
  }
  const toOffset = ({ line, character }: Position): number =>
    line < lines.length
      ? lineStarts[line] +
        Math.min(character, lines[line].replace(/\r$/, "").length)
      : text.length;

  const inOrder = edits
    .map(({ range, newText }) => ({
      start: toOffset(range.start),
      end: toOffset(range.end),
      newText,
    }))
    .sort((a, b) => a.start - b.start);

  let result = "";
  let copiedUpTo = 0;
  for (const { start, end, newText } of inOrder) {
    if (start < copiedUpTo) {
      throw new Error("Overlapping text edits");
    }
    result += text.slice(copiedUpTo, start) + newText;
    copiedUpTo = end;
  }
  return result + text.slice(copiedUpTo);
}
