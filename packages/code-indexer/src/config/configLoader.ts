/**
 * Index configuration loader for .lsmcp/config.json
 */

import { existsSync, readFileSync } from "fs";
import { join } from "path";
import type { IndexConfig } from "./config.ts";
import { errorLog } from "../../../../src/utils/debugLog.ts";

/**
 * Load index configuration from .lsmcp/config.json
 * Returns IndexConfig with defaults merged. `active` is the configuration the
 * server was started with; its files and ignorePatterns apply when the file has none.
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

    // Merge user config with defaults
    return {
      // An empty list counts as not set
      files: userConfig.files?.length ? userConfig.files : defaultConfig.files,
      settings: {
        ...defaultConfig.settings,
        ...userConfig.settings,
      },
      symbolFilter: {
        ...defaultConfig.symbolFilter,
        ...userConfig.symbolFilter,
      },
      ignorePatterns: userConfig.ignorePatterns ?? defaultConfig.ignorePatterns,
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
