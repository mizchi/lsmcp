import { appendFileSync, existsSync, mkdirSync } from "fs";
import { errorLog } from "../../../../src/utils/debugLog.ts";
import { join } from "path";
import { debugLog } from "../utils/debug.ts";
import { LogLevel, type LogEntry, type DebugSession } from "@internal/types";

export { LogLevel } from "@internal/types";

// Use DebugSession directly from @internal/types

interface DebugLoggerState {
  logLevel: LogLevel;
  logFile?: string;
  sessions: Map<
    string,
    DebugSession & { featureUsage?: Record<string, number> }
  >;
  currentSession?: string;
  enableFileLogging: boolean;
  enableConsoleLogging: boolean;
}

/**
 * Create a new debug logger state
 */
function createDebugLogger(options?: {
  logLevel?: LogLevel;
  logFile?: string;
  enableFileLogging?: boolean;
  enableConsoleLogging?: boolean;
}): DebugLoggerState {
  const state: DebugLoggerState = {
    logLevel: options?.logLevel ?? LogLevel.INFO,
    logFile: options?.logFile,
    sessions: new Map(),
    currentSession: undefined,
    enableFileLogging: options?.enableFileLogging ?? false,
    enableConsoleLogging: options?.enableConsoleLogging ?? true,
  };

  if (options?.logFile) {
    state.enableFileLogging = true;
    ensureLogDirectoryExists(options.logFile);
  }

  return state;
}

/**
 * Log a message
 */
function log(
  state: DebugLoggerState,
  level: LogLevel,
  component: string,
  message: string,
  data?: unknown,
  error?: Error,
): void {
  if (level > state.logLevel) {
    return;
  }

  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    component,
    message,
    data,
    error,
  };

  // Add to current session if available
  if (state.currentSession) {
    const session = state.sessions.get(state.currentSession);
    if (session) {
      session.logEntries.push(entry);
    }
  }

  // Output to console if enabled
  if (state.enableConsoleLogging) {
    logToConsole(entry, state.logLevel);
  }

  // Output to file if enabled
  if (state.enableFileLogging && state.logFile) {
    logToFile(entry, state.logFile, state.logLevel);
  }
}

function logToConsole(entry: LogEntry, logLevel: LogLevel): void {
  const levelName = LogLevel[entry.level].padEnd(5);
  const timestamp = entry.timestamp.split("T")[1].split(".")[0];
  const message = `[${timestamp}] ${levelName} ${entry.component}: ${entry.message}`;

  switch (entry.level) {
    case LogLevel.ERROR:
      errorLog(message);
      if (entry.error) errorLog(entry.error);
      break;
    case LogLevel.WARN:
      console.warn(message);
      break;
    case LogLevel.INFO:
      errorLog(message);
      break;
    case LogLevel.DEBUG:
    case LogLevel.TRACE:
      debugLog(message);
      break;
  }

  if (entry.data && logLevel >= LogLevel.DEBUG) {
    errorLog("  Data:", entry.data);
  }
}

function logToFile(entry: LogEntry, logFile: string, logLevel: LogLevel): void {
  const levelName = LogLevel[entry.level].padEnd(5);
  const line = `[${entry.timestamp}] ${levelName} ${entry.component}: ${entry.message}\n`;

  try {
    appendFileSync(logFile, line);

    if (entry.data && logLevel >= LogLevel.DEBUG) {
      appendFileSync(logFile, `  Data: ${JSON.stringify(entry.data)}\n`);
    }

    if (entry.error) {
      appendFileSync(logFile, `  Error: ${entry.error.message}\n`);
      if (entry.error.stack) {
        appendFileSync(logFile, `  Stack: ${entry.error.stack}\n`);
      }
    }
  } catch (error) {
    errorLog("Failed to write to log file:", error);
  }
}

function ensureLogDirectoryExists(logFile: string): void {
  const dir = join(logFile, "..");
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

// Export a default logger instance
const debugLogger = createDebugLogger({
  logLevel: process.env.LSP_LOG_LEVEL
    ? parseInt(process.env.LSP_LOG_LEVEL)
    : LogLevel.INFO,
  enableConsoleLogging: true,
  enableFileLogging: false,
});

// Export convenience functions that use the default logger
export const defaultLog = (
  level: LogLevel,
  component: string,
  message: string,
  data?: unknown,
  error?: Error,
) => log(debugLogger, level, component, message, data, error);
