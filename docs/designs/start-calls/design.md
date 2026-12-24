# A session with every mod starts as fast as a session with none

## Request

> and cmod, make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant. This is running ALL of our claude sessions & bullshit like 5 gigs of ram or 200% CPU or multiple-second commands are not acceptable
> <cite>Jordan, 12-22</cite>

A session no longer waits for its mods, and one program holds the mods of all sessions.

> The ROOT CAUSE of this is cmod having a shit startup logic. Fixing ANYTHING BUT THE FUCKING ROOT CAUSE IS FUCKING STUPID.
> <cite>Jordan, 12-15</cite>

The section Cause names it.

## Related requests

> Solution 2: A mod hears its own session, as an extension hears its own window
> fine, approved; dispatch
>
>   Solution 1: cmod is VS Code's extension architecture, with a session where VS Code has a window
> okay, align that; approved dispatch
> <cite>Jordan, 11-19</cite>

Both stay: each session keeps its own instance of each mod, which hears its own session. What changes is where that instance runs.

[The others](related-requests.md) ask for the same API, little memory, and a cmod that knows no Claude Code and draws no UI. This design keeps to each.

## Problem

Jordan opens a session, or an agent starts one, and it waits for the mods before it does anything. Six sessions started at once send
their first request after 12 to 14 s with no mods, and after 20 to 22 s with today's five.

### Cause

**Each step a mod takes goes through Claude Code's one main thread.** A mod runs in a worker inside Claude Code, and each file it reads, each timer, and
each request is a call to the main thread and back. The same thread starts the session, so the start waits behind the mods. A start with
five mods makes about 800 such calls, and one without them about 230.

With it taken away: the same five mods, unchanged, in a program beside Claude Code.
With it back: the same five mods in Claude Code again.

| Six sessions at once, the median of each series | No mods | Mods in a program | Mods in Claude Code, as today |
| --- | --- | --- | --- |
| Processor time of a session, first series | 5.0 s | 5.5 s | 7.4 s |
| Processor time of a session, second series | 5.0 s | 5.2 s | 7.5 s |
| First request leaves, first series | 11.8 s | 16.2 s | 19.7 s |
| First request leaves, second series | 13.6 s | 9.6 s | 21.7 s |

The program itself used 0.2 s for each session. The Mac was busy, so the waits move, and the processor time does not.

**It is not the library's size.** The same five mods in one module with one library, inside Claude Code, still used 7.4 to 7.9 s.

## Why

Whoever starts a session works in it at once.

## Goal

none

## Current state

Every session loads every mod's whole code, and the first message waits for the mods.

## Solution

The mods of every session run in one program beside Claude Code. Claude Code keeps a forwarder for each mod, which hands over its events and does what
the mod asks of the session. A mod's code, commands, and tools stay as they are, and so do their names.

## User's perspective

- **A person** gets their first answer without a wait for the mods, and gets back the memory that each session spends on them.
- **A mod author** changes nothing. Their mod is built again with the new library.
- **What they give up:** a mod that stops the program stops the mods of every session until `cmod serve` has started it again. Today it stops one session's.

## UX

none. Each session answers sooner, and nothing looks different.

## Architecture

```text
Claude Code session ×30
├── what cmod-claude-code draws      from the data its instance in the host sends
└── a forwarder for each mod         about 7 KB, written by cmod-claude-code
    │  events the mod listens to ──▶        ◀── what only the session can do
    ▼
the mod host, `cmod mods`            one program for each computer, which cmod serve runs
├── the library                      one version for each mod's build, loaded once
├── an instance of each mod for each session, which hears only that session
└── files, timers, requests, programs, and cmod serve ──▶ directly
```

**When a session starts,** each forwarder connects to the mod host with its session, its mod's folder, and the person's options. The host makes the instance and
answers which events the mod listens to. Every other event passes the forwarder at once. An event that a mod can change waits for its answer, as today and within the same limits.

**When the mod host stops,** `cmod serve` starts it again. Each forwarder connects again, and each mod starts anew in its session, as after a reload today.
A hook that waits is asked again. After Claude Code's own limit, it goes on without the mod, as today.

A running session keeps the version of a mod it started with until it reloads, as today.

| State | Store | Its one writer | Set | Ended |
| --- | --- | --- | --- | --- |
| A session's mods, and their versions | the mod host's memory | the mod host | when a forwarder connects | with the session or its reload |
| A mod's own state | the cmod store, as today | the mod's instance | as today | as today |

**The five questions:**
1. **One Precedent?** VS Code's extension architecture, as today. It runs extensions outside the window, so that they can't slow down its start or its UI. cmod ran them inside.
2. **Does it hold?** Yes. What a session draws stays in it, as VS Code's window draws what its extension host sends.
3. **From first principles:** a mod needs its session's events, a way to act on that session, and the computer. Only the first two belong to the session.
4. **Does today's Architecture support it?** Yes. `HarnessSession` in `core/src/harness.ts` lists what a mod needs from its harness. The host answers files, timers, requests, and programs itself.
5. **One call for each action?** Yes, and a mod's API does not change.

**What the mods cost a session,** measured with the prototype:
- 0.2 to 0.5 s of processor time at its start, in place of 2.4 s. With cmod-claude-code whole inside the session, as today, it is 1.8 s, so only its drawing stays there.
- 39 MB of memory at rest, in place of 80 MB, still with cmod-claude-code whole inside. The mod host held 128 MB after the mods of 16 sessions.

**A new Decision:**

> Mods run in one program for each computer, `cmod mods`, and a harness holds only what forwards its events and what draws in it. Inside Claude Code, each step of a mod
> went through the thread that starts the session. It rejects one module with all mods inside Claude Code, because that saved no processor time, and one program for each
> session, because 30 sessions would hold 30 of them.

## The mod library, `core`

### Capabilities

none changes:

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

VS Code's extension API, as `core/Module.md` says. Its line "the session's hooks worker its extension host" becomes "the mod host its extension host".

- New deviation: one host serves every session, where VS Code runs one for each window <- a person has 30 sessions open

### API

none changes. Every import and call of `core/docs/index.md` stays.

### Depends on

nothing new

## The cmod program, `cli`

### Capabilities

none changes:

```diff
  ## Mods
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
  ## Sessions
  - A person can find, search, and read every session.
  - A person can start a session in any folder, on any computer.
  - A person can start a session from another one's conversation.
  - A person can have every agent of a session run on the profile that session runs on.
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
  ## The Board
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
  - An agent can do all of this too.
  - An agent can ask a person, and is woken by the answer.
  - A person has an account, and no app or agent is taken for them. (not built)
  - An agent can test the Board and its apps as a test user. (not built)
  ## The Workspace
  - A person can keep one layout of spaces, tabs, and splits on all their computers.
```

### Precedent

VS Code's extension architecture, as `cli/Module.md` says: `cmod serve`, the shared process, starts the extension host.

### API

```diff
+ cmod mods    runs the mods of every session. cmod serve starts it, and a person never does
```

A forwarder has four calls on its socket: `connect`, `event`, `next` for what a mod asks of the session, and `answer`.

### Depends on

nothing new

## cmod-claude-code, its own repository

### Capabilities

none changes

### Precedent

Docker's runtimes, as its `Module.md` says. The forwarder is the part of a harness adapter that hands the harness's events to cmod.

### API

`pluginFiles` answers a forwarder as the hooks module of each mod that draws nothing, in place of the mod's bundled code. Its own module holds a forwarder and what it draws.

### Depends on

cmod, at the version that runs the mod host

## Related work

Decisions:
- [0001](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md): a session takes its waiting messages itself. The part that does so stays in the session.

Designs:
- [cmod names no harness](../../plans/cmod-names-no-harness.md): the adapter writes each mod's plugin files, and the UI that mods draw through cmod goes. This design needs both.
- [Extensions](../../plans/systems/extensions.md): its extension host moves.

## Overlaps

- **What a mod draws in Claude Code** is claimed by each mod and by cmod-claude-code. cmod-claude-code owns it, as Jordan approved.
- **The cmod plugin's work in a session** goes to cmod-claude-code in "cmod names no harness". Until then it stays there.

## Plan

1. **The mod host, in cmod.** No mod uses it yet.
2. **The forwarder, in cmod-claude-code.** totalrecall moves first, because it draws nothing.
3. **cmod-claude-code itself,** which is the largest part of the gain.
4. **rulebook, oneclaude, and anyhost,** each once cmod-claude-code draws its views and its own drawings are gone. The copies of the library in the plugins go with them.

## Verification

1. Six sessions at once, in turns with no mods and with every mod: the median processor time, and when the first request leaves.
2. A conversation of 2.8 MB reopened in both setups: when its whole screen stands still. It took 9.9 and 13.0 s with every mod today, and 11.2 to 16.1 s with none, so this holds already.
3. The mod host is killed while a tool call waits for rulebook's answer: rulebook answers it after the restart, and the session goes on.
4. Each mod's own tests pass, and every tool and command keeps its name in a real session.
5. 30 sessions open: the memory of the mod host, and of a session.

## Done when

- Six sessions started at once with every mod send their first request within 3 s of six started with none.
- A reopened conversation is still drawn whole within 3 s of the same one reopened with no mods.
- A session's mods add at most 50 MB to it, the mod host's share included.
- After the mod host is killed, every session's mods answer again within 2 s.

## Revisions

4. The mods run in one program beside Claude Code. Revisions 1 to 3 sent fewer calls through it, saved 0.4 s, and left the cause.
