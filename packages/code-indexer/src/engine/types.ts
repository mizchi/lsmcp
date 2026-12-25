/**
 * Core types for symbol indexing
 */

import { SymbolKind, Location } from "vscode-languageserver-types";

/**
 * Indexed symbol information
 */
export interface IndexedSymbol {
  name: string;
  kind: SymbolKind;
  location: Location;
  containerName?: string;
  deprecated?: boolean;
  detail?: string;
  children?: IndexedSymbol[];
}

/**
 * File symbol information
 */
export interface FileSymbols {
  contentHash?: string;
  symbols: IndexedSymbol[];
}

/**
 * Symbol query parameters
 */
export interface SymbolQuery {
  name?: string;
  kind?: SymbolKind | SymbolKind[];
  file?: string;
  containerName?: string;
  includeChildren?: boolean;
}

/**
 * Index statistics
 */
export interface IndexStats {
  /** Whether only files that were asked for are indexed, not the project */
  partial?: boolean;
  totalFiles: number;
  totalSymbols: number;
  indexingTime: number;
  lastUpdated: Date;
  lastGitHash?: string;
}

/**
 * Symbol provider interface
 */
export interface SymbolProvider {
  /** The symbols of a file, or null when they could not be found out */
  getDocumentSymbols(uri: string): Promise<any[] | null>;
}

/**
 * Cache interface. The stamp tells apart the states of a file, and is to be
 * taken before the file is read.
 */
export interface SymbolCache {
  /** The symbols of a file, or null if there are none with this stamp */
  get(filePath: string, stamp: string): Promise<IndexedSymbol[] | null>;
  set(filePath: string, symbols: IndexedSymbol[], stamp: string): Promise<void>;
  /** Absolute paths of the cached files */
  getAllFiles?(): Promise<string[]>;
  delete?(filePath: string): void;
}

/** Emitted as "indexError" */
export interface IndexErrorEvent {
  uri: string;
  error: Error;
}
