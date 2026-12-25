import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import type { Diagnostic } from "@internal/types";
import type { LSPClient } from "../core/client.ts";
import { waitForDiagnosticsWithRetry } from "./utils.ts";

const URI = "file:///a.ts";

/** A client whose server reports a diagnostic after `delay` ms */
function clientReportingAfter(
  delay: number,
  pull?: () => Promise<Diagnostic[]>,
) {
  const start = Date.now();
  const diagnostic = { message: "late" } as Diagnostic;
  return {
    languageId: "typescript",
    isDocumentOpen: () => false,
    getDocumentText: () => undefined,
    openDocument: () => {},
    updateDocument: () => {},
    getDiagnostics: () => (Date.now() - start >= delay ? [diagnostic] : []),
    pullDiagnostics: pull,
  } as unknown as LSPClient;
}

describe("waitForDiagnosticsWithRetry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The number of diagnostics found and the time it took */
  async function run(client: LSPClient, timeout?: number) {
    const start = Date.now();
    const result = waitForDiagnosticsWithRetry(client, URI, "", undefined, {
      timeout,
    }).then((found) => ({ found: found.length, time: Date.now() - start }));
    await vi.advanceTimersByTimeAsync(60_000);
    return result;
  }

  it("should wait as long as the timeout allows", async () => {
    expect(await run(clientReportingAfter(8000))).toMatchObject({ found: 0 });
    expect(await run(clientReportingAfter(8000), 10_000)).toMatchObject({
      found: 1,
    });
  });

  it("should stop at the timeout", async () => {
    const { found, time } = await run(clientReportingAfter(8000), 500);
    expect(found).toBe(0);
    expect(time).toBeLessThanOrEqual(550);
  });

  it("should stop at the timeout when a pull request hangs", async () => {
    const hanging = () => new Promise<Diagnostic[]>(() => {});
    const { time } = await run(clientReportingAfter(8000, hanging), 500);
    expect(time).toBeLessThanOrEqual(550);
  });
});
