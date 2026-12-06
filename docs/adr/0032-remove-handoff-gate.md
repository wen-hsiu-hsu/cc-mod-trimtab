# Remove the new-task gate (`handoff_gate`) from session-keeper

- Status: accepted
- Date: 2026-12-07

`handoff_gate` asked Haiku, for each prompt over the context threshold, whether the prompt started an unrelated task, and offered a handoff when it did. Over the last 30 days it asked Haiku 300 times and judged 4 prompts "new"; the offered handoff was accepted 0 times (2 "stay", 2 ignored). It cost a model call per prompt for no handoff, so the feature, its `stats` command and its log are removed.

Considered: keeping it off by default. That keeps the judging code, the prompt and the log for a feature nobody uses, as with `progress_resume` (ADR 0031).

Consequences:

- The away handoff (cache expired), `/session-keeper handoff`, keep-warm and the cache line are unchanged.
- `/session-keeper stats` is gone. A `handoff_gate` key left in settings does nothing and can be deleted.
- On session start, `gate-log` and the `offered:*` keys left in the store are deleted once.
- ADR 0015's new-task offer no longer exists; its suggest-only rule still holds for the cache-expired offer.
