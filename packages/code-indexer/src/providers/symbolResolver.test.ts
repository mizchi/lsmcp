import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import { mkdtemp, rm, symlink, writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import {
  parseImports,
  resolveModulePath,
  getAvailableExternalSymbols,
  findImportedName,
} from "./symbolResolver.ts";

describe("Symbol Resolver", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "lsmcp-resolver-test-"));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe("parseImports", () => {
    it("should parse named imports", () => {
      const code = `
        import { ok, Ok, Err } from 'neverthrow';
        import { Result } from 'neverthrow';
      `;

      const imports = parseImports(code);

      expect(imports).toHaveLength(2);
      expect(imports[0].source).toBe("neverthrow");
      expect(imports[0].specifiers).toHaveLength(3);
      expect(imports[0].specifiers[0]).toEqual({
        imported: "ok",
        local: "ok",
      });
      expect(imports[0].specifiers[1]).toEqual({
        imported: "Ok",
        local: "Ok",
      });
      expect(imports[0].specifiers[2]).toEqual({
        imported: "Err",
        local: "Err",
      });
    });

    it("should parse imports with aliases", () => {
      const code = `
        import { Ok as OkType, Err as ErrType } from 'neverthrow';
      `;

      const imports = parseImports(code);

      expect(imports).toHaveLength(1);
      expect(imports[0].specifiers).toHaveLength(2);
      expect(imports[0].specifiers[0]).toEqual({
        imported: "Ok",
        local: "OkType",
      });
      expect(imports[0].specifiers[1]).toEqual({
        imported: "Err",
        local: "ErrType",
      });
    });

    it("should parse names marked as types", () => {
      const [{ specifiers }] = parseImports(
        "import { type A, type B as C, type, type  as D } from 'lib';",
      );
      expect(specifiers).toEqual([
        { imported: "A", local: "A" },
        { imported: "B", local: "C" },
        { imported: "type", local: "type" },
        { imported: "type", local: "D" },
      ]);
    });

    it("should parse namespace imports", () => {
      const code = `
        import * as Result from 'neverthrow';
      `;

      const imports = parseImports(code);

      expect(imports).toHaveLength(1);
      expect(imports[0].source).toBe("neverthrow");
      expect(imports[0].specifiers).toHaveLength(1);
      expect(imports[0].specifiers[0]).toEqual({
        imported: "*",
        local: "Result",
        isNamespace: true,
      });
    });

    it("should parse default imports", () => {
      const code = `
        import neverthrow from 'neverthrow';
      `;

      const imports = parseImports(code);

      expect(imports).toHaveLength(1);
      expect(imports[0].specifiers).toHaveLength(1);
      expect(imports[0].specifiers[0]).toEqual({
        imported: "default",
        local: "neverthrow",
        isDefault: true,
      });
    });

    it("should parse combined default and named imports", () => {
      const code = `
        import neverthrow, { ok, Ok, Err } from 'neverthrow';
      `;

      const imports = parseImports(code);

      expect(imports).toHaveLength(1);
      expect(imports[0].specifiers).toHaveLength(4);
      expect(imports[0].specifiers[0]).toEqual({
        imported: "default",
        local: "neverthrow",
        isDefault: true,
      });
      expect(imports[0].specifiers[1]).toEqual({
        imported: "ok",
        local: "ok",
      });
    });

    it("should parse type-only imports", () => {
      const code = `
        import type { Result } from 'neverthrow';
        import type { Ok, Err } from 'neverthrow';
      `;

      const imports = parseImports(code);

      expect(imports).toHaveLength(2);
      expect(imports[0].isTypeOnly).toBe(true);
      expect(imports[1].isTypeOnly).toBe(true);
    });
  });

  describe("resolveModulePath", () => {
    it("should resolve relative imports", async () => {
      // Create test files
      const srcDir = join(tempDir, "src");
      await mkdir(srcDir, { recursive: true });

      const utilsPath = join(srcDir, "utils.ts");
      await writeFile(utilsPath, "export const util = () => {};");

      const mainPath = join(srcDir, "main.ts");
      await writeFile(mainPath, "import { util } from './utils';");

      const resolved = resolveModulePath("./utils", mainPath, tempDir);
      expect(resolved).toBe(utilsPath);
    });

    it("should resolve node_modules imports with package.json types", async () => {
      // Create mock node_modules structure
      const nodeModulesDir = join(tempDir, "node_modules", "neverthrow");
      await mkdir(nodeModulesDir, { recursive: true });

      await writeFile(
        join(nodeModulesDir, "package.json"),
        JSON.stringify({
          name: "neverthrow",
          version: "6.0.0",
          types: "dist/index.d.ts",
        }),
      );

      const typesPath = join(nodeModulesDir, "dist", "index.d.ts");
      await mkdir(join(nodeModulesDir, "dist"), { recursive: true });
      await writeFile(typesPath, "export const ok = () => {};");

      const testFile = join(tempDir, "test.ts");
      const resolved = resolveModulePath("neverthrow", testFile, tempDir);

      expect(resolved).toBe(typesPath);
    });

    it.each([
      ["index.mjs", "index.d.mts"],
      ["index.cjs", "index.d.cts"],
      ["index.mjs", "index.d.ts"],
      ["index.js", "index.d.ts"],
    ])("should find the declarations next to %s in %s", async (main, types) => {
      const dir = join(tempDir, "node_modules", "lib");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "package.json"), JSON.stringify({ main }));
      await writeFile(join(dir, types), "");

      expect(resolveModulePath("lib", join(tempDir, "test.ts"), tempDir)).toBe(
        join(dir, types),
      );
    });

    it.each([
      ["./a.ts", ["a.ts"], "a.ts"],
      ["./a.js", ["a.ts"], "a.ts"],
      ["./a.js", ["a.js", "a.d.ts"], "a.d.ts"],
      ["./a.js", ["a.js"], "a.js"],
      ["./a.jsx", ["a.tsx"], "a.tsx"],
      ["./a.jsx", ["a.ts"], "a.ts"],
      ["./a.mjs", ["a.mts"], "a.mts"],
      ["./a.mjs", ["a.tsx", "a.d.mts"], "a.d.mts"],
      ["./a.test", ["a.test.ts"], "a.test.ts"],
      ["./a", ["a/index.ts"], "a/index.ts"],
      ["./a", ["a", "a.ts"], "a.ts"],
      ["./a.ts", ["a.ts", "a.ts.ts"], "a.ts"],
      ["./a.json", ["a.json"], "a.json"],
      ["./missing.js", ["a.ts"], null],
    ])("should resolve %s among %j", async (source, files, expected) => {
      for (const file of files) {
        await mkdir(join(tempDir, file, ".."), { recursive: true });
        await writeFile(join(tempDir, file), "");
      }
      expect(resolveModulePath(source, join(tempDir, "x.ts"), tempDir)).toBe(
        expected && join(tempDir, expected),
      );
    });

    it.each([
      ["lib", { types: "./a.d.ts" }, "a.d.ts"],
      ["lib", "./a.js", "a.d.ts"],
      ["lib", { ".": { import: { types: "./a.d.ts" } } }, "a.d.ts"],
      ["lib", { ".": [{ default: "./a.js" }] }, "a.d.ts"],
      ["lib", { ".": { custom: "./b.d.mts", default: "./a.js" } }, "a.d.ts"],
      ["lib/sub", { "./sub": { types: "./b.d.mts" } }, "b.d.mts"],
      ["lib/b", { "./*": "./*.mjs" }, "b.d.mts"],
      ["lib/deep/b", { "./*": "./a.js", "./deep/*": "./*.mjs" }, "b.d.mts"],
      ["lib/b.mjs", { "./*": "./a.js", "./*.mjs": "./*.mjs" }, "b.d.mts"],
      ["lib", { require: "./a.js", import: "./b.mjs" }, "b.d.mts"],
      ["lib", { require: "./a.js" }, "a.d.ts"],
      ["lib/a", undefined, "a.d.ts"],
      ["lib/directory", undefined, "directory/types.d.ts"],
      ["lib/a.js", undefined, "a.d.ts"],
      ["lib/plain.js", undefined, null],
      ["lib", { ".": null }, null],
      ["lib", "./../outside.js", null],
      ["lib", "../outside.d.ts", null],
    ])("should resolve %s with exports %j", async (source, exports, types) => {
      const dir = join(tempDir, "node_modules/lib");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "package.json"), JSON.stringify({ exports }));
      for (const file of ["a.js", "a.d.ts", "b.mjs", "b.d.mts", "plain.js"]) {
        await writeFile(join(dir, file), "");
      }
      await writeFile(join(dir, "../outside.d.ts"), "");
      await mkdir(join(dir, "directory"));
      await writeFile(join(dir, "directory/types.d.ts"), "");
      await writeFile(
        join(dir, "directory/package.json"),
        JSON.stringify({ types: "types.d.ts", main: {} }),
      );
      expect(resolveModulePath(source, join(tempDir, "x.ts"), tempDir)).toBe(
        types && join(dir, types),
      );
    });

    it("should pass over a link that leads nowhere", async () => {
      await symlink(join(tempDir, "loop.ts"), join(tempDir, "loop.ts"));
      expect(
        resolveModulePath("./loop", join(tempDir, "x.ts"), tempDir),
      ).toBeNull();
    });

    it("should resolve the types of a scoped package in @types", async () => {
      const dir = join(tempDir, "node_modules/@types/scope__name");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "index.d.ts"), "");
      expect(
        resolveModulePath("@scope/name", join(tempDir, "x.ts"), tempDir),
      ).toBe(join(dir, "index.d.ts"));
    });

    it("should read the package.json of a package in @types", async () => {
      const dir = join(tempDir, "node_modules/@types/lib");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "package.json"), '{ "types": "main.d.ts" }');
      await writeFile(join(dir, "main.d.ts"), "");
      await writeFile(join(dir, "index.d.ts"), "");
      expect(resolveModulePath("lib", join(tempDir, "x.ts"), tempDir)).toBe(
        join(dir, "main.d.ts"),
      );
    });

    it("should resolve @types packages", async () => {
      // Create @types structure
      const typesDir = join(tempDir, "node_modules", "@types", "node");
      await mkdir(typesDir, { recursive: true });

      const indexPath = join(typesDir, "index.d.ts");
      await writeFile(indexPath, "declare module 'fs' {}");

      const testFile = join(tempDir, "test.ts");
      const resolved = resolveModulePath("node", testFile, tempDir);

      expect(resolved).toBe(indexPath);
    });
  });

  describe("neverthrow library integration", () => {
    it("should create neverthrow-like test structure", async () => {
      // Create a mock neverthrow library structure
      const neverthrowDir = join(tempDir, "node_modules", "neverthrow");
      await mkdir(neverthrowDir, { recursive: true });

      // Create package.json
      await writeFile(
        join(neverthrowDir, "package.json"),
        JSON.stringify({
          name: "neverthrow",
          version: "6.0.0",
          types: "index.d.ts",
        }),
      );

      // Create type definitions similar to neverthrow
      await writeFile(
        join(neverthrowDir, "index.d.ts"),
        `
export interface Ok<T, E> {
  readonly _tag: 'Ok';
  readonly value: T;
  isOk(): this is Ok<T, E>;
  isErr(): this is Err<T, E>;
}

export interface Err<T, E> {
  readonly _tag: 'Err';
  readonly error: E;
  isOk(): this is Ok<T, E>;
  isErr(): this is Err<T, E>;
}

export type Result<T, E> = Ok<T, E> | Err<T, E>;

export function ok<T = undefined, E = never>(value?: T): Ok<T, E>;
export function err<T = never, E = undefined>(error?: E): Err<T, E>;

export { Ok, Err };
        `,
      );

      // Create a test file that uses neverthrow
      const testFile = join(tempDir, "test.ts");
      await writeFile(
        testFile,
        `
import { ok, Ok, Err, Result } from 'neverthrow';

function divide(a: number, b: number): Result<number, string> {
  if (b === 0) {
    return err('Division by zero');
  }
  return ok(a / b);
}

const result = divide(10, 2);
if (result.isOk()) {
  console.log('Result:', result.value);
} else {
  console.log('Error:', result.error);
}
        `,
      );

      // Parse imports from the test file
      const sourceCode = await import("fs/promises").then((fs) =>
        fs.readFile(testFile, "utf-8"),
      );
      const imports = parseImports(sourceCode);

      expect(imports).toHaveLength(1);
      expect(imports[0].source).toBe("neverthrow");
      expect(imports[0].specifiers).toHaveLength(4);

      // Verify module resolution
      const resolvedPath = resolveModulePath("neverthrow", testFile, tempDir);
      expect(resolvedPath).toBe(join(neverthrowDir, "index.d.ts"));

      // Get available external symbols
      const availableSymbols = await getAvailableExternalSymbols(
        testFile,
        tempDir,
      );

      expect(availableSymbols.has("ok")).toBe(true);
      expect(availableSymbols.has("Ok")).toBe(true);
      expect(availableSymbols.has("Err")).toBe(true);
      expect(availableSymbols.has("Result")).toBe(true);

      const okResolution = availableSymbols.get("ok");
      expect(okResolution?.sourceModule).toBe("neverthrow");
      expect(okResolution?.resolvedPath).toBe(
        join(neverthrowDir, "index.d.ts"),
      );
    });
  });

  describe("findImportedName", () => {
    it.each([
      ['import { a } from "a";', "a", 0, 9],
      ['// a\nimport { x as a } from "a";', "a", 1, 14],
      ['import { a as b } from "x";\nimport { a } from "y";', "a", 1, 9],
      ['import { ab } from "x";\nimport {\n  type a,\n} from "y";', "a", 2, 7],
      ['import a, { asd } from "x";', "a", 0, 7],
      ['import { $ } from "x";', "$", 0, 9],
      ['export { a } from "x";\nimport { a } from "y";', "a", 1, 9],
      [
        'import "x";\nexport { a } from "x";\nimport * as a from "y"',
        "a",
        2,
        12,
      ],
      ['b.a();\nimport b, { a } from "y";', "a", 1, 12],
      ['import { "a" as c, a } from "y";', "a", 0, 19],
    ])("should find the local name in %j", (code, name, line, character) => {
      expect(findImportedName(code, name)).toEqual({ line, character });
    });

    it("should return null when there is no such name", () => {
      expect(findImportedName('import { a as b } from "a";', "a")).toBeNull();
    });
  });
});
