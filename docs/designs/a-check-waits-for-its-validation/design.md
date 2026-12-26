# A check of a mod waits until Claude Code has checked it

## Request

> I want to time everything in processor seconds, not clock seconds. In all proejcts.
> <cite>Jordan, 12-26</cite>

> Shit should be fast & not accumulate.
> <cite>Jordan, 12-26</cite>

- "In all proejcts": `cmod check` runs in every project that builds a mod.
- A check that fails a correct mod after 30 clock seconds judges the mod by the clock. This design takes that judgment away.

## Related requests

> We only want critical bug fixes.
> <cite>Jordan, 12-26, on this version of cmod</cite>

This one stops the release of every mod, so it is one.

## Problem

`cmod check` has Claude Code validate the mod, and prints "Loading the checkout could not run: cmod/Harness.validate passed its 30 s deadline". totalrecall's release failed that way 5 times in a row on correct code, and oneclaude's check failed once while the same commit passed on GitHub. The author can't tell it from a fault in the mod.

### Cause

1. `claude plugin validate --strict` took 16 to 21 s alone on that checkout, for 1.3 s of processor time. Beside the other checks it passed 30 s.
2. The command's call to `validate` passes three places that each end a call: the command's providers, its connection to `cmod serve`, and `cmod serve`. A fix of 25 December gave the first and the third 10 minutes for `validate`.
3. `handle` of the connection in `core/src/runtime/interfaces.ts` still ends every provided call after `callDeadline`, 30 s.

**Root cause:** each place that carries a call decided its own limit, so a limit changed in two of them still stands in the third.

**Also causes:** `link`, `unlink`, `test`, `types`, `changePlugin`, `fork`, and an export and an import of a session have the same 30 s on that connection. `programConnection` in the same file ends each call of a program after 30 s too.

**Proof:** the test under Verification, which fails on today's code and passes with the change.

**Decided by:** cmod's orchestrator.

## Why

A mod's author trusts a failed check, and a release goes out on the first try.

## Goal

none

## Current state

The check fails with exit 1 after 30 s.

## Solution

The one function that says how long a call to a provider may take, `providerDeadline`, decides it in each of the places that carry a call.

## User's perspective

- **A mod's author** gets the result of the validation, however long Claude Code waits for a processor, up to 10 minutes.
- A Claude Code that hangs still ends the check, after 10 minutes, with a message that names the call.

## UX

none

## Architecture

```text
cmod check
  └── createProviders                providerDeadline
        └── handle of the connection
-             callDeadline, 30 s for every call
+             providerDeadline
              └── cmod serve         providerDeadline
                    └── the adapter: claude plugin validate

  a program's own calls
    └── programConnection
-         callDeadline, 30 s for every call
+         providerDeadline
```

1. **One Precedent?** Yes, gRPC, as today: a call carries one deadline through every hop.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the time a call may take belongs to the call. It is stored once, in `providerDeadline`.
4. **Does today's code support it?** Yes. The function stands in the same file.
5. **One call for each action?** Yes. No call is added.

Every other call still ends after 30 s. The work adds no time to any call.

### Decision

none

## The library, `core`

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

No call or type changes.

### Depends on

As today.

## Related work

Decisions: [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), this version of cmod gets only critical fixes.
Designs: none.

## Overlaps

none

## Verification

In `core/tests/runtime/provider-deadline.test.ts`, on the test's own clock, each red first:

- A command's whole connection calls `validate`, and the adapter answers after 31 s. The caller gets the answer.
- The same with a program's connection.
- `plugins` on each of the two still ends after 30 s.

## Done when

- Those tests pass on GitHub, and a release holds them.
- After that release, `cmod check` of totalrecall passes on Jordan's Mac.

## Revisions

- 1: the first.
