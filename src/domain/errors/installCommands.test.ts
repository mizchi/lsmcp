import { expect, it } from "vite-plus/test";
import { globalPresetRegistry } from "../../config/loader.ts";
import { getInstallCommand } from "./installCommands.ts";

it("should know how to install the server of every built-in preset", () => {
  const unknown = globalPresetRegistry
    .list()
    .map((preset) => preset.presetId)
    .filter((id) => !getInstallCommand(id));
  expect(unknown).toEqual([]);
});
