import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadIndexConfig } from "./configLoader.ts";

describe("loadIndexConfig", () => {
  let root: string;
  const active = { files: ["src/**/*.ts"], ignorePatterns: ["out/**"] };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "lsmcp-config-"));
    mkdirSync(join(root, ".lsmcp"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  function load(config: unknown) {
    writeFileSync(join(root, ".lsmcp/config.json"), JSON.stringify(config));
    return loadIndexConfig(root, active);
  }

  it("should read the fields that are set", () => {
    const defaults = load({});
    expect(defaults).toMatchObject(active);
    expect(
      load({
        files: ["a.ts"],
        ignorePatterns: [],
        settings: { indexConcurrency: 2 },
        symbolFilter: { excludeKinds: ["Class"] },
      }),
    ).toEqual({
      files: ["a.ts"],
      ignorePatterns: [],
      settings: { indexConcurrency: 2 },
      symbolFilter: { ...defaults.symbolFilter, excludeKinds: ["Class"] },
    });
  });

  it.each([
    [{ files: "**/*.ts" }, "files: "],
    [{ files: [1] }, "files.0: "],
    [{ ignorePatterns: "dist/**" }, "ignorePatterns: "],
    [{ ignorePatterns: null }, "ignorePatterns: "],
    [{ settings: { indexConcurrency: 0 } }, "settings.indexConcurrency: "],
    [{ symbolFilter: "x" }, "symbolFilter: "],
    [{ symbolFilter: { excludeKinds: "A" } }, "symbolFilter.excludeKinds: "],
  ])("should report and ignore %j", (config, field) => {
    const defaults = load({});
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(load(config)).toEqual(defaults);
    expect(log.mock.calls.flat().join(" ")).toContain(`config.json: ${field}`);
  });
});
