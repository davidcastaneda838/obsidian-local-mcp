import * as fsp from "node:fs/promises";
import type { Vault } from "../vault.js";
import { VaultError } from "../vault.js";

/** Map any thrown error to an MCP error result with a readable message. */
export function errorResult(e: unknown): {
  isError: true;
  content: Array<{ type: "text"; text: string }>;
} {
  const message =
    e instanceof VaultError
      ? e.message
      : e instanceof Error
        ? e.message
        : String(e);
  return { isError: true, content: [{ type: "text", text: `Error: ${message}` }] };
}

/** Read a note, mapping ENOENT to a friendly VaultError. */
export async function readNoteOrThrow(vault: Vault, abs: string, rel: string): Promise<string> {
  try {
    return await fsp.readFile(abs, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      throw new VaultError(`Note not found: ${rel}`);
    }
    throw e;
  }
}
