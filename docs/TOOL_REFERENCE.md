# Tool Reference

All MCP tools of lsmcp. A test compares the names and arguments below with the code (`src/tools/getAllTools.test.ts`). For the tools of a configuration, run `lsmcp --list-tools -p <preset>`. `--disable <names>` leaves tools out of the server.

These are the names of the tools themselves. Clients can show them with the name of the server, such as `mcp__lsmcp__lsp_get_hover` in Claude Code.

## Common arguments

A `?` marks an argument that can be left out.

- `root`: the directory of the project, as an absolute path.
- `relativePath`, `filePath`: a file, relative to `root`.
- `line`, `startLine`, `endLine`: a line number that starts at 1, or a text in the line. `replace_range` only takes numbers.
- `column`, `character`, `startCharacter`, `endCharacter`: a position in the line that starts at 0.
- `symbolName`, `textTarget`: a text in the line, to find the position without `column`.
- `maxAnswerChars`: with a longer answer, an error is returned instead.

## Project and symbol index

These use the symbol index, which is built when it is first needed and updated when files change. `files`, `ignorePatterns` and `symbolFilter` in `.lsmcp/config.json` decide what is in it.

### `get_project_overview`

The structure of the project, its key components and statistics by kind of symbol. A good first call.

Arguments: `root?`

### `search_symbols`

Search the index by a part of the name, the kind, the file or the container. `name` is another name for `query`. `kind` takes one kind or a list, in any case. Variables and constants are left out of the index by default.

Arguments: `query?`, `name?`, `kind?`, `file?`, `containerName?`, `includeChildren?`, `includeExternal?`, `onlyExternal?`, `sourceLibrary?`, `root?`

### `get_symbol_details`

The hover text, the definition and the references of a symbol in one call.

Arguments: `root?`, `relativePath`, `line`, `symbol`

### `get_symbols_overview`

The top-level symbols of a file, or of each file in a directory. `relativePath` is relative to the directory in which the server runs.

Arguments: `relativePath`, `maxAnswerChars?`

## Language server

These ask the language server, so what they can do depends on it. The names in `unsupported` of the configuration are left out.

### `lsp_get_hover`

The type and the documentation at a position, or of the text given as `textTarget`. `character` is another name for `column`.

Arguments: `root`, `relativePath`, `line?`, `character?`, `column?`, `textTarget?`

### `lsp_find_references`

All references to a symbol.

Arguments: `root`, `relativePath`, `line`, `column?`, `symbolName`

### `lsp_get_definitions`

The definitions of a symbol, with `before` and `after` lines around it, or with its whole body when `includeBody` is true.

Arguments: `root`, `relativePath`, `line`, `column?`, `symbolName`, `before?`, `after?`, `includeBody?`

### `lsp_get_document_symbols`

All symbols of a file.

Arguments: `root`, `relativePath`

### `lsp_get_workspace_symbols`

Search the symbols of the workspace in the language server, without the index.

Arguments: `query`, `root?`

### `lsp_get_diagnostics`

The errors and warnings of a file.

Arguments: `root`, `relativePath`, `timeout?`, `forceRefresh?`

### `lsp_get_completion`

Completions at a position. `resolve` asks for the details of each, and `includeAutoImport` adds names that would be imported.

Arguments: `root`, `relativePath`, `line`, `column?`, `textTarget?`, `resolve?`, `includeAutoImport?`

### `lsp_get_signature_help`

The parameters of the function that is called at a position.

Arguments: `root`, `relativePath`, `line`, `textTarget?`, `column?`

### `lsp_get_code_actions`

The quick fixes and refactorings for a range of lines.

Arguments: `root`, `relativePath`, `startLine`, `endLine?`, `includeKinds?`

### `lsp_rename_symbol`

Rename a symbol in all files. **Writes files.**

Arguments: `root`, `relativePath`, `line?`, `textTarget`, `newName`

### `lsp_delete_symbol`

Delete the declaration of a symbol and, unless `removeReferences` is false, its references. A Python block that would be left empty gets a `pass`. Tells which code still has to be fixed. **Writes files.**

Arguments: `root`, `relativePath`, `line`, `textTarget`, `removeReferences?`

### `lsp_format_document`

Format a file. **Writes the file** when `applyChanges` is true, and otherwise only shows the changes.

Arguments: `root`, `relativePath`, `tabSize?`, `insertSpaces?`, `trimTrailingWhitespace?`, `insertFinalNewline?`, `trimFinalNewlines?`, `applyChanges?`

### `lsp_check_capabilities`

What the running language server supports.

Arguments: none

## Editing

Only files inside of `root` can be edited.

### `replace_range`

Replace the text between two positions. **Writes the file.**

Arguments: `root`, `relativePath`, `startLine`, `startCharacter`, `endLine`, `endCharacter`, `newContent`, `preserveIndentation?`

### `replace_regex`

Replace what a JavaScript regular expression matches. It has the flags `g`, `m` and `s`, so `.` also matches line ends. With more than one match, `allowMultipleOccurrences` has to be true. **Writes the file.**

Arguments: `root`, `relativePath`, `regex`, `repl`, `allowMultipleOccurrences?`

## Files

### `list_dir`

The files and directories in a directory, without those that git ignores. `relativePath` is relative to the directory in which the server runs.

Arguments: `relativePath`, `recursive`, `maxAnswerChars?`

## Memories

Notes about the project, kept as Markdown files in `.lsmcp/memories/`.

### `list_memories`

The names of the memories.

Arguments: `root`

### `read_memory`

The text of a memory.

Arguments: `root`, `memoryName`

### `write_memory`

Create or replace a memory.

Arguments: `root`, `memoryName`, `content`

### `delete_memory`

Delete a memory.

Arguments: `root`, `memoryName`

## Guidance

These return instructions for the model and do not look at the project.

### `index_onboarding`

How to set up the symbol index.

Arguments: `root`

### `get_symbol_search_guidance`

How to search for symbols.

Arguments: none

## TypeScript libraries

These are there when `languageFeatures.typescript.enabled` is true, as in the presets `typescript` and `tsgo`.

### `index_external_libraries`

Index the declaration files in `node_modules`.

Arguments: `root`, `maxFiles?`, `includePatterns?`, `excludePatterns?`

### `get_typescript_dependencies`

The dependencies that have declaration files.

Arguments: `root`

### `search_external_library_symbols`

Search the symbols of the libraries. Needs `index_external_libraries` first.

Arguments: `root`, `libraryName?`, `symbolName?`, `kind?`

### `resolve_symbol`

The definition and the kind of a symbol that a file imports. Without a
definition from the LSP server, it is only the file that the import reads.

Arguments: `root`, `filePath`, `symbolName`

### `get_available_external_symbols`

The symbols that a file imports from libraries.

Arguments: `root`, `filePath`

### `parse_imports`

The imports of a file, with their sources and aliases.

Arguments: `root`, `filePath`
