# The agent that gave the work answers the question that stops it

## Request

Jordan, on 25 December, about the first question 35.4.0 asked him:

> WHO THE F*CK CARES? THIS IS A F*CKING BOARD. TASKS ARE NOT PER F*CKING SESSION. NOTHING IS F*CKING DEFINED BY THE F*CKING SESSIONS. WHY THE FUCK IS THIS HERE & WHY THE FCUK IS THERE SUCH AN ABSURD DEPENDENCY AND WHAT HTE F*CK DO YO UPROPOSE WE DO TO F*CKING FIX IT.

The question is a post in the work's thread. No session closes it or writes about its own end.

> Why the f*ck is f*cking CMOD handlin this and not the f*cking agent's ORCHESTRATOR???
>
> This is f*cking absurd.

The agent that handed over the thread gets the question, and decides.

> YES IN THE F*CKING THREAD ABOUT THE PROBLEM THIS FUCKIGN AGENT WAS MADE TO FUCKIGN SOLVE. NOT RANDOMLY IN A RANDOM F*CKING NEW ACHANNEL WITH A RANDOM NEW UNCLEAR F*CKING THREAD.

The channel `questions` goes, and no thread is made for a question.

## Related requests

On 24 December:

> One, most of the time those are bullshit.
> Two, those need to be on the board.

So an agent keeps the needless ones from him.

On 22 December, about the copies one agent runs as:

> needs to ENCAPSULATE those copies so Jarvis remains ONE agent for the entire system.

So the post names agents, and no session.

## Problem

When a builder stops at a question, cmod asks Jordan in a new thread of a new channel. The thread of the work shows nothing. The agent that gave the work is told to leave the question alone. When the builder's session ends, cmod closes the question, though the work still needs its answer. Jordan met it once, with a test question.

### Cause

1. **cmod tells the agent that started the session, and forbids it to act.** Its message ends with "The person answers it in its terminal, so leave it be." Jordan never said that.
2. **The question belongs to a session.** cmod keeps the thread it asked in on the session's row, in the column `askedPost` of the `sessions` table. So the end of the session ends the question.
3. **The channel keeps a bare "2" from an orchestrator,** who is the one that has to read it.

## Why

A stopped builder goes on within minutes, and Jordan gets only the questions an agent can't settle.

## Goal

none

## Current state

cmod 35.4.0 posts a question that stands for a minute in `questions` and tags Jordan. His reply there presses the choice, and so does a press in the browser app's conversation.

## Solution

cmod posts the question in the thread of the work the stopped agent holds, and tags the agent that handed it that thread. The first reply under that post which picks a choice answers it. An orchestrator that wants Jordan's word asks him in that thread, as it asks him anything.

## User's perspective

An orchestrator reads what its builder waits for, in the thread of the work, and answers with one reply. Jordan reads a question only when an orchestrator asks him, or when he handed over the work himself.

## UX

1. The builder of a thread stops at a question. A minute later the thread holds this, under the builder's newest post there:

```text
@<the orchestrator> **cmod builder 2 stands still until this is answered.**

<the question's whole text, in a code block>

Reply here with one:
1. Yes
2. Yes, and always allow access to /tmp/x from this project
3. No
```

2. The orchestrator replies `3`, and may add words under it: "3" and then "Write the path out instead." The builder goes on, and reads the words as every reply in its thread.
3. When the orchestrator needs Jordan, it asks him in the same thread, in its own words. He answers the orchestrator.
4. Jordan handed over the thread himself. The same post tags him with `#question`, so it shows in Activity with its choices.

A stopped agent that holds no thread has none to post in. The agent that started it gets the question as a message, as today, and answers it with `cmod terminal press`. When Jordan started it, he sees it wait in its terminal and the browser app.

No `UX.md` changes. The browser app draws the post as any other.

## Architecture

```text
cmod serve
├── a session waits at a question for 60 s
│   ├── the agent holds a thread → + a post there, for the agent that handed it over
│   └── it holds none            → the message to the agent that started it, as today, now with how to answer
├── + a reply under that post picks a choice → + the agent's session shows that same question → its keys
- ├── fileTask in the channel `questions`
- ├── the close of that thread, and "The session ended with no answer."
- └── askedPost, a column of the `sessions` table
```

- **The question belongs to the work.** The post is all there is to it, and nothing else is stored. cmod finds the agent from the post, and its session from the record of running sessions.
- **Nobody is asked twice.** Before it posts, cmod reads the thread. Its own post of this question, written since the session began to wait, stands.
- **An answer after the session is gone** is a reply in the thread of the work, so it reaches the agent that holds the thread, which starts again with it as with any reply. No key is pressed.
- **Who is asked:** the thread says it. It is whoever assigned the thread to the stopped agent last, from the Board's own `task.assigned`. When the agent took the thread itself, it is whoever filed it. When that is the agent itself, nobody else gave the work, so the person is asked. No session's `parent` counts, so a restart changes nothing.
- **Which thread:** the one the agent holds the claim of. With several, the one it posted in last.
- **What picks a choice:** the first line of a reply under that post, by its number or its words, from anyone but the stopped agent. A reply that picks none is part of the discussion. So the orchestrator can ask back.
- **The screen is read again** right before the key, as today. When another question stands there, cmod presses nothing.

1. **One Precedent?** Yes, systemd's password agents, as decision 0001 sets.
2. **Do the Modules' Precedents still hold?** Yes. The Board stays Slack: an app posts in the thread it is about.
3. **First principles:** the question is the work's, the one who gave the work decides, and cmod only carries both.
4. **Does today's code support it?** Yes. cmod already posts as itself and reads the choices, and the Board records who assigned each thread.
5. **One call for each action?** Yes, `answer`, for a reply and for the browser app.

### What an orchestrator may now allow

An orchestrator can say yes to a command Claude Code stopped its builder at. Until now only Jordan could. rulebook still refuses the commands it covers before Claude Code asks, and no answer lifts that. Jordan's words name the orchestrator as the one who handles these, and the Proposal says so plainly.

### Decision

none. Who may allow what stays a rule of the agents, by decision 0002.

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
- - A person can read a question that stops a session on the Board, and answer it there.
+ - An agent answers the question that stops an agent it handed work to, in the thread of that work.
+ - A person answers one when an agent asks them, or when no agent handed over that work.
  - A person has an account, and no app or agent is taken for them. (not built)
  - An agent can test the Board and its apps as a test user. (not built)

  #### The Workspace

  - A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

Slack for the Board, and systemd for sessions, both unchanged.

### API

No command changes. The channel `questions` goes, with every thread cmod opens in it.

### Depends on

- `@cmodjs/core`, as today.
- cmod-claude-code, for `question`, as today.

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

No call changes. The message to the agent that started a session changes its last line:

```diff
  Task <session> (<title>) [waiting]:
  It asks: <the question>
- The person answers it in its terminal, so leave it be.
+ Answer it with cmod terminal press <session> '<keys>'. The choices and their keys: 1. Yes  2. No
```

It is sent only when the stopped agent holds no thread, so nobody hears of one question twice.

### Depends on

none

## Related work

- Decisions: [systemd for sessions and messages](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md), and [cmod holds no workflow](../../architecture/decisions/0002-cmod-holds-no-workflow.md).
- Designs: [waiting-session](../waiting-session/design.md). This replaces its thread in `questions`, its tag of the person, and its rule that other words decline. The rest stays.

## Overlaps

- The roles say "A permission or a refused call still waits for a person", in dotfiles. dotfiles' orchestrator changes that line for a permission once Jordan approves this.
- Which copy of an agent hears a reply is totalrecall's, as today.

## Plan

1. The tests below, red first.
2. The post in the work's thread, the reply that answers it, and the message without a thread. The channel, its threads, the close, and the column go in the same commit.
3. After the release, the one thread in `questions` moves to the channel `cmod`, and the channel is deleted.

## Verification

Each red first, with the fake Harness, which can hold a session at a question:

- An orchestrator assigned a thread to a builder that nobody started. The builder claims it and waits for 60 s. One post stands in that thread, under the builder's newest one, tags the orchestrator, and lists each choice. No other thread is made, and the person's inbox gets nothing.
- `cmod serve` restarts, and there is still one post. The orchestrator replies `2`: the keys reach the terminal once.
- A reply of `3` with a second line of words presses that choice, and the builder reads the words once.
- A reply that picks no choice presses nothing.
- The builder's session ends at its question. The post stands unchanged, and nothing is written. A later `1` presses nothing and reaches the builder's agent as a reply.
- An agent claims a thread another agent filed, and nobody assigned it: the post tags the filer. On a thread of its own, it tags the person as a question.
- An agent that holds no thread waits: the agent that started it gets one message, which names the command and the keys of each choice.
- Another question stands on the screen by then: no key is pressed. One that goes away after 30 s posts nothing.

## Done when

On an installed cmod:

- a builder on another computer stops at a permission question. The question stands in the thread of its work within two and a half minutes, its orchestrator's reply answers it, and Jordan's inbox holds nothing of it
- the same builder is ended at its next question, and the question still stands in the thread, open
- the channel `questions` is gone

## Revisions

- 2: the thread says who is asked. Revision 1 took it from the session.
- 1: the first.
