import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");

describe("--files without a language server", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "lsmcp-files-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("should be an error, with nothing on the stdout of the MCP server", () => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [LSMCP, "--files", "**/*.ts"],
      { cwd: root, encoding: "utf-8", input: "" },
    );
    expect(stderr).toContain("Cannot tell which language server to use");
    expect(stderr).toContain("- tsgo:");
    expect(stdout).toBe("");
    expect(status).toBe(1);
  });
});
