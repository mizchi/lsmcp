import { glob, stat } from "node:fs/promises";
import { resolve } from "node:path";
import {
  DEFAULT_FILES,
  isIgnoredFile,
  type IndexConfig,
} from "../config/config.ts";

/**
 * The files below the root that belong in the index, relative to the root
 */
export async function findIndexedFiles(
  rootPath: string,
  config: IndexConfig,
): Promise<string[]> {
  const files: string[] = [];
  for await (const file of glob(
    config.files?.length ? config.files : DEFAULT_FILES,
    // Keeps ignored directories from being read; not every file is left out
    { cwd: rootPath, exclude: config.ignorePatterns ?? [] },
  )) {
    if (!isIgnoredFile(file, config)) {
      files.push(file);
    }
  }
  return files;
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
