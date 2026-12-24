import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");

describe("a language server that is not installed", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-missing-"));
    await mkdir(join(root, ".lsmcp"));
    await writeFile(
      join(root, ".lsmcp/config.json"),
      JSON.stringify({ preset: "gopls" }),
    );
    await writeFile(join(root, "main.go"), "package main\n");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it.each([
    ["the server", ["-p", "gopls"], "Command not found: gopls"],
    ["index", ["index"], "Command not found: gopls"],
    ["doctor", ["doctor", "-p", "gopls"], "gopls is not installed"],
  ])(
    "should be reported by %s with the install command",
    (_, args, message) => {
      const { status, stdout, stderr } = spawnSync(
        process.execPath,
        [LSMCP, ...args],
        // Nothing is found on this PATH
        { cwd: root, encoding: "utf-8", env: { ...process.env, PATH: root } },
      );
      expect(status).toBe(1);
      expect(stdout + stderr).toContain(message);
      expect(stdout + stderr).toContain(
        "go install golang.org/x/tools/gopls@latest",
      );
    },
  );
});
