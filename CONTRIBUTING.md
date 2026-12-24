# Contributing to lsmcp

Thank you for your interest in contributing to lsmcp! This document provides guidelines and instructions for contributing to the project.

## Table of Contents

- [Development Setup](#development-setup)
- [Project Structure](#project-structure)
- [Language Adapter Development](#language-adapter-development)
- [Testing](#testing)
- [Code Style](#code-style)
- [Pull Request Process](#pull-request-process)

## Development Setup

### Prerequisites

- Node.js 24+
- pnpm 9.15.0+
- Git

### Initial Setup

```bash
# Clone the repository
git clone https://github.com/mizchi/lsmcp.git
cd lsmcp

# Install dependencies
pnpm install

# Build the project
pnpm build

# Run tests
pnpm test
```

### Development Commands

```bash
pnpm build         # Build the project
pnpm test          # Run all tests
pnpm test:unit     # Run unit tests only
pnpm test:integration # Run integration tests only
pnpm check         # Check format, lint and types (Vite+)
pnpm check:fix     # Format and apply lint fixes
```

## Project Structure

```
lsmcp/
├── src/
│   ├── cli/            # The commands of the CLI
│   ├── config/         # Configuration schema and loader
│   ├── domain/         # Error messages
│   ├── features/       # Onboarding guidance, TypeScript import analysis
│   ├── infrastructure/ # File system access
│   ├── mcp/            # MCP prompts
│   ├── presets/        # Language server presets
│   ├── tools/          # MCP tools
│   └── utils/
├── packages/
│   ├── code-indexer/   # Symbol index and its cache
│   ├── lsp-client/     # LSP client
│   └── types/          # Shared types
├── tests/
│   ├── fixtures/       # Test projects for each language
│   ├── integration/    # Tests of the built MCP server
│   └── languages/      # Tests with each language server
├── examples/           # Example projects for each language
└── .lsmcp/             # Project configuration and memories
```

The names and arguments of the tools are in [`docs/TOOL_REFERENCE.md`](docs/TOOL_REFERENCE.md). A unit test fails when it differs from the code.

## Language Adapter Development

### Adding a New Preset

1. Create the preset in `src/presets/`:

```typescript
// src/presets/myLanguage.ts
import type { Preset } from "../config/schema.ts";

export const myLanguageAdapter: Preset = {
  presetId: "my-language",
  name: "My Language",
  bin: "my-language-server",
  args: ["--stdio"],
  files: ["**/*.ml", "**/*.mli"],
  initializationOptions: {
    // Options of this language server
  },
};
```

2. Register it in `src/config/presets.ts`
3. Add a test in `tests/languages/language-tests/` and its project in `tests/fixtures/`
4. Add an example project in `examples/`

### Language-Specific Setup Instructions

#### TypeScript/JavaScript

**Prerequisites:**

- Node.js 24+

**Installation:**

```bash
# Option 1: typescript-language-server (stable)
npm install -g typescript typescript-language-server

# Option 2: tsgo (faster, experimental)
npm install -g @typescript/native-preview
```

**Testing:**

```bash
pnpm exec vp test run tests/languages/language-tests/typescript.test.ts
pnpm exec vp test run tests/languages/language-tests/tsgo.test.ts
```

#### Rust

**Prerequisites:**

- Rust toolchain (via rustup)

**Installation:**

```bash
# Install Rust and rust-analyzer
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup component add rust-analyzer
```

**Testing:**

```bash
# Initialize test project
cd tests/fixtures/rust
cargo check

# Run tests
pnpm exec vp test run tests/languages/language-tests/rust.test.ts
```

#### Python

**Prerequisites:**

- Python 3.8+

**Installation:**

```bash
# Option 1: Pyright (recommended)
npm install -g pyright

# Option 2: python-lsp-server
pip install python-lsp-server[all]

# Option 3: Using uv (fast package manager)
curl -LsSf https://astral.sh/uv/install.sh | sh
uv tool install python-lsp-server[all]
```

**Testing:**

```bash
# Initialize test project (if using uv)
cd tests/fixtures/python
uv sync

# Run tests
pnpm exec vp test run tests/languages/language-tests/python.test.ts
```

#### F#

**Prerequisites:**

- .NET SDK 8.0+

**Installation:**

```bash
# Install .NET SDK
# See: https://dotnet.microsoft.com/download

# Install fsautocomplete
dotnet tool install -g fsautocomplete
```

**Testing:**

```bash
pnpm exec vp test run tests/languages/language-tests/fsharp.test.ts
```

#### Go

**Prerequisites:**

- Go 1.19+

**Installation:**

```bash
# Install Go
# See: https://go.dev/doc/install

# Install gopls
go install golang.org/x/tools/gopls@latest
```

**Testing:**

```bash
pnpm exec vp test run --project lsp-client gopls
```

#### MoonBit

**Prerequisites:**

- MoonBit CLI

**Installation:**

```bash
# Install MoonBit
curl -fsSL https://cli.moonbitlang.com/install/unix.sh | bash
export PATH="$HOME/.moon/bin:$PATH"
```

**Testing:**

```bash
pnpm exec vp test run tests/languages/language-tests/moonbit.test.ts
```

## Testing

### Test Structure

- Unit tests are next to the code, in `src/` and `packages/`, and in `tests/unit/` and `tests/indexer/`
- `tests/integration/` has tests of the MCP server. They run the build in `dist/`
- `tests/languages/` has tests that need the language server of each language

### Running Tests

```bash
# Run all tests
pnpm test

# Run specific test file
pnpm exec vp test run path/to/test.ts

# Run with coverage
pnpm coverage

# Run in watch mode
pnpm test:watch
```

### Writing Tests

Tests use Vitest. Example:

```typescript
import { describe, it, expect } from "vite-plus/test";

describe("MyFeature", () => {
  it("should work correctly", () => {
    expect(myFunction()).toBe(expectedResult);
  });
});
```

## Code Style

### General Guidelines

- **Language**: All code, comments, and documentation must be in English
- **File naming**: Use lowerCamelCase (e.g., `symbolIndex.ts`)
- **Imports**: Use `.ts` extensions for Deno compatibility
- **TypeScript**: Use strict mode
- **Interfaces vs Types**: Prefer interfaces for object definitions
- **Async**: Use async/await over promises

### Important Rules

- **NEVER** add comments unless explicitly requested
- **NEVER** create documentation files unless requested
- **ALWAYS** run `pnpm build` before integration tests
- **ALWAYS** run `pnpm check` before committing
- **USE** `rg` (ripgrep) instead of `grep` for searching

### Git Commit Messages

Follow conventional commits format:

```
feat: add new feature
fix: fix bug in X
docs: update documentation
test: add tests for Y
refactor: refactor Z
chore: update dependencies
```

## Pull Request Process

1. **Fork and Clone**

   ```bash
   git clone https://github.com/your-username/lsmcp.git
   cd lsmcp
   git remote add upstream https://github.com/mizchi/lsmcp.git
   ```

2. **Create Branch**

   ```bash
   git checkout -b feat/my-feature
   # or
   git checkout -b fix/issue-123
   ```

3. **Make Changes**

   - Write code
   - Add tests
   - Update documentation if needed

4. **Test and Lint**

   ```bash
   pnpm build
   pnpm test
   pnpm check
   ```

5. **Commit and Push**

   ```bash
   git add .
   git commit -m "feat: add amazing feature"
   git push origin feat/my-feature
   ```

6. **Create Pull Request**
   - Target the `main` branch
   - Provide clear description
   - Reference any related issues

### PR Review Checklist

- [ ] Tests pass (`pnpm test`)
- [ ] Format, lint and types pass (`pnpm check`)
- [ ] Documentation is updated (if needed)
- [ ] Commit messages follow conventions

## Advanced Configuration

### Using Configuration Files

Create `.lsmcp/config.json` in your project:

```json
{
  "$schema": "../node_modules/@mizchi/lsmcp/lsmcp.schema.json",
  "preset": "typescript",
  "settings": {
    "indexConcurrency": 10
  },
  "bin": "custom-lsp-server",
  "args": ["--stdio"],
  "initializationOptions": {
    "customOption": true
  }
}
```

### Environment Variables

```bash
# Debug logging
LSMCP_DEBUG=1 pnpm test
```

## Getting Help

- **Issues**: [GitHub Issues](https://github.com/mizchi/lsmcp/issues)
- **Discussions**: [GitHub Discussions](https://github.com/mizchi/lsmcp/discussions)
- **Documentation**: [README.md](README.md), [CLAUDE.md](CLAUDE.md)

## License

By contributing to lsmcp, you agree that your contributions will be licensed under the MIT License.
