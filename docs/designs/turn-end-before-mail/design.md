# What an agent asks for at the end of a turn runs before the next message

## Request

> Constraints: no message is lost, and they keep their order after the compaction.
> <cite>totalrecall's orchestrator, 12-25</cite>

## Related requests

none

## Problem

An agent that gets many messages can't be compacted while they keep coming. `cmod sessions compact` answers "compacts once its turn ends". The turn ends, the next message starts in the same second, and the compaction runs only after the last one. Dent's orchestrator grew from 1,258,257 to 1,384,577 tokens that way, with a limit of 800,000, and each of its steps took longer.

### Cause

`conversations.ts` in `core/src/runtime/` keeps the messages that arrive during a turn, and hands all of them to Claude Code in its `turn.complete` hook. The compaction starts from a timer of its own, set in the `Stop` hook. So both are on their way at once, and Claude Code takes the messages first. A reload, a restart, and a new model asked for during a turn start from the same kind of timer, so they lose the same race.

## Why

An agent that can't compact gets slower with each message, and the busiest agents get the most messages.

## Goal

none

## Current state

What was asked for at the end of the turn, and the messages that wait, start together.

## Solution

At the end of a turn, cmod runs what was asked for first, and hands over the messages once that is done.

## User's perspective

- **An agent** asks a busy session to compact. It compacts right after the turn that runs, and then goes on with its messages in their order.
- **A person** sees the session compact, and then the next message.

## UX

none

## Architecture

```text
a turn ends
~ ├── a compaction, a new model or title, a reload, or a restart was asked for -> it runs, one after another
~ └── then the messages that came during the turn enter, in their order
      none was asked for -> they enter at once, as today
```

- **A message that comes while a compaction runs** waits behind the others.
- **A compaction that fails or is refused** still lets the messages in, and its failure goes to the Log, as today.
- **A restart** keeps the messages that wait in `cmod serve`, which hands them to the session once it runs again, as today.
- **What a person types into Claude Code during the turn** waits in Claude Code's own queue, which no mod can hold. Claude Code 2.1.358 merges those prompts into one turn, and refuses a compaction while it runs. So the compaction comes after that one turn.

1. **One Precedent?** Yes, the event loop of the browser: the microtasks a task asked for all run before the next task starts.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a turn that ended, what was asked for its end, and the messages. The two timers go.
4. **Does today's code support it?** Yes. Both lists are in this one file.
5. **One call for each action?** Yes, `session.compact`, unchanged.

### Decision

none

## The mod library, `core`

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
  - A mod author can send a person's answer from an artifact, and draw each one they gave.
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

No call changes. `core/docs/session.md` says that what is asked for the end of a turn runs before the next message.

### Depends on

As today.

## Related work

none

## Overlaps

none

## Plan

One change.

## Verification

In `core/tests/`, each red first:

- A turn runs, four messages wait, and a compaction is asked for. The turn ends: the compaction starts and ends, and then the four enter in their order.
- The same with a compaction that Claude Code refuses: the four still enter, and the Log holds the refusal.
- A message that comes while the compaction runs enters after the four.
- The same first case with a new model, and with a reload.
- With nothing asked for, the messages enter at the end of the turn, as today.

In a real session in a home of its own, with /verify-live: four messages sent with `cmod sessions send`, then `cmod sessions compact` during the first turn. The second context starts before the second message.

## Done when

- Those tests pass on GitHub.
- The real session compacts before its second message.

## Revisions

- 1: the first.
