import type { Position } from "vscode-languageserver-types";

/**
 * The 0-based index of a 1-based line number, or of the first line that
 * contains the text `line`. Throws when there is no such line.
 */
export function resolveLineParameter(
  lines: string[],
  line: string | number,
): number {
  if (typeof line === "number") {
    if (!Number.isInteger(line) || line < 1 || line > lines.length) {
      throw new Error(
        `Invalid line number: ${line}. The file has ${lines.length} line(s).`,
      );
    }
    return line - 1;
  }
  const index = lines.findIndex((l) => l.includes(line));
  if (index === -1) {
    throw new Error(`Line containing "${line}" not found`);
  }
  return index;
}

const WORD = "[\\p{L}\\p{N}_$]";

/** Where `symbol` stands in `text`, but not as a part of a longer name */
function findOccurrences(text: string, symbol: string): number[] {
  const before = new RegExp(`^${WORD}`, "u").test(symbol) ? `(?<!${WORD})` : "";
  const after = new RegExp(`${WORD}$`, "u").test(symbol) ? `(?!${WORD})` : "";
  const pattern = new RegExp(before + RegExp.escape(symbol) + after, "gu");
  return [...text.matchAll(pattern)].map((match) => match.index);
}

/**
 * The position of `symbol` in `line`, a 1-based line number or text in the
 * line, or else in the first line that has it. Of several in the line, it is
 * the one closest to the 0-based `column`, or else the first. Throws when it
 * is not found.
 */
export function findSymbolPosition(
  content: string,
  symbol: string,
  { line, column = 0 }: { line?: string | number; column?: number } = {},
): Position {
  const lines = content.split("\n");
  const only =
    line === undefined ? undefined : resolveLineParameter(lines, line);
  for (const index of only === undefined ? lines.keys() : [only]) {
    const occurrences = findOccurrences(lines[index], symbol);
    if (occurrences.length > 0) {
      const distance = (start: number) =>
        Math.max(start - column, column - (start + symbol.length), 0);
      return {
        line: index,
        character: occurrences.reduce((best, start) =>
          distance(start) < distance(best) ? start : best,
        ),
      };
    }
  }
  throw new Error(
    only === undefined
      ? `Symbol "${symbol}" not found`
      : `Symbol "${symbol}" not found on line ${only + 1}: "${lines[only].trim()}"`,
  );
}

/** The index right after `text` in `line`. Throws when it is not found. */
export function findEndOfText(line: string, text: string): number {
  const index = findOccurrences(line, text).at(0) ?? line.indexOf(text);
  if (index === -1) {
    throw new Error(`Text "${text}" not found on the line: "${line.trim()}"`);
  }
  return index + text.length;
}
