# A question about one session no longer lists every conversation

## Request

> the /skill feature in our web app is broken

Jordan, 12-25. The web app asked cmod for every session, and the answer came after the 30 seconds a call may take.

## Related requests

none

## Problem

On a Mac with 6,051 conversations, cmod 36.0.0 takes 8 to 52 seconds to list every session, at a load of 140 to 220. The web app's menu of Skills was empty for that reason. On the same Mac the index stopped for ten minutes, because the adapter did not answer its list within 30 seconds.

### Cause

`holder` in `cli/src/harness-source.ts` asks each adapter for its whole list when a session is on no list it has, and remembers the miss for one second. A failed read of one session asks for the whole list too. The Claude Code adapter's list looks at every conversation file: 0.2 s of processor time, and 1.5 to 2 s in all on that Mac. Its reads share one thread, so each list holds up the messages a session list needs. Its own log counts 26 to 79 lists a minute, 17 to 44 s of every minute. cmod 35.5.0 looked at one file for one session.

With it there: 71 lists in a minute, 17.2 s.
With it taken away: to be shown by the first test below.

## Why

A list of every session answers in time for each app that asks, and the index keeps up.

## Goal

none

## Current state

One question about a session of another computer, or of one that is gone, walks every conversation.

## Solution

cmod asks the adapter about the one session. The whole list is for the sweep of the index alone.

## User's perspective

A list of every session, a name on the Board, and a new message in a search come sooner on a computer with many conversations.

## UX

No `UX.md` changes.

## Architecture

```text
who holds session X
  X is on the last list                -> that adapter, as today
~ X is on none                         -> ask each adapter for X alone
~ the read of X fails                  -> the error as it is, or "not held" when the adapter says so
~ a title of a session on no list      -> the same single question
  the sweep, every 5 minutes           -> the whole list, as today
```

- **The fault:** "is X yours" had no question of its own once the program stopped reading files itself, so the list answers it.
- **The question exists:** an adapter's `changes` and `state` take one session. The builder checks what each adapter answers for a session it does not hold, today's released one included, and picks the cheaper. If neither says "not held", that answer is the Claude Code adapter's to add, and this design says so in a new revision first.

1. **One Precedent?** Yes, Docker Engine: `inspect` asks for one container, and `ps` lists all.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the adapter alone knows its sessions.
4. **Does today's code support it?** Yes, both calls take one session.
5. **One call for each action?** Yes.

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

As today: Docker Engine and its runtimes, in `cli/src/harness/Precedent.md`.

### API

No call changes.

### Depends on

As today.

## Related work

Decisions: none.
Designs: none

## Overlaps

none

## Plan

1. Name each caller that reaches `holder` with a session on no list, by a count on a copy of a real store.
2. The tests, red first.
3. `holder`, the failed read, and `titles`.

## Verification

In `cli/tests/history-index.test.ts`, with the fake adapter that counts its calls:

- 50 questions about sessions no adapter holds: no list. Red today.
- A session that started after the last list is found, with no list.
- A read that fails gives its own error, with no list. Red today.
- A deleted session leaves the index, as today.

## Done when

- Those tests pass on GitHub.
- On the Mac with 6,051 conversations, the adapter's log counts at most 2 lists a minute, and every session of that Mac lists within 5 s at a load of 150.

## Revisions

- 1: the first.
