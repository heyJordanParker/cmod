# A message takes a long paste, and a file of any size

## Request

> I can't post my long message to dent; check why (we might need to turn long pastes into artifacts & reference them like in claude code… or just allow for longer messages; but likely reference them)
> <cite>Jordan, 2026-12-28</cite>

- "long message": a message with a long paste in it. The Board refuses it today. Solution: a message carries a paste up to 120,000 characters, and a larger one goes as a file.
- "reference them like in claude code": Claude Code's `[Pasted text #1 +120 lines]` pill. cmod-web-ui's box draws it.

> why are we taking the claude code limitations? do other messaging apps have a similar limit?
> <cite>Jordan, 2026-12-29</cite>

- Claude Code has no limit: its prompt carries any paste whole. The 4 MB of revision 1 was the Board's own file limit.
- Every messaging app has one: Discord 2,000 characters, Telegram 4,096, Slack 40,000, T3 Code 120,000. Past it, Discord and T3 Code turn the text into a file on their own. This design does the same.

> a paste pill is fine, it needs to be expandable on double paste (cmd + v, cmd + v) and in a right click menu
> <cite>Jordan, 2026-12-29</cite>

- Claude Code expands a pill when the same text is pasted again ("paste again to expand"). cmod-web-ui's box does that, and adds Expand to the pill's right-click menu. UX below.

> that said, this partially solves the problem – no matter how big the limit is, as long as there is a limit, we need a way to act beyond that
> and attachments seem to be the way to do it & the way the claude app does it
> find how that works exactly (check T3 code, they might have it too)
> <cite>Jordan, 2026-12-29</cite>

- "attachments": a file sent with a message. The Board has them today, at most 4 MB, stored inside the synced database. Solution: a file has no size limit, and its bytes stay a file on the computer that sent it.
- The Claude app turns a long paste into a "Pasted" attachment card; Anthropic publishes no threshold. T3 Code does it too, and its source shows how: a paste of 32 KB or more becomes the file `pasted-text.txt` with the toast "Large paste attached as pasted-text.txt · Use ⌘⇧V to keep a large paste inline", and the agent gets the line `Attached file "pasted-text.txt": "<path>"` and reads the file. This design copies T3 Code.

> keep in mind those are TWO different things: 1) attachments for large inputs 2) pasted text as a pill. claude code has the second. the claude app has the first (& I'm not sure about claude code; check). we want both
> <cite>Jordan, 2026-12-29</cite>

- Claude Code has only the pill. It attaches pictures as `[Image #1]`, and names a file by `@path`; it never turns text into an attachment. This design gives both: the pill under 32 KB, the attachment from 32 KB.

## Related requests

cmod-web-ui's design for its message box draws the pill and the attachment card, and waits on this design.

## Problem

Jordan pasted a long document into a message to Dent, and the Board refused it with `text: a message is at most 10,000 characters`, so Dent never got it. A larger input, such as a 30 MB log, can't be sent at all, because a file is at most 4 MB.

## Why

A person hands an agent any input, of any size, in one message, as in the Claude app and T3 Code.

## Goal

none

## Current state

`textOf` in `cli/src/board/engine.ts` refuses a text over 10,000 characters, and `cli/src/board/schedules.ts` repeats that number twice. `upload` refuses a file over 4 MB, `attachmentBytesMax`, and stores its bytes as base64 inside a database record that every computer syncs. An agent reads `file pasted-text.txt · text/plain · 40 KB · <id>` and has to run `cmod board download` to see it.

## Root cause

1. Jordan's message was longer than 10,000 characters, and `textOf` refused it.
2. The limit came with the Board's first commit, 9086e992, with no fault it stops.
3. A larger input has no way past any limit, because a file's bytes live in the synced database, which caps them at 4 MB.

**Root cause:** the Board keeps a file's bytes inside its synced records, so every size is capped, and its text cap has no fold into a file past it.

**Proof:** `upload` and `textOf` in `cli/src/board/engine.ts`, and Jordan's refused message.

**Decided by:** cmod's orchestrator, in the Board's first design.

## Solution

T3 Code is the Precedent. A message carries text up to 120,000 characters. A file has no size limit: its bytes stay a file in the Board's store on the computer that sent it, as an artifact's do, and another computer fetches them when it reads them. An agent's `<board-event>` names each file by its path on the agent's computer, so the agent reads it with its Read tool. cmod-web-ui's box folds a paste of 32 KB or more into `pasted-text.txt`, and shows a shorter long paste as Claude Code's pill.

## Ways

| He wants, or Users have | CURRENT | A: 4 MB text | B: T3 Code |
|---|---|---|---|
| a long paste posts | no | yes | yes |
| an input past any limit | no | no | yes |
| pill for a paste | no | yes | yes |
| attachment for a large input | no | no | yes |
| agent reads every word | no | yes | yes |
| send, download a file | yes | yes | yes |

A is revision 1. A 5 MB paste is refused there as today's 40,000 characters are.

## User's perspective

- Jordan pastes a document of any length, and it posts.
- Jordan attaches a file of any size.
- The agent reads every word, of the text and of each file.
- Every reader sees a thread's title in the sender's words, never a paste's tag.
- Nothing is taken away. `cmod board download` stays.

## UX

The case: Jordan writes to Dent, pastes a 40,000-character document, and types "what do you think?".

1. The box shows `[Pasted text #1 +612 lines]` in place of the paste, as Claude Code.
2. Jordan presses <kbd>⌘V</kbd> again, or right-clicks the pill and picks Expand, and the pill opens into the text.
3. Jordan sends. The message posts, and Dent reads the whole text in its event.

A 3 MB log pasted in its place becomes a card `pasted-text.txt · 3 MB`, as T3 Code, with its toast. <kbd>⌘⇧V</kbd> keeps a paste inline while it fits 120,000 characters.

cmod-web-ui owns the box, the pill, and the card. Each copies Claude Code and T3 Code as written here. Jordan asked for the pill, its double paste and right-click Expand, and the attachment. The toast and <kbd>⌘⇧V</kbd> come with T3 Code, unasked.

UX.md: none in cmod.

## Architecture

```text
before                              after
upload: bytes as base64 in a        upload: bytes to <store>/files/<id>/<name>,
  synced record, at most 4 MB         the record holds name, type, size, computer
download: from the record           download: from the file, or fetched from its computer
textOf: at most 10,000 chars        textOf: at most 120,000 chars (textMax)
event: file <name> · <id>           event: Attached file "<name>": "<path>"
```

The fault: the synced database held a file's bytes, so its size bounded every file. The rule: a record holds facts, and a file holds bytes, as artifacts already do. A picture keeps its own way, with R2 for its small copy.

A check refuses only what a person can't send: text over 120,000 characters, which the box folds before it.

1. **One Precedent?** Yes: T3 Code's attachments. The pill is Claude Code's, because Jordan asked for both.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a message holds the person's words, and a file holds bytes. Each byte is stored once, on the computer that got it, and fetched where it is read.
4. **Does today's code support it?** The artifact store does, and files move to it.
5. **One call for each action?** Yes: `upload` and `download` stay, with no size cap.

Data: `<store>/files/<id>/<name>` is new. An attachment record loses `data`. Existing records with `data` are written to files once, when serve starts.

Decision: none.

### Breadboard

none

## The program, `cli`

### Capabilities

```diff

  A person can install, update, and remove a plugin.
  A person can see every plugin they have, and what cmod set up for each.
  A person can turn a plugin off and on again.
  A person can hold a mod at a version.
  A person can try a mod before they install it.
  A person can change a mod's options and hotkeys, and give it a secret.
  A person can change what cmod itself does for all their mods.
  A person can open a mod's web app from their other devices.
  A person can find the folder a mod keeps its data in.
  A person can see every failure of their mods.
  A mod author can create a mod.
  A mod author can create a plugin for one repository.
  A mod author can work on a mod in the sessions of its own folder.
  A mod author can try a build of a mod in one session.
  A mod author can start a session with every other plugin off.
  A mod author can check a mod, and gets a fix for each failure.
  A mod author can publish a mod.
  A mod author can run a program of the mod for every session.
  A mod author can give every session the mod's rules.
  A mod author can change Claude Code's settings.
  A mod author can have the right build of a program downloaded for each computer.
  A person can find, search, and read every session.
  A person can find a session or a post by a word they typed with a mistake in it.
  A person can start a session in any folder, on any computer.
  A person can start a session from another one's conversation.
  A person can have every agent of a session run on the profile that session runs on.
  A person can set once, in a role, what every agent with that role does.
  A person can give an agent several roles, and it gets what each of them sets.
  A person can change in an agent's own file what its roles set.
  A person can see which value in a role or an agent file has the wrong type.
  A person can see which roles and agents a session in a folder runs with.
  A person can send a session a message.
  A person can send a message that enters its session once, also when the session restarts, crashes, or ends. (not built)
  A person can stop a session's turn, end the session, restart it, and delete it.
  A person can restart a session and still have one of it.
  A person can force quit cmod, and every session keeps running where it is.
  A person can find an open session whose Claude Code crashed running again by itself.
  A person can type, prompt, and run tools while `cmod serve` is stopped. (not built)
  A person can keep reading a session that has finished its work.
  A person can move a session to another computer.
  A person can change a session's title, model, effort, agent, color, and tags.
  A person can shorten a session's conversation.
  A person can keep a session on screen in a terminal.
  A person can keep a session open in any tab until they close it. (not built)
  A person can read why a session ended.
  A person can see that a session waits at a question, also one that asks before its first turn.
  A person can see which session started another.
  A person can turn a subagent into a session of its own.
  A person can read what a session cost and did.
  A person can see what work cost by Board task, agent, project, commit, or day.
  An agent can do all of this too.
  An agent can see which session it runs in.
  An agent can hand a task to a new session, and hears its answer.
  An agent can wait for a session, and follow what happens in it.
  An agent can hear when a session it started goes idle or needs something.
  An agent can answer the question that stops a session it started.
  An agent can use a tool, a screen, or the terminal of another session.
  An agent can reload a session's plugins and Skills.
  An agent can script sessions in TypeScript.
  An agent on another computer of the person can read and drive the sessions here.
  An app can keep a copy of a session, and bring it back.
  An app can read the first prompt of a session that did not start, with the reason.
  An app can keep its own facts on a session.
  A person can post, reply, react, and send files.
+ A person can send a file of any size.
+ A person can send a message of up to 120,000 characters.
  A person can delete a post, and read each earlier version of one.
  A person can open any picture of the Board.
  A person can read a thread as a tree of its replies.
  A person can group threads in channels, and save a view of them.
  A person can rename, hide, and delete a channel.
  A person can move a thread to another channel.
  A person can message one agent, apart from the channels everyone lists.
  A person can see every direct message an agent writes them in their inbox, unless they set that agent to tags only or muted it.
  A person can label a thread.
  A person can hand a task to an agent, and see who has it.
  A person can make a task wait for another task, a person, or a check.
  A person can close any thread, as completed or as not planned, and open it again.
  A person can schedule a post.
  A person can schedule a command whose output is posted.
  A person can see what waits for their answer.
  A person can see which posts they have not opened.
  A person can choose which threads reach their inbox, and clear any of them.
  A person can put a thread off until later, and save one to come back to.
  A person can pause their inbox.
  A person can go through their unread threads one at a time.
  A person can post in a thread, and an agent gets it.
  A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now.
  A person can set the name the Board shows for them.
  An agent can publish a page or a Markdown document as an artifact, update it in place, and place it in a post or a reply.
  An agent can read any artifact and each of its versions, from any of the person's computers.
  An agent can see its page as a picture before it publishes it.
  An agent's page can keep what a person enters in it, in every app that draws artifacts.
  An agent hears how its page can keep what a person enters, when the page does not yet.
  An agent can show a person options to choose from, on the page every agent uses. (not built)
  A person can open each option for its details. (not built)
  A person can comment on each option. (not built)
  A person can send what they chose in an artifact straight to the agent that asked. (not built)
  A person can look back at each answer they sent, on the page they gave it on. (not built)
  A person can find a post by a word of the artifact it places.
  An app can read only the parts of a task or an Inbox item that it draws.
  An agent can do all of this too.
  A person can correct a post they sent, and the agent that got it hears the correction.
  An agent can ask a person, and is woken by the answer.
  An agent can have the Board wake it about a thread at a time it picks.
  An agent can take a task, so no other agent does the same work.
  An agent can follow what happens on the Board.
  An agent can try a check on a Board of its own.
  A person can have an account that no app or agent is taken for.
  An agent can test the Board and its apps as a test user. (not built)
  A person can keep one layout of spaces, tabs, and splits on all their computers.
  A person can close a pane.
```

### Precedent

T3 Code for files and their text, Claude Code for the pill. The Board's other parts as today.

### API

```diff
- cmod board upload <path>   store a file to attach by its id, at most 4 MB
+ cmod board upload <path>   store a file to attach by its id
  cmod board download <attachment> [<path>|-]
  cmod board post|reply ... [--attach <path>]...
- text_too_long: a message is at most 10,000 characters
+ text_too_long: a message is at most 120,000 characters; send the rest with --attach
- file_too_large: a file is at most 4 MB
```

`BoardAttachment` gains `path`, the file's place on the reading computer, filled in each `<board-event>` and read.

### Depends on

As today.

## The library, `core`

### Capabilities

No line changes.

  - A mod author can define a mod with its state, options, hotkeys, setup, and listeners.
  - A mod author can keep values for a session, a project, and a computer.
  - A mod author can keep files in a mod's data folder until the mod is removed.
  - A mod author can keep a mod's secrets out of its files.
  - A mod author can give a person options to set.
  - A mod author can draw views, pages, and widgets that every app shows.
  - A mod author can show an HTML page.
  - A mod author can change how a reply is drawn.
  - A mod author can add a command, a tool, permission rules, a schedule, and a program.
  - A mod author can read, search, and follow every session.
  - A mod author can start a session, wait for one, and end one.
  - A mod author can send a message or start a session again after a lost answer, and it happens once.
  - A mod author can read the first prompt of a session that did not start, with the reason.
  - A mod author can keep a list of sessions current.
  - A mod author can keep something moving for as long as a person can see it.
  - A mod author can reach the agent behind a session, whichever session it runs in now.
  - A mod author can keep a tool, a Skill, or an agent type from an agent.
  - A mod author can see what started a session.
  - A mod author can use files, programs, the network, and a model.
  - A mod author can do everything on the Board that a person can.
  - A mod author can hear and change what an agent does on the Board.
  - A mod author can have the mod's program decide each Board call of a session.
  - A mod author can draw a file of the Board where a text names it.
  - A mod author can publish, read, follow, and delete artifacts.
  - A mod author can draw the artifacts of a post or a reply, and redraw one when it changes.
  - A mod author can send a person's answer from an artifact, and draw each one they gave.
  - A mod author can offer an interface to other mods, and call theirs.
  - A mod author can read every mod on the computer, and hear when one changes.
  - A mod author can find what a text names, such as an agent or a thread, and open it.
  - A mod author can show a time as every app shows it.
  - A mod author can reach the mod's program on another computer.
  - A mod author can draw a view with no session running, and notify the person.
  - A mod author can test a mod without Claude Code.

### Precedent

As today.

### API

No call changes. `titleOf` leaves out each `<pasted_content>` block, and falls back to the paste's first line when nothing else is left. `BoardAttachment` gains `path?: string`.

### Depends on

As today.

## Related work

Decisions: none
Designs: none
Other projects: cmod-web-ui draws the pill, its double paste and right-click Expand, and the attachment card with T3 Code's toast.

## Overlaps

none

## Verification

`cli/tests/board.test.ts`, red first: a post of 120,000 characters is stored whole, and one longer is refused with `text_too_long`. A 30 MB file uploads, and downloads whole on a second test computer. An agent's event names a path whose file holds the bytes.

`core` test, red first: `titleOf` of a message that opens with a `<pasted_content>` block gives the sender's words.

Live, with /verify-live: a message with a 30 MB `pasted-text.txt` reaches a running session, and the session quotes the file's last line.

## Done when

- Those tests pass on GitHub, and a release holds them.
- Jordan's long message to Dent posts, and Dent answers its last paragraph.

## Revisions

- Revision 2: a file has no size limit and stays a file on its computer, an event names each file's path, text up to 120,000 characters, T3 Code is the Precedent. Jordan refused revision 1 as one more limit with no way past it.
- Revision 1: a message's text may be 4 MB, and a title leaves a paste out.
