import { describe, it, expect, beforeEach } from "vite-plus/test";
import { mkdtempSync, mkdirSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { writeFileSync } from "fs";
import { ConfigLoader } from "./loader.ts";

describe("ConfigLoader with Preset Language Features", () => {
  let tempDir: string;
  let loader: ConfigLoader;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "config-test-"));
    loader = new ConfigLoader(tempDir);
  });

  describe("Preset-based language features", () => {
    it("should enable TypeScript features for tsgo preset", async () => {
      const result = loader.loadFromPreset("tsgo");

      expect(result.preset).toBe("tsgo");
      expect(result.languageFeatures?.typescript?.enabled).toBe(true);
      expect(result.languageFeatures?.typescript?.indexNodeModules).toBe(true);
      expect(result.languageFeatures?.typescript?.maxFiles).toBe(5000);
    });

    it("should enable TypeScript features for typescript preset", async () => {
      const result = loader.loadFromPreset("typescript");

      expect(result.preset).toBe("typescript");
      expect(result.languageFeatures?.typescript?.enabled).toBe(true);
      expect(result.languageFeatures?.typescript?.indexNodeModules).toBe(true);
      expect(result.languageFeatures?.typescript?.maxFiles).toBe(5000);
    });

    it("should enable Rust features for rust-analyzer preset", async () => {
      const result = loader.loadFromPreset("rust-analyzer");

      expect(result.preset).toBe("rust-analyzer");
      expect(result.languageFeatures?.rust?.enabled).toBe(true);
      expect(result.languageFeatures?.rust?.indexCargo).toBe(true);
    });

    it("should not enable any language features for pyright preset", async () => {
      const result = loader.loadFromPreset("pyright");

      expect(result.preset).toBe("pyright");
      // pyright doesn't have default language features yet
      expect(result.languageFeatures?.python?.enabled).toBeUndefined();
    });

    it("should not enable any language features for gopls preset", async () => {
      const result = loader.loadFromPreset("gopls");

      expect(result.preset).toBe("gopls");
      // gopls doesn't have default language features yet
      expect(result.languageFeatures?.go?.enabled).toBeUndefined();
    });
  });

  describe("Config file with preset", () => {
    it("should apply preset language features from config file", async () => {
      const configPath = join(tempDir, ".lsmcp", "config.json");
      const config = {
        preset: "tsgo",
      };

      // Create directory and write config
      const configDir = join(tempDir, ".lsmcp");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(configPath, JSON.stringify(config, null, 2));

      const result = await loader.load({ configFile: ".lsmcp/config.json" });

      expect(result.preset).toBe("tsgo");
      expect(result.languageFeatures?.typescript?.enabled).toBe(true);
    });

    it("should allow overriding preset language features", async () => {
      const configPath = join(tempDir, ".lsmcp", "config.json");
      const config = {
        preset: "tsgo",
        languageFeatures: {
          typescript: {
            enabled: false, // Override preset default
          },
        },
      };

      // Create directory and write config
      const configDir = join(tempDir, ".lsmcp");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(configPath, JSON.stringify(config, null, 2));

      const result = await loader.load({ configFile: ".lsmcp/config.json" });

      expect(result.preset).toBe("tsgo");
      // User override should take precedence
      expect(result.languageFeatures?.typescript?.enabled).toBe(false);
    });

    it("should allow partial override of preset language features", async () => {
      const configPath = join(tempDir, ".lsmcp", "config.json");
      const config = {
        preset: "tsgo",
        languageFeatures: {
          typescript: {
            maxFiles: 2000, // Override only maxFiles
          },
        },
      };

      // Create directory and write config
      const configDir = join(tempDir, ".lsmcp");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(configPath, JSON.stringify(config, null, 2));

      const result = await loader.load({ configFile: ".lsmcp/config.json" });

      expect(result.preset).toBe("tsgo");
      // maxFiles should be overridden, but enabled should still be true from preset
      expect(result.languageFeatures?.typescript?.enabled).toBe(true);
      expect(result.languageFeatures?.typescript?.maxFiles).toBe(2000);
      expect(result.languageFeatures?.typescript?.indexNodeModules).toBe(true);
    });
  });

  describe("Direct preset loading", () => {
    it("should load preset with language features directly", async () => {
      const result = loader.loadFromPreset("tsgo");
      const tsgoPreset = result;

      expect(tsgoPreset).toBeDefined();
      expect(tsgoPreset?.languageFeatures?.typescript?.enabled).toBe(true);
      expect(tsgoPreset?.languageFeatures?.typescript?.indexNodeModules).toBe(
        true,
      );
      expect(tsgoPreset?.languageFeatures?.typescript?.maxFiles).toBe(5000);
    });

    it("should load rust-analyzer preset with Rust features", async () => {
      const result = loader.loadFromPreset("rust-analyzer");
      const rustPreset = result;

      expect(rustPreset).toBeDefined();
      expect(rustPreset?.languageFeatures?.rust?.enabled).toBe(true);
      expect(rustPreset?.languageFeatures?.rust?.indexCargo).toBe(true);
    });
  });

  describe("Preset loading and merging", () => {
    it("should correctly merge preset configuration with user config", async () => {
      const configPath = join(tempDir, ".lsmcp", "config.json");
      const config = {
        preset: "tsgo",
        settings: {
          indexConcurrency: 10, // Override default
        },
        symbolFilter: {
          excludeKinds: ["Variable"], // Override default array
        },
      };

      const configDir = join(tempDir, ".lsmcp");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(configPath, JSON.stringify(config, null, 2));

      const result = await loader.load({ configFile: ".lsmcp/config.json" });

      expect(result.preset).toBe("tsgo");
      expect(result.settings?.indexConcurrency).toBe(10);
      expect(result.symbolFilter?.excludeKinds).toEqual(["Variable"]);
      // Other defaults should remain
      expect(result.ignorePatterns).toEqual([
        "**/node_modules/**",
        "**/dist/**",
        "**/.git/**",
      ]);
    });

    it("should handle preset files patterns correctly", async () => {
      const result = loader.loadFromPreset("rust-analyzer");

      expect(result.files).toEqual(["**/*.rs"]);
      expect(result.preset).toBe("rust-analyzer");
    });
  });

  describe(".lsmcp/config.json file loading", () => {
    it("should load configuration from .lsmcp/config.json", async () => {
      const configPath = join(tempDir, ".lsmcp", "config.json");
      const config = {
        files: ["**/*.py"],
        settings: {
          indexConcurrency: 8,
        },
        ignorePatterns: ["**/venv/**", "**/dist/**"],
      };

      const configDir = join(tempDir, ".lsmcp");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(configPath, JSON.stringify(config, null, 2));

      const result = await loader.load({ configFile: ".lsmcp/config.json" });

      expect(result.files).toEqual(["**/*.py"]);
      expect(result.settings?.indexConcurrency).toBe(8);
      expect(result.ignorePatterns).toEqual(["**/venv/**", "**/dist/**"]);
    });

    it("should throw error for invalid JSON in config file", async () => {
      const configPath = join(tempDir, ".lsmcp", "config.json");
      const configDir = join(tempDir, ".lsmcp");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(configPath, "{ invalid json }");

      await expect(
        loader.load({ configFile: ".lsmcp/config.json" }),
      ).rejects.toThrow("Invalid JSON in config file");
    });
  });

  describe("unsupported tools", () => {
    it("should preserve unsupported array from config file", async () => {
      const configPath = join(tempDir, ".lsmcp", "config.json");
      const config = {
        preset: "typescript",
        unsupported: ["hover", "references", "documentSymbol"],
      };

      const configDir = join(tempDir, ".lsmcp");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(configPath, JSON.stringify(config, null, 2));

      const result = await loader.load({ configFile: ".lsmcp/config.json" });

      expect(result.unsupported).toEqual([
        "hover",
        "references",
        "documentSymbol",
      ]);
    });

    it("should handle unsupported field from preset configuration", async () => {
      const result = loader.loadFromPreset("typescript");

      // Check that unsupported field is properly handled from preset
      expect(result.unsupported).toBeDefined();
    });

    it("should merge unsupported arrays when both preset and user config specify them", async () => {
      const configPath = join(tempDir, ".lsmcp", "config.json");
      const config = {
        preset: "tsgo",
        unsupported: ["completion"],
      };

      const configDir = join(tempDir, ".lsmcp");
      mkdirSync(configDir, { recursive: true });
      writeFileSync(configPath, JSON.stringify(config, null, 2));

      const result = await loader.load({ configFile: ".lsmcp/config.json" });

      expect(result.unsupported).toEqual(["completion"]);
    });
  });

  describe("Configuration validation and error handling", () => {
    it("should ignore options that no longer exist", async () => {
      mkdirSync(join(tempDir, ".lsmcp"), { recursive: true });
      writeFileSync(
        join(tempDir, ".lsmcp", "config.json"),
        JSON.stringify({
          preset: "typescript",
          settings: { autoIndex: true, enableWatchers: true, memoryLimit: 1 },
          experiments: { memory: true },
        }),
      );

      const result = await loader.load({ configFile: ".lsmcp/config.json" });

      expect(result.settings).toEqual({ indexConcurrency: 5 });
      expect(result).not.toHaveProperty("experiments");
    });

    it.each([
      [{ ignorePatterns: "dist/**" }, /^ignorePatterns: .*expected array/],
      [{ files: [1] }, /^files\.0: .*expected string/],
      [{ symbolFilter: "x" }, /^symbolFilter: .*expected object/],
      [{ settings: ["x"] }, /^settings: .*expected object/],
    ])("should name the invalid field of %j", async (config, message) => {
      await expect(
        loader.load({ config: { preset: "typescript", ...config } as any }),
      ).rejects.toThrow(message);
    });

    it("should validate configuration against schema", async () => {
      const result = loader.loadFromPreset("typescript");

      expect(result).toBeDefined();
      expect(result.files).toBeDefined();
      expect(result.settings).toBeDefined();
    });
  });
});
