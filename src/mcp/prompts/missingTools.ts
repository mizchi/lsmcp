/**
 * The text of a guide, with a note about the tools it names that this server
 * does not have, because of --disable or the configuration
 */
export function noteMissingTools(text: string, toolNames: string[]): string {
  const named = [...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map(
    (match) => match[1],
  );
  const missing = [...new Set(named)].filter(
    (name) => !toolNames.includes(name),
  );
  if (missing.length === 0) {
    return text;
  }
  const list = missing.map((name) => `\`${name}\``).join(", ");
  return `${text}

Note: this server does not have ${list}. Skip the steps that need them, and say so in your answer.`;
}
