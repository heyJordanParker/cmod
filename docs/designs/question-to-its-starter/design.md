# A subagent that stops at a question asks the agent that started it, and cmod posts nothing on the Board

## Request

Jordan, on 25 December, to the two Proposals before this:

> No. THis is absurd. Why is cmod f*cking orchestrating.

> Subagent orchestration & pauses & whatnot should reach their orchestrator. That very likely doesn't need or use the board.

> T3 code was the precedent for how we run subagents & subagents need to directly notify & talk to their parent as they go idle or need stuff.

> The BOARD is used proactively from agents. It's not an automatic info dump.

> I do not say yes to f*cking permissions. The permission system should be off & I shouldn't be bothering with permissions.

> but yeah, we don't want that dependency; it's stupid.

The question goes to the agent that started the session, as T3 Code's `DelegatedTaskQuestionReactor` sends it. Going idle already reaches the starter, with the last reply. cmod's own posts on the Board go, and no question waits for him, a permission included.

## Related requests

On 23 December, about cmod's tasks for undelivered messages:

> why the F*CK do we have 20 of those identical fuckign posts??

## Problem

A builder stops at a question of Claude Code. Its orchestrator gets a message about it at once, which ends with "The person answers it in its terminal, so leave it be." So the orchestrator does nothing, and a minute later cmod asks Jordan on the Board. Work stood still up to 20 minutes for questions that needed nothing from him.

### Cause

1. **The message forbids the starter to act.** The line is `leaveItBe` in `core/src/runtime/interfaces.ts`. An agent wrote it, and Jordan never said it.
2. **An agent has no command that answers.** `cmod/Sessions` has `answer`, which the Board's replies use, and `cmod sessions` has no command for it.
3. **cmod took over from the starter.** `cli/src/asked-on-board.ts` posts the question and picks who answers it.

The first is proven by the message itself, in the conversation of every orchestrator whose builder stopped.

## Why

A stopped builder goes on as soon as its orchestrator reads the message, and Jordan hears only from agents that need him.

## Goal

none

## Current state

The starter is told and may not act. Jordan gets the question in the channel `questions`.

## Solution

The message holds the question with its choices, and the command that answers it. cmod's own posts on the Board are deleted.

## User's perspective

An orchestrator answers its builder's question itself, and asks Jordan on the Board, in its own words, only when it needs him.

Jordan gives up the channel `questions` and cmod's tasks about undelivered messages. An agent he opened himself, such as an orchestrator, has no starter. It waits in its own session, which every app shows as waiting, as before 35.4.0.

## UX

1. A builder stops at a question. Within ten seconds its orchestrator gets this message:

```text
Task 83c100ac (cmod builder 2) [waiting]:
It is stopped at a question, and goes on once that is answered:

Allow external CLAUDE.md file imports?
/srv/shared/rules.md
1. Yes, allow external imports
2. No, disable external imports

Answer with cmod sessions answer 83c100ac <number>, or with your own words, which decline it.
```

2. It runs `cmod sessions answer 83c100ac 1`, or `cmod sessions answer 83c100ac "Copy the rules into the project instead."` The builder goes on.
3. When only Jordan can say, the orchestrator posts its own question in its thread, as for any other work, and then answers the builder.

No `UX.md` changes.

## Architecture

```text
a session waits at a question
├── cmod serve reads it: waitingFor.question, .choices             as today
├── taskMoveOf → a message to the session that started it          as today
│     ~ holds the question, its choices, and the command
│     - "The person answers it in its terminal, so leave it be."
│        └── + cmod sessions answer → cmod/Sessions answer → its keys
├── no session started it → waiting, in every app                  as today
- └── cli/src/asked-on-board.ts, its test, and its minute sweep
-     ├── a task in the channel `questions`, a tag, a close
-     └── askedPost, a column of the `sessions` table

a person's message reaches no session for an hour
├── - onStuck → a task on the Board
└── + a failure in cmod's Log
```

- **The fault today:** one part of cmod tells the starter and forbids it to act, and another asks the person. Running agents belongs to the starter, and the Board to whoever writes there.
- **`answer` reads the screen again** before it presses, as today. With no question there, it presses nothing and says so.
- **A number is the one on the screen,** so the first choice is 1.
- **The command prints the question it answered,** with the choice, so the agent sees what it answered.
- **Words decline the question,** and reach the builder as a message from the agent that wrote them, as `cmod sessions send` signs one.
- **On another computer:** the message and `answer` already cross to the device that runs the session.
- **A permission question** is Claude Code's own, and by decision 0013 the adapter settles it, so it reaches neither the starter nor a person. Until the adapter does, the starter answers one with this command, as any other question.
- **The message waits on nothing new:** it leaves with the change to `waiting`, as today. The sweep that ran each minute goes.
- **The Log's failure** names the message, its writer, and its reader. `cmod sessions read mail` shows it as undelivered, as today.

1. **One Precedent?** Yes, T3 Code's delegated tasks. A blocked task wakes its parent, which reads the question and answers it with one call. T3 Code's message also says when the parent may answer. cmod leaves that line out, because the starter answers every question.
2. **Do the Modules' Precedents still hold?** Yes. The Board stays Slack, where people write the posts. A session stays a systemd unit.
3. **First principles:** the open question, held once in the session's record, and who started the session, held once too.
4. **Does today's code support it?** Yes. The message, the choices, and `answer` are there, and the rest is deleted.
5. **One call for each action?** Yes, `answer`, for the command and the browser app.

### Decision

[0012](/Users/jordan/Developer/cmod/docs/architecture/decisions/0012-cmod-posts-nothing-on-the-board-by-itself.md), already on `main`: cmod posts nothing on the Board by itself.

[0013](/Users/jordan/Developer/cmod/docs/architecture/decisions/0013-claude-codes-permissions-are-off.md): Claude Code's permissions are off, and no permission question reaches a person.

## The cmod program, `cli`

### Capabilities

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
  - A person can give an agent several roles, and it gets what each of them sets. (not built)
  - A person can change in an agent's own file what its roles set. (not built)
  - A person can see which value in a role or an agent file has the wrong type. (not built)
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
- - An agent can answer the question that stops a session it started. (not built)
+ - An agent can answer the question that stops a session it started.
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
- - A person can read a question that stops a session on the Board, and answer it there. (to remove)
  - A person can have an account that no app or agent is taken for. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  ### The Workspace
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
  - A person can close a pane.
```

### Precedent

As today.

### API

One command is added, and every other stays:

```diff
+ cmod sessions answer <session> <choice, by its number | your own words> [--json]
```

### Depends on

As today.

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

VS Code's extension API, unchanged.

### API

No call changes.

### Depends on

none

## Related work

- Decisions: [cmod holds no workflow](/Users/jordan/Developer/cmod/docs/architecture/decisions/0002-cmod-holds-no-workflow.md) and [cmod posts nothing on the Board by itself](/Users/jordan/Developer/cmod/docs/architecture/decisions/0012-cmod-posts-nothing-on-the-board-by-itself.md).
- Designs: [waiting-session](/Users/jordan/Developer/cmod/docs/designs/waiting-session/design.md), whose post on the Board goes and whose reading of a question stays. [persons-alerts](/Users/jordan/Developer/cmod/docs/designs/persons-alerts/design.md), whose task goes.

## Overlaps

none

## Plan

1. The tests below, red first.
2. The message, and `cmod sessions answer`.
3. The two posts, their files, and the column go.
4. `skills/sessions/SKILL.md`: under "Wait for the wake", a session that asks is answered with `cmod sessions answer`, and section 5 keeps the terminal for a dialog that is no question.
5. After the release, the one thread in `questions` moves to the channel `cmod`, and the channel is deleted.

## Verification

With the fake Harness, which holds a session at a question:

- The starter gets one message with the question, each choice, and the command. Red today.
- `cmod sessions answer <session> 1` presses the first choice once, and prints the question. Red today.
- Words decline the question, and reach the session once, from the agent that wrote them. Red today.
- No question on the screen: no key is pressed, and the command fails with that reason.
- The question stands for two minutes: the Board holds no new thread. Red today.
- A person's message waits an hour: the Log holds one failure, and the Board no new thread. Red today.

## Done when

On a build of it, in a home of its own:

- a session starts another, which stops at a question. The starter gets the question, answers with the command, and the other goes on
- the Board of that home holds no thread that cmod wrote

After the release, the channel `questions` is gone.

## Revisions

- 3: no permission waits for a person, by decision 0013, and the example is a question that is no permission.
- 2: the message no longer says who may answer, which revision 1 wrote into cmod against decision 0002.
- 1: replaces the design that put the question in the thread of the work, which Jordan refused.
