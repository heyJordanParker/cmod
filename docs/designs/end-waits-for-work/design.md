# Ending a session lets the sessions it started finish their work

## Request

> also make sure that everything around "ending" a parent also can work in the other way if the parent gets restored
> what I expect to happen after a restart, for example, is that you can provide anyhost the capabilities to resume ALL of my sessions from exactly where they were (parent and child sessions alike)
> <cite>Jordan, 12-09</cite>

This stays. A session that its starter's end puts to rest comes back with its starter.

## Related requests

none

## Problem

An agent finished its own work and ended its session. A session it had started was running a test of an hour, and that test died with it, twice in one day. Nobody had asked for that, and the agent in the second session heard only "Background shell command didn't finish before the previous session ended".

### Cause

`pauseTasks` in `core/src/runtime/interfaces.ts` ends the process of each session the ended one started, at once. It never asks whether that session works. cmod has a step that does ask, `release`, which waits until the session's turn has ended. `release` waits for no background work either.

## Why

An agent ends its session when it is done, and what it started elsewhere has to finish.

## Goal

none

## Current state

Ending a session stops every session it started in the middle of its work. They come back when it does.

## Solution

Ending a session puts each session it started to rest once that one has finished its work.

## User's perspective

- **A person or an agent that ends a session** loses no work in the sessions it started. Those rest once their turn and their background commands are done.
- **When the ended session comes back,** each one that rests comes back with it, as today.
- **What takes longer:** a session that never finishes, such as one with a server in the background, stays up to 4 hours, the limit cmod keeps for every idle session.

## UX

No `UX.md` changes. The lists show such a session as working until it rests.

## Architecture

```text
end of a session
├── the session itself                    ends at once, as today
└── each session it started and that runs
    ├── its task is paused with the ended one, as today
~   ├── its release is kept in its record, with the ended one's id
~   ├── at each change of its status, cmod serve looks at that release
~   │     a turn runs, or it waits at a question    -> it goes on
~   │     a background command runs                 -> it goes on, up to releaseMaxBackgroundHold
~   │     neither                                   -> its process ends, reason `release`
~   └── the ended one comes back first              -> the release is dropped, and it never stops
```

- **A message or a prompt to such a session** drops the release, as it drops every release. The session then rests by the policy of every session.
- **A session it started on another device** gets the same call through that device's server, as today.
- **After a restart of `cmod serve`** the release is still in the record, and the next look finds it.
- **Sessions a paused session started itself** rest the same way, once it has ended.
- **A plain `release`** waits for no background command, as today. Only the end of a starter does.

1. **One Precedent?** Yes, systemd, which decision 0001 names. Its `systemctl stop` sends a unit's stop to those that are `PartOf` it, and each one gets to finish within its own stop limit.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** who ends, who was started by it, and whether that one works. Each has one record already.
4. **Does today's code support it?** Yes. `releaseOnceIdle` in the session's record holds the release, and `releasePolicy` holds the limit.
5. **One call for each action?** Yes, `end` stays the one call.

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
  - A mod author can send a person's answer from an artifact, and draw each one they gave. (not built)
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

```diff
  session.end()
~   a session it started rests once its turn and its background work are done
  session.restore.pausedWith       as today, once that session rests
  session.end                      reason 'release', and `by` names who ended its starter
```

`core/docs/session.md` says "Ending a parent pauses each of its tasks as one job". That line says when they rest.

### Depends on

As today.

## The cmod program, `cli`

### Capabilities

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

No line changes.

### Precedent

As today.

### API

No command changes. The help of `cmod sessions end` and the sessions Skill add one sentence: "The sessions it started finish their work, then rest until it comes back."

### Depends on

As today.

## Related work

Decisions: [0001](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md).

## Overlaps

The new app of sessions decides this again for itself later. This keeps agents' work alive until then.

## Plan

One change.

## Verification

In `core/tests/runtime/interfaces.test.ts` and `cli/tests/serve-sessions.test.ts`, each red first:

- A session starts a second one, the second runs a background command, and the first ends: the second runs on. Once the command is done, its process ends with the reason `release`.
- The same with a turn that runs: the turn ends whole, and then the process.
- The same on a linked device.
- The first comes back while the second still works: the second never stops, and its task is no longer paused.
- The first comes back after the second rested: the second opens again, as today's test shows.
- A session at rest ends at once, as today.

## Done when

- Those tests pass on GitHub.
- In real sessions, a session that another one started finishes `sleep 60` in the background after its starter ended, and then `cmod sessions list --json` gives its end with the reason and who asked.

## Revisions

- 1: the first.
