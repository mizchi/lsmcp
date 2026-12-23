import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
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
    await new SQLiteCache(root).set(file, symbols);

    const cache = new SQLiteCache(root);
    expect(await cache.get(file)).toEqual(symbols);
    expect(await cache.getAllFiles()).toEqual([file]);
  });

  it("should miss modified and deleted files", async () => {
    const cache = new SQLiteCache(root);
    await cache.set(file, [symbol("a", 1)]);
    const later = new Date(Date.now() + 10_000);
    utimesSync(file, later, later);
    expect(await cache.get(file)).toBeNull();

    await cache.set(file, [symbol("b", 1)]);
    expect(await cache.get(file)).toEqual([symbol("b", 1)]);

    rmSync(file);
    expect(await cache.get(file)).toBeNull();
    cache.delete(file);
    expect(await cache.getAllFiles()).toEqual([]);
  });

  it("should start empty after a schema change", async () => {
    await new SQLiteCache(root).set(file, [symbol("a", 1)]);
    const db = new DatabaseSync(join(root, ".lsmcp/cache/symbols.db"));
    db.exec("UPDATE schema_version SET version = 1");
    db.close();

    const cache = new SQLiteCache(root);
    expect(await cache.getAllFiles()).toEqual([]);
    await cache.set(file, [symbol("a", 1)]);
    expect(await cache.get(file)).toEqual([symbol("a", 1)]);
  });
});
