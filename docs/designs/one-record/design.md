# cmod keeps each fact once: one record for a session, one id for an agent and a thread

## Problem

Jordan talks to agents through cmod all day. Sessions run twice, close while he has them open, read as working when they are done, and lose or repeat messages. The Board refuses an agent its own task, because it knows that agent by another id. About 90 of the 273 fixes of the last 7 days were for a session's start, its end, or a message to it. At least ten were for ids.

> your architecture is buggy & allows for 3000 fucking edge caes. You need to fix the root fucking cause. Figure out what that is & propose a coherent rewrite on the board.
> <cite>Jordan, 12-23, in cmod's session</cite>

> WE LITERALLY IMPLEMENTED DCURABLE F*CKING IDS TO AVOID THE FUCKIGN ID PROBLEM???
> <cite>Jordan, 12-23, #th_o4ed3dkfjykc-4r84pj</cite>

### Cause

Each new way was built beside the old one, and the old one stayed. So a fact stands in several places, and code picks one of them:

- **What a session does** stands in its record, the `sessions` table, Claude Code's list, the process list, herdr-core, two maps in the memory of `cmod serve`, and the conversation. Time limits pick between them.
- **Whether a message entered** stands in the `queue` table, Claude Code's own queue, the plugin's memory, a file of each session, and the conversation.
- **Who an agent is** stands in 5,554 agent ids and 7,838 session ids. 20,854 records of the Board name their author by a session.
- **Which thread** has two names for 1,190 of the Board's 2,908 threads.

The traces of the single faults are in #th_pia56zvvioob-4ladpj. How the ids stayed is in #th_o4ed3dkfjykc-4rgipj.

## cmod core, `core`

### Capabilities

```diff
+ - A person's message enters its session once, also when the session restarts, crashes, or ends.
+ - A person can keep a session open in any tab until they close it.
```

Both stand in `cli/Capabilities.md` as not built. Every other line stays.

### Precedent

systemd, by [Decision 0001](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md): one record and one main process for each service, and messages that wait at its door until it takes them.

### API changes

none for a mod author. `sessions` and `board` keep every call and answer. Between the library and `cmod serve`:

```diff
- held, accept, and stated: cmod serve offers a message, and asks every 30 s whether it entered
+ messages.next(session)              the session takes its oldest waiting message
+ messages.entered(id, row)           the row of the conversation that holds it
- status with a time
+ status with a number that grows     an older number is dropped
```

### Depends on

none

## The cmod program, `cli`

### Capabilities

none beyond the two above.

### Precedent

systemd for sessions and messages. The Board keeps Vercel Board, whose records name each actor and thread by one id. `cli/src/harness/Precedent.md` keeps Docker Engine for the commands and the adapters.

### API changes

none. A person types every name, short id, and old id they type today.

### Depends on

`core`, and herdr-core, which keeps each session's terminal and exit code.

## Overlaps

- **Whether a session runs** belongs to its record. Claude Code's list and herdr-core only report to it.
- **Which session answers for an agent** belongs to the record too. total recall writes it there.
- **An agent's id** belongs to the session's record. The Board stores that id and owns no map.
- **Copying between computers** stays anyhost's.

## UX changes

none. What Jordan sees becomes true: one session, its real state, and each message once.

## Architecture

1. **One Precedent?** systemd for sessions and messages, Vercel Board for the Board. No part is new.
2. **Does each hold once this ships?** Yes. The deviations are in Decision 0001's thread: messages are on disk, and the conversation settles one that was read in a crash.
3. **From first principles:** four facts, each stored once: the session's process, its messages, its agent's id, and a thread's id. All else is worked out.
4. **Does today's Architecture support it?** Half. The record and its function `next` exist. The older places beside them go.
5. **One call for each action?** Yes, the ones of today.

```text
cmod.sqlite                                      who writes it
├── sessions   one record for each session       cmod serve, through next() only
│     process, state, agent, what it does, release, settings
├── messages   one for each message, waiting or entered     the session that takes it
└── board      actors as ag_…, threads as th_…   the Board, after one lookup of what was typed
```

**A session.** `next()` stays the only code that changes its state. Its process runs, by its id and start time, or it has ended. A start is written before the process begins, so a second start is refused. A restart needs no plugin that answers: `cmod serve` ends the process and starts the next one.

**What it does.** The plugin sends `ready`, `working`, or `waiting` with a number that grows. The record keeps the newest, so a late report never puts an older state back.

**A message.** It is `waiting` or `entered`. The session takes its oldest one with its next step, or at once when it is ready, and writes it into the conversation. After a crash `cmod serve` reads the conversation before it gives anything again. A message to another computer waits here until that one has stored it under the same id. `messages` is not copied between computers.

**An id.** One function, `resolve`, turns what was typed into an agent or a thread where a call comes in. Inside, ids are compared as they are. The rewrite in [migration.md](migration.md) runs once.

**Deleted,** each in the step that replaces it, in [steps.md](steps.md).

**A check keeps it so.** `cmod`'s lint fails when code outside `session-records.ts` and `resolve` reads one of the replaced places, or maps one id to another.

**Cost.** `cmod serve` stops asking 30-second questions for each waiting message, and stops mapping ids over every Board answer. No wait is added. The Board's start folds 68,123 entries in 0.4 s, and that time must not grow.

## Verification

- `next()`: every state with every event gives the answer of its table.
- In real Claude Code, in a test home: five reloads with a message inside each gap, a kill at each step of a start, a restart with a dead plugin. One process holds the session each time.
- The messages and session ends of 12-23, replayed from a copy: none is lost, stuck, or entered twice, and the 15 late ones without a cause get one.
- A copy of this Mac's Board, rewritten: no record holds a session as an actor or an old thread id. Every old name of its 1,190 threads opens the same thread. A second run changes nothing. Two computers that rewrite apart end with equal records.
- The ten faults of the ids, as tests that type each kind of name.

## Done when

- The search for each deleted name in [steps.md](steps.md) finds nothing in `core/src` and `cli/src`.
- `cmod check` fails on a branch that reads Claude Code's list to decide whether a session runs.
- One day after the release, on Jordan's three computers: no session has two processes, no message entered twice, and none waited behind one that had entered.

## Revisions

1. The rewrite Jordan approved as a direction, with the ids he ordered.
