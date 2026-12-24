/**
 * Symbol resolver for resolving imported symbols from external libraries
 */

import { readFile } from "fs/promises";
import { resolve, dirname, extname, join } from "path";
import { pathToFileURL } from "url";
import type { SymbolEntry } from "../symbolEntry.ts";
import { existsSync, readFileSync, statSync } from "fs";
import { errorLog } from "../../../../src/utils/debugLog.ts";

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

/**
 * Resolution result for a symbol
 */
interface SymbolResolution {
  symbol: SymbolEntry;
  sourceModule: string;
  resolvedPath: string;
}

/**
 * Parse import statements from TypeScript source code
 */
export function parseImports(sourceCode: string): ImportInfo[] {
  const imports: ImportInfo[] = [];

  // Note: These patterns are for reference only, actual parsing is done below
  // const patterns = [
  //   // import { ok, Ok, Err } from 'neverthrow'
  //   /import\s+(?:type\s+)?{([^}]+)}\s+from\s+['"]([^'"]+)['"]/g,
  //   // import * as Result from 'neverthrow'
  //   /import\s+(?:type\s+)?\*\s+as\s+(\w+)\s+from\s+['"]([^'"]+)['"]/g,
  //   // import ok from 'neverthrow'
  //   /import\s+(?:type\s+)?(\w+)\s+from\s+['"]([^'"]+)['"]/g,
  //   // import ok, { Ok, Err } from 'neverthrow'
  //   /import\s+(?:type\s+)?(\w+)\s*,\s*{([^}]+)}\s+from\s+['"]([^'"]+)['"]/g,
  // ];

  // Parse named imports
  const namedImportRegex =
    /import\s+(type\s+)?{([^}]+)}\s+from\s+['"]([^'"]+)['"]/g;
  let match;

  while ((match = namedImportRegex.exec(sourceCode)) !== null) {
    const isTypeOnly = !!match[1];
    const specifiersStr = match[2];
    const source = match[3];

    const specifiers = parseSpecifiers(specifiersStr);
    imports.push({
      source,
      specifiers,
      isTypeOnly,
    });
  }

  // Parse namespace imports
  const namespaceImportRegex =
    /import\s+(type\s+)?\*\s+as\s+(\w+)\s+from\s+['"]([^'"]+)['"]/g;
  sourceCode.replace(
    namespaceImportRegex,
    (fullMatch, typeKeyword, name, source) => {
      imports.push({
        source,
        specifiers: [
          {
            imported: "*",
            local: name,
            isNamespace: true,
          },
        ],
        isTypeOnly: !!typeKeyword,
      });
      return fullMatch;
    },
  );

  // Parse default imports
  const defaultImportRegex =
    /import\s+(type\s+)?(\w+)\s+from\s+['"]([^'"]+)['"]/g;
  sourceCode.replace(
    defaultImportRegex,
    (fullMatch, typeKeyword, name, source) => {
      // Skip if this is part of a combined import (has comma after)
      if (fullMatch.includes(",")) return fullMatch;

      imports.push({
        source,
        specifiers: [
          {
            imported: "default",
            local: name,
            isDefault: true,
          },
        ],
        isTypeOnly: !!typeKeyword,
      });
      return fullMatch;
    },
  );

  // Parse combined default and named imports
  const combinedImportRegex =
    /import\s+(type\s+)?(\w+)\s*,\s*{([^}]+)}\s+from\s+['"]([^'"]+)['"]/g;
  sourceCode.replace(
    combinedImportRegex,
    (fullMatch, typeKeyword, defaultName, namedSpecifiers, source) => {
      const specifiers: ImportSpecifier[] = [
        {
          imported: "default",
          local: defaultName,
          isDefault: true,
        },
        ...parseSpecifiers(namedSpecifiers),
      ];

      imports.push({
        source,
        specifiers,
        isTypeOnly: !!typeKeyword,
      });
      return fullMatch;
    },
  );

  return imports;
}

/**
 * Parse import specifiers from a string like "ok, Ok as OkType, Err"
 */
function parseSpecifiers(specifiersStr: string): ImportSpecifier[] {
  const specifiers: ImportSpecifier[] = [];
  const parts = specifiersStr.split(",");

  for (const part of parts) {
    // `type` can stand in front of a single name: import { type A, b }
    const name = part.trim();
    const trimmed = /^type\s+as\s+\w+$/.test(name)
      ? name
      : name.replace(/^type\s+/, "");
    if (!trimmed) continue;

    // Check for "as" alias
    const asMatch = trimmed.match(/^(\w+)\s+as\s+(\w+)$/);
    if (asMatch) {
      specifiers.push({
        imported: asMatch[1],
        local: asMatch[2],
      });
    } else {
      // No alias, imported name is same as local
      const name = trimmed.match(/^(\w+)$/)?.[1];
      if (name) {
        specifiers.push({
          imported: name,
          local: name,
        });
      }
    }
  }

  return specifiers;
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

  // Handle node_modules imports
  const nodeModules = join(projectRoot, "node_modules");
  const parts = importSource.split("/");
  const packageName = parts
    .splice(0, importSource.startsWith("@") ? 2 : 1)
    .join("/");
  const packagePath = join(nodeModules, packageName);
  const subpath = ["."].concat(parts).join("/");

  const targets = [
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

  for (const target of targets) {
    // Only files with types are of use, not the code of a package
    const file = resolveFile(target);
    if (file && /\.[mc]?tsx?$/.test(file)) {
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
          // Create a placeholder resolution
          // In real usage, this would be populated with actual symbol data
          availableSymbols.set(specifier.local, {
            symbol: {
              name: specifier.imported,
              kind: 13, // Variable kind as default
              location: {
                uri: pathToFileURL(modulePath).toString(),
                range: {
                  start: { line: 0, character: 0 },
                  end: { line: 0, character: 0 },
                },
              },
            },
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
