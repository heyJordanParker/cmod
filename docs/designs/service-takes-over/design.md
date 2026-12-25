# On a new computer, the first session reaches cmod at once

## Request

none. A builder hit it in new homes while it proved another fix.

## Related requests

none

## Problem

A person installs cmod on a new computer. Each session waits 30 to 45 s before its first answer, and no session reaches another. It happened in 3 of 3 new homes, and with the plugin installed from a git source. It ends only when somebody stops a `cmod serve` by hand.

### Cause

The first session of a new home starts two `cmod serve`:

1. The cmod plugin runs `cmod rules sync`. That command finds no `cmod serve`, so `startedServe` starts one that outlives it. It takes `serve.lock` and listens on `serve.sock`.
2. 0.6 s later the plugin installs cmod's service, which puts its own socket at `serve.sock`. The service's `cmod serve` finds the lock taken, and exits. After five tries cmod removes the service.

Nobody listens on `serve.sock` then, and the first `cmod serve` keeps the lock.

With it taken away: the first `cmod serve` was ended right before the service started. Three sessions took 7.0, 0.6, and 0.6 s.
With it back: three sessions took 33.1, 31.6, and 32.6 s.

## Why

A person's first minutes with cmod work.

## Goal

none

## Current state

Every session on a new computer waits, until its `cmod serve` is stopped by hand.

## Solution

The `cmod serve` of the service ends one that a command started, and takes its place.

## User's perspective

The first session on a new computer answers as fast as each later one.

## UX

No `UX.md` changes.

## Architecture

```text
cli/src/commands/serve.ts
  takeLock(serve.lock)
  ├── free                              → serves, as today
  ├── held, and a command started me    → exits, as today
  └── held, and the service started me  + endServe(store), then takeLock again
                                          still held → exits with that reason, as today
```

- **The service holds the socket,** so it is the only one sessions can reach. The one a command started has to go.
- **How it knows:** the service manager hands it the listening socket, which `isInherited` already says.
- **One service runs for each store,** because launchd and systemd run one process for a label. So the holder is never another service.
- **What the ended one was doing:** it answers the calls it took and exits on SIGTERM, as today. A command it served then asks the next `cmod serve`, as `asking` in `cli/src/harness-client.ts` does at a restart.
- **Load:** one signal, once, on a new computer.

1. **One Precedent?** Yes, systemd's socket activation: the manager holds the socket, and the service it starts is the one that serves it.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** one process serves a store, and it has to be the one behind the socket.
4. **Does today's code support it?** Yes. `endServe` and `takeLock` are there.
5. **One call for each action?** Yes.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes. "A person can send a session a message." is the one this repairs:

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

No command changes.

### Depends on

As today.

## Related work

Decisions: none
Designs: [adapter-of-this-computer](/Users/jordan/Developer/cmod/docs/designs/adapter-of-this-computer/design.md) changes `cli/src/harness-client.ts`, which this one only calls.

## Overlaps

none

## Plan

1. The test below, red first.
2. The service's `cmod serve` ends the holder and takes the lock.
3. The runs in a new home.

## Verification

- A test in `cli/tests/`: a `cmod serve` a command started holds the store. A second one starts with an inherited socket. The first one ends, and a call on `serve.sock` is answered. Red today.
- With no inherited socket, the second one still exits and names the holder.

## Done when

- That test passes on GitHub.
- In a new home on a build of this, with the plugin installed from a git source, three `claude -p` sessions in a row reach `cmod serve`, and none logs that it waits for it.

## Revisions

- 1: the first.
