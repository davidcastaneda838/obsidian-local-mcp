import * as path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Vault } from "../vault.js";
import { VaultError } from "../vault.js";
import { errorResult } from "./shared.js";

export function registerDeleteNote(server: McpServer, vault: Vault): void {
  server.registerTool(
    "delete_note",
    {
      title: "Delete note",
      description:
        "Soft-delete a note by moving it into the vault-local .trash/ folder (never a hard delete). " +
        "If .trash/ already contains a file with the same name, a numeric suffix is added.",
      inputSchema: {
        path: z.string().describe("Vault-relative path of the note to delete"),
      },
    },
    async ({ path: notePath }) => {
      try {
        const { rel, abs } = vault.resolve(notePath);
        if (!(await vault.exists(abs))) {
          throw new VaultError(`Note not found: ${rel}`);
        }
        const trashDir = path.join(vault.root, ".trash");
        const base = path.basename(abs);
        const ext = path.extname(abs);
        const stem = base.replace(/\.md$/i, "");
        let suffix = 1;
        let destName = `${stem}${ext}`;
        while (await vault.exists(path.join(trashDir, destName))) {
          suffix++;
          destName = `${stem} (${suffix})${ext}`;
        }
        const destAbs = path.join(trashDir, destName);
        await vault.moveFile(abs, destAbs); // also creates .trash/ if missing
        return {
          content: [
            { type: "text", text: `Deleted ${rel} → moved to .trash/${destName} (recoverable, not erased).` },
          ],
        };
      } catch (e) {
        return errorResult(e);
      }
    },
  );
}
