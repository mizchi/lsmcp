import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  isGitignored,
  readGitignore,
  readParentGitignores,
  type GitignoreRule,
} from "./gitignore.ts";

export interface WalkedEntry {
  /** Relative to the directory that was walked, with "/" on all systems */
  path: string;
  isDirectory: boolean;
  isLink: boolean;
}

/**
 * What is below a directory, without what .gitignore excludes. Directories
 * that `accept` refuses are not read, and links are not followed.
 */
export async function walkDirectory(
  directory: string,
  options: {
    recursive?: boolean;
    accept?: (entry: WalkedEntry) => boolean;
  } = {},
): Promise<WalkedEntry[]> {
  const { recursive = true, accept = () => true } = options;
  const root = resolve(directory);

  const walk = async (
    parent: string,
    parentRules: GitignoreRule[],
  ): Promise<WalkedEntry[]> => {
    const absolute = join(root, parent);
    let dirents: Dirent[];
    try {
      dirents = await readdir(absolute, { withFileTypes: true });
    } catch {
      return []; // Removed in the meantime, or not readable
    }
    const rules = dirents.some(({ name }) => name === ".gitignore")
      ? [...parentRules, ...(await readGitignore(absolute))]
      : parentRules;

    const found = await Promise.all(
      dirents.map(async (dirent) => {
        const entry = {
          path: parent ? `${parent}/${dirent.name}` : dirent.name,
          isDirectory: dirent.isDirectory(),
          isLink: dirent.isSymbolicLink(),
        };
        if (
          dirent.name === ".git" ||
          !accept(entry) ||
          isGitignored(join(root, entry.path), entry.isDirectory, rules)
        ) {
          return [];
        }
        return entry.isDirectory && recursive
          ? [entry, ...(await walk(entry.path, rules))]
          : [entry];
      }),
    );
    return found.flat();
  };

  return walk("", await readParentGitignores(root));
}
