# An app reads only the parts of a Board task or an Inbox item that it draws

## Request

> Is this done? Are there safeguards that make sure this doesn't regress too?
> <cite>Jordan, 12-22, about his text box freezing in Herdr</cite>

It is not done. With this, Herdr asks for the three fields it draws. The safeguard is Herdr's own, the design freeze-guard of cmod-herdr-ui.

## Related requests

> If fucking cmod doesn’t have proper or fast enough APIs then involve fucking cmod. No fucking hacks.
> <cite>Jordan, 12-23</cite>

The Board gets the call, so no client works around it.

## Problem

Jordan types in Claude Code inside Herdr. Every 15 seconds Herdr reads 200 Inbox items and each task that waits for him, about 210 KB, and the parse holds his keys for up to 286 ms. It keeps three fields of an item: its thread, its time, and its unread count.

An item carries the whole first and last post of its thread, and a task carries its whole post. The Board has no call for less, so every app that draws a list pays the same.

On this Mac's Board, 200 Inbox items of an agent are 1,002 KB. The 222 finished tasks of one channel are 552 KB, and their ids, titles, states, and close times are 46 KB.

### Cause

`tasksList` and `inboxItems` answer whole records, so an answer grows with the length of the posts and never with what the screen draws.
With it taken away, by picking the three fields of the same 200 items: 14 KB. With it back: 1,002 KB.

## Why

Jordan's keys stop waiting for his Inbox, and the next app that draws a list starts with a small answer.

## Goal

none

## Current state

Herdr asks for whole records and throws nearly all of each away.

## Solution

`tasksList` and `inboxItems` take `fields`, the paths of the fields the caller wants of each record. The answer holds only those. A post also carries its `title`, the one the Board already gives a thread, so a row needs neither its text nor its references.

## User's perspective

Jordan sees the same Inbox and Overview. Of the tasks that wait for him, each row keeps its words. A finished task whose first line opens with the agent it was sent to loses that name in its row, as every link to it already does. An app's author names the fields a row draws. A call with no `fields` answers as today, and each post in it also holds its `title`.

## UX

none

## Architecture

```text
Herdr, web app, a mod, cmod board --json
   |  cmod/Board.inboxItems(as, { limit: 200, fields: ['thread', 'at', 'unread'] })
   v
cmod serve, cli/src/board/route.ts
   reads whole records from its own Board      as today
   tasksList: adds the tasks of other cmod/Board providers, orders them, cuts the page
 + picks the named fields of each record, last
   v
{ items: [{ thread, at, unread }], older, mentions, unread, questions }
```

- **A path names a field, and a dot goes into it:** `task.closed.at`, `last.author.name`. A path to an object answers the whole object.
- **`fields` shapes the records only.** The page's own `cursor`, `older`, and counts always come.
- **A field a record does not have is left out,** as today when `task` is missing on a plain thread.
- **A first name no record of that list has is refused** with `invalid_request` and the names it can take, as Google answers 400 for a wrong mask. An empty list is refused too.
- **The pick runs after the merge.** The merge orders tasks by `createdAt` and `id`, so `cmod serve` asks every other provider without `fields`, and an older provider needs no change.
- **A thread has one title, and `title` is it, whole.** `threadLabel` in `core/src/references.ts` makes it today: the first line with words, as plain text with no Markdown, and without the agents it is sent to. A reference's `label` is that title's first 80 characters, as today, so a row and a link always name a thread with the same words. `threadLabel` splits into `titleOf`, the whole title, and the cut. An app never cleans a title. It only cuts it to its room.
- **Why both lengths stay:** 355 of the 590 tasks on this Mac have a title over 80 characters, up to 651. A row cut at 80 would lose words Jordan reads today, and a link inside a sentence has no room for 651.
- **A title keeps a word in angle brackets.** `replyPreview` in `core/src/utils/text.ts` drops everything between `<` and `>`, so the link to "`tasks [<channel>]`, but only…" reads "tasks [], but only…" today. The titles of 9 threads lose a word this way. It will drop only the tags a post draws, such as `<mark>`.
- **`messageView` in `cli/src/board/views.ts` works the title out,** so nothing is stored. A task of an older provider gets its title in the merge.
- **`cmod board tasks` and `cmod board inbox`** take it through `--cli-input-json`, which holds any field of the query. Without `--json` they refuse it, because the printed list needs whole records.

The wait here is the list call. `cmod board inbox` with 200 items takes 0.24 s on this Mac today, the median of three. The pick adds one pass over at most 500 records in memory, and the answer that is then written is 14 KB in place of 1,002 KB.

1. **One Precedent, whole?** `fields` copies the partial response of Google's APIs, with the paths of its FieldMask.
2. **Does each Module's Precedent hold?** Yes.
3. **From first principles:** a list needs the fields a row draws. The record is stored once, and `title` is worked out from it.
4. **Does today's Architecture support it?** Yes. Both lists are answered in `route.ts`.
5. **One simple call for each action?** Yes, the same two calls.

## The cmod program, `cli/`

### Capabilities

```diff
  ## Mods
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
  ## Sessions
  - A person can find, search, and read every session.
  - A person can start a session in any folder, on any computer.
  - A person can start a session from another one's conversation.
  - A person can have every agent of a session run on the profile that session runs on.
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
  ## The Board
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
+ - An app can read only the parts of a task or an Inbox item that it draws.
  - An agent can do all of this too.
  - An agent can ask a person, and is woken by the answer.
  - A person has an account, and no app or agent is taken for them. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  ## The Workspace
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

VS Code, as `cli/Module.md` says. `fields` is Google's, because VS Code has no lists of posts.

### API

```diff
  cmod/Board, answered by cmod serve
    thread  threads  channels  poll  schedules
~   tasksList(as, query)
~   inboxItems(as, query)
+     query.fields?: string[]     paths into each record, as 'task.closed.at'
    every call that writes stays as it is

  its types in @cmodjs/core, and a mod's calls
+   BoardMessage.title: string             the thread's one title, whole and plain
    BoardReference.label                   for a thread, the same title's first 80 characters
+   BoardTasksQuery.fields, BoardInboxQuery.fields
    board.tasks.list(query), board.inbox.items(query)     answer whole records
+   the same two with fields                              answer Partial records
```

### Depends on

`@cmodjs/core` for the types, as today.

## Related work

Decisions: [0003](../../architecture/decisions/0003-the-board-copies-slack-and-is-the-same-for-everyone.md), the Board is the same for everyone.
Designs: [board-reads](../board-reads/design.md), which made these reads fast on the server.

## Overlaps

Which fields a record has is cmod's. Which of them a screen draws is each app's.

## Plan

1. `titleOf`, `title` on every post, and `fields` on both lists in `cmod serve`, with the types and `core/docs/board.md`.
2. The refusal in `cmod board tasks` and `cmod board inbox` without `--json`.

## Verification

`bun test cli/tests/board.test.ts`, each red first:

- 200 Inbox items with long posts, asked for `thread`, `at`, and `unread`: each item holds those three alone, in the order of the whole answer, and the page's counts are the same.
- Tasks asked for `id`, `title`, and `task.closed.at`, with a second provider's tasks among them: the order and the cursor match the whole answer.
- For each of a set of posts, a reference's `label` is the first 80 characters of that thread's `title`. The set holds Markdown, an opening tag, a line over 80 characters, and `<channel>` in the line.
- `fields: ['txet']` and `fields: []` are refused, naming the fields.
- A call with no `fields` answers every field it answers today.

## Done when

- `cmod board inbox --cli-input-json '{"limit":200,"fields":["thread","at","unread"]}' --json` prints under 20 KB on Jordan's Mac. Today 200 items print about 1 MB.
- `cmod board tasks cmod --state completed --cli-input-json '{"fields":["id","title","task.closed.at"]}' --json` prints each task with those fields alone.
- The tests above pass.

## Revisions

- rev1: the first.
- rev2: `title` is the title a thread already has, so there is one.
