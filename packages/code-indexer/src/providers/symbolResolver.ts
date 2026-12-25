/**
 * Symbol resolver for resolving imported symbols from external libraries
 */

import { readFile } from "fs/promises";
import { resolve, dirname, extname, join } from "path";
import type { Position } from "vscode-languageserver-types";
import { existsSync, readFileSync, statSync } from "fs";
import { errorLog } from "../../../../src/utils/debugLog.ts";
import { blankTextAndComments, stripComments } from "../utils/stripComments.ts";
import { directoriesUpTo, resolveTsconfigPaths } from "./tsconfigPaths.ts";

/**
 * Import information extracted from source file
 */
interface ImportInfo {
  source: string; // e.g., "neverthrow"
  specifiers: ImportSpecifier[];
  isTypeOnly?: boolean;
}

interface ImportSpecifier {
  imported: string; // Name in the source module
  local: string; // Local alias (or same as imported if no alias)
  isDefault?: boolean;
  isNamespace?: boolean;
}

/** Where an imported symbol comes from */
interface SymbolResolution {
  /** Name in the source module, "default" or "*" */
  importedName: string;
  sourceModule: string;
  /** The file that the import reads. It can export the symbol from others */
  resolvedPath: string;
}

const NAME = String.raw`[\p{ID_Continue}$]+`;
/** Matches code whose white space is single characters, to be fast on any */
const IMPORT = new RegExp(
  [
    String.raw`import\b(?<=(?:^|[;}])\s?import)\s?`,
    // `type` can also be the name of a default import
    String.raw`(?:(?<type>type)\b(?!\s?(?:,|from\s?["'])))?\s?`,
    String.raw`(?:(?<name>${NAME})?\s?,?\s?`,
    String.raw`(?:\*\s?as\s(?<namespace>${NAME})|\{(?<names>[^{}]*)\})?\s?from\s?)?`,
    String.raw`(?<quote>["'])(?<source>[^"'\n]+)\k<quote>`,
  ].join(""),
  "gmu",
);

/**
 * Parse import statements from TypeScript source code
 */
export function parseImports(sourceCode: string): ImportInfo[] {
  const code = stripComments(sourceCode).replace(/\s+/g, (space) =>
    space.includes("\n") ? "\n" : " ",
  );
  return [...code.matchAll(IMPORT)].map(({ groups }) => {
    const { type, name, namespace, names, source } = groups!;
    const specifiers: ImportSpecifier[] = [];
    if (name) {
      specifiers.push({ imported: "default", local: name, isDefault: true });
    }
    if (namespace) {
      specifiers.push({ imported: "*", local: namespace, isNamespace: true });
    }
    specifiers.push(...parseSpecifiers(names ?? ""));
    return { source, specifiers, isTypeOnly: type !== undefined };
  });
}

const SPECIFIER = new RegExp(
  // `type` can stand in front of a single name: import { type A, b }
  String.raw`^(?:type\s+(?!as\s+${NAME}$))?(?:(${NAME})|["'](.+)["'])(?:\s+as\s+(${NAME}))?$`,
  "u",
);

/**
 * Parse import specifiers from a string like "ok, Ok as OkType, Err"
 */
function parseSpecifiers(specifiersStr: string): ImportSpecifier[] {
  return specifiersStr.split(",").flatMap((part) => {
    const match = part.trim().match(SPECIFIER);
    if (!match) {
      return [];
    }
    const imported = match[1] ?? match[2];
    return [{ imported, local: match[3] ?? imported }];
  });
}

/** What an import declares, in code with blank strings */
const IMPORT_CLAUSE = /\bimport\b([^;({"'`]*(?:\{[^{}]*\}\s*)?)\bfrom\s*["']/g;

/** Where the local name of an import stands, or null when it is not found */
export function findImportedName(
  sourceCode: string,
  localName: string,
): Position | null {
  // In `import { a as b }`, a is not a local name
  const name = new RegExp(
    String.raw`(?<![\p{ID_Continue}$])${RegExp.escape(localName)}(?![\p{ID_Continue}$]|\s+as\s)`,
    "u",
  );
  const code = blankTextAndComments(sourceCode);
  for (const { 1: clause, index } of code.matchAll(IMPORT_CLAUSE)) {
    const offset = clause.search(name);
    if (offset !== -1) {
      const before = code
        .slice(0, index + "import".length + offset)
        .split("\n");
      return { line: before.length - 1, character: before.at(-1)!.length };
    }
  }
  return null;
}

const EXTENSIONS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".d.ts",
  ".d.mts",
  ".d.cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
];

/** What TypeScript reads in place of a file with this extension, in order */
const SUBSTITUTES: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".d.ts"],
  ".jsx": [".tsx", ".ts", ".d.ts"],
  ".mjs": [".mts", ".d.mts", ".d.ts"],
  ".cjs": [".cts", ".d.cts", ".d.ts"],
};

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** The file that an import of `path` reads */
function resolveFile(path: string): string | null {
  const extension = extname(path);
  const candidates = [
    ...(SUBSTITUTES[extension] ?? []).map(
      (substitute) => path.slice(0, -extension.length) + substitute,
    ),
    // "./util" means util.ts even next to a file named "util"
    ...(EXTENSIONS.includes(extension) ? [path] : []),
    ...EXTENSIONS.map((e) => path + e),
    path,
    ...["index", "main"].flatMap((index) =>
      EXTENSIONS.map((e) => join(path, index + e)),
    ),
  ];
  return candidates.find(isFile) ?? null;
}

const CONDITIONS = ["types", "node", "default"];

/** The files that a value in the `exports` of a package.json names, in order */
function exportTargets(value: unknown, conditions: string[]): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => exportTargets(item, conditions));
  }
  return Object.entries(value ?? {})
    .filter(([condition]) => conditions.includes(condition))
    .flatMap(([, target]) => exportTargets(target, conditions));
}

/** The files that `exports` names for a subpath such as "." or "./utils" */
function resolveExports(exports: unknown, subpath: string): string[] {
  const hasSubpaths =
    typeof exports === "object" &&
    Object.keys(exports ?? {}).some((key) => key.startsWith("."));
  const map = (hasSubpaths ? exports : { ".": exports }) as Record<
    string,
    unknown
  >;
  // What is meant for require() is the second choice
  const targetsOf = (key: string) =>
    ["import", "require"].flatMap((syntax) =>
      exportTargets(map[key], [syntax, ...CONDITIONS]),
    );
  if (subpath in map) {
    return targetsOf(subpath);
  }
  // Of several patterns, the one with the longest part before the * applies
  const patterns = Object.keys(map)
    .filter((key) => key.includes("*"))
    .sort((a, b) => b.indexOf("*") - a.indexOf("*") || b.length - a.length);
  for (const pattern of patterns) {
    const [start, end] = pattern.split("*");
    if (
      subpath.length >= start.length + end.length &&
      subpath.startsWith(start) &&
      subpath.endsWith(end)
    ) {
      const matched = subpath.slice(start.length, subpath.length - end.length);
      return targetsOf(pattern).map((target) =>
        target.replaceAll("*", () => matched),
      );
    }
  }
  return [];
}

/** The package.json of a directory, or null when it cannot be read */
function readManifest(directory: string): Record<string, unknown> | null {
  const path = join(directory, "package.json");
  if (!existsSync(path)) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch (error) {
    errorLog(`Failed to parse ${path}:`, error);
    return null;
  }
}

/** What an import of a directory can read: what its package.json names first */
function directoryTargets(directory: string): string[] {
  const manifest = readManifest(directory);
  return [
    ...[manifest?.types, manifest?.typings, manifest?.main]
      .filter((entry) => typeof entry === "string")
      .map((entry) => join(directory, entry)),
    directory,
  ];
}

/** What an import of a package can read in a node_modules directory */
function packageTargets(nodeModules: string, importSource: string): string[] {
  const parts = importSource.split("/");
  const packageName = parts
    .splice(0, importSource.startsWith("@") ? 2 : 1)
    .join("/");
  const packagePath = join(nodeModules, packageName);
  const subpath = ["."].concat(parts).join("/");

  return [
    ...resolveExports(readManifest(packagePath)?.exports, subpath)
      // Others are not valid, as they can lead out of the package
      .filter(
        (target) =>
          target.startsWith("./") && !target.split(/[\\/]/).includes(".."),
      )
      .map((target) => join(packagePath, target)),
    // Without `exports`, a directory in a package can have its own package.json
    ...directoryTargets(join(packagePath, subpath)),
    ...directoryTargets(
      join(nodeModules, "@types", importSource.replace(/^@([^/]+)\//, "$1__")),
    ),
  ];
}

/**
 * Resolve module path from import source
 */
export function resolveModulePath(
  importSource: string,
  fromFile: string,
  projectRoot: string,
): string | null {
  // Handle relative imports
  if (importSource.startsWith(".")) {
    return resolveFile(resolve(dirname(fromFile), importSource));
  }

  for (const path of resolveTsconfigPaths(
    importSource,
    fromFile,
    projectRoot,
  )) {
    const file = directoryTargets(path).map(resolveFile).find(Boolean);
    if (file) {
      return file;
    }
  }

  // A package of a workspace can have its own node_modules
  for (const directory of directoriesUpTo(projectRoot, dirname(fromFile))) {
    const targets = packageTargets(
      join(directory, "node_modules"),
      importSource,
    );
    // Only files with types are of use, not the code of a package
    const file = targets
      .map(resolveFile)
      .find((path) => path && /\.[mc]?tsx?$/.test(path));
    if (file) {
      return file;
    }
  }

  return null;
}

/**
 * Get all available symbols from external libraries for a file
 */
export async function getAvailableExternalSymbols(
  filePath: string,
  projectRoot: string,
): Promise<Map<string, SymbolResolution>> {
  const availableSymbols = new Map<string, SymbolResolution>();

  try {
    const sourceCode = await readFile(filePath, "utf-8");
    const imports = parseImports(sourceCode);

    for (const importInfo of imports) {
      const modulePath = resolveModulePath(
        importInfo.source,
        filePath,
        projectRoot,
      );

      if (modulePath) {
        // Store resolution info for each imported symbol
        for (const specifier of importInfo.specifiers) {
          availableSymbols.set(specifier.local, {
            importedName: specifier.imported,
            sourceModule: importInfo.source,
            resolvedPath: modulePath,
          });
        }
      }
    }

    return availableSymbols;
  } catch (error) {
    errorLog(
      `Failed to get available external symbols from ${filePath}:`,
      error,
    );
    return availableSymbols;
  }
}
