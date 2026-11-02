# A new session no longer gets the progress file attached

- Status: accepted
- Date: 2026-11-02

`session-keeper` had `progress_resume`, on by default: the first prompt of each session got `.claude/progress.md` attached when the file was under 24 hours old, written by another session and not yet given to this one. It was meant to let a new session pick up where the last one stopped without being told.

In practice a new session is mostly for something else, so the attached progress was usually unrelated: noise beside the prompt and tokens spent on every first prompt. The setting is removed, not just turned off by default.

Considered: keeping the setting with `false` as the default. That keeps code and docs for a behaviour nobody uses, and a setting that is never turned on.

Consequences:

- Handoffs are unchanged: the summary is still written to `.claude/progress.md`, `/clear` runs, and the draft is put in the new session's input box.
- `project-memory` still writes the progress file. It is read by the next distill and by `session-keeper`'s new-task gate (its task line), and by anyone who opens it; nothing attaches it to a new session.
- The `offered:<root>` entries already in `session-keeper`'s `$.store` stay but are no longer read.
- A `progress_resume` key left in settings does nothing.
