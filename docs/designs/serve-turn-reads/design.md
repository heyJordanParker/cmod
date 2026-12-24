# Lists, posts, and keys answer at once while agents start and end their turns

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant.
> <cite>Jordan, 12-22</cite>

This design is one part of that request: the reads that keep `cmod serve` busiest today.

## Related requests

none

## Problem

A person opens a list, reads a post, or presses a key while their agents work. `cmod serve` answers every app and agent on the computer from one thread, so the answer waits while that thread reads. It gets worse with every message the agents ever got.

I profiled `cmod serve` 34.0.0 on Jordan's Mac for 60 seconds on 12-24, with about 50 sessions open. The main thread was busy in 8,010 samples of 1 ms. **Four reads take about 40% of that, and each reads far more than it answers:**

| Read | Share | What it reads each time |
| --- | --- | --- |
| Which posts an agent holds, `heldPosts` in `cli/src/serve.ts` | 15% | every message the session ever got, up to 9,839 rows with their text, to name those of the last day |
| Whether mail waits for a session, `hasMailWaiting` in `cli/src/serve.ts` | 8% | every undelivered row of the session, failed ones of past weeks included |
| Whether an author without a title has a conversation here, `titles` in `cli/src/history.ts` | 12% | all 700 folders of `~/.claude/projects`, for each such author, each time the Board shows them |
| Which tasks are open or owe an answer, `tasks` in `cli/src/serve.ts` | 5% | every session, and the message row of each of 1,770 finished tasks |

The first two run at the start and the end of every turn of every agent.

**A fifth read holds up every start of `cmod serve`.** An update restarts it, and the Board answers nobody until it has read its whole record. On a copy of Jordan's Board, `cmod serve` 34.1.0 took 21 seconds to answer its first read. It reads the 75,146 entries of the Board three times and the 158,129 read marks twice, and the read marks grew by 38,516 on 12-23 alone.

**Each session start reads all 5,700 conversations again.** The cmod plugin runs `cmod sessions index` in a process of its own, from `src/mod.ts`, once the mods are set up. In one start on the busy Mac that process ran for 3.7 seconds. `cmod serve` already hears each change of a conversation file, and sweeps all of them every five minutes.

### Cause

No index of `mail.sqlite` fits these questions, so SQLite opens each row to check it. The lookup of titles forgets that a session has no file here. And at the start, `open` in `cli/src/board/engine.ts` and in `cli/src/board/inbox.ts` reads a whole record only to see whether it is empty, and `catchUp` in `cli/src/board/route.ts` reads every entry to find the few after a number it knows.

With it taken away: on a copy of the real mail, with the indexes below, `heldPosts` takes 0.24 ms.
With it back: on the same copy without them, it takes 43.5 ms.

For the start, on a copy of the real Board, two runs each on the busy Mac:
With it taken away, for the two checks for an empty record: 4.3 s and 4.6 s.
With it back: 11.0 s and 7.9 s.

The profile shows the title lookup itself: 935 samples in `titles`, 848 of them checking whether a file exists.

## Why

One busy agent no longer slows every other agent and app on the computer.

## Goal

none

## Current state

Each start and end of a turn stops every other answer for up to 43 ms, and about 1 in 3 of the main thread's busy samples goes to that and to titles nobody can find.

## Solution

Each of the four reads opens only the rows it answers with. At its start, `cmod serve` reads the Board's record once. A session start no longer reads the conversations, because `cmod serve` does.

## User's perspective

- Lists, posts, and keys wait less while agents work, and no longer more with each month of messages.
- The Board answers sooner after an update.
- Every answer stays the same.
- They give up nothing.

## UX

1. Ten agents start and end turns while the person opens a thread.
2. The thread opens without waiting for a read of an agent's old mail.

No `UX.md` changes.

## Architecture

```text
cmod serve, the main thread
├── a turn starts or ends
│   ├── heldPosts        ~ reads one day of an index
│   └── hasMailWaiting   ~ reads an index of waiting posts
├── a list of sessions
│   └── tasks            ~ reads one row for each parent
└── the Board shows an author
    └── titles           ~ searches the disk once for an unknown session
mail.sqlite              + four indexes

a session start
└── cmod sessions index     - gone from the cmod plugin

cmod serve, its start
└── the Board
    ├── entries          ~ read once, in place of three times
    └── read marks       ~ read once, in place of twice
```

- **An index of a session's posts by time,** on `queue (session, stateAt, state, post) where post is not null`. `heldPosts` reads its one
  day from it and opens no row.
- **An index of the posts that still wait,** on `queue (session, stateAt, state) where deliveredAt is null and post is not null`, for
  `hasMailWaiting`.
- **An index of the sessions a task is paused with,** on `sessions (taskPausedWith) where taskPausedWith is not null`.
- **What finished tasks owe is asked once per parent.** SQLite groups the rows by parent and answers whether one is undelivered and when
  the last was delivered. An index on `sessions (parent, wake)`, for finished tasks with a wake, serves it.
- **A check for an empty record reads one row,** in the engine, the inbox, and the schedules.
- **`catchUp` reads only the entries after the last one it queued,** through the `since` that `changes` in `cli/src/database.ts` already takes. The first start of a new Board asks the database for its newest number and reads no entry.
- **The cmod plugin no longer runs `cmod sessions index`.** `cmod serve` is the one process that keeps the index current. The command stays for a person who runs it.
- **`titles` asks the disk once for a session it does not know.** The index keeps the ids it searched for and did not find. It drops an id
  when it indexes that session, which the files watch and the sweep start for every new conversation file.

**What is stored:** four indexes in `mail.sqlite`, built in half a second at the first start. An older cmod opens the file as before,
because it reads the version only to add what is missing.

1. **One Precedent?** Yes, SQLite's partial and covering indexes.
2. **Do the Modules' Precedents still hold?** Yes. No part moves, and the `queue` table has eight indexes built the same way.
3. **First principles:** a read costs what it answers, and not what the table holds. Each fact stays stored once, and an index is worked out from it.
4. **Does today's code support it?** Yes. The next step of the mail file's versions adds the indexes, as the last one did.
5. **One call for each action?** Yes. No call changes.

**What is stored:** four indexes in `mail.sqlite`, built in about half a second at the first start. An older cmod opens the file as before, because it reads the version only to add what is missing.

I ran the reads on a copy of Jordan's mail, 76,089 messages and 4,403 sessions:

| Read | Now | With the change |
| --- | --- | --- |
| `heldPosts`, mean of the six busiest sessions | 43.5 ms | 0.24 ms |
| `hasMailWaiting`, the same sessions | 0.42 ms | 0.004 ms |
| Tasks paused with a session | 0.57 ms | 0.007 ms |
| What finished tasks owe | 32.5 ms | 1.7 ms |

### Decision

none

## The cmod program, `cli`

### Capabilities

None changes. The whole list:

#### Mods

- A person can install, update, and remove a plugin.
- A person can see every plugin they have, and what cmod set up for each.
- A person can turn a plugin off and on again.
- A person can try a mod before they install it.
- A person can change a mod's options and hotkeys, and give it a secret.
- A person can see every failure of their mods.
- A mod author can create a mod.
- A mod author can work on a mod in the sessions of its own folder.
- A mod author can try a build of a mod in one session.
- A mod author can start a session with every other plugin off.
- A mod author can check a mod, and gets a fix for each failure.
- A mod author can publish a mod.
- A mod author can run a program of the mod for every session.

#### Sessions

- A person can find, search, and read every session.
- A person can start a session in any folder, on any computer.
- A person can start a session from another one's conversation.
- A person can have every agent of a session run on the profile that session runs on. (not built)
- A person can send a session a message.
- A person's message enters its session once, also when the session restarts, crashes, or ends. (not built)
- A person can stop a session's turn, end the session, restart it, and delete it.
- A person can restart a session and still have one of it.
- A person can keep reading a session that has finished its work.
- A person can move a session to another computer.
- A person can change a session's title, model, effort, agent, color, and tags.
- A person can shorten a session's conversation.
- A person can keep a session on screen in a terminal.
- A person can keep a session open in any tab until they close it. (not built)
- A person can read why a session ended.
- A person can see which session started another.
- A person can turn a subagent into a session of its own.
- A person can read what a session cost and did.
- A person can see what work cost by Board task, agent, project, or day.
- An agent can do all of this too.
- An agent can see which session it runs in.
- An agent can wait for a session, and follow what happens in it.
- An agent can use a tool, a screen, or the terminal of another session.
- An agent can reload a session's plugins and Skills.
- An agent can script sessions in TypeScript.
- An app can keep a copy of a session, and bring it back.

#### The Board

- A person can post, reply, react, and send files.
- A person can open any picture of the Board.
- A person can read a thread as a tree of its replies.
- A person can group threads in channels, and save a view of them.
- A person can hand a task to an agent, and see who has it.
- A person can close any thread, as completed or as not planned, and open it again.
- A person can schedule a post.
- A person can see what waits for their answer.
- A person can see which posts they have not opened.
- A person can choose which threads reach their inbox, and clear any of them.
- A person can post in a thread, and an agent gets it.
- A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now.
- A person can set the name the Board shows for them.
- An agent can do all of this too.
- An agent can ask a person, and is woken by the answer.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

- A person can keep one layout of spaces, tabs, and splits on all their computers.

### Precedent

VS Code's shared process, unchanged.

### API

none

### Depends on

`@cmodjs/core`, as today.

## The cmod plugin, `src`

### Capabilities

None changes. The whole list:

- A person can show or hide the Sidebar.
- A person can open the views of a program that runs on this computer.
- A person can turn a mod off or on, remove it, and finish its setup.
- A person can read the Log of every mod's failures.
- A person can copy a failure, report it, or ask Claude to report it.
- A person can choose to see a toast for each error of a mod they installed.
- A person can see a session as a map of its prompts, and jump to one.
- A person can place each mod's widgets where they want them.
- A person can reload a session after a plugin changed.
- A person's running session can follow a rule or a role that changed since it started.
- A mod can reach every other session.

### Precedent

VS Code's extension host, unchanged.

### API

none

### Depends on

`@cmodjs/core` and the cmod program, as today.

## The mod library, `core`

### Capabilities

None changes. The whole list:

- A mod author can define a mod with its state, options, hotkeys, setup, and listeners.
- A mod author can keep values for a session, a project, and a computer.
- A mod author can keep a mod's secrets out of its files.
- A mod author can give a person options to set.
- A mod author can draw views, pages, and widgets that every app shows.
- A mod author can show an HTML page.
- A mod author can change how a reply is drawn.
- A mod author can add a command, a tool, permission rules, a schedule, and a program.
- A mod author can read, search, and follow every session.
- A mod author can start a session, wait for one, and end one.
- A mod author can keep a list of sessions current.
- A mod author can reach the agent behind a session, whichever session it runs in now.
- A mod author can keep a tool, a Skill, or an agent type from an agent.
- A mod author can see what started a session.
- A mod author can use files, programs, the network, and a model.
- A mod author can do everything on the Board that a person can.
- A mod author can hear and change what an agent does on the Board.
- A mod author can draw a file of the Board where a text names it.
- A mod author can offer an interface to other mods, and call theirs.
- A mod author can find what a text names, such as an agent or a thread, and open it.
- A mod author can show a time as every app shows it.
- A mod author can reach the mod's program on another computer.
- A mod author can draw a view with no session running, and notify the person.
- A mod author can test a mod without Claude Code.

### Precedent

VS Code's extension API, unchanged.

### API

none. `TaskScope`'s `isOwed` answers one row for each parent in place of one for each task. Only `waitingParents` in `core/src/runtime/interfaces.ts` asks it, and no mod reaches it.

### Depends on

none

## Related work

- [serve-lookups](/Users/jordan/Developer/cmod/docs/designs/serve-lookups/design.md) made a search for a transcript cheaper, and says a "no" is never remembered. That stays true for `sessionFolder`. Only `titles` remembers one, because the index tells it when it ends.
- [board-reads](/Users/jordan/Developer/cmod/docs/designs/board-reads/design.md) covers the Board's own reads. This design leaves them.

## Overlaps

none

## Plan

1. The four indexes and the two mail reads, after which a turn's start and end cost under 1 ms.
2. What finished tasks owe, read once for each parent.
3. The title lookup.
4. The Board's start.
5. The index run of each session start, deleted.

## Verification

`bun run --cwd cli test tests/serve.test.ts tests/history-index.test.ts`, and `env -C core bun test`:

- A test: `explain query plan` of `heldPosts`, `hasMailWaiting`, and the two task reads names its index, and `heldPosts` a covering one.
- A test: a parent with one undelivered and one delivered answer still reads as waiting, and one whose last answer came before its last
  turn does not, as today.
- A test: `titles` asked twice for a session with no file searches the folders once, and after its file appears and is indexed answers its
  title.
- A test: a mail file of the version before gets the indexes, and keeps every row.
- A test: opening a Board that holds entries, read marks, and schedules reads each of the three once in full, and a post that was not queued before the restart still wakes its reader.
- A test: a session that starts with mods to set up runs no `cmod sessions index`.
- By hand: the four reads on a copy of the real mail, before and after, posted with their times.

## Done when

- On a copy of Jordan's mail `heldPosts` takes under 1 ms, for 43.5 ms today, and the read of what finished tasks owe under 3 ms, for 32.5 ms today.
- On a copy of Jordan's Board, `cmod serve` answers its first Board read in half the time of 34.1.0 in the same run.
- A new 60-second profile on his Mac after the release shows the four reads under 5% of the main thread together.

## Revisions

3. A session start no longer runs an index of its own, because `cmod serve` keeps the one index.
2. The Board reads its record once at the start of `cmod serve`, because the same copy showed a start of 21 seconds.
1. The first: the four reads a profile of 34.0.0 named.
