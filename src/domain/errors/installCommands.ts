/** How to install the language server of each built-in preset */
const INSTALL_COMMANDS: Record<string, string> = {
  typescript: "npm install -g typescript typescript-language-server",
  tsgo: "npm install -g @typescript/native-preview",
  deno: "curl -fsSL https://deno.land/install.sh | sh",
  pyright: "npm install -g pyright",
  ruff: "pip install ruff",
  "rust-analyzer": "rustup component add rust-analyzer",
  gopls: "go install golang.org/x/tools/gopls@latest",
  fsharp: "dotnet tool install -g fsautocomplete",
  moonbit: "curl -fsSL https://cli.moonbitlang.com/install/unix.sh | bash",
  hls: "ghcup install hls",
  ocaml: "opam install ocaml-lsp-server",
};

/** Undefined for servers that do not come from a built-in preset */
export function getInstallCommand(presetId: string): string | undefined {
  return INSTALL_COMMANDS[presetId];
}
