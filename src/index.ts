#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";
import { Vault } from "./vault.js";

interface CliOptions {
  vault?: string;
  allowConfig: boolean;
}

function printUsage(): void {
  console.error(
    [
      "obsidian-local-mcp - expose an Obsidian vault as MCP tools (stdio)",
      "",
      "Usage: obsidian-local-mcp [--vault <path>] [--allow-config]",
      "",
      "Options:",
      "  --vault, -v <path>   Vault root (falls back to OBSIDIAN_VAULT_PATH env var).",
      "  --allow-config       Permit access to .obsidian/ (default: blocked).",
      "                       Also enabled by OBSIDIAN_ALLOW_CONFIG=1.",
      "  -h, --help           Show this help.",
    ].join("\n"),
  );
}

function parseArgs(argv: string[]): CliOptions {
  let vault: string | undefined;
  let allowConfig = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--vault" || arg === "-v") {
      vault = argv[++i];
      if (!vault) {
        console.error("Error: --vault requires a path argument.");
        process.exit(1);
      }
    } else if (arg.startsWith("--vault=")) {
      vault = arg.slice("--vault=".length);
    } else if (arg === "--allow-config") {
      allowConfig = true;
    } else if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    } else {
      console.error(`Error: unknown argument "${arg}".`);
      printUsage();
      process.exit(1);
    }
  }
  if (!vault && process.env.OBSIDIAN_VAULT_PATH) {
    vault = process.env.OBSIDIAN_VAULT_PATH;
  }
  if (process.env.OBSIDIAN_ALLOW_CONFIG === "1" || process.env.OBSIDIAN_ALLOW_CONFIG === "true") {
    allowConfig = true;
  }
  return { vault, allowConfig };
}

async function main(): Promise<void> {
  const { vault: vaultArg, allowConfig } = parseArgs(process.argv.slice(2));
  if (!vaultArg) {
    console.error("Error: no vault specified. Pass --vault <path> or set OBSIDIAN_VAULT_PATH.");
    process.exit(1);
  }

  const vault = await Vault.open(vaultArg, allowConfig);
  const server = createServer(vault);
  await server.connect(new StdioServerTransport());
  // Startup note goes to stderr: stdout carries the MCP protocol.
  console.error(
    `obsidian-local-mcp ready - vault: ${vault.root}${allowConfig ? " (config access enabled)" : ""}`,
  );
}

main().catch((e) => {
  console.error((e as Error).message ?? e);
  process.exit(1);
});
