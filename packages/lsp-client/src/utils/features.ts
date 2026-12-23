/**
 * LSP feature commands aggregation
 */

import { createDefinitionCommand } from "../commands/definition.ts";
import { createReferencesCommand } from "../commands/references.ts";
import { createHoverCommand } from "../commands/hover.ts";
import { createCompletionCommand } from "../commands/completion.ts";
import { createDocumentSymbolsCommand } from "../commands/documentSymbols.ts";
import { createDocumentFormattingCommand } from "../commands/formatting.ts";
import {
  createPrepareRenameCommand,
  createRenameCommand,
} from "../commands/rename.ts";
import { createCodeActionCommand } from "../commands/codeAction.ts";
import { createSignatureHelpCommand } from "../commands/signatureHelp.ts";

export function createFeatureCommands() {
  return {
    definition: createDefinitionCommand(),
    references: createReferencesCommand(),
    hover: createHoverCommand(),
    completion: createCompletionCommand(),
    documentSymbols: createDocumentSymbolsCommand(),
    formatting: createDocumentFormattingCommand(),
    prepareRename: createPrepareRenameCommand(),
    rename: createRenameCommand(),
    codeAction: createCodeActionCommand(),
    signatureHelp: createSignatureHelpCommand(),
  };
}
