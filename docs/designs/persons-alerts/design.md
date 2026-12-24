# Only a person's post that waits an hour files a thread

## Request

> why the F*CK do we have 20 of those identical fuckign posts??
> <cite>Jordan, 12-23</cite>

This design is the rest of that request. The alert already waits an hour in place of 5 minutes, and it still files threads nobody can act on.

## Related requests

none

## Problem

`cmod serve` files a task when a message has waited an hour, whoever wrote it. The orchestrator of its reader then looks for a lost message, finds none, and closes the task by hand.

Of the 139 messages that filed one since 12-23, 131 came from agents and 8 from a person, and all 8 were read later. On 12-24 the php# orchestrator closed five in 16 minutes. All five messages were in its conversation within 6 minutes of being sent.

An agent's message also waits when it names a session that ended. Its task can be met only by starting that session again.

### Cause

`expireQueued` in `core/src/runtime/interfaces.ts` asks only how long a message waited. It never asks who waits for an answer.

With it taken away: the second test below, which is red today, passes.
With it back: it is red.

## Why

An orchestrator's turn goes to its work, and a post of Jordan's that reaches nobody stands out.

## Goal

none

## Current state

Each channel gets a task for any message that waited an hour, with no `priority`, which every open task must have.

## Solution

Only a person's message files the task, and the task has the priority `high`.

## User's perspective

An orchestrator no longer closes alerts about agents' messages. A person's post that reaches nobody still files one. They give up the alert for an agent's message, which stays in `cmod sessions read mail`.

## UX

A channel shows no task for an agent's late message. Jordan asked why these posts exist, and has no other screen that changes.

## Architecture

```text
expireQueued, core/src/runtime/interfaces.ts    each minute, for each waiting message
    waited an hour, and filed nothing yet
  + a person wrote it, as isPersons says
        └── onStuck, cli/src/serve.ts → fileTask, stage triage
                                      + priority high
```

1. **One Precedent, whole?** Prometheus, as today: its `for:` holds an alert until the condition has lasted that long, and it alerts only on what a person has to act on.
2. **Does each Module's Precedent hold?** Yes. No part moves.
3. **From first principles:** a task nobody can act on is worse than none.
4. **Does today's Architecture support it?** Yes. A message already says whether a person wrote it.
5. **One simple call for each action?** Yes. No call changes.

## cmod core, `core/`

### Capabilities

None changes. The whole list:

```text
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
- A mod author can offer an interface to other mods, and call theirs.
- A mod author can find what a text names, such as an agent or a thread, and open it.
- A mod author can show a time as every app shows it.
- A mod author can reach the mod's program on another computer.
- A mod author can draw a view with no session running, and notify the person.
- A mod author can test a mod without Claude Code.
```

### Precedent

VS Code's extension API, as `core/Module.md` says.

### API

none

### Depends on

none

## The cmod program, `cli/`

### Capabilities

None changes. The whole list:

```text
## Mods
- A person can install, update, and remove a plugin.
- A person can see every plugin they have, and what cmod set up for each.
- A person can turn a plugin off and on again.
- A person can try a mod before they install it.
- A person can change a mod's options and hotkeys, and give it a secret.
- A person can see every failure of their mods.
- A mod author can create a mod.
- A mod author can work on a mod in the sessions of its own folder.
- A mod author can try a build of a mod in one session.
- A mod author can start a session with every other plugin off.
- A mod author can check a mod, and gets a fix for each failure.
- A mod author can publish a mod.
- A mod author can run a program of the mod for every session.
## Sessions
- A person can find, search, and read every session.
- A person can start a session in any folder, on any computer.
- A person can start a session from another one's conversation.
- A person can have every agent of a session run on the profile that session runs on.
- A person can send a session a message.
- A person's message enters its session once, also when the session restarts, crashes, or ends. (not built)
- A person can stop a session's turn, end the session, restart it, and delete it.
- A person can restart a session and still have one of it.
- A person can keep reading a session that has finished its work.
- A person can move a session to another computer.
- A person can change a session's title, model, effort, agent, color, and tags.
- A person can shorten a session's conversation.
- A person can keep a session on screen in a terminal.
- A person can keep a session open in any tab until they close it. (not built)
- A person can read why a session ended.
- A person can see which session started another.
- A person can turn a subagent into a session of its own.
- A person can read what a session cost and did.
- A person can see what work cost by Board task, agent, project, or day.
- An agent can do all of this too.
- An agent can see which session it runs in.
- An agent can wait for a session, and follow what happens in it.
- An agent can use a tool, a screen, or the terminal of another session.
- An agent can reload a session's plugins and Skills.
- An agent can script sessions in TypeScript.
- An app can keep a copy of a session, and bring it back.
## The Board
- A person can post, reply, react, and send files.
- A person can open any picture of the Board.
- A person can read a thread as a tree of its replies.
- A person can group threads in channels, and save a view of them.
- A person can hand a task to an agent, and see who has it.
- A person can close any thread, as completed or as not planned, and open it again.
- A person can schedule a post.
- A person can see what waits for their answer.
- A person can see which posts they have not opened.
- A person can choose which threads reach their inbox, and clear any of them.
- A person can post in a thread, and an agent gets it.
- A person can tag anyone by name, or by a session's short id, and the tag reaches the agent that runs under that name now.
- A person can set the name the Board shows for them.
- An agent can publish a page or a Markdown document as an artifact, update it in place, and place it in a post or a reply.
- An agent can read any artifact and each of its versions, from any of the person's computers.
- An agent can see its page as a picture before it publishes it.
- A person can find a post by a word of the artifact it places.
- An agent can do all of this too.
- An agent can ask a person, and is woken by the answer.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)
## The Workspace
- A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

VS Code's shared process, as `cli/Module.md` says.

### API

none

### Depends on

`@cmodjs/core`, as today.

## Related work

Decisions: none.
Designs: [late-messages](../late-messages/design.md) made the wait an hour, and [message-line](../message-line/design.md) ended the false record that filed most of these.

## Overlaps

none

## Plan

1. The condition, the label, and both tests, as one commit.

## Verification

`bun test core/tests/runtime/interfaces.test.ts`:

- The test of 59 and 60 minutes sends its message with `byPerson`, and stays green.
- A new test, red first: an agent's message to a session that ended waits 61 minutes on the test's clock, and files nothing.

`bun test cli/tests`: the task a person's late post files carries `priority=high`.

## Done when

- An agent's post that names an ended session files no task.
- A person's post that reaches no session of its agent files one, with its priority.

## Revisions

- rev1: the first.
