import { EventEmitter } from "events";
import { describe, expect, it } from "vite-plus/test";
import { DiagnosticsManager } from "./diagnostics.ts";

describe("DiagnosticsManager", () => {
  it("returns pushed diagnostics that arrived while nobody was waiting", () => {
    const emitter = new EventEmitter();
    const manager = new DiagnosticsManager(emitter);
    const uri = "file:///a.ts";
    const range = {
      start: { line: 0, character: 0 },
      end: { line: 0, character: 1 },
    };

    emitter.emit("diagnostics", {
      uri,
      diagnostics: [{ range, message: "x" }],
    });
    expect(manager.getDiagnostics(uri)).toEqual([{ range, message: "x" }]);

    emitter.emit("diagnostics", { uri, diagnostics: [] });
    expect(manager.getDiagnostics(uri)).toEqual([]);
  });
});
