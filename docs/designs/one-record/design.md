# cmod keeps each fact once: one record for a session, one for an agent, one id for each thread

## Problem

Jordan talks to agents through cmod all day. Sessions run twice, read as working when they are done, and lose or repeat messages. The Board refuses an agent its own task, because it knows that agent by another id. About 90 of the 273 fixes of the last 7 days were for a session's start, its end, or a message to it.

> your architecture is buggy & allows for 3000 fucking edge caes. You need to fix the root fucking cause. Figure out what that is & propose a coherent rewrite on the board.
> <cite>Jordan, 12-23, in cmod's session</cite>

> WE LITERALLY IMPLEMENTED DCURABLE F*CKING IDS TO AVOID THE FUCKIGN ID PROBLEM???
> <cite>Jordan, 12-23, #th_o4ed3dkfjykc-4r84pj</cite>

### The plan it finishes

Jordan approved [ten systems, each with one owner](../../plans/systems/README.md) on 12-20. Its Store holds every record of cmod in one file, `cmod.sqlite`, and its Sessions move there with their mail, and the old tables go. The Store and the Board were built so. Mail stayed in `mail.sqlite`, and so did half of each session's record. [Agent ids](../../agents/20261216-agent-ids/design.md), ordered on 12-16, were added as a second name beside the stored session ids. This design finishes both, and departs from the plan in two places:

- **systemd takes Docker's place** for sessions and mail. Jordan approved it on 12-23.
- **A session's record stays on its device.** The plan copied it to each one. Jordan wrote since: "we also don't want to duplicate data in 300 places" (#th_t2pzmc4hizny-3m4jpj).

### Cause

Each new way was built beside the old one, and the old one stayed. So a fact stands in several places, and code picks one of them:

- **What a session does** stands in its record, the `sessions` table, Claude Code's list, the process list, herdr-core, two maps in the memory of `cmod serve`, and the conversation. Time limits pick between them.
- **Whether a message entered** stands in the `queue` table, Claude Code's own queue, the plugin's memory, a file of each session, and the conversation.
- **Who an agent is** stands in 5,554 agent ids and 7,838 session ids. 20,854 records of the Board name their author by a session.
- **Which thread** has two names for 1,190 of the Board's 2,908 threads.

## cmod core, `core`

### Capabilities

```diff
+ - A person's message enters its session once, also when the session restarts, crashes, or ends.
```

Jordan approved it on 12-23, and `cli/Capabilities.md` holds it as not built. No other line changes. The other one he approved with it, a session that stays open in its
tab, was built apart in #th_k7mb65gunmtl and shipped in 33.20.0. Two cases stay outside the promise, in [states.md](states.md#what-the-promise-does-not-cover).

### Precedent

systemd, by [Decision 0001](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md): one record and one main process for each service, and messages that wait at its door until it takes them.

### API changes

none for a mod author. `sessions` and `board` keep every call and answer. Between the library and `cmod serve`:

```diff
- held, accept, and stated: cmod serve offers a message, and asks every 30 s whether it entered
+ mail.next(session)                  the session takes its oldest waiting message
+ mail.entered(id, row)               the row of the conversation that holds it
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
- **Copying between devices** belongs to anyhost, by its design of #th_t2pzmc4hizny. This design says which device gets which document.
- **Which device a session is on** belongs to its document in `places`. The agent's record, the session's record, and the backup hold no device and no count of moves.
- **His marks,** pinned, settled, and the others, are his documents there. cmod's second copy of a pin and of `resting` goes.

## UX changes

none. What Jordan sees becomes true: one session, its real state, and each message once.

## Architecture

1. **One Precedent?** Yes, one for each system, as above.
2. **Does each hold once this ships?** Yes. The deviations are in Decision 0001's thread: messages are on disk, and the conversation settles one that was read in a crash.
3. **From first principles:** six facts, each stored once: a session's process, its device, its messages, its agent, an agent's main session, and a thread's id.
4. **Does today's Architecture support it?** Half. A session's record and `next` exist. The places beside them go.
5. **One call for each action?** Yes, the ones of today.

```text
cmod.sqlite                                                       copied to every device?
├── sessions   one for each session: process, state, agent,       no, its device answers for it
│              what it does, release, settings
├── places     one for each session: the device it is on          yes
├── agents     one for each agent: main session, handle,          yes
│              forkedFrom, createdAt, was
├── mail       one for each message, and each change of a         to its sender's and its
│              session that is off                                receiver's device
└── board      actors as ag_…, threads as th_…                    yes
```

```ts
// Records hold primitives. The Store writes each one's id, and rebuilds the primitive on a read.
type Place         = { session: Session; device: Device }
type AgentRecord   = { main: Session; handle: string
                       forkedFrom?: Agent; createdAt: Date; was: readonly string[] }
type SessionRecord = { agent: Agent; state: 'created' | 'running' | 'restarting' | 'exited'
                       process?: SessionProcess; doing?: 'ready' | 'working' | 'waiting' }
type Mail          = { to: Session; device: Device; from: Actor; text: string; sentAt: Date; state: 'waiting' | 'entered' }
```

**A session.** `next()` stays the only code that changes its state, by the table in [states.md](states.md#a-session). A start is written before the process begins, so a second
start is refused. A restart needs no plugin that answers: `cmod serve` ends the process and starts the next one.

**An agent** is who a post is for. It has one record, one main session, and any number of branches that work beside the main one on purpose.

- **A session names its agent** in its own record. It is a branch when the agent's `main` is another session. Nothing stores that a second time.
- **`main` is one field of one record,** so two sessions can't both be it. It changes when the person clears the conversation. The agent is on the device of its main session, and so is its inbox.
- **A start writes a session's `places` document, and after that only a move does,** for a main session and a branch alike. Two devices that changed it apart end with the same one, by the Store's rule: most edits, then the highest hash. A copy that runs on another device than its document names ends. The document is apart from the session's record, because a new title there is an edit too, and would win against a move. One device writes the first ones, for all old sessions, from anyhost's claims, so two devices never name different places. A device that was removed counts as off.
- **What is true of one session,** such as its process or its model, stands in the session's record.
- **A post to an agent goes to its main session,** which starts for it when it has ended. When that session is deleted, the agent is gone, and its branches are reached by their own
  ids.

**What it does.** The plugin sends `ready`, `working`, or `waiting` with a number of two parts: which load of the plugin it is, which `cmod serve` counts, and a count in that
load. The record keeps the highest, so a late report never puts an older state back.

**The way to the session is short.** Runs in real Claude Code read each of 100 messages exactly once this way, also through 10 kills. But a message took 0.6 s in the middle from `cmod serve` to the session, and at most 1.9 s, so 29 steps of the session passed before it read 100 messages, where today it is 15 for 80. `cmod serve` sends each message on the connection the session already holds, and a check holds that time under 0.1 s.

**A message** is `waiting` or `entered`, by the table in [states.md](states.md#a-message). The session takes its oldest one with its next step, or at once when it is ready, and
writes it into the conversation. After a crash `cmod serve` reads the conversation before it gives anything again.

**A move** takes the session's record and its waiting mail along, by the row in [states.md](states.md#a-session). The backup holds both with the conversation, so a move off a device that is off has them too.

**A message for another device** is the same document in `mail`. The database's filter, which the Store has, sends it to its sender's and its receiver's device and to no other, also after that device was off. The receiver marks it as entered, and the sender sees that. A third device that wants a session's mail asks the device that has it, as for a conversation. The Store looks at the filter only when a document changes, so a move writes the new device into each waiting message. A change to a session that is off, such as a new title, is a document of `mail` too.

**What the person types in the web app's box** is a message in `mail` from the person. Claude Code's queue may hold a copy of it while the session works, and the conversation shows it as the person's own prompt. It is `entered` only once the conversation holds it. When the session ends before that, the next start gets it.

**An id.** One function, `resolve`, turns what was typed into an agent or a thread where a call comes in. Inside, ids are compared as they are. The rewrite in
[migration.md](migration.md) runs once.

**A check keeps it so.** `cmod`'s lint fails when code outside `session-records.ts` and `resolve` reads one of the replaced places, or maps one id to another.

**One build, in one thread.** #th_pia56zvvioob holds all of it, one builder builds it, and it ships whole. The proof in #th_ylti3fvsxxnh comes before it and ships nothing. When it fails, the mail part of this design
changes first, and Jordan sees that before anything is built. Before the version that holds it, one version gives each agent its record on every device, as [migration.md](migration.md) says.

**Cost.** `cmod serve` stops asking 30-second questions for each waiting message, and stops mapping ids over every Board answer. The Board's start folds 68,123 entries in 0.4 s, and that must not grow.

## Verification

- Every row of the tables in [states.md](states.md), for a session and for a message, as one test each.
- An agent with 1,256 branches: one is main, a post reaches that one, and a clear and a move change it. Two devices that changed it apart agree on one.
- Two `cmod serve` with a link: a message sent while the other is off enters once after it is back, also when either is killed between the two stores.
- A prompt from the web app's box while the session works, and a kill before the conversation holds it: the next start gets it once.
- A session gets a new title on a device that was cut off while it moved elsewhere: the move holds.
- 100 messages to a session that works, and 20 to one that is ready, beside today's: no more steps pass before each is read, and none takes longer to start a turn.
- A move with three messages waiting, also with a kill after each part of it: one copy runs, each message enters once, and a move that fails leaves the session open where it was.
- A move off a device that is off: no message is lost. Only one that entered after the last backup may enter again. Once that device is back, one copy runs.
- In real Claude Code, in a test home: five reloads with a message inside each gap, a kill at each step of a start, a restart with a dead plugin. One process holds the session each time.
- The messages and session ends of 12-23, replayed from a copy: none is lost, stuck, or entered twice, and the 15 late ones without a cause get one.
- A copy of this Mac's Board, rewritten: no record holds a session as an actor or an old thread id. Every old name of its 1,190 threads opens the same thread. A second run changes nothing. Two devices that rewrite apart end with equal records.
- The ten faults of the ids, as tests that type each kind of name.

## Done when

- The search for each name in [deleted.md](deleted.md) finds nothing in `core/src` and `cli/src`.
- `cmod check` fails on a branch that reads Claude Code's list to decide whether a session runs.
- One day after the release, on Jordan's three devices: no session has two processes, no message entered twice, and none waited behind one that had entered.

## Revisions

1. The rewrite, with the ids.
2. The measured cost of the rewrite of the ids.
3. An agent's own record, both state tables, and records that match [what you can call](../what-you-can-call/design.md).
4. An agent is where its main session is, and each session counts its own moves. An end waits for the turn, as today.
5. One build in one thread, and no steps. What it finishes of the plan of 12-20, and where it departs from it. Mail keeps the name that plan gave it. A move is a row of the states, and carries the record and the waiting mail.
6. The word is Device, as Jordan decided on 12-20.
7. A move ends the old copy last, and the case of a device that is off is named as what the promise does not cover.
8. Which device a session is on is one document, and what waits for it is in `mail` alone, also what the person types in the web app. The counts of moves and the `changes` database are gone.
9. A start writes where a session is too, and the way of a message to its session has a limit, from the proof in #th_ylti3fvsxxnh.
10. A release stays asked until the session ends, and looks at its background work and its waiting messages, as total recall needs. It looks at this session alone.
