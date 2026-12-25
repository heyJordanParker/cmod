# A mod reads a running session's messages in order, each once

## Request

none. A mod that draws History hit it in a test session.

## Related requests

none

## Problem

A person has History open while Claude runs two commands. Once the turn ends, History lists both commands twice.

### Cause

A running session answers a read of its own messages from two lists: the messages it holds live, and the saved ones. `conversationMethods.messages` in `core/src/runtime/conversations.ts` joins them as "the saved ones that are not live, then every live one". That order is wrong in two cases, and each has a failing test:

- **The named message is not live.** A read after it gets every live message, also those from before it.
- **A message is saved while the read waits for the saved list.** The live list was copied before the wait. So the new message counts as saved only, and stands before older live ones. History then reads on from the last message of that answer, which is older than rows it already drew, and gets those rows again.

The second case fits the hit, where the session held every message. A first read in a session took 730 ms, and two messages were appended inside it.

## Why

A mod that reads on from the last message it holds gets only what is new, so no screen shows a row twice.

## Goal

none

## Current state

History of the mod that draws it drops a message it already holds. Every other mod that reads on gets the doubled rows.

## Solution

One ordered list, then one cut. The live list is read after the saved one arrives, each live message takes its place in the saved order, and the cut after the named message comes last.

## User's perspective

1. A person opens History while Claude runs commands.
2. The turn ends, and each command stands there once, in the order it ran.

## UX

No `UX.md` changes.

## Architecture

```text
core/src/runtime/conversations.ts
├── ~ messages    reads `live` after the saved read, not before it
└── ~ merged      keeps the saved order, and puts each live-only item
                  right after the live item before it
```

- **The named message is live:** the answer is the live messages after it, with no saved read, as today.
- **It is not live, and the saved messages after it hold a live one:** a live-only message before the first shared one came before the cut, and is left out.
- **It is not live, and the saved messages after it hold none:** the saved messages after the first live one say where the named message stands. When they hold it, only live messages after it are answered. When they do not, it is older than every live one, and all of them are answered.
- **A live message that is never saved** keeps its place between the two live ones around it.
- **Turns and contexts** use `merged` too, and get the same order.
- **Load:** no read more, except in the third case, which is one more saved read.

1. **One Precedent?** Yes, a Kubernetes informer. A list and a watch become one ordered store, and a reader goes on from a place in it.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a place in a list means something only when the list has one order.
4. **Does today's code support it?** Yes. The live and the saved message carry the same id, which a session on Claude Code 2.1.358 showed for each kind.
5. **One call for each action?** Yes.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes. "A mod author can read, search, and follow every session." is the one this makes true:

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

VS Code's extension API, unchanged.

### API

No call changes.

### Depends on

As today.

## Related work

Decisions: none
Designs: [one-boundary](/Users/jordan/Developer/cmod/docs/designs/one-boundary/design.md) changed the same file, and is on the development branch.

## Overlaps

[setup-in-any-screen](/Users/jordan/Developer/cmod/docs/designs/setup-in-any-screen/design.md) changes the mod library too, in other files. One builder builds both, one after the other.

## Plan

1. The tests below, red first.
2. `merged` keeps the saved order.
3. `messages` reads `live` after the saved read, and cuts last.

## Verification

`env -C core bun test tests/runtime/conversations.test.ts` passes, with these tests:

- A read after a message the session does not hold live gets only the messages after it. Red today.
- A message saved while the first read waits stays in its place, and the next read does not give it again. Red today.
- A read after the newest saved message, which is not live, gets only the live messages after it. Red today.
- A read after a message older than every live one gets the saved ones after it and every live one, in order.
- A live message that is never saved keeps its place between the two around it.

## Done when

- Those tests pass on GitHub.

## Revisions

- 1: the first.
