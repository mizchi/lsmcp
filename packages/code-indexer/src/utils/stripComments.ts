/**
 * JavaScript, TypeScript or JSON code without its comments. Template literals
 * are emptied, as they can contain what looks like code.
 */
export function stripComments(code: string): string {
  // The ends are optional: without, each start would search the rest for one
  return code.replace(
    /("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)|(`(?:[^`\\]|\\[^])*`?)|\/\/.*|\/\*[^]*?(?:\*\/|$)/g,
    (_, text?: string, template?: string) => text ?? (template ? "``" : " "),
  );
}
