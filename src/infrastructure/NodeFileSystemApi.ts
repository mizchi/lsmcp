import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { FileSystemApi } from "@internal/types";

export const nodeFileSystemApi: FileSystemApi = {
  readFile: (path) => readFile(path, "utf-8"),
  async writeFile(path, data) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  },
  exists: async (path) => existsSync(path),
};
