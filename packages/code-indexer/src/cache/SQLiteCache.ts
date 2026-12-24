import { mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SYMBOL_CACHE_SCHEMA_VERSION } from "@internal/types";
import {
  debugLogWithPrefix,
  errorLog,
} from "../../../../src/utils/debugLog.ts";
import type { IndexedSymbol, SymbolCache } from "../engine/types.ts";

/** SQLITE_CORRUPT and SQLITE_NOTADB */
const DAMAGED = [11, 26];

/**
 * How long to wait, in milliseconds, for another process that writes. A write
 * is the symbols of one file, so this is only reached if something is wrong.
 */
const BUSY_TIMEOUT = 5000;

/** Open a database. Throws an error if it is damaged. */
function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path, { timeout: BUSY_TIMEOUT });
  try {
    const check = db.prepare("PRAGMA quick_check(1)").get();
    if (check?.quick_check !== "ok") {
      throw Object.assign(new Error(String(check?.quick_check)), {
        errcode: DAMAGED[0],
      });
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * Everything in the cache can be made again, so a damaged one is moved away
 * and replaced
 */
function openCache(path: string): DatabaseSync {
  const inode = statSync(path, { throwIfNoEntry: false })?.ino;
  try {
    return openDatabase(path);
  } catch (error) {
    // The upper bits of an extended code tell the details
    const code = Number((error as { errcode?: number }).errcode) & 0xff;
    if (!DAMAGED.includes(code)) {
      throw error;
    }
    // Another process can have replaced it in the meantime
    if (statSync(path, { throwIfNoEntry: false })?.ino === inode) {
      errorLog(
        `The symbol cache is damaged and will be rebuilt. The old one is kept as ${path}.damaged`,
      );
      renameSync(path, `${path}.damaged`);
      // SQLite would apply these to the new database
      for (const suffix of ["-journal", "-wal", "-shm"]) {
        rmSync(path + suffix, { force: true });
      }
    }
    return openDatabase(path);
  }
}

/**
 * Keeps the symbol tree of each file in .lsmcp/cache/symbols.db
 */
export class SQLiteCache implements SymbolCache {
  private db: DatabaseSync;

  constructor(private rootPath: string) {
    const cacheDir = join(rootPath, ".lsmcp", "cache");
    mkdirSync(cacheDir, { recursive: true });
    this.db = openCache(join(cacheDir, "symbols.db"));
    // Only one process at a time may look at the version and change the tables
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.createTables();
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.close();
      throw error;
    }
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
      // version 3 lacked the symbols that symbolFilter excluded. Version 4 had
      // the kind of a constant for functions such as `const f = () => {}`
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
