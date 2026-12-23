import { Diagnostic } from "vscode-languageserver-types";

// Diagnostic-related types

// Pull diagnostics support (LSP 3.17+)
export interface DocumentDiagnosticReport {
  kind: "full" | "unchanged";
  items?: Diagnostic[];
  resultId?: string;
}

// Constants
