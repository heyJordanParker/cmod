# The session list answers while no adapter is connected

## Request

none. cmod builder 1 hit it in the release trial of `main`.

## Related requests

none

## Problem

An agent or a person lists sessions, and `cmod sessions list` fails with "An adapter is not connected to cmod serve yet". It fails on every call for as long as no adapter is connected, though the index holds every row. 35.5.0 answers the same list.

### Cause

`agentRows` in `core/src/runtime/interfaces.ts` puts an agent's branches under its main session. When the list does not hold that main session, it asks `computer.session` for it. The index does not hold it either, so `getSession` asks the adapters, and `harnessSource` throws because none is connected.

With it taken away: 3 of 3 lists answered 4,857 sessions in a home with no adapter and a copy of Jordan's data.
With it back: 3 of 3 failed in the same home.

`unheldRoute` meets the same error for a message to a session the index does not hold.

## Why

A list tells an agent which sessions there are, and one row it can't fill is no reason to answer nothing.

## Goal

none

## Current state

With an adapter installed, 8 of 8 real starts listed without an error. With none, the list never answers.

## Solution

A question about one session that the index does not hold answers "not found" when no adapter is connected to say otherwise.

## User's perspective

The list always answers. An agent whose main session nobody can read stands under its newest branch, as it does today when that session is deleted.

## UX

No `UX.md` changes.

## Architecture

```text
getSession(session), cli/src/history.ts
  the index holds it           answer it
  an adapter is connected      ask it, as today
+ no adapter is connected      answer undefined

the sweep that forgets sessions
  no adapter is connected      keep every session, as today
```

- **The fault:** "nobody can say" was an error for a reader and a safeguard for the sweep, in one throw. The sweep needs it, so that it forgets no session. A reader does not.
- **`harnessSource` throws its own type** when no adapter is connected, so the reader can tell it from a real failure. Every other failure of an adapter still reaches the caller.
- **Load:** none added.

1. **One Precedent?** Yes, `docker ps`, which lists what the engine knows.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the index is what cmod knows. An adapter can add to it, and its absence takes nothing away.
4. **Does today's code support it?** Yes, `NotHeld` already tells "not there" from a failure.
5. **One call for each action?** Yes.

### Decision

none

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

No call changes.

### Depends on

`@cmodjs/core`, as today.

## Related work

Decisions: none
Designs: none

## Overlaps

none

## Plan

1. The tests below, red first.
2. The typed error, and the reader that answers `undefined` for it.

## Verification

- no adapter connected, and an index that holds a branch whose main session it does not hold: `cmod sessions list` answers every row, exit 0.
- the same index: a sweep forgets no session.
- an adapter that is connected and fails a read: the list still names that failure.

## Done when

- The tests pass on GitHub.
- The release trial of `main` against 35.5.0 times `cmod sessions list` in its sealed home, and passes.

## Revisions

- 1: the first.
