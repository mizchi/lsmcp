import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import ts from "typescript";
import { parseImports, resolveModulePath } from "./symbolResolver.ts";

describe("parseImports", () => {
  /** "source: imported>local, ..." of each import */
  const parse = (code: string) =>
    parseImports(code).map(({ source, specifiers }) =>
      [source, specifiers.map((s) => `${s.imported}>${s.local}`).join()].join(
        ": ",
      ),
    );

  it("should read all forms of imports, in order", () => {
    const code = `
      import "side";
      import $ from "jquery";
      import { $q, c as $c } from "q"; import 日本 from "ja";
      import def, * as ns from "both";
      import { "a-b" as ab } from "string";
      import{tight}from"tight";
      import type from "type";
      import type, { type as t, type A } from "type2";
      import data from "./data.json" with { type: "json" };
    `;
    expect(parse(code)).toEqual([
      "side: ",
      "jquery: default>$",
      "q: $q>$q,c>$c",
      "ja: default>日本",
      "both: default>def,*>ns",
      "string: a-b>ab",
      "tight: tight>tight",
      "type: default>type",
      "type2: default>type,type>t,A>A",
      "./data.json: default>data",
    ]);
    expect(parseImports(code).filter((i) => i.isTypeOnly)).toEqual([]);
    expect(parseImports('import type A from "a";')[0].isTypeOnly).toBe(true);
  });

  it("should pass over comments", () => {
    const code = `
      // import { old } from "old";
      /* import gone from "gone"; */
      import {
        a, // the first, as in "x"
        /* second */ b,
      } from "https://example.com/x.js";
    `;
    expect(parse(code)).toEqual(["https://example.com/x.js: a>a,b>b"]);
  });

  it("should pass over what only looks like an import", () => {
    const code = `
      const s = 'import { a } from "a"';
      const t = \`
        import { b } from "b";
      \`;
      const lazy = import("c");
      export { d } from "d";
    `;
    expect(parse(code)).toEqual([]);
  });

  it("should read the imports above code that is cut off", () => {
    for (const rest of ['"', "'", "`", "/*", "import {", "import a"]) {
      expect(parse(`import a from "a";\n${rest} b`)).toEqual(["a: default>a"]);
    }
  });

  it("should not hang on long repetitions", () => {
    const parts = ['\\"', "\\'", "\\`", "/*a", "import {\n", "import type "];
    for (const code of [
      ...parts.map((part) => part.repeat(20_000)),
      `import${" ".repeat(20_000)}`,
      `import a${" ".repeat(20_000)}b`,
    ]) {
      expect(parse(code)).toEqual([]);
    }
  });
});

describe("resolveModulePath", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "lsmcp-imports-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function write(files: Record<string, string>) {
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), content);
    }
  }

  const resolveFrom = (from: string, source: string) =>
    resolveModulePath(source, join(root, from), root)?.slice(root.length + 1);

  it("should resolve paths of tsconfig.json as TypeScript does", () => {
    write({
      "tsconfig.json": `{
        // The first "/*" is in a string
        "extends": ["./base.json", "shared/tsconfig.json"],
        "compilerOptions": {
          "paths": {
            "@/*": ["./src/*"],
            "@/lib/*": ["./missing/*", "./lib/*"],
            "exact": ["./src/exact.ts"],
            "*.gen": ["./gen/*.ts"],
            "conf": ["\${configDir}/src/a.ts"],
          },
        },
      }`,
      "base.json": `{ "compilerOptions": { "paths": { "base": ["./src/a.ts"] } } }`,
      "src/a.ts": "export {}",
      "src/dir/index.ts": "export {}",
      "src/exact.ts": "export {}",
      "src/lib/c.ts": "export {}",
      "lib/b.ts": "export {}",
      "gen/x.ts": "export {}",
    });
    const { options } = ts.getParsedCommandLineOfConfigFile(
      join(root, "tsconfig.json"),
      { module: ts.ModuleKind.ESNext, moduleResolution: 100 },
      { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} },
    )!;
    const from = join(root, "src/from.ts");
    const sources = [
      "@/a",
      "@/a.js",
      "@/dir",
      "@/lib/b",
      "@/lib/c",
      "@/missing",
      "exact",
      "exact/no",
      "x.gen",
      "conf",
      "base",
    ];
    const expected = sources.map((source) => [
      source,
      ts.resolveModuleName(source, from, options, ts.sys).resolvedModule
        ?.resolvedFileName ?? null,
    ]);
    expect(expected.filter(([, file]) => file)).toHaveLength(7);
    expect(
      sources.map((source) => [source, resolveModulePath(source, from, root)]),
    ).toEqual(expected);
  });

  it("should find inherited paths and those of referenced projects", () => {
    write({
      "node_modules/shared/base.json": `{ "extends": "./base.json" }`,
      "a/tsconfig.json": `{ "extends": ["shared/base", "../paths"] }`,
      "a/x.ts": "",
      "paths.json": `{ "compilerOptions": { "paths": { "#x": ["./a/x"] } } }`,
      "b/tsconfig.json": `{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }`,
      "b/tsconfig.app.json": `{ "compilerOptions": { "baseUrl": "src" } }`,
      "b/src/y.ts": "",
      "c/tsconfig.json": "{ broken",
    });
    expect(resolveFrom("a/from.ts", "#x")).toBe("a/x.ts");
    expect(resolveFrom("b/src/deep/from.ts", "y")).toBe("b/src/y.ts");
    expect(resolveFrom("c/from.ts", "y")).toBeUndefined();
  });

  it("should prefer the node_modules next to the file", () => {
    write({
      "node_modules/both/index.d.ts": "",
      "node_modules/hoisted/index.d.ts": "",
      "packages/p/node_modules/both/index.d.ts": "",
      "packages/p/node_modules/@types/own/index.d.ts": "",
    });
    const from = "packages/p/src/from.ts";
    expect(resolveFrom(from, "both")).toBe(
      "packages/p/node_modules/both/index.d.ts",
    );
    expect(resolveFrom(from, "own")).toBe(
      "packages/p/node_modules/@types/own/index.d.ts",
    );
    expect(resolveFrom(from, "hoisted")).toBe(
      "node_modules/hoisted/index.d.ts",
    );
    expect(resolveFrom("src/from.ts", "own")).toBeUndefined();
  });
});
