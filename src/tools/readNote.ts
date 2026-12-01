import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Vault } from "../vault.js";
import { errorResult, readNoteOrThrow } from "./shared.js";

export function registerReadNote(server: McpServer, vault: Vault): void {
  server.registerTool(
    "read_note",
    {
      title: "Read note",
      description: "Read the full content of a note in the Obsidian vault (UTF-8), including its YAML frontmatter if present.",
      inputSchema: {
        path: z.string().describe("Vault-relative path of the note, e.g. 'Projects/Ideas.md'"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ path: notePath }) => {
      try {
        const { rel, abs } = vault.resolve(notePath);
        const content = await readNoteOrThrow(vault, abs, rel);
        return { content: [{ type: "text", text: content }] };
      } catch (e) {
        return errorResult(e);
      }
    },
  );
}
