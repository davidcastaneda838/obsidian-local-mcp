import * as path from "node:path";
import * as fsp from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Vault } from "../vault.js";
import { VaultError } from "../vault.js";
import { basenameNoExt, stripMd } from "../util.js";
import { parseWikilinks, resolveLinkTarget, rewriteLinksForMove } from "../wikilinks.js";
import { errorResult } from "./shared.js";

/** Count links in `content` that are ambiguous but plausibly meant the moved file. */
function countAmbiguousRefs(content: string, oldNoExt: string, preNoExt: string[]): number {
  const base = basenameNoExt(oldNoExt);
  let n = 0;
  for (const link of parseWikilinks(content)) {
    if (resolveLinkTarget(link.target, preNoExt) !== "ambiguous") continue;
    if (link.target === base || link.target.endsWith("/" + base)) n++;
  }
  return n;
}

export function registerMoveNote(server: McpServer, vault: Vault): void {
  server.registerTool(
    "move_note",
    {
      title: "Move note",
      description:
        "Move/rename a note within the vault. With update_links (default true), every [[wikilink]] in the " +
        "vault that resolves to the old path is rewritten to the new path using Obsidian's " +
        "shortest-unique-path semantics; ambiguous links are left untouched and reported.",
      inputSchema: {
        from: z.string().describe("Vault-relative path of the note to move, e.g. 'Projects/Old Name.md'"),
        to: z.string().describe("New vault-relative path, e.g. 'Archive/New Name.md'"),
        update_links: z
          .boolean()
          .default(true)
          .describe("Rewrite [[wikilinks]] across the vault so they keep pointing at the moved note"),
      },
    },
    async ({ from, to, update_links }) => {
      try {
        const src = vault.resolve(from);
        const dst = vault.resolve(to);
        if (src.rel === dst.rel) {
          throw new VaultError("Source and destination paths are the same.");
        }
        if (!(await vault.exists(src.abs))) {
          throw new VaultError(`Note not found: ${src.rel}`);
        }
        if (await vault.exists(dst.abs)) {
          throw new VaultError(`Destination already exists: ${dst.rel}`);
        }

        const preFiles = await vault.listNotes();
        const preNoExt = preFiles.map(stripMd);
        const oldNoExt = stripMd(src.rel);
        const newNoExt = stripMd(dst.rel);
        const postNoExt = preNoExt.map((f) => (f === oldNoExt ? newNoExt : f));

        // Plan rewrites against the pre-move link graph.
        const rewrites: Array<{ rel: string; abs: string; content: string; count: number }> = [];
        let ambiguous = 0;
        if (update_links) {
          for (const rel of preFiles) {
            const abs = path.join(vault.root, rel);
            const content = await fsp.readFile(abs, "utf8").catch(() => null);
            if (content === null) continue;
            ambiguous += countAmbiguousRefs(content, oldNoExt, preNoExt);
            const result = rewriteLinksForMove(content, oldNoExt, newNoExt, preNoExt, postNoExt);
            if (result.rewritten > 0) {
              rewrites.push({ rel, abs, content: result.content, count: result.rewritten });
            }
          }
        }

        await vault.moveFile(src.abs, dst.abs);
        for (const rw of rewrites) {
          // If the moved note links to itself by path, write its new content at the new location.
          const absToWrite = rw.rel === src.rel ? dst.abs : rw.abs;
          await vault.writeNote(absToWrite, rw.content);
        }

        const total = rewrites.reduce((n, r) => n + r.count, 0);
        let text = `Moved ${src.rel} → ${dst.rel}`;
        if (update_links) {
          text += `; rewrote ${total} link(s) in ${rewrites.length} note(s)`;
          if (ambiguous > 0) {
            text += `; ${ambiguous} ambiguous link(s) named "${basenameNoExt(oldNoExt)}" were left untouched`;
          }
        }
        return { content: [{ type: "text", text }] };
      } catch (e) {
        return errorResult(e);
      }
    },
  );
}
