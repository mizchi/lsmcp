import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { spawn } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LSMCP = join(import.meta.dirname, "../../dist/lsmcp.js");

/** Writes the initialize parameters it gets to `initialize.json` and exits */
const FAKE_SERVER = `
let input = "";
process.stdin.on("data", (chunk) => {
  input += chunk;
  const start = input.indexOf("{");
  try {
    const { params } = JSON.parse(input.slice(start));
    require("fs").writeFileSync("initialize.json", JSON.stringify(params));
    process.exit(1);
  } catch {}
});
`;

describe("configured options", () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "lsmcp-options-")));
    await mkdir(join(root, ".lsmcp"));
    await writeFile(join(root, "server.cjs"), FAKE_SERVER);
    await writeFile(join(root, "a.ts"), "export const a = 1;\n");
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  /** Runs lsmcp until it exits; answers its questions with `input` */
  function lsmcp(args: string[], input = ""): Promise<void> {
    const child = spawn(process.execPath, [LSMCP, ...args], { cwd: root });
    child.stdin.end(input);
    child.stdout.resume();
    child.stderr.resume();
    return new Promise((resolve) => child.on("close", () => resolve()));
  }

  const readJson = async (path: string) =>
    JSON.parse(await readFile(join(root, path), "utf-8"));

  const writeConfig = (config: object) =>
    writeFile(join(root, ".lsmcp/config.json"), JSON.stringify(config));

  const fakeServer = { bin: process.execPath, args: ["server.cjs"] };

  it("should keep the config file with --initializationOptions", async () => {
    await writeConfig({ ...fakeServer, files: ["*.ts"] });
    await lsmcp(["--initializationOptions", '{"from":"cli"}']);
    expect((await readJson("initialize.json")).initializationOptions).toEqual({
      from: "cli",
    });
  });

  it("should start the configured server for index", async () => {
    await writeConfig({
      ...fakeServer,
      preset: "typescript",
      initializationOptions: { from: "config" },
    });
    await lsmcp(["index"]);
    expect((await readJson("initialize.json")).initializationOptions).toEqual({
      from: "config",
    });
  });

  it("should start a server without a preset for index", async () => {
    await writeConfig({ ...fakeServer, files: ["*.ts"] });
    await lsmcp(["index"]);
    expect(await readJson("initialize.json")).toHaveProperty("capabilities");
  });

  it("should write a config with the server fields at the top level", async () => {
    await rm(join(root, "a.ts"));
    await lsmcp(["init"], "y\n");
    const config = await readJson(".lsmcp/config.json");
    expect(config).toMatchObject({
      bin: "your-language-server",
      args: ["--stdio"],
    });
    expect(config).not.toHaveProperty("adapter");
  });

  it("should not write index patterns that nothing reads", async () => {
    await lsmcp(["init", "-p", "pyright"]);
    expect(await readJson(".lsmcp/config.json")).toEqual({ preset: "pyright" });
  });
});
