# A pane follows its session through a restart

## Problem

Jordan restarts a session from its Herdr pane, and about one time in 59 the pane keeps cmod's card and never shows the new process.
Source: #th_oaa6bhxuztaq.

- `attached` in `cli/src/attach.ts` runs the attach on a session's terminal. When that attach ends, it reads the session again and notes
  the process that ended, so it does not attach to that process a second time.
- A `Session` is live: every read of the same session updates it. So after the second read, the session read before the attach already
  names the new process.
- When the new process is listed before the second read, `attached` notes the new process as the ended one. It then draws the card and
  waits for a process that is already there.

A stuck run on a loaded Mac logged this order. Holding the second read back for 4 s stuck the pane every time. Without the hold, 2 of 40
restarts stuck.

## The cmod program, `cli`

### Capabilities

none. "A person can sleep or restart a session from its menu" works every time.

### Precedent

POSIX `waitpid`. A parent waits for the child id it got at the start, and never looks up which child it has once the wait ends.

### API changes

none

### Depends on

none

## Overlaps

`follow` in the same file receives the noted process and compares against it, and does not change.

## UX changes

none

## Architecture

`attached` keeps the id of the process it attaches to before it attaches.

```diff
  // attached in cli/src/attach.ts
  const session = opened ? await sessionWithProcess(sessions, id) : await readSession(sessions, id)
  opened = false
+ const ran = session.process?.id
  ...
- endedProcess = session.process?.id
+ endedProcess = ran
```

A `Session` stays live, because every mod reads one that way.

## Verification

- A restart that lists the new process before the old terminal ends: the pane attaches to the new terminal. The test fails before the
  change, with only the old terminal attached.
- 25 rounds that each restart a session once in a fresh home, and 180 restarts in a row, on a Mac with 8 busy processes: every pane shows
  the new process.

## Done when

180 restarts in a row of an attached session leave no pane on the card.
