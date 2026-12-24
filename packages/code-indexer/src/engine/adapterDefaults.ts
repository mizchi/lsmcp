import { globalPresetRegistry } from "../../../../src/config/loader.ts";

/**
 * Get the file patterns of a preset, none when there is no such preset
 */
export function getAdapterDefaultFiles(adapterId: string): string[] {
  return globalPresetRegistry.get(adapterId)?.files ?? [];
}
