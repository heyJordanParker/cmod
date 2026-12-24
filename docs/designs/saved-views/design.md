# A Board list with a saved view answers at once

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant.
> <cite>Jordan, 12-22</cite>

This design is one part of that request: the two reads of the Board that hold up `cmod serve` most today.

## Related requests

none

## Problem

A person sends a post, drags in a page, or opens a list while their agents work. `cmod serve` answers all of it from one thread, so each waits until that thread is free. In the 102 minutes before this design, the longest wait of a minute was 331 ms at the median, over 1 s in one minute of ten, and 5.6 s at worst.

I profiled `cmod serve` 34.6.0 on Jordan's Mac for 120 seconds, with about 45 sessions open. Its main thread was busy for about a fifth of that time, 25,149 samples. **Two reads of the Board take a fifth of it:**

| Read | Share | What it does each time |
| --- | --- | --- |
| The list of channels, `channels` in `cli/src/board/engine.ts` | 15.0% | goes through every post of every thread to date one saved view |
| The name of an author, `nameOf` in `cli/src/board/route.ts` | 4.5% | asks the disk again for each post of an agent that has no title |

The channel list held the thread for up to 338 ms at once. The web app asks for it after each change on the Board, 19 to 39 times a minute.

### Cause

A saved view is a channel that shows the threads its rules match. Jordan has one, `goals`, for the threads with a `status` label. The Board keeps nothing about which threads match, so it checks each post of each thread again for every list. For each post it also copies all labels of the thread's first post.

An author's name is held for 30 seconds, but only when the agent has a title. An agent without one is looked up for every post it wrote.

With it taken away: with the first post's labels read once per thread, a list of `goals` takes 12 to 14 ms of processor time on a copy of the real Board.
With it back: it takes 18 to 25 ms.

## Why

Jordan's posts, pages, and lists stop waiting behind a list of channels nobody looks at.

## Goal

none

## Current state

The list of channels costs more with each post the Board ever took.

## Solution

A saved view remembers each thread's answer until that thread changes. An author without a title is remembered as long as one with a title.

## User's perspective

Lists, posts, and pages wait less while agents work. Every answer stays the same. They give up nothing.

## UX

none

## Architecture

```text
a post, a label, or a move of a thread
   └── foldEntry, cli/src/board/record.ts    sets log.touched for the thread    as today
channels, and threads of a saved view, cli/src/board/engine.ts
   for each thread
     touched as before  → the answer held for it
   + touched since      → check its posts, and hold the answer
nameOf, cli/src/board/route.ts
   + holds an author without a title for the same 30 seconds
```

- **What a view holds for a thread** is the `touched` number it was checked at, whether the rules match, and the time of its last post. It is memory only, worked out again after a restart.
- **`touched` already exists.** Each entry that changes a thread sets it, so no write has to tell a view anything.
- **A change to a view's rules** starts that view with nothing held.
- **Only saved views hold answers.** Their rules name channels and labels, which only the thread's own entries change. A search by author or text stays as it is.
- **A label check reads the first post's labels once per thread,** and no labels when no label is asked for.
- **`forget` drops an author's held name** when its title changes, as today, so a new title still shows at once.

1. **One Precedent, whole?** IMAP, which the Board's threads copy already: a mail server answers from the index it keeps of a mailbox, and opens no mail for it.
2. **Does each Module's Precedent hold?** Yes. No part moves.
3. **From first principles:** a list costs what changed since the last one, and not what the Board holds.
4. **Does today's Architecture support it?** Yes. `log.touched` is the version of a thread.
5. **One simple call for each action?** Yes. No call changes.

## The cmod program, `cli/`

### Capabilities

None changes. The whole list:

```text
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
- An agent can do all of this too.
- An agent can ask a person, and is woken by the answer.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)
## The Workspace
- A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

VS Code's shared process, as `cli/Module.md` says.

### API

none

### Depends on

`@cmodjs/core`, as today.

## Related work

Decisions: none.
Designs: [board-reads](../board-reads/design.md) did the same for unread threads and titles, and [list-fields](../list-fields/design.md) makes the answers smaller.

## Overlaps

The web app asks for the channels again after each change. That is its own to decide, and costs little after this.

## Plan

1. The held answers of a saved view, and the label check.
2. The held name of an author without a title.

## Verification

`bun test cli/tests/board.test.ts`, each red first:

- A saved view is listed, one of its threads gets a post, and it is listed again. The second list checks the posts of that thread alone, counted by the reads of a post's labels.
- A thread that gets the label joins the view, one that loses it leaves, and one that is deleted or moves away leaves. The channel's `lastIndex` follows each.
- A change of the view's rules shows the threads of the new rules.
- 100 posts of an agent without a title ask for its name once.
- An agent that gets a title shows it in the next answer.

## Done when

- `cmod serve profile 2` on Jordans-M2-MBP, with the sessions of a working day open, gives `channels` and `nameOf` under 2% together. Today they take 19.5%.
- The tests above pass.

## Revisions

- rev1: the first.
