# A thread an agent put off wakes it at the time it picked

## Request

> also if something is waiting on me for a prologned period of time (& it's not night time for me), the owner should ping me again in a short reply; again modeling a human system
> <cite>Jordan, 12-25</cite>

An agent that asked him can come back to its question. When it does, and how it asks again, is for the way agents work, and no part of this.

## Related requests

none

## Problem

An agent asks Jordan something and ends its turn. While he leaves the question open, nothing starts the agent's next turn. So it can't remind him, however long he takes.

### Cause

The Board has a time for this, `cmod board inbox snooze <thread> --until <time>`, and it falls short twice.

- **Its end wakes nobody.** `wakeSnooze` in `cli/src/board/route.ts` tells listeners an `item.woke` event, and starts no turn of the agent. The end of an inbox pause, one function above, does start one.
- **It needs an item.** An agent that only asked has no item of that thread in its inbox, and the command answers "isn't in your inbox".

## Why

Jordan wants to be reminded, as a person at work would do it.

## Goal

none

## Current state

An agent that waits on a person sleeps until the person posts.

## Solution

An agent can put off any thread, and at that time it gets a turn that names the thread.

## User's perspective

- **An agent** runs `cmod board inbox snooze <thread> --until 3h` after it asked, and ends its turn. Three hours later it looks whether its question still stands.
- **Jordan** sees nothing of the wake. His answer comes first and ends it.

## UX

none

## Architecture

```text
cmod board inbox snooze <thread> --until <time>, by an agent
~ ├── the thread has no item in its inbox  -> it gets one, read, with no reason
  ├── a post reaches the agent first       -> the snooze ends, and that post wakes the agent, as today
  └── the time comes
      ├── listeners hear item.woke, as today
~     └── the agent gets a turn with that event, also when its session ended
```

- **Nothing is written in the thread,** and the person's inbox is untouched. The task stays blocked as it was.
- **`cmod serve` was down at that time:** it wakes the agent at its next start, because the snooze is in the agent's inbox record.
- **On several computers,** the one that runs the agent's session wakes it, as for a post.
- **A person's snooze** works as today.

1. **One Precedent?** Yes, Linear's inbox, whose snooze brings a notification back at its time.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a thread, a time, and who to wake. The snooze holds all three.
4. **Does today's code support it?** Yes. `settlePause` wakes a session with an event already.
5. **One call for each action?** Yes, `board.inbox.snooze`, unchanged.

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

No call changes. `core/docs/board.md` says that a snooze's end wakes the agent whose inbox it is.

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
+ - An agent can have the Board wake it about a thread at a time it picks.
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

```diff
  cmod board inbox snooze <id> --until <time|duration>
~   by an agent: any thread, and it gets a turn at that time
```

### Depends on

As today.

## Related work

Designs: [one-answer-one-question](../one-answer-one-question/design.md) changes the same files.

## Overlaps

none

## Plan

One change.

## Verification

In `cli/tests/board.test.ts`, each red first:

- An agent asks a person, snoozes the thread, and ends its turn: at the time it gets one wake that names the thread, and the thread has no new post.
- The person answers first: the answer wakes the agent, and nothing does at the snoozed time.
- `cmod serve` is down at the time: the wake comes at its next start, once.
- The agent's session has ended: the wake opens it, as a mention does.

## Done when

- Those tests pass on GitHub.
- A real session that snoozed a thread for a minute gets its turn.

## Revisions

- 1: the first.
