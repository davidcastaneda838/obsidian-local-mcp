import * as path from "node:path";
import * as fsp from "node:fs/promises";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Vault } from "../vault.js";
import { VaultError } from "../vault.js";
import { escapeRegExp } from "../util.js";
import { parseNote } from "../frontmatter.js";
import { errorResult } from "./shared.js";

function buildMatcher(query: string, isRegex: boolean, caseSensitive: boolean): RegExp {
  const flags = caseSensitive ? "" : "i";
  const source = isRegex ? query : escapeRegExp(query);
  try {
    return new RegExp(source, flags);
  } catch (e) {
    throw new VaultError(`Invalid regular expression: ${(e as Error).message}`);
  }
}

/** Tags from YAML frontmatter (`tags` key) plus inline `#hashtags` in the body. */
export function extractTags(content: string): string[] {
  const tags = new Set<string>();
  const note = parseNote(content);
  if (note.frontmatterValid && note.frontmatter) {
    const add = (v: unknown) => {
      if (typeof v === "string") {
        for (const part of v.split(/[,\s]+/)) {
          if (part) tags.add(part.replace(/^#/, ""));
        }
      } else if (Array.isArray(v)) {
        for (const item of v) {
          if (typeof item === "string" && item) tags.add(item.replace(/^#/, ""));
        }
      }
    };
    add(note.frontmatter["tags"]);
  }
  const body = note.hasFrontmatter ? note.body : content;
  for (const m of body.matchAll(/(?:^|[\s(])#([\w][\w/-]*)/g)) {
    tags.add(m[1]);
  }
  return [...tags];
}

async function readOrSkip(vault: Vault, rel: string): Promise<string | null> {
  try {
    return await fsp.readFile(path.join(vault.root, rel), "utf8");
  } catch {
    return null; // file vanished between listing and reading
  }
}

export function registerSearchNotes(server: McpServer, vault: Vault): void {
  server.registerTool(
    "search_notes",
    {
      title: "Search notes",
      description:
        "Search the Obsidian vault. scope 'content' greps note bodies (returns path:line:line-text), " +
        "'filename' matches note paths, 'tags' matches frontmatter tags and inline #hashtags.",
      inputSchema: {
        query: z.string().describe("Text or regex to search for"),
        scope: z
          .enum(["content", "filename", "tags"])
          .default("content")
          .describe("What to search: note bodies, note paths, or tags"),
        regex: z
          .boolean()
          .default(false)
          .describe("Treat query as a regular expression instead of literal text"),
        case_sensitive: z.boolean().default(false).describe("Case-sensitive matching"),
        folder: z.string().optional().describe("Restrict the search to a folder, relative to the vault root"),
        max_results: z
          .number()
          .int()
          .positive()
          .max(1000)
          .default(100)
          .describe("Stop after this many matches"),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ query, scope, regex, case_sensitive, folder, max_results }) => {
      try {
        const matcher = buildMatcher(query, regex, case_sensitive);
        const files = await vault.listNotes(folder);
        const results: string[] = [];
        let truncated = false;

        if (scope === "filename") {
          for (const f of files) {
            if (matcher.test(f)) {
              results.push(f);
              if (results.length >= max_results) {
                truncated = true;
                break;
              }
            }
          }
        } else if (scope === "tags") {
          for (const f of files) {
            const content = await readOrSkip(vault, f);
            if (content === null) continue;
            const tags = extractTags(content);
            if (tags.some((t) => matcher.test(t))) {
              results.push(`${f}: ${tags.join(", ")}`);
              if (results.length >= max_results) {
                truncated = true;
                break;
              }
            }
          }
        } else {
          outer: for (const f of files) {
            const content = await readOrSkip(vault, f);
            if (content === null) continue;
            const lines = content.split(/\r?\n/);
            for (let i = 0; i < lines.length; i++) {
              if (matcher.test(lines[i])) {
                results.push(`${f}:${i + 1}: ${lines[i].trim().slice(0, 200)}`);
                if (results.length >= max_results) {
                  truncated = true;
                  break outer;
                }
              }
            }
          }
        }

        let text = results.length > 0 ? results.join("\n") : "No matches found.";
        if (truncated) text += `\n(results truncated at ${max_results})`;
        return { content: [{ type: "text", text }] };
      } catch (e) {
        return errorResult(e);
      }
    },
  );
}
