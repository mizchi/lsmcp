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

/** The code with spaces for comments and strings, so that all else stays put */
export function blankTextAndComments(code: string): string {
  return code.replace(TEXT_OR_COMMENT, (text) => text.replace(/[^\n]/g, " "));
}
