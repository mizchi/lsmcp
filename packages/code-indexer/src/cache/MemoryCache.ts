/**
 * In-memory cache implementation
 */

import type { SymbolCache, IndexedSymbol } from "../engine/types.ts";

export class MemoryCache implements SymbolCache {
  private cache: Map<string, { stamp: string; symbols: IndexedSymbol[] }> =
    new Map();

  async get(filePath: string, stamp: string): Promise<IndexedSymbol[] | null> {
    const entry = this.cache.get(filePath);
    return entry?.stamp === stamp ? entry.symbols : null;
  }

  async set(
    filePath: string,
    symbols: IndexedSymbol[],
    stamp: string,
  ): Promise<void> {
    this.cache.set(filePath, { stamp, symbols });
  }

  delete(filePath: string): void {
    this.cache.delete(filePath);
  }
}
