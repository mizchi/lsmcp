import { globalPresetRegistry } from "../../../../src/config/loader.ts";
import { registerBuiltinAdapters } from "../../../../src/config/presets.ts";

// Ensure built-in adapters are registered
registerBuiltinAdapters(globalPresetRegistry);

/**
 * Get default patterns for an adapter
 */
export function getAdapterDefaultPattern(adapterId: string): string {
  const preset = globalPresetRegistry.get(adapterId);

  // Return empty string if adapter not found - caller should handle this
  if (!preset || !preset.files) {
    return "";
  }

  return preset.files.join(",");
}
