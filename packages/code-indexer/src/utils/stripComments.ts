// The ends are optional: without, each start would search the rest for one
const TEXT_OR_COMMENT =
  /("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)|(`(?:[^`\\]|\\[^])*`?)|\/\/.*|\/\*[^]*?(?:\*\/|$)/g;

/**
 * JavaScript, TypeScript or JSON code without its comments. Template literals
 * are emptied, as they can contain what looks like code.
 */
export function stripComments(code: string): string {
  return code.replace(
    TEXT_OR_COMMENT,
    (_, text?: string, template?: string) => text ?? (template ? "``" : " "),
  );
}

/**
 * The code with spaces for comments and for what is in strings, so that all
 * else stays put
 */
export function blankTextAndComments(code: string): string {
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  return code.replace(TEXT_OR_COMMENT, (match) =>
    match.startsWith("/")
      ? blank(match)
      : match[0] + blank(match.slice(1, -1)) + match.slice(1).slice(-1),
  );
}
