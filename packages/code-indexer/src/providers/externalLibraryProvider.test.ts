import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import { mkdtemp, rm, symlink, writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import {
  getNodeModulesDeclarations,
  groupFilesByLibrary,
  getAvailableTypescriptDependencies,
  indexDeclarationFile,
  indexExternalLibraries,
} from "./externalLibraryProvider.ts";
import { createLSPClient } from "@internal/lsp-client";
import { spawn } from "child_process";

// Mock adapter for testing
const typescriptAdapter = {
  id: "typescript",
  name: "TypeScript Language Server",
  bin: "typescript-language-server",
  args: ["--stdio"],
  initializationOptions: {},
  serverCharacteristics: {
    documentOpenDelay: 100,
    operationTimeout: 5000,
  },
};

function resolveAdapterCommand(adapter: any, _projectRoot?: string) {
  return {
    command: adapter.bin,
    args: adapter.args || [],
  };
}

describe("ExternalLibraryProvider", () => {
  let tempDir: string;
  let client: any;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "lsmcp-test-"));

    // Create a mock node_modules structure
    const nodeModulesDir = join(tempDir, "node_modules");
    await mkdir(nodeModulesDir, { recursive: true });

    // Create mock @types/node
    const typesNodeDir = join(nodeModulesDir, "@types", "node");
    await mkdir(typesNodeDir, { recursive: true });
    await writeFile(
      join(typesNodeDir, "package.json"),
      JSON.stringify({
        name: "@types/node",
        version: "20.0.0",
        types: "index.d.ts",
      }),
    );
    await writeFile(
      join(typesNodeDir, "index.d.ts"),
      `declare module 'fs' {
        export function readFile(path: string): Promise<string>;
        export function writeFile(path: string, data: string): Promise<void>;
      }
      declare module 'path' {
        export function join(...paths: string[]): string;
      }`,
    );

    // Create mock library with .d.ts files
    const mockLibDir = join(nodeModulesDir, "mock-lib");
    await mkdir(mockLibDir, { recursive: true });
    await writeFile(
      join(mockLibDir, "package.json"),
      JSON.stringify({
        name: "mock-lib",
        version: "1.0.0",
        types: "index.d.ts",
      }),
    );
    await writeFile(
      join(mockLibDir, "index.d.ts"),
      `export interface MockInterface {
        foo: string;
        bar: number;
      }
      export function mockFunction(input: string): MockInterface;
      export class MockClass {
        constructor(value: string);
        getValue(): string;
      }`,
    );

    // Create a package.json in the temp directory
    await writeFile(
      join(tempDir, "package.json"),
      JSON.stringify({
        name: "test-project",
        dependencies: {
          "mock-lib": "1.0.0",
        },
        devDependencies: {
          "@types/node": "20.0.0",
        },
      }),
    );
  });

  afterEach(async () => {
    if (client) {
      await client.stop();
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  describe("getNodeModulesDeclarations", () => {
    it("should find .d.ts files in node_modules", async () => {
      const files = await getNodeModulesDeclarations(tempDir);

      expect(files.length).toBeGreaterThan(0);
      // Normalize paths for cross-platform compatibility
      expect(
        files.some((f) => f.replace(/\\/g, "/").includes("@types/node")),
      ).toBe(true);
      expect(
        files.some((f) => f.replace(/\\/g, "/").includes("mock-lib")),
      ).toBe(true);
      expect(files.every((f) => f.endsWith(".d.ts"))).toBe(true);
    });

    it.each([undefined, ["**/other/**"]])(
      "should find the files of linked packages once (excludePatterns: %j)",
      async (excludePatterns) => {
        const nodeModules = join(tempDir, "node_modules");
        const link = async (target: string, path: string) => {
          await mkdir(join(path, ".."), { recursive: true });
          await symlink(target, path, "junction");
        };

        // As pnpm lays out a dependency
        const store = join(nodeModules, ".pnpm/linked@1.0.0/node_modules");
        await mkdir(join(store, "linked/dist/deep"), { recursive: true });
        await writeFile(join(store, "linked/dist/deep/a.d.ts"), "");
        await link(join(store, "linked"), join(nodeModules, "linked"));

        // Two workspace packages that depend on each other
        for (const [name, other] of [
          ["one", "two"],
          ["two", "one"],
        ]) {
          const dir = join(tempDir, "packages", name);
          await mkdir(join(dir, "types"), { recursive: true });
          await writeFile(join(dir, "types/index.d.ts"), "");
          await link(dir, join(nodeModules, "@scope", name));
          await link(
            join(tempDir, "packages", other),
            join(dir, "node_modules/@scope", other),
          );
        }

        const files = await getNodeModulesDeclarations(tempDir, {
          excludePatterns,
        });
        expect(
          files
            .map((f) => f.slice(nodeModules.length + 1).replace(/\\/g, "/"))
            .sort(),
        ).toEqual([
          "@scope/one/types/index.d.ts",
          "@scope/two/types/index.d.ts",
          "@types/node/index.d.ts",
          "linked/dist/deep/a.d.ts",
          "mock-lib/index.d.ts",
        ]);
      },
    );

    it("should find .d.mts and .d.cts files, but not the same declarations twice", async () => {
      const nodeModules = join(tempDir, "node_modules");
      const files = [
        "cjs/index.d.cts",
        "dual/index.d.cts",
        "dual/index.d.ts",
        "esm/index.d.mts",
        "esm/index.test.d.mts",
        "modules/index.d.cts",
        "modules/index.d.mts",
      ];
      for (const file of files) {
        await mkdir(join(nodeModules, file, ".."), { recursive: true });
        await writeFile(join(nodeModules, file), "");
      }
      const find = async (includePatterns?: string[]) =>
        (await getNodeModulesDeclarations(tempDir, { includePatterns }))
          .map((f) => f.slice(nodeModules.length + 1).replace(/\\/g, "/"))
          .sort();

      expect(await find()).toEqual([
        "@types/node/index.d.ts",
        "cjs/index.d.cts",
        "dual/index.d.ts",
        "esm/index.d.mts",
        "mock-lib/index.d.ts",
        "modules/index.d.mts",
      ]);
      // Whoever names files gets them
      expect(await find(["node_modules/modules/*.d.*"])).toEqual([
        "modules/index.d.cts",
        "modules/index.d.mts",
      ]);
    });

    it("should respect maxFiles limit", async () => {
      const files = await getNodeModulesDeclarations(tempDir, { maxFiles: 1 });
      expect(files.length).toBeLessThanOrEqual(1);
    });

    it("should handle missing node_modules gracefully", async () => {
      const emptyDir = await mkdtemp(join(tmpdir(), "empty-"));
      const files = await getNodeModulesDeclarations(emptyDir);
      expect(files).toEqual([]);
      await rm(emptyDir, { recursive: true });
    });
  });

  describe("groupFilesByLibrary", () => {
    it("should group files by their library", async () => {
      const files = await getNodeModulesDeclarations(tempDir);
      const libraries = await groupFilesByLibrary(files, tempDir);

      expect(libraries.size).toBeGreaterThan(0);
      // Keys are package names, so they use slashes on every platform
      const hasTypesNode = libraries.has("@types/node");
      const hasMockLib = libraries.has("mock-lib");
      expect(hasTypesNode).toBe(true);
      expect(hasMockLib).toBe(true);

      const typesNode = libraries.get("@types/node");
      expect(typesNode).toBeDefined();
      expect(typesNode?.name).toBe("@types/node");
      expect(typesNode?.version).toBe("20.0.0");
      expect(typesNode?.typingsFiles.length).toBeGreaterThan(0);
    });
  });

  describe("getAvailableTypescriptDependencies", () => {
    it("should list TypeScript dependencies from package.json", async () => {
      const deps = await getAvailableTypescriptDependencies(tempDir);

      expect(deps).toContain("mock-lib");
      expect(deps).toContain("@types/node");
    });

    it("should list a dependency that only has .d.mts files", async () => {
      const dir = join(tempDir, "node_modules/esm");
      await mkdir(dir);
      await writeFile(join(dir, "index.d.mts"), "");
      await writeFile(
        join(tempDir, "package.json"),
        JSON.stringify({ dependencies: { esm: "1.0.0" } }),
      );
      expect(await getAvailableTypescriptDependencies(tempDir)).toEqual([
        "esm",
      ]);
    });

    it("should handle missing package.json", async () => {
      const emptyDir = await mkdtemp(join(tmpdir(), "empty-"));
      const deps = await getAvailableTypescriptDependencies(emptyDir);
      expect(deps).toEqual([]);
      await rm(emptyDir, { recursive: true });
    });
  });

  describe.skip("indexDeclarationFile", () => {
    it("should index symbols from a declaration file", async () => {
      // Initialize TypeScript LSP client
      const resolved = resolveAdapterCommand(typescriptAdapter, tempDir);
      const lspProcess = spawn(resolved.command, resolved.args, {
        cwd: tempDir,
        env: process.env,
      });

      const lspClient = createLSPClient({
        rootPath: tempDir,
        process: lspProcess,
        languageId: typescriptAdapter.id,
        initializationOptions: typescriptAdapter.initializationOptions,
      });

      await lspClient.start();
      client = lspClient;

      const mockLibFile = join(
        tempDir,
        "node_modules",
        "mock-lib",
        "index.d.ts",
      );
      const result = await indexDeclarationFile(mockLibFile, client);

      expect(result).toBeDefined();
      expect(result?.symbols.length).toBeGreaterThan(0);

      const symbolNames = result?.symbols.map((s) => s.name);
      expect(symbolNames).toContain("MockInterface");
      expect(symbolNames).toContain("mockFunction");
      expect(symbolNames).toContain("MockClass");
    });
  });

  describe.skip("indexExternalLibraries", () => {
    it("should index all external libraries", async () => {
      // Initialize TypeScript LSP client
      const resolved = resolveAdapterCommand(typescriptAdapter, tempDir);
      const lspProcess = spawn(resolved.command, resolved.args, {
        cwd: tempDir,
        env: process.env,
      });

      const lspClient = createLSPClient({
        rootPath: tempDir,
        process: lspProcess,
        languageId: typescriptAdapter.id,
        initializationOptions: typescriptAdapter.initializationOptions,
      });

      await lspClient.start();
      client = lspClient;

      const result = await indexExternalLibraries(tempDir, client, {
        maxFiles: 10,
      });

      expect(result.libraries.size).toBeGreaterThan(0);
      expect(result.files.length).toBeGreaterThan(0);
      expect(result.totalSymbols).toBeGreaterThan(0);
      expect(result.indexingTime).toBeGreaterThan(0);

      // Check that we indexed the expected libraries
      expect(result.libraries.has("@types/node")).toBe(true);
      expect(result.libraries.has("mock-lib")).toBe(true);
    });
  });
});
