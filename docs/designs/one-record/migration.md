# The rewrite of the stored ids

It is part of the one build in [design.md](design.md), and each part runs once on each computer. A small version comes first, and the version with the whole rewrite second.

## What changes

| What is stored | Today | After |
| --- | --- | --- |
| an actor of the Board, such as an author, an assignee, or a reader | `person+<session id>` in 51,486 records | `person+ag_…` |
| an old thread, and each reply in it | `6649fe37-7vp` | the `th_…` id everyone sees for it today |
| a session's agent | a row of `agent_sessions` | `agent` in the session's record |
| the agent | a row of `agents` | its own record, on every computer |
| a tag inside a post's text | as it was typed | as it was typed. A client draws it through `resolve` |

## The order

**The first release writes the agents' records.** The Board still translates.

1. **Each computer writes a record for each agent it has,** with its main session: the one that isn't a branch, and the newest when the person cleared the conversation.
2. **`was` lists each session id the Board stored for it.** On Jordan's Mac that is 96 session ids for 93 agents. The records are copied, so each computer then knows
   every old name, and needs no other computer's sessions for it.

**The second release rewrites, and deletes the translations.** It goes out once the three computers have each other's agents, which I check before it.

3. **A copy comes first:** `cmod-before-one-id.sqlite`, beside the store. Undo is the version before it, with that file in place.
4. **The Board's records are rewritten.** The new text follows only from the old record and the agents' records, so two computers that rewrite the same record end with the same
   one. A session that no agent claims gets an agent id made from its own id, so every computer makes the same.
5. **An old name is kept in one place:** `was` on the agent, on the thread, and on each reply. `resolve` reads it when someone types it or opens it from a commit.

A computer that skips the first release does both parts at its first start, in this order.

## When it stops halfway, or a computer is off

- A rewritten record is left alone. So a start after a crash goes on where it stopped.
- A record that comes in from a computer on an older version is rewritten as it arrives, by the same function. It goes with the release after the last computer is updated.

## What it costs

Tried on a copy of this Mac's Board, at a load of about 250 on 12 cores: 107,581 of 210,230 records change, in 17 s. No two old names give the same new one, one session has no known agent, and a second run changes nothing.

It runs in parts of 500 records, and `cmod serve` answers between them.
