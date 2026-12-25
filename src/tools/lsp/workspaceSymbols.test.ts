import type { LSPClient } from "@internal/lsp-client";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { findProjectFiles } from "./rename.ts";
import { createWorkspaceSymbolsTool } from "./workspaceSymbols.ts";

const RANGE = {
  start: { line: 0, character: 0 },
  end: { line: 0, character: 1 },
};

describe("files of a workspace symbol search", () => {
  let base: string;
  let root: string;

  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), "lsmcp-workspace-symbols-"));
    root = join(base, "root");
    for (const [path, content] of Object.entries({
      "outside/secret.ts": "export const secret = 1;\n",
      "root/a/tsconfig.json": "{}",
      "root/a/index.ts": "export const a = 1;\n",
      "root/b/tsconfig.json": "{}",
      "root/b/index.ts": "export const b = 1;\n",
    })) {
      await mkdir(dirname(join(base, path)), { recursive: true });
      await writeFile(join(base, path), content);
    }
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  /** Finds one symbol per open file, named after its directory */
  function createClient(rootPath: string, onSearch?: () => Promise<void>) {
    const opened: string[] = [];
    let current: string | undefined;
    const client = {
      rootPath,
      getServerCapabilities: () => ({ workspaceSymbolProvider: true }),
      openDocument: (uri: string) => {
        current = uri;
        opened.push(fileURLToPath(uri));
      },
      closeDocument: () => {
        current = undefined;
      },
      getWorkspaceSymbols: async () => {
        if (!current) {
          throw new Error("No Project.");
        }
        await onSearch?.();
        const name = `in_${basename(dirname(fileURLToPath(current)))}`;
        return [{ name, kind: 13, location: { uri: current, range: RANGE } }];
      },
    } as unknown as LSPClient;
    return { client, opened };
  }

  const linkOutside = async () => {
    await symlink(join(base, "outside"), join(root, "0-directory"));
    await symlink(join(base, "outside/secret.ts"), join(root, "0-file.ts"));
  };

  it("should not follow links", async () => {
    await linkOutside();
    await symlink("nowhere", join(root, "0-broken"));
    await symlink("..", join(root, "a/loop"));
    await symlink("..", join(root, "b/loop"));
    expect(findProjectFiles(root).sort()).toEqual([
      join(root, "a/index.ts"),
      join(root, "b/index.ts"),
    ]);
  });

  it("should not open files outside the root of the client", async () => {
    await linkOutside();
    const { client, opened } = createClient(root);
    const text = await createWorkspaceSymbolsTool(client).execute({
      query: "in",
      root: join(base, "outside"),
    });
    expect(text).toContain("Found 2 symbol(s)");
    expect(opened.sort()).toEqual([
      join(root, "a/index.ts"),
      join(root, "b/index.ts"),
    ]);
  });

  it("should search a root that is a link", async () => {
    await symlink(root, join(base, "link"));
    const { client } = createClient(join(base, "link"));
    expect(
      await createWorkspaceSymbolsTool(client).execute({ query: "in" }),
    ).toContain("Found 2 symbol(s)");
  });

  it("should keep the symbols when a file of another project is unreadable", async () => {
    const { client } = createClient(root, () =>
      rm(join(root, "b/index.ts"), { force: true }),
    );
    const text = await createWorkspaceSymbolsTool(client).execute({
      query: "in",
    });
    expect(text).toContain("in_a");
    expect(text).toContain(
      `Project not searched, cannot read ${join(root, "b/index.ts")}`,
    );
  });
});
