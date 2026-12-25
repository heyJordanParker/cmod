# The record of what sessions cost grows less than half as fast

## Request

none. An agent found it while it measured the memory of `cmod serve`.

## Related requests

none

## Problem

`telemetry.sqlite` on Jordan's Mac holds 4.6 GB after four days, and grew by up to 1 million events in one day. Nothing deletes from it, because Jordan wants to be able to work out a cost again at any point. The disk has 34 GB free. At this rate it is full within weeks, and then no agent on the Mac can work.

### Cause

Each event is stored with all of its attributes, about 1.1 KB of text. Most of them are the same for every event of the session, such as the computer, the account, and the plan. cmod stores them again each time.

## Why

The record can go on for months, and still answers what any session cost and did.

## Goal

none

## Current state

An event takes 1,443 bytes on the disk, indexes included.

## Solution

cmod stores the attributes that a session's events share once, and each event points to them. A read gives back every attribute, as today.

## User's perspective

`cmod telemetry sum` and `cmod telemetry query` answer as they do today. The file grows by less than half.

## UX

No `UX.md` changes.

## Architecture

```text
cli/src/telemetry.ts
├── + table `shared`     id, attributes (unique)
├── ~ table `spans`      + shared, the id of a row in `shared`, or null
├── ~ record             splits an event into what it shares and what is its own
└── ~ query, translate   put the two together
```

- **What is shared is found, not listed.** `record` remembers the attributes that all events of one session and one name have had in common so far. The first event is stored whole. When a later event differs in one of them, that attribute leaves the set for good. So cmod names no attribute of any harness.
- **An event that repeats a set** points to the row that already holds it, because `attributes` is unique.
- **The memory is only a shortcut.** After a restart of `cmod serve`, the next event of each session and name is stored whole again. No read depends on it.
- **The memory drops a session** that sent nothing for an hour, so it does not grow with every session of the day.
- **A filter by attribute** looks in the event's own attributes, then in the shared ones.
- **Old events stay as they are.** Their `shared` is null, which is also how a first event is stored, so there is one way to read. The 4.6 GB are not rewritten.
- **`prune` leaves the shared rows.** There are 2 or 3 for every 100 events, and a role that deletes its events is rare.
- **After an undo of the release,** the older version reads a new event without its shared attributes. Costs already added to `requests` stay right.

Measured on 100,000 events of Jordan's data, twice:

- the newest: 1,443 bytes an event today, 627 with this
- older ones from the middle of the file: 1,432 bytes an event today, 611 with this

1. **One Precedent?** Yes, OpenTelemetry's own protocol. It sends what is common to a batch once, as its resource and its scope, and each record holds the rest.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a fact is stored once.
4. **Does today's code support it?** Yes. All reads and writes of `spans` are in `openTelemetry`.
5. **One call for each action?** Yes.

### Decision

none. It follows "OpenTelemetry carries what a session costs and does, while it works".

## The cmod program, `cli`

### Capabilities

No line changes. "A person can read what a session cost and did." is the one this protects:

#### Mods

- A person can install, update, and remove a plugin.
- A person can see every plugin they have, and what cmod set up for each.
- A person can turn a plugin off and on again.
- A person can try a mod before they install it.
- A person can change a mod's options and hotkeys, and give it a secret.
- A person can change what cmod itself does for all their mods.
- A person can update cmod together with the mod that connects it to their harness.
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
- A person can have every agent of a session run on the profile that session runs on.
- A person can set once, in a role, what every agent with that role does.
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
- A person can see that a session waits at a question, also one that asks before its first turn.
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
- An agent can publish a page or a Markdown document as an artifact, update it in place, and place it in a post or a reply.
- An agent can read any artifact and each of its versions, from any of the person's computers.
- An agent can see its page as a picture before it publishes it.
- A person can find a post by a word of the artifact it places.
- An app can read only the parts of a task or an Inbox item that it draws.
- An agent can do all of this too.
- A person can correct a post they sent, and the agent that got it hears the correction.
- An agent can ask a person, and is woken by the answer.
- A person can read a question that stops a session on the Board, and answer it there.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

- A person can keep one layout of spaces, tabs, and splits on all their computers.

### Precedent

VS Code's shared process, unchanged.

### API

No call changes. The order of the attributes in `cmod telemetry query` can differ.

### Depends on

`@cmodjs/core`, as today.

## Related work

Decisions: [0006](/Users/jordan/Developer/cmod/docs/architecture/decisions/0006-opentelemetry-carries-what-a-session-costs.md)
Designs: none

## Overlaps

none

## Plan

1. The tests below, red first.
2. The table, `record`, and the two reads.

## Verification

- `env -C cli bun test tests/telemetry.test.ts` passes, with these tests:
  - 1,000 events of one session that differ in time and tokens take less than half of the bytes they take on today's code. Red today.
  - `query` gives back every attribute of each of them, and finds them by a shared attribute and by one of their own.
  - An attribute that changes in the middle of a session reads right before and after the change.
  - The store is closed and opened between two events of a session, and both read whole.
  - A store written by today's release opens, and its events read as before.
- On 100,000 events copied out of the live file, read only, `query` gives the same attributes for each event from the old store and the new one, and `sum` by task, agent, project, and day gives the same totals. The copy is deleted after the run.
- `record` of 1,000 events takes no longer than today, measured in turns with today's code.

## Done when

- The tests pass on GitHub, and the comparison finds no difference.
- An event of the copied sample takes at most half of the bytes it takes today.

## Revisions

- 1: the first.
