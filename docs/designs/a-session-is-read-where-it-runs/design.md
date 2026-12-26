# A session of another computer reads, shows, and acts as one of yours

## Request

none. The orchestrator of the Herdr plugin hit it in a run on two computers.

## Related requests

> WHERE the session happens to live is irrelevant for the workspace
> <cite>Jordan, about his Herdr tabs</cite>

A tab reaches its session on whichever computer runs it.

## Problem

Jordan clicks a session that runs on the Mac Studio. The pane asks cmod for it, cmod says it runs nowhere, and the pane opens a session that is already open. It waits 10 seconds and draws "Released". On his MacBook all 6 running sessions of other computers read that way, and on the Mac Studio 40 of 40.

A pane that already shows such a session stays at "Released" after the session ends and starts again. `cmod sessions release` of one is refused, and works on the other computer.

### Cause

1. `sessions.get` asks this computer's `cmod serve`, which holds nothing of the session and says so.
2. It then asks each other program that provides `cmod/Sessions`, this computer's before those of other computers. anyhost here answers for a session of any computer, with no process, because it only knows which computer holds it.
3. The `cmod serve` that runs the session is never asked. The list asks everyone, so the list is right.

**Root cause:** cmod asks for one session in the order the programs stand in a list, though its own record names the computer the session runs on.

- With it taken away: with no such program on the pane's computer, the pane attaches again.
- With it back: the pane stays at "Released", and the list says ready.

## Why

He works on three computers from one screen.

## Goal

none

## Current state

The list shows a session of another computer as it is. Reading that one session, attaching to it, or acting on it can reach a program that only knows where it is.

## Solution

`cmod serve` passes every call on one session to the computer that session runs on, by the session's own record.

## User's perspective

- **Jordan** clicks a session of another computer, and its screen shows. It comes back by itself after a restart there.
- **An agent** releases, answers, and reads a session of another computer with the same command as one here.
- Nothing goes away.

## UX

```text
$ cmod sessions attach <a session that runs on the Mac Studio>
- Released, after 10 seconds
+ the session's screen, at once
```

No `UX.md` changes.

## Architecture

```text
a call on one session, from a session or a program of this computer
  cmod serve here
+   ├── the record names another computer, and it is linked
+   │     ├── its cmod serve says the session runs      -> that computer answers the call
+   │     ├── it does not run, and this computer's own program says the session is here now
+   │     │                                              -> this computer answers
+   │     └── else                                       -> that computer answers
    ├── the record names this computer, or none         -> this computer answers
    └── that computer is off, or holds no such session  -> as today: here, then each other program
```

- **One place decides.** `unheldRoute` in `core/src/runtime/interfaces.ts` already picks the computer for a message this way. That rule becomes one function, and `session`, `subscribe`, `read`, and every act use it. `open`, `release`, and `answer` no longer refuse a session of a linked computer. They pass the call on.
- **A session that moved here** still stands on the computer it left until it starts here, so a program that carries sessions is asked whether it is here now. It is asked only when the session runs nowhere.
- **A call takes one hop.** A `cmod serve` never passes on a call that came from another computer. It answers it, or says it holds no such session.
- **The wait:** the other computer's running sessions are already copied here for the list, so a read of one costs no trip. Today it costs one call to anyhost.
- **A computer that is off** is no error. anyhost answers for its sessions, as today.

1. **One Precedent?** Yes, VS Code's Remote Development, as cmod's messages and Board have it: a call runs where the thing is.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** which computer runs the session. Its record holds that once, and every computer has the record.
4. **Does today's code support it?** Yes. The record named the right computer for all 6 of his sessions that read wrong.
5. **One call for each action?** Yes. No call is added, and none asks for a computer.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes.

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

The calls stay. What they answer for a session of a linked computer changes:

```diff
~ sessions.get(id)          -> the session as its computer has it, with its process
~ session.subscribe(...)    -> the changes of that computer
~ session.<every act>       -> done on that computer
```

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

As today.

### API

`cmod sessions attach`, `release`, `open`, and `answer` take a session of any linked computer.

### Depends on

As today.

## Related work

Decisions: [0001](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md), systemd is the Precedent for sessions and messages.
Designs: [a-session-read-once-is-read-everywhere](../a-session-read-once-is-read-everywhere/design.md), whose `visit` and `show` go to the computer that holds the session through this same function.
Other projects: none. anyhost's answer stays as it is.

## Overlaps

Which computer a session is on stands in two places: cmod's record, and anyhost's own list. cmod's record decides for every session that runs. anyhost's list decides only for one that moved and has not started yet.

## Verification

Each red first, with two `cmod serve`s linked in two test homes, and a program on the first that answers `session` as anyhost does:

- `sessions.get` on the first gives the process of a session that runs on the second.
- A new pane on the first shows a session that already runs on the second, with no `open` and no wait.
- A pane on the first shows the session again after it is released and opened on the second.
- `release`, `answer`, and `read` on the first are done on the second.
- With the second off, the first answers from the other program, as today.
- A session that moved to the first and has not started yet opens on the first.
- A call the second passes back is not passed on again.

## Done when

- Those tests pass on GitHub.
- On Jordan's MacBook, a read-only script finds a process with `sessions.get` for every running session of another computer that the list shows.
- A new pane there on a test session that already runs on the Mac Studio shows its screen, with no `open` and no 10 second wait.
- That pane comes back by itself after the test session is released and opened on the Mac Studio.

## Revisions

- 1: the first.
