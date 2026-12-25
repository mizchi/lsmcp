import { findOpenBracket, withEmptyLines, type Span } from "./deletionSpans.ts";

interface Statement extends Span {
  /** The columns of white space before it, or -1 when it follows a ";" */
  indentation: number;
  /** Whether a block belongs to it, on the lines after it */
  hasBlock: boolean;
}

const STRING =
  /"""(?:\\[^]|[^\\])*?(?:"""|$)|'''(?:\\[^]|[^\\])*?(?:'''|$)|"(?:\\(?:\r\n|[^])|[^"\\\n])*"?|'(?:\\(?:\r\n|[^])|[^'\\\n])*'?/y;

/** The offset after the text of an f-string, or before the "}" of a format */
function skipFormattedText(
  text: string,
  offset: number,
  quote: string,
  isFormat: boolean,
): number {
  let i = offset;
  while (i < text.length) {
    if (text.startsWith(quote, i)) {
      return isFormat ? i : i + quote.length;
    }
    if (isFormat && text[i] === "}") {
      return i;
    }
    if (quote.length === 1 && text[i] === "\n") {
      return i;
    }
    if (text[i] === "{") {
      i =
        !isFormat && text[i + 1] === "{"
          ? i + 2
          : skipReplacementField(text, i + 1, quote);
    } else {
      // A "\" escapes no brace
      i +=
        text[i] !== "\\" || /[{}]/.test(text[i + 1] ?? "")
          ? 1
          : text.startsWith("\r\n", i + 1)
            ? 3
            : 2;
    }
  }
  return text.length;
}

/** The offset after the "}" of an expression in an f-string */
function skipReplacementField(
  text: string,
  offset: number,
  quote: string,
): number {
  let depth = 0;
  let i = offset;
  while (i < text.length) {
    if (depth === 0 && text[i] === "}") {
      return i + 1;
    }
    if (depth === 0 && text[i] === ":") {
      i = skipFormattedText(text, i + 1, quote, true);
      return text[i] === "}" ? i + 1 : i;
    }
    if ("([{".includes(text[i])) {
      depth++;
    } else if (")]}".includes(text[i])) {
      depth--;
    }
    i = skipToken(text, i);
  }
  return text.length;
}

/** The offset after a string, a comment, an escape or a single character */
function skipToken(text: string, offset: number): number {
  const isFormatted =
    /["']/.test(text[offset]) &&
    /(?<!\p{ID_Continue})(?:[ft]r?|r[ft])$/iu.test(
      text.slice(Math.max(offset - 3, 0), offset),
    );
  if (isFormatted) {
    const quote = text[offset];
    const long = quote.repeat(3);
    const opening = text.startsWith(long, offset) ? long : quote;
    return skipFormattedText(text, offset + opening.length, opening, false);
  }
  STRING.lastIndex = offset;
  if (STRING.test(text)) {
    return STRING.lastIndex;
  }
  if (text[offset] === "#") {
    const lineEnd = text.indexOf("\n", offset);
    return lineEnd === -1 ? text.length : lineEnd;
  }
  if (text[offset] === "\\") {
    return offset + (text.startsWith("\r\n", offset + 1) ? 3 : 2);
  }
  return offset + 1;
}

/** The statements of Python code, those in blocks too, in their order */
function listStatements(text: string): Statement[] {
  const statements: Statement[] = [];
  let current: Statement | undefined;
  let lineStart = 0;
  let isAfterSemicolon = false;
  let depth = 0;
  for (let i = 0; i < text.length;) {
    const next = Math.min(skipToken(text, i), text.length);
    const isSpace = /\s/.test(text[i]);
    if (depth === 0 && (text[i] === "\n" || text[i] === ";")) {
      isAfterSemicolon = text[i] === ";";
      current = undefined;
      lineStart = isAfterSemicolon ? lineStart : next;
    } else if (!current && text[i] === "\f") {
      lineStart = next; // Python counts the columns from here
    } else if (!isSpace && text[i] !== "#") {
      if (!current) {
        current = {
          start: i,
          end: next,
          indentation: isAfterSemicolon ? -1 : i - lineStart,
          hasBlock: false,
        };
        statements.push(current);
      }
      current.end = next;
      current.hasBlock = depth === 0 && text[i] === ":";
      if ("([{".includes(text[i])) {
        depth++;
      } else if (")]}".includes(text[i])) {
        depth = Math.max(depth - 1, 0);
      }
    }
    i = next;
  }
  return statements;
}

function startsLambda(code: string, offset: number): boolean {
  return (
    code.startsWith("lambda", offset) &&
    !/\p{ID_Continue}/u.test(
      (code[offset - 1] ?? "") + (code[offset + 6] ?? ""),
    )
  );
}

/**
 * Code of the same length with spaces for comments and continued lines, and
 * nothing that looks like code in strings
 */
function maskText(code: string): string {
  let masked = "";
  while (masked.length < code.length) {
    const start = masked.length;
    const next = Math.min(skipToken(code, start), code.length);
    masked +=
      next === start + 1 && !/["'#\\]/.test(code[start])
        ? code[start]
        : (/["']/.test(code[start]) ? "_" : " ").repeat(next - start);
  }
  return masked;
}

/** The offsets of each "=" in a statement that assigns */
function findAssignments(code: string): number[] {
  const offsets: number[] = [];
  let depth = 0;
  for (let i = 0; i < code.length; i = skipToken(code, i)) {
    if ("([{".includes(code[i])) {
      depth++;
    } else if (")]}".includes(code[i])) {
      depth--;
    } else if (depth > 0) {
      continue;
    } else if (startsLambda(code, i)) {
      break; // Its parameters can have a "=" too
    } else if (
      code[i] === "=" &&
      code[i + 1] !== "=" &&
      !/[=!<>:+\-*/%@&|^]/.test(code[i - 1] ?? "")
    ) {
      offsets.push(i);
    }
  }
  return offsets;
}

/**
 * What to delete for a name that Python code defines there with `def`, `class`
 * or an assignment. Language servers can give only the name as the range of
 * the last, and only one of several definitions of a name. Undefined for a
 * name in any other place.
 */
export function findPythonDefinition(
  text: string,
  name: Span,
): Span | undefined {
  const statements = listStatements(text);
  const index = statements.findLastIndex(({ start }) => start <= name.start);
  const statement = statements[index];
  if (!statement || statement.indentation === -1) {
    return undefined;
  }
  const before = text.slice(statement.start, name.start);
  const after = statements.slice(index + 1);

  if (/^(?:(?:async\s+)?def|class)\s+$/.test(before)) {
    // With what follows a ";" on the same line, or else with its block
    const next = after.findIndex(({ indentation }) =>
      statement.hasBlock
        ? indentation !== -1 && indentation <= statement.indentation
        : indentation !== -1,
    );
    const last = next === -1 ? statements.at(-1)! : statements[index + next];
    let first = statement;
    for (let i = index - 1; text[statements[i]?.start] === "@"; i--) {
      first = statements[i];
    }
    return withEmptyLines(text, {
      start: first.start - first.indentation,
      end: findCommentEnd(text, last.end),
    });
  }
  if (
    !/^(?:(?:self|cls)\s*\.\s*)?$/.test(before) ||
    !/^\s*(?::(?!=)|=(?!=))/.test(
      maskText(text.slice(name.end, statement.end)),
    ) ||
    // `a = b = 1` assigns to others too
    findAssignments(text.slice(statement.start, statement.end)).length > 1
  ) {
    return undefined;
  }
  return removeStatement(text, statements, index);
}

/** What to delete for a statement without a block */
function removeStatement(
  text: string,
  statements: Statement[],
  index: number,
): Span {
  const { start, end, indentation } = statements[index];
  const next = statements[index + 1];
  if (next?.indentation === -1) {
    return { start, end: next.start };
  }
  return indentation === -1
    ? { start: statements[index - 1].end, end }
    : withEmptyLines(text, {
        start: start - indentation,
        end: findCommentEnd(text, end),
      });
}

/** The names that a statement imports, each with the one after its "as" */
function listImportedNames(text: string, { start, end }: Span): Span[] {
  const header = /^from\b[^]*?\bimport\b/.exec(text.slice(start, end));
  const names: Span[] = [];
  let isNew = true;
  for (let i = start + (header?.[0].length ?? end); i < end;) {
    const next = skipToken(text, i);
    if (text[i] === ",") {
      isNew = true;
    } else if (/[^\s#\\()]/.test(text[i])) {
      if (isNew) {
        names.push({ start: i, end: next });
        isNew = false;
      }
      names.at(-1)!.end = next;
    }
    i = next;
  }
  return names;
}

/**
 * An item of a list, with a comma that separates it from the others. Only the
 * item when it is alone, or when a comment follows the comma before it.
 */
function withSeparator(
  text: string,
  { start: offset, end: limit }: Span,
  item: Span,
): Span {
  const after = /^\s*,/.exec(maskText(text.slice(item.end, limit)));
  if (after) {
    const span = { start: item.start, end: item.end + after[0].length };
    const lines = withEmptyLines(text, span);
    if (lines.end !== span.end) {
      return lines;
    }
    const space = /^[\s\\]*/.exec(text.slice(span.end))![0];
    return { start: span.start, end: span.end + space.length };
  }
  const before = /,\s*$/.exec(maskText(text.slice(offset, item.start)));
  const comma = offset + (before?.index ?? 0);
  return before && !text.slice(comma, item.start).includes("#")
    ? { start: comma, end: item.end }
    : withEmptyLines(text, item);
}

/**
 * What to delete for a name that Python code imports with `from`, or that is
 * in the list of `__all__`: its item, or all of an import that has no other.
 * Undefined for a name in any other place.
 */
export function findPythonImport(text: string, name: Span): Span | undefined {
  const statements = listStatements(text);
  const index = statements.findLastIndex(({ start }) => start <= name.start);
  const statement = statements[index];
  if (!statement) {
    return undefined;
  }
  if (/^__all__\b/.test(text.slice(statement.start, name.start))) {
    const item = { start: name.start - 1, end: name.end + 1 };
    const code = maskText(text.slice(statement.start, statement.end));
    const start = item.start - statement.start;
    const end = item.end - statement.start;
    // Not a part of a longer string
    const isInList =
      /^(["']).*\1$/.test(text.slice(item.start, item.end)) &&
      /^_+$/.test(code.slice(start, end)) &&
      /[[,]\s*$/.test(code.slice(0, start)) &&
      /^\s*[\],]/.test(code.slice(end)) &&
      code[findOpenBracket(code, start)] === "[";
    return isInList ? withSeparator(text, statement, item) : undefined;
  }

  const names = listImportedNames(text, statement);
  const position = names.findIndex(
    ({ start, end }) => start <= name.start && name.end <= end,
  );
  if (position === -1) {
    return undefined;
  }
  // `x as a, x as b` goes together, as each is found for x
  const words = (item: Span) =>
    text.slice(item.start, item.end).split(/[\s\\]+/);
  const isSame = (item: Span) =>
    words(item)[0] === text.slice(name.start, name.end);
  let first = position;
  let last = position;
  if (isSame(names[position])) {
    while (first > 0 && isSame(names[first - 1])) first--;
    while (last < names.length - 1 && isSame(names[last + 1])) last++;
  }
  return last - first + 1 === names.length
    ? removeStatement(text, statements, index)
    : withSeparator(text, statement, {
        start: names[first].start,
        end: names[last].end,
      });
}

/** Whether Python code assigns to a name there, alone or with others */
export function isPythonTarget(text: string, name: Span): boolean {
  const statement = listStatements(text).findLast(
    ({ start }) => start <= name.start,
  );
  if (!statement) {
    return false;
  }
  const code = maskText(text.slice(statement.start, statement.end));
  const start = name.start - statement.start;
  const end = name.end - statement.start;
  if (
    !findAssignments(code).some((offset) => offset >= end) ||
    !/(?:^|[,([*=])\s*(?:(?:self|cls)\s*\.\s*)?$/.test(code.slice(0, start)) ||
    !/^\s*(?:[,)\]]|=(?!=))/.test(code.slice(end))
  ) {
    return false;
  }
  let bracket = findOpenBracket(code, start);
  while (bracket !== -1) {
    if (/[^\s,([=*]\s*$/.test(code.slice(0, bracket))) {
      return false; // An index or an argument
    }
    bracket = findOpenBracket(code, bracket);
  }
  return true;
}

/** The offset after a ";" and a comment that stand right after `offset` */
function findCommentEnd(text: string, offset: number): number {
  const rest = /^[ \t]*;?[ \t]*(?:#[^\r\n]*)?/.exec(text.slice(offset))![0];
  return offset + rest.length;
}

/**
 * What to put in the place of each span of Python code: `pass` for the first
 * statement of a block of which nothing is left, or else nothing. The spans
 * are sorted and do not overlap.
 */
export function fillPythonBlocks(text: string, spans: Span[]): string[] {
  const texts = spans.map(() => "");
  const statements = listStatements(text).map((statement) => ({
    ...statement,
    deletedBy: spans.findIndex(
      ({ start, end }) => start <= statement.start && statement.end <= end,
    ),
  }));
  for (const [i, header] of statements.entries()) {
    if (!header.hasBlock || header.deletedBy !== -1) {
      continue;
    }
    let next = i + 1;
    while (statements[next] && statements[next].deletedBy !== -1) {
      next++;
    }
    const first = statements[i + 1];
    const kept = statements[next];
    if (
      next === i + 1 ||
      first.indentation <= header.indentation ||
      kept?.indentation === -1 ||
      kept?.indentation > header.indentation
    ) {
      continue;
    }
    const { start, end } = spans[first.deletedBy];
    const deleted = text.slice(start, end);
    texts[first.deletedBy] =
      /^[ \t]*/.exec(deleted)![0] +
      "pass" +
      (deleted.endsWith("\n") || end === text.length
        ? (/\r?\n/.exec(text)?.[0] ?? "\n")
        : "");
  }
  return texts;
}
