# A mod that follows a session hears its new status without reading it again

## Request

none. The orchestrator of totalrecall found it while it looked for the cause of refused Board posts.

## Related requests

none

## Problem

A mod author follows a session to know when it stops at a question. Each tool call changes the session's status, and the mod reads the whole session again each time.

On this Mac, `cmod serve` answered 7,470 session reads in one hour. At least 2,151 of them came from totalrecall, which follows the branches of its agent this way.

### Cause

`cmod serve` already sends the new status with each status change. `subscribeTo` in `core/src/runtime/sessions.ts` keeps only `sequence` and `part` of it.

## Why

Following a session costs one read, however long it works.

## Goal

none

## Current state

Every change means a read of the session, also when the change came with its status.

## Solution

The `change` event of `Session.subscribe()` hands on the status that came with it.

## User's perspective

- **A mod author** reads `event.status` on a `status` change, and reads the session again only when it is absent.

## UX

none

## Architecture

```text
cmod/Sessions Change { session, part: 'status', sequence, status }
  └── subscribeTo
-       └── { kind: 'change', sequence, part }
+       └── { kind: 'change', sequence, part, status }
```

- **After a reconnect,** `cmod serve` answers the missed changes with their `sequence` and `part` alone, as it keeps only those. Such an event has no `status`, and the author reads the session once.
- **A session on another computer** sends the same `Change`, so its events carry the status too.

1. **One Precedent?** Yes, T3 Code's `subscribeThread`, whose events carry what changed. `subscribe` copies it already.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the follower needs the new status, and the event it gets was built from it.
4. **Does today's code support it?** Yes. The `Change` reaches `subscribeTo` whole.
5. **One call for each action?** Yes. No call is added.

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
  - A mod author can send a message or start a session again after a lost answer, and it happens once.
  - A mod author can read the first prompt of a session that did not start, with the reason.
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

```diff
  type SessionEvent =
    | { kind: 'snapshot'; sequence: Sequence; session: Session }
-   | { kind: 'change'; sequence: Sequence; part: SessionPart }
+   | { kind: 'change'; sequence: Sequence; part: SessionPart; status?: Pick<Session, 'process' | 'waitingFor' | 'contextPercent' | 'lastTurn' | 'openCall' | 'activity'> }
```

Each field of `status` reads as the same field of `Session` does. A field with no value is absent. `core/docs/session.md` says so under "Follow a session with `subscribe`". A mod that reads the part again keeps working.

### Depends on

As today.

## Related work

Decisions: none
Designs: none

## Overlaps

none

## Verification

In `core/tests`, beside the tests of `subscribe`, the first two red first:

- A followed session that starts to wait at a question gives a `status` change whose `status` names the question, and no session read reaches `cmod serve` after the snapshot.
- The `process` of that `status` equals the `process` of the session as read then.
- A change caught up on after a reconnect has no `status`.

## Done when

- A `status` event of `Session.subscribe()` carries the fields the `Change` of `cmod/Sessions` carries, in a test that fails before the change.

## Revisions

1. The first version.
