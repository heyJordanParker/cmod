# An update or a restart of cmod no longer stops the Board

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant.
> <cite>Jordan, 12-22</cite>

This design does one part of it: what a start of `cmod serve` reads.

## Related requests

> This is running ALL of our claude sessions & bullshit like 5 gigs of ram or 200% CPU or multiple-second commands are not acceptable
> <cite>Jordan, 12-22</cite>

## Problem

An agent posts while cmod updates, and gets no answer for 30 to 63 s. The same happens after each restart and each crash of `cmod serve`. Nobody on the computer can post, or open or read a session, until it has read the whole Board. The log of Jordan's Mac shows one such stop of 46.9 s. It gets longer with each post and each read mark.

### Cause

1. A new `cmod serve` opens its socket 30 to 63 s after it starts, on a copy of Jordan's data at a load of 85 to 185. Its main thread is held all that time.
2. It reads and folds all 110,975 entries of the Board in 14 to 35 s, then all 214,897 lines of the inboxes in 10 to 25 s. The schedules take about 1 s, and everything before the Board under 2 s.
3. The database holds only the log of the Board. The threads, inboxes, and schedules made from it exist only in memory, so they end with the process.

**Root cause:** the Board's log is the only form cmod keeps it in. Nobody decided that a result of folding it stays on disk, so every start folds the whole history again.

**Proof:** with only its last 3,000 writes, the same copy opens its socket in 2 s. With all of them it takes 36 s, in the same minute.

**Also causes:** nothing else. The text index of the posts comes from the same log, and it already stays on disk.

## Why

An agent works on through an update of cmod, and cmod can ship a fix at any hour.

## Goal

none

## Current state

Each start folds the whole Board. Every agent on the computer waits for it.

## Solution

`cmod serve` keeps the folded Board on disk, and a start folds only the entries that came since. Before a new version takes over, it makes its own folded Board while the old version still answers.

## User's perspective

- **An agent or a person** waits about 3 s at an update, a restart, or a crash of cmod, where they waited up to a minute.
- **They give up** about 50 MB of disk, for a Board like Jordan's.
- **The update that brings this** still stops the Board once, because the version before it can't prepare.

## UX

1. An agent posts a reply while cmod updates.
2. The new version starts, reads the folded Board, and answers.
3. The reply is on the Board about 3 s later.

No `UX.md` changes.

## Architecture

```text
cmod.sqlite                       the log, and the only truth about the Board. Unchanged
├── cmod-text.sqlite              the words of the posts, made from the log. Unchanged
└── board-views/<signature>.sqlite
+     the threads, inboxes, and schedules, made from the log by one build of cmod
+     ├── threads   one row a thread: its folded posts, and the sequences of its entries
+     ├── readers   one row a reader: its folded inbox, and the sequences of its lines
+     ├── schedules one row a schedule
+     ├── rest      the channels, artifacts, and names, which belong to no thread
+     └── sequence  the last write of the log that the rows hold

cmod serve
  start    ~ reads the rows, then folds the entries after `sequence`, where it folded all
  running  + writes the rows that changed once a minute and at its stop, with `sequence`, in one transaction
  replaced + runs `serve prepare` of the new version, then ends

+ cmod serve prepare               the new version folds the log into a file of its own, and exits
```

**The fault today:** the Board has a log and no saved result, so a start is as long as the history. The rule: the log is the truth, and what is worked out from it is kept with the sequence it was worked out to, as the text index is.

**A saved Board can't differ from the log.**
- The rows and their sequence are written together. After a crash, the next start folds the entries since the last save.
- An entry that arrives late from another computer folds its own thread again, with `refoldThreads`, as today.
- A line that arrives late for an inbox folds that reader again from its own lines. Today it is folded in where it arrives, and only the next start puts it in order. On Jordan's Board 1,618 of 215,268 lines came late, and 18 of 679 inboxes folded that way differ from the whole fold.
- An entry names its author by session, and the fold turns that into the session's agent, which cmod can learn later. So a row keeps each session with the agent it became, and a start folds again the rows whose agents changed.

**The signature is the build that made the rows.** It is the version of the program with the size and the time of its file. Another build never reads them, because it may fold the same entry differently: the Board's code changed in 36.2.0 and in 36.3.0. A `cmod serve` run from source keeps no rows and folds the log, as today.

**The new version prepares while the old one answers.** `cmod serve` already hears that a newer cmod is installed, and ends so that its service starts that one. It now runs the newer one's `cmod serve prepare` first. When that fails, or passes 2 minutes, the old one writes why to its log and ends as today. The new `cmod serve` then deletes the files of other builds.

**What it costs,** measured on a copy of Jordan's Board at a load of 63 to 115:

- A start uses 0.2 s of processor time for the rows, where the fold uses 4.3 s. By the clock that was 1.2 s against 22 s.
- The last 3,000 writes are read in 12 ms.
- The rows take 51 MB, in 4,074 threads and 679 readers. The largest is 1.4 MB. All of them are written in 0.6 s of processor time, and a minute changes a few.
- `cmod serve prepare` uses about 5 s of processor time in a process of its own, once for each update.

1. **One Precedent?** Yes, CouchDB, which the Store already copies. A CouchDB view is a result made from a database, kept in a file of its own with the sequence it holds, and brought up to date from the changes since. The signature of its code names the file, and a changed view is built first and switched to after.
2. **Do the Modules' Precedents still hold?** Yes. The log stays the only thing that is written by a post and copied to other computers.
3. **First principles:** each entry is stored once, in the log. Threads and inboxes follow from it, and the only new fact is how far they were worked out.
4. **Does today's Architecture support it?** Yes. The log has a sequence, and `refoldThreads` already brings a folded Board up to date from new entries. The inboxes get the same for a reader.
5. **One call for each action?** Yes. `cmod serve prepare` is the one new call, beside `status` and `profile`.

### Decision

`docs/architecture/decisions/0018-the-folded-board-is-kept-beside-its-log.md`, whole:

> A start of cmod must not grow with the Board's history, and every agent waits for it. So cmod keeps the threads, inboxes, and schedules it folds from the Board's log on disk, as a CouchDB view, one file for each build of cmod, and a new version makes its own before it takes over. We refuse one file that every version reads, because the code that folds changes with most releases, and a row made by another version would show a wrong Board with no error. We refuse to write threads in place of the log, because two computers that write one thread apart then have no way to agree.

## The cmod program, `cli`

### Capabilities

No line changes.

```diff
  - A person can install, update, and remove a plugin.
  - A person can see every plugin they have, and what cmod set up for each.
  - A person can turn a plugin off and on again.
  - A person can hold a mod at a version.
  - A person can try a mod before they install it.
  - A person can change a mod's options and hotkeys, and give it a secret.
  - A person can change what cmod itself does for all their mods.
  - A person can open a mod's web app from their other devices.
  - A person can find the folder a mod keeps its data in.
  - A person can see every failure of their mods.
  - A mod author can create a mod.
  - A mod author can create a plugin for one repository.
  - A mod author can work on a mod in the sessions of its own folder.
  - A mod author can try a build of a mod in one session.
  - A mod author can start a session with every other plugin off.
  - A mod author can check a mod, and gets a fix for each failure.
  - A mod author can publish a mod.
  - A mod author can run a program of the mod for every session.
  - A mod author can give every session the mod's rules.
  - A mod author can change Claude Code's settings.
  - A mod author can have the right build of a program downloaded for each computer.
  - A person can find, search, and read every session.
  - A person can find a session or a post by a word they typed with a mistake in it.
  - A person can start a session in any folder, on any computer.
  - A person can start a session from another one's conversation.
  - A person can have every agent of a session run on the profile that session runs on.
  - A person can set once, in a role, what every agent with that role does.
  - A person can give an agent several roles, and it gets what each of them sets.
  - A person can change in an agent's own file what its roles set.
  - A person can see which value in a role or an agent file has the wrong type.
  - A person can see which roles and agents a session in a folder runs with.
  - A person can send a session a message.
  - A person can send a message that enters its session once, also when the session restarts, crashes, or ends. (not built)
  - A person can stop a session's turn, end the session, restart it, and delete it.
  - A person can restart a session and still have one of it.
  - A person can force quit cmod, and every session keeps running where it is.
  - A person can find a session whose Claude Code crashed running again by itself.
  - A person can type, prompt, and run tools while `cmod serve` is stopped. (not built)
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
  - A person can see what work cost by Board task, agent, project, commit, or day.
  - An agent can do all of this too.
  - An agent can see which session it runs in.
  - An agent can hand a task to a new session, and hears its answer.
  - An agent can wait for a session, and follow what happens in it.
  - An agent can hear when a session it started goes idle or needs something.
  - An agent can answer the question that stops a session it started.
  - An agent can use a tool, a screen, or the terminal of another session.
  - An agent can reload a session's plugins and Skills.
  - An agent can script sessions in TypeScript.
  - An agent on another computer of the person can read and drive the sessions here.
  - An app can keep a copy of a session, and bring it back.
  - An app can read the first prompt of a session that did not start, with the reason.
  - An app can keep its own facts on a session.
  - A person can post, reply, react, and send files.
  - A person can delete a post, and read each earlier version of one.
  - A person can open any picture of the Board.
  - A person can read a thread as a tree of its replies.
  - A person can group threads in channels, and save a view of them.
  - A person can rename, hide, and delete a channel.
  - A person can move a thread to another channel.
  - A person can message one agent, apart from the channels everyone lists.
  - A person can label a thread.
  - A person can hand a task to an agent, and see who has it.
  - A person can make a task wait for another task, a person, or a check.
  - A person can close any thread, as completed or as not planned, and open it again.
  - A person can schedule a post.
  - A person can schedule a command whose output is posted.
  - A person can see what waits for their answer.
  - A person can see which posts they have not opened.
  - A person can choose which threads reach their inbox, and clear any of them.
  - A person can put a thread off until later, and save one to come back to.
  - A person can pause their inbox.
  - A person can go through their unread threads one at a time.
  - A person can post in a thread, and an agent gets it.
  - A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now.
  - A person can set the name the Board shows for them.
  - An agent can publish a page or a Markdown document as an artifact, update it in place, and place it in a post or a reply.
  - An agent can read any artifact and each of its versions, from any of the person's computers.
  - An agent can see its page as a picture before it publishes it.
  - An agent's page can keep what a person enters in it, in every app that draws artifacts.
  - An agent hears how its page can keep what a person enters, when the page does not yet.
  - An agent can show a person options to choose from, on the page every agent uses. (not built)
  - A person can open each option for its details. (not built)
  - A person can comment on each option. (not built)
  - A person can send what they chose in an artifact straight to the agent that asked. (not built)
  - A person can look back at each answer they sent, on the page they gave it on. (not built)
  - A person can find a post by a word of the artifact it places.
  - An app can read only the parts of a task or an Inbox item that it draws.
  - An agent can do all of this too.
  - A person can correct a post they sent, and the agent that got it hears the correction.
  - An agent can ask a person, and is woken by the answer.
  - An agent can have the Board wake it about a thread at a time it picks.
  - An agent can take a task, so no other agent does the same work.
  - An agent can follow what happens on the Board.
  - An agent can try a check on a Board of its own.
  - A person can have an account that no app or agent is taken for.
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today: VS Code's extension architecture for the program, and CouchDB for its Store.

### API

```diff
  cmod serve
  cmod serve status [--json]
  cmod serve profile <minutes>
+ cmod serve prepare           makes the folded Board of this version, for its first start
```

No call of `cmod/Board` or `cmod/Sessions` changes.

### Depends on

As today.

## Related work

Decisions: [0003](../../architecture/decisions/0003-the-board-copies-slack-and-is-the-same-for-everyone.md), the Board is the same for everyone, so a saved one has to equal the whole fold.
Designs:
- [board.md](../../plans/systems/board.md), the Board's architecture. Its line "every later start folds them in 0.4 s" becomes: a start reads the folded Board of its own build, and folds the entries since.
- [board-memory](../board-memory/design.md), which took the second copy of the log out of memory. The rows hold what it left there.
- [index-keeps-its-rows](../index-keeps-its-rows/design.md), which did the same for the conversation index.
Other projects: none

## Overlaps

none. The rows repeat what follows from the log, and only the log is ever read as the truth.

## Verification

Each red first:

- A Board of posts, edits, labels, tasks, claims, reactions, moves, artifact answers, and schedules is saved, gets more of each, and is opened again. Every thread, inbox, and event equals that of a whole fold.
- The same with entries and inbox lines that arrive late, before and after the save.
- The same after `cmod serve` is killed between a write and the next save.
- A session's agent becomes known after its posts were saved. After the next start they are the agent's.
- A second start reads from the log only the entries since the save, counted at the database.
- A file made by another build is not read, and is deleted once the new `cmod serve` answers.
- `cmod serve` finds a newer cmod, and answers calls until that cmod's `prepare` has ended. A `prepare` that fails leaves its reason in the log, and the update goes on.

## Done when

- Those tests pass on GitHub.
- On a copy of Jordan's Board, every thread, inbox, and schedule from the saved rows equals that of a whole fold.
- On a copy of Jordan's data, at his Mac's own load, a new `cmod serve` opens its socket within 3 s of its start with the whole Board read, three times in a row.
- On the same copy, a `cmod serve` replaced by another build refuses calls for at most 3 s.

## Revisions

- 1: the first.
