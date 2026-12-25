# An agent can read and drive a session on any device

## Request

none. An orchestrator hit it while it waited on a session of another device.

## Related requests

none

## Problem

An agent on one computer reads or drives a session that runs on another, and the call fails with "This program answers no cmod/Sessions.commands." It fails every time on a computer where anyhost runs, and the agent has no other call to use.

The wait that was hit first works again since cmod 33.5.1, which asks only each device's `cmod serve`. On 35.5.0 these still fail for a session of another device: `commands`, `compact`, `reload`, `restart`, `draft`, `hooks`, `move`, `fork`, `forkSession`, and `startBackgroundTask`.

### Cause

`firstHolding` in `core/src/runtime/conversations.ts` asks each program that provides `cmod/Sessions` in turn. It goes on to the next only after "not held". anyhost provides `cmod/Sessions` without those methods, so it answers "method not found", which ends the search before the device that holds the session is asked.

With it taken away: `firstHolding` also goes on after "method not found", and the 11 tests of these calls pass.
With it back: the same 11 tests fail with that error. On Mac Studio, `cmod sessions read commands <a MacBook session>` fails, while the MacBook's `cmod serve`, asked directly, answers with 372 commands.

## Why

An agent can hand work to a session wherever it runs, and restart, compact, or fork it there.

## Goal

none

## Current state

These calls work for a session on the agent's own computer, and fail for one on any other while anyhost runs.

## Solution

A program that lacks the call can't be the one that holds the session, so the search passes over it, as it passes over one that says "not held".

A `cmod serve` is different: its "answers no" can come from the session's own older cmod plugin, and it is then the true reason. The search still asks the rest, and gives that reason when none of them answers.

## User's perspective

1. An agent runs a `cmod sessions` command with the id of a session on another device.
2. That device's `cmod serve` does it, and the agent gets its answer.

What stays: a session no device holds is still named as missing.

## UX

No `UX.md` changes.

## Architecture

```text
core/src/runtime/conversations.ts
├── serveFirst          ~ gives each program with its identity, as { peer, identity? }
├── firstHolding        ~ passes over "method not found" too
├── read, actOn         ~ ask through the peer
├── sessionNamed        ~ asks through the peer
└── subscribeSession    - its own list of each cmod serve: it uses serveFirst
```

`firstHolding` ends in one of these:

- The first program that answers gives the answer.
- An error other than these two is thrown at once, as today.
- When none answers, the first "method not found" of a `cmod serve`, this computer's included, is thrown.
- Without one, the last "not held" is thrown, as today. A mod's "method not found" is never shown.

A program that lacks a method has done nothing, so asking the next one never does an action twice.

**Load:** at most one more short request for each program after the one that lacks the method. A call that works today asks the same programs.

1. **One Precedent?** Yes, as the Kubernetes API aggregator reaches a resource through whichever server has it, unchanged here.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** only the program that holds the session can answer. Any other says so, or can't be asked.
4. **Does today's code support it?** Yes. `subscribeSession` worked around it with a list of its own, and that goes.
5. **One call for each action?** Yes, no call is added.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes. "A mod author can start a session, wait for one, and end one." and "A mod author can read, search, and follow every session." are the ones this makes true on every device:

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
Designs: [run-exit](/Users/jordan/Developer/cmod/docs/designs/run-exit/design.md) changes the same file in other functions.

## Overlaps

[run-exit](/Users/jordan/Developer/cmod/docs/designs/run-exit/design.md). Whoever pushes second rebases.

## Plan

1. The tests below, red first.
2. `serveFirst` and `firstHolding`, then their callers.
3. The run from another computer.

## Verification

`env -C core bun test tests/runtime/conversations.test.ts` passes, with these tests:

- Each of the 10 calls, and a read, reaches the session's device past a mod's program without that method. Red today.
- A session no device holds, with such a program running, answers that no device has it. Red today.
- A session whose own cmod plugin lacks the call answers with that reason, also when another device says "not held" after it.
- The wait on another device's session passes over a mod's program, as today.

## Done when

- Those tests pass on GitHub.
- From another computer, the built `cmod sessions read commands <a session of this Mac>` prints its commands.

## Revisions

- 1: the first.
