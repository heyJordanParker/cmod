# A cmod command uses the adapter of the computer it runs on

## Request

none. A builder hit it while it ran `cmod try` from today's `main`.

## Related requests

none

## Problem

Before `cmod install`, `update`, `link`, `try`, and the other commands that change a harness do anything, they ask every adapter on every device which harness it runs. They wait for all of them, with no time limit. When one device does not answer, the command waits forever. `cmod try` also holds Ctrl+C from its start, so only `kill -9` ends it.

35.5.0 asks no adapter in `cmod try`, so the next release would add this there.

### Cause

`askedOnce` in `cli/src/harness-client.ts` takes every `cmod/Harness` provider that `cmod serve` lists, and that list holds the other devices' too.

With it taken away: a test lets the other device's adapter answer, and the command ends.
With it back: while that adapter does not answer, the command does not end.

The same list can hand a command another computer's adapter, when this one has none yet. The command would then change plugins there.

## Why

A person installs and updates mods whatever their other computers do.

## Goal

none

## Current state

These commands work while every linked device answers.

## Solution

A command asks only the adapters of its own computer.

## User's perspective

A command ends, also while another computer sleeps or its link drops messages.

## UX

No `UX.md` changes.

## Architecture

```text
cli/src/harness-client.ts, askedOnce
  script.providers('cmod/Harness')
+   only those of this computer: no device, or this computer's own
  each one's capabilities().harness → the one asked for, or the first
```

- **A command acts on this computer's files,** so another device's adapter is never the right one.
- **The rule is the one** `cli/src/serve.ts` already uses for `cmod/Repository` and the archive.
- **With no adapter here** the command says so after the wait it has today, and never uses another computer's.
- **Load:** one question less for each other device, at every such command.

1. **One Precedent?** Yes, Docker: a client asks the engine it is connected to, and no other.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a harness is changed where it is installed.
4. **Does today's code support it?** Yes, each provider names its device.
5. **One call for each action?** Yes.

### Decision

none

## The cmod program, `cli`

### Capabilities

No line changes. "A person can install, update, and remove a plugin." is the one this repairs:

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
Designs: [service-takes-over](/Users/jordan/Developer/cmod/docs/designs/service-takes-over/design.md) works in `cli/src/commands/serve.ts`.

## Overlaps

none

## Plan

1. The tests below, red first.
2. The filter in `askedOnce`.

## Verification

In `cli/tests/devices.test.ts`:

- Another device's adapter does not answer. A command that needs this computer's adapter ends. Red today.
- Only another device has an adapter. The command says that no harness is set up here, and that adapter is never asked. Red today.

## Done when

- Those tests pass on GitHub.
- `cmod hotkeys`, from a build of this, ends on a Mac whose other devices are linked.

## Revisions

- 1: the first.
