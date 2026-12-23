# cmod keeps each fact once: one record for a session, one for an agent, one id for each thread

## Problem

Jordan talks to agents through cmod all day. Sessions run twice, read as working when they are done, and lose or repeat messages. The Board refuses an agent its own task, because it knows that agent by another id. About 90 of the 273 fixes of the last 7 days were for a session's start, its end, or a message to it. At least ten were for ids.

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

The traces are in #th_pia56zvvioob-4ladpj and #th_o4ed3dkfjykc-4rgipj.

## cmod core, `core`

### Capabilities

```diff
+ - A person's message enters its session once, also when the session restarts, crashes, or ends.
```

It stands in `cli/Capabilities.md` as not built, and Jordan approved it on 12-23. Every other line stays. The other one he approved with it, a session that stays open in its
tab, was built apart in #th_k7mb65gunmtl and shipped in 33.20.0. Two cases stay outside the promise, in [states.md](states.md#what-the-promise-does-not-cover).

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
- **Which session answers for an agent** belongs to the agent's record, in one field, `main`. Which branch gets a conversation stays total recall's own document, as in
  [thread-holder](../thread-holder/design.md): cmod gives a message to the main session, and total recall may send it on to a branch.
- **Copying between computers** belongs to [what you can call](../what-you-can-call/design.md): cmod copies once its second step ships, and anyhost until then. This design
  only marks a database as copied, which works with either.
- **A message for a session of another computer** is the document that design describes. This one builds it, in step 3.
- **His marks,** pinned, settled, and the others, are his documents there. cmod's second copy of a pin and of `resting` goes.

## UX changes

none. What Jordan sees becomes true: one session, its real state, and each message once.

## Architecture

1. **One Precedent?** systemd for sessions and messages, Vercel Board for the Board.
2. **Does each hold once this ships?** Yes. The deviations are in Decision 0001's thread: messages are on disk, and the conversation settles one that was read in a crash.
3. **From first principles:** five facts, each stored once: a session's process, its messages, its agent, an agent's main session, and a thread's id.
4. **Does today's Architecture support it?** Half. The record of a session and its function `next` exist. The older places beside them go.
5. **One call for each action?** Yes, the ones of today.

```text
cmod.sqlite                                                       copied to every computer?
├── sessions   one for each session: process, state, agent,       no, its computer answers for it
│              what it does, release, settings
├── agents     one for each agent: main session, computer,        yes
│              moves, handle, forkedFrom, createdAt, was
├── messages   one for each message of a session here             no
├── changes    a message for a session of another computer        yes, until that one has it
└── board      actors as ag_…, threads as th_…                    yes
```

**A session.** `next()` stays the only code that changes its state, by the table in [states.md](states.md#a-session). A start is written before the process begins, so a second
start is refused. A restart needs no plugin that answers: `cmod serve` ends the process and starts the next one.

**An agent** is who a post is for. It has one record, one main session, and any number of branches that work beside the main one on purpose.

- **A session names its agent** in its own record. It is a branch when the agent's `main` is another session. Nothing stores that a second time.
- **`main` is one field of one record,** so two sessions can't both be it. It changes when the person clears the conversation, and when the main session moves. `moves` counts the
  moves, and after a computer was off the higher count holds.
- **What is true of the agent stands in its record.** What is true of one session, such as its process, its model, or what it does, stands in the session's.
- **A post to an agent goes to its main session,** which starts for it when it has ended. When that session is deleted, the agent is gone, and its branches are reached by their own
  ids.

**What it does.** The plugin sends `ready`, `working`, or `waiting` with a number of two parts: which load of the plugin it is, which `cmod serve` counts, and a count in that
load. The record keeps the highest, so a late report never puts an older state back.

**A message** is `waiting` or `entered`, by the table in [states.md](states.md#a-message). The session takes its oldest one with its next step, or at once when it is ready, and
writes it into the conversation. After a crash `cmod serve` reads the conversation before it gives anything again.

**A message for another computer** stands in `changes` until the computer the session lives on has stored it in its `messages` under the same id. Then it deletes the document. A
message found in both, after a crash between the two, is the one in `messages`. A computer that was off takes nothing before it has caught up with the others.

**An id.** One function, `resolve`, turns what was typed into an agent or a thread where a call comes in. Inside, ids are compared as they are. The rewrite in
[migration.md](migration.md) runs once.

**Deleted,** each in the step that replaces it, in [steps.md](steps.md).

**A check keeps it so.** `cmod`'s lint fails when code outside `session-records.ts` and `resolve` reads one of the replaced places, or maps one id to another.

**Cost.** `cmod serve` stops asking 30-second questions for each waiting message, and stops mapping ids over every Board answer. The Board's start folds 68,123 entries in 0.4 s, and that must not grow.

## Verification

- Every row of the tables in [states.md](states.md), for a session and for a message, as one test each.
- An agent with 1,256 branches: one is main, a post reaches that one, and a clear and a move change it. Two computers that changed it apart agree on the higher count.
- Two `cmod serve` with a link: a message sent while the other is off enters once after it is back, also when either is killed between the two stores.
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
2. The same, with the measured cost of the rewrite of the ids.
3. An agent has a record of its own, both state tables are written out, and the records match [what you can call](../what-you-can-call/design.md).
