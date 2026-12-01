import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { WriteQueue } from "./queue.js";
import { normalizeRelPath } from "./util.js";

/** Expected, user-facing errors surfaced as tool errors (not crashes). */
export class VaultError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultError";
  }
}

export interface ResolveOptions {
  /** Require the path to point at a `.md` note (default true). Folders pass false. */
  requireMd?: boolean;
}

export class Vault {
  readonly root: string;
  readonly allowConfig: boolean;
  private readonly queue = new WriteQueue();

  private constructor(root: string, allowConfig: boolean) {
    this.root = path.resolve(root);
    this.allowConfig = allowConfig;
  }

  /** Open and validate a vault root (spec §2: must contain `.obsidian/`). */
  static async open(rootInput: string, allowConfig: boolean): Promise<Vault> {
    const root = path.resolve(rootInput);
    let stat: fs.Stats | null = null;
    try {
      stat = await fsp.stat(root);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isDirectory()) {
      throw new VaultError(`Vault path does not exist or is not a directory: ${root}`);
    }
    if (!fs.existsSync(path.join(root, ".obsidian"))) {
      throw new VaultError(
        `"${root}" does not look like an Obsidian vault (no .obsidian folder found).\n` +
          "Point --vault / OBSIDIAN_VAULT_PATH at the root folder of your vault.",
      );
    }
    return new Vault(root, allowConfig);
  }

  /**
   * Resolve a vault-relative input path against the root, enforcing the
   * path-traversal guard and the `.obsidian/` guard (spec §2).
   */
  resolve(input: string, opts: ResolveOptions = {}): { rel: string; abs: string } {
    const requireMd = opts.requireMd ?? true;
    const rel = normalizeRelPath(input, requireMd ? "path" : "folder");
    if (requireMd && !/\.md$/i.test(rel)) {
      throw new VaultError(`Only .md notes are supported, got: "${rel}"`);
    }
    if (rel.split("/")[0].toLowerCase() === ".obsidian" && !this.allowConfig) {
      throw new VaultError(
        'Access to ".obsidian/" is blocked. Pass --allow-config (or set OBSIDIAN_ALLOW_CONFIG=1) to enable it.',
      );
    }
    if (rel === ".") {
      return { rel: "", abs: this.root };
    }
    const abs = path.resolve(this.root, rel);
    if (!abs.startsWith(this.root + path.sep)) {
      throw new VaultError(`Path escapes the vault root: "${input}"`);
    }
    return { rel, abs };
  }

  /** All `.md` notes under (optionally) a folder, as sorted vault-relative posix paths. */
  async listNotes(folder?: string): Promise<string[]> {
    let start = { rel: "", abs: this.root };
    if (folder !== undefined) {
      start = this.resolve(folder, { requireMd: false });
      if (start.rel !== "" && !(await this.isDirectory(start.abs))) {
        throw new VaultError(`Folder not found in vault: "${start.rel}"`);
      }
    }
    const out: string[] = [];
    const walk = async (absDir: string, relDir: string): Promise<void> => {
      let entries: fs.Dirent[];
      try {
        entries = await fsp.readdir(absDir, { withFileTypes: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
        throw e;
      }
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue; // .obsidian, .trash, other hidden dirs
        const childAbs = path.join(absDir, entry.name);
        const childRel = relDir ? `${relDir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          await walk(childAbs, childRel);
        } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
          out.push(childRel);
        }
      }
    };
    await walk(start.abs, start.rel);
    return out.sort((a, b) => a.localeCompare(b));
  }

  async exists(abs: string): Promise<boolean> {
    try {
      await fsp.stat(abs);
      return true;
    } catch {
      return false;
    }
  }

  async isDirectory(abs: string): Promise<boolean> {
    try {
      return (await fsp.stat(abs)).isDirectory();
    } catch {
      return false;
    }
  }

  async readNote(abs: string): Promise<string> {
    return fsp.readFile(abs, "utf8");
  }

  /** Queue a file write so parallel tool calls never interleave (spec §4.3). */
  async writeNote(abs: string, content: string): Promise<void> {
    await this.queue.run(async () => {
      await fsp.writeFile(abs, content, "utf8");
    });
  }

  /** Queue a mkdir + rename so create/edit/move/delete never interleave. */
  async moveFile(fromAbs: string, toAbs: string): Promise<void> {
    await this.queue.run(async () => {
      await fsp.mkdir(path.dirname(toAbs), { recursive: true });
      await fsp.rename(fromAbs, toAbs);
    });
  }

  /** Queue an arbitrary write operation. */
  enqueue<T>(fn: () => Promise<T>): Promise<T> {
    return this.queue.run(fn);
  }
}
