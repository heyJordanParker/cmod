# A session gets the next post of a thread while it still holds the one before

## Request

> also my replies reaching the owner in 15 seconds is a little dodgy; that should be pretty much instant (the message gets sent instantly in <.25s & then the owner SEES that message when its turn ends or whenever it can, depending on the Harness)

Jordan, 12-22. This design ends one of the waits before a session gets a post. The others stay open in the same thread.

## Related requests

none

## Problem

An agent posts twice in a thread while another agent works. The second post waits in cmod's server until the other agent has read the first, so it is read a turn later than it could be. Of the 341 posts asked late on Jordan's Mac from 04:00 to 14:20 UTC on 12-25, 258 waited so. None of Jordan's own 86 posts of that day did.

### Cause

`deliver` in `core/src/runtime/interfaces.ts` skips every post of a thread while the session holds an earlier one of it. A session reads what it holds at its next tool call or at the end of its turn.

With it there: in a test session at work, a post sent 0.6 s after another of its thread was asked about 39.2 s later, 2 ms after the first was read.
With it taken away: two posts of two threads, sent the same way, were both asked about within 2 ms.

## Why

An agent hears a correction in the turn it is about, before it goes on with the wrong work.

## Goal

none

## Current state

The second post reaches the session one turn after the first.

## Solution

cmod's server hands a session every post at once, and the session enters them in the order they were sent.

## User's perspective

An agent reads two posts of a thread together. Nothing else changes.

## UX

No `UX.md` changes.

## Architecture

```text
core/src/runtime/interfaces.ts, deliver: the earlier post of the thread is
~ held by the process that runs now       -> the next one goes too
  starting, in a session that opens       -> the next one waits, as today
  not taken, or held by a process that is gone  -> the next one waits, as today
```

- **The fault:** the wait keeps the order of a thread through a kill, and it also holds when nothing was killed.
- **The order holds without it.** The session enters what it holds in the order it was sent. A session that ends gives back everything it had not read, and cmod's server sends it again in that order.
- **Each post enters once.** `askedTogether` can already send a post that the loop after it skips. Such a post is recorded as handed over, so it is not sent again.
- **Load:** the same calls, earlier.

1. **One Precedent?** Yes, SMTP with PIPELINING, as for the rest of the queue: the next command goes before the answer to the last.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the order of a thread, and which posts a session has.
4. **Does today's code support it?** Yes, both are recorded.
5. **One call for each action?** Yes.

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

No call changes.

### Depends on

As today.

## Related work

Decisions: [0001](../../architecture/decisions/0001-systemd-is-the-precedent-for-sessions-and-messages.md), which a message's one entry through a kill follows.
Designs: [post-wait](../post-wait/design.md) sends all waiting posts at once. The skip in `deliver` kept it from doing so for one thread.

## Overlaps

none

## Plan

1. The tests below, red first.
2. The skip in `deliver`.

## Verification

In `core/tests/runtime/interfaces.test.ts`:

- A session at work holds one post of a thread. The next one is asked about and handed over at once, and both enter in the order sent. Red today.
- The session is killed with both held, and once more between the two. Each post enters once, in order.
- The first post is `starting`, or the session did not take it. The second waits.

## Done when

- Those tests pass on GitHub.
- In a real session at work, the second of two posts to a thread is asked about within 0.25 s, and the session reads both together.

## Revisions

- 1: the first.
