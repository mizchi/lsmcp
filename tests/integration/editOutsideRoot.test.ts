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
    await mkdir(join(dir, "project/sub"));
    await mkdir(join(dir, "elsewhere/sub"), { recursive: true });
    await symlink("../elsewhere/sub", join(dir, "project/linked"));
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

  const format = (root: string, relativePath: string) =>
    createFormatDocumentTool(setup.lspClient).execute({
      root,
      relativePath,
      tabSize: 2,
      insertSpaces: true,
      trimTrailingWhitespace: true,
      insertFinalNewline: true,
      trimFinalNewlines: true,
      applyChanges: true,
    });

  it("should not be made by lsp_format_document", async () => {
    for (const relativePath of [
      "../other.ts",
      join(dir, "other.ts"),
      "link.ts",
    ]) {
      await expect(format(join(dir, "project"), relativePath)).rejects.toThrow(
        `Outside the project root: ${relativePath}`,
      );
    }
  });

  it("should not be made by lsp_format_document outside the root it is given", async () => {
    await expect(
      format(join(dir, "project/sub"), "../main.ts"),
    ).rejects.toThrow("Outside the project root: ../main.ts");
  });

  it("should not be made by lsp_format_document through link/..", async () => {
    // The file system takes this for elsewhere/unformatted.ts
    const file = join(dir, "elsewhere/unformatted.ts");
    await writeFile(file, "const  a=1;\n");
    await expect(
      format(join(dir, "project"), `${dir}/project/linked/../unformatted.ts`),
    ).rejects.toThrow("ENOENT");
    expect(await readFile(file, "utf-8")).toBe("const  a=1;\n");
  });
});
