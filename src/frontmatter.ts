import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { detectEol, type Eol } from "./util.js";

export interface ParsedNote {
  /** True when the raw text starts with a `---` fence that has a closing `---`. */
  hasFrontmatter: boolean;
  /** True when the frontmatter parsed to a YAML mapping (or was empty). */
  frontmatterValid: boolean;
  /** Parsed frontmatter mapping, or null when absent/invalid. */
  frontmatter: Record<string, unknown> | null;
  /** Raw YAML text between the fences (without fences/newlines). */
  yamlText: string | null;
  /**
   * Everything after the closing fence line's newline, byte-exact.
   * For notes without frontmatter this is the entire raw text.
   */
  body: string;
  /** EOL style used by the fences (and assumed for the file). */
  eol: Eol;
  raw: string;
}

/**
 * Parse a note into frontmatter + body without regexing the body apart
 * (spec §4.2: YAML must stay between the first two `---` lines; the `yaml`
 * package does the parsing, never regex).
 */
export function parseNote(raw: string): ParsedNote {
  const eol = raw.startsWith("---\r\n")
    ? ("\r\n" as Eol)
    : raw.startsWith("---\n")
      ? ("\n" as Eol)
      : detectEol(raw);
  const empty: ParsedNote = {
    hasFrontmatter: false,
    frontmatterValid: false,
    frontmatter: null,
    yamlText: null,
    body: raw,
    eol,
    raw,
  };
  if (!raw.startsWith("---")) return empty;

  const lines = raw.split(eol);
  if (lines[0] !== "---") return empty; // e.g. "---something" glued together

  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trimEnd() !== "---") continue;
    const yamlText = lines.slice(1, i).join(eol);
    const body = lines.slice(i + 1).join(eol);
    let frontmatter: Record<string, unknown> | null = null;
    let frontmatterValid = false;
    try {
      const parsed: unknown = parseYaml(yamlText);
      if (parsed === null || parsed === undefined) {
        frontmatter = {};
        frontmatterValid = true;
      } else if (typeof parsed === "object" && !Array.isArray(parsed)) {
        frontmatter = parsed as Record<string, unknown>;
        frontmatterValid = true;
      }
    } catch {
      // invalid YAML: leave frontmatterValid false, tools surface a clear error
    }
    return { hasFrontmatter: true, frontmatterValid, frontmatter, yamlText, body, eol, raw };
  }
  return empty; // opening fence with no closing fence
}

/**
 * Rebuild a note from a frontmatter mapping + body. Pass fm = null (or an
 * empty object) to emit a note without a frontmatter block. The body is
 * inserted byte-exact; the frontmatter is re-serialized with the file's EOL.
 */
export function buildNote(fm: Record<string, unknown> | null, body: string, eol: Eol): string {
  if (!fm || Object.keys(fm).length === 0) return body;
  let yamlOut = stringifyYaml(fm, { lineWidth: 0 });
  if (eol === "\r\n") yamlOut = yamlOut.replace(/\r?\n/g, "\r\n");
  return `---${eol}${yamlOut}---${eol}${body}`;
}

/** Shallow-merge `set` keys and remove `remove` keys from a mapping. */
export function applyFrontmatterChanges(
  current: Record<string, unknown>,
  set?: Record<string, unknown>,
  remove?: string[],
): { next: Record<string, unknown>; setKeys: string[]; removedKeys: string[] } {
  const next = { ...current };
  const removeKeys = remove ?? [];
  const setKeys = Object.keys(set ?? {});
  // Removals apply first, so a key present in both `set` and `remove` ends up set.
  for (const key of removeKeys) delete next[key];
  for (const key of setKeys) next[key] = (set as Record<string, unknown>)[key];
  const removedKeys = removeKeys.filter(
    (k) => !setKeys.includes(k) && Object.prototype.hasOwnProperty.call(current, k),
  );
  return { next, setKeys, removedKeys };
}
