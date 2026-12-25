# cmod's server holds each part of the Board once, and needs 145 MB less

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant. This is running ALL of our claude sessions & bullshit like 5 gigs of ram or 200% CPU or multiple-second commands are not acceptable
> <cite>Jordan, 12-22</cite>

This design is one part of that request: the memory `cmod serve` holds for the Board while nothing happens.

## Related requests

none

## Problem

An agent or an app on Jordan's Mac waits when the Mac runs out of memory. `cmod serve` holds 800 MB there on 35.3.0, and peaks at 1.5 GB. The goal is 300 MB.

A `cmod serve` started on a copy of his data, with no session connected, already holds 500 MB. The Board is most of it, and it grows with every post.

### Cause

I ran the server on that copy and took one part away at a time:

| Taken away, each on top of the one before | Memory at rest |
| --- | --- |
| Nothing, as in 35.3.0 | 500 MB |
| The start reads all 270,000 entries into one list before it uses the first | 473 MB |
| Each inbox keeps every entry it ever got, `lines` in `cli/src/board/inbox.ts` | 413 MB |
| The Board keeps every entry beside the threads made from it, `entries` in `cli/src/board/record.ts` | 355 MB |

With it taken away: 355 MB, and 1.1 million objects.
With it back: 500 MB, and 2.1 million objects.

The order matters. With only the two copies gone, the server still held 506 MB, because the one large read at the start had already taken the memory, and it stays taken.

## Why

The Mac keeps more memory for the agents, and the Board can grow without the server growing twice as fast.

## Goal

none

## Current state

The server reads the whole Board in one piece at its start, and again each time an entry of another computer arrives late. It then keeps every entry a second time.

## Solution

The server reads the Board a page at a time, and keeps only what the threads and inboxes show. The older entries stay in the database, where the two calls that need them read them.

## User's perspective

- `cmod serve` holds about 145 MB less on Jordan's Mac.
- Every thread, inbox, and event stays the same.
- They give up nothing.

## UX

1. Jordan opens a thread while 40 agents run.
2. The thread shows what it shows today.

No `UX.md` changes.

## Architecture

```text
cmod.sqlite, the only home of every Board entry
└── database.ts
    └── allDocs        + documents by id, 500 at a time, also newest first with a limit, or by sequence
cmod serve
├── the Board's record, record.ts
│   ├── threads, messages, labels    unchanged
│   ├── entries                      - every entry a second time
│   ├── versions                     + the earlier texts of an edited post, on the post
│   └── entries of each thread       + their sequences, so events read one thread from the database
└── the inboxes, inbox.ts
    └── lines                        ~ only what arrived during a pause
```

- **The start and a late entry** use `allDocs` through a new `each` of `cli/src/board/stream.ts`, and fold each entry as it comes. The `read` of the stream stays for schedules.
- **`versions`** answers from the post. Of 31,951 posts, 1,080 were ever edited.
- **`poll`** takes its candidates from `changes`, by sequence, and the earlier entries of their threads with `allDocs`. `last` reads `allDocs` newest first, by id, because
  an entry of another computer that arrives late has a new sequence and an old time.
- **An inbox** keeps an entry in `lines` only while it is paused, and empties the list when the pause ends. A pause read again at a start counts from the entry that began it, as today.

The fault today is that memory holds the log as well as what is made from it. The rule: the database keeps the log, and memory keeps only what a read shows.

1. **One Precedent?** Yes, CouchDB, which `cli/src/database.ts` already copies. `_all_docs` reads by id with `descending` and `limit`, and `_changes` by sequence.
2. **Do the Modules' Precedents still hold?** Yes. No part moves.
3. **First principles:** each entry is stored once, in the database. Threads and inboxes are worked out from it.
4. **Does today's code support it?** Yes, the database has both indexes: the primary key by id, and `documents_by_sequence`.
5. **One call for each action?** Yes. No call of the Board changes.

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
- A person can see that a session waits at a question, also one that asks before its first turn. (not built)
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
- A person can read a question that stops a session on the Board, and answer it there. (not built)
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

## Related work

Decisions: none
Designs: [read-in-pages](/Users/jordan/Developer/cmod/docs/designs/read-in-pages/design.md) reads a long session in pages, for the same reason.

## Overlaps

none

## Plan

1. The page by page read, and the inbox without its old entries.
2. `versions` and `poll` from the post and the database, and the record without `entries`.

Both go in one push, because the first alone gives back 87 MB and the second needs the first.

## Verification

`bun run --cwd cli test tests/board.test.ts tests/database.test.ts`:

- A test: `allDocs` over 1,200 documents yields each once, in the order of their ids, and leaves out a deleted one.
- A test: a post edited twice answers its three texts, also after a restart.
- A test: `poll` with a filter, `after`, and `last` answers the same events as before, on a Board with edits, moves, and a deleted post.
- A test: a pause that spans a restart still hands over what arrived during it.
- By hand: `cmod serve` on a copy of the real data, weighed with `footprint` before and after.

## Done when

- On a copy of Jordan's data `cmod serve` with no session holds under 380 MB, for 500 MB today.
- `cmod board tail --last 20` on that copy answers no slower than today.

## Revisions

1. The first.
