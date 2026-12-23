/**
 * Keeps the external library symbols indexed for each project root
 */

import type { LSPClient } from "@internal/lsp-client";
import {
  indexExternalLibraries,
  type ExternalLibraryConfig,
  type ExternalLibraryIndexResult,
} from "./providers/externalLibraryProvider.ts";
import type { SymbolEntry } from "./symbolEntry.ts";

const indexedLibraries = new Map<string, ExternalLibraryIndexResult>();

/**
 * Index the libraries in node_modules and keep the result for later queries
 */
export async function updateExternalLibraryIndex(
  rootPath: string,
  client: LSPClient,
  config?: Partial<ExternalLibraryConfig>,
): Promise<ExternalLibraryIndexResult> {
  const result = await indexExternalLibraries(rootPath, client, config);
  indexedLibraries.set(rootPath, result);
  return result;
}

/**
 * Get the top-level symbols of the indexed libraries.
 * Returns null when the libraries of this root are not indexed.
 */
export function queryExternalLibrarySymbols(
  rootPath: string,
  libraryName?: string,
): SymbolEntry[] | null {
  const indexed = indexedLibraries.get(rootPath);
  if (!indexed) {
    return null;
  }

  const files = libraryName
    ? indexed.files.filter(
        ({ uri }) =>
          uri.includes(`node_modules/${libraryName}/`) ||
          uri.includes(`node_modules/@types/${libraryName}/`),
      )
    : indexed.files;

  return files.flatMap((file) => file.symbols);
}
