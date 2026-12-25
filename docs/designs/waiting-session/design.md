# A session no longer stops at a needless question, and a real one is asked on the Board

## Request

Jordan, on 24 December, to the Proposal of revision 2:

> One, most of the time those are bullshit.

The question about imports, the one of them that still comes, is answered before the session starts.

> Two, those need to be on the board.

Any other question is posted there, and his reply answers it.

## Related requests

On 24 December, when he was asked about the question on Jarvis's screens:

> You're not giving me context for one of hte fucking options.

So the post holds the question whole, every choice, and the work that stands still.

On 22 December, about the copies one agent runs as:

> needs to ENCAPSULATE those copies so Jarvis remains ONE agent for the entire system.

So the post names the agent whose work stands still, and no session of it.

## Problem

Claude Code stops a session at a question on a screen nobody looks at. Jordan never sees it. Each kind that stopped an agent's work from 18 to 24 December, tests left out:

| Question | What it stopped | Did it need Jordan? |
| --- | --- | --- |
| Opus 5.6 flagged the session, switch to 5.5? | six copies of Jarvis, two design reviews, for hours | no, he chose the automatic switch |
| Allow external CLAUDE.md file imports? | Dent's production check, over 20 minutes | no, the files were his own |
| May I run `rm -r $(cat <file>)`? | cmod's builder 2, 6 minutes | no, rulebook refuses that command, and the agent writes the path out |

### Cause

1. **Claude Code asks about imports once for each repository, and nobody has answered.** The adapter's `trustFolder` records the answer to the question before it, whether the folder is trusted, at each start. It leaves this one out.
   - With the answer recorded: a session in a subfolder whose repository imports a shared file started, and read the file.
   - Without it: the same start stood at the question.
2. **A question exists only on the screen.** `waitingFor` holds the word `dialog` and no text of it, and before the first turn cmod does not even know that the session waits.

## Why

Agents work on, and the few questions that are Jordan's reach him where he answers everything else.

## Goal

none

## Current state

A person finds the question by opening that session's terminal, or that session in the browser app, which reads the choices off the screen itself. `cmod sessions list` says `running` for a session that asks before its first turn.

## Solution

- The adapter records the answer about imports beside the one about trust, before each start.
- cmod posts a question that stands for a minute on the Board. The Board and the browser app answer it with one call.

## User's perspective

Jordan gets no question about imports any more, and a real question reaches him in Activity with its choices.

He gives up the warning about imports in a third party's repository, which could read a file from outside itself into the conversation.

## UX

1. A session of Dent's stops at a question. A minute later Jordan's Activity shows a Question by cmod, a thread in the new channel `questions`:

```text
Claude Code asks before Dent can go on  #question @Jordan

Dent's work on #<its thread> stands still until you answer.

<the question's whole text, in a code block>

**Replies**
1. **"<the first choice>"**
2. **"<the second choice>"**
```

2. Jordan presses a choice, as on any question. The session goes on within seconds, and the thread closes.
3. A reply in his own words declines the question, and the agent gets his words as a message.
4. When it is answered in the terminal or in the browser app's conversation, the thread closes with `Answered in the session.` and leaves Activity.

The post is the Board's own Question, and the browser app keeps its card. Jordan asked for each part but the channel. No UX.md changes.

## Architecture

```text
adapter (cmod-claude-code)
├── launch → trustFolder + the answer about imports
└── + question(screen) → its text, and the keys of each choice

cmod serve
├── not yet listed, a question in its terminal for 10 s → + waiting
├── waiting → + question(screen) → waitingFor.question, .choices
├── + answer(session, answer) → same question on the screen → its keys
└── the minute sweep + waiting for 60 s → fileTask → askedPost
                     + the question is gone → closes that thread

Board        a person's reply in that thread → + answer
browser app  - waiting.ts, its card → + waitingFor.choices, answer
```

**The fault today:** the adapter knows the dialog and cmod does not, so the browser app parses the screen itself. The adapter alone will know what Claude Code draws, and `cmod serve` alone will hold the open question and press its keys.

**Who gets the answer.** cmod asks, through the `fileTask` it already uses when a message reaches no session. The computer that asked reads its own thread when its Board hears a person's reply there, typed on any computer, at each minute sweep, and at its start. No agent holds or follows this thread, so only cmod acts on the reply. In a project's channel its orchestrator would get Jordan's "2".

- **A choice** is a reply that is one of the choices, by its words or its number. Any other reply declines the question, and the session gets it as the person's message.
- **One answer.** `answer` reads the screen again, and refuses when another question stands there. cmod then says so in its thread.
- **One wait.** `cmod serve` reads the question before it tells the change to `waiting`, so the agent that gave the work hears of one wait.
- **Recorded answers get lost.** In one of my three starts the answer about imports was gone from `.claude.json`, which every session writes. So `trustFolder` writes under Claude Code's own lock of the file, and reads it back.

It costs one read of a terminal every 10 s for a session not yet listed, and one for each step of a question. `askedPost` is a new column of the `sessions` table in `mail.sqlite`, so a restart of `cmod serve` asks nobody twice.

1. **One Precedent?** Yes, systemd's password agents. A service registers its question, and any agent shows it and hands back the answer, as the Board and the browser app will.
2. **Do the Modules' Precedents still hold?** Yes. Sessions follow systemd, and the adapter Docker's `runc`.
3. **First principles:** the open question, in the session's record, and the thread that asks it, each stored once.
4. **Does today's code support it?** Yes. cmod already files threads, and the Board has questions.
5. **One call for each action?** Yes, `answer`.

### Decision

none. Decision 0002 holds, because the thread gets no label or stage of ours.

## The cmod program, `cli`

### Capabilities

```diff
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
+- A person can see that a session waits at a question, also one that asks before its first turn.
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
+- A person can read a question that stops a session on the Board, and answer it there.
 - A person has an account, and no app or agent is taken for them. (not built)
 - An agent can test the Board and its apps as a test user. (not built)

#### The Workspace

 - A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

VS Code's shared process, unchanged. Its sessions follow systemd.

### API

No command is added. The whole of `cmod sessions` and `cmod board` stays, with this result changed:

```diff
  cmod sessions list
-   running, for a session at a question before its first turn
+   waiting for a question at its start
```

### Depends on

- `@cmodjs/core`, as today.
- cmod-claude-code, for `question` and for the answer about imports at each `launch`. Its orchestrator designs and builds both, from this design.
- herdr-core, `hc read`, as today for `cmod terminal screen`.

cmod-web-ui, the browser app, will use `waitingFor.choices` and `answer`, and no longer read a terminal.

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
 - A mod author can read every mod on the computer, and hear when one changes.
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

```diff
  cmod/Harness
+   question(screen: string): { text: string; choices: { label: string; keys: string }[]; decline: string } | null
  SessionData
+   process.status   'waiting' also before the first turn
-   waitingFor       { dialog, tool?, input?, question? }
+   waitingFor       { dialog, tool?, input?, question?, choices?: string[] }
+                    question and choices for every question on the screen
  cmod/Sessions
+   answer(session: string, answer: { question: string } & ({ choice: number } | { text: string })): void
```

Every other call of the library stays. `core/docs/session.md` says both.

### Depends on

none

## Related work

- Decisions: [systemd for sessions and messages](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md), which this follows, and [cmod holds no workflow](../../architecture/decisions/0002-cmod-holds-no-workflow.md).
- Designs: [persons-alerts](../persons-alerts/design.md): `cmod serve` files its alert through the same `fileTask`.

## Overlaps

- Reading a question off the screen: the adapter. The browser app's `waiting.ts` is deleted.
- Answering one: `answer`. `cmod terminal press` stays, for any screen.

## Plan

1. The answer about imports, in the adapter. Dent's case never stops again.
2. `question`, in the adapter.
3. The status at the start, `waitingFor.choices`, and `answer`, in cmod.
4. The browser app draws its card from them and deletes `waiting.ts`, built by its orchestrator.
5. The thread, and the answer from the Board. It ships only once step 4 has.

## Verification

Each red first, with the fake Harness, which can hold a session at a question:

- A launched session shows a question and is never listed: after 10 s it is `waiting`.
- A session with a claimed thread waits for 60 s: one thread in `questions` names it and lists each choice. `cmod serve` restarts, and the person replies with the second choice: its keys reach the terminal once, no agent gets a message, and the one thread is closed.
- The person replies in other words: the question is declined, and the agent gets the words once.
- Another question stands there by then: no key is pressed.
- A question that goes away after 30 s posts nothing.

The adapter's suite checks both recorded answers and `question`, and the browser app's suite its card and its press. `cmod check` and both suites of cmod pass, in no more time than before.

## Done when

On an installed cmod and adapter:

- a session started in a subfolder of a new repository, whose CLAUDE.md imports a file of its root, takes its first turn with no question
- a session at a permission question has it on the Board within two and a half minutes, and a reply with a choice there runs the call
- the same question shows its choices in the browser app's conversation, and a press there answers it and closes the thread

## Revisions

- 4: cmod asks the question itself, and the browser app's own reader goes. Revision 3 was refused because the post stood in the agent's name and two readers of one screen stayed.
- 3: the imports question is answered before the start, and others are asked on the Board.
- 2: nothing names an agent's copies. Revision 1 was refused because its list showed them.
- 1: the first.
