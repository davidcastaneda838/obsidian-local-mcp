import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Vault } from "../vault.js";
import { VaultError } from "../vault.js";
import { detectEol, truncate } from "../util.js";
import { errorResult, readNoteOrThrow } from "./shared.js";

interface EditPlan {
  old: string;
  new: string;
  count: number;
  replaceAll: boolean;
}

function countOccurrences(haystack: string, needle: string): number {
  let n = 0;
  let i = 0;
  while ((i = haystack.indexOf(needle, i)) !== -1) {
    n++;
    i += needle.length;
  }
  return n;
}

export function registerEditNote(server: McpServer, vault: Vault): void {
  server.registerTool(
    "edit_note",
    {
      title: "Edit note",
      description:
        "Apply exact string replacements to a note. All edits are validated first and applied atomically: " +
        "if any old_string matches 0 places (or more than 1, unless replace_all is true), nothing is written.",
      inputSchema: {
        path: z.string().describe("Vault-relative path of the note to edit"),
        edits: z
          .array(
            z.object({
              old_string: z.string().describe("Exact text to find (must match unless replace_all is true)"),
              new_string: z.string().describe("Replacement text"),
            }),
          )
          .min(1)
          .describe("List of old/new replacement pairs, applied in order"),
        replace_all: z
          .boolean()
          .default(false)
          .describe("Replace every occurrence of each old_string instead of erroring on multiple matches"),
      },
    },
    async ({ path: notePath, edits, replace_all }) => {
      try {
        const { rel, abs } = vault.resolve(notePath);
        const raw = await readNoteOrThrow(vault, abs, rel);
        const eol = detectEol(raw);

        // Validate every edit against the original content first (atomicity).
        const plans: EditPlan[] = [];
        for (const [i, edit] of edits.entries()) {
          if (edit.old_string === edit.new_string) {
            throw new VaultError(`Edit ${i + 1}: old_string and new_string are identical.`);
          }
          let oldStr = edit.old_string;
          let count = countOccurrences(raw, oldStr);
          // The file may use CRLF while the agent wrote LF newlines: retry with the file's EOL.
          if (count === 0 && eol === "\r\n" && oldStr.includes("\n")) {
            const crlf = oldStr.replace(/\r?\n/g, "\r\n");
            const crlfCount = countOccurrences(raw, crlf);
            if (crlfCount > 0) {
              oldStr = crlf;
              count = crlfCount;
            }
          }
          if (count === 0) {
            throw new VaultError(
              `Edit ${i + 1}: old_string not found in ${rel}:\n---\n${truncate(oldStr, 300)}\n---`,
            );
          }
          if (count > 1 && !replace_all) {
            throw new VaultError(
              `Edit ${i + 1}: old_string matches ${count} places in ${rel}. Include more surrounding text to ` +
                "make it unique, or pass replace_all: true.",
            );
          }
          let newStr = edit.new_string;
          if (eol === "\r\n") newStr = newStr.replace(/\r?\n/g, "\r\n");
          plans.push({ old: oldStr, new: newStr, count, replaceAll: replace_all });
        }

        // Apply sequentially; edits never interleave thanks to read-modify-write below.
        let working = raw;
        for (const plan of plans) {
          if (plan.replaceAll) {
            working = working.split(plan.old).join(plan.new);
          } else {
            const idx = working.indexOf(plan.old);
            if (idx !== -1) {
              working = working.slice(0, idx) + plan.new + working.slice(idx + plan.old.length);
            }
          }
        }

        if (working !== raw) {
          await vault.writeNote(abs, working);
        }
        const applied = plans.reduce((n, p) => n + (p.replaceAll ? p.count : 1), 0);
        return {
          content: [
            { type: "text", text: `Updated ${rel}: ${applied} replacement(s) across ${plans.length} edit(s).` },
          ],
        };
      } catch (e) {
        return errorResult(e);
      }
    },
  );
}
