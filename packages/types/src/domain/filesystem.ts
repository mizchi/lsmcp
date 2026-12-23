/**
 * Async file system API interface
 */
export interface FileSystemApi {
  readFile(path: string): Promise<string>;
  /** Write a file, creating its directory if needed */
  writeFile(path: string, data: string): Promise<void>;
  exists(path: string): Promise<boolean>;
}
