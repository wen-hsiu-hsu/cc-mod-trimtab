# Remove tool-guard

- Status: accepted
- Date: 2026-12-07

`tool-guard` held commands that lose work (`git reset --hard`, force pushes, `rm -rf`, migrations), previewed what they would lose, and checked commit subjects. Its author turned it off on 2026-11-04 and did not miss it: in the 2026-12-07 usage review, 24 of the 26 transcripts that named it only did so because a memory mentioned it, not because it fired. Claude Code's own permission prompts and auto-mode classifier already stop most of these commands, and the repo's commit format is checked by a repo hook. Keeping it means keeping a pane, a shell tokenizer and a confirm flow up to date with every API change for a mod nobody runs.

Decided:

- `mods/tool-guard/` and its docs are deleted; it leaves `marketplace.json` and the `all` bundle (`all` 0.2.0).
- The ROADMAP items that built on it (bash-edit-snapshot, cmd-rewrite, learned guards) move to "not doing".
- `CONFIRM` stays in the shared `ui.tsx` copies; removing it from every copy would touch mods that have nothing to do with this change.

Considered: keeping it off by default. Rejected for the same reason as [ADR 0034](0034-read-built-in-memory-drop-rule-promotion.md): code kept for a path nothing uses still has to be maintained.

Consequences:

- Users who installed `tool-guard@cc-mod-trimtab` should uninstall it; the marketplace no longer lists it, so it receives no updates. Its settings and store entries do nothing and can be deleted.
- ADRs that mention `tool-guard` stay as written; they record what was decided at the time.
