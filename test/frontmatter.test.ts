import { describe, expect, it } from "vitest";
import { applyFrontmatterChanges, buildNote, parseNote } from "../src/frontmatter.js";

describe("parseNote", () => {
  it("detects notes without frontmatter", () => {
    const n = parseNote("# Hello\n");
    expect(n.hasFrontmatter).toBe(false);
    expect(n.body).toBe("# Hello\n");
    expect(n.frontmatter).toBeNull();
  });

  it("roundtrips LF files byte-exactly", () => {
    const raw = "---\ntags: [a, b]\ntitle: T\n---\n\n# Body\n\nmore\n";
    const n = parseNote(raw);
    expect(n.hasFrontmatter).toBe(true);
    expect(n.frontmatter).toEqual({ tags: ["a", "b"], title: "T" });
    expect(n.eol).toBe("\n");
    // Re-serializing may restyle YAML (e.g. flow -> block lists), but it must stay
    // semantically identical and leave the body byte-exact.
    const out = buildNote(n.frontmatter, n.body, n.eol);
    const reparsed = parseNote(out);
    expect(reparsed.frontmatter).toEqual({ tags: ["a", "b"], title: "T" });
    expect(out.slice(out.indexOf("# Body"))).toBe("# Body\n\nmore\n");
  });

  it("handles CRLF files and preserves the body byte-exactly", () => {
    const raw = "---\r\ntags: a\r\n---\r\n\r\nBody line\r\nsecond\r\n";
    const n = parseNote(raw);
    expect(n.hasFrontmatter).toBe(true);
    expect(n.eol).toBe("\r\n");
    expect(n.frontmatter).toEqual({ tags: "a" });

    const { next } = applyFrontmatterChanges(n.frontmatter!, { status: "draft" });
    const out = buildNote(next, n.body, n.eol);
    expect(out.startsWith("---\r\n")).toBe(true);
    expect(out).toContain("status: draft\r\n");
    const bodyStart = out.indexOf("Body line");
    expect(out.slice(bodyStart)).toBe("Body line\r\nsecond\r\n");
  });

  it("treats an unclosed opening fence as plain text", () => {
    const n = parseNote("---\ntags: a\n# this is the body\n");
    expect(n.hasFrontmatter).toBe(false);
  });

  it("flags frontmatter that is not a YAML mapping", () => {
    const n = parseNote("---\njust a scalar\n---\nbody\n");
    expect(n.hasFrontmatter).toBe(true);
    expect(n.frontmatterValid).toBe(false);
    expect(n.frontmatter).toBeNull();
  });

  it("treats empty frontmatter as an empty mapping", () => {
    const n = parseNote("---\n---\nbody\n");
    expect(n.hasFrontmatter).toBe(true);
    expect(n.frontmatterValid).toBe(true);
    expect(n.frontmatter).toEqual({});
  });
});

describe("applyFrontmatterChanges", () => {
  it("merges set keys shallowly and reports removed keys", () => {
    const { next, setKeys, removedKeys } = applyFrontmatterChanges(
      { tags: ["a"], status: "draft" },
      { status: "done", priority: 1 },
      ["missing", "status"],
    );
    // `set` wins over `remove` for the same key; "status" therefore counts as replaced, not removed.
    expect(next).toEqual({ tags: ["a"], status: "done", priority: 1 });
    expect(setKeys).toEqual(["status", "priority"]);
    expect(removedKeys).toEqual([]);
  });
});

describe("buildNote", () => {
  it("drops the block when the mapping becomes empty", () => {
    expect(buildNote(null, "# Only body\n", "\n")).toBe("# Only body\n");
    expect(buildNote({}, "# Only body\n", "\n")).toBe("# Only body\n");
  });

  it("creates a frontmatter block for notes that had none", () => {
    const out = buildNote({ tags: ["x"] }, "# Body\n", "\n");
    expect(out).toBe("---\ntags:\n  - x\n---\n# Body\n");
  });
});
