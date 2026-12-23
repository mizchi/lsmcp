/**
 * Configuration types for symbol indexing
 */

import { sep } from "path";
import { minimatch } from "minimatch";
import { SymbolKind } from "vscode-languageserver-types";

interface SymbolFilterConfig {
  // Exclude specific symbol kinds
  excludeKinds?: string[];
  // Exclude symbols matching these patterns
  excludePatterns?: string[];
  // Only include top-level symbols
  includeOnlyTopLevel?: boolean;
}

export interface IndexConfig {
  files?: string[];
  settings?: {
    indexConcurrency?: number;
  };
  symbolFilter?: SymbolFilterConfig;
  ignorePatterns?: string[];
}

/**
 * Whether `ignorePatterns` keep a file, given relative to the root, out of
 * the index
 */
export function isIgnoredFile(
  file: string,
  { ignorePatterns = [] }: Pick<IndexConfig, "ignorePatterns">,
): boolean {
  const path = file.split(sep).join("/");
  return ignorePatterns.some((p) => minimatch(path, p, { dot: true }));
}

/**
 * Check if a symbol should be excluded based on configuration
 */
export function shouldExcludeSymbol(
  symbol: { name: string; kind: SymbolKind },
  config: SymbolFilterConfig,
): boolean {
  // Check excluded kinds
  const isKind = (kind: string) =>
    SymbolKind[kind as keyof typeof SymbolKind] === symbol.kind;
  if (config.excludeKinds?.some(isKind)) {
    return true;
  }

  // Check excluded patterns
  if (config.excludePatterns) {
    for (const pattern of config.excludePatterns) {
      try {
        const regex = new RegExp(pattern);
        if (regex.test(symbol.name)) {
          return true;
        }
      } catch {
        // Simple string match if regex fails
        if (symbol.name.includes(pattern)) {
          return true;
        }
      }
    }
  }

  return false;
}
