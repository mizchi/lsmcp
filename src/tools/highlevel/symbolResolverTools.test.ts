import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { resolveSymbolToolDef } from "./symbolResolverTools.ts";

describe("resolve_symbol", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-resolve-"));
    await writeFile(join(root, "a.ts"), 'import { b } from "./b";\n');
    await writeFile(join(root, "b.ts"), "export const b = 1;\n");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it.each([
    ["the server fails", () => Promise.reject(new Error("timed out"))],
    [
      "the file of the definition cannot be read",
      async () => ({
        uri: pathToFileURL(join(root, "gone.ts")).toString(),
        range: { start: { line: 0, character: 0 } },
      }),
    ],
    ["the server has no definition", async () => null],
  ])("should return the imported file when %s", async (_, getDefinition) => {
    const lspClient = {
      getDefinition,
      openDocument: () => {},
      closeDocument: () => {},
      isDocumentOpen: () => false,
    };
    const result = await resolveSymbolToolDef.execute(
      { root, filePath: "a.ts", symbolName: "b" },
      { lspClient },
    );
    expect(JSON.parse(result as string)).toEqual({
      symbolName: "b",
      sourceModule: "./b",
      resolvedPath: join(root, "b.ts"),
      symbol: { name: "b", location: join(root, "b.ts") },
    });
  });
});
