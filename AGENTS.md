# Obsidian Local MCP — Session protocol

> Standalone MCP server exposing an Obsidian vault as tools to any MCP-capable agent — read/write/search/organize notes without Obsidian running. Published to npm as `obsidian-local-mcp`.
> Repo: https://github.com/davidcastaneda838/obsidian-local-mcp
> Obsidian hub: `F:\MyVault\Projects\Obsidian Local MCP\`
> Progress source of truth: `status.md` in this repo (the vault copy is only a reading snapshot).

## Non-negotiable rules

1. At session start, BEFORE any work: read `status.md` and run `git log --oneline -15`.
   Briefly report where the project stands, then continue from the first unchecked item in "Next up".
2. Work ONE step at a time. A step is small: a few files, one clear outcome, verifiable in one sitting.
3. After completing a step:
   - Check it off in `status.md` with a one-line note of what was actually done.
   - Move the next task into "In progress" BEFORE starting it.
   - Commit exactly once: `step N: <short description>`.
4. If your context is running low or the session is ending: update `status.md` FIRST.
   "In progress" must describe exactly where you stopped and what the next session should do.
   A half-updated `status.md` is the only unforgivable mistake.
5. Never re-litigate decisions recorded in "Conventions & decisions". If a decision must
   change, update the entry with a dated note explaining why.
6. Keep "Next up" to ~10 detailed steps max. Put coarser items in "Backlog". When
   "Next up" empties, break down the next backlog phase.
7. Record any useful build/run/test commands in "How to run / verify" the moment you discover them.
8. Do not create planning documents outside `status.md`; it is the single tracker.
