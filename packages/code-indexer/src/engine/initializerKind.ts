import type { Range } from "vscode-languageserver-types";
import { SymbolKind } from "vscode-languageserver-types";

const JAVASCRIPT = /\.[cm]?[jt]sx?$/;
const TEXT_OR_COMMENT =
  /"(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'|\/\/[^\n]*|\/\*[^]*?\*\//y;
const TEMPLATE_TEXT = /(?:\\[^]|\$(?!\{)|[^`\\$])*/y;
const REGEX = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/\w*/y;
/** What stands before a "/" that starts a regular expression */
const BEFORE_REGEX = /(?:[(,=:[!&|?{;+*%~^-]|=>|\breturn|^)\s*$/;
const SPACE = /(?:\s|\/\/[^\n]*|\/\*[^]*?\*\/)*/y;
const NAME = /[\p{ID_Start}$_][\p{ID_Continue}$]*/uy;

function skip(pattern: RegExp, code: string, offset: number): number {
  pattern.lastIndex = offset;
  return pattern.test(code) ? pattern.lastIndex : offset;
}

/** The offset after the template literal at `offset` */
function skipTemplate(code: string, offset: number): number {
  let i = skip(TEMPLATE_TEXT, code, offset + 1);
  while (code.startsWith("${", i)) {
    const close = findOutside(code, i + 2, (at) => code[at] === "}");
    if (close === -1) {
      return code.length;
    }
    i = skip(TEMPLATE_TEXT, code, close + 1);
  }
  return Math.min(i + 1, code.length);
}

/** The offset after a string, a comment or a regular expression at `offset` */
function skipText(code: string, offset: number): number {
  if (code[offset] === "`") {
    return skipTemplate(code, offset);
  }
  const next = skip(TEXT_OR_COMMENT, code, offset);
  // The few characters before are enough, and keep this fast
  return next === offset &&
    code[offset] === "/" &&
    BEFORE_REGEX.test(code.slice(Math.max(0, offset - 20), offset))
    ? skip(REGEX, code, offset)
    : next;
}

/**
 * The offset of the first character outside of brackets, strings and comments
 * that `isEnd` accepts, or -1
 */
function findOutside(
  code: string,
  offset: number,
  isEnd: (offset: number) => boolean,
): number {
  let depth = 0;
  for (let i = offset; i < code.length; i++) {
    const next = skipText(code, i);
    if (next > i) {
      i = next - 1;
    } else if (depth === 0 && isEnd(i)) {
      return i;
    } else if (code.startsWith("=>", i)) {
      i++;
    } else if ("([{<".includes(code[i])) {
      depth++;
    } else if (")]}>".includes(code[i])) {
      depth--;
    }
  }
  return -1;
}

/** The offset after the bracket that closes the one at `offset`, or -1 */
function findAfterBracket(code: string, offset: number): number {
  const close = { "(": ")", "<": ">", "{": "}" }[code[offset]];
  // Counting only this kind keeps comparisons apart
  let depth = 0;
  for (let i = offset; i < code.length; i++) {
    const next = skipText(code, i);
    if (next > i) {
      i = next - 1;
    } else if (code.startsWith("=>", i)) {
      i++;
    } else if (code[i] === code[offset]) {
      depth++;
    } else if (code[i] === close && --depth === 0) {
      return i + 1;
    }
  }
  return -1;
}

/** `code` starts with an expression */
function isArrowFunction(code: string): boolean {
  let i = skip(SPACE, code, skip(/async\b/y, code, 0));
  if (code.startsWith("=>", i)) {
    // A parameter with the name "async"
    return i > 0;
  }
  const afterName = skip(NAME, code, i);
  if (afterName > i) {
    return code.startsWith("=>", skip(SPACE, code, afterName));
  }
  for (const bracket of "<(") {
    if (code[i] === bracket) {
      i = findAfterBracket(code, i);
      if (i === -1) {
        return false;
      }
      i = skip(SPACE, code, i);
    } else if (bracket === "(") {
      return false;
    }
  }
  return (
    code.startsWith("=>", i) ||
    // The type of the result
    (code[i] === ":" &&
      findOutside(code, i + 1, (at) => code.startsWith("=>", at)) !== -1)
  );
}

/**
 * Nothing follows the body of the function or class that `code` starts with.
 * Braces before the body, as in `(): { a: number } {`, are followed by it.
 */
function endsWithBody(code: string): boolean {
  let i = 0;
  while (i < code.length) {
    const open = findOutside(code, i, (at) => code[at] === "{");
    const end = open === -1 ? -1 : findAfterBracket(code, open);
    if (end === -1) {
      return false;
    }
    i = skip(SPACE, code, end);
    if (i < code.length && !/[{[|&]/.test(code[i])) {
      return false;
    }
    if (code.startsWith("||", i) || code.startsWith("&&", i)) {
      return false;
    }
  }
  return true;
}

/**
 * TypeScript servers give `const f = () => {}` the kind of any other variable.
 * The kind of its value, when that is a function or a class.
 */
export function getInitializerKind(
  uri: string,
  lines: string[],
  kind: SymbolKind,
  range: Range,
  nameRange: Range,
): SymbolKind {
  if (
    (kind !== SymbolKind.Variable && kind !== SymbolKind.Constant) ||
    !JAVASCRIPT.test(uri)
  ) {
    return kind;
  }
  const { start, end } = { start: nameRange.end, end: range.end };
  const declaration = lines.slice(start.line, end.line + 1);
  // The end first, as both can be on the same line
  declaration.push(declaration.pop()?.slice(0, end.character) ?? "");
  declaration[0] = declaration[0].slice(start.character);
  const code = declaration.join("\n");

  const equals = findOutside(
    code,
    0,
    (i) => code[i] === "=" && code[i + 1] !== ">",
  );
  if (equals === -1) {
    return kind;
  }
  const value = code.slice(skip(SPACE, code, equals + 1)).trimEnd();
  if (/^class\b/.test(value)) {
    return endsWithBody(value) ? SymbolKind.Class : kind;
  }
  const afterAsync = value.slice(
    skip(SPACE, value, skip(/async\b/y, value, 0)),
  );
  const isFunction = /^function\b/.test(afterAsync)
    ? endsWithBody(afterAsync)
    : isArrowFunction(value);
  return isFunction ? SymbolKind.Function : kind;
}
