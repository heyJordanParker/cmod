# The Board answers sooner after an update, and a session start does less

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant.
> <cite>Jordan, 12-22</cite>

This design is one part of that request: what `cmod serve` and a session read as they start.

## Related requests

none

## Problem

An update restarts `cmod serve`, and the Board answers nobody until it has read its whole record. On a copy of Jordan's Board, `cmod serve` 34.1.0 took 21 seconds to answer its first read. It reads the 75,146 entries three times and the 158,129 read marks twice, and the read marks grew by 38,516 on 12-23 alone.

Each session start also reads all 5,700 conversations of the computer again. The cmod plugin runs `cmod sessions index` in a process of its own, from `src/mod.ts`. In one start on the busy Mac that process ran for 3.7 seconds.

### Cause

At its start, `open` in `cli/src/board/engine.ts` and in `cli/src/board/inbox.ts` reads a whole record only to see whether it is empty. `catchUp` in `cli/src/board/route.ts` reads every entry to find the few after a number it knows.

On a copy of the real Board, two runs each on the busy Mac, for the two checks for an empty record:
With it taken away: the Board opens in 4.3 s and 4.6 s.
With it back: 11.0 s and 7.9 s.

The index run dates from before `cmod serve` kept the index. Now `cmod serve` hears each change of a conversation file, and sweeps all of them every five minutes.

## Why

An update of cmod costs every agent less waiting, and each new session leaves more of the processor to the others.

## Goal

none

## Current state

The Board is silent for up to 21 seconds after an update. Every session start repeats a sweep `cmod serve` does anyway.

## Solution

`cmod serve` reads the Board's record once as it starts. A session start reads no conversations.

## User's perspective

- The Board answers sooner after an update.
- A new session takes less of the processor.
- Search and session lists stay as current as they are today.

## UX

1. `cmod update cmod` installs a version, and `cmod serve` restarts.
2. The person opens the Board, and it answers in about half the time.

No `UX.md` changes.

## Architecture

```text
cmod serve, its start
└── the Board
    ├── entries     ~ read once, in place of three times
    └── read marks  ~ read once, in place of twice
a session start
└── cmod sessions index   - gone from the cmod plugin
```

- **A check for an empty record reads one row,** in the engine, the inbox, and the schedules.
- **`catchUp` reads only the entries after the last one it queued,** through the `since` that `changes` in `cli/src/database.ts` already takes. The first start of a new Board asks the database for its newest number and reads no entry.
- **The cmod plugin no longer runs `cmod sessions index`.** The command stays for a person who runs it.

1. **One Precedent?** Yes, VS Code's shared process, which alone does the work every window would repeat.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the record is read once to work out the Board, and one process keeps one index.
4. **Does today's code support it?** Yes. `changes` takes a limit and a start already.
5. **One call for each action?** Yes. No call changes.

**What is stored:** nothing new.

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

## Related work

[serve-turn-reads](/Users/jordan/Developer/cmod/docs/designs/serve-turn-reads/design.md) takes the reads of a turn. The two share no code.

## Overlaps

none

## Plan

1. The Board's start.
2. The index run of each session start, deleted.

## Verification

- `bun run --cwd cli test tests/board.test.ts`: opening a Board that holds entries, read marks, and schedules reads each of the three once in full. A post that was not queued before the restart still wakes its reader.
- `env -C . bun test tests/mod.test.ts`: a session that starts with mods to set up runs no `cmod sessions index`.

## Done when

On a copy of Jordan's Board, `cmod serve` uses at most 70% of the processor time of 34.1.0 until its first Board read, in the same run.

## Revisions

1. The first, taken out of the design of a turn's reads.
2. Done when counts processor time and asks for 70%, not half the time on the clock. What is left is one read of each entry and mark, and only
   a stored copy of the folded Board would remove it, which belongs to the design of cmod's one store.
