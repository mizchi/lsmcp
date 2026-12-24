import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { errorLog } from "../../../../src/utils/debugLog.ts";
import { stripComments } from "../utils/stripComments.ts";

interface PathOptions {
  /** Absolute patterns by import pattern, such as "@/*" */
  paths?: Record<string, string[]>;
  baseUrl?: string;
}

interface TsConfig {
  extends?: string | string[];
  compilerOptions?: { paths?: Record<string, string[]>; baseUrl?: string };
  references?: Array<{ path: string }>;
}

/** The directories from one up to the root, or the root alone from outside */
export function directoriesUpTo(root: string, from: string): string[] {
  const directories: string[] = [];
  for (let current = from; ; current = dirname(current)) {
    directories.push(current);
    if (current === root) {
      return directories;
    }
    if (current === dirname(current)) {
      return [root];
    }
  }
}

function readTsConfig(path: string): TsConfig {
  try {
    const json = stripComments(readFileSync(path, "utf-8")).replace(
      /("(?:[^"\\]|\\.)*"?)|,(?=\s*[}\]])/g,
      (_, text?: string) => text ?? "",
    );
    return JSON.parse(json) ?? {};
  } catch (error) {
    errorLog(`Failed to parse ${path}:`, error);
    return {};
  }
}

/** The file that a path in `extends` or `references` means */
function findConfig(path: string): string | undefined {
  return [path, `${path}.json`, join(path, "tsconfig.json")].find(
    (file) => existsSync(file) && statSync(file).isFile(),
  );
}

function findExtended(name: string, directory: string): string | undefined {
  if (name.startsWith(".") || isAbsolute(name)) {
    return findConfig(resolve(directory, name));
  }
  return directoriesUpTo(resolve("/"), directory)
    .map((parent) => findConfig(join(parent, "node_modules", name)))
    .find((file) => file !== undefined);
}

function readPathOptions(
  file: string,
  projectDirectory: string,
  readBefore: string[] = [],
): PathOptions {
  if (readBefore.includes(file)) {
    return {}; // Extends itself
  }
  const directory = dirname(file);
  const config = readTsConfig(file);
  const options: PathOptions = {};
  for (const name of [config.extends ?? []].flat()) {
    const extended = findExtended(name, directory);
    if (extended) {
      Object.assign(
        options,
        readPathOptions(extended, projectDirectory, [...readBefore, file]),
      );
    }
  }

  const toAbsolute = (base: string, path: string) =>
    resolve(
      base,
      path.replace("${configDir}", () => projectDirectory),
    );
  const { baseUrl, paths } = config.compilerOptions ?? {};
  if (typeof baseUrl === "string") {
    options.baseUrl = toAbsolute(directory, baseUrl);
  }
  if (paths) {
    options.paths = Object.fromEntries(
      Object.entries(paths).map(([pattern, targets]) => [
        pattern,
        targets.map((t) => toAbsolute(options.baseUrl ?? directory, t)),
      ]),
    );
  }
  return options;
}

/** What `paths` and `baseUrl` name for an import, in order */
function applyOptions(
  { paths = {}, baseUrl }: PathOptions,
  importSource: string,
): string[] {
  const matches = Object.keys(paths)
    .map((pattern) => {
      const [start, end] = pattern.split("*");
      if (end === undefined) {
        return {
          pattern,
          matched: "",
          rank: Infinity,
          ok: start === importSource,
        };
      }
      return {
        pattern,
        matched: importSource.slice(
          start.length,
          importSource.length - end.length,
        ),
        rank: start.length,
        ok:
          importSource.length >= start.length + end.length &&
          importSource.startsWith(start) &&
          importSource.endsWith(end),
      };
    })
    .filter(({ ok }) => ok)
    .sort((a, b) => b.rank - a.rank);
  // Only the best pattern applies
  const targets = matches
    .slice(0, 1)
    .flatMap(({ pattern, matched }) =>
      paths[pattern].map((target) => target.replaceAll("*", () => matched)),
    );
  return baseUrl ? [...targets, join(baseUrl, importSource)] : targets;
}

/**
 * The paths that the tsconfig.json (or jsconfig.json) for a file names for an
 * import that is not relative
 */
export function resolveTsconfigPaths(
  importSource: string,
  fromFile: string,
  projectRoot: string,
): string[] {
  const configFile = directoriesUpTo(projectRoot, dirname(fromFile))
    .flatMap((directory) => [
      join(directory, "tsconfig.json"),
      join(directory, "jsconfig.json"),
    ])
    .find((file) => existsSync(file));
  if (!configFile) {
    return [];
  }
  // A tsconfig.json can leave all to those it refers to, one for each part
  const directory = dirname(configFile);
  const referenced = (readTsConfig(configFile).references ?? [])
    .map(({ path }) => findConfig(resolve(directory, path)))
    .filter((file) => file !== undefined);
  return [configFile, ...referenced].flatMap((file) =>
    applyOptions(readPathOptions(file, dirname(file)), importSource),
  );
}
