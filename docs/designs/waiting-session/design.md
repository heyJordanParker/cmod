# A session no longer stops at a needless question, and a real one is asked on the Board

## Request

Jordan, on 24 December, to the Proposal of revision 2:

> One, most of the time those are bullshit.

The question about imports, the one of them that still comes, is answered before the session starts.

> Two, those need to be on the board.

A question that still stops a session is posted on the Board, and his reply there answers it.

## Related requests

On 24 December, when he was asked about the question on Jarvis's screens:

> Answers WHAT? what's on fucking screen? I haven't seen those fucking sessions you fucking idiot. You're not giving me context for one of hte fucking options.

So the post holds the question whole, every choice, and the work that stands still.

On 20 December:

> why are you and all your agents idle??

On 22 December, about the copies one agent runs as:

> needs to ENCAPSULATE those copies so Jarvis remains ONE agent for the entire system.

So the post is written by the agent, and names no session of it.

## Problem

Claude Code stops a session at a question on a screen nobody looks at. The work stands still, and Jordan never sees the question. Each kind that stopped an agent's work from 18 to 24 December, tests left out:

| Question | What it stopped | Did it need Jordan? |
| --- | --- | --- |
| Opus 5.6 flagged the session, switch to 5.5? | six copies of Jarvis, two design reviews, for hours | no, he chose the automatic switch |
| Allow external CLAUDE.md file imports? | Dent's production check, over 20 minutes | no, the files were his own |
| May I run `rm -r $(cat <file>)`? | cmod's builder 2, 6 minutes | no, rulebook refuses that command, and the agent writes the path out |

The list holds what cmod recorded for sessions with a parent, and what agents reported for the rest.

### Cause

1. **Claude Code asks about imports once for each repository, and nobody has answered.** The adapter's `trustFolder` records the answer to the question before it, whether the folder is trusted, at each start. It leaves this one out.
   - With the answer recorded: a session in a subfolder whose repository imports a shared file started, and read the file.
   - Without it: the same start stood at the question.
2. **A question exists only on the screen.** `waitingFor` holds the word `dialog` and no text of it, and before the first turn cmod does not even know that the session waits. The first test under Verification shows it.

## Why

Agents work on, and the few questions that are Jordan's reach him where he answers everything else.

## Goal

none

## Current state

A person finds the question by opening that session's terminal, or that session in the browser app, which reads the choices off the screen itself. `cmod sessions list` says `running` for a session that asks before its first turn.

## Solution

- The adapter records the answer about imports beside the one about trust, before each start.
- A question that stands for a minute is posted on the Board as a question to the person, in the thread the session works on. A reply that names a choice answers it.

## User's perspective

Jordan gets no question about imports any more, and a real question reaches him in Activity with its choices. He no longer looks for a stopped session.

He gives up the warning about imports in a third party's repository, which could read a file from outside itself into the conversation. cmod already records trust for the same folders.

## UX

1. A session of Dent's stops at a question. A minute later its thread has a reply by Dent, which stands in Jordan's Activity as a Question:

```text
@Jordan #question This thread's work stands still until you answer Claude Code.

<the dialog's whole text, as the terminal shows it, in a code block>

**Replies**
1. **"<the first choice>"**
2. **"<the second choice>"**
```

2. Jordan presses a choice, as on any question. The session goes on within seconds.
3. A reply in his own words declines the question, and the agent gets his words as a message.
4. When the question ends another way, such as in the terminal, the post says `Answered in the terminal.` and leaves Activity.

A session that holds no thread, and was given none by a waiting post, gets a new thread in the channel of its project. The post is the Board's own Question, so no control is new. Jordan asked for each part. No UX.md changes.

## Architecture

```text
adapter (cmod-claude-code)
├── launch → trustFolder
│     + records the answer about imports, at the repository's root
└── + question(screen) → the dialog's text, and the keys of each choice

cmod serve
├── readRunning, a session it launched that the adapter has not listed
│     + its terminal has shown a question for 10 s → waiting
├── the minute sweep, expireQueued
│     + waiting for 60 s, no post yet → question(screen) → a reply by its agent
│     + the question is gone → edits that post
└── Board, a person's reply to that post
      + names a choice  → the same question still on the screen → its keys
      + other words     → the keys that decline, then the reply as a message
```

**The fault today:** the adapter knows the dialog and cmod does not, so the browser app parses the screen in `waiting.ts`. The rule: the adapter alone knows what Claude Code draws, `cmod serve` alone decides when to ask, and the Board alone holds the question and its answer.

- **Which thread:** the one the session has claimed, else the thread of the post it holds, else a new one.
- **One answer:** only the person's reply presses a key. cmod reads the screen again before it presses, and presses nothing when another question stands there. The reply is taken from the agent's mail, so no turn starts on "Yes".
- **Recorded answers get lost.** In one of my three starts it was gone from `.claude.json`, which every session writes. So `trustFolder` writes under Claude Code's own lock of the file, and reads it back.

**What it costs.** One read of a terminal every 10 s, only for a session not yet listed, and one more when a question is posted or answered.

**What is stored:** `askedPost` in the `sessions` table of `mail.sqlite`, the post of the open question, added in place. A restart of `cmod serve` asks nobody twice.

1. **One Precedent?** Yes, systemd's password agents. A service registers its question in `/run/systemd/ask-password`, any agent shows it, and the answer goes back to the service. The Board is that agent.
2. **Do the Modules' Precedents still hold?** Yes. Sessions follow systemd, and the adapter stays Docker's `runc`.
3. **First principles:** three facts are needed: the question, from the screen, which post asks it, stored once, and the answer, from the Board.
4. **Does today's code support it?** Yes. The Board has questions, and `fileTask` posts from `cmod serve`.
5. **One call for each action?** Yes. `question` reads, `press` answers.

### Decision

none. Decision 0002 holds, because the post sets no label or stage of ours.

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

```diff
  cmod/Harness
+   question(screen: string): { text: string; choices: { label: string; keys: string }[]; decline: string } | null
  SessionData
+   process.status   'waiting' also before the first turn
    waitingFor       { dialog, tool?, input?, question? }, as today
```

Every other call of the library stays. `core/docs/session.md` says both.

### Depends on

none

## Related work

- Decisions: [systemd for sessions and messages](/Users/jordan/Developer/cmod/docs/architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md), which this follows, and [cmod holds no workflow](/Users/jordan/Developer/cmod/docs/architecture/decisions/0002-cmod-holds-no-workflow.md).
- Designs: [persons-alerts](/Users/jordan/Developer/cmod/docs/designs/persons-alerts/design.md): `cmod serve` files its alert through the same `fileTask`.

## Overlaps

- Reading a dialog off the screen: the adapter, in place of the browser app's `waiting.ts`.
- Which copy of an agent holds a thread: totalrecall's, from `process.status`.

## Plan

1. The answer about imports, in the adapter. Dent's case never stops again.
2. `question`, in the adapter.
3. The status at the start.
4. The post, and the answer from the Board, last.

## Verification

Each red first, with the fake Harness, which can hold a session at a question. The adapter's own suite checks that both answers are recorded and that `question` reads each dialog:

- A launched session shows a question and is never listed: after 10 s it is `waiting`.
- A session waits for 60 s with a claimed thread: one question stands there, by its agent, with each choice. After a restart of `cmod serve`, still one.
- The person replies with the second choice: its keys reach the terminal once, and no message reaches the agent.
- The person replies in other words: the question is declined, and the agent gets the words once.
- Another question stands on the screen by then: no key is pressed.
- A question that goes away after 30 s posts nothing.

`cmod check` and both suites pass, and take no longer than before.

## Done when

On an installed cmod and adapter:

- a session started in a subfolder of a new repository, whose CLAUDE.md imports a file of its root, takes its first turn with no question
- a session at a permission question has it on the Board within two and a half minutes, and a reply with a choice there runs the call

## Revisions

- 3: the imports question is answered before the start, and every other question is asked and answered on the Board. The question in the thread replaces the message to the agent that gave the work. `end` at a question is a bug of its own.
- 2: nothing names an agent's copies any more. Revision 1 was refused because its list showed them.
- 1: the first.
