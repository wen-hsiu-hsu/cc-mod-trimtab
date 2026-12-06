# project-memory reads the built-in memory and drops rule promotion

- Status: accepted
- Date: 2026-12-07

Claude Code's built-in auto memory writes into the same folder as `project-memory`, in its own format (`type` nested under `metadata:`, sometimes an empty `name`). The mod read only its own `pm-` files, so the same fact was written twice (3 duplicate pairs found in one repo), and a `pm-` file the built-in memory rewrote got the wrong type or was skipped. Over 60 days the rule-promotion path (rules, procedures, `promote.ts`, the `mark_in_project` tool) never ran: 0 tool calls, 2 rules with counts 1 and 2, no procedure. And 84% of the memories were `project` type, many restating what the repo already shows.

Decided:

- Distill also reads the other `.md` files of the memory folder (not `MEMORY.md`, not `pm-*`), masked with the `secret-scrub` rules, and tells the model not to duplicate them; when a `pm-` memory says the same, the model marks the `pm-` one invalid. The mod never edits or deletes those files.
- `parseFile` reads `type`, `name` and `description` also when nested under `metadata:`; an empty `name` falls back to the first `# ` title of the body, else the file name.
- The prompt no longer accepts what code, config, hooks or CI already show or enforce, and an `add_memory` must carry a one-line `not_in_repo` reason or the line is dropped. The reason is not written to the file: it is a check on the model, and keeping it would add a field to the file format that nothing reads.
- Rules, procedures, `confirm_rule` and the other rule and procedure actions, `promote.ts`, the `mark_in_project` tool and the `promote` setting are removed. Existing `pm-rule-*.md` files stay on disk and are read as ordinary memories (feedback unless their frontmatter says otherwise); old store data for rules, procedures and asks is ignored.

Considered: keeping promotion off by default. That keeps a count, a store format and a tool for a path nothing used. Also considered: letting the mod edit the built-in memory's files to merge duplicates; not done, because the built-in memory owns them and rewrites them.

Consequences:

- A `promote` key left in settings does nothing and can be deleted.
- Rule counts and procedures in the store are no longer read; the next write of the repo's store entry drops them.
- Updates the part of [ADR 0016](0016-memory-in-built-in-memory.md) that sends confirmed rules on to CLAUDE.md.
