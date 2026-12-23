// File system domain types

import type { Stats } from "node:fs";

/**
 * Async file system API interface
 */
export interface FileSystemApi {
  // Overloaded readFile methods
  readFile(path: string): Promise<string>;

  writeFile(
    path: string,
    data: string | Buffer,
    encoding?: BufferEncoding,
  ): Promise<void>;

  // Overloaded readdir methods
  readdir(path: string): Promise<string[]>;
  readdir(path: string, options: { withFileTypes: true }): Promise<any[]>;
  readdir(
    path: string,
    options?: { withFileTypes?: boolean },
  ): Promise<string[] | any[]>;

  stat(path: string): Promise<Stats>;
  lstat(path: string): Promise<Stats>;
  exists(path: string): Promise<boolean>;
  mkdir(
    path: string,
    options?: { recursive?: boolean },
  ): Promise<string | undefined>;
  rm(
    path: string,
    options?: { recursive?: boolean; force?: boolean },
  ): Promise<void>;
  realpath(path: string): Promise<string>;

  // Path utilities
  cwd(): Promise<string>;
  resolve(...paths: string[]): Promise<string>;

  // Additional methods for backward compatibility
  isDirectory?(path: string): Promise<boolean>;
  listDirectory?(path: string): Promise<string[]>;
}
