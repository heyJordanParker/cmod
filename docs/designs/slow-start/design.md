# A start of a session answers with its id at once

## Request

Jordan, on 25 December:

> It needs to have MY f*cking sessions. Not YOUR fucking probes. It regresses for the 30th time too.

A start that takes long no longer ends as a failed one, with a copy of an agent left in his list.

> Fix the cause. This is a hack.

Nobody waits for the start any more, so nobody gives it up, and the copy behind it takes about a second.

## Related requests

none

## Problem

An agent forks another session with `cmod sessions start --fork`. On a full Mac the command prints "cmod/Sessions.start passed its 30 s deadline" and exits 1. The copy of the conversation is written later all the same. Nobody starts it, and nobody holds its id. On 24 December that happened 23 times, and each copy became a row in Jordan's sidebar. The agent then tried again, and made more.

### Cause

Two things together: the copy reads the conversation thousands of times, and cmod gives every call 30 seconds.

**The copy.** `fork` of cmod-claude-code walks from the last message to the first, and searches the file again for each parent. I ran it on a copy of cmod's own conversation, 229 MB, in a process of its own, at a load of 175 to 210:

- One fork made 12,929 reads and read 9,366 MB. It took 8.6, 32.8, and 71.0 seconds in three runs, with 2.2 to 3.4 seconds of processor time. The rest is waiting, once for each read.
- Four forks at once took 29 seconds, all four alike, so they don't stand in a queue.
- One pass over the same file, which finds its 22,084 marks of a message id, took 0.9 seconds and 0.1 of processor time.

**The limit.** I compared cmod's record with the file of each copy, for the 23 starts of that evening:

- cmod marked every one `lost` between 30.0 and 30.8 seconds after its start.
- I found the files of 14. 13 were written 33 to 296 seconds after the start, and none was written to again. So the copy was finished late, and no Claude Code ever ran in it.
- Starts asked at the same moment were written at the same moment: four after 119 to 120 seconds, and four after 156 to 157.

The fork of cmod's own conversation, reported as never started in four tries, is among them: its copies were written 156 to 296 seconds after their starts.

`providerDeadline` in `core/src/runtime/interfaces.ts` already gives 10 minutes to the calls of an adapter that take long, such as `validate`. `fork` is not among them. `programConnection` in the same file gives the whole `cmod/Sessions.start` 30 seconds, whatever runs inside it.

A longer limit alone would keep the wait. An agent runs the command in a shell that Claude Code ends after 2 minutes, and four of the copies took 156 seconds.

## Why

An agent that starts a session gets its id the first time, and a full Mac gets one copy and not four.

## Goal

none

## Current state

A start that needs more than 30 seconds reports a failure and leaves a conversation behind.

## Solution

`sessions.start` answers as soon as the session's record is written, with the id cmod chose. The copy and the program follow in `cmod serve`, and nobody waits for them. A start that fails after that tells the session that asked for it, as a program that exits at its start does today.

## User's perspective

`cmod sessions start` prints the id in well under a second, also on a full Mac, and the list shows the session as starting. An agent no longer tries again for a start that is under way. What a start can refuse, it still refuses at once: a folder that is gone, an unknown agent, a claim the Board does not give.

## UX

No `UX.md` changes.

## Architecture

```text
sessions.start, in cmod serve
  check what can be refused: folder, device, agent, profile, source of the fork, claim
  write the session's record, state starting
+ answer { id, title, openedAt }
  then, in the server alone
    harness.fork copies the conversation
    harness.launch, and the program starts
+   a failure: end the record as lost, and tell the session that asked,
+     through didNotStart, as a program that exits at its start

core/src/runtime/interfaces.ts, the calls of an adapter that may take 10 minutes
    changePlugin, link, unlink, validate, test, types
+   fork
```

- **The fault:** the caller held a line open for work that needs no caller.
- **Who needs the running session waits for it by itself.** `--attach` and a message sent to a session that is starting already do.
- **The id is final.** cmod gives the adapter the id it starts under. An adapter that starts under another one is refused, as an `asAgent` start is today.
- **The copy itself gets fast in cmod-claude-code,** which owns `fork`: one pass over the file finds every message and its parent, and the copy is written from that. Without it, a session asked for on a fork still runs late.
- **Load:** 9 GB of reads less for a fork of that size, and no start an agent repeats.

1. **One Precedent?** Yes, Kubernetes: `kubectl create` answers when the object is stored, and the node pulls and starts it afterwards.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a start needs an id, a record, and somebody who does the work. The caller is none of them.
4. **Does today's code support it?** Yes. The record is written first, the list shows `starting`, and the server already tells a starter that its session did not start.
5. **One call for each action?** Yes.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes:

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

No call changes. `sessions.start` answers while the session starts, and its `process.status` is `starting`. A failure after that reaches the starter as a note, and the session's `end.reason` is `lost`.

### Depends on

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

No command changes.

### Depends on

`@cmodjs/core`, as today.

## Related work

Decisions: none
Designs: [failed-start-names-its-starter](/Users/jordan/Developer/cmod/docs/designs/failed-start-names-its-starter/design.md) keeps who asked for a start, so a start that does fail is never taken for Jordan's.

## Overlaps

How a conversation is copied belongs to cmod-claude-code. When a start answers belongs to cmod.

## Plan

1. The tests below, red first.
2. `sessions.start` answers once the record is written, and `fork` gets its 10 minutes.
3. A failed copy or launch goes through `didNotStart`.
4. `core/docs/session.md` and `cmod sessions --help` say when the call answers.

## Verification

With the clock of the test kit, so no test waits:

- an adapter's `fork` answers after 5 minutes: `sessions.start` answered its id before that, the list showed the session as `starting`, and then it runs.
- the `fork` fails: the session that asked gets one note that names the session and the reason, and the record is `lost`.
- a start in a folder that is gone is refused at once, and writes no record.
- a prompt handed to the start enters the session once.

## Done when

- The tests pass on GitHub.
- In a home of its own on Jordan's Mac, with a copy of cmod's largest conversation, four forks asked at once each print an id within a second, and all four copies are written within 5 seconds more. The list of that home holds four new sessions and no other.

## Revisions

- 3: the cause of the slow copy, measured, and its fix. The check runs in a home of its own, so it adds no row to Jordan's sidebar. Revision 2 left both out.
- 2: the start answers at once. Revision 1 only gave the caller more time to wait, and Jarvis showed that an agent's shell ends before it.
- 1: the first.
