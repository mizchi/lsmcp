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

export function positionToOffset(text: string, position: Position): number {
  const lines = text.split("\n");
  let offset = 0;

  for (let i = 0; i < position.line && i < lines.length; i++) {
    offset += lines[i].length + 1; // +1 for newline
  }

  if (position.line < lines.length) {
    offset += Math.min(position.character, lines[position.line].length);
  }

  return offset;
}

export function offsetToPosition(text: string, offset: number): Position {
  const lines = text.split("\n");
  let currentOffset = 0;
  let line = 0;

  while (
    line < lines.length &&
    currentOffset + lines[line].length + 1 <= offset
  ) {
    currentOffset += lines[line].length + 1;
    line++;
  }

  return {
    line,
    character: offset - currentOffset,
  };
}
