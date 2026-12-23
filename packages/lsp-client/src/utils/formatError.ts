export type ErrorContext = Record<string, unknown>;

/** The message of `error`, followed by `context` as JSON */
export function formatError(error: unknown, context: ErrorContext): string {
  const message = error instanceof Error ? error.message : String(error);
  return `${message} (Context: ${JSON.stringify(context)})`;
}
