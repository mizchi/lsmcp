import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { minimatch } from "minimatch";
import {
  DEFAULT_FILES,
  isIndexedFile,
  type IndexConfig,
} from "../config/config.ts";
import { walkDirectory } from "./walk.ts";

/**
 * The files below the root that belong in the index, relative to the root and
 * with "/" on all systems. Files that .gitignore excludes are left out, and
 * directories that cannot have any other files are not read.
 */
export async function findIndexedFiles(
  rootPath: string,
  config: Pick<IndexConfig, "files" | "ignorePatterns">,
): Promise<string[]> {
  const patterns = config.files?.length ? config.files : DEFAULT_FILES;
  // Patterns such as "**/dist/**" cover all that is in a directory
  const ignoredDirectories = (config.ignorePatterns ?? [])
    .filter((p) => p.endsWith("/**") && !p.startsWith("!"))
    .map((p) => p.slice(0, -"/**".length));

  const entries = await walkDirectory(rootPath, {
    accept: ({ path, isDirectory }) =>
      isDirectory
        ? patterns.some((p) => minimatch(path, p, { partial: true })) &&
          !ignoredDirectories.some((p) => minimatch(path, p, { dot: true }))
        : isIndexedFile(path, config),
  });
  return entries.filter((e) => !e.isDirectory).map((e) => e.path);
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
