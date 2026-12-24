/**
 * External library provider for indexing node_modules dependencies
 * Currently supports TypeScript declarations (.d.ts, .d.mts and .d.cts files)
 */

import { join, relative } from "path";
import { readFile, stat } from "fs/promises";
import {
  debugLogWithPrefix,
  errorLog,
} from "../../../../src/utils/debugLog.ts";
import { glob } from "glob";
import { existsSync } from "fs";
import type { DocumentSymbol } from "vscode-languageserver-types";
import type { SymbolEntry } from "../symbolEntry.ts";
import { pathToFileURL } from "url";
import type { LSPClient } from "@internal/lsp-client";

// stdout carries the MCP protocol, so progress goes to the debug log
function logProgress(message: string): void {
  debugLogWithPrefix("externalLibraries", message);
}

interface FileSymbols {
  uri: string;
  lastModified: number;
  symbols: SymbolEntry[];
}

export interface ExternalLibraryConfig {
  rootPath: string;
  includePatterns?: string[];
  excludePatterns?: string[];
  maxDepth?: number;
  maxFiles?: number;
}

interface LibraryInfo {
  name: string;
  version?: string;
  mainTypings?: string;
  typingsFiles: string[];
}

export interface ExternalLibraryIndexResult {
  libraries: Map<string, LibraryInfo>;
  files: FileSymbols[];
  totalSymbols: number;
  indexingTime: number;
}

const DECLARATION_EXTENSIONS = [".d.ts", ".d.mts", ".d.cts"];

/**
 * Packages for both ES modules and CommonJS often ship the same declarations
 * once for each: keep one file of those that differ in the extension only
 */
function withoutTwins(files: string[]): string[] {
  const all = new Set(files);
  return files.filter((file) => {
    const extension = DECLARATION_EXTENSIONS.findIndex((e) => file.endsWith(e));
    if (extension <= 0) {
      return true;
    }
    const base = file.slice(0, -DECLARATION_EXTENSIONS[extension].length);
    return !DECLARATION_EXTENSIONS.slice(0, extension).some((preferred) =>
      all.has(base + preferred),
    );
  });
}

/**
 * Get TypeScript declaration files from node_modules
 */
export async function getNodeModulesDeclarations(
  rootPath: string,
  config?: Partial<ExternalLibraryConfig>,
): Promise<string[]> {
  const nodeModulesPath = join(rootPath, "node_modules");

  if (!existsSync(nodeModulesPath)) {
    return [];
  }

  const patterns = config?.includePatterns || [
    "node_modules/**/*.d.{ts,mts,cts}",
  ];
  const excludePatterns = config?.excludePatterns || [
    "**/test/**",
    "**/tests/**",
    "**/*.test.d.{ts,mts,cts}",
    "**/*.spec.d.{ts,mts,cts}",
  ];

  const allFiles: string[] = [];
  const maxFiles = config?.maxFiles || 5000;

  for (const pattern of patterns) {
    const files = await glob(pattern, {
      cwd: rootPath,
      absolute: true,
      // Linked workspace packages can link to each other in a circle
      ignore: ["**/node_modules/**/node_modules/**", ...excludePatterns],
      nodir: true,
      follow: true, // pnpm links the packages
    });

    allFiles.push(...(config?.includePatterns ? files : withoutTwins(files)));

    if (allFiles.length > maxFiles) {
      errorLog(`Reached maximum file limit (${maxFiles}), stopping scan`);
      return allFiles.slice(0, maxFiles);
    }
  }

  return allFiles;
}

/**
 * Parse package.json to extract library info
 */
async function getLibraryInfo(
  packagePath: string,
): Promise<LibraryInfo | null> {
  const packageJsonPath = join(packagePath, "package.json");

  if (!existsSync(packageJsonPath)) {
    return null;
  }

  try {
    const content = await readFile(packageJsonPath, "utf-8");
    const packageJson = JSON.parse(content);

    return {
      name: packageJson.name || relative("node_modules", packagePath),
      version: packageJson.version,
      mainTypings: packageJson.types || packageJson.typings,
      typingsFiles: [],
    };
  } catch (error) {
    errorLog(`Failed to parse package.json at ${packageJsonPath}:`, error);
    return null;
  }
}

/**
 * Group declaration files by their library
 */
export async function groupFilesByLibrary(
  files: string[],
  rootPath: string,
): Promise<Map<string, LibraryInfo>> {
  const libraries = new Map<string, LibraryInfo>();
  const nodeModulesPath = join(rootPath, "node_modules");

  for (const file of files) {
    const relativePath = relative(nodeModulesPath, file);
    const parts = relativePath.split(/[/\\]/);

    let libraryName: string;
    let libraryPath: string;

    if (parts[0] === "@types") {
      // @types/package-name
      libraryName = parts.slice(0, 2).join("/");
      libraryPath = join(nodeModulesPath, libraryName);
    } else if (parts[0].startsWith("@")) {
      // @scope/package-name
      libraryName = parts.slice(0, 2).join("/");
      libraryPath = join(nodeModulesPath, libraryName);
    } else {
      // regular package
      libraryName = parts[0];
      libraryPath = join(nodeModulesPath, libraryName);
    }

    if (!libraries.has(libraryName)) {
      const info = await getLibraryInfo(libraryPath);
      if (info) {
        libraries.set(libraryName, info);
      } else {
        libraries.set(libraryName, {
          name: libraryName,
          typingsFiles: [],
        });
      }
    }

    const library = libraries.get(libraryName)!;
    library.typingsFiles.push(file);
  }

  return libraries;
}

/**
 * Convert DocumentSymbol to SymbolEntry recursively
 */
function documentSymbolToEntry(
  symbol: DocumentSymbol,
  fileUri: string,
  containerName?: string,
): SymbolEntry {
  const entry: SymbolEntry = {
    name: symbol.name,
    kind: symbol.kind,
    location: {
      uri: fileUri,
      range: symbol.range,
    },
    containerName,
    deprecated: symbol.deprecated,
    detail: symbol.detail,
  };

  if (symbol.children && symbol.children.length > 0) {
    entry.children = symbol.children.map((child) =>
      documentSymbolToEntry(child, fileUri, symbol.name),
    );
  }

  return entry;
}

/**
 * Index symbols from a declaration file using LSP
 */
export async function indexDeclarationFile(
  filePath: string,
  client: LSPClient,
): Promise<FileSymbols | null> {
  try {
    const content = await readFile(filePath, "utf-8");
    const fileUri = pathToFileURL(filePath).toString();

    // Servers handle messages in order, so there is no need to wait in between
    client.openDocument(fileUri, content);
    let symbols;
    try {
      symbols = await client.getDocumentSymbols(fileUri);
    } finally {
      client.closeDocument(fileUri);
    }

    if (!symbols || !Array.isArray(symbols)) {
      return null;
    }

    const entries: SymbolEntry[] = symbols.map((symbol) =>
      documentSymbolToEntry(symbol as DocumentSymbol, fileUri),
    );

    const stats = await stat(filePath);

    return {
      uri: fileUri,
      lastModified: stats.mtimeMs,
      symbols: entries,
    };
  } catch (error) {
    errorLog(`Failed to index ${filePath}:`, error);
    return null;
  }
}

/**
 * Index external libraries from node_modules
 */
export async function indexExternalLibraries(
  rootPath: string,
  client: LSPClient,
  config?: Partial<ExternalLibraryConfig>,
): Promise<ExternalLibraryIndexResult> {
  const startTime = Date.now();

  logProgress("Scanning for TypeScript declaration files in node_modules...");
  const declarationFiles = await getNodeModulesDeclarations(rootPath, config);
  logProgress(`Found ${declarationFiles.length} declaration files`);

  logProgress("Grouping files by library...");
  const libraries = await groupFilesByLibrary(declarationFiles, rootPath);
  logProgress(`Found ${libraries.size} libraries with TypeScript declarations`);

  const files: FileSymbols[] = [];
  let totalSymbols = 0;
  let processedFiles = 0;

  for (const [libraryName, libraryInfo] of libraries) {
    logProgress(
      `Indexing ${libraryName} (${libraryInfo.typingsFiles.length} files)...`,
    );

    for (const filePath of libraryInfo.typingsFiles) {
      const fileSymbols = await indexDeclarationFile(filePath, client);

      if (fileSymbols) {
        files.push(fileSymbols);
        totalSymbols += fileSymbols.symbols.length;
        processedFiles++;

        if (processedFiles % 100 === 0) {
          logProgress(
            `Progress: ${processedFiles}/${declarationFiles.length} files indexed`,
          );
        }
      }
    }
  }

  const indexingTime = Date.now() - startTime;

  logProgress(
    `Indexing complete: ${totalSymbols} symbols from ${files.length} files in ${indexingTime}ms`,
  );

  return {
    libraries,
    files,
    totalSymbols,
    indexingTime,
  };
}

/**
 * Get available TypeScript dependencies from package.json
 */
export async function getAvailableTypescriptDependencies(
  rootPath: string,
): Promise<string[]> {
  const packageJsonPath = join(rootPath, "package.json");

  if (!existsSync(packageJsonPath)) {
    return [];
  }

  try {
    const content = await readFile(packageJsonPath, "utf-8");
    const packageJson = JSON.parse(content);

    const dependencies: string[] = [];

    // Collect all dependencies that might have TypeScript declarations
    const depFields = [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ];

    for (const field of depFields) {
      if (packageJson[field]) {
        dependencies.push(...Object.keys(packageJson[field]));
      }
    }

    // Filter to only those that exist in node_modules with declaration files
    const existingDeps = [];
    for (const dep of dependencies) {
      const depPath = join(rootPath, "node_modules", dep);
      if (existsSync(depPath)) {
        // Check if it has TypeScript declarations
        // Note: glob requires forward slashes even on Windows
        const patterns = [
          join(depPath, "**/*.d.{ts,mts,cts}").replace(/\\/g, "/"),
          join(
            rootPath,
            "node_modules",
            "@types",
            dep,
            "**/*.d.{ts,mts,cts}",
          ).replace(/\\/g, "/"),
        ];

        for (const pattern of patterns) {
          const files = await glob(pattern, { nodir: true });
          if (files.length > 0) {
            existingDeps.push(dep);
            break;
          }
        }
      }
    }

    return existingDeps;
  } catch (error) {
    errorLog(`Failed to read package.json:`, error);
    return [];
  }
}
