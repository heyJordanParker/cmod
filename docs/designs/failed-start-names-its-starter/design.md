# cmod keeps who started a session in one place, written before the session starts

## Request

Jordan, on 25 December:

> It needs to have MY f*cking sessions. Not YOUR fucking probes. It regresses for the 30th time too.

Every session an agent started names that agent, so his list leaves it out.

> fix this asap.

This part ships in the next release, before the rest of the work on who started a session.

> Fix the cause. This is a hack.

The fact gets one home. No reader falls back from one copy to the next.

## Related requests

> I want to see MY sessions, not AGENT sessions in the UI.

## Problem

Jordan finds his own sessions in the sidebar. On 24 December agents ran `cmod sessions start --fork` 23 times on a full Mac, and each start failed after 30 seconds. Each left a copy of a project agent in his list as his own, titled "/compact" or "This session is being continued".

### Cause

cmod keeps who started a session in four places, and the list reads two that a failed start never reaches:

- `data.parent` of the session's record in `cmod.sqlite`, written when the start is asked.
- `started.by` of the same record, written by `startOn` in `cli/src/serve.ts` only after the program runs. The list reads it.
- `parent` of the `sessions` table in `mail.sqlite`, written with the task, also after the start. The list reads it.
- `parent` in the metadata row of the conversation, written by the plugin once the session runs. The list reads it.

I read all 23 records. Each names its starter in `data.parent` and ended as `lost` 30 seconds after its start. None has `started`, a task, or a metadata row. Of the 3,846 records on the Mac, 318 name a starter in `data.parent` alone.

## Why

Every app tells a person's sessions from an agent's by this one fact.

## Goal

none

## Current state

A start that fails, or that nobody waited for, stays in the list with nobody named.

## Solution

The session's record holds who started it, from the moment the start is asked. Every reader takes it from there, and the other copies go.

## User's perspective

The 23 copies and every later failed start are listed as the agent's. No session Jordan started changes.

## UX

No `UX.md` changes.

## Architecture

```text
cmod.sqlite, database sessions, one record for each session, on every device
  started
    by       who asked for the start
+   parent   the session it belongs to, or none
    task, openedBy

written by
+ claimLaunch, before the harness copies or starts anything
+ adoptStarted, for a claude an agent's shell started
+ sessions.update({ parent: null })
- keepStartedBy, after the program runs

read by
+ sessionsData, parentOf, resume, restart, and costs

gone
- data.parent of the record
- parent in the conversation's metadata row, and recordLineage's copy of it
```

- **The fault:** a fact known before the start was kept by the parts that run after it, each in its own place.
- **`parent` of the `sessions` table in `mail.sqlite` stays, as the task's.** It says which session waits for the task's answer. A task can pass to another session, and 86 sessions have a starter and a task owner that differ. No reader takes it as the session's parent any more.
- **Old sessions:** the first `cmod serve` of this version writes `started.parent` once for each session that has none, from its task, else its metadata row, else `data.parent`. It keeps no reader for the old places.
- **Another device** gets the record by the Store's own copying, so a moved session keeps its parent.
- **Load:** one write fewer for each start, and no read of a metadata row for a parent.

1. **One Precedent?** Yes, a Kubernetes object. Its `ownerReferences` are written when it is created, in its own record.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** who started a session is one fact, known when the start is asked.
4. **Does today's code support it?** Yes. The record exists before the copy, and it is copied to every device.
5. **One call for each action?** Yes, `sessions.list` and `sessions.get`.

### Decision

none. It finishes one part of the approved plan that each fact of a session stands once.

## The cmod program, `cli`

### Capabilities

No line changes:

```diff
  ### Mods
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
  ### Sessions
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
  - An agent can answer the question that stops a session it started. (not built)
  - An agent can use a tool, a screen, or the terminal of another session.
  - An agent can reload a session's plugins and Skills.
  - An agent can script sessions in TypeScript.
  - An agent on another computer of the person can read and drive the sessions here.
  - An app can keep a copy of a session, and bring it back.
  - An app can keep its own facts on a session.
  ### The Board
  - A person can post, reply, react, and send files.
  - A person can delete a post, and read each earlier version of one.
  - A person can open any picture of the Board.
  - A person can read a thread as a tree of its replies.
  - A person can group threads in channels, and save a view of them.
  - A person can rename, hide, and delete a channel.
  - A person can move a thread to another channel.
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
  - A person can find a post by a word of the artifact it places.
  - An app can read only the parts of a task or an Inbox item that it draws.
  - An agent can do all of this too.
  - A person can correct a post they sent, and the agent that got it hears the correction.
  - An agent can ask a person, and is woken by the answer.
  - An agent can take a task, so no other agent does the same work.
  - An agent can follow what happens on the Board.
  - An agent can try a check on a Board of its own.
  - A person can read a question that stops a session on the Board, and answer it there. (to remove)
  - A person can have an account that no app or agent is taken for. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  ### The Workspace
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

No call changes. `sessions.list` and `cmod sessions list --json` answer `parent` and `startedBy` for more sessions.

### Depends on

`@cmodjs/core`, as today.

## Related work

Decisions: none
Designs: [one-record](/Users/jordan/Developer/cmod/docs/designs/one-record/design.md), whose rule this follows: a fact of a session stands in its record.

## Overlaps

anyhost keeps its own copy of `parent`. cmod owns the fact, and anyhost reads it.

## Plan

1. The tests below, red first.
2. The record takes `started.parent`, and every writer moves to it.
3. The readers move, and the old copies go.
4. The one-time write for old sessions.

## Verification

In the test files of `cli` that hold `sessions start --fork` and the records:

- the harness copies the conversation and then fails to launch: the list names the forking session as `parent` and `startedBy` of the copy.
- a record with `data.parent` and no `started`: after `cmod serve` starts, the list names its parent, and a second start writes nothing.
- a `claude` an agent's shell started: the list names the agent's session.
- `sessions.update({ parent: null })`: the list names no parent, also after a restart of `cmod serve`.
- a session whose task passed to another session: its `parent` stays its own.

## Done when

- The tests pass on GitHub.
- On a copy of Jordan's data, no session whose record names a starter lists without one. Today 28 of the last three days do.
- `git grep` finds no reader of a parent in a conversation's metadata row.

## Revisions

- 2: one home for the fact. Revision 1 added a third place for the list to look in.
- 1: the first.
