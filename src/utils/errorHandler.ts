import {
  ErrorCode,
  LSMCPError,
  type ErrorContext,
  errors,
} from "../domain/errors/index.ts";

export type { ErrorContext };

export function formatError(error: unknown, context?: ErrorContext): string {
  if (error instanceof LSMCPError) {
    return error.format();
  }

  if (error instanceof Error) {
    const lserrorLog = handleKnownError(error, context);
    if (lserrorLog) {
      return lserrorLog.format();
    }

    // Unknown error
    return errors.generic(error.message, context).format();
  }

  return String(error);
}

function handleKnownError(
  error: Error,
  context?: ErrorContext,
): LSMCPError | null {
  const message = error.message.toLowerCase();

  // LSP server not found (but not file not found)
  if (
    (message.includes("command not found") || message.includes("enoent")) &&
    !context?.filePath
  ) {
    const language = context?.language || "unknown";
    const command = /spawn (.+) ENOENT/.exec(error.message)?.[1];
    return errors.lspStartError(
      language,
      command ? `Command not found: ${command}` : "Command not found",
      context,
    );
  }

  // LSP server startup failed
  if (
    message.includes("lsp server exited") ||
    message.includes("no lsp server binary") ||
    message.includes("failed to start")
  ) {
    const language = context?.language || "unknown";
    return errors.lspStartError(language, error.message, context);
  }

  // File not found
  if (
    message.includes("enoent") ||
    message.includes("no such file") ||
    message.includes("file not found")
  ) {
    const filePath = context?.filePath || "unknown";
    return errors.fileNotFound(filePath, context);
  }

  // Symbol not found
  if (
    message.includes("symbol not found") ||
    message.includes("could not find symbol")
  ) {
    const symbolName = context?.symbolName || "unknown";
    return errors.symbolNotFound(symbolName, context?.line, context);
  }

  // TypeScript project errors
  if (
    message.includes("no tsconfig") ||
    message.includes("typescript project")
  ) {
    return errors.noTsConfig(context);
  }

  // Tool not supported
  if (message.includes("not supported") || message.includes("not available")) {
    const language = context?.language || "unknown";
    const operation = context?.operation || "operation";
    return errors.operationNotSupported(operation, language, context);
  }

  // Timeout errors
  if (message.includes("timeout") || message.includes("timed out")) {
    return errors.timeout(context?.operation || "unknown", context);
  }

  // Permission errors
  if (message.includes("permission denied") || message.includes("eacces")) {
    const filePath = context?.filePath || "unknown";
    return errors.filePermission(filePath, context);
  }

  return null;
}

if (import.meta.vitest) {
  const { describe, it, expect } = import.meta.vitest;

  describe("errorHandler", () => {
    describe("formatError", () => {
      it("should format LSP server not found error", () => {
        const error = new Error("command not found: rust-analyzer");
        const context: ErrorContext = {
          operation: "LSP startup",
          language: "rust-analyzer",
        };

        const formatted = formatError(error, context);
        expect(formatted).toContain(
          "Failed to start rust-analyzer language server",
        );
        expect(formatted).toContain("rustup component add rust-analyzer");
      });

      it("should name the missing command and how to install the server", () => {
        const error = new Error("LSP server process error: spawn gopls ENOENT");
        const formatted = formatError(error, { language: "gopls" });
        expect(formatted).toContain("Command not found: gopls");
        expect(formatted).toContain("go install golang.org/x/tools/gopls");
      });

      it("should tell how to install a server of which no binary was found", () => {
        const error = new Error("No LSP server binary specified or found");
        const formatted = formatError(error, { language: "ocaml" });
        expect(formatted).toContain("Failed to start ocaml language server");
        expect(formatted).toContain("opam install ocaml-lsp-server");
      });

      it("should format file not found error", () => {
        const error = new Error("ENOENT: no such file or directory");
        const context: ErrorContext = {
          operation: "file read",
          filePath: "src/test.ts",
        };

        const formatted = formatError(error, context);
        expect(formatted).toContain("File not found: src/test.ts");
        expect(formatted).toContain("Check if the file path is correct");
      });

      it("should format symbol not found error", () => {
        const error = new Error("Could not find symbol 'foo'");
        const context: ErrorContext = {
          operation: "find references",
          symbolName: "foo",
        };

        const formatted = formatError(error, context);
        expect(formatted).toContain('Symbol "foo" not found');
        expect(formatted).toContain("spelled correctly");
      });

      it("should format timeout error", () => {
        const error = new Error("Operation timed out");
        const formatted = formatError(error);

        expect(formatted).toContain("Operation timed out");
        expect(formatted).toContain("Try again");
      });

      it("should format unknown error with debug info when DEBUG is set", () => {
        process.env.DEBUG = "true";
        const error = new Error("Unknown error");
        const formatted = formatError(error);

        expect(formatted).toContain("Unknown error");
        expect(formatted).toContain("Error: Unknown error");

        delete process.env.DEBUG;
      });
    });

    describe("LSMCPError", () => {
      it("should format error with all fields", () => {
        const error = new LSMCPError(
          ErrorCode.UNKNOWN_ERROR,
          "Test Error",
          { operation: "test" },
          ["Try this fix"],
        );

        const str = error.format();
        expect(str).toContain("Test Error");
        expect(str).toContain("Code: UNKNOWN_ERROR");
        expect(str).toContain("Try this fix");
      });
    });
  });
}
