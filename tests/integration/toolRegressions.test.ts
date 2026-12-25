import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import packageJson from "../../package.json" with { type: "json" };

const SERVER_PATH = join(import.meta.dirname, "../../dist/lsmcp.js");

describe("tools in a project whose path needs URI encoding", () => {
  let root: string;
  let client: Client;
  const transportErrors: Error[] = [];

  async function call(
    name: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const result = await client.callTool({
      name,
      arguments: { root, ...args },
    });
    const [content] = result.content as Array<{ text: string }>;
    return content.text;
  }

  beforeAll(async () => {
    // Inside the repository, so that the server finds TypeScript
    root = await mkdtemp(join(import.meta.dirname, "tmp-with space 日本-"));
    await writeFile(
      join(root, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { strict: true }, include: ["*.ts"] }),
    );
    await writeFile(join(root, "a.ts"), "export const value: number = 1;\n");
    await writeFile(
      join(root, "b.ts"),
      'import { value } from "./a";\nexport const wrong: string = value;\n',
    );
    const libraryDir = join(root, "node_modules", "mock-lib");
    await mkdir(libraryDir, { recursive: true });
    await writeFile(
      join(libraryDir, "package.json"),
      JSON.stringify({ name: "mock-lib", version: "1.2.3" }),
    );
    await writeFile(
      join(libraryDir, "index.d.ts"),
      "export interface MockInterface { foo: string }\n",
    );

    const transport = new StdioClientTransport({
      command: "node",
      args: [SERVER_PATH, "-p", "typescript"],
      cwd: root,
    });
    client = new Client({ name: "test", version: "1.0.0" });
    // Called for every stdout line that is not a protocol message
    client.onerror = (error) => transportErrors.push(error);
    await client.connect(transport);
  });

  afterAll(async () => {
    await client.close();
    await rm(root, { recursive: true, force: true });
  });

  it("reports the package version", () => {
    expect(client.getServerVersion()?.version).toBe(packageJson.version);
  });

  it("finds references in other files", async () => {
    const text = await call("lsp_find_references", {
      relativePath: "a.ts",
      line: 1,
      symbolName: "value",
    });
    expect(text).toContain("b.ts");
    expect(text).not.toContain("%20");
  });

  it("finds references in a file that was changed after its last use", async () => {
    await writeFile(join(root, "c.ts"), "export const other = 1;\n");
    const use = 'import { other } from "./c";\nother;\n';
    await writeFile(join(root, "d.ts"), use);
    await call("lsp_get_definitions", {
      relativePath: "d.ts",
      line: 2,
      symbolName: "other",
    });
    await writeFile(join(root, "d.ts"), `// changed\n${use}`);
    await vi.waitFor(
      async () =>
        expect(
          await call("lsp_find_references", {
            relativePath: "c.ts",
            line: 1,
            symbolName: "other",
          }),
        ).toContain("d.ts:3:1"),
      { timeout: 5000 },
    );
  });

  it("searches the workspace without an open file", async () => {
    const text = await call("lsp_get_workspace_symbols", { query: "wrong" });
    expect(text).toContain("b.ts");

    // Another project
    await mkdir(join(root, "sub"));
    await writeFile(join(root, "sub/tsconfig.json"), "{}");
    await writeFile(join(root, "sub/e.cts"), "export const inSub = 1;\n");
    expect(
      await call("lsp_get_workspace_symbols", { query: "inSub" }),
    ).toContain("sub/e.cts");
  });

  it("uses a file in several tools at once", async () => {
    const args = { relativePath: "b.ts" };
    const [first, , second] = await Promise.all([
      call("lsp_get_diagnostics", args),
      call("lsp_get_document_symbols", args),
      call("lsp_get_diagnostics", args),
    ]);
    expect(first).toContain("not assignable");
    expect(second).toContain("not assignable");
  });

  it("resolves an import to its definition behind other exports", async () => {
    await mkdir(join(root, "lib"));
    await writeFile(
      join(root, "lib/index.ts"),
      'export { run, Thing as Renamed } from "./impl";\n',
    );
    await writeFile(
      join(root, "lib/impl.ts"),
      "// impl\nexport const run = () => {};\nexport class Thing {}\n",
    );
    await writeFile(
      join(root, "imports.ts"),
      'import * as all from "./lib";\nimport { run as start, Renamed, missing } from "./lib";\n',
    );
    const resolveSymbol = async (symbolName: string) =>
      JSON.parse(
        await call("resolve_symbol", { filePath: "imports.ts", symbolName }),
      ).symbol;

    const impl = join(root, "lib/impl.ts");
    expect(await resolveSymbol("start")).toEqual({
      name: "run",
      kind: "Function",
      location: impl,
      line: 2,
    });
    expect(await resolveSymbol("Renamed")).toEqual({
      name: "Renamed",
      kind: "Class",
      location: impl,
      line: 3,
    });
    const index = join(root, "lib/index.ts");
    expect(await resolveSymbol("all")).toEqual({
      name: "*",
      kind: "Module",
      location: index,
    });
    expect(await resolveSymbol("missing")).toEqual({
      name: "missing",
      location: index,
    });
  });

  it("finds a definition in another file", async () => {
    const text = await call("lsp_get_definitions", {
      relativePath: "b.ts",
      line: 2,
      symbolName: "value",
      includeBody: true,
    });
    expect(text).toContain("a.ts");
    expect(text).toContain("export const value: number = 1;");
  });

  it("gets symbol details", async () => {
    const text = await call("get_symbol_details", {
      relativePath: "b.ts",
      line: 2,
      symbol: "value",
    });
    expect(text).toContain("a.ts");
    expect(text).not.toContain("%20");
    expect(text).not.toContain("ENOENT");
  });

  it("reports diagnostics", async () => {
    const text = await call("lsp_get_diagnostics", { relativePath: "b.ts" });
    expect(text).toContain("not assignable to type 'string'");
  });

  it("writes only protocol messages to stdout", async () => {
    const text = await call("lsp_get_document_symbols", {
      relativePath: "a.ts",
    });
    expect(text).toContain("value");
    expect(transportErrors).toEqual([]);
  });

  it("indexes external libraries and searches them", async () => {
    const before = await call("search_external_library_symbols", {
      symbolName: "MockInterface",
    });
    expect(before).toContain("not indexed");

    const indexed = JSON.parse(await call("index_external_libraries", {}));
    expect(indexed.libraries).toEqual([
      { name: "mock-lib", version: "1.2.3", filesCount: 1 },
    ]);

    const found = JSON.parse(
      await call("search_external_library_symbols", {
        libraryName: "mock-lib",
        symbolName: "MockInterface",
      }),
    );
    expect(found.symbols[0]).toMatchObject({
      name: "MockInterface",
      kind: "Interface",
      file: join(root, "node_modules/mock-lib/index.d.ts"),
    });
    expect(transportErrors).toEqual([]);
  });

  it("renames a symbol across files", async () => {
    await call("lsp_rename_symbol", {
      relativePath: "a.ts",
      line: 1,
      textTarget: "value",
      newName: "renamed",
    });
    expect(await readFile(join(root, "a.ts"), "utf-8")).toContain("renamed");
    expect(await readFile(join(root, "b.ts"), "utf-8")).toContain(
      "import { renamed }",
    );
  });
});
