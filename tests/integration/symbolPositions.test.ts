import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createCodeActionsTool } from "../../src/tools/lsp/codeActions.ts";
import { createDefinitionsTool } from "../../src/tools/lsp/definitions.ts";
import { createDeleteSymbolTool } from "../../src/tools/lsp/deleteSymbol.ts";
import { createHoverTool } from "../../src/tools/lsp/hover.ts";
import { createReferencesTool } from "../../src/tools/lsp/references.ts";
import { createRenameSymbolTool } from "../../src/tools/lsp/rename.ts";
import { createSignatureHelpTool } from "../../src/tools/lsp/signatureHelp.ts";
import {
  setupLSPForTesting,
  teardownLSP,
  type LSPTestSetup,
} from "../helpers/lsp-test-helpers.ts";

const MAIN = `export const items = [1];
export const r = items.map((item) => item + 1);
export function f(a: number, b: string) {
  return a + b;
}
f(1, "x"); f(2, "y"); ((f: number) => f)(3);
String(1).padStart(2);
"a".replace(")", "b"); String(2).padStart(3);
export const last = 9;`;

describe("positions of symbols", () => {
  let root: string;
  let setup: LSPTestSetup;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-positions-"));
    await writeFile(join(root, "tsconfig.json"), "{}");
    await writeFile(join(root, "main.ts"), MAIN);
    setup = await setupLSPForTesting(root, "typescript");
  });

  beforeEach(() => writeFile(join(root, "main.ts"), MAIN));

  afterAll(async () => {
    await teardownLSP(setup);
    await rm(root, { recursive: true, force: true });
  });

  const read = () => readFile(join(root, "main.ts"), "utf-8");
  const file = () => ({ root, relativePath: "main.ts" });

  it("should rename the symbol, not a longer name before it", async () => {
    await createRenameSymbolTool(setup.lspClient).execute({
      ...file(),
      line: 2,
      textTarget: "item",
      newName: "x",
    });
    expect(await read()).toBe(MAIN.replace("(item) => item", "(x) => x"));
  });

  it("should give the new text to a document that others have open", async () => {
    const uri = pathToFileURL(join(root, "main.ts")).href;
    const text = await read();
    setup.lspClient.openDocument(uri, text);
    const update = vi.spyOn(setup.lspClient, "updateDocument");
    try {
      const rename = (from: string, to: string) =>
        createRenameSymbolTool(setup.lspClient).execute({
          ...file(),
          line: 9,
          textTarget: from,
          newName: to,
        });
      await rename("last", "final");
      expect(update).toHaveBeenLastCalledWith(uri, await read());
      // Such as when the server has ended: the files are still written
      update.mockImplementationOnce(() => {
        throw new Error("LSP server not started");
      });
      await rename("final", "last");
      expect(await read()).toBe(text);
    } finally {
      update.mockRestore();
      setup.lspClient.closeDocument(uri);
    }
  });

  it("should delete nothing when the line or the symbol does not exist", async () => {
    const remove = (line: number, textTarget: string) =>
      createDeleteSymbolTool(setup.lspClient).execute({
        ...file(),
        line,
        textTarget,
        removeReferences: true,
      });
    await expect(remove(99, "last")).rejects.toThrow("Invalid line number: 99");
    await expect(remove(8, "las")).rejects.toThrow('Symbol "las" not found');
    expect(await read()).toBe(MAIN);
  });

  it("should use the column", async () => {
    const hover = createHoverTool(setup.lspClient);
    expect(await hover.execute({ ...file(), line: 2, column: 17 })).toContain(
      "const items: number[]",
    );
    const references = createReferencesTool(setup.lspClient);
    const at = async (column: number) =>
      (await references.execute({
        ...file(),
        line: 6,
        column,
        symbolName: "f",
      })) as string;
    expect(await at(11)).toContain('Found 3 references to "f"');
    // The parameter of the arrow function
    expect(await at(24)).toContain('Found 2 references to "f"');
  });

  it("should hover the symbol, not a longer name before it", async () => {
    const result = await createHoverTool(setup.lspClient).execute({
      ...file(),
      line: 2,
      textTarget: "item",
    });
    expect(result).toContain("(parameter) item: number");
    expect(result).toContain("main.ts:2:29");
  });

  it("should show no context around a definition when told so", async () => {
    const result = await createDefinitionsTool(setup.lspClient).execute({
      ...file(),
      line: 2,
      symbolName: "items",
      before: 0,
      after: 0,
    });
    expect(result).toMatch(/- items\n1: export const items = \[1\];$/);
  });

  it("should give help for the call in the text", async () => {
    const help = createSignatureHelpTool(setup.lspClient);
    expect(
      await help.execute({ ...file(), line: 6, textTarget: "f(1, " }),
    ).toContain("→ b: string");
    expect(
      await help.execute({ ...file(), line: 6, textTarget: "f" }),
    ).toContain("→ a: number");
    expect(
      await help.execute({
        ...file(),
        line: 7,
        textTarget: "String(1).padStart",
      }),
    ).toContain("→ maxLength: number");
    expect(
      await help.execute({
        ...file(),
        line: 8,
        textTarget: 'replace(")", ',
      }),
    ).toContain("→ replace");
  });

  it("should reject lines in reverse order", async () => {
    await expect(
      createCodeActionsTool(setup.lspClient).execute({
        ...file(),
        startLine: 3,
        endLine: 1,
      }),
    ).rejects.toThrow("Invalid end line 1. Must be >= 3.");
  });
});
