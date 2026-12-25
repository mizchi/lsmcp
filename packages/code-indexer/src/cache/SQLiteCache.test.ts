import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { SymbolKind } from "vscode-languageserver-types";
import type { IndexedSymbol } from "../engine/types.ts";
import { SQLiteCache } from "./SQLiteCache.ts";

describe("SQLiteCache", () => {
  let root: string;
  let file: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "lsmcp-cache-"));
    file = join(root, "a.ts");
    writeFileSync(file, "");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function symbol(
    name: string,
    line: number,
    rest: Partial<IndexedSymbol> = {},
  ): IndexedSymbol {
    const range = {
      start: { line, character: 0 },
      end: { line, character: 9 },
    };
    return {
      name,
      kind: SymbolKind.Function,
      location: { uri: pathToFileURL(file).toString(), range },
      ...rest,
    };
  }

  it("should replace a damaged database", async () => {
    const path = join(root, ".lsmcp/cache/symbols.db");
    const cache = new SQLiteCache(root);
    for (let i = 0; i < 200; i++) {
      writeFileSync(join(root, `${i}.ts`), "");
      await cache.set(
        join(root, `${i}.ts`),
        [symbol("x".repeat(100), i)],
        "1:1",
      );
    }

    for (const damage of [
      () => truncateSync(path, 9000),
      () => writeFileSync(path, "not a database".repeat(100)),
    ]) {
      damage();
      const damaged = readFileSync(path);
      const replaced = new SQLiteCache(root);
      expect(readFileSync(`${path}.damaged`)).toEqual(damaged);
      expect(await replaced.getAllFiles()).toEqual([]);
      await replaced.set(file, [symbol("a", 1)], "1:1");
      expect(await new SQLiteCache(root).getAllFiles()).toEqual([file]);
    }
  });

  it("should wait for another process that writes", async () => {
    const cache = new SQLiteCache(root);
    const lockFor300ms = async () => {
      const child = spawn(process.execPath, [
        "-e",
        `const db = new (require("node:sqlite").DatabaseSync)(process.argv[1]);
         db.exec("BEGIN IMMEDIATE");
         console.log("locked");
         setTimeout(() => db.exec("COMMIT"), 300);`,
        join(root, ".lsmcp/cache/symbols.db"),
      ]);
      await once(child.stdout, "data");
    };

    await lockFor300ms();
    await cache.set(file, [symbol("a", 1)], "1:1");
    await lockFor300ms();
    expect(await new SQLiteCache(root).getAllFiles()).toEqual([file]);
  });

  it("should keep what it cannot open for another reason", () => {
    const path = join(root, ".lsmcp/cache/symbols.db");
    mkdirSync(path, { recursive: true });
    expect(() => new SQLiteCache(root)).toThrow("unable to open");
    expect(existsSync(path)).toBe(true);
  });

  it("should return the symbols as they were stored", async () => {
    const symbols = [
      symbol("overload", 1, { detail: "(a: string)" }),
      symbol("overload", 2, { deprecated: true }),
      symbol('describe("src/a") callback', 3, {
        children: [
          symbol("test", 4, { containerName: "describe" }),
          symbol("test", 5, { containerName: "describe" }),
        ],
      }),
      symbol("test", 6),
      // Reported twice at the same position
      symbol("test", 6),
    ];
    await new SQLiteCache(root).set(file, symbols, "1:1");

    const cache = new SQLiteCache(root);
    expect(await cache.get(file, "1:1")).toEqual(symbols);
    expect(await cache.getAllFiles()).toEqual([file]);
  });

  it("should only return the symbols of the same stamp", async () => {
    const cache = new SQLiteCache(root);
    await cache.set(file, [symbol("a", 1)], "2:1");
    expect(await cache.get(file, "2:1")).toEqual([symbol("a", 1)]);
    // Also of an older version that was put back
    for (const stamp of ["3:1", "1:1", "2:2"]) {
      expect(await cache.get(file, stamp)).toBeNull();
    }

    await cache.set(file, [symbol("b", 1)], "3:1");
    expect(await cache.get(file, "3:1")).toEqual([symbol("b", 1)]);

    cache.delete(file);
    expect(await cache.getAllFiles()).toEqual([]);
  });

  it("should start empty after a schema change", async () => {
    await new SQLiteCache(root).set(file, [symbol("a", 1)], "1:1");
    const db = new DatabaseSync(join(root, ".lsmcp/cache/symbols.db"));
    db.exec("UPDATE schema_version SET version = 1");
    db.close();

    const cache = new SQLiteCache(root);
    expect(await cache.getAllFiles()).toEqual([]);
    await cache.set(file, [symbol("a", 1)], "1:1");
    expect(await cache.get(file, "1:1")).toEqual([symbol("a", 1)]);
  });
});
