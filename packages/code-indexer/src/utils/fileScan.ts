import type { Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { minimatch } from "minimatch";
import {
  DEFAULT_FILES,
  isIndexedFile,
  type IndexConfig,
} from "../config/config.ts";
import {
  isGitignored,
  readGitignore,
  readParentGitignores,
  type GitignoreRule,
} from "./gitignore.ts";

/**
 * The files below the root that belong in the index, relative to the root and
 * with "/" on all systems. Files that .gitignore excludes are left out, and
 * directories that cannot have any other files are not read.
 */
export async function findIndexedFiles(
  rootPath: string,
  config: Pick<IndexConfig, "files" | "ignorePatterns">,
): Promise<string[]> {
  const root = resolve(rootPath);
  const patterns = config.files?.length ? config.files : DEFAULT_FILES;
  // Patterns such as "**/dist/**" cover all that is in a directory
  const ignoredDirectories = (config.ignorePatterns ?? [])
    .filter((p) => p.endsWith("/**") && !p.startsWith("!"))
    .map((p) => p.slice(0, -"/**".length));

  const walk = async (
    directory: string,
    parentRules: GitignoreRule[],
  ): Promise<string[]> => {
    const path = join(root, directory);
    let entries: Dirent[];
    try {
      entries = await readdir(path, { withFileTypes: true });
    } catch {
      return []; // Removed in the meantime, or not readable
    }
    const rules = entries.some(({ name }) => name === ".gitignore")
      ? [...parentRules, ...(await readGitignore(path))]
      : parentRules;

    const found = await Promise.all(
      entries.map(async (entry) => {
        const file = directory ? `${directory}/${entry.name}` : entry.name;
        const isDirectory = entry.isDirectory();
        const isCandidate = isDirectory
          ? entry.name !== ".git" &&
            patterns.some((p) => minimatch(file, p, { partial: true })) &&
            !ignoredDirectories.some((p) => minimatch(file, p, { dot: true }))
          : isIndexedFile(file, config);
        if (
          !isCandidate ||
          isGitignored(join(root, file), isDirectory, rules)
        ) {
          return [];
        }
        return isDirectory ? walk(file, rules) : [file];
      }),
    );
    return found.flat();
  };

  return walk("", await readParentGitignores(root));
}

/**
 * A value that differs once a file was written to. Undefined when there is no
 * such file.
 */
export async function getFileStamp(
  rootPath: string,
  file: string,
): Promise<string | undefined> {
  try {
    const { mtimeMs, size } = await stat(resolve(rootPath, file));
    return `${mtimeMs}:${size}`;
  } catch {
    return undefined;
  }
}
