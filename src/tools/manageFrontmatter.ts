import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Vault } from "../vault.js";
import { VaultError } from "../vault.js";
import { applyFrontmatterChanges, buildNote, parseNote } from "../frontmatter.js";
import { errorResult, readNoteOrThrow } from "./shared.js";

export function registerManageFrontmatter(server: McpServer, vault: Vault): void {
  server.registerTool(
    "manage_frontmatter",
    {
      title: "Manage frontmatter",
      description:
        "Read/modify a note's YAML frontmatter without touching the body. `set` merges keys " +
        "(top-level replace), `remove` deletes keys. Creates a frontmatter block if the note has none. " +
        "The body is preserved byte-for-byte.",
      inputSchema: {
        path: z.string().describe("Vault-relative path of the note"),
        set: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("Keys to set, e.g. { \"tags\": [\"a\"], \"status\": \"draft\" }"),
        remove: z.array(z.string()).optional().describe("Key names to remove, e.g. [\"draft\"]"),
      },
    },
    async ({ path: notePath, set, remove }) => {
      try {
        if (!set && !remove) {
          throw new VaultError("Nothing to do: provide `set` and/or `remove`.");
        }
        const { rel, abs } = vault.resolve(notePath);
        const raw = await readNoteOrThrow(vault, abs, rel);
        const note = parseNote(raw);

        let current: Record<string, unknown> = {};
        if (note.hasFrontmatter) {
          if (!note.frontmatterValid || !note.frontmatter) {
            throw new VaultError(
              `${rel} has frontmatter that is not a valid YAML mapping; fix it manually first.`,
            );
          }
          current = note.frontmatter;
        } else if (!set || Object.keys(set).length === 0) {
          return {
            content: [{ type: "text", text: `${rel} has no frontmatter and nothing was set - nothing to do.` }],
          };
        }

        const { next, setKeys, removedKeys } = applyFrontmatterChanges(current, set, remove);
        if (setKeys.length === 0 && removedKeys.length === 0) {
          return {
            content: [{ type: "text", text: `No changes: none of the keys to remove exist in ${rel}.` }],
          };
        }
        const out = buildNote(Object.keys(next).length > 0 ? next : null, note.body, note.eol);
        if (out !== raw) {
          await vault.writeNote(abs, out);
        }
        const parts: string[] = [];
        if (setKeys.length > 0) parts.push(`set ${setKeys.join(", ")}`);
        if (removedKeys.length > 0) parts.push(`removed ${removedKeys.join(", ")}`);
        return { content: [{ type: "text", text: `Updated frontmatter of ${rel}: ${parts.join("; ")}.` }] };
      } catch (e) {
        return errorResult(e);
      }
    },
  );
}
