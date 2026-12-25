# A session keeps its name and its parent while the index reads it again

## Request

None. Three agents lost their names on the Board on 12-25, right after cmod 36.0.0 was installed.

## Related requests

none

## Problem

After an update the index can read a session again from its start. While it does, the session shows its first name, and every post the agent ever wrote on the Board shows that name too. On 12-25 it happened to 41 running sessions of one Mac. Three orchestrators were called "infinite memory", "okay, so I have a few things I want to do here:", and the path of a file. The person reads who wrote a post by that name. A parent the person had taken off a session came back the same way.

### Cause

`applyPage` in `cli/src/history.ts` writes the session's facts after each page: `title`, `color`, `model`, `agent_type`, `effort`, `forked_from`, `metadata`, and `goal`. In a second read the first pages hold the oldest facts, and they replace the newest ones the row had. The last page holds the newest again.

With it there: the row of a session named "cmod" reads the first prompt of that session, at 8 MB of 2 GB read.
With it taken away: to be shown by the first test below.

## Why

The person and every agent know a session by its name, also during an update.

## Goal

none

## Current state

A second read shows a session as it was at the point the read has reached.

## Solution

A second read leaves the facts of a session that has rows alone until its last page, and writes them then.

## User's perspective

- A session keeps its name, color, agent, model, and parent while its conversation is read again.
- A name the person gives it in that time shows at once.

## UX

No `UX.md` changes.

## Architecture

```text
applyPage, a page of a session
  first read                          -> facts written after each page, as today
~ second read, and not its last page  -> cursor, seq, started_at, and last_at only
  second read, its last page          -> facts written, as today
~ a new name or parent in between     -> written at once, and the last page agrees with it
```

- **The fault:** the messages of a second read go into the rows they already have, so the old ones stay readable. The facts have no such care.
- **The last page has all facts.** The adapter carries them from page to page in the state it keeps for the cursor.
- **Rows already wrong** on that Mac get right when their read ends.

1. **One Precedent?** Yes, as today.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a session's facts are those of its newest line.
4. **Does today's code support it?** Yes, `isReplacing` and `page.isLast` say when.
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

1. The tests, red first.
2. The facts in `applyPage`.

## Verification

In `cli/tests/history-index.test.ts`:

- A session with a name, a color, an agent type, a goal, and a removed parent is read again in three pages. After the first and the second page every one of them reads as before. After the third they read as the conversation says. Red today.
- The session gets a new name after the first page. It shows at once, and still after the last page.
- A first read shows the name as soon as its page has it, as today.

## Done when

- Those tests pass on GitHub.
- On the Mac where it happened, a session that is read again keeps its name.

## Revisions

- 1: the first.
