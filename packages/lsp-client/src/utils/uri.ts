import { fileURLToPath, pathToFileURL } from "node:url";

/** File URI of an absolute path, percent-encoded the way LSP servers expect */
export function toFileUri(path: string): string {
  return pathToFileURL(path).toString();
}

/** Path of a file URI; anything else is returned as is */
export function toFilePath(uri: string): string {
  return uri.startsWith("file://") ? fileURLToPath(uri) : uri;
}
