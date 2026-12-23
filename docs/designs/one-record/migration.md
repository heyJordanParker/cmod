# The rewrite of the stored ids

It runs once on each computer, at the first start of the version that ships step 6 of [steps.md](steps.md).

## What changes

| What is stored | Today | After |
| --- | --- | --- |
| an actor of the Board, such as an author, an assignee, or a reader | `person+<session id>` in 51,486 records | `person+ag_…` |
| an old thread, and each reply in it | `6649fe37-7vp` | the `th_…` id everyone sees for it today |
| a session's agent | a row of `agent_sessions` | `agent` in the session's record |
| a tag inside a post's text | as it was typed | as it was typed. A client draws it through `resolve` |

## The order

1. **A copy comes first:** `cmod-before-one-id.sqlite`, beside the store. Undo is the version before it, with that file in place.
2. **Each session's agent goes into its record.** The `sessions` database is copied between computers, so each one then knows every agent. A session with no known agent gets an id made from its session id, so every computer makes the same one.
3. **The Board's records are rewritten.** The new text follows only from the old record and the sessions' records, so two computers that rewrite the same record end with the same one.
4. **An old name is kept in one place:** `was` on the thread and on each reply. `resolve` reads it when someone types it or opens it from a commit.

## When it stops halfway, or a computer is off

- A rewritten record is left alone. So a start after a crash goes on where it stopped.
- The Board's rewrite waits until the agents of every computer have arrived. Until then the Board runs on what it has.
- A record that comes in from a computer on an older version is rewritten as it arrives, by the same function. It goes with the release after the last computer is updated.

## What it must not cost

The rewrite of this Mac's records is timed on a copy first. `cmod serve` answers while it runs.
