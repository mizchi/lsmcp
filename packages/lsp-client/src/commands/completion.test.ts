import { describe, expect, it } from "vite-plus/test";
import {
  createCompletionCommand,
  filterCompletionItems,
} from "./completion.ts";

describe("createCompletionCommand", () => {
  const { processResponse } = createCompletionCommand();

  it("should accept no result, a list and a plain array", () => {
    const items = [{ label: "name" }];
    expect(processResponse(null)).toEqual([]);
    expect(processResponse([])).toEqual([]);
    expect(processResponse(items)).toEqual(items);
    expect(processResponse({ isIncomplete: false, items })).toEqual(items);
  });
});

describe("filterCompletionItems", () => {
  const items = [
    { label: "local" },
    { label: "readFile", detail: 'Auto import from "fs"' },
    { label: "readdir", labelDetails: { description: "import fs" } },
  ];

  it("should drop auto-imports unless they are asked for", () => {
    expect(filterCompletionItems(items, true)).toEqual(items);
    expect(filterCompletionItems(items, false)).toEqual([{ label: "local" }]);
  });
});
