import { errorLog } from "../../../../src/utils/debugLog.ts";

/** Report an error of `component` on stderr */
export function logError(
  component: string,
  message: string,
  error?: Error,
): void {
  const time = new Date().toISOString().split("T")[1].split(".")[0];
  errorLog(`[${time}] ERROR ${component}: ${message}`);
  if (error) errorLog(error);
}
