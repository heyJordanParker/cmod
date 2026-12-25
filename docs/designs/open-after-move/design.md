# A person can move a session to another computer again

## Request

> we also need to make sure that our session moves work, because I'll be setting up a new machine soon & will want it to tkae over a lot of our work

Jordan, 12-18. `## Solution` lets the new computer open the session that moved there.

> *I* can f*cking move sessions.

Jordan, 12-23. Every way he starts a move ends in the same open, so each one works again.

## Related requests

> we also don't want to duplicate data in 300 places

This design stores nothing new. anyhost already knows which computer holds a session, and cmod asks it.

## Problem

A person moves a session from their MacBook to their Mac Studio. The MacBook ends it and uploads it, the Mac Studio restores its files, and then cmod on the Mac Studio refuses to open it. The session goes back to the MacBook. Every move to another computer fails so since cmod 33.12.0, the version that copies a session's record to each computer.

It happened on 12-25 at 14:13 UTC, with cmod 35.5.0 and anyhost 0.33.1. The Mac Studio's log says:

> refused open of session da15b33b, asked by session sessions (process 38149), because its record says it last ran on Jordans-M2-MBP

### Cause

A session's record names the computer it last ran on. `open` in `core/src/runtime/interfaces.ts` refuses when that is another computer. Only a start writes the name, and the refusal comes before the start, so a moved session can never start.

With it taken away: the same open, with the refusal left out for a session that anyhost says this computer holds, opens it. A session anyhost says the MacBook holds is still refused.
With it back: the open answers "Session moved runs on macbook, so this computer takes no open for it."

Both ran in `core/tests/runtime/interfaces.test.ts`, in a copy of `main`.

## Why

A person can hand their work to another computer, such as a new one, and close the first.

## Goal

none

## Current state

A move ends with the session back on the computer it came from.

## Solution

Before cmod refuses to open a session that last ran on another computer, it asks the program that moves sessions which computer holds it now. When that is this computer, cmod opens it.

## User's perspective

A move works from Herdr, the browser app, and the command. Nothing else changes. A session that still belongs to another computer is refused as today, so no second copy starts.

## UX

No `UX.md` changes.

## Architecture

```text
core/src/runtime/interfaces.ts, call(session, 'open')
  the record names another computer?
    no   → open
    yes  → ownerHolds(session): asks each other cmod/Sessions provider on this computer
+            this computer holds it          → open, and the start writes this computer into the record
             another one, or nobody can say  → refuse, as today
```

- **The fault:** the record says where a session last ran, and `open` read it as where the session belongs. After a move these differ until the first start.
- **The rule:** the program that moves sessions knows who holds one. anyhost gives a session one holder at a time, and takes it for the new computer before it asks cmod to open it.
- **`ownerHolds` exists.** The Board's schedules ask it the same question today. Its error text speaks only of schedules, so it will name no use.
- **anyhost changes nothing.** Its `session` answer already carries the holder as `device`.
- **`release`, `answer`, `update`, and the rest stay as they are.** They act on a session that runs, and a moved one is opened first.
- **Load:** one local question, only for an open of a session whose record names another computer.

1. **One Precedent?** Yes, VMware vSphere: the inventory says which host a machine belongs to, and that host powers it on.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** two facts, each with one owner. cmod knows where a session last ran, and anyhost knows which computer holds it.
4. **Does today's code support it?** Yes, the question and its answer exist.
5. **One call for each action?** Yes, `open`. A second call or a flag for "after a move" would let any caller skip the refusal, and start a second copy.

### Decision

none

## The cmod library, `core`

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

No call changes.

### Depends on

As today.

## The cmod program, `cli`

### Capabilities

No line changes. "A person can move a session to another computer." is the one this repairs:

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
  - An agent can answer the question that stops a session it started.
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
Designs: [one-record](/Users/jordan/Developer/cmod/docs/designs/one-record/design.md) gives the computer a session is on a record of its own. When it is built, that record answers this question.

## Overlaps

none

## Plan

1. The tests below, red first.
2. The question in `open`, and the error text of `ownerHolds`.

## Verification

In `core/tests/runtime/interfaces.test.ts`:

- The record names the MacBook, and anyhost here says this computer holds the session. An open starts it. Red today.
- anyhost says the MacBook holds it. The open is refused, and nothing starts.
- anyhost can't say, or no such program runs. The open is refused, and nothing starts.

In `cli/tests/`, with a real record:

- After that open, the record names this computer. It still does when the old computer's last change to the record, the session's end, arrives after the start.

## Done when

- Those tests pass on GitHub.
- On one computer, two homes stand for two computers, each with its own `cmod serve` and device id. A session with one answered turn ends in the first. Its files and its record are copied to the second, where a small program provides `cmod/Sessions` and says the second one holds it. `cmod sessions open` there starts it, `cmod sessions list --running` lists it, and its next answer still knows the first turn. With 35.5.0 the open is refused.

A move with anyhost between two real computers is checked by anyhost once a release holds this.

## Revisions

- 1: the first.
