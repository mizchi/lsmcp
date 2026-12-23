import type { Location, SymbolKind } from "vscode-languageserver-types";

export interface SymbolEntry {
  name: string;
  kind: SymbolKind;
  location: Location;
  containerName?: string;
  deprecated?: boolean;
  detail?: string;
  children?: SymbolEntry[];
}
