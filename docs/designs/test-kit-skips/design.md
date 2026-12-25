# A mod's test sees the call that Claude Code skips

## Request

none. An agent found it while it built a mod library change.

## Related requests

none

## Problem

A mod author's tests pass, and the mod fails in a real session.

Claude Code skips a `cmod.call` into a mod while a `cmod.call` of that mod still runs. The caller then gets `did not answer in time`. The test kit runs that call and hands back its answer.

In the first build of [unheard-ask](/Users/jordan/Developer/cmod/docs/designs/unheard-ask/design.md), cmod told a mod of a new listener from inside that mod's own call. 975 tests passed. In a real session the mod never heard of the listener.

### Cause

The test kit in `core/src/testing.ts` makes the skip in two cases, each added after a real session showed it:

- a call the mod sends while a call from the cmod plugin runs inside it
- a call into the mod while the mod's own tool call runs

The third case, a call into the mod while its own `cmod.call` runs, has nothing.

## Why

A test passes only when the mod works in Claude Code.

## Goal

none

## Current state

The author learns of this fault from the people who run the mod.

## Solution

The test kit skips the third case too, and answers it as it answers the other two.

## User's perspective

1. A mod author writes a mod whose call to another mod leads to a call back into it.
2. Their test fails, and the test's log holds `<mod> did not answer in time`, as Claude Code's does.

## UX

No `UX.md` changes.

## Architecture

```text
core/src/testing.ts
├── + a mark around each `cmod.call` the tested mod sends, held as `insideCmodCall` holds its own
└── ~ a `cmod.call` into the tested mod   + denied with `didNotAnswer` while that mark stands
```

- **The mark follows the call**, through `AsyncLocalStorage`, and is lifted when the call ends. Two calls of one mod at the same time don't touch each other.
- **A timer set inside the call carries the mark.** The first build of [unheard-ask](/Users/jordan/Developer/cmod/docs/designs/unheard-ask/design.md) sent its call from a timer of 0 ms, and Claude Code still skipped it. `AsyncLocalStorage` carries the mark the same way.
- **A call that starts outside is run.** cmod's own queue is a loop made outside the call, and its calls ran in the real session.
- **A timer that fires after the call ended** is the one case no session has shown. A probe in a real session settles it before the test kit is written, and the test kit does what the probe shows.
- **Every way into the mod is covered,** both `callMod` and a call that a test fires.
- **The other mods a test gives** run in the test kit itself and stay as they are.

1. **One Precedent?** Yes, the test kit's own `insideCmodCall`.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the test kit is a model of Claude Code, and a difference a session shows is corrected in the test kit.
4. **Does today's code support it?** Yes. The mark, the message, and the check on a call into a mod all exist.
5. **One call for each action?** Yes.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes. "A mod author can test a mod without Claude Code." is the one this makes true:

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

No call changes. A mod's test that relied on the call Claude Code skips now fails, and `CHANGELOG.md` says so.

### Depends on

As today.

## Related work

Decisions: none
Designs: [unheard-ask](/Users/jordan/Developer/cmod/docs/designs/unheard-ask/design.md) holds the case that showed it.

## Overlaps

none

## Plan

1. The probe of a 0 ms timer, and of one that fires after the call ended, in a real session.
2. The tests below, red first.
3. The mark and the check.
4. The suites of our mods, run on this build of the library.

## Verification

- `env -C core bun test tests/testing.test.ts` holds a test of a mod whose call leads to a call back into it. The call back fails with `did not answer in time`. Red today.
- A call into the mod from a 0 ms timer that was set inside the mod's call is refused the same way. A call from a loop made outside it is answered. A call from a timer that fires after the call ended does what the probe showed.
- The test of `core/tests/runtime/conversations.test.ts` that holds its own `AsyncLocalStorage` uses the test kit's skip, and still fails when cmod tells the mod from inside the call.
- The whole core suite passes.
- The suites of totalrecall, claude-roles, oneclaude, rulebook, and cmod-claude-code run on a packed copy of this library, each in a temporary copy of its folder. Each test that fails there is named with the call it makes.

## Done when

- Those tests pass on GitHub.
- Each mod's failing tests are named in the thread, or there are none.

## Revisions

- 1: the first.
- 2: a timer set inside the call carries the mark, as the real session showed. Revision 1 said the opposite, and nobody had checked it.
