/**
 * Core symbol index implementation
 * With incremental update support
 */

import { EventEmitter } from "events";
import { fileURLToPath, pathToFileURL } from "url";
import { normalize, relative, resolve, sep } from "path";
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
import {
  getGitHashAsync,
  getModifiedFilesAsync,
  getUntrackedFilesAsync,
} from "../utils/gitUtils.ts";
import { findIndexedFiles, getFileStamp } from "../utils/fileScan.ts";
import { getContentHash } from "./contentHash.ts";
import { getInitializerKind } from "./initializerKind.ts";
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
  private stats: IndexStats = {
    partial: true,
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
    const isUnchanged = async () =>
      (await getFileStamp(this.rootPath, filePath)) === stamp;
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
      if (this.cache && stamp) {
        const cachedSymbols = await this.cache.get(absolutePath, stamp);
        // The content can be newer than the stamp
        if (cachedSymbols && (await isUnchanged())) {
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

      const lines = content.split("\n");
      const symbols = rawSymbols.map((symbol) =>
        this.convertSymbol(symbol, uri, lines),
      );

      // Store in index with content hash
      this.storeSymbols(uri, symbols, contentHash);
      setStamp();

      // Update stats
      this.stats.indexingTime += Date.now() - startTime;
      this.stats.lastUpdated = new Date();
      this.updateStats();

      // All symbols are cached, so that another symbolFilter can apply to them.
      // Not if the file was written to meanwhile, as these can be the symbols
      // of the new content
      if (this.cache && stamp && (await isUnchanged())) {
        await this.cache.set(absolutePath, symbols, stamp);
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
        const stamp = await getFileStamp(this.rootPath, filePath);
        const cachedSymbols = stamp && (await this.cache.get(filePath, stamp));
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
   * Index all files of the project
   */
  async indexFiles(filePaths: string[], concurrency = 5): Promise<void> {
    // Asked before reading the files, so that a commit in between is noticed
    const hashResult = await getGitHashAsync(this.rootPath);
    const hash = hashResult.isOk() ? hashResult.value : undefined;
    // Git no longer lists these once the changes are undone
    const uncommitted = hash ? await this.getGitChanges(hash) : null;

    if (!this.config) {
      await this.initialize();
    }

    // Others can be in the index already, as they were asked for or cached
    const files = new Set(filePaths.map((f) => resolve(this.rootPath, f)));
    for (const uri of this.fileIndex.keys()) {
      const path = fileURLToPath(uri);
      if (files.has(path)) {
        continue;
      }
      if (await this.fileSystem.exists(path)) {
        files.add(path);
      } else {
        this.removeFile(path);
      }
    }
    const failed = await this.indexAll(
      [...files].map((path) => relative(this.rootPath, path)),
      concurrency,
    );

    this.changedFiles.push(...(uncommitted ?? []), ...failed);
    this.stats.lastGitHash = hash;
    this.stats.partial = false;
  }

  /**
   * Index files that were asked for, and nothing else. Changes to others are
   * still found by the next update.
   */
  async refreshFiles(filePaths: string[], concurrency = 5): Promise<void> {
    if (!this.config) {
      await this.initialize();
    }
    await this.indexAll(filePaths, concurrency);
    // Their changes can be undone before an update sees them
    this.changedFiles.push(...filePaths);
  }

  /** Index files and return those that failed */
  private async indexAll(
    filePaths: string[],
    concurrency: number,
  ): Promise<string[]> {
    const failed: string[] = [];
    const startTime = Date.now();
    const total = filePaths.length;

    // Process in chunks
    for (let i = 0; i < total; i += concurrency) {
      const chunk = filePaths.slice(i, i + concurrency);
      const done = await Promise.all(chunk.map((file) => this.indexFile(file)));
      failed.push(...chunk.filter((_, j) => !done[j]));

      // Add a small delay between batches to prevent overwhelming the system
      if (i + concurrency < total) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }

    debugLogWithPrefix(
      "SymbolIndex",
      `Indexed ${total} files in ${Date.now() - startTime}ms`,
    );
    return failed;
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
    if (this.fileIndex.delete(uri)) {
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
    const files = query.file
      ? this.findFiles(query.file)
      : [...this.fileIndex.values()];
    return files.flatMap(({ symbols }) => this.filterSymbols(symbols, query));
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
    if (!config || this.stats.partial) {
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
    this.fileIndex.set(uri, {
      contentHash,
      symbols: this.filterSymbolsByConfig(symbols),
    });
  }

  /** The file at a path or, if it is not indexed, those with it in their path */
  private findFiles(file: string): FileSymbols[] {
    const uri = pathToFileURL(resolve(this.rootPath, file)).toString();
    const exact = this.fileIndex.get(uri);
    if (exact) {
      return [exact];
    }
    const part = normalize(file).split(sep).join("/");
    return [...this.fileIndex]
      .filter(([uri]) =>
        relative(this.rootPath, fileURLToPath(uri))
          .split(sep)
          .join("/")
          .includes(part),
      )
      .map(([, symbols]) => symbols);
  }

  private filterSymbols(
    symbols: IndexedSymbol[],
    query: SymbolQuery,
  ): IndexedSymbol[] {
    const name = query.name?.toLowerCase();
    const kinds = query.kind === undefined ? undefined : [query.kind].flat();
    const results: IndexedSymbol[] = [];

    const processSymbol = (symbol: IndexedSymbol) => {
      if (
        (!name || symbol.name.toLowerCase().includes(name)) &&
        (!kinds || kinds.includes(symbol.kind)) &&
        (!query.containerName || symbol.containerName === query.containerName)
      ) {
        results.push(symbol);
      }
      if (query.includeChildren !== false) {
        symbol.children?.forEach(processSymbol);
      }
    };

    symbols.forEach(processSymbol);
    return results;
  }

  private filterSymbolsByConfig(symbols: IndexedSymbol[]): IndexedSymbol[] {
    const filter = this.config?.symbolFilter;
    if (!filter) return symbols;

    return symbols
      .filter((symbol) => !shouldExcludeSymbol(symbol, filter))
      .map((symbol) => ({
        ...symbol,
        children: filter.includeOnlyTopLevel
          ? undefined
          : symbol.children && this.filterSymbolsByConfig(symbol.children),
      }));
  }

  private convertSymbol(
    symbol: any,
    uri: string,
    lines: string[],
    containerName?: string,
  ): IndexedSymbol {
    // Handle DocumentSymbol format
    if ("selectionRange" in symbol) {
      const converted: IndexedSymbol = {
        name: symbol.name,
        kind: getInitializerKind(
          uri,
          lines,
          symbol.kind,
          symbol.range,
          symbol.selectionRange,
        ),
        location: {
          uri,
          range: symbol.range,
        },
        containerName,
        deprecated: symbol.deprecated,
        detail: symbol.detail,
        children: symbol.children?.map((child: any) =>
          this.convertSymbol(child, uri, lines, symbol.name),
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
