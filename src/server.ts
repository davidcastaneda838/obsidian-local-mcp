import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Vault } from "./vault.js";
import { registerListNotes } from "./tools/listNotes.js";
import { registerReadNote } from "./tools/readNote.js";
import { registerSearchNotes } from "./tools/searchNotes.js";
import { registerCreateNote } from "./tools/createNote.js";
import { registerEditNote } from "./tools/editNote.js";
import { registerMoveNote } from "./tools/moveNote.js";
import { registerDeleteNote } from "./tools/deleteNote.js";
import { registerManageFrontmatter } from "./tools/manageFrontmatter.js";

export const SERVER_NAME = "obsidian-local-mcp";
export const SERVER_VERSION = "0.1.0";

export function createServer(vault: Vault): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  registerListNotes(server, vault);
  registerReadNote(server, vault);
  registerSearchNotes(server, vault);
  registerCreateNote(server, vault);
  registerEditNote(server, vault);
  registerMoveNote(server, vault);
  registerDeleteNote(server, vault);
  registerManageFrontmatter(server, vault);
  return server;
}
