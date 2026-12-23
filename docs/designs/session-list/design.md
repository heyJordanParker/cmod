# A list of the running sessions reads the running sessions

## Problem

`cmod sessions list --running` takes 0.23 to 0.28 s on Jordan's Mac, and each open session, app, and agent that asks for this list waits as long.
Source: #th_aiel3m34csln.

> cmod was a massive bottleneck yesterday; we need to make sure it's hyper fast now
> <cite>Jordan, in #th_2dvc6yekgv24</cite>

Measured on #time:2026-12-23T07:42Z at a load of 40 to 76, 15 times each:

| Step | Median |
| --- | --- |
| starting the command and asking `cmod serve` for one session | 57 ms |
| the list of 30 running sessions, asked over an open connection | 128 ms |
| the same list for a folder with no session | 45 ms |

So about 83 ms go into the 30 sessions. `listSessions` in `cli/src/history.ts` spends them twice:

- **It reads every session on the Mac.** It takes 5,049 rows from the `sessions` table, and then drops all but the 30. That takes 49 ms. Reading the
  30 by their id takes 0.2 ms.
- **It reads every turn of a session to find its last one.** The query numbers all turns of each session that no cmod plugin holds, and keeps
  number 1. Run for all 30 that takes 159 to 361 ms, and the list runs it for the few no plugin holds. Reading one row of each from the index
  `turns_by_time` takes 0.5 ms for all 30.

**The last turn is also the wrong one at times.** Two turns can open in the same millisecond, when a queued prompt opens with the next one. The query
then keeps the older one. Run for the 30 sessions, it gave a turn of 0 ms for 8 of them, and hid the one that ran after it. A person sees that
in the list of a session that no cmod plugin holds.

## The cmod program, `cli`

### Capabilities

none

### Precedent

SQLite's query planner, which finds a row through an index instead of reading the table, and reads an index backward for the newest row.

### API changes

none

### Depends on

none

## Overlaps

- #th_z47kno3vowvl makes reading the Board's events cheap in `cmod serve`. This list reads no event, so neither change needs the other.

## UX changes

none

## Architecture

1. **One Precedent?** SQLite's query planner.
2. **Does it hold for the Module?** Yes. The index is a SQLite database, and both indexes it needs exist.
3. **From first principles:** a list of 30 sessions costs what 30 sessions cost, however many ended before them.
4. **Does today's Architecture support it?** Yes. `cmod serve` already hands `listSessions` the ids of the sessions that run.

- **With `running: true`, the query names the ids that run.** Every other scope reads the table as today. The rows come back in the same order.
- **The last turn is one row per session,** the newest by `opened_at`, and by the row's own number when two opened in the same millisecond. It counts
  only when it is closed, as today.
- **No index is added,** so no computer rebuilds its history.

## Verification

- An index with 5,000 sessions and 30 running, 4,000 turns in each of the 30: the list reads 30 rows of `sessions` and 30 of `turns`. On today's code it
  reads them all.
- A session with a turn of 0 ms and an open turn that opened in the same millisecond lists no last turn. Today it lists the turn of 0 ms.
- On a copy of Jordan's index, the old and the new list name the same sessions in the same order, and differ only in last turns that share a millisecond.

## Done when

On Jordan's Mac at its everyday load, with every session open:

- `cmod sessions list --running` has a median under 0.12 s over 15 runs, against 0.23 s before.
- The same list over an open connection has a median under 60 ms, against 128 ms before.

## Revisions

1. First version.
