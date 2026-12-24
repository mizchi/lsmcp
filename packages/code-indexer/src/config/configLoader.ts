/**
 * Index configuration loader for .lsmcp/config.json
 */

import { existsSync, readFileSync } from "fs";
import { join } from "path";
import type { IndexConfig } from "./config.ts";
import { configSchema, describeIssues } from "../../../../src/config/schema.ts";
import { errorLog } from "../../../../src/utils/debugLog.ts";

/**
 * Load index configuration from .lsmcp/config.json
 * Returns IndexConfig with defaults merged. `active` is the configuration the
 * server was started with; its files and ignorePatterns apply when the file has none.
 * A field with an invalid value is reported and counts as not set.
 */
export function loadIndexConfig(
  rootPath: string,
  active?: Pick<IndexConfig, "files" | "ignorePatterns">,
): IndexConfig {
  const configPath = join(rootPath, ".lsmcp", "config.json");

  // Import default config
  const defaultConfig: IndexConfig = {
    files: active?.files ?? [], // Must be specified by preset or config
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
    ignorePatterns: active?.ignorePatterns ?? [
      "**/node_modules/**",
      "**/dist/**",
      "**/.git/**",
    ],
  };

  if (!existsSync(configPath)) {
    // Return defaults if no config file
    return defaultConfig;
  }

  try {
    const content = readFileSync(configPath, "utf-8");
    const userConfig = JSON.parse(content);

    const read = <K extends keyof IndexConfig>(key: K) => {
      if (userConfig[key] === undefined) {
        return undefined;
      }
      const result = configSchema.shape[key].safeParse(userConfig[key]);
      if (!result.success) {
        errorLog(
          `Ignored in ${configPath}: ${describeIssues(result.error, key)}`,
        );
      }
      return result.data as IndexConfig[K];
    };
    const files = read("files");

    // Merge user config with defaults
    return {
      // An empty list counts as not set
      files: files?.length ? files : defaultConfig.files,
      settings: {
        ...defaultConfig.settings,
        ...read("settings"),
      },
      symbolFilter: {
        ...defaultConfig.symbolFilter,
        ...read("symbolFilter"),
      },
      ignorePatterns: read("ignorePatterns") ?? defaultConfig.ignorePatterns,
    };
  } catch (error) {
    errorLog(
      `[loadIndexConfig] Failed to load config from ${configPath}:`,
      error,
    );
    // Return defaults on error
    return defaultConfig;
  }
}
