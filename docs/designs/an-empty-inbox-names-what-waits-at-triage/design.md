# An empty inbox names your threads that wait at triage

## Request

> 10. agents take hours to even post board updates or move messages or do triage
> <cite>Jordan, 12-23</cite>

- "take hours to ... do triage": an agent that emptied its inbox reads which of its threads still wait there.

## Related requests

> No. ... Agents skip MOTHERUFCKING TRIGE OR POSTING THEIR SHIT ON THE BOARD.
> <cite>Jordan, 12-23</cite>

## Problem

An orchestrator files a thread, and the thread stands at triage for hours. In 24 hours up to 25 December 20:03, 15 threads stood there for over an hour with nothing to wait for. In 10 of them the orchestrator had filed the thread itself. Jordan can't see that work move, and whoever hit the fault waits.

### Cause

A thread you file yourself gives you no inbox row, because the inbox tells you what others did. Then `cmod board inbox --unread` prints "nothing reached you", which reads as "you are done". The rules name a second command for the threads at triage, and agents skip it: the Dent orchestrator did on 24 December, and its thread stood for 87 minutes.

## Why

Work that somebody found is sorted in the same turn, not hours later.

## Goal

none

## Current state

With an empty inbox an agent reads one line, whether five threads wait for its triage or none.

## Solution

The empty inbox names them.

## User's perspective

- **An orchestrator** reads what is left to sort in the place it looks last.
- **An agent that owns no such thread** reads what it reads today.

## UX

```text
$ cmod board inbox --unread
nothing reached you
2 threads of yours wait at triage:
#<thread id>  cmod         Exit tests in `serve.test.ts` fail by chance
#<thread id>  how-we-work  A release does not start when its commit was ...
```

The rows have the form of `cmod board tasks list`. This is a tool only agents read.

## Architecture

```text
inbox --unread
  ├── rows left      -> the rows, as today
  └── no row         -> today's line
+                      + the ready tasks with stage=triage whose Owner is the caller
```

- **The Owner** is the assignee, else whoever started the thread, as the Board has it everywhere. So a thread filed with no assignee is named to the agent that filed it.
- **One read:** `tasksList` with the state and the label, over every channel, filtered in the command. It runs only when the inbox is empty.
- **The inbox keeps its meaning.** A waiting thread is no item in it, and `--json` stays the page of items.

1. **One Precedent?** Yes, `git status`: with nothing to commit, it still names what waits, such as commits not pushed.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** which threads at triage are the caller's. The Board stores both facts.
4. **Does today's code support it?** Yes.
5. **One call for each action?** Yes, none changes.

### Decision

none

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
  - A person can have an account that no app or agent is taken for. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

```diff
~ cmod board inbox --unread      -> with no row: today's line, then the threads of yours at triage
```

Every other command, and `--json`, stays as it is.

### Depends on

As today.

## Related work

Decisions: [0003](../../architecture/decisions/0003-the-board-copies-slack-and-is-the-same-for-everyone.md). The inbox itself does not change.
Designs: none

## Overlaps

none

## Verification

In `cli/tests/board.test.ts`, each red first:

- An empty inbox, and one ready task at triage assigned to the caller: `inbox --unread` prints today's line, then that thread.
- The same for a thread the caller filed with no assignee.
- A thread at triage of another agent, a blocked one, and one at backlog: today's line alone.
- `--json` prints the page of items alone.

## Done when

- Those tests pass on GitHub.
- After the release, an orchestrator with an empty inbox and one thread of its own at triage reads that thread.

## Revisions

- 1: the first.
