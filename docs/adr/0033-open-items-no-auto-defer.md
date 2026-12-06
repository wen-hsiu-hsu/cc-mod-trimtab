# open-items no longer defers unchosen options on its own, and carries only items under 30 days old

- Status: accepted
- Date: 2026-12-07

When the person answered a list of options and left some out, `open-items` added each unchosen option as a `deferred` item (source `auto`), showed a toast with an [Undo] button, and `/open-items undo` cancelled it. Over 60 days the 6 auto items still open were all unworked, 5 of them cut mid-sentence by the option parser, and an option the person left out is often a rejected alternative rather than a deferral. The model already adds real deferrals itself with `track`, with a reason. So the feature is removed, not turned off: the option parser, the remembered options, the toast, the [Undo] button (hotkey `u`) and `/open-items undo` are gone.

Second decision: the first prompt after a load attached every unresolved item to the model. Items that have sat for over 30 days (`CARRY_MAX_MS`) are no longer attached; a note full of long-untouched items is noise on every new session. They stay in the store and in the pane unchanged, and the person can still resolve or drop them there.

Considered: keeping it behind a setting that is off by default. That keeps a parser and an undo path for a behaviour nobody wants, and a setting nobody turns on.

Consequences:

- Items already stored with source `auto` still load and show like any other item; there is no migration.
- The missed-question stats are unchanged: they only need `endsWithQuestion`, which stays.
- The band's hotkey `u` is free again.
