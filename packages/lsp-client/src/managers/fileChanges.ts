import { readdir, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { toFileUri } from "../utils/uri.ts";

/** The FileChangeType of the protocol */
const CREATED = 1;
const CHANGED = 2;
const DELETED = 3;

export interface FileEvent {
  uri: string;
  type: number;
}

/** Directories with a lot of files that no one edits, besides hidden ones */
const SKIPPED = new Set(["node_modules", "__pycache__", "target", "venv"]);

/** Whether a file or directory is gone, not only unreadable */
function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" || code === "ENOTDIR";
}

/**
 * The time and size of each file below `directory`, by its path. What cannot
 * be read keeps its state in `old`.
 */
async function readStates(
  directory: string,
  old: Map<string, string>,
  states = new Map<string, string>(),
): Promise<Map<string, string>> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    (error) => {
      if (!isMissing(error)) {
        for (const [path, state] of old) {
          if (path.startsWith(join(directory, sep))) {
            states.set(path, state);
          }
        }
      }
      return [];
    },
  );
  await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith(".") && !SKIPPED.has(entry.name)) {
          await readStates(path, old, states);
        }
      } else if (entry.isFile()) {
        const state = await stat(path).then(
          (info) => `${info.mtimeMs} ${info.size}`,
          (error) => (isMissing(error) ? undefined : old.get(path)),
        );
        if (state !== undefined) {
          states.set(path, state);
        }
      }
    }),
  );
  return states;
}

/**
 * Finds the files below a directory that were created, changed or deleted.
 * Language servers keep what they read from a file, and many only read it again
 * when the client tells them that it changed.
 */
export class FileChanges {
  private rootPath: string;
  private states: Promise<Map<string, string>> | undefined;

  constructor(rootPath: string) {
    this.rootPath = rootPath;
  }

  /** The changes since the last call; none for the first one */
  async take(): Promise<FileEvent[]> {
    const before = this.states;
    // Calls at the same time wait for each other
    const current = Promise.resolve(before).then((states) =>
      readStates(this.rootPath, states ?? new Map()),
    );
    this.states = current;
    const [old, now] = await Promise.all([before, current]);
    if (!old) {
      return [];
    }
    const events: FileEvent[] = [];
    for (const [path, state] of now) {
      if (old.get(path) !== state) {
        const type = old.has(path) ? CHANGED : CREATED;
        events.push({ uri: toFileUri(path), type });
      }
    }
    for (const path of old.keys()) {
      if (!now.has(path)) {
        events.push({ uri: toFileUri(path), type: DELETED });
      }
    }
    return events;
  }
}
