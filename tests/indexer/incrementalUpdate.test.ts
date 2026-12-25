/**
 * Tests for incremental index updates
 */

import { describe, it, expect, beforeEach, vi } from "vite-plus/test";
import { SymbolIndex } from "@internal/code-indexer";
import { SymbolKind } from "vscode-languageserver-types";
import * as fileScan from "../../packages/code-indexer/src/utils/fileScan.ts";
import * as gitUtils from "../../packages/code-indexer/src/utils/gitUtils.ts";
import { err, ok } from "neverthrow";
import { resolve } from "node:path";

// Mock git utilities
vi.mock("../../packages/code-indexer/src/utils/gitUtils.ts", () => ({
  getGitHashAsync: vi.fn(),
  getModifiedFilesAsync: vi.fn(),
  getUntrackedFilesAsync: vi.fn(),
}));

vi.mock("../../packages/code-indexer/src/utils/fileScan.ts", () => ({
  findIndexedFiles: vi.fn().mockResolvedValue([]),
  getFileStamp: vi.fn().mockResolvedValue("1:1"),
}));

describe("Incremental Index Updates", () => {
  let symbolIndex: SymbolIndex;
  let mockSymbolProvider: any;
  let mockFileSystem: any;
  let mockCache: any;

  beforeEach(() => {
    // Reset mocks
    vi.clearAllMocks();

    // Create mock providers
    mockSymbolProvider = {
      getDocumentSymbols: vi.fn().mockResolvedValue([]),
    };

    mockFileSystem = {
      readFile: vi.fn().mockResolvedValue("test content"),
      exists: vi.fn().mockResolvedValue(true),
    };

    mockCache = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn(),
    };

    // Create index
    symbolIndex = new SymbolIndex(
      "/test",
      mockSymbolProvider,
      mockFileSystem,
      mockCache,
    );

    vi.mocked(fileScan.getFileStamp).mockResolvedValue("1:1");

    // Default mock for getUntrackedFilesAsync
    vi.mocked(gitUtils.getUntrackedFilesAsync).mockResolvedValue(ok([]));
  });

  describe("updateIncremental", () => {
    it("should do nothing before anything is indexed", async () => {
      vi.mocked(gitUtils.getGitHashAsync).mockResolvedValue(ok("abc123"));

      const result = await symbolIndex.updateIncremental();

      expect(result.errors).toEqual(["Nothing is indexed yet"]);
      expect(result.updated).toHaveLength(0);
      expect(result.removed).toHaveLength(0);
    });

    it("should update modified files", async () => {
      // Setup git mocks - set up the sequence correctly
      vi.mocked(gitUtils.getGitHashAsync)
        .mockResolvedValueOnce(ok("abc123")) // First call during indexFiles
        .mockResolvedValue(ok("def456")); // All subsequent calls

      vi.mocked(gitUtils.getModifiedFilesAsync).mockResolvedValue(
        ok(["src/file1.ts", "src/file2.ts"]),
      );

      // Mock symbol provider to return symbols
      mockSymbolProvider.getDocumentSymbols.mockResolvedValue([
        {
          name: "UpdatedClass",
          kind: SymbolKind.Class,
          range: {
            start: { line: 0, character: 0 },
            end: { line: 5, character: 0 },
          },
          selectionRange: {
            start: { line: 0, character: 0 },
            end: { line: 5, character: 0 },
          },
        },
      ]);

      // Index initial files - this will set lastGitHash
      await symbolIndex.indexFiles(["src/file1.ts"]);

      // Run incremental update
      const result = await symbolIndex.updateIncremental();

      expect(result.updated).toContain("src/file1.ts");
      expect(result.updated).toContain("src/file2.ts");
      expect(result.removed).toHaveLength(0);
      expect(result.errors).toHaveLength(0);

      // Check that git hash was updated
      expect(symbolIndex.getStats().lastGitHash).toBe("def456");
    });

    it("should skip files that match ignorePatterns", async () => {
      vi.mocked(gitUtils.getGitHashAsync).mockResolvedValue(ok("abc123"));
      vi.mocked(gitUtils.getModifiedFilesAsync).mockResolvedValue(
        ok(["dist/built.ts", "src/file1.ts"]),
      );
      vi.mocked(gitUtils.getUntrackedFilesAsync).mockResolvedValue(
        ok(["packages/a/dist/built.ts"]),
      );
      await symbolIndex.indexFiles([]);

      const result = await symbolIndex.updateIncremental();

      expect(result.updated).toEqual(["src/file1.ts"]);
    });

    it("should update the files the server is configured for", async () => {
      vi.mocked(gitUtils.getGitHashAsync).mockResolvedValue(ok("abc123"));
      vi.mocked(gitUtils.getModifiedFilesAsync).mockResolvedValue(
        ok(["src/main.py", "tools/build.js"]),
      );
      vi.mocked(gitUtils.getUntrackedFilesAsync).mockResolvedValue(
        ok(["src/new.py", "README.md"]),
      );
      const index = new SymbolIndex(
        "/test",
        mockSymbolProvider,
        mockFileSystem,
        mockCache,
        { files: ["**/*.py"] },
      );
      await index.indexFiles([]);

      const result = await index.updateIncremental();

      expect(result.updated).toEqual(["src/main.py", "src/new.py"]);
    });

    it("should keep the symbols of a file when the provider fails", async () => {
      vi.mocked(gitUtils.getGitHashAsync).mockResolvedValue(ok("abc123"));
      vi.mocked(gitUtils.getModifiedFilesAsync).mockResolvedValue(ok(["a.ts"]));
      const range = {
        start: { line: 0, character: 0 },
        end: { line: 5, character: 0 },
      };
      mockSymbolProvider.getDocumentSymbols.mockResolvedValue([
        { name: "Kept", kind: SymbolKind.Class, range, selectionRange: range },
      ]);
      await symbolIndex.indexFiles(["a.ts"]);

      mockFileSystem.readFile.mockResolvedValue("changed");
      mockSymbolProvider.getDocumentSymbols.mockResolvedValue(null);
      await symbolIndex.updateIncremental();
      expect(symbolIndex.querySymbols({ name: "Kept" })).toHaveLength(1);

      mockSymbolProvider.getDocumentSymbols.mockResolvedValue([]);
      await symbolIndex.updateIncremental();
      expect(symbolIndex.querySymbols({ name: "Kept" })).toHaveLength(0);
    });

    describe("with an indexed file", () => {
      const range = {
        start: { line: 0, character: 0 },
        end: { line: 5, character: 0 },
      };
      const symbol = (name: string) => [
        { name, kind: SymbolKind.Class, range, selectionRange: range },
      ];
      const names = () => symbolIndex.querySymbols({}).map((s) => s.name);
      const gitLists = (files: string[]) =>
        vi.mocked(gitUtils.getModifiedFilesAsync).mockResolvedValue(ok(files));

      beforeEach(async () => {
        vi.mocked(gitUtils.getGitHashAsync).mockResolvedValue(ok("abc123"));
        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(symbol("Old"));
        await symbolIndex.indexFiles(["a.ts"]);
      });

      it("should retry a file until the provider answers", async () => {
        mockFileSystem.readFile.mockResolvedValue("changed");
        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(null);
        gitLists(["a.ts"]);
        await symbolIndex.updateIncremental();

        // Committed: git lists the file no more
        gitLists([]);
        await symbolIndex.updateIncremental();

        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(symbol("New"));
        await symbolIndex.updateIncremental();
        expect(names()).toEqual(["New"]);
      });

      it("should retry a file that failed when first indexed", async () => {
        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(null);
        await symbolIndex.indexFiles(["b.ts"]);

        gitLists([]);
        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(symbol("New"));
        await symbolIndex.updateIncremental();
        expect(names()).toEqual(["Old", "New"]);
      });

      it("should not cache a file that was written to meanwhile", async () => {
        expect(mockCache.set).toHaveBeenCalledTimes(1);
        gitLists(["a.ts"]);
        mockFileSystem.readFile.mockResolvedValue("changed");
        mockSymbolProvider.getDocumentSymbols.mockImplementation(async () => {
          vi.mocked(fileScan.getFileStamp).mockResolvedValue("2:2");
          return symbol("Meanwhile");
        });
        await symbolIndex.updateIncremental();
        expect(mockCache.set).toHaveBeenCalledTimes(1);

        gitLists([]);
        mockFileSystem.readFile.mockResolvedValue("changed again");
        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(symbol("New"));
        await symbolIndex.updateIncremental();
        expect(names()).toEqual(["New"]);
        expect(mockCache.set).toHaveBeenCalledTimes(2);
        expect(mockCache.set.mock.lastCall[2]).toBe("2:2");
      });

      it("should not take cached symbols for those of newer content", async () => {
        mockCache.get.mockResolvedValue([
          { name: "Old", kind: SymbolKind.Class, location: { uri: "", range } },
        ]);
        mockFileSystem.readFile.mockImplementation(async () => {
          vi.mocked(fileScan.getFileStamp).mockResolvedValue("2:2");
          return "written after the stamp was taken";
        });
        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(symbol("New"));
        gitLists(["a.ts"]);
        await symbolIndex.updateIncremental();
        expect(names()).toEqual(["New"]);
      });

      it("should stop retrying until the file is written to", async () => {
        mockFileSystem.readFile.mockResolvedValue("changed");
        mockSymbolProvider.getDocumentSymbols.mockClear();
        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(null);
        gitLists(["a.ts"]);
        for (let i = 0; i < 5; i++) {
          await symbolIndex.updateIncremental();
        }
        expect(mockSymbolProvider.getDocumentSymbols).toHaveBeenCalledTimes(3);

        vi.mocked(fileScan.getFileStamp).mockResolvedValue("2:2");
        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(symbol("New"));
        await symbolIndex.updateIncremental();
        expect(names()).toEqual(["New"]);
      });

      it("should notice an undone change after git failed", async () => {
        mockFileSystem.readFile.mockResolvedValue("changed");
        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(symbol("New"));
        gitLists(["a.ts"]);
        await symbolIndex.updateIncremental();
        expect(names()).toEqual(["New"]);

        // The scan finds nothing: the file was not written to since
        vi.mocked(fileScan.findIndexedFiles).mockResolvedValue(["a.ts"]);
        vi.mocked(gitUtils.getModifiedFilesAsync).mockResolvedValue(
          err({ type: "TIMEOUT", message: "timed out", timeout: 1 }),
        );
        await symbolIndex.updateIncremental();

        mockFileSystem.readFile.mockResolvedValue("test content");
        mockSymbolProvider.getDocumentSymbols.mockResolvedValue(symbol("Old"));
        gitLists([]);
        await symbolIndex.updateIncremental();
        expect(names()).toEqual(["Old"]);
      });
    });

    it("should handle deleted files", async () => {
      // Setup git mocks - set up the sequence correctly
      vi.mocked(gitUtils.getGitHashAsync)
        .mockResolvedValueOnce(ok("abc123")) // First call during indexFiles
        .mockResolvedValue(ok("def456")); // All subsequent calls

      vi.mocked(gitUtils.getModifiedFilesAsync).mockResolvedValue(
        ok(["deleted.ts"]),
      );
      mockFileSystem.exists.mockResolvedValue(false); // File doesn't exist

      // Index initial files - this will set lastGitHash
      await symbolIndex.indexFiles(["dummy.ts"]);

      const result = await symbolIndex.updateIncremental();

      expect(result.updated).toHaveLength(0);
      expect(result.removed).toContain("deleted.ts");
    });

    it("should drop a deleted file when the cache cannot be written", async () => {
      vi.mocked(gitUtils.getGitHashAsync)
        .mockResolvedValueOnce(ok("abc123"))
        .mockResolvedValue(ok("def456"));
      vi.mocked(gitUtils.getModifiedFilesAsync).mockResolvedValue(
        ok(["deleted.ts"]),
      );
      mockCache.delete = vi.fn(() => {
        throw new Error("attempt to write a readonly database");
      });
      const range = {
        start: { line: 0, character: 0 },
        end: { line: 5, character: 0 },
      };
      mockSymbolProvider.getDocumentSymbols.mockResolvedValue([
        {
          name: "Deleted",
          kind: SymbolKind.Class,
          range,
          selectionRange: range,
        },
      ]);
      await symbolIndex.indexFiles(["deleted.ts"]);
      expect(symbolIndex.getStats().totalFiles).toBe(1);
      mockFileSystem.exists.mockResolvedValue(false);

      const result = await symbolIndex.updateIncremental();

      expect(mockCache.delete).toHaveBeenCalledWith(
        resolve("/test", "deleted.ts"),
      );
      expect(result.removed).toEqual(["deleted.ts"]);
      expect(symbolIndex.getStats().totalFiles).toBe(0);
      expect(symbolIndex.getStats().lastGitHash).toBe("def456");
    });
  });
});
