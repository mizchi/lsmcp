# Tests

- `unit/`, `indexer/`: unit tests, with those next to the code in `src/` and `packages/`
- `integration/`: tests of the MCP server, see [integration/README.md](integration/README.md)
- `languages/`: tests with the language server of each language, which has to be installed. See [CONTRIBUTING.md](../CONTRIBUTING.md)
- `fixtures/`: the projects that these use

```bash
# Unit and integration tests
pnpm test

# One file
pnpm exec vp test run tests/integration/mcpClient.test.ts
```

The integration tests run the server in `dist/`, so run `pnpm build` first when you start one of them alone.

## Calling the server from a script

```typescript
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "my-client", version: "1.0.0" });
await client.connect(
  new StdioClientTransport({
    command: "node",
    args: ["dist/lsmcp.js", "-p", "typescript"],
  }),
);

const { tools } = await client.listTools();
console.log(tools.map((tool) => tool.name));

const result = await client.callTool({
  name: "search_symbols",
  arguments: { root: process.cwd(), query: "SymbolIndex", kind: "Class" },
});
console.log(result.content);

await client.close();
```
