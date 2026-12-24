import { mkdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SYMBOL_CACHE_SCHEMA_VERSION } from "@internal/types";
import { debugLogWithPrefix } from "../../../../src/utils/debugLog.ts";
import type { IndexedSymbol, SymbolCache } from "../engine/types.ts";

/**
 * Keeps the symbol tree of each file in .lsmcp/cache/symbols.db
 */
export class SQLiteCache implements SymbolCache {
  private db: DatabaseSync;

  constructor(private rootPath: string) {
    const cacheDir = join(rootPath, ".lsmcp", "cache");
    mkdirSync(cacheDir, { recursive: true });
    this.db = new DatabaseSync(join(cacheDir, "symbols.db"));
    this.createTables();
  }

  private createTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_version (
        version INTEGER PRIMARY KEY,
        updated_at INTEGER NOT NULL
      );
    `);
    const { version } = this.db
      .prepare("SELECT MAX(version) AS version FROM schema_version")
      .get() as { version: number | null };

    if ((version ?? 0) < SYMBOL_CACHE_SCHEMA_VERSION) {
      debugLogWithPrefix(
        "SQLiteCache",
        `Updating schema from version ${version} to ${SYMBOL_CACHE_SCHEMA_VERSION}`,
      );
      // Version 2 and older had one row for each symbol in "symbols", and
      // version 3 lacked the symbols that symbolFilter excluded
      this.db.exec(`
        DROP TABLE IF EXISTS symbols;
        DROP TABLE IF EXISTS files;
        INSERT INTO schema_version (version, updated_at)
        VALUES (${SYMBOL_CACHE_SCHEMA_VERSION}, ${Date.now()});
      `);
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS files (
        projectRoot TEXT NOT NULL,
        filePath TEXT NOT NULL,
        lastModified REAL NOT NULL,
        symbols TEXT NOT NULL,
        PRIMARY KEY (projectRoot, filePath)
      );
    `);
  }

  /** The symbols of a file, or null if it is not cached or was modified */
  async get(filePath: string): Promise<IndexedSymbol[] | null> {
    try {
      const row = this.db
        .prepare(
          "SELECT lastModified, symbols FROM files WHERE projectRoot = ? AND filePath = ?",
        )
        .get(this.rootPath, relative(this.rootPath, filePath)) as
        | { lastModified: number; symbols: string }
        | undefined;
      if (!row || statSync(filePath).mtimeMs > row.lastModified) {
        return null;
      }
      return JSON.parse(row.symbols);
    } catch {
      return null;
    }
  }

  async set(filePath: string, symbols: IndexedSymbol[]): Promise<void> {
    this.db
      .prepare(
        "INSERT OR REPLACE INTO files (projectRoot, filePath, lastModified, symbols) VALUES (?, ?, ?, ?)",
      )
      .run(
        this.rootPath,
        relative(this.rootPath, filePath),
        statSync(filePath).mtimeMs,
        JSON.stringify(symbols),
      );
  }

  async getAllFiles(): Promise<string[]> {
    try {
      const rows = this.db
        .prepare("SELECT filePath FROM files WHERE projectRoot = ?")
        .all(this.rootPath) as { filePath: string }[];
      return rows.map((row) => join(this.rootPath, row.filePath));
    } catch (error) {
      debugLogWithPrefix(
        "SQLiteCache",
        `Failed to get all files: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  clear(): void {
    this.db
      .prepare("DELETE FROM files WHERE projectRoot = ?")
      .run(this.rootPath);
  }

  delete(filePath: string): void {
    this.db
      .prepare("DELETE FROM files WHERE projectRoot = ? AND filePath = ?")
      .run(this.rootPath, relative(this.rootPath, filePath));
  }
}
