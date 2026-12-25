# cmod's server reads one session's tasks to answer about one session

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant. This is running ALL of our claude sessions & bullshit like 5 gigs of ram or 200% CPU or multiple-second commands are not acceptable
> <cite>Jordan, 12-22</cite>

This design is one part of that request: the work `cmod serve` does all day.

## Related requests

none

## Problem

Every command and every screen of Jordan's waits while `cmod serve` works. On 35.4.0, over 11 minutes of a working morning, it used about 30% of a core, for a goal of 5%. The largest single piece of its own work, 10.3% of a 2-minute profile, reads every open task of every session. It does so each time a session that another one started changes its turn.

### Cause

`waitingParents` in `core/src/runtime/interfaces.ts` answers whether one session still waits for a task. It reads the 139 open and the 66 unanswered tasks of all sessions, about 250 KB, and keeps those of the one. The answer is kept only until the next write to any task or message, and those come all the time.

With it taken away: asked for one session, the same two queries took 0.15 ms at the median of 40 sessions, and gave the same rows for all 40.
With it back: 6.7 ms.

## Why

The server answers the next command sooner, and leaves its processor to the agents.

## Goal

none

## Current state

The more tasks are open on the computer, the more each turn of any of them costs.

## Solution

The two queries ask for the one session. The kept copy of all tasks goes, with the code that clears it.

## User's perspective

Nothing changes but the time.

## UX

1. An agent that another session started ends its turn.
2. Its parent shows as working or done exactly as today.

No `UX.md` changes.

## Architecture

```text
core/src/runtime/interfaces.ts
├── ~ waitingParents(all) → waitsForTask(session)    one session in, yes or no out
├── ~ tasks({ isOpen, of }) and tasks({ isOwed, of }), with `of` required
└── - `openTasks`, `readOpenTasks`, and the `writing` wrapper round 12 writes

cli/src/serve.ts
└── ~ both queries say `parent = ?`, so SQLite uses `sessions_by_parent`
      and `sessions_owed_by_parent`
```

- **The fault today:** a question about one session is answered from a list of all of them, and a copy was added in front to hide its cost.
- **Its only caller** is `viewOf`, from `moveTaskNow`, which holds one session.

1. **One Precedent?** Yes, SQLite's own way: an index on the asked column.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the parent and the state of each task, each stored once today.
4. **Does today's code support it?** Yes. Both indexes and `of` exist.
5. **One call for each action?** Yes.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes:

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

### Precedent

VS Code's shared process, unchanged.

### API

No call changes.

### Depends on

As today.

## The cmod program, `cli`

### Capabilities

No line changes:

#### Mods

- A person can install, update, and remove a plugin.
- A person can see every plugin they have, and what cmod set up for each.
- A person can turn a plugin off and on again.
- A person can try a mod before they install it.
- A person can change a mod's options and hotkeys, and give it a secret.
- A person can change what cmod itself does for all their mods.
- A person can see every failure of their mods.
- A mod author can create a mod.
- A mod author can work on a mod in the sessions of its own folder.
- A mod author can try a build of a mod in one session.
- A mod author can start a session with every other plugin off.
- A mod author can check a mod, and gets a fix for each failure.
- A mod author can publish a mod.
- A mod author can run a program of the mod for every session.

#### Sessions

- A person can find, search, and read every session.
- A person can start a session in any folder, on any computer.
- A person can start a session from another one's conversation.
- A person can have every agent of a session run on the profile that session runs on.
- A person can set once, in a role, what every agent with that role does.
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
- A person can see that a session waits at a question, also one that asks before its first turn.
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

#### The Board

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
- An app can read only the parts of a task or an Inbox item that it draws.
- An agent can do all of this too.
- A person can correct a post they sent, and the agent that got it hears the correction.
- An agent can ask a person, and is woken by the answer.
- A person can read a question that stops a session on the Board, and answer it there.
- A person has an account, and no app or agent is taken for them. (not built)
- An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

- A person can keep one layout of spaces, tabs, and splits on all their computers.

### Precedent

VS Code's shared process, unchanged.

### API

No call changes.

### Depends on

`@cmodjs/core`, as today.

## Related work

Decisions: none
Designs: [board-memory](/Users/jordan/Developer/cmod/docs/designs/board-memory/design.md) cut what the same server holds.

## Overlaps

none

## Plan

1. A test that fails today: a turn change of one task reads no task of another parent.
2. The two queries, then the deletion.

## Verification

- `env -C core bun test tests/runtime/interfaces.test.ts` and `env -C cli bun test tests/sessions.test.ts` pass, with the new test red first.
- After the release that ships it, `cmod serve profile 2` on Jordan's Mac.

## Done when

- The new test passes, and `openTasks`, `readOpenTasks`, and `writing` are gone.
- In that profile the reads of tasks stay under 1%, for 10.3% today.

## Revisions

- 1: the first.
