import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Vault } from "../vault.js";
import { errorResult } from "./shared.js";

export function registerListNotes(server: McpServer, vault: Vault): void {
  server.registerTool(
    "list_notes",
    {
      title: "List notes",
      description:
        "Recursively list Markdown notes in the Obsidian vault as sorted, vault-relative paths. " +
        "Hidden folders (.obsidian/, .trash/, etc.) are excluded.",
      inputSchema: {
        folder: z
          .string()
          .optional()
          .describe("Optional folder to list, relative to the vault root (e.g. 'Projects'). Omit for the whole vault."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ folder }) => {
      try {
        const notes = await vault.listNotes(folder);
        const text =
          notes.length === 0 ? "No notes found." : `${notes.length} note(s):\n${notes.join("\n")}`;
        return { content: [{ type: "text", text }] };
      } catch (e) {
        return errorResult(e);
      }
    },
  );
}
