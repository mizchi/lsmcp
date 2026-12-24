import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vite-plus/test";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDeleteSymbolTool } from "../../src/tools/lsp/deleteSymbol.ts";
import { createFormatDocumentTool } from "../../src/tools/lsp/formatting.ts";
import { createRenameSymbolTool } from "../../src/tools/lsp/rename.ts";
import {
  setupLSPForTesting,
  teardownLSP,
  type LSPTestSetup,
} from "../helpers/lsp-test-helpers.ts";

const MAIN = "export const shared = 1;\n";
const OTHER =
  'import { shared } from "./project/main";\nconsole.log(shared);\n';

describe("edits outside the project root", () => {
  let dir: string;
  let setup: LSPTestSetup;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "lsmcp-outside-"));
    await mkdir(join(dir, "project"));
    await symlink("../other.ts", join(dir, "project/link.ts"));
    await writeFile(
      join(dir, "project/tsconfig.json"),
      JSON.stringify({ files: ["main.ts", "../other.ts"] }),
    );
    // Until the project is loaded, the server would otherwise look for references
    // in the open file only
    setup = await setupLSPForTesting(join(dir, "project"), "typescript", {
      tsserver: { useSyntaxServer: "never" },
    });
  });

  beforeEach(async () => {
    await writeFile(join(dir, "other.ts"), OTHER);
    await writeFile(join(dir, "project/main.ts"), MAIN);
  });

  afterEach(async () => {
    // Either both files are edited or none
    expect(await readFile(join(dir, "other.ts"), "utf-8")).toBe(OTHER);
    expect(await readFile(join(dir, "project/main.ts"), "utf-8")).toBe(MAIN);
  });

  afterAll(async () => {
    await teardownLSP(setup);
    await rm(dir, { recursive: true, force: true });
  });

  const target = {
    relativePath: "main.ts",
    line: 1,
    textTarget: "shared",
  };

  it("should not be made by lsp_delete_symbol", async () => {
    const result = await createDeleteSymbolTool(setup.lspClient).execute({
      root: join(dir, "project"),
      ...target,
      removeReferences: true,
    });
    expect(result).toMatch(/Outside the project root: .*other\.ts/);
  });

  it("should not be made by lsp_rename_symbol", async () => {
    await expect(
      createRenameSymbolTool(setup.lspClient).execute({
        root: join(dir, "project"),
        ...target,
        newName: "renamed",
      }),
    ).rejects.toThrow(/Outside the project root: .*other\.ts/);
  });

  it("should not be made by lsp_format_document", async () => {
    const format = createFormatDocumentTool(setup.lspClient);
    for (const relativePath of [
      "../other.ts",
      join(dir, "other.ts"),
      "link.ts",
    ]) {
      await expect(
        format.execute({
          root: join(dir, "project"),
          relativePath,
          tabSize: 2,
          insertSpaces: true,
          trimTrailingWhitespace: true,
          insertFinalNewline: true,
          trimFinalNewlines: true,
          applyChanges: true,
        }),
      ).rejects.toThrow(`Outside the project root: ${relativePath}`);
    }
  });
});
