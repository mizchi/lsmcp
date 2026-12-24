import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { Minimatch } from "minimatch";

/** One line of a .gitignore file */
export interface GitignoreRule {
  /** The directory that has the .gitignore file */
  base: string;
  matcher: Minimatch;
  negated: boolean;
  directoryOnly: boolean;
}

function parseRule(base: string, line: string): GitignoreRule | null {
  // Spaces at the end only count when escaped
  let pattern = line.replace(/\r$/, "");
  while (pattern.endsWith(" ") && !pattern.endsWith("\\ ")) {
    pattern = pattern.slice(0, -1);
  }
  if (!pattern || pattern.startsWith("#")) {
    return null;
  }
  const negated = pattern.startsWith("!");
  if (negated) {
    pattern = pattern.slice(1);
  }
  const directoryOnly = pattern.endsWith("/");
  if (directoryOnly) {
    pattern = pattern.slice(0, -1);
  }
  // Without a slash, a pattern applies at any depth
  const glob = pattern.includes("/")
    ? pattern.replace(/^\//, "")
    : `**/${pattern}`;
  const matcher = new Minimatch(glob, {
    dot: true,
    nobrace: true,
    noext: true,
    nocomment: true,
    nonegate: true,
  });
  return { base, matcher, negated, directoryOnly };
}

/** The rules in the .gitignore file of a directory */
export async function readGitignore(
  directory: string,
): Promise<GitignoreRule[]> {
  let content: string;
  try {
    content = await readFile(join(directory, ".gitignore"), "utf-8");
  } catch {
    return [];
  }
  return content
    .split("\n")
    .map((line) => parseRule(directory, line))
    .filter((rule) => rule !== null);
}

/**
 * Whether rules exclude a path. Directories above it are not looked at: what
 * is in an excluded directory is excluded, whatever the rules say of it.
 */
export function isGitignored(
  path: string,
  isDirectory: boolean,
  rules: GitignoreRule[],
): boolean {
  // The last rule that matches decides
  const rule = rules.findLast(
    ({ base, matcher, directoryOnly }) =>
      (isDirectory || !directoryOnly) &&
      matcher.match(relative(base, path).split(sep).join("/")),
  );
  return rule !== undefined && !rule.negated;
}

/**
 * The rules that directories above a path in the same repository have for its
 * content. None when they exclude the path itself: it was asked for.
 */
export async function readParentGitignores(
  path: string,
): Promise<GitignoreRule[]> {
  const parents: string[] = [];
  let current = path;
  while (!existsSync(join(current, ".git"))) {
    const parent = dirname(current);
    if (parent === current) {
      return []; // Not in a repository
    }
    parents.unshift(parent);
    current = parent;
  }

  const rules: GitignoreRule[] = [];
  for (const [i, parent] of parents.entries()) {
    rules.push(...(await readGitignore(parent)));
    if (isGitignored(parents[i + 1] ?? path, true, rules)) {
      return [];
    }
  }
  return rules;
}
