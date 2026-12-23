import type { Diagnostic as LSPDiagnostic } from "@internal/types/lsp";

// Define SimpleDiagnostic type
export interface SimpleDiagnostic {
  severity: "error" | "warning" | "info" | "hint";
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  message: string;
  source?: string;
}

/** LSP 3.18 allows diagnostic messages to be MarkupContent */
export function diagnosticMessageText(
  message: LSPDiagnostic["message"],
): string {
  return typeof message === "string" ? message : message.value;
}

/**
 * Builder for diagnostic results
 */
export class DiagnosticResultBuilder {
  private diagnostics: SimpleDiagnostic[] = [];
  private filePath?: string;

  constructor(_root?: string, filePath?: string) {
    // root parameter is kept for backward compatibility but not used
    this.filePath = filePath;
  }

  /**
   * Add an LSP diagnostic
   */
  addLSPDiagnostic(diagnostic: LSPDiagnostic): this {
    this.diagnostics.push({
      severity: this.mapSeverity(diagnostic.severity || 1),
      line: diagnostic.range.start.line + 1,
      column: diagnostic.range.start.character + 1,
      endLine: diagnostic.range.end.line + 1,
      endColumn: diagnostic.range.end.character + 1,
      message: diagnosticMessageText(diagnostic.message),
      source: diagnostic.source,
    });
    return this;
  }

  /**
   * Add multiple LSP diagnostics
   */
  addLSPDiagnostics(diagnostics: LSPDiagnostic[]): this {
    diagnostics.forEach((d) => this.addLSPDiagnostic(d));
    return this;
  }

  /**
   * Add a custom diagnostic
   */
  addDiagnostic(diagnostic: SimpleDiagnostic): this {
    this.diagnostics.push(diagnostic);
    return this;
  }

  /**
   * Get the count of diagnostics by severity
   */
  getCounts(): {
    errors: number;
    warnings: number;
    info: number;
    hints: number;
  } {
    const counts = { errors: 0, warnings: 0, info: 0, hints: 0 };
    this.diagnostics.forEach((d) => {
      switch (d.severity) {
        case "error":
          counts.errors++;
          break;
        case "warning":
          counts.warnings++;
          break;
        case "info":
          counts.info++;
          break;
        case "hint":
          counts.hints++;
          break;
      }
    });
    return counts;
  }

  /**
   * Build the final result
   */
  build(): {
    message: string;
    diagnostics: SimpleDiagnostic[];
  } {
    const counts = this.getCounts();
    const parts: string[] = [];

    if (counts.errors > 0) parts.push(`${counts.errors} error(s)`);
    if (counts.warnings > 0) parts.push(`${counts.warnings} warning(s)`);
    if (counts.info > 0) parts.push(`${counts.info} info`);
    if (counts.hints > 0) parts.push(`${counts.hints} hint(s)`);

    let message: string;

    if (this.diagnostics.length === 0) {
      // When no diagnostics, show "0 errors and 0 warnings" format
      message = `Found 0 errors and 0 warnings`;
    } else if (parts.length > 0) {
      message = `Found ${parts.join(", ")}`;
    } else {
      message = "No diagnostics found";
    }

    if (this.filePath) {
      message += ` in ${this.filePath}`;
    }

    return {
      message,
      diagnostics: this.diagnostics,
    };
  }

  /**
   * Format as string for display
   */
  toString(): string {
    const result = this.build();
    const lines = [result.message];

    if (result.diagnostics.length > 0) {
      lines.push("");
      result.diagnostics.forEach((d) => {
        const location = `${this.filePath || ""}:${d.line}:${d.column}`;
        const severity = d.severity.toUpperCase();
        lines.push(`[${severity}] ${location} - ${d.message}`);
      });
    }

    return lines.join("\n");
  }

  private mapSeverity(severity: number): SimpleDiagnostic["severity"] {
    switch (severity) {
      case 1:
        return "error";
      case 2:
        return "warning";
      case 3:
        return "info";
      case 4:
        return "hint";
      default:
        return "info";
    }
  }
}
