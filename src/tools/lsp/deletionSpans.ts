/** Offsets in a text; `end` is not part of it */
export interface Span {
  start: number;
  end: number;
}

const DECLARATION_KEYWORDS = new Set(
  (
    "export declare const let var using await type pub static mut val final " +
    "lateinit public private protected internal readonly"
  ).split(" "),
);

function findLineStart(text: string, offset: number): number {
  return text.lastIndexOf("\n", offset - 1) + 1;
}

/** Where the keywords right before `offset` start, on the same line */
function findKeywords(text: string, offset: number): number {
  const lineStart = findLineStart(text, offset);
  let start = offset;
  for (;;) {
    const before = text.slice(lineStart, start).trimEnd();
    let wordLength = 0;
    while (/\w/.test(before.at(-1 - wordLength) ?? "")) {
      wordLength++;
    }
    const wordStart = lineStart + before.length - wordLength;
    if (
      !DECLARATION_KEYWORDS.has(
        text.slice(wordStart, lineStart + before.length),
      )
    ) {
      return start;
    }
    start = wordStart;
  }
}

/** Where documentation, attributes and decorators right above a line start */
export function findDocumentation(text: string, lineStart: number): number {
  let start = lineStart;
  while (start > 0) {
    let line = findLineStart(text, start - 1);
    let content = text.slice(line, start).trim();
    if (content.endsWith("*/")) {
      const comment = text.lastIndexOf("/*", start);
      if (comment === -1) {
        break;
      }
      line = findLineStart(text, comment);
      content = text.slice(line, start).trim();
    }
    if (!/^(?:\/\*\*|\/\/\/|#\[|@)/.test(content)) {
      break;
    }
    start = line;
  }
  return start;
}

/** The offset of the innermost bracket that is open at `offset`, or -1 */
function findOpenBracket(text: string, offset: number): number {
  let depth = 0;
  for (let i = offset - 1; i >= 0; i--) {
    if (")]}".includes(text[i])) {
      depth++;
    } else if ("([{".includes(text[i]) && depth-- === 0) {
      return i;
    }
  }
  return -1;
}

/** With the lines that would be left empty, and one of two empty lines */
export function withEmptyLines(text: string, { start, end }: Span): Span {
  const lineStart = findLineStart(text, start);
  const rest = /^[ \t]*(?:\r?\n|$)/.exec(text.slice(end));
  if (text.slice(lineStart, start).trim() !== "" || !rest) {
    return { start, end };
  }
  const lineEnd = end + rest[0].length;
  const isAfterEmptyLine = /(?:^|\n)[ \t]*\r?\n$/.test(
    text.slice(0, lineStart),
  );
  const emptyLine = /^[ \t]*(?:\r?\n|$)/.exec(text.slice(lineEnd));
  return {
    start: lineStart,
    end:
      lineStart === 0 || isAfterEmptyLine
        ? lineEnd + (emptyLine?.[0].length ?? 0)
        : lineEnd,
  };
}

/** An item of a list, with the comma that separates it from the others */
function withComma(text: string, { start, end }: Span): Span | undefined {
  const after = /^\s*,/.exec(text.slice(end));
  if (after) {
    const withAfter = { start, end: end + after[0].length };
    const lines = withEmptyLines(text, withAfter);
    if (lines.end !== withAfter.end) {
      return lines;
    }
    const space = /^\s*/.exec(text.slice(withAfter.end))![0];
    return { start, end: withAfter.end + space.length };
  }
  const before = /,\s*$/.exec(text.slice(0, start));
  return before ? { start: before.index, end } : undefined;
}

/**
 * All of a declaration: with the keywords before it and its documentation, or
 * with its comma when others are declared together with it. `span` is the
 * range that the language server gives and `name` that of the name.
 * Undefined when the rest would not be valid without it.
 */
export function findDeclaration(
  text: string,
  span: Span,
  name: Span,
): Span | undefined {
  const after = text.slice(span.end);
  const isOnlyName = span.start === name.start && span.end === name.end;
  if (isOnlyName && !/^[ \t]*(?:[;,})\r\n]|\/\/|#|$)/.test(after)) {
    return undefined; // What else belongs to the declaration is not known
  }

  const isAtLineStart = (offset: number) =>
    text.slice(findLineStart(text, offset), offset).trim() === "";
  const item = withComma(text, span);
  if (item) {
    const bracket = findOpenBracket(text, span.start);
    const line = text.slice(findLineStart(text, span.start), span.start);
    if (
      text[bracket] === "[" ||
      (text[bracket] === "(" &&
        !/\b(?:const|var|type|for)\s*$/.test(text.slice(0, bracket))) ||
      (isOnlyName &&
        text[bracket] !== "{" &&
        !/^\s*(?:export|declare|const|let|var)\b/.test(line))
    ) {
      return undefined; // The place in the list has a meaning
    }
    return isAtLineStart(item.start)
      ? {
          start: findDocumentation(text, findLineStart(text, item.start)),
          end: item.end,
        }
      : item;
  }
  const start = findKeywords(text, span.start);
  const before = text.slice(0, start);
  if (
    !/(?:^|\n|[{};]|\*\/)[ \t]*$/.test(before) ||
    /^(?!\s*\/\/).*[([=]$/.test(before.trimEnd().split("\n").at(-1)!)
  ) {
    return undefined; // In an expression
  }
  const end =
    span.end + /^[ \t]*;?(?:[ \t]*\/\/[^\n]*)?/.exec(after)![0].length;
  return withEmptyLines(text, {
    start: isAtLineStart(start)
      ? findDocumentation(text, findLineStart(text, start))
      : start,
    end,
  });
}

/**
 * What to delete for a name in an import or export: its item in the list, or
 * all of the statement when nothing else is in it. Undefined when the name is
 * somewhere else.
 */
export function findImportOrExport(text: string, name: Span): Span | undefined {
  const defaultImport = /(?:^|\n|;)[ \t]*(import\s+(?:type\s+)?)$/.exec(
    text.slice(0, name.start),
  );
  if (defaultImport) {
    const rest = /^\s+from\s*(?:"[^"\n]*"|'[^'\n]*')[ \t]*;?/.exec(
      text.slice(name.end),
    );
    return rest
      ? withEmptyLines(text, {
          start: name.start - defaultImport[1].length,
          end: name.end + rest[0].length,
        })
      : undefined;
  }

  const open = findOpenBracket(text, name.start);
  const statement =
    text[open] === "{"
      ? /(?:^|\n|;)[ \t]*((?:import|export)\b(?:\s+type\b|\s+[\w$]+\s*,)?\s*)$/.exec(
          text.slice(0, open),
        )
      : null;
  const close = text.indexOf("}", name.end);
  if (!statement || close === -1) {
    return undefined;
  }
  const before = text.slice(open + 1, name.start);
  const after = text.slice(name.end, close);
  const item = {
    start:
      name.start - before.slice(before.lastIndexOf(",") + 1).trimStart().length,
    end: name.end + /^[^,]*/.exec(after)![0].trimEnd().length,
  };
  const isOnlyItem =
    text.slice(open + 1, item.start).trim() === "" &&
    /^\s*,?\s*$/.test(text.slice(item.end, close));
  if (!isOnlyItem || statement[1].includes(",")) {
    return withComma(text, item) ?? item;
  }
  const from = /^\s*from\s*(?:"[^"\n]*"|'[^'\n]*')/.exec(text.slice(close + 1));
  const end = close + 1 + (from?.[0].length ?? 0);
  return withEmptyLines(text, {
    start: open - statement[1].length,
    end: end + /^[ \t]*;?/.exec(text.slice(end))![0].length,
  });
}

/** Sorted, and one for those that overlap */
export function mergeSpans(spans: Span[]): Span[] {
  const merged: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) {
      last.end = Math.max(last.end, span.end);
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}

const NO_PYTHON_CODE = /^\s*(?:#|$)/;

/**
 * What to put in the place of each span of Python code: `pass` when nothing
 * else is left in the block, which would not be valid, or else nothing.
 */
export function fillPythonBlocks(text: string, spans: Span[]): string[] {
  const filled = new Set<number>();
  return spans.map(({ start, end }, i) => {
    const indentation = /^[ \t]*/.exec(text.slice(start, end))![0];
    if (!indentation || findLineStart(text, start) !== start) {
      return "";
    }
    // Lines before and after that are not deleted with other spans
    const keep = (from: number, to: number, others: Span[]) => {
      let kept = "";
      let offset = from;
      for (const other of others) {
        kept += text.slice(offset, other.start);
        offset = other.end;
      }
      return (kept + text.slice(offset, to)).split("\n");
    };
    const before = keep(0, start, spans.slice(0, i));
    const header = before.findLastIndex((line) => !NO_PYTHON_CODE.test(line));
    const next = keep(end, text.length, spans.slice(i + 1)).find(
      (line) => !NO_PYTHON_CODE.test(line),
    );
    // With a comment, it can also be text such as "a: # b" of the same block
    const line = before[header] ?? "";
    const startsBlock =
      /:\s*$/.test(line) ||
      (/:\s*#/.test(line) && line.search(/\S/) < indentation.length);
    const isEmpty =
      startsBlock &&
      (next === undefined || next.search(/\S/) < indentation.length);
    if (!isEmpty || filled.has(header)) {
      return "";
    }
    filled.add(header);
    return `${indentation}pass${/\r?\n/.exec(text)?.[0] ?? "\n"}`;
  });
}
