/**
 * Git utilities for incremental indexing
 * Now uses async spawn instead of execSync to avoid blocking and memory issues
 */

import { spawn } from "child_process";
import { existsSync } from "fs";
import { join } from "path";
import { StringDecoder } from "string_decoder";
import { Result, ok, err } from "neverthrow";
import { debugLogWithPrefix } from "../../../../src/utils/debugLog.ts";

// Error types
type GitError =
  | { type: "NOT_GIT_REPO"; message: string }
  | { type: "INVALID_HASH"; message: string }
  | { type: "HASH_NOT_FOUND"; message: string; hash: string }
  | { type: "COMMAND_FAILED"; message: string; command: string }
  | { type: "TIMEOUT"; message: string; timeout: number };

/**
 * Execute git command asynchronously with streaming output
 */
async function executeGitCommand(
  command: string,
  args: string[],
  cwd: string,
  options?: {
    timeout?: number;
    maxOutputSize?: number;
  },
): Promise<string> {
  const timeout = options?.timeout ?? 30000;
  const maxOutputSize = options?.maxOutputSize ?? 200 * 1024 * 1024; // 200MB default

  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });

    // A chunk can end inside a multi-byte character
    const decoder = new StringDecoder("utf8");
    let stdout = "";
    let stderr = "";
    let outputSize = 0;
    let timedOut = false;

    // Set timeout
    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill("SIGTERM");
      reject(new Error(`Command timed out after ${timeout}ms`));
    }, timeout);

    // Handle stdout
    proc.stdout.on("data", (chunk) => {
      const chunkStr = decoder.write(chunk);
      outputSize += chunkStr.length;

      if (outputSize > maxOutputSize) {
        proc.kill("SIGTERM");
        clearTimeout(timer);
        reject(new Error(`Output exceeded max size of ${maxOutputSize} bytes`));
        return;
      }

      stdout += chunkStr;
    });

    // Handle stderr
    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    // Handle process exit
    proc.on("close", (code) => {
      clearTimeout(timer);

      if (timedOut) return; // Already rejected due to timeout

      if (code === 0) {
        resolve(stdout);
      } else {
        const errorMsg = stderr || `Command failed with code ${code}`;
        reject(new Error(errorMsg));
      }
    });

    // Handle process errors
    proc.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function isIgnoredDirectory(path: string): Promise<boolean> {
  try {
    await executeGitCommand("git", ["check-ignore", "-q", path], path);
    return true;
  } catch {
    return false; // Not ignored, or not in a repository
  }
}

/**
 * Get current git commit hash (async). Fails when the root is not in a
 * repository, or the repository has no commits.
 */
export async function getGitHashAsync(
  rootPath: string,
): Promise<Result<string, GitError>> {
  try {
    // A directory of a repository that ignores it: git does not follow it
    if (
      !existsSync(join(rootPath, ".git")) &&
      (await isIgnoredDirectory(rootPath))
    ) {
      return err({
        type: "NOT_GIT_REPO",
        message: `Not followed by git: ${rootPath}`,
      });
    }

    const output = await executeGitCommand(
      "git",
      ["rev-parse", "HEAD"],
      rootPath,
    );
    return ok(output.trim());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    debugLogWithPrefix("gitUtils", `getGitHash error: ${message}`);

    if (message.includes("timed out")) {
      return err({
        type: "TIMEOUT",
        message: `Git command timed out`,
        timeout: 30000,
      });
    }

    return err({
      type: "COMMAND_FAILED",
      message,
      command: "git rev-parse HEAD",
    });
  }
}

/**
 * Check if a hash exists in the repository
 */
async function checkHashExists(
  rootPath: string,
  hash: string,
): Promise<boolean> {
  try {
    await executeGitCommand(
      "git",
      ["cat-file", "-e", `${hash}^{commit}`],
      rootPath,
      { timeout: 5000 },
    );
    return true;
  } catch {
    return false;
  }
}

/** Paths in the output of a git command run with -z, which does not quote them */
function splitPaths(output: string): string[] {
  return output.split("\0").filter((path) => path.length > 0);
}

/**
 * Get list of modified files since a commit (async). A renamed file is listed
 * under both its paths. Files outside the root are left out.
 */
export async function getModifiedFilesAsync(
  rootPath: string,
  sinceHash: string,
): Promise<Result<string[], GitError>> {
  debugLogWithPrefix(
    "gitUtils",
    `getModifiedFiles called with sinceHash: ${sinceHash}`,
  );

  // Validate hash format
  if (!sinceHash || sinceHash.length < 7) {
    return err({
      type: "INVALID_HASH",
      message: `Invalid hash format: ${sinceHash}`,
    });
  }

  // Check if the hash exists
  const hashExists = await checkHashExists(rootPath, sinceHash);
  if (!hashExists) {
    debugLogWithPrefix("gitUtils", `Hash ${sinceHash} not found in repository`);
    return err({
      type: "HASH_NOT_FOUND",
      message: `Hash not found in repository`,
      hash: sinceHash,
    });
  }

  try {
    const diff = ["diff", "--name-only", "--no-renames", "--relative", "-z"];
    // Get all modified files in parallel
    const [committedChanges, stagedChanges, unstagedChanges] =
      await Promise.all([
        // Files changed between commits
        executeGitCommand("git", [...diff, sinceHash, "HEAD"], rootPath),
        // Staged changes
        executeGitCommand("git", [...diff, "--cached"], rootPath),
        // Unstaged changes
        executeGitCommand("git", diff, rootPath),
      ]);

    const result = [
      ...new Set(
        [committedChanges, stagedChanges, unstagedChanges].flatMap(splitPaths),
      ),
    ];
    debugLogWithPrefix("gitUtils", `Found ${result.length} modified files`);

    if (result.length > 10000) {
      debugLogWithPrefix(
        "gitUtils",
        `WARNING: Large number of modified files (${result.length}). This may impact performance.`,
      );
    }

    return ok(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    debugLogWithPrefix("gitUtils", `getModifiedFiles error: ${message}`);

    if (message.includes("timed out")) {
      return err({
        type: "TIMEOUT",
        message: `Git command timed out`,
        timeout: 30000,
      });
    }

    if (message.includes("exceeded max size")) {
      return err({
        type: "COMMAND_FAILED",
        message: `Buffer overflow: Too many files changed`,
        command: "git diff",
      });
    }

    return err({
      type: "COMMAND_FAILED",
      message,
      command: "git diff",
    });
  }
}

/**
 * Get list of untracked files (async)
 */
export async function getUntrackedFilesAsync(
  rootPath: string,
): Promise<Result<string[], GitError>> {
  try {
    const output = await executeGitCommand(
      "git",
      ["ls-files", "--others", "--exclude-standard", "-z"],
      rootPath,
    );

    const files = splitPaths(output);

    debugLogWithPrefix("gitUtils", `Found ${files.length} untracked files`);
    return ok(files);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    debugLogWithPrefix("gitUtils", `getUntrackedFiles error: ${message}`);

    if (message.includes("timed out")) {
      return err({
        type: "TIMEOUT",
        message: `Git command timed out`,
        timeout: 30000,
      });
    }

    return err({
      type: "COMMAND_FAILED",
      message,
      command: "git ls-files --others",
    });
  }
}
