/**
 * Unified error system for LSMCP
 */

/**
 * Error codes for categorizing errors
 */
export enum ErrorCode {
  // File system errors
  FILE_NOT_FOUND = "FILE_NOT_FOUND",
  PERMISSION_DENIED = "PERMISSION_DENIED",

  // LSP errors
  LSP_START_ERROR = "LSP_START_ERROR",
  LSP_TIMEOUT = "LSP_TIMEOUT",
  LSP_NOT_SUPPORTED = "LSP_NOT_SUPPORTED",

  // Symbol/Code errors
  SYMBOL_NOT_FOUND = "SYMBOL_NOT_FOUND",
  // Project errors
  NO_TSCONFIG = "NO_TSCONFIG",

  // Generic errors
  UNKNOWN_ERROR = "UNKNOWN_ERROR",
}

/**
 * Error context for debugging and better error messages
 */
export interface ErrorContext {
  operation?: string;
  language?: string;
  filePath?: string;
  symbolName?: string;
  line?: number | string;
  details?: Record<string, unknown>;
}

/**
 * Unified error class for LSMCP
 */
export class LSMCPError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly context?: ErrorContext,
    public readonly suggestions?: string[],
    public readonly relatedTools?: string[],
  ) {
    super(message);
    this.name = "LSMCPError";
  }

  /**
   * Format the error for user display
   */
  format(): string {
    let result = `❌ Error: ${this.message}`;
    result += `\n   Code: ${this.code}`;

    // Add context information
    if (this.context) {
      if (this.context.filePath) {
        result += `\n   File: ${this.context.filePath}`;
      }
      if (this.context.line !== undefined) {
        result += `\n   Line: ${this.context.line}`;
      }
      if (this.context.symbolName) {
        result += `\n   Symbol: ${this.context.symbolName}`;
      }
    }

    // Add suggestions
    if (this.suggestions && this.suggestions.length > 0) {
      result += "\n\n💡 Suggestions:";
      this.suggestions.forEach((suggestion) => {
        result += `\n   • ${suggestion}`;
      });
    }

    // Add related tools
    if (this.relatedTools && this.relatedTools.length > 0) {
      result += "\n\n🔧 Alternative tools you can try:";
      this.relatedTools.forEach((tool) => {
        result += `\n   • ${tool}`;
      });
    }

    // Add debug info if available
    if (process.env.DEBUG && this.stack) {
      result += "\n\n🐛 Debug info:";
      result += `\n${this.stack}`;
    }

    return result;
  }
}

/**
 * Error factory functions for common scenarios
 */
export const errors = {
  fileNotFound: (filePath: string, context?: ErrorContext) =>
    new LSMCPError(
      ErrorCode.FILE_NOT_FOUND,
      `File not found: ${filePath}`,
      { ...context, filePath },
      [
        "Check if the file path is correct and relative to the root directory",
        "Use forward slashes (/) for path separators",
        "Make sure the file exists in the project",
      ],
    ),

  filePermission: (filePath: string, context?: ErrorContext) =>
    new LSMCPError(
      ErrorCode.PERMISSION_DENIED,
      `Permission denied: ${filePath}`,
      { ...context, filePath },
      [
        "Check file permissions",
        "Ensure you have read/write access to the file",
        "Try running with appropriate permissions",
      ],
    ),

  symbolNotFound: (
    symbol: string,
    line?: number | string,
    context?: ErrorContext,
  ) =>
    new LSMCPError(
      ErrorCode.SYMBOL_NOT_FOUND,
      `Symbol "${symbol}" not found${line ? ` on line ${line}` : ""}`,
      { ...context, symbolName: symbol, line },
      [
        "Check if the symbol name is spelled correctly",
        "The symbol might be on a different line",
        "Use find_references to search for the symbol across the entire file",
      ],
      ["find_references", "get_workspace_symbols"],
    ),

  lspStartError: (language: string, error: string, context?: ErrorContext) =>
    new LSMCPError(
      ErrorCode.LSP_START_ERROR,
      `Failed to start ${language} language server: ${error}`,
      { ...context, language },
      [
        `Check if the ${language} language server is installed correctly`,
        "Try running the language server command manually to diagnose issues",
        `Install command: ${getLSPInstallCommand(language)}`,
      ],
    ),

  timeout: (operation: string, context?: ErrorContext) =>
    new LSMCPError(
      ErrorCode.LSP_TIMEOUT,
      `Operation timed out: ${operation}`,
      { ...context, operation },
      [
        "Try again - the server might be busy",
        "If the problem persists, restart the language server",
        "Consider increasing the timeout value",
      ],
    ),

  noTsConfig: (context?: ErrorContext) =>
    new LSMCPError(
      ErrorCode.NO_TSCONFIG,
      "TypeScript project configuration not found",
      context,
      [
        "Ensure tsconfig.json exists in the project root or a parent directory",
        "Run 'tsc --init' to create a default configuration",
        "Check if the project root is set correctly",
      ],
    ),

  operationNotSupported: (
    operation: string,
    language: string,
    context?: ErrorContext,
  ) =>
    new LSMCPError(
      ErrorCode.LSP_NOT_SUPPORTED,
      `Operation "${operation}" is not supported for ${language}`,
      { ...context, operation, language },
      [
        `The ${language} language server does not support this feature`,
        "Check the language server documentation for supported features",
        "Try using alternative tools for similar functionality",
      ],
      getAlternativeTools(language),
    ),

  generic: (message: string, context?: ErrorContext) =>
    new LSMCPError(ErrorCode.UNKNOWN_ERROR, message, context),
};

/**
 * Helper function to get LSP install command
 */
function getLSPInstallCommand(language: string): string {
  const commands: Record<string, string> = {
    typescript: "npm install -g typescript typescript-language-server",
    javascript: "npm install -g typescript typescript-language-server",
    python: "pip install python-lsp-server[all]",
    rust: "rustup component add rust-analyzer",
    go: "go install golang.org/x/tools/gopls@latest",
    java: "Download from https://download.eclipse.org/jdtls/",
    "c++": "Install clangd from https://clangd.llvm.org/installation",
    c: "Install clangd from https://clangd.llvm.org/installation",
    ruby: "gem install solargraph",
    fsharp: "dotnet tool install --global fsautocomplete",
    moonbit: "moon update && moon install",
  };

  return (
    commands[language.toLowerCase()] ||
    `Check the documentation for ${language} language server installation`
  );
}

/**
 * Get alternative tools for a language
 */
function getAlternativeTools(language: string): string[] {
  if (language === "typescript" || language === "javascript") {
    return [
      "Use non-LSP TypeScript tools if available",
      "Try generic text search tools",
    ];
  }
  return ["Use generic text search and navigation tools"];
}
