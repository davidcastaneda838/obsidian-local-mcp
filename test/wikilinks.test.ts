import { describe, expect, it } from "vitest";
import {
  parseWikilinks,
  resolveLinkTarget,
  rewriteLinksForMove,
  shortestUniqueTarget,
} from "../src/wikilinks.js";

const FILES = [
  "Areas/Home",
  "Archive/Delta",
  "Delta",
  "Inbox",
  "Projects/Alpha",
  "Projects/Beta",
  "Projects/Notes/Gamma",
];

describe("parseWikilinks", () => {
  it("parses every link form, including embeds, aliases, headings, and explicit .md", () => {
    const links = parseWikilinks(
      "a [[Note]] b [[folder/Note|alias]] c ![[Embed]] d [[Note#Head]] e [[Note.md]] f [[#Self]]",
    );
    expect(links).toHaveLength(6);
    expect(links[0]).toMatchObject({
      embed: false,
      target: "Note",
      heading: null,
      alias: null,
      hadPathSeparator: false,
      hadExplicitMd: false,
    });
    expect(links[1]).toMatchObject({ target: "folder/Note", alias: "alias", hadPathSeparator: true });
    expect(links[2]).toMatchObject({ embed: true, target: "Embed" });
    expect(links[3]).toMatchObject({ target: "Note", heading: "Head" });
    expect(links[4]).toMatchObject({ target: "Note", hadExplicitMd: true });
    expect(links[5]).toMatchObject({ target: "", heading: "Self" });
  });

  it("ignores brackets inside code spans only when they are not valid wikilinks", () => {
    // A single [ is not a link; a doubled [[ is.
    expect(parseWikilinks("not a [[Real]] link")).toHaveLength(1);
    expect(parseWikilinks("just [brackets] here")).toHaveLength(0);
  });
});

describe("resolveLinkTarget", () => {
  it("resolves unique basenames", () => {
    expect(resolveLinkTarget("Inbox", FILES)).toBe("Inbox");
    expect(resolveLinkTarget("Gamma", FILES)).toBe("Projects/Notes/Gamma");
  });

  it("resolves exact and suffix path targets", () => {
    expect(resolveLinkTarget("Projects/Alpha", FILES)).toBe("Projects/Alpha");
    expect(resolveLinkTarget("Notes/Gamma", FILES)).toBe("Projects/Notes/Gamma");
  });

  it("reports ambiguity for duplicate basenames (shortest-unique-path semantics)", () => {
    expect(resolveLinkTarget("Delta", FILES)).toBe("ambiguous");
  });

  it("returns null for missing or self targets", () => {
    expect(resolveLinkTarget("Missing", FILES)).toBeNull();
    expect(resolveLinkTarget("", FILES)).toBeNull();
    expect(resolveLinkTarget("Deep/Missing/Path", FILES)).toBeNull();
  });
});

describe("shortestUniqueTarget", () => {
  it("prefers the bare basename when unique after the move", () => {
    const post = FILES.map((f) => (f === "Projects/Alpha" ? "Projects/Alpha2" : f));
    expect(shortestUniqueTarget("Projects/Alpha2", post)).toBe("Alpha2");
  });
  it("falls back to the full path when the basename collides", () => {
    const post = ["X/Dup", "A/Dup", "Keep"];
    expect(shortestUniqueTarget("X/Dup", post)).toBe("X/Dup");
    expect(shortestUniqueTarget("X/Unique", post)).toBe("Unique");
  });
});

describe("rewriteLinksForMove", () => {
  it("rewrites bare, path, embed, and explicit-.md links that resolve to the moved file", () => {
    const content = "[[Alpha]] and [[Projects/Alpha#Roadmap|plan]] and ![[Alpha.md]]";
    const post = FILES.map((f) => (f === "Projects/Alpha" ? "Projects/Alpha2" : f));
    const r = rewriteLinksForMove(content, "Projects/Alpha", "Projects/Alpha2", [...FILES], post);
    expect(r.rewritten).toBe(3);
    expect(r.content).toBe("[[Alpha2]] and [[Projects/Alpha2#Roadmap|plan]] and ![[Alpha2.md]]");
  });

  it("leaves ambiguous links untouched while rewriting resolvable ones", () => {
    const content = "[[Delta]] stays, [[Archive/Delta]] moves";
    const post = FILES.map((f) => (f === "Archive/Delta" ? "Archive/OldDelta" : f));
    const r = rewriteLinksForMove(content, "Archive/Delta", "Archive/OldDelta", [...FILES], post);
    expect(r.rewritten).toBe(1);
    expect(r.content).toBe("[[Delta]] stays, [[Archive/OldDelta]] moves");
  });

  it("keeps links to unrelated notes", () => {
    const post = FILES.map((f) => (f === "Projects/Alpha" ? "Projects/Alpha2" : f));
    const r = rewriteLinksForMove("see [[Beta]] ok", "Projects/Alpha", "Projects/Alpha2", [...FILES], post);
    expect(r.rewritten).toBe(0);
    expect(r.content).toBe("see [[Beta]] ok");
  });

  it("rewrites self-references inside the moved note", () => {
    const content = "see [[Projects/Alpha#Roadmap]]";
    const post = FILES.map((f) => (f === "Projects/Alpha" ? "Projects/Alpha2" : f));
    const r = rewriteLinksForMove(content, "Projects/Alpha", "Projects/Alpha2", [...FILES], post);
    expect(r.content).toBe("see [[Projects/Alpha2#Roadmap]]");
  });

  it("uses the full path when the new basename would be ambiguous", () => {
    const pre = ["Src/Note", "A/Dup"];
    const post = ["X/Dup", "A/Dup"];
    const r = rewriteLinksForMove("[[Note]]", "Src/Note", "X/Dup", pre, post);
    expect(r.content).toBe("[[X/Dup]]");
  });

  it("preserves heading, block refs, and aliases through the rewrite", () => {
    const post = FILES.map((f) => (f === "Projects/Alpha" ? "Projects/Alpha2" : f));
    const content = "[[Projects/Alpha#^block-id|my alias]]";
    const r = rewriteLinksForMove(content, "Projects/Alpha", "Projects/Alpha2", [...FILES], post);
    expect(r.content).toBe("[[Projects/Alpha2#^block-id|my alias]]");
  });
});
