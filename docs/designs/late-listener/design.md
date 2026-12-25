# A late listener lets a Board call through unless its mod chose to refuse

## Request

None. An agent hit it three times on 12-25.

## Related requests

none

## Problem

An agent can run branches of its session, and a mod decides which of them sees which thread. On a full Mac a branch asks for its inbox, the mod does not answer within 10 seconds, and the Board refuses the call: "beforeCall passed its 10 s timeout". The agent can't see what waits on it. It happened to 9 inboxes in under three hours.

### Cause

`decided` in `core/src/runtime/board-calls.ts` refuses a late or failed answer of a branch's own mod whatever the mod chose with `onFailure`. For every other session, and for every other `before` listener in the library, a late answer lets the call go on, and `onFailure: 'refuse'` is how a mod asks for a refusal.

With it there: a branch's call whose listener never answers is refused after 10 seconds, and the test "a copy's call whose own listener answers too late is refused with that reason" holds it.
With it taken away: the listener's `onFailure` decides, as it does today for a main session.

## Why

An agent on a full computer still reads its inbox and goes on working.

## Goal

none

## Current state

A branch's late call is refused, a read as well as a write.

## Solution

`onFailure` decides in every session. A mod that has to stop a late write registers for writes with `onFailure: 'refuse'`, and gives its reads none.

## User's perspective

An agent's branch gets its inbox after a wait of at most 10 seconds, with every thread of the agent in it, and for the next 30 seconds with no wait. Its late write is still refused.

## UX

No `UX.md` changes.

## Architecture

```text
a listener is late, or fails
  onFailure: 'refuse'     -> the call is refused, in a main session and in a branch
~ no onFailure, or 'pass' -> the call goes on, now in a branch too
the mod has not started, or failed to start in the branch -> as today
```

- **The fault:** the refusal in a branch keeps two sessions from answering one thread, which concerns writes. It was written for every method, though `onFailure` already lets the listener's author choose.
- **What relies on it:** totalrecall is the one mod that decides Board calls. It registers a branch's writes with `'pass'` and counts on cmod to refuse them. So it registers them with `'refuse'` first, which today's cmod already takes, and a cmod with this change is released only after that version of totalrecall.

1. **One Precedent?** Yes, Kubernetes' admission webhooks, whose `failurePolicy` is `Ignore` or `Fail` for each webhook. `onFailure` with `'pass'` or `'refuse'` is the same choice.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** what a missing answer means is a fact only the listener's author knows.
4. **Does today's code support it?** Yes, `onFailure` reaches `decided`.
5. **One call for each action?** Yes, and one rule fewer.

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
  - A mod author can send a person's answer from an artifact, and draw each one they gave. (not built)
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

No call changes. In `core/docs/board.md` one line does:

```diff
- - The listener answers too late, or fails: the call is refused with its own reason, and nothing is written.
+ - The listener answers too late, or fails: its `onFailure` decides, as in every session. With `'refuse'` the call is refused with that reason, and nothing is written.
```

### Depends on

As today.

## Related work

Decisions: none.
Designs: none.

## Overlaps

none

## Plan

1. totalrecall registers a branch's writes with `onFailure: 'refuse'`.
2. The tests below, red first, then `decided`, then the docs.

## Verification

In `core/tests/runtime/interfaces.test.ts`:

- A branch's own listener for `inbox.items` never answers, and gives no `onFailure`. The branch gets its inbox after `listenerMs`. Red today.
- The same with a listener that throws. Red today.
- The two tests of a branch's refused late and failed call stay, with `onFailure: 'refuse'` on their listener.

## Done when

- Those tests pass on GitHub.
- With the released totalrecall that refuses a branch's late write, a branch whose mod is stopped gets its inbox, and its reply is refused.

## Revisions

- 1: the first.
