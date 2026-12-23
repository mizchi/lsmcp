/**
 * LSP Notification types
 */

import { DocumentUri, Diagnostic } from "@internal/types";

// Diagnostic notifications
export interface PublishDiagnosticsParams {
  uri: DocumentUri;
  diagnostics: Diagnostic[];
}

// Type guards
