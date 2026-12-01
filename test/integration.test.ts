import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer } from "../src/server.js";
import { Vault, VaultError } from "../src/vault.js";

const fixtureDir = fileURLToPath(new URL("./fixtures/sample-vault", import.meta.url));

let tmpRoot: string;
let vault: Vault;
let client: Client;

async function call(name: string, args: Record<string, unknown>): Promise<CallToolResult> {
  return (await client.callTool({ name, arguments: args })) as CallToolResult;
}

function textOf(result: CallToolResult): string {
  const block = result.content.find((c) => c.type === "text");
  return block && block.type === "text" ? block.text : JSON.stringify(result.content);
}

beforeAll(async () => {
  tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "obsidian-mcp-test-"));
  await fsp.cp(fixtureDir, tmpRoot, { recursive: true });
  vault = await Vault.open(tmpRoot, false);

  client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(clientTransport), createServer(vault).connect(serverTransport)]);
});

afterAll(async () => {
  await client.close();
  await fsp.rm(tmpRoot, { recursive: true, force: true });
});

describe("server", () => {
  it("exposes the eight tools from the spec", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "create_note",
      "delete_note",
      "edit_note",
      "list_notes",
      "manage_frontmatter",
      "move_note",
      "read_note",
      "search_notes",
    ]);
  });
});

describe("guards", () => {
  it("rejects a folder without .obsidian", async () => {
    const empty = await fsp.mkdtemp(path.join(os.tmpdir(), "not-a-vault-"));
    try {
      await expect(Vault.open(empty, false)).rejects.toBeInstanceOf(VaultError);
    } finally {
      await fsp.rm(empty, { recursive: true, force: true });
    }
  });

  it("blocks traversal, .obsidian, and non-md targets", async () => {
    const r = await call("read_note", { path: "../outside.md" });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain("vault");

    const r2 = await call("read_note", { path: ".obsidian/app.json" });
    expect(r2.isError).toBe(true);
    expect(textOf(r2)).toContain(".obsidian");

    const r3 = await call("read_note", { path: "Areas/Home.md/../Home.md" });
    expect(r3.isError ?? false).toBe(false); // normalizes to Areas/Home.md, stays inside

    const r4 = await call("read_note", { path: "Delta.md" });
    expect(r4.isError ?? false).toBe(false);
    const r5 = await call("read_note", { path: ".obsidian/app.json", extra: true });
    expect(r5.isError).toBe(true); // unknown args + blocked path still errors
  });
});

describe("list_notes", () => {
  it("lists recursively, excluding hidden folders", async () => {
    const r = await call("list_notes", {});
    const t = textOf(r);
    expect(t).toContain("Inbox.md");
    expect(t).toContain("Projects/Notes/Gamma.md");
    expect(t).not.toContain(".obsidian");
    expect(t).not.toContain(".trash");
  });

  it("scopes to a folder", async () => {
    const r = await call("list_notes", { folder: "Projects" });
    const t = textOf(r);
    expect(t).toContain("Projects/Alpha.md");
    expect(t).not.toContain("Inbox.md");
  });

  it("errors on a missing folder", async () => {
    const r = await call("list_notes", { folder: "Nope/Missing" });
    expect(r.isError).toBe(true);
  });
});

describe("search_notes", () => {
  it("greps content with file:line output", async () => {
    const r = await call("search_notes", { query: "Roadmap" });
    const t = textOf(r);
    expect(t).toContain("Projects/Alpha.md:");
    expect(t).toContain("Projects/Beta.md:");
  });

  it("supports regex and case-insensitivity by default", async () => {
    const r = await call("search_notes", { query: "delta (root|archive)", regex: true });
    const t = textOf(r);
    expect(t).toContain("Delta.md");
    expect(t).toContain("Archive/Delta.md");
  });

  it("matches filenames and tags", async () => {
    const byName = await call("search_notes", { query: "Gamma", scope: "filename" });
    expect(textOf(byName)).toContain("Projects/Notes/Gamma.md");

    const byTag = await call("search_notes", { query: "triage", scope: "tags" });
    expect(textOf(byTag)).toContain("Inbox.md");
  });

  it("rejects invalid regexes with a clear error", async () => {
    const r = await call("search_notes", { query: "([unclosed", regex: true });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain("Invalid regular expression");
  });
});

describe("create_note", () => {
  it("creates notes with frontmatter and parent folders", async () => {
    const r = await call("create_note", {
      path: "Smoke/Hello.md",
      content: "# Hello\n\nSmoke body.\n",
      frontmatter: { tags: ["smoke"] },
    });
    expect(r.isError ?? false).toBe(false);

    const raw = await fsp.readFile(path.join(tmpRoot, "Smoke", "Hello.md"), "utf8");
    expect(raw).toContain("tags:");
    expect(raw).toContain("# Hello");
  });

  it("refuses to overwrite without overwrite: true", async () => {
    const r = await call("create_note", { path: "Smoke/Hello.md", content: "x" });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain("already exists");

    const ok = await call("create_note", { path: "Smoke/Hello.md", content: "# Replaced\n", overwrite: true });
    expect(ok.isError ?? false).toBe(false);
   const raw = await fsp.readFile(path.join(tmpRoot, "Smoke", "Hello.md"), "utf8");
    expect(raw).not.toContain("tags:");
  });

  it("rejects content that already carries frontmatter plus a frontmatter param", async () => {
    const r = await call("create_note", { path: "Smoke/Dup.md", content: "---\na: 1\n---\nbody", frontmatter: { b: 2 } });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain("frontmatter");
  });
});

describe("edit_note", () => {
  it("applies unique replacements", async () => {
    await call("create_note", { path: "Smoke/Scratch.md", content: "aaa\nbbb\naaa\n" });
    const r = await call("edit_note", { path: "Smoke/Scratch.md", edits: [{ old_string: "bbb", new_string: "ccc" }] });
    expect(r.isError ?? false).toBe(false);
    expect(await fsp.readFile(path.join(tmpRoot, "Smoke", "Scratch.md"), "utf8")).toBe("aaa\nccc\naaa\n");
  });

  it("errors atomically on zero or multiple matches, leaving the file unchanged", async () => {
    const r0 = await call("edit_note", { path: "Smoke/Scratch.md", edits: [{ old_string: "zzz", new_string: "y" }] });
    expect(r0.isError).toBe(true);
    expect(textOf(r0)).toContain("not found");

    const r1 = await call("edit_note", { path: "Smoke/Scratch.md", edits: [{ old_string: "aaa", new_string: "x" }] });
    expect(r1.isError).toBe(true);
    expect(textOf(r1)).toContain("2 places");

    // atomicity: a valid edit paired with a broken one writes nothing
    const r2 = await call("edit_note", {
      path: "Smoke/Scratch.md",
      edits: [
        { old_string: "ccc", new_string: "ok" },
        { old_string: "nope", new_string: "bad" },
      ],
    });
    expect(r2.isError).toBe(true);
    expect(await fsp.readFile(path.join(tmpRoot, "Smoke", "Scratch.md"), "utf8")).toBe("aaa\nccc\naaa\n");
  });

  it("replace_all replaces every occurrence", async () => {
    const r = await call("edit_note", {
      path: "Smoke/Scratch.md",
      edits: [{ old_string: "aaa", new_string: "x" }],
      replace_all: true,
    });
    expect(r.isError ?? false).toBe(false);
    expect(await fsp.readFile(path.join(tmpRoot, "Smoke", "Scratch.md"), "utf8")).toBe("x\nccc\nx\n");
  });

  it("adapts LF old_strings to CRLF files", async () => {
    await call("create_note", { path: "Smoke/Crlf.md", content: "l1\r\nl2\r\n" });
    const r = await call("edit_note", { path: "Smoke/Crlf.md", edits: [{ old_string: "l1\nl2", new_string: "L1\nL2" }] });
    expect(r.isError ?? false).toBe(false);
    expect(await fsp.readFile(path.join(tmpRoot, "Smoke", "Crlf.md"), "utf8")).toBe("L1\r\nL2\r\n");
  });
});

describe("manage_frontmatter", () => {
  it("sets keys without touching the body", async () => {
    const r = await call("manage_frontmatter", { path: "Projects/Alpha.md", set: { status: "done", reviewer: "david" } });
    expect(r.isError ?? false).toBe(false);
    const raw = await fsp.readFile(path.join(tmpRoot, "Projects", "Alpha.md"), "utf8");
    expect(raw).toContain("status: done");
    expect(raw).toContain("reviewer: david");
    expect(raw).toContain("tags:");
    expect(raw).toContain("# Alpha");
    expect(raw).toContain("- Phase 1 done.");
  });

  it("removes keys and drops the block when empty", async () => {
    const r = await call("manage_frontmatter", { path: "Inbox.md", remove: ["tags"] });
    expect(r.isError ?? false).toBe(false);
    const raw = await fsp.readFile(path.join(tmpRoot, "Inbox.md"), "utf8");
    expect(raw.startsWith("---")).toBe(false);
    expect(raw).toContain("# Inbox");
    expect(raw).toContain("[[Projects/Alpha|the alpha project]]"); // body untouched
  });

  it("creates a block on notes without one", async () => {
    const r = await call("manage_frontmatter", { path: "Areas/Home.md", set: { type: "area" } });
    expect(r.isError ?? false).toBe(false);
    const raw = await fsp.readFile(path.join(tmpRoot, "Areas", "Home.md"), "utf8");
    expect(raw.startsWith("---\n")).toBe(true);
    expect(raw).toContain("type: area");
  });

  it("errors when nothing was requested", async () => {
    const r = await call("manage_frontmatter", { path: "Delta.md" });
    expect(r.isError).toBe(true);
  });
});

describe("move_note", () => {
  it("moves the file and rewrites resolvable wikilinks vault-wide", async () => {
    const r = await call("move_note", { from: "Projects/Alpha.md", to: "Archive/Alpha-Renamed.md" });
    expect(r.isError ?? false).toBe(false);
    expect(textOf(r)).toContain("Moved Projects/Alpha.md → Archive/Alpha-Renamed.md");

    // The moved note now lives at the destination.
    const notes = await vault.listNotes();
    expect(notes).toContain("Archive/Alpha-Renamed.md");
    expect(notes).not.toContain("Projects/Alpha.md");

    // Inbox: explicit path link rewritten, alias preserved.
    const inbox = await fsp.readFile(path.join(tmpRoot, "Inbox.md"), "utf8");
    expect(inbox).toContain("[[Archive/Alpha-Renamed|the alpha project]]");

    // Beta: path link + bare basename link both rewritten.
    const beta = await fsp.readFile(path.join(tmpRoot, "Projects", "Beta.md"), "utf8");
    expect(beta).toContain("[[Archive/Alpha-Renamed#Roadmap|alpha plan]]");
    expect(beta).toContain("[[Alpha-Renamed]]");

    // The moved note's own self-reference points at the new path, written at the new location.
    const moved = await fsp.readFile(path.join(tmpRoot, "Archive", "Alpha-Renamed.md"), "utf8");
    expect(moved).toContain("[[Archive/Alpha-Renamed#Roadmap]]");
    expect(moved).toContain("[[Beta|partner note]]"); // other links untouched
  });

  it("leaves ambiguous links untouched and reports them", async () => {
    const r = await call("move_note", { from: "Archive/Delta.md", to: "Archive/Old-Delta.md" });
    expect(r.isError ?? false).toBe(false);
    expect(textOf(r)).toContain("ambiguous link(s)");

    const home = await fsp.readFile(path.join(tmpRoot, "Areas", "Home.md"), "utf8");
    expect(home).toContain("[[Delta]]"); // ambiguous: left alone
    expect(home).toContain("[[Archive/Old-Delta]]"); // path form: rewritten
  });

  it("refuses to overwrite an existing destination", async () => {
    const r = await call("move_note", { from: "Inbox.md", to: "Delta.md" });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain("already exists");
  });
});

describe("delete_note", () => {
  it("soft-deletes into .trash/ and suffixes collisions", async () => {
    const r = await call("delete_note", { path: "Smoke/Hello.md" });
    expect(r.isError ?? false).toBe(false);
    expect(await fsp.readFile(path.join(tmpRoot, ".trash", "Hello.md"), "utf8")).toContain("# Replaced");
    expect(await vault.listNotes()).not.toContain("Smoke/Hello.md");

    // recreate, delete again → suffix
    await call("create_note", { path: "Smoke/Hello.md", content: "# Again\n" });
    const r2 = await call("delete_note", { path: "Smoke/Hello.md" });
    expect(r2.isError ?? false).toBe(false);
    expect(await fsp.readFile(path.join(tmpRoot, ".trash", "Hello (2).md"), "utf8")).toContain("# Again");
  });

  it("errors on a missing note", async () => {
    const r = await call("delete_note", { path: "Smoke/Gone.md" });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain("not found");
  });
});
