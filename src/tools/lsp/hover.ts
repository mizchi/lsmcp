import { z } from "zod";
import { err, ok, type Result } from "neverthrow";
import {
  findSymbolPosition,
  getLanguageIdFromPath,
  loadFileContext,
  resolveLineParameter,
  withLSPOperation,
} from "@internal/lsp-client";
import { createLSPTool } from "./toolFactory.ts";
import type { LSPClient } from "@internal/lsp-client";

const schema = z.object({
  root: z.string().describe("Root directory for resolving relative paths"),
  relativePath: z
    .string()
    .describe("File path containing the symbol (relative to root)"),
  line: z
    .union([z.number(), z.string()])
    .describe("Line number (1-based) or string to match in the line")
    .optional(),
  character: z.number().describe("Same as column").optional(),
  column: z
    .number()
    .describe("Column position in the line (0-based)")
    .optional(),
  textTarget: z
    .string()
    .describe("Text to find and get hover information for")
    .optional(),
});

type GetHoverRequest = z.infer<typeof schema>;

/**
 * LSP Hover response types
 */
interface MarkupContent {
  kind: "plaintext" | "markdown";
  value: string;
}

type MarkedString = string | { language: string; value: string };

interface HoverResult {
  contents: MarkedString | MarkedString[] | MarkupContent;
}

interface GetHoverSuccess {
  message: string;
  /** Undefined when there is none */
  contents?: string;
}

/**
 * Format hover result into GetHoverSuccess
 */
function formatHoverResult(
  result: HoverResult | null,
  request: GetHoverRequest,
  targetLine: number,
  symbolPosition: number,
): Result<GetHoverSuccess, string> {
  if (!result) {
    return ok({
      message: `No hover information available${
        request.textTarget ? ` for "${request.textTarget}"` : ""
      } at ${request.relativePath}:${targetLine + 1}:${symbolPosition + 1}`,
    });
  }

  return ok({
    message: `Hover information for ${
      request.textTarget ? `"${request.textTarget}" at ` : ""
    }${request.relativePath}:${targetLine + 1}:${symbolPosition + 1}`,
    contents: formatHoverContents(result.contents),
  });
}

/** The given column of a line, or else its first character that is no space */
function findPositionInLine(
  content: string,
  line: string | number,
  column?: number,
) {
  const lines = content.split("\n");
  const index = resolveLineParameter(lines, line);
  return {
    line: index,
    character: column ?? Math.max(0, lines[index].search(/\S/)),
  };
}

/**
 * Gets hover information for a TypeScript symbol using LSP
 */
async function getHover(
  request: GetHoverRequest,
  client: LSPClient,
): Promise<Result<GetHoverSuccess, string>> {
  try {
    const { line, textTarget, column = request.character } = request;
    if (line === undefined && !textTarget) {
      return err("Either line or textTarget must be provided");
    }
    const { fileUri, content } = await loadFileContext(
      request.root,
      request.relativePath,
      client.fileSystemApi,
    );
    const position = textTarget
      ? findSymbolPosition(content, textTarget, { line, column })
      : findPositionInLine(content, line!, column);

    // Get language ID from file extension
    const languageId = getLanguageIdFromPath(request.relativePath);

    // Get hover info using LSP operation wrapper
    const result = await withLSPOperation({
      client,
      fileUri,
      fileContent: content,
      languageId: languageId || undefined,
      timeout: 5000, // 5 second timeout for hover operations
      operation: async (client) => {
        return (await client.getHover(fileUri, position)) as HoverResult | null;
      },
    });

    return formatHoverResult(
      result,
      request,
      position.line,
      position.character,
    );
  } catch (error) {
    return err(error instanceof Error ? error.message : String(error));
  }
}

/**
 * Formats hover contents from various LSP formats to a string
 */
function formatHoverContents(
  contents: MarkedString | MarkedString[] | MarkupContent,
): string {
  if (typeof contents === "string") {
    return contents;
  } else if (Array.isArray(contents)) {
    return contents
      .map((content: MarkedString) => {
        if (typeof content === "string") {
          return content;
        } else {
          return content.value;
        }
      })
      .join("\n");
  } else if (typeof contents === "object" && contents && "value" in contents) {
    return (contents as MarkupContent).value;
  }
  return "";
}

/**
 * Create hover tool with injected LSP client
 */
export function createHoverTool(client: LSPClient) {
  return createLSPTool({
    name: "lsp_get_hover",
    description:
      "Get hover information (type signature, documentation) at a specific position using LSP. Requires exact line:column coordinates.",
    schema,
    language: "lsp",
    handler: (request) => getHover(request, client),
    formatSuccess: (result) => {
      const messages = [result.message];
      if (result.contents !== undefined) {
        messages.push(result.contents);
      }
      return messages.join("\n\n");
    },
  });
}

// Skip these tests - they require LSP server and should be run as integration tests
