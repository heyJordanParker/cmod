# An agent learns that a session it gave work to waits at a question

## Request

none from Jordan. The project manager filed it from its review of the Board, after Dent lost 20 minutes to a session that stood at a question.

## Related requests

Jordan, typed in a Dent session on 20 December:

> why are you and all your agents idle??

Jordan, on 22 December, about the copies one agent runs as:

> No. This leaks totalrecall internals (the copies) to the broader world.

> needs to ENCAPSULATE those copies so Jarvis remains ONE agent for the entire system.

> the solution is:
> 1. cmod exposes sufficient extension points
> 2. totalrecall, internally, does the routing for everything

No list, message, or field of this design names a copy to anyone outside its agent.

## Problem

An agent hands a session work, the session stops at a question only a person can answer, and nobody hears of it.

- **On 23 December** Dent's production check restarted at 20:42Z and stood at Claude Code's question about imports in CLAUDE.md. For over 20 minutes cmod called it `starting`, and Dent's message stayed in its queue.
- **On 24 December** six copies of Jarvis stopped in the middle of a turn, at Claude Code's question about the Opus model, and held two design reviews. Jordan has since set its answer for every session. Two faults of cmod stay for any other question:
  - `cmod sessions end` answered `ends once its turn ends`, and a turn at a question never ends. Jarvis had to kill the process by its number.
  - Killing three others did not help. A message still waited for each, so cmod started them again, one of them twice within seconds.

### Cause

1. **At the start, cmod knows only what Claude Code lists.** Claude Code writes its record of a session after those first questions. I started a session that stood at the question about imports. It had no record, and cmod's list said `running` 70 s later.
2. **`waiting` tells only the session that started it.** `taskMoveOf` wakes a parent. A session that got its work by a message or a Board post has none.
3. **`end` asks the session's own cmod plugin, which waits for the turn's end,** `perform` in `core/src/runtime/conversations.ts`.

With each taken away and with it back: the first three tests under Verification, before and after the change.

## Why

An agent asks the person, or gives the work to someone else, within minutes. Today it finds out when somebody looks at the screen.

## Goal

none

## Current state

The question stands on the session's screen, and its mail waits. The list says `running`.

## Solution

- A session that asks before its first turn has the status `waiting`, with what its screen says.
- After a session has waited for a minute, at its start or in a turn, cmod tells each agent whose work it holds, once.
- `cmod sessions end` ends a session at a question at once. A message that another session had handed on to it goes back to that session, so it does not start the ended one again.

## User's perspective

An agent hears of a question within about two minutes. A person sees `waiting` in the list, and in each app that draws that status today.

They give up one thing: `end` on a session at a question no longer lets the person answer first.

## UX

1. Dent sends its production check a go-ahead. The check stands at the question about imports.
2. A minute later Dent gets this message and starts a turn on it:

```text
Session ff346dd7 (validate production 3.10.1) has waited at a question since 20:42Z:
Allow external CLAUDE.md file imports?
It has not answered your message 73475. A person has to answer the question, in its
terminal. cmod terminal screen ff346dd7 prints it.
```

3. Dent asks Jordan to answer it, and goes on with other work. Starting the check again would bring the same question back.
4. Jordan answers in the terminal. The check takes Dent's message and runs.
No screen of an app changes. The apps draw `waiting` already.

## Architecture

```text
cmod serve
├── readRunning, a session it launched that Claude Code has not listed
│     + its terminal has drawn text for 10 s → waiting, question: the screen's last lines
├── status waiting, from Claude Code's record as today
├── parent of a task                          → woken at once, as today
├── the minute sweep, expireQueued
│     + waiting for 60 s → tell, once for each message
│         ├── a session sent the message    → that session
│         ├── an agent wrote the post       → that agent
│         └── another session handed it on  → nobody
└── end
      ├── waiting     + the process stops now, and a message handed on goes back
      └── any other     its plugin ends it after the turn, as today
```

- **How cmod knows a question at the start.** A normal start is listed as it draws. I timed two on this Mac: the record came 0.1 s and 0.4 s after the text. At a question there is text and never a record. So text that has stood for 10 s with no record is a question, whatever its words.
- **Which messages count.** Those the session holds or has queued, and those it took into the turn that is open. The parent is left out, because it was woken with `waits for the person in its terminal`.
- **Once.** The message's row in the `queue` table gets `waitToldAt`, beside `alarmedAt`, so a restart of `cmod serve` tells nobody again.
- **A message that was handed on** has a `via`. Its sender gave it to one agent, so cmod tells that sender nothing of the session it went to. The mod that handed it on hears the `Change` of the part `status`, as today, and does the routing.
- **`end` at a question** goes to `computer.stop`, the call that ends a session with no plugin. Its subagents and background commands end with it.
- **What goes back at `end`:** each waiting message with a `via` goes to the last session there, as `notStarted` returns one today. cmod only undoes the hand-over. A message with no `via` stays, and starts the session again, as today.

**What it costs.** One read of a terminal every 10 s, only for a session that has not been listed. The sweep runs each minute already. A told agent runs one turn.

**What is stored:** the column `waitToldAt`, added in place.

1. **One Precedent?** Yes, systemd. A service that needs an answer registers its question, `systemctl status` shows the request as pending, `systemd-tty-ask-password-agent --watch` hears of it, and `systemctl stop` stops the service at its question. Here the agent that gave the work hears of it, because no person watches the terminal.
2. **Do the Modules' Precedents still hold?** Yes. Sessions follow systemd already.
3. **First principles:** two facts are needed: that a session waits, from the Harness and the terminal, and which messages it holds, from the queue. Who is told follows from them.
4. **Does today's code support it?** Yes. `waiting` and `waitingFor` exist, and every list and wait reads them.
5. **One call for each action?** Yes. `end` ends, and decides inside how.

### Decision

none

## The cmod program, `cli`

### Capabilities

```diff
#### Mods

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
+- A person can see that a session waits at a question, also one that asks before its first turn.
+- An agent hears that a session it gave work to waits at a question.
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
 - A person has an account, and no app or agent is taken for them. (not built)
 - An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

 - A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

VS Code's shared process, unchanged. Its sessions follow systemd.

### API

No command is added. The whole of `cmod sessions` stays, with these results changed:

```diff
  cmod sessions list
-   running, for a session at a question before its first turn
+   waiting for a question at its start
  cmod sessions end <session>
-   ends once its turn ends, for a session at a question
+   ended
```

### Depends on

- `@cmodjs/core`, as today.
- herdr-core, `hc read`, as today for `cmod terminal screen`.

## The mod library, `core`

### Capabilities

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
 - A mod author can find what a text names, such as an agent or a thread, and open it.
 - A mod author can show a time as every app shows it.
 - A mod author can reach the mod's program on another computer.
 - A mod author can draw a view with no session running, and notify the person.
 - A mod author can test a mod without Claude Code.
```

### Precedent

VS Code's extension API, unchanged.

### API

No call or field is added. One value comes earlier:

```diff
  SessionData
+   process.status   'waiting' also before the first turn
    waitingFor       { dialog, tool?, input?, question? }, as today
```

`core/docs/session.md` says it.

### Depends on

none

## Related work

- Decisions: [systemd for sessions and messages](/Users/jordan/Developer/cmod/docs/architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md), which this follows.
- Designs: [persons-alerts](/Users/jordan/Developer/cmod/docs/designs/persons-alerts/design.md): a person's message that waits an hour still files its alert.

## Overlaps

Which copy of an agent holds a thread, and which gets a new message, is totalrecall's. It builds that now from `process.status`, so a copy at a question gives up its threads and gets no new work.

## Plan

1. `end` at a question. An agent can free a stopped session by one command.
2. The status at the start.
3. The message to the agents.
4. The two lines of `cli/Capabilities.md`.

## Verification

Each red first, in `core/tests` and `cli/tests` with the fake Harness, which can hold a session at `waiting`:

- A session at a question is ended: its process is gone within 5 s, and `end` prints `ended`.
- A session is ended at a question while a message handed on to it waits: the session that handed it on gets it once, and the ended one is not started again.
- A launched session draws text and is never listed: after 10 s its status is `waiting` with that text. One that is listed as it draws never reads as `waiting`.
- A session stops at a question in the middle of a turn and waits for 60 s with one queued message of a session, one Board post of an agent, and one taken message in its open turn: each sender gets one message. After a restart of `cmod serve`, none gets a second.
- The same with a message that was handed on: its sender is told nothing, and no list names the session.
- A session that waits for 30 s and goes on: nobody is told.

`cmod check` and both suites pass, and the suites take no longer than before.

## Done when

On an installed cmod, for two sessions: one started in a folder whose CLAUDE.md imports a file from outside, and one that asks for a permission in the middle of its turn:

- `cmod sessions list --running` shows each as waiting within 30 s
- the agent that sent it a message has the message about it within two and a half minutes
- `cmod sessions end` ends it while the question stands, and no process of it runs a minute later

## Revisions

- 2: nothing names an agent's copies any more, `Done when` also checks a question in the middle of a turn, and the message names the one step that works. Revision 1 was refused because its list showed the copies.
- 1: the first.
