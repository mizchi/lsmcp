import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { spawn } from "child_process";
import type { LSPClient } from "@internal/lsp-client";
import { pathToFileURL } from "url";
import { mkdir, rm, writeFile } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";

const TEST_DIR = join(tmpdir(), "lsmcp-completion-test");
const TEST_FILE = join(TEST_DIR, "test.ts");
const TEST_FILE_URI = pathToFileURL(TEST_FILE).toString();

// Test content with various completion scenarios
const TEST_CONTENT = `// Test file for completions
import { readFile } from "fs/promises";

interface Person {
  name: string;
  age: number;
  address?: {
    street: string;
    city: string;
  };
}

class Calculator {
  add(a: number, b: number): number {
    return a + b;
  }
  
  subtract(a: number, b: number): number {
    return a - b;
  }
}

const person: Person = {
  name: "John",
  age: 30,
};

// Test member access
person.

// Test method access
const calc = new Calculator();
calc.

// Test string methods
const message = "Hello, World!";
message.

// Test import completion (type "readF" to get readFile suggestion)
read

// Test interface property completion
const address = person.
`;

describe("Completion Integration Tests", () => {
  beforeAll(async () => {
    // Create test directory and file
    await mkdir(TEST_DIR, { recursive: true });
    await writeFile(TEST_FILE, TEST_CONTENT);
  });

  afterAll(async () => {
    // Clean up
    await rm(TEST_DIR, { recursive: true, force: true });
  });

  describe("typescript-language-server", () => {
    let client: LSPClient;

    beforeAll(async () => {
      try {
        // Spawn TypeScript Language Server process
        const lspProcess = spawn(
          "npx",
          ["typescript-language-server", "--stdio"],
          {
            cwd: process.cwd(), // Use project root instead of test dir
          },
        );

        // Create and initialize LSP client
        const { createLSPClient } = await import("@internal/lsp-client");
        const lspClient = createLSPClient({
          process: lspProcess,
          rootPath: process.cwd(),
          languageId: "typescript",
        });
        await lspClient.start();
        client = lspClient;

        // Open the test document
        client.openDocument(TEST_FILE_URI, TEST_CONTENT);

        // Wait a bit for the server to analyze the file
        await new Promise((resolve) => setTimeout(resolve, 1000));
      } catch (error) {
        console.warn(
          "typescript-language-server initialization failed:",
          error,
        );
      }
    });

    afterAll(async () => {
      if (client) {
        await client.stop();
      }
    });

    it("should provide object property completions", async () => {
      // Find the position after "person."
      const lines = TEST_CONTENT.split("\n");
      const lineIndex = lines.findIndex((line) => line === "person.");
      const character = 7; // After the dot

      const completions = await client.getCompletion(TEST_FILE_URI, {
        line: lineIndex,
        character,
      });

      expect(completions.length).toBeGreaterThan(0);

      // Should include Person interface properties
      const labels = completions.map((c: any) => c.label);
      expect(labels).toContain("name");
      expect(labels).toContain("age");
      expect(labels).toContain("address?");
    });

    it("should provide method completions", async () => {
      // Find the position after "calc."
      const lines = TEST_CONTENT.split("\n");
      const lineIndex = lines.findIndex((line) => line === "calc.");
      const character = 5; // After the dot

      const completions = await client.getCompletion(TEST_FILE_URI, {
        line: lineIndex,
        character,
      });

      const labels = completions.map((c: any) => c.label);
      expect(labels).toContain("add");
      expect(labels).toContain("subtract");
    });

    it("should provide string method completions", async () => {
      // Find the position after "message."
      const lines = TEST_CONTENT.split("\n");
      const lineIndex = lines.findIndex((line) => line === "message.");
      const character = 8; // After the dot

      const completions = await client.getCompletion(TEST_FILE_URI, {
        line: lineIndex,
        character,
      });

      const labels = completions.map((c: any) => c.label);
      expect(labels).toContain("charAt");
      expect(labels).toContain("substring");
      expect(labels).toContain("toLowerCase");
      expect(labels).toContain("toUpperCase");
    });
  });

  describe("tsgo", () => {
    let client: LSPClient;

    beforeAll(async () => {
      try {
        // Spawn tsgo process
        const lspProcess = spawn("npx", ["tsgo", "--lsp", "--stdio"], {
          cwd: process.cwd(),
          shell: process.platform === "win32", // Use shell on Windows
        });

        // Create and initialize LSP client
        const { createLSPClient } = await import("@internal/lsp-client");
        const lspClient = createLSPClient({
          process: lspProcess,
          rootPath: process.cwd(),
          languageId: "typescript",
        });
        await lspClient.start();
        client = lspClient;

        // Open the test document
        client.openDocument(TEST_FILE_URI, TEST_CONTENT);

        // Wait a bit for the server to analyze the file
        await new Promise((resolve) => setTimeout(resolve, 1000));
      } catch (error) {
        console.warn("tsgo not available, skipping tests:", error);
      }
    });

    afterAll(async () => {
      if (client) {
        await client.stop();
      }
    });

    it("should provide object property completions", async () => {
      const lines = TEST_CONTENT.split("\n");
      const lineIndex = lines.findIndex((line) => line === "person.");
      const character = 7;

      const completions = await client.getCompletion(TEST_FILE_URI, {
        line: lineIndex,
        character,
      });

      expect(completions.length).toBeGreaterThan(0);

      const labels = completions.map((c: any) => c.label);
      expect(labels).toContain("name");
      expect(labels).toContain("age");
    });

    it("should handle tsgo-specific response format", async () => {
      const lines = TEST_CONTENT.split("\n");
      const lineIndex = lines.findIndex((line) => line === "calc.");
      const character = 5;

      const completions = await client.getCompletion(TEST_FILE_URI, {
        line: lineIndex,
        character,
      });

      // tsgo might return completions in a different format
      // but our handler should normalize them
      expect(Array.isArray(completions)).toBe(true);
      expect(completions.length).toBeGreaterThan(0);
    });
  });
});
