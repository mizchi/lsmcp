import type { Range } from "vscode-languageserver-types";
import { SymbolKind } from "vscode-languageserver-types";

const JAVASCRIPT = /\.[cm]?[jt]sx?$/;
const TEXT_OR_COMMENT =
  /"(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'|`(?:\\[^]|[^`\\])*`|\/\/[^\n]*|\/\*[^]*?\*\//y;
const SPACE = /(?:\s|\/\/[^\n]*|\/\*[^]*?\*\/)*/y;

function skip(pattern: RegExp, code: string, offset: number): number {
  pattern.lastIndex = offset;
  return pattern.test(code) ? pattern.lastIndex : offset;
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
    const next = skip(TEXT_OR_COMMENT, code, i);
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
  const close = { "(": ")", "<": ">" }[code[offset]];
  // Counting only this kind keeps comparisons in default values apart
  let depth = 0;
  for (let i = offset; i < code.length; i++) {
    const next = skip(TEXT_OR_COMMENT, code, i);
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
  let i = skip(/async\b(?!\s*=>)/y, code, 0);
  i = skip(SPACE, code, i);
  const afterName = skip(/[\p{ID_Start}$_][\p{ID_Continue}$]*/uy, code, i);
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
  // With ":" the type of the result follows
  return code.startsWith("=>", i) || code[i] === ":";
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
    return SymbolKind.Class;
  }
  // Not one that is called right away
  const isFunction = /^(?:async\s+)?function\b/.test(value)
    ? value.endsWith("}")
    : isArrowFunction(value);
  return isFunction ? SymbolKind.Function : kind;
}
