# An agent learns that a session it gave work to waits at a question

## Request

none from Jordan. The project manager filed it from its review of the Board, after Dent lost 20 minutes to a session that stood at a question.

## Related requests

Jordan, typed in a Dent session on 20 December:

> why are you and all your agents idle??

Jordan, on 22 December, about branches in the lists:

> THE POINT OF BRANCHED HISTORY IS FOR THIS TO BE ONE FUCKIGN AGENT FOR THE OUTER F*CKING WORLD. FUNDAMENTALLY.

## Problem

An agent hands a session work, the session stops at a question only a person can answer, and nobody hears of it. The agent waits for work nobody does.

- **On 23 December** Dent's production check restarted at 20:42Z and stood at Claude Code's question about imports in CLAUDE.md. For over 20 minutes cmod called it `starting`, and Dent's message stayed in its queue.
- **On 24 December** six branches of Jarvis stopped at one question of Claude Code between 16:25Z and 19:36Z. They held two design reviews. Dent's was urgent, and Jarvis had its verdict ready in another session, but the stopped branch held the thread. `cmod sessions list --running` showed none of the six.
- `cmod sessions end` did not end the stopped branch. It answered `ends once its turn ends`, and a turn at a question never ends. Jarvis had to kill the process by its number, and could give the verdict at once after that.
- Killing two other branches did not help. A message still waited for each, so cmod started both again within a minute, with their threads. One stood at the same question a minute later.

### Cause

1. **At the start, cmod knows only what Claude Code lists.** Claude Code writes its record of a session after those first questions. I started a session in a folder whose CLAUDE.md imports a file from outside. It stood at the question, with no record, and cmod's list said `running` 70 s later.
2. **`waiting` tells only the session that started it.** `taskMoveOf` wakes a parent. A session that got its work by a message or a Board post has none, and a branch's own agent hears nothing.
3. **`end` asks the session's own cmod plugin, which waits for the turn's end,** `perform` in `core/src/runtime/conversations.ts`.

With each taken away and with it back: the first three tests under Verification, before and after the change.

## Why

An agent gives the work to someone else, or asks the person, within a minute. Today it finds out when somebody looks at the screen.

## Goal

none

## Current state

The question stands on the session's screen, and its mail waits. The list says `running`, or nothing for a branch.

## Solution

- A session that asks before its first turn has the status `waiting`, with what its screen says.
- After a session has waited for a minute, cmod tells each agent whose work it holds, once.
- `cmod sessions end` ends a session at a question at once. A branch's waiting messages go back to its agent, so nothing starts it again.
- The row of an agent names each of its branches that waits.

## User's perspective

An agent hears of a question within about two minutes, from a message that says which session waits, at what, and which of its messages that session holds. A person sees `waiting` in the list, and in each app that draws that status today.

They give up one thing: `end` on a session at a question no longer lets the person answer first.

## UX

1. Dent sends its production check a go-ahead. The check stands at the question about imports.
2. A minute later Dent gets this message and starts a turn on it:

```text
Session ff346dd7 (validate production 3.10.1) has waited at a question since 20:42Z:
Allow external CLAUDE.md file imports?
It has not answered your message 73475. A person answers it in its terminal, which
cmod terminal screen ff346dd7 prints. cmod sessions end ff346dd7 ends it now.
```

3. Dent asks Jordan, or ends the session and starts the check again.
4. `cmod sessions list` reads `waiting for a question at its start` on that row in place of `running`. For Jarvis it reads `running, 7383b32f waits for input needed`.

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
│         ├── the session is a branch     → its agent's running session
│         ├── a session sent the message  → that session
│         └── an agent wrote the post     → that agent's running session
├── end
│     ├── waiting     + the process stops now
│     └── any other     its plugin ends it after the turn, as today
└── agentRows, one row for an agent
      + waitingIn: each branch that waits, and at what
```

- **How cmod knows a question at the start.** A normal start is listed as it draws. I timed two on this Mac at a load of 60: text at 6.41 s and the record at 6.53 s, then 6.91 s and 7.32 s. At a question there is text and never a record. So text that has stood for 10 s with no record is a question, or a message the person has to read. It matches no wording of Claude Code, so it holds for any question.
- **Which messages count.** Those the session holds or has queued, and those it took into the turn that is open. The parent of the session is left out, because it was woken.
- **Once.** The message's row in the `queue` table gets `waitToldAt`, beside `alarmedAt`, so a restart of `cmod serve` tells nobody again.
- **A branch's question goes to its own agent only.** Everyone else talks to one agent, so no sender hears of a branch.
- **`end` at a question** goes to `computer.stop`, the call that ends a session with no plugin. Its subagents and background commands end with it.
- **The messages of a branch that is ended at a question** go to the session in their `via`, the agent's own, as `notStarted` moves those of a branch that did not start. A message to any other session stays with it and starts it again, as today.

**What it costs.** One read of a terminal every 10 s, only for a session that has not been listed. The sweep runs each minute already, and reads the mail only of sessions that wait. A told agent runs one turn. No session on this Mac used Claude's own question tool in three days, so the turns come from cases like the two above.

**What is stored:** the column `waitToldAt`, added in place.

1. **One Precedent?** Yes, systemd. A service that needs an answer registers its question, `systemctl status` shows the request as pending, `systemd-tty-ask-password-agent --watch` hears of each, and `systemctl stop` stops the service at its question. Here the agent that gave the work hears of it, because no person watches the terminal.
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
+   running, <branch> waits for <dialog>, on the row of an agent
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

No call is added. One field is:

```diff
  SessionData
    process.status   'waiting' also before the first turn
    waitingFor       { dialog, tool?, input?, question? }
+   waitingIn?       { session, waitingFor }[], on the listed row of an agent with branches
```

`core/docs/session.md` says both.

### Depends on

none

## Related work

- Decisions: [systemd for sessions and messages](/Users/jordan/Developer/cmod/docs/architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md), which this follows.
- Designs: [persons-alerts](/Users/jordan/Developer/cmod/docs/designs/persons-alerts/design.md): a person's message that waits an hour still files its alert.

## Overlaps

Which branch holds a thread is totalrecall's. A branch at a question counts there as running. cmod already gives `process.status`, so totalrecall can free the thread and send new messages elsewhere. That is its own work.

## Plan

1. `end` at a question. An agent can free a stopped session by one command.
2. The status at the start.
3. The message to the agents.
4. The agent's row in the list, with the two lines of `cli/Capabilities.md`.

## Verification

Each red first, in `core/tests` and `cli/tests` with the fake Harness, which can hold a session at `waiting`:

- A session at a question is ended: its process is gone within 5 s, and `end` prints `ended`.
- A branch with a waiting message is ended at a question: its agent's session gets that message once, and the branch is not started again.
- A launched session draws text and is never listed: after 10 s its status is `waiting` with that text. One that is listed as it draws never reads as `waiting`.
- A session waits for 60 s with one queued message of a session, one Board post of an agent, and one taken message in its open turn: each sender gets one message. After a restart of `cmod serve`, none gets a second.
- A branch waits: its agent's running session is told, and no sender is. The agent's row names the branch.
- A session that waits for 30 s and goes on: nobody is told.

`cmod check` and both suites pass, and the suites take no longer than before.

## Done when

On an installed cmod, a session started in a folder whose CLAUDE.md imports a file from outside:

- `cmod sessions list --running` shows it as waiting within 30 s
- the agent that sent it a message has the message about it within two and a half minutes
- `cmod sessions end` ends it while the question stands

## Revisions

- 1: the first.
