import {
  mkdir,
  mkdtemp,
  readdir,
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { toFileUri } from "../utils/uri.ts";
import { FileChanges } from "./fileChanges.ts";

vi.mock("node:fs/promises", { spy: true });

describe("FileChanges", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "file-changes-"));
    await mkdir(join(root, "src"));
    await mkdir(join(root, "node_modules"));
    await writeFile(join(root, "src/a.ts"), "a");
    await writeFile(join(root, "b.ts"), "b");
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("should report each change once", async () => {
    const changes = new FileChanges(root);
    expect(await changes.take()).toEqual([]);
    expect(await changes.take()).toEqual([]);

    await utimes(join(root, "src/a.ts"), 1, 1); // Same size
    await writeFile(join(root, "src/c.ts"), "c");
    await rm(join(root, "b.ts"));
    await writeFile(join(root, "node_modules/d.ts"), "d");
    const all = (await Promise.all([changes.take(), changes.take()])).flat();
    const uri = (path: string) => toFileUri(join(root, path));
    expect(all).toHaveLength(3);
    expect(all).toEqual(
      expect.arrayContaining([
        { uri: uri("src/a.ts"), type: 2 },
        { uri: uri("src/c.ts"), type: 1 },
        { uri: uri("b.ts"), type: 3 },
      ]),
    );
    expect(await changes.take()).toEqual([]);
  });

  it("should not take what it cannot read for deleted", async () => {
    const changes = new FileChanges(root);
    await changes.take();
    // The tests may run as root, who can read everything
    vi.mocked(readdir).mockRejectedValueOnce(
      Object.assign(new Error(), { code: "EACCES" }),
    );
    expect(await changes.take()).toEqual([]);
    expect(await changes.take()).toEqual([]);
  });

  it("should accept a directory that does not exist", async () => {
    const changes = new FileChanges(join(root, "none"));
    await changes.take();
    expect(await changes.take()).toEqual([]);
  });
});
