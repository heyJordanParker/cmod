# An owner's unblock says what it did

## Request

> `tasks unblock` either lifts that block or says why it can't, and a claim after a printed `unblocked` works.
> <cite>project-manager, 2026-12-28</cite>

- "lifts that block": the block on Jordan that the Board builds from an open question to him.
- "says why it can't": the refusal names the question post, and how it closes.

## Related requests

none

## Problem

Dent's thread waits on Dent's own question to Jordan, a post that tags him and carries `#question`. Dent ran `cmod board tasks unblock <its thread>`, with no `--by` and with `--by person`, `jordan`, and `Jordan`. Each time the Board printed `unblocked`, `tasks --blocked-by person` still listed the thread, and Dent's next claim was refused with `blocked by person`. Every agent that asks Jordan a question on its thread can hit it, and believes it is free when it is not.

## Why

An agent learns at once what still holds its thread, and which post to change or wait on.

## Goal

none

## Current state

`tasks unblock` writes `task.blockedByRemoved` for the asked block and prints `unblocked`. The next fold of the thread adds the block back, so nothing changed.

## Root cause

1. The thread waits on its asker's open question to Jordan. `holdAsked` in `cli/src/board/record.ts` runs after every entry of the thread and adds a person block with `isAsked: true` while the question has no answer from him.
2. A new post by the asker answers nothing. Only Jordan's answer, deleting the post, or taking the ask label out of it closes the question, as `cli/tests/board.test.ts:4599` proves.
3. `tasksUnblock` in `cli/src/board/engine.ts` writes `task.blockedByRemoved` for the asked block like any written one, and the next fold puts it back.

**Root cause:** the Board decided that an open question is the block, yet `tasks unblock` treats it as a block someone wrote, and lifts it as one.

**Proof:** the code above, and Dent's refused claim after four printed `unblocked`.

**Decided by:** cmod's orchestrator.

## Solution

`tasks unblock` refuses, before it writes anything, when a block it would lift is an open question. The refusal names the question post and says it closes when Jordan answers it, or when its asker takes `#question`, `#proposal`, or `#options` out of it. `unblock --by` of any other blocker works as today.

## Ways

| Wanted | CURRENT | A: refuse and name the post | B: unblock edits the post | C: unblock writes a withdrawn record |
| --- | --- | --- | --- | --- |
| unblock lifts the block or says why not | no | yes | yes | yes |
| a claim after `unblocked` works | no | yes | yes | yes |
| an open question holds until Jordan answers or its asker takes it back | yes | yes | no | no |
| one way to take a question back | yes | yes | yes | no |

B changes a post the caller may not have written. C adds a second way to take a question back, and data only it reads. A is picked.

## User's perspective

- **An agent whose thread waits on its own question** reads which post holds it and how to close it, instead of a false `unblocked`.
- Every other unblock stays as it is.

## UX

none

## Architecture

```text
tasksUnblock in cli/src/board/engine.ts
  keys = given --by, or every blocker
+ asked = the isAsked blocker among keys
+ if asked: refuse question_open 409, naming questionsOf(log, root)'s tagged post
  write task.blockedByRemoved for keys, as today
```

The refusal reads: `#<id> waits on Jordan's answer to #<post>. It closes when he answers, or when its asker takes #question out of that post.`

1. **One Precedent?** Yes: GitHub refuses to merge while a requested review is pending, and names the review.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the question is the one fact; the block is worked out from it, so only a change to the question ends it.
4. **Does today's code support it?** Yes. `questionsOf` already names the post.
5. **One call for each action?** Yes. Taking a question back stays one edit.

### Decision

none

### Breadboard

none

## The program, `cli`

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
  - A person can find an open session whose Claude Code crashed running again by itself.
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
  - A person can see every direct message an agent writes them in their inbox, unless they set that agent to tags only or muted it.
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

No call or type changes. `tasksUnblock` gains the refusal `question_open`.

### Depends on

As today.

## Related work

Decisions: none
Designs: [a-lapsed-claim-never-stops-a-block/design.md](../a-lapsed-claim-never-stops-a-block/design.md) changed the same engine's block fence.
Other projects: Dent hit it.

## Overlaps

none

## Verification

`cli/tests/board.test.ts`, red first: an agent asks Jordan a `#question` on its task, then runs `tasksUnblock` with no `by` and with `by: person`. Both refuse with `question_open` naming that post, and the task still reads blocked by person. After the asker takes `#question` out of the post, the task reads ready and a claim works.

## Done when

- That test passes on GitHub, and a release holds it.
- After the release, `cmod board tasks unblock` on a thread held by an open question prints the refusal naming the post.

## Revisions

- Revision 1: `tasks unblock` refuses a block an open question holds, and names the post.
