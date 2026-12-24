/**
 * Centralized configuration loader for lsmcp
 * Handles loading configuration from multiple sources with proper priority
 */

import { existsSync, readFileSync } from "fs";
import { join, isAbsolute } from "path";
import type { LSMCPConfig, ExtendedLSMCPConfig, Preset } from "./schema.ts";
import { validateConfig } from "./schema.ts";
import { registerBuiltinAdapters } from "./presets.ts";

/**
 * Default base configuration
 */
const DEFAULT_BASE_CONFIG: LSMCPConfig = {
  // No default preset - must be specified explicitly
  files: [], // No default files - must be specified by preset or config
  settings: {
    indexConcurrency: 5,
  },
  symbolFilter: {
    excludeKinds: [
      "Variable",
      "Constant",
      "String",
      "Number",
      "Boolean",
      "Array",
      "Object",
      "Key",
      "Null",
    ],
    excludePatterns: ["callback", "temp", "tmp", "_", "^[a-z]$"],
    includeOnlyTopLevel: false,
  },
  ignorePatterns: ["**/node_modules/**", "**/dist/**", "**/.git/**"],
};

/** Merge two objects. Anything else is kept, for the validation to report. */
function mergeObjects<T>(base: T | undefined, override: T): T {
  return typeof override === "object" && !Array.isArray(override)
    ? { ...base, ...override }
    : override;
}

/**
 * Merge configurations with deep merging for nested objects
 */
function mergeConfigs(
  base: Partial<LSMCPConfig>,
  override: Partial<LSMCPConfig>,
): LSMCPConfig {
  const result = { ...base } as LSMCPConfig;

  // Simple fields
  if (override.preset !== undefined) {
    result.preset = override.preset;
  }

  // Deep merge settings
  if (override.settings) {
    result.settings = mergeObjects(base.settings, override.settings);
  }

  // Deep merge symbolFilter
  if (override.symbolFilter) {
    result.symbolFilter = mergeObjects(
      base.symbolFilter,
      override.symbolFilter,
    );
  }

  // Override arrays completely (don't merge)
  if (override.files !== undefined) {
    result.files = override.files;
  }
  if (override.ignorePatterns !== undefined) {
    result.ignorePatterns = override.ignorePatterns;
  }

  return result;
}

/**
 * Configuration sources in priority order
 */
export interface ConfigSources {
  /** Preset name (e.g., "tsgo", "typescript") */
  preset?: string;
  /** Path to config.json file */
  configFile?: string;
  /** Direct configuration object */
  config?: Partial<ExtendedLSMCPConfig>;
}

// Re-export ExtendedLSMCPConfig from schema
export type { ExtendedLSMCPConfig } from "./schema.ts";

/**
 * Registry for preset adapters
 */
export class PresetRegistry {
  private presets = new Map<string, Preset>();

  register(preset: Preset): void {
    this.presets.set(preset.presetId, preset);
  }

  get(id: string): Preset | undefined {
    return this.presets.get(id);
  }

  list(): Preset[] {
    return Array.from(this.presets.values());
  }
}

// Global preset registry
export const globalPresetRegistry = new PresetRegistry();

// Register default presets
registerBuiltinAdapters(globalPresetRegistry);

/** What a preset contributes to a configuration */
function presetConfig(preset: Preset): Partial<ExtendedLSMCPConfig> {
  return {
    id: preset.presetId,
    name: preset.name || preset.presetId,
    bin: preset.bin,
    args: preset.args || [],
    binFindStrategy: preset.binFindStrategy,
    baseLanguage: preset.baseLanguage,
    initializationOptions: preset.initializationOptions,
    serverCharacteristics: preset.serverCharacteristics,
    unsupported: preset.unsupported,
    languageFeatures: preset.languageFeatures as
      | Record<string, any>
      | undefined,
    files: preset.files,
  };
}

/**
 * Configuration loader class
 */
export class ConfigLoader {
  constructor(private rootPath: string) {}

  /**
   * Load the configuration of the first given source: an object, a file, or a
   * preset
   */
  async load(sources: ConfigSources): Promise<ExtendedLSMCPConfig> {
    if (sources.config) {
      return validateConfig(this.mergeWithDefaults(sources.config));
    }
    if (sources.configFile) {
      return this.loadFromFile(sources.configFile);
    }
    if (sources.preset) {
      return this.loadFromPreset(sources.preset);
    }
    throw new Error("No configuration source given");
  }

  private loadFromFile(filePath: string): ExtendedLSMCPConfig {
    const absolutePath = isAbsolute(filePath)
      ? filePath
      : join(this.rootPath, filePath);

    if (!existsSync(absolutePath)) {
      throw new Error(`Configuration file not found: ${absolutePath}`);
    }

    let parsed: Partial<ExtendedLSMCPConfig>;
    try {
      parsed = JSON.parse(readFileSync(absolutePath, "utf-8"));
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new Error(
          `Invalid JSON in config file ${absolutePath}: ${error.message}`,
        );
      }
      throw error;
    }

    const preset = parsed.preset && globalPresetRegistry.get(parsed.preset);
    let config = parsed;
    if (preset) {
      const base = presetConfig(preset);
      config = { ...base, ...parsed };
      // The user's bin takes precedence over the preset's binFindStrategy
      if (parsed.bin) {
        config.binFindStrategy = undefined;
      }
      if (base.languageFeatures && parsed.languageFeatures) {
        config.languageFeatures = this.mergeConfigObjects(
          base.languageFeatures,
          parsed.languageFeatures,
        );
      }
    }

    const merged = this.mergeWithDefaults(config);
    // Validation drops the fields that only a preset or the runtime knows
    return {
      ...validateConfig(merged),
      id: merged.id,
      name: merged.name,
      description: merged.description,
      bin: merged.bin,
      args: merged.args,
      binFindStrategy: merged.binFindStrategy,
      baseLanguage: merged.baseLanguage,
      initializationOptions: merged.initializationOptions,
      serverCharacteristics: merged.serverCharacteristics,
      unsupported: merged.unsupported,
      languageFeatures: merged.languageFeatures,
    };
  }

  /**
   * Load configuration from a preset
   */
  loadFromPreset(presetName: string): ExtendedLSMCPConfig {
    const preset = globalPresetRegistry.get(presetName);
    if (!preset) {
      const available = globalPresetRegistry
        .list()
        .map((p) => p.presetId)
        .join(", ");
      throw new Error(
        `Unknown preset: ${presetName}. Available presets: ${available}`,
      );
    }
    return this.mergeWithDefaults({
      preset: presetName,
      ...presetConfig(preset),
    });
  }

  /**
   * Merge configuration with defaults
   */
  private mergeWithDefaults(
    config: Partial<ExtendedLSMCPConfig>,
  ): ExtendedLSMCPConfig {
    // Preserve extended fields that are not in DEFAULT_BASE_CONFIG
    const extendedFields: Partial<ExtendedLSMCPConfig> = {};
    const extendedKeys = [
      "id",
      "name",
      "description",
      "bin",
      "args",
      "binFindStrategy",
      "baseLanguage",
      "initializationOptions",
      "serverCharacteristics",
      "unsupported",
      "languageFeatures",
    ] as const;

    for (const key of extendedKeys) {
      if (config[key] !== undefined) {
        (extendedFields as any)[key] = config[key];
      }
    }

    // Merge defaults with config, then add back extended fields
    const merged = mergeConfigs(DEFAULT_BASE_CONFIG, config);
    const result = { ...merged, ...extendedFields } as ExtendedLSMCPConfig;

    return result;
  }

  /**
   * Deep merge two configurations
   */
  private mergeConfigObjects<T extends Record<string, unknown>>(
    base: T,
    override: Partial<T>,
  ): T {
    const result = { ...base } as T;

    for (const key in override) {
      const overrideValue = override[key];
      if (overrideValue === undefined) {
        continue;
      }

      if (overrideValue === null) {
        (result as Record<string, unknown>)[key] = null;
        continue;
      }

      if (typeof overrideValue === "object" && !Array.isArray(overrideValue)) {
        const baseValue = base[key];
        (result as Record<string, unknown>)[key] = this.mergeConfigObjects(
          (baseValue || {}) as Record<string, unknown>,
          overrideValue as Record<string, unknown>,
        );
      } else {
        (result as Record<string, unknown>)[key] = overrideValue;
      }
    }

    return result;
  }
}
