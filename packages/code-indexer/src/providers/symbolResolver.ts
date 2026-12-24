/**
 * Symbol resolver for resolving imported symbols from external libraries
 */

import { readFile } from "fs/promises";
import { resolve, dirname, join } from "path";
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
    const trimmed = part.trim().replace(/^type\s+(?!as\s+\w+$)/, "");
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

/**
 * The file that an import of `path` reads. As in TypeScript, `./a.js` stands
 * for `a.ts` when there is one.
 */
function resolveFile(path: string): string | null {
  const [jsExtension, m, x] = /\.([mc]?)js(x?)$/.exec(path) ?? [];
  const candidates: string[] = [];
  if (jsExtension) {
    const stem = path.slice(0, -jsExtension.length);
    for (const extension of [`.${m}ts${x}`, ".tsx", `.d.${m}ts`, ".d.ts"]) {
      candidates.push(stem + extension);
    }
  }
  candidates.push(path, ...EXTENSIONS.map((extension) => path + extension));
  for (const index of ["index", "main"]) {
    candidates.push(...EXTENSIONS.map((e) => join(path, index + e)));
  }
  return (
    candidates.find((c) => statSync(c, { throwIfNoEntry: false })?.isFile()) ??
    null
  );
}

const EXPORT_CONDITIONS = ["types", "import", "require", "node", "default"];

/** The files that a value in the `exports` of a package.json names, in order */
function exportTargets(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(exportTargets);
  }
  return Object.entries(value ?? {})
    .filter(([condition]) => EXPORT_CONDITIONS.includes(condition))
    .flatMap(([, target]) => exportTargets(target));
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
  if (subpath in map) {
    return exportTargets(map[subpath]);
  }
  // Of several patterns, the one with the longest part before the * applies
  const patterns = Object.keys(map)
    .filter((key) => key.includes("*"))
    .sort((a, b) => b.indexOf("*") - a.indexOf("*"));
  for (const pattern of patterns) {
    const [start, end] = pattern.split("*");
    if (
      subpath.length >= start.length + end.length &&
      subpath.startsWith(start) &&
      subpath.endsWith(end)
    ) {
      const matched = subpath.slice(start.length, subpath.length - end.length);
      return exportTargets(map[pattern]).map((target) =>
        target.replaceAll("*", () => matched),
      );
    }
  }
  return [];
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
  const [, packageName, rest] =
    /^((?:@[^/]+\/)?[^/]+)(.*)$/.exec(importSource) ?? [];
  if (!packageName) {
    return null;
  }

  const packagePath = join(nodeModules, packageName);
  const packageJsonPath = join(packagePath, "package.json");
  const targets: string[] = [];
  if (existsSync(packageJsonPath)) {
    try {
      const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
      targets.push(...resolveExports(packageJson.exports, "." + rest));
      if (!rest) {
        targets.push(
          ...[packageJson.types, packageJson.typings, packageJson.main].filter(
            Boolean,
          ),
        );
      }
    } catch (error) {
      errorLog(`Failed to parse package.json for ${importSource}:`, error);
    }
  }
  targets.push("." + rest);

  for (const target of [
    ...targets.map((target) => join(packagePath, target)),
    join(nodeModules, "@types", importSource),
  ]) {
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
