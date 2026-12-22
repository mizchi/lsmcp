/**
 * Onboarding prompts for lsmcp symbol indexing
 */

export interface OnboardingParams {
  system: string;
  rootPath: string;
}

export const symbolIndexOnboardingPrompt = ({
  system,
  rootPath,
}: OnboardingParams) => `You are setting up lsmcp's symbol indexing for a code project.
This will enable fast symbol search and navigation without repeatedly parsing files.

Project: ${rootPath}
System: ${system}

## Quick Start Guide

### 1. Explore Project Structure
- Run \`list_dir\` { "relativePath": ".", "recursive": false }
- Look for source directories like src/, lib/, app/, or similar

### 2. Index the Codebase
- Run \`search_symbols\` { "kind": ["Class", "Function"], "root": "${rootPath}" }
- The first call builds the index from the files configured for the current preset, and later calls update its TypeScript and JavaScript files incrementally from git changes; files of other languages are indexed only once
- To index other files, set "files" in .lsmcp/config.json, e.g. { "files": ["src/**/*.ts"] }

### 3. Verify Index Success
- Run \`get_project_overview\` { "root": "${rootPath}" } after that; it shows the total files and symbols indexed
- If it shows 0 symbols, check that "files" matches your sources and run \`lsp_check_capabilities\` to see if the LSP server supports document symbols

### 4. Test Symbol Search
Try these commands:
- \`search_symbols\` { "name": "main", "root": "${rootPath}" }
- \`search_symbols\` { "kind": ["Class", "Function"], "root": "${rootPath}" }
- \`lsp_get_document_symbols\` { "relativePath": "path/to/main/file", "root": "${rootPath}" }

### 5. Save Configuration
Write to memory the successful configuration:
- \`write_memory\` { "memoryName": "symbol_index_info", "content": "...", "root": "${rootPath}" }

Include: language, file patterns used, total files/symbols, and any issues encountered.`;

export const symbolSearchGuidancePrompt =
  () => `When searching for symbols in the indexed codebase:

1. Use \`search_symbols\` for finding symbols by name:
   - Partial matching is supported ("name": "User")
   - Filter by symbol kind ("kind": ["Class", "Interface"])
   - Limit the search to a file ("file") or a container such as a class ("containerName")
   - Set "includeExternal" to also search indexed libraries

2. Symbol kinds can be given by name or number:
   - 5: Class
   - 6: Method
   - 7: Property
   - 12: Function
   - 13: Variable
   - 11: Interface
   - 10: Enum

3. Continue from a search result with:
   - \`get_symbol_details\` for type, definition and references in one call
   - \`lsp_get_definitions\` with "includeBody": true for the implementation
   - \`lsp_find_references\` to see where a symbol is used
   - \`lsp_get_document_symbols\` to list everything in one file

4. The index provides:
   - Fast symbol lookup without parsing files
   - Hierarchical symbol relationships
   - Location information for navigation`;

export const compressionAnalysisPrompt =
  () => `To analyze token compression effectiveness:

1. Use measure_compression to check compression ratios:
   - Provide file paths to analyze
   - The tool shows original vs compressed token counts
   - Typical compression ratios are 90-98%

2. Compression is most effective for:
   - Large source files with many symbols
   - Files with detailed implementations
   - Complex class hierarchies

3. The compressed format includes:
   - Symbol names and kinds
   - Hierarchical structure
   - Basic location information
   - No implementation details

4. Use cases for compression:
   - Providing context to AI models
   - Quick codebase overview
   - Navigation and search
   - Understanding code structure without details`;
