import { EventEmitter } from "events";
import type { ChildProcess } from "child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { pathToFileURL } from "url";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { createLSPClient } from "./client.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lsmcp-client-"));
  mkdirSync(join(dir, "project"));
  mkdirSync(join(dir, "project-other"));
});
afterEach(() => rmSync(dir, { recursive: true }));

function file(path: string): string {
  writeFileSync(join(dir, path), "old");
  return join(dir, path);
}

const replaceAll = {
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } },
  newText: "new",
};

/** Let a server ask a client rooted at `rootPath` to edit `files` (paths or URIs) */
async function serverEdits(
  files: Array<string | URL>,
  rootPath = join(dir, "project"),
) {
  const stdout = new EventEmitter();
  let answer: (result: unknown) => void;
  const answered = new Promise<unknown>((resolve) => {
    answer = resolve;
  });
  const process = Object.assign(new EventEmitter(), {
    stdin: Object.assign(new EventEmitter(), {
      write(frame: string) {
        const message = JSON.parse(frame.slice(frame.indexOf("{")));
        if (message.id === "edit") answer(message.result);
        return true;
      },
    }),
    stdout,
    stderr: new EventEmitter(),
    killed: false,
    kill: () => true,
  });
  const client = createLSPClient({
    process: process as unknown as ChildProcess,
    rootPath,
    languageId: "typescript",
  });
  const started = client.start().catch(() => {});
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: "edit",
    method: "workspace/applyEdit",
    params: {
      edit: {
        changes: Object.fromEntries(
          files.map((file) => [String(file), [replaceAll]]),
        ),
      },
    },
  });
  stdout.emit(
    "data",
    Buffer.from(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`),
  );
  const result = await answered;
  process.emit("exit", 0);
  await started;
  return result;
}

describe("workspace/applyEdit from the server", () => {
  it("edits files inside the project root", async () => {
    const inside = file("project/a.ts");
    expect(await serverEdits([pathToFileURL(inside)])).toEqual({
      applied: true,
    });
    expect(readFileSync(inside, "utf-8")).toBe("new");
  });

  it("applies nothing when one of the files is outside the root", async () => {
    const inside = file("project/a.ts");
    const outside = file("project-other/b.ts");
    expect(
      await serverEdits([pathToFileURL(inside), pathToFileURL(outside)]),
    ).toEqual({
      applied: false,
      failureReason: `Outside the project root: ${pathToFileURL(outside)}`,
    });
    expect(readFileSync(inside, "utf-8")).toBe("old");
    expect(readFileSync(outside, "utf-8")).toBe("old");
  });

  it.skipIf(process.platform === "win32")(
    "does not follow a link out of the root",
    async () => {
      const outside = file("project-other/b.ts");
      symlinkSync(join(dir, "project-other"), join(dir, "project/link"));
      expect(
        await serverEdits([pathToFileURL(join(dir, "project/link/b.ts"))]),
      ).toMatchObject({ applied: false });
      expect(readFileSync(outside, "utf-8")).toBe("old");
    },
  );

  it("rejects raw paths, whose .. may be resolved after a link", async () => {
    const victim = file("victim.ts");
    file("project/victim.ts");
    symlinkSync(
      join(dir, "project-other"),
      join(dir, "project/link"),
      "junction",
    );
    expect(
      await serverEdits([`${dir}/project/link/../victim.ts`]),
    ).toMatchObject({ applied: false });
    expect(readFileSync(victim, "utf-8")).toBe("old");
  });

  it.skipIf(process.platform === "win32")(
    "accepts real paths when the root itself is a link",
    async () => {
      const inside = file("project/a.ts");
      symlinkSync(join(dir, "project"), join(dir, "root-link"));
      expect(
        await serverEdits([pathToFileURL(inside)], join(dir, "root-link")),
      ).toEqual({
        applied: true,
      });
    },
  );
});

describe("openDocument", () => {
  it("drops the diagnostics of another text", async () => {
    const stdout = new EventEmitter();
    const client = createLSPClient({
      process: Object.assign(new EventEmitter(), {
        stdin: Object.assign(new EventEmitter(), { write: () => true }),
        stdout,
        stderr: new EventEmitter(),
        killed: false,
        kill: () => true,
      }) as unknown as ChildProcess,
      rootPath: dir,
      languageId: "typescript",
    });
    void client.start().catch(() => {});
    const uri = "file:///a.ts";
    client.openDocument(uri, "old");
    const body = JSON.stringify({
      jsonrpc: "2.0",
      method: "textDocument/publishDiagnostics",
      params: {
        uri,
        diagnostics: [{ message: "wrong", range: replaceAll.range }],
      },
    });
    stdout.emit("data", Buffer.from(`Content-Length: ${body.length}\r\n\r\n`));
    stdout.emit("data", Buffer.from(body));
    client.openDocument(uri, "old");
    expect(client.getDiagnostics(uri)).toHaveLength(1);
    client.openDocument(uri, "new");
    expect(client.getDiagnostics(uri)).toEqual([]);
  });
});
