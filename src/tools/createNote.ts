import * as path from "node:path";
import * as fsp from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Vault } from "../vault.js";
import { VaultError } from "../vault.js";
import { detectEol } from "../util.js";
import { buildNote, parseNote } from "../frontmatter.js";
import { errorResult } from "./shared.js";

export function registerCreateNote(server: McpServer, vault: Vault): void {
  server.registerTool(
    "create_note",
    {
      title: "Create note",
      description:
        "Create a new note in the Obsidian vault. Parent folders are created automatically. " +
        "Refuses to overwrite an existing note unless overwrite: true.",
      inputSchema: {
        path: z.string().describe("Vault-relative path for the new note, e.g. 'Projects/Ideas.md'"),
        content: z.string().describe("Markdown body of the note (without frontmatter)"),
        frontmatter: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("Optional YAML frontmatter as a JSON object, e.g. { \"tags\": [\"a\", \"b\"] }"),
        overwrite: z.boolean().default(false).describe("Replace the note if it already exists"),
      },
    },
    async ({ path: notePath, content, frontmatter, overwrite }) => {
      try {
        const { rel, abs } = vault.resolve(notePath);
        if (!overwrite && (await vault.exists(abs))) {
          throw new VaultError(`Note already exists: ${rel}. Pass overwrite: true to replace it.`);
        }
        if (frontmatter && parseNote(content).hasFrontmatter) {
          throw new VaultError(
            "The provided content already contains YAML frontmatter. Pass plain content here and use " +
              "manage_frontmatter afterwards, or drop the frontmatter param - not both.",
          );
        }
        const eol = detectEol(content);
        const final = frontmatter ? buildNote(frontmatter, content, eol) : content;
        await vault.enqueue(async () => {
          await fsp.mkdir(path.dirname(abs), { recursive: true });
          await fsp.writeFile(abs, final, "utf8");
        });
        return {
          content: [{ type: "text", text: `Created ${rel} (${Buffer.byteLength(final, "utf8")} bytes)` }],
        };
      } catch (e) {
        return errorResult(e);
      }
    },
  );
}
