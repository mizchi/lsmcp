/**
 * Helper functions that use the dependency container
 */

import { container } from "../container.ts";

// Logger helpers

// Error handling helpers
export type ErrorContext = Record<string, any>;

export function formatError(error: any, context?: ErrorContext): string {
  return container.errorHandler.formatError(error, context);
}

// Language detection helper

// Line resolver helper
export function resolveLineParameter(
  lines: string[],
  line: string | number,
): number {
  return container.lineResolver.resolveLineParameter(lines, line);
}

// Server characteristics helper

// FileSystem helpers
import type { FileSystemApi } from "@internal/types";
export type { FileSystemApi };
