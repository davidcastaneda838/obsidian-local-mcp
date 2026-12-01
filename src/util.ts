import * as path from "node:path";

export type Eol = "\r\n" | "\n";

/** Detect the dominant EOL style of a text buffer ("as found per file"). */
export function detectEol(text: string): Eol {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

/**
 * Normalize a user-supplied vault-relative path to posix form.
 * Throws on absolute paths, drive letters, `..` traversal, and NUL bytes.
 */
export function normalizeRelPath(input: string, label = "path"): string {
  const forward = input.trim().replace(/\\/g, "/");
  if (!forward) {
    throw new Error(`${label} must not be empty`);
  }
  if (/^[a-zA-Z]:/.test(forward) || forward.startsWith("/")) {
    throw new Error(`${label} must be vault-relative, got an absolute path: "${input}"`);
  }
  const normalized = path.posix.normalize(forward);
  if (normalized === ".." || normalized.startsWith("../")) {
    throw new Error(`${label} must stay inside the vault: "${input}"`);
  }
  if (normalized.includes("\0")) {
    throw new Error(`${label} contains invalid characters`);
  }
  return normalized; // may be "." for the vault root itself
}

/** Strip a trailing .md extension (case-insensitive). */
export function stripMd(rel: string): string {
  return rel.replace(/\.md$/i, "");
}

/** Basename of a vault-relative path, without extension. */
export function basenameNoExt(rel: string): string {
  const s = stripMd(rel);
  const i = s.lastIndexOf("/");
  return i === -1 ? s : s.slice(i + 1);
}

/** Escape a literal string for use inside a RegExp. */
export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Truncate a long string for error messages. */
export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)}...`;
}
