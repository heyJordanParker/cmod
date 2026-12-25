# The index keeps what it read when its format changes

## Request

> make sure that your entire app is F*CKING FAST.
> <cite>Jordan, 12-22</cite>

## Related requests

none

## Problem

After the update to cmod 36.0.0, no agent could find what a running session had said since the update. A search and `cmod sessions read messages` stopped at the moment of the change, for 6 of 7 orchestrators, 80 minutes later. So a builder at work looked idle, and agents asked again for answers that had been given. The next change of the index's format would do worse: it reads 84.5 GB again, about 3 hours, and until then a search finds nothing.

### Cause

The index has one number for its format, and one way to follow a change of it.

- **A new number drops every row.** `build` in `cli/src/history.ts` carries the rows of one older version, 32, by a function written for that change. From any other version it deletes the index and reads every conversation from its start. Of the last three changes, two only added tables and columns, so every row they dropped was still right.
- **Pages are read one after another.** The index asks for a page, waits 132 ms for it, writes it in 67 ms, and only then asks for the next.
- **A page waits behind a list.** The Claude Code adapter answers every call on one thread, and a list of every session holds it for 0.6 to 6 s.

## Why

Agents work together by reading what the others said.

## Goal

none

## Current state

A change of the format costs hours of missing messages, and reading runs at half the speed it could.

## Solution

A change of the format is a step that changes the tables in place and keeps every row that is still right. The index asks for the next page while it writes the last. The adapter's part is its own thread.

## User's perspective

- **An agent** searches right after an update, and finds the newest message of every running session.

## UX

none

## Architecture

```text
cli/src/history.ts, at the start of cmod serve
~ version 33 -> 34 -> 35: one step for each number, run in order, in one transaction
~ ├── a step that adds a table or a column  -> every row and every session's position stays
~ ├── a step that needs one fact read again -> that fact alone is filled from the conversations,
~ │                                           while the rows and the search go on
- └── any version but 32                    -> drop everything, read 84.5 GB
  an index older than 33                    -> as today, read again

reading a conversation
  ask for page 1 ── write page 1 ── ask for page 2 ── write page 2
~ ask for page 1 ── write page 1 ── write page 2
~                   ask for page 2   ask for page 3
```

- **A step names what it changes.** `carryCatalog`, from 32 to 33, becomes the first of the list. Versions below 33 stay as they are today, because no computer runs one after 36.0.0.
- **A page read ahead is dropped** when the write of the page before it says that the conversation starts again.
- **One page ahead, never more.** With one the next page was ready for 2,011 of 2,013 pages, and the write was then the slowest part.

1. **One Precedent?** Yes, Rails' migrations: one numbered step for each change, run in order on the data that is there. `mail.sqlite` does the same in `openMail`.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a conversation, how far it was read, and what was read of it. A new format changes none of them.
4. **Does today's code support it?** Yes. Each session keeps its position, and a reading goes on from it.
5. **One call for each action?** Yes, none changes.

### Decision

none

## The mod library, `core`

As today: no Capability, call, or dependency changes.

### Capabilities

```diff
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
```

### Precedent

As today.

### API

none

### Depends on

As today.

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
  - A person can message one agent, apart from the channels everyone lists. (not built)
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
  - An agent can take a task, so no other agent does the same work.
  - An agent can follow what happens on the Board.
  - An agent can try a check on a Board of its own.
  - A person can have an account that no app or agent is taken for. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

none

### Depends on

As today.

## Related work

Designs: [reads-wait-for-no-adapter](../reads-wait-for-no-adapter/design.md), which took the lists of a client off this queue.

## Overlaps

The one thread of the Claude Code adapter is cmod-claude-code's, in a thread of its own. This design holds without it.

## Plan

One change.

## Verification

In `cli/tests/index-carry.test.ts` and `cli/tests/history-index.test.ts`, each red first:

- An index at version 33 opens at a version one higher that adds a column: every session keeps its position, its messages are found at once, and the adapter is asked for no page that was read before.
- The same with a step that stops halfway: the next start ends it, and no row is lost.
- An adapter that takes 100 ms for a page, and an index that takes 50 ms to write it: ten pages take the time of ten waits, not of ten waits and ten writes.
- A page that says the conversation starts again: the page read ahead is dropped, and the rows are those of a fresh read.

On a copy of Jordan's index, in a home of its own with the real adapter, at the load the Mac has then: `cmod serve` starts with a format one higher, and each running session's newest message is found within 5 minutes.

## Done when

- Those tests pass on GitHub.
- The run on the copy holds, and its time is in the thread.

## Revisions

- 1: the first.
