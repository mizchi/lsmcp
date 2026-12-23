import type { CompletionItem } from "@internal/types";
import type {
  CompletionParams,
  CompletionResult,
  LSPCommand,
} from "./types.ts";
import { isCompletionList } from "./types.ts";

export function createCompletionCommand(): LSPCommand<
  CompletionParams,
  CompletionItem[]
> {
  return {
    method: "textDocument/completion",

    buildParams(input: CompletionParams) {
      return {
        textDocument: { uri: input.uri },
        position: input.position,
      };
    },

    processResponse(response: CompletionResult): CompletionItem[] {
      if (!response) {
        return [];
      }

      // Handle CompletionList
      if (isCompletionList(response)) {
        return response.items;
      }

      // Handle CompletionItem[]
      if (Array.isArray(response)) {
        return response;
      }

      return [];
    },
  };
}

/** `items` without auto-imports, unless `includeAutoImport` */
export function filterCompletionItems(
  items: CompletionItem[],
  includeAutoImport: boolean,
): CompletionItem[] {
  return includeAutoImport
    ? items
    : items.filter((item) => !isAutoImportItem(item));
}

function isAutoImportItem(item: CompletionItem): boolean {
  // Check if the completion item is an auto-import suggestion
  return (
    item.detail?.includes("Auto import") ||
    item.labelDetails?.description?.includes("import") ||
    false
  );
}
