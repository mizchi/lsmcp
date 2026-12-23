/**
 * LSP Client state management
 */

import { ChildProcess } from "child_process";
import { EventEmitter } from "events";
import type { ServerCapabilities } from "../protocol/types/index.ts";
import type { FileSystemApi } from "@internal/types";
import { nodeFileSystemApi } from "../../../../src/infrastructure/NodeFileSystemApi.ts";

export interface LSPProcessState {
  process: ChildProcess | null;
  messageId: number;
  responseHandlers: Map<
    number | string,
    {
      resolve: (value: any) => void;
      reject: (error: Error) => void;
      timer: NodeJS.Timeout;
    }
  >;
  /** Unparsed stdout bytes; written only by ConnectionHandler.receive/processBuffer */
  chunks: Buffer[];
  bufferedBytes: number;
  contentLength: number;
  eventEmitter: EventEmitter;
  rootPath: string;
  languageId: string;
  fileSystemApi: FileSystemApi;
  serverCapabilities?: ServerCapabilities;
}

export interface LSPClientConfig {
  process: ChildProcess;
  rootPath: string;
  languageId?: string;
  /** Pause after the handshake (ms), instead of the language's default */
  readinessDelay?: number;
  initializationOptions?: Record<string, unknown>;
}

export function createInitialState(config: LSPClientConfig): LSPProcessState {
  return {
    process: config.process,
    messageId: 0,
    responseHandlers: new Map(),
    chunks: [],
    bufferedBytes: 0,
    contentLength: -1,
    eventEmitter: new EventEmitter(),
    rootPath: config.rootPath,
    languageId: config.languageId || "plaintext",
    fileSystemApi: nodeFileSystemApi,
  };
}
