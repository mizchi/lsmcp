/**
 * Core symbol index implementation
 * With incremental update support
 */

import { EventEmitter } from "events";
import { fileURLToPath, pathToFileURL } from "url";
import { relative, resolve } from "path";
import type { FileSystemApi } from "@internal/types";
import type {
  IndexedSymbol,
  FileSymbols,
  SymbolQuery,
  IndexStats,
  SymbolProvider,
  SymbolCache,
  IndexErrorEvent,
} from "./types.ts";
import { SymbolKind } from "vscode-languageserver-types";
import {
  getGitHashAsync,
  getModifiedFilesAsync,
  getUntrackedFilesAsync,
} from "../utils/gitUtils.ts";
import { findIndexedFiles, getFileStamp } from "../utils/fileScan.ts";
import { getContentHash } from "./contentHash.ts";
import { loadIndexConfig } from "../config/configLoader.ts";
import {
  isIgnoredFile,
  isIndexedFile,
  shouldExcludeSymbol,
  type IndexConfig,
} from "../config/config.ts";
import { debugLogWithPrefix } from "../../../../src/utils/debugLog.ts";

/** Each try can take as long as the timeout of a request to the server */
const MAX_TRIES = 3;

export class SymbolIndex extends EventEmitter {
  private fileIndex: Map<string, FileSymbols> = new Map();
  private symbolIndex: Map<string, Set<string>> = new Map(); // name -> file URIs
  private kindIndex: Map<SymbolKind, Set<string>> = new Map(); // kind -> file URIs
  private containerIndex: Map<string, Set<string>> = new Map(); // container -> file URIs
  private stats: IndexStats = {
    totalFiles: 0,
    totalSymbols: 0,
    indexingTime: 0,
    lastUpdated: new Date(),
  };
  private config?: IndexConfig;
  /** Files that the next incremental update looks at again */
  private changedFiles: string[] = [];
  /** Stamps of the files as they were indexed, by absolute path */
  private fileStamps: Map<string, string> = new Map();
  /** Files whose symbols could not be found out, by absolute path */
  private failures: Map<string, { stamp?: string; tries: number }> = new Map();

  constructor(
    private rootPath: string,
    private symbolProvider: SymbolProvider,
    private fileSystem: Pick<FileSystemApi, "readFile" | "exists">,
    private cache?: SymbolCache,
    private activeConfig?: Pick<IndexConfig, "files" | "ignorePatterns">,
  ) {
    super();
  }

  /**
   * Index a single file. False when its symbols could not be found out; an
   * exception is also emitted as "indexError".
   */
  async indexFile(filePath: string): Promise<boolean> {
    const absolutePath = resolve(this.rootPath, filePath);
    const uri = pathToFileURL(absolutePath).toString();
    const startTime = Date.now();

    // Taken before reading, so that a write in between is noticed later
    const stamp = await getFileStamp(this.rootPath, filePath);
    const setStamp = () => {
      if (stamp) this.fileStamps.set(absolutePath, stamp);
      this.failures.delete(absolutePath);
    };
    const addFailure = () => {
      const last = this.failures.get(absolutePath);
      const tries = last?.stamp === stamp ? (last?.tries ?? 0) + 1 : 1;
      this.failures.set(absolutePath, { stamp, tries });
    };

    try {
      // Read file content first (we need it for content hash)
      const content = await this.fileSystem.readFile(absolutePath);

      const contentHash = getContentHash(content);
      if (this.fileIndex.get(uri)?.contentHash === contentHash) {
        setStamp();
        return true; // Content hasn't changed
      }

      // Try cache
      if (this.cache) {
        const cachedSymbols = await this.cache.get(absolutePath);
        if (cachedSymbols) {
          this.storeSymbols(uri, cachedSymbols, contentHash);
          setStamp();
          return true;
        }
      }

      // Get symbols from provider
      const rawSymbols = await this.symbolProvider.getDocumentSymbols(uri);

      if (!rawSymbols) {
        // What is known of the file is better than nothing
        addFailure();
        return false;
      }
      if (rawSymbols.length === 0) {
        this.removeFile(filePath);
        setStamp();
        return true;
      }

      // Convert symbols
      const symbols = this.convertSymbols(rawSymbols, uri);

      // Store in index with content hash
      this.storeSymbols(uri, symbols, contentHash);
      setStamp();

      // Update stats
      this.stats.indexingTime += Date.now() - startTime;
      this.stats.lastUpdated = new Date();
      this.updateStats();

      // Update cache
      if (this.cache) {
        await this.cache.set(absolutePath, symbols);
      }
      return true;
    } catch (error) {
      this.emit("indexError", {
        uri,
        error: error instanceof Error ? error : new Error(String(error)),
      } satisfies IndexErrorEvent);
      addFailure();
      return false;
    }
  }

  /**
   * Initialize index with configuration
   */
  async initialize(): Promise<void> {
    this.config = loadIndexConfig(this.rootPath, this.activeConfig);
    debugLogWithPrefix(
      "SymbolIndex",
      "Loaded config:",
      this.config?.symbolFilter,
    );

    // Try to load existing index from cache
    await this.loadIndexFromCache();
  }

  /**
   * Load existing index from cache
   */
  private async loadIndexFromCache(): Promise<void> {
    if (!this.cache) {
      return;
    }

    try {
      // Get all cached files
      const cachedFiles = await this.cache.getAllFiles?.();

      if (!cachedFiles || cachedFiles.length === 0) {
        debugLogWithPrefix("SymbolIndex", "No cached files found");
        return;
      }

      debugLogWithPrefix(
        "SymbolIndex",
        `Loading ${cachedFiles.length} files from cache`,
      );

      // Load symbols for each cached file
      for (const filePath of cachedFiles) {
        if (this.isIgnored(relative(this.rootPath, filePath))) {
          continue;
        }
        const cachedSymbols = await this.cache.get(filePath);
        if (cachedSymbols) {
          const uri = pathToFileURL(filePath).toString();
          // Store without re-caching
          this.storeSymbols(uri, cachedSymbols);
        }
      }

      this.updateStats();
      debugLogWithPrefix(
        "SymbolIndex",
        `Loaded ${this.stats.totalFiles} files, ${this.stats.totalSymbols} symbols from cache`,
      );
    } catch (error) {
      debugLogWithPrefix(
        "SymbolIndex",
        `Failed to load from cache: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Index multiple files
   */
  async indexFiles(filePaths: string[], concurrency = 5): Promise<void> {
    // Load configuration if not already loaded
    if (!this.config) {
      await this.initialize();
    }

    const startTime = Date.now();
    const total = filePaths.length;

    // Process in chunks
    for (let i = 0; i < total; i += concurrency) {
      const chunk = filePaths.slice(i, i + concurrency);
      const done = await Promise.all(chunk.map((file) => this.indexFile(file)));
      this.changedFiles.push(...chunk.filter((_, j) => !done[j]));

      // Add a small delay between batches to prevent overwhelming the system
      if (i + concurrency < total) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }

    // Save current git hash
    const gitHashResult = await getGitHashAsync(this.rootPath);
    if (gitHashResult.isOk()) {
      this.stats.lastGitHash = gitHashResult.value;
    }

    debugLogWithPrefix(
      "SymbolIndex",
      `Indexed ${total} files in ${Date.now() - startTime}ms`,
    );
  }

  /**
   * Whether the index holds symbols of the file
   */
  hasFile(filePath: string): boolean {
    const absolutePath = resolve(this.rootPath, filePath);
    return this.fileIndex.has(pathToFileURL(absolutePath).toString());
  }

  /**
   * Remove file from index
   */
  removeFile(filePath: string): void {
    const absolutePath = resolve(this.rootPath, filePath);
    const uri = pathToFileURL(absolutePath).toString();

    this.fileStamps.delete(absolutePath);
    this.failures.delete(absolutePath);
    const fileSymbols = this.fileIndex.get(uri);
    if (fileSymbols) {
      this.removeFromIndices(fileSymbols.symbols, uri);
      this.fileIndex.delete(uri);
      this.updateStats();
    }

    // The index in memory must stay right when the cache cannot be written
    try {
      this.cache?.delete?.(absolutePath);
    } catch (error) {
      debugLogWithPrefix(
        "SymbolIndex",
        `Failed to remove ${filePath} from the cache: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Query symbols
   */
  querySymbols(query: SymbolQuery): IndexedSymbol[] {
    let fileUris = new Set<string>();

    // Start with all files if no specific filters
    if (!query.name && !query.kind && !query.file) {
      fileUris = new Set(this.fileIndex.keys());
    }

    // Filter by name (partial match)
    if (query.name) {
      const nameUris = new Set<string>();
      // Check all symbol names for partial match
      for (const [symbolName, uris] of this.symbolIndex) {
        if (symbolName.includes(query.name)) {
          uris.forEach((uri) => nameUris.add(uri));
        }
      }
      if (fileUris.size === 0) {
        fileUris = nameUris;
      } else {
        fileUris = new Set([...fileUris].filter((uri) => nameUris.has(uri)));
      }
    }

    // Filter by kind
    if (query.kind) {
      const kinds = Array.isArray(query.kind) ? query.kind : [query.kind];
      const kindUris = new Set<string>();

      for (const kind of kinds) {
        const uris = this.kindIndex.get(kind) || new Set();
        uris.forEach((uri) => kindUris.add(uri));
      }

      if (fileUris.size === 0) {
        fileUris = kindUris;
      } else {
        fileUris = new Set([...fileUris].filter((uri) => kindUris.has(uri)));
      }
    }

    // Filter by container
    if (query.containerName) {
      const containerUris =
        this.containerIndex.get(query.containerName) || new Set();
      if (fileUris.size === 0) {
        fileUris = containerUris;
      } else {
        fileUris = new Set(
          [...fileUris].filter((uri) => containerUris.has(uri)),
        );
      }
    }

    // Filter by file
    if (query.file) {
      const targetUri = pathToFileURL(
        resolve(this.rootPath, query.file),
      ).toString();
      // Check if the file exists in the index
      if (this.fileIndex.has(targetUri)) {
        // If no other filters were applied, start with this file
        if (
          fileUris.size === 0 &&
          !query.name &&
          !query.kind &&
          !query.containerName
        ) {
          fileUris = new Set([targetUri]);
        } else if (fileUris.has(targetUri)) {
          fileUris = new Set([targetUri]);
        } else {
          fileUris = new Set();
        }
      } else {
        // Try to find a matching file by relative path
        for (const [uri] of this.fileIndex) {
          if (uri.endsWith(query.file) || uri.includes(query.file)) {
            fileUris = new Set([uri]);
            break;
          }
        }
      }
    }

    // Collect matching symbols
    const results: IndexedSymbol[] = [];

    for (const uri of fileUris) {
      const fileSymbols = this.fileIndex.get(uri);
      if (!fileSymbols) continue;

      const matchingSymbols = this.filterSymbols(fileSymbols.symbols, query);

      results.push(...matchingSymbols);
    }

    return results;
  }

  /**
   * Get index statistics
   */
  getStats(): IndexStats {
    return { ...this.stats };
  }

  /**
   * Update the index with the files that changed. Git names them; where it
   * cannot, all files are looked at.
   */
  async updateIncremental(): Promise<{
    updated: string[];
    removed: string[];
    errors: string[];
  }> {
    const config = this.config;
    if (!config) {
      return { updated: [], removed: [], errors: ["Nothing is indexed yet"] };
    }

    const lastHash = this.stats.lastGitHash;
    const hashResult = await getGitHashAsync(this.rootPath);
    const currentHash = hashResult.isOk() ? hashResult.value : undefined;

    const gitChanges =
      currentHash && lastHash ? await this.getGitChanges(lastHash) : null;
    let allFiles: string[];
    if (gitChanges) {
      // Git no longer lists a change that was undone, or renamed or deleted
      // before it was committed, so look at the files of the last update again
      const candidates = new Set([...gitChanges, ...this.changedFiles]);
      // Another file is in the index only if it was asked for: keep it fresh
      allFiles = [...candidates].filter(
        (file) => isIndexedFile(file, config) || this.hasFile(file),
      );
    } else {
      allFiles = await this.scanChanges(config);
    }
    debugLogWithPrefix(
      "SymbolIndex",
      `${allFiles.length} files to look at, found by ${gitChanges ? "git" : "a scan"}`,
    );

    const total = allFiles.length;
    const batchSize = 5;

    const updated: string[] = [];
    const removed: string[] = [];
    const failed: string[] = [];

    for (let i = 0; i < total; i += batchSize) {
      await Promise.all(
        allFiles.slice(i, i + batchSize).map(async (file) => {
          if (await this.fileSystem.exists(resolve(this.rootPath, file))) {
            if (await this.hasGivenUp(file)) {
              return;
            }
            if (!(await this.indexFile(file))) {
              failed.push(file);
            }
            updated.push(file);
          } else {
            this.removeFile(file);
            removed.push(file);
          }
        }),
      );

      // For very large sets of files, yield to prevent blocking
      if (total > 1000 && i + batchSize < total) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }

    // A scan does not tell which of the files git would still list
    this.changedFiles = [
      ...new Set([
        ...(gitChanges ?? [...this.changedFiles, ...allFiles]),
        ...failed,
      ]),
    ];

    // Update git hash
    this.stats.lastGitHash = currentHash;
    if (updated.length > 0 || removed.length > 0) {
      this.stats.lastUpdated = new Date();
    }

    debugLogWithPrefix(
      "SymbolIndex",
      `Incremental update completed: ${updated.length} updated, ${removed.length} removed`,
    );

    return { updated, removed, errors: [] };
  }

  // Private methods

  /** Whether a file failed too often and was not written to since */
  private async hasGivenUp(file: string): Promise<boolean> {
    const failure = this.failures.get(resolve(this.rootPath, file));
    return (
      failure !== undefined &&
      failure.tries >= MAX_TRIES &&
      failure.stamp === (await getFileStamp(this.rootPath, file))
    );
  }

  /** Files that differ from a commit, or null when git cannot tell */
  private async getGitChanges(sinceHash: string): Promise<string[] | null> {
    const results = await Promise.all([
      getModifiedFilesAsync(this.rootPath, sinceHash),
      getUntrackedFilesAsync(this.rootPath),
    ]);
    const files = new Set<string>();
    for (const result of results) {
      if (result.isErr()) {
        debugLogWithPrefix("SymbolIndex", `Git: ${result.error.message}`);
        return null;
      }
      result.value.forEach((file) => files.add(file));
    }
    return [...files];
  }

  /** Files that were added, changed or deleted since they were indexed */
  private async scanChanges(config: IndexConfig): Promise<string[]> {
    const indexed = [...this.fileIndex.keys()].map((uri) =>
      relative(this.rootPath, fileURLToPath(uri)),
    );
    const files = [
      ...new Set([
        ...(await findIndexedFiles(this.rootPath, config)),
        ...indexed,
      ]),
    ];
    const stamps = await Promise.all(
      files.map((file) => getFileStamp(this.rootPath, file)),
    );
    return files.filter(
      (file, i) =>
        stamps[i] === undefined ||
        stamps[i] !== this.fileStamps.get(resolve(this.rootPath, file)),
    );
  }

  private isIgnored(file: string): boolean {
    return this.config !== undefined && isIgnoredFile(file, this.config);
  }

  private storeSymbols(
    uri: string,
    symbols: IndexedSymbol[],
    contentHash?: string,
  ): void {
    // Store in file index
    this.fileIndex.set(uri, {
      contentHash,
      symbols,
    });

    // Update indices
    this.updateIndices(symbols, uri);
  }

  private updateIndices(symbols: IndexedSymbol[], uri: string): void {
    const processSymbol = (symbol: IndexedSymbol, containerName?: string) => {
      // Update name index
      if (!this.symbolIndex.has(symbol.name)) {
        this.symbolIndex.set(symbol.name, new Set());
      }
      this.symbolIndex.get(symbol.name)!.add(uri);

      // Update kind index
      if (!this.kindIndex.has(symbol.kind)) {
        this.kindIndex.set(symbol.kind, new Set());
      }
      this.kindIndex.get(symbol.kind)!.add(uri);

      // Update container index
      if (containerName) {
        if (!this.containerIndex.has(containerName)) {
          this.containerIndex.set(containerName, new Set());
        }
        this.containerIndex.get(containerName)!.add(uri);
      }

      // Process children
      if (symbol.children) {
        for (const child of symbol.children) {
          processSymbol(child, symbol.name);
        }
      }
    };

    for (const symbol of symbols) {
      processSymbol(symbol);
    }
  }

  private removeFromIndices(symbols: IndexedSymbol[], uri: string): void {
    const processSymbol = (symbol: IndexedSymbol) => {
      // Remove from name index
      const nameUris = this.symbolIndex.get(symbol.name);
      if (nameUris) {
        nameUris.delete(uri);
        if (nameUris.size === 0) {
          this.symbolIndex.delete(symbol.name);
        }
      }

      // Remove from kind index
      const kindUris = this.kindIndex.get(symbol.kind);
      if (kindUris) {
        kindUris.delete(uri);
        if (kindUris.size === 0) {
          this.kindIndex.delete(symbol.kind);
        }
      }

      // Process children
      if (symbol.children) {
        for (const child of symbol.children) {
          processSymbol(child);
        }
      }
    };

    for (const symbol of symbols) {
      processSymbol(symbol);
    }
  }

  private filterSymbols(
    symbols: IndexedSymbol[],
    query: SymbolQuery,
  ): IndexedSymbol[] {
    const results: IndexedSymbol[] = [];

    const processSymbol = (symbol: IndexedSymbol, containerName?: string) => {
      let matches = true;

      // Check name (case-insensitive)
      if (
        query.name &&
        !symbol.name.toLowerCase().includes(query.name.toLowerCase())
      ) {
        matches = false;
      }

      // Check kind
      if (query.kind) {
        const kinds = Array.isArray(query.kind) ? query.kind : [query.kind];
        if (!kinds.includes(symbol.kind)) {
          matches = false;
        }
      }

      // Check container
      if (query.containerName && containerName !== query.containerName) {
        matches = false;
      }

      if (matches) {
        results.push(symbol);
      }

      // Process children if needed
      if (query.includeChildren !== false && symbol.children) {
        for (const child of symbol.children) {
          processSymbol(child, symbol.name);
        }
      }
    };

    for (const symbol of symbols) {
      processSymbol(symbol);
    }

    return results;
  }

  private convertSymbols(rawSymbols: any[], uri: string): IndexedSymbol[] {
    const symbols = rawSymbols.map((symbol) => this.convertSymbol(symbol, uri));

    // Apply symbol filtering if configured
    if (this.config?.symbolFilter) {
      return this.filterSymbolsByConfig(symbols);
    }

    return symbols;
  }

  private filterSymbolsByConfig(symbols: IndexedSymbol[]): IndexedSymbol[] {
    const filter = this.config?.symbolFilter;
    if (!filter) return symbols;

    const filtered: IndexedSymbol[] = [];

    for (const symbol of symbols) {
      // Check if symbol should be excluded
      if (shouldExcludeSymbol(symbol, filter)) {
        continue;
      }

      // If symbol has children, filter them recursively
      let filteredSymbol = symbol;
      if (symbol.children) {
        const filteredChildren = this.filterSymbolsByConfig(symbol.children);
        if (filteredChildren.length > 0 || !filter.includeOnlyTopLevel) {
          filteredSymbol = {
            ...symbol,
            children: filteredChildren,
          };
        } else {
          // Skip parent if all children were filtered out
          continue;
        }
      }

      filtered.push(filteredSymbol);
    }

    return filtered;
  }

  private convertSymbol(
    symbol: any,
    uri: string,
    containerName?: string,
  ): IndexedSymbol {
    // Handle DocumentSymbol format
    if ("selectionRange" in symbol) {
      const converted: IndexedSymbol = {
        name: symbol.name,
        kind: symbol.kind,
        location: {
          uri,
          range: symbol.range,
        },
        containerName,
        deprecated: symbol.deprecated,
        detail: symbol.detail,
        children: symbol.children?.map((child: any) =>
          this.convertSymbol(child, uri, symbol.name),
        ),
      };
      return converted;
    }

    // Handle SymbolInformation format
    return {
      name: symbol.name,
      kind: symbol.kind,
      location: symbol.location,
      containerName: symbol.containerName,
      deprecated: symbol.deprecated,
    };
  }

  private updateStats(): void {
    let totalSymbols = 0;

    const countSymbols = (symbols: IndexedSymbol[]): number => {
      let count = symbols.length;
      for (const symbol of symbols) {
        if (symbol.children) {
          count += countSymbols(symbol.children);
        }
      }
      return count;
    };

    for (const fileSymbols of this.fileIndex.values()) {
      totalSymbols += countSymbols(fileSymbols.symbols);
    }

    this.stats.totalFiles = this.fileIndex.size;
    this.stats.totalSymbols = totalSymbols;
  }
}
