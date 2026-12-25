/**
 * A note to add to a guide that names tools which this server does not have,
 * because of --disable or the configuration. The guide has to be without the
 * arguments of the caller, as these can have other names in backticks.
 */
export function missingToolsNote(guide: string, toolNames: string[]): string {
  const named = [...guide.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map(
    (match) => match[1],
  );
  const missing = [...new Set(named)].filter(
    (name) => !toolNames.includes(name),
  );
  if (missing.length === 0) {
    return "";
  }
  const list = missing.map((name) => `\`${name}\``).join(", ");
  return `

Note: this server does not have ${list}. Skip the steps that need them, and say so in your answer.`;
}
