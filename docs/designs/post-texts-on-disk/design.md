# cmod's server leaves the texts of posts on disk, and holds about 100 MB less

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant. This is running ALL of our claude sessions & bullshit like 5 gigs of ram or 200% CPU or multiple-second commands are not acceptable
> <cite>Jordan, 12-22</cite>

This design is one part of that request: the memory `cmod serve` holds for the Board.

## Related requests

none

## Problem

An agent or an app on Jordan's Mac waits when the Mac runs out of memory. `cmod serve` 35.4.0 holds 570 to 600 MB there, for a goal of 300 MB. With no session connected it still holds 333 to 366 MB, and that grows with every post.

### Cause

I saved the memory of a server that ran on a copy of his Board. The texts of 37,000 posts and edits are 54 MB of the 154 MB in use, the largest part by far. Bun lets its memory grow to about twice what is in use before it cleans up, so they cost about twice their size.

With it taken away: 238 MB at rest, in a trial that reads each text from the database when a call needs it.
With it back: 333 MB, in the same run.

The answers of a thread, the inbox, a list of tasks, a channel, and two searches were the same text in both.

## Why

The Mac keeps more memory for the agents, and a longer Board costs the server almost nothing.

## Goal

none

## Current state

The database holds every text, and the server holds each one again for as long as it runs. Almost all of them are never read.

## Solution

A post in memory keeps the number of the entry that holds its text. The text is read by that number when a call shows it. A search asks an index in the database which posts can match, and reads only those.

## User's perspective

Nothing changes but the memory.

## UX

1. Jordan opens a thread, and reads the same posts as today.
2. An agent searches the Board for a word, and gets the same posts as today.

No `UX.md` changes.

## Architecture

```text
cmod.sqlite
└── the Board's entries, the only home of a post's text      unchanged

cmod-text.sqlite
└── + `board_text`   the search index of those texts, 27 MB on Jordan's Mac

cmod serve
├── cli/src/board/record.ts
│   ├── Message.text       - the text
│   ├── Message.textAt     + the sequence of the entry that holds it, 0 once deleted
│   ├── Message.mentions   + who the text tags, worked out once at a post or an edit
│   └── Log.edits          ~ the sequence of each earlier text
├── cli/src/board/engine.ts
│   └── + reads the texts a call shows in one query, with `stream.get`
└── cli/src/board/views.ts
    ├── ~ `titlesHeld` keeps a thread's title until its `textAt` changes
    └── ~ `matches` takes the posts that hold the searched text, not the text
```

- **The start** works out who each post tags from the entry it just read, and reads no text a second time. The trial did read them again at first, and started in 12 s of processor time for 6. With the tags kept, both took 3.8 s.
- **A call that shows posts** reads their texts in one query: a thread, a channel, an inbox, a task list, and an event. 1,000 texts took 11 to 26 ms, one by one.
- **A search by text** can not read them one by one: in the trial it took 2.9 s, for 0.23 s today. `board_text` is an FTS5 table with the `trigram` tokenizer, `content = ''`, `contentless_delete = 1`, and the entry's sequence as its row. It named the posts that can match in 1 ms. The server then reads those and compares as today, so the answer stays the same.
- **The index** has a file of its own. A Board from before it is indexed by a worker after the start, so `cmod serve` answers meanwhile, and no write to `cmod.sqlite` waits
  for the index. Once the worker ends, `cmod serve` writes each new entry into the index after the entry is saved. Until then, and for a text under three letters, a search
  reads every text in pages, which took 0.3 to 0.6 s.
- **Titles, tags, and labels stay in memory.** They are small, and every list shows them.

The fault today is that memory holds a second copy of what the database holds. The rule: memory keeps what a list needs, and a text is read when it is shown.

1. **One Precedent?** Yes, CouchDB, which `cli/src/database.ts` already copies: a view keeps keys, and `include_docs` reads the documents a call shows. The index is the FTS5 that the search of sessions already uses.
2. **Do the Modules' Precedents still hold?** Yes. No part moves.
3. **First principles:** a text is stored once. The index holds which three letters each entry has, and is made from the entries.
4. **Does today's code support it?** Yes. `stream.get` reads entries by sequence, and `threadSequences` already works this way.
5. **One call for each action?** Yes. No call of the Board changes.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes:

#### Mods

- A person can install, update, and remove a plugin.
- A person can see every plugin they have, and what cmod set up for each.
- A person can turn a plugin off and on again.
- A person can try a mod before they install it.
- A person can change a mod's options and hotkeys, and give it a secret.
- A person can change what cmod itself does for all their mods.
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

No call changes.

### Depends on

`@cmodjs/core`, as today.

## Related work

Decisions: none
Designs: [board-memory](/Users/jordan/Developer/cmod/docs/designs/board-memory/design.md) took away the second copy of every entry. This takes away the texts it left on the posts.

## Overlaps

none

## Plan

1. The index, and the search through it. Alone it already makes a search faster.
2. `textAt` and `mentions` in place of `text`, and the reads of the calls that show posts.

## Verification

`bun run --cwd cli test tests/board.test.ts tests/record.test.ts tests/database.test.ts`:

- A test: a search finds a post by a part of a word, in capitals, with an accent, with a quote in it, and by two letters.
- A test: a search does not find the old text of an edited post, or a deleted one.
- A test: a Board from before the index answers a search right after the start, and again once it is indexed.
- A test: the versions of a post edited twice answer its three texts, also after a restart.
- By hand, on one copy of the real data, today's code beside the new: `cmod serve` weighed with `footprint` 8 seconds after its address, and the time and the answer of a thread, the inbox, a task list, a channel of 30, a search by a word, and a search by a word and an author.

## Done when

- On that copy `cmod serve` with no session holds under 260 MB, for 333 to 366 MB today.
- Every one of those calls gives the same answer as today, and none is slower.

## Revisions

- 1: the first.
