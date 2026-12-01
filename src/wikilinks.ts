import { basenameNoExt, stripMd } from "./util.js";

export interface ParsedWikilink {
  /** True for embeds: `![[Note]]` */
  embed: boolean;
  /** Link target without extension, heading, or alias. "" for self-links like `[[#heading]]`. */
  target: string;
  /** Subpath after `#` (heading name or `^blockid`), if present. */
  heading: string | null;
  /** Display text after `|`, if present. */
  alias: string | null;
  /** True when the author wrote a path form (contains `/`). */
  hadPathSeparator: boolean;
  /** True when the author wrote the `.md` extension explicitly. */
  hadExplicitMd: boolean;
  /** Byte offsets of the full `[[...]]` (excluding a leading `!`) in the source string. */
  index: number;
  end: number;
}

const WIKILINK_RE = /(!?)\[\[([^\][\n]+?)\]\]/g;

/** Parse every wikilink (including embeds) in a note's text. */
export function parseWikilinks(content: string): ParsedWikilink[] {
  const links: ParsedWikilink[] = [];
  for (const m of content.matchAll(WIKILINK_RE)) {
    const embed = m[1] === "!";
    let inner = m[2];

    let alias: string | null = null;
    const pipe = inner.indexOf("|");
    if (pipe !== -1) {
      alias = inner.slice(pipe + 1);
      inner = inner.slice(0, pipe);
    }

    let heading: string | null = null;
    const hash = inner.indexOf("#");
    if (hash !== -1) {
      heading = inner.slice(hash + 1);
      inner = inner.slice(0, hash);
    }

    const trimmed = inner.trim();
    links.push({
      embed,
      target: stripMd(trimmed),
      heading,
      alias,
      hadPathSeparator: trimmed.includes("/"),
      hadExplicitMd: /\.md$/i.test(trimmed),
      index: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
    });
  }
  return links;
}

/**
 * Resolve a link target against the vault's note paths (extensions stripped),
 * using Obsidian's shortest-unique-path semantics:
 *  - path targets match exactly, or as a unique path suffix (`folder/Note`);
 *  - bare targets match a unique basename;
 *  - multiple candidates => "ambiguous" (Obsidian itself cannot resolve these
 *    deterministically, so callers must leave such links alone);
 *  - no candidates => null (broken link).
 */
export function resolveLinkTarget(
  target: string,
  filesNoExt: string[],
): string | "ambiguous" | null {
  if (!target) return null; // self-link like [[#heading]]
  if (target.includes("/")) {
    const exact = filesNoExt.filter((f) => f === target);
    if (exact.length === 1) return exact[0];
    const suffix = filesNoExt.filter((f) => f.endsWith("/" + target));
    if (suffix.length === 1) return suffix[0];
    if (exact.length > 1 || suffix.length > 1) return "ambiguous";
    return null;
  }
  const byBase = filesNoExt.filter((f) => basenameNoExt(f) === target);
  if (byBase.length === 1) return byBase[0];
  if (byBase.length > 1) return "ambiguous";
  return null;
}

/**
 * Shortest path that still uniquely identifies the file after a move:
 * bare basename when unique across the vault, full vault path otherwise.
 */
export function shortestUniqueTarget(newRelNoExt: string, postFilesNoExt: string[]): string {
  const base = basenameNoExt(newRelNoExt);
  const count = postFilesNoExt.filter((f) => basenameNoExt(f) === base).length;
  return count <= 1 ? base : newRelNoExt;
}

export interface MoveRewriteResult {
  content: string;
  rewritten: number;
}

/**
 * Rewrite every link in `content` that resolves to `oldRelNoExt` so that it
 * resolves to `newRelNoExt` instead (spec §4.1).
 *
 * `preFilesNoExt` is the vault's note list *before* the move (used to detect
 * which links point at the old path); `postFilesNoExt` is the list *after*
 * (used to pick a still-unique new target). Handles `[[Note]]`,
 * `[[folder/Note]]`, `[[Note|alias]]`, `[[Note#heading]]`, `[[Note#^block]]`,
 * `![[Note]]` embeds, and explicit `.md` targets.
 */
export function rewriteLinksForMove(
  content: string,
  oldRelNoExt: string,
  newRelNoExt: string,
  preFilesNoExt: string[],
  postFilesNoExt: string[],
): MoveRewriteResult {
  const edits: Array<{ index: number; end: number; text: string }> = [];
  for (const link of parseWikilinks(content)) {
    if (resolveLinkTarget(link.target, preFilesNoExt) !== oldRelNoExt) continue;

    let newTarget: string;
    if (link.hadPathSeparator) {
      // Author wrote an explicit path: keep it explicit (a full path is always unambiguous).
      newTarget = newRelNoExt;
    } else {
      // Bare-basename link: keep it bare while it stays unique vault-wide.
      newTarget = shortestUniqueTarget(newRelNoExt, postFilesNoExt);
    }
    if (link.hadExplicitMd) newTarget += ".md";

    const text =
      (link.embed ? "!" : "") +
      "[[" +
      newTarget +
      (link.heading !== null ? `#${link.heading}` : "") +
      (link.alias !== null ? `|${link.alias}` : "") +
      "]]";
    edits.push({ index: link.index, end: link.end, text });
  }

  let out = content;
  // Apply back-to-front so earlier offsets stay valid.
  for (let i = edits.length - 1; i >= 0; i--) {
    const e = edits[i];
    out = out.slice(0, e.index) + e.text + out.slice(e.end);
  }
  return { content: out, rewritten: edits.length };
}
