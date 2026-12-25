# A compaction moves a running session's context once

## Request

none. The orchestrator of a mod that compacts sessions measured it on running ones.

## Related requests

none

## Problem

A person works in a long session. The mod that keeps the conversation short reads how big the current context is, gets a small number, and compacts nothing. The conversation grows for hours. Two of the worst reached 2.9 and 2.0 million tokens, and each step then waited 2 to 2.6 seconds before Claude started.

13 of 16 running sessions gave a context number ahead of the saved one, by 1 to 5. cmod's own orchestrating session is one: it says 619, and its saved record says 617.

### Cause

A running session places two `compact_boundary` rows for each compaction:

- `recordCompaction` in `core/src/runtime/conversations.ts` makes one up once `session.compact` returns.
- `recordAppend` takes the one Claude Code appends through `session.append`.

Each one ends the context and opens the next. So the current turn's messages stand in a context the saved record does not have, and `sessions.current.context()` answers a context with only the open turn.

The made-up row is from October. A real run of Claude Code 2.1.358 shows that the made-up row is not needed. In each of the three kinds of compaction, Claude Code appends exactly one `compact_boundary` after `session.compact` returns, with the id the conversation file holds:

- one a person asks for
- one a mod answers with its own summary, where no model runs
- an automatic one of a subagent, whose row carries the `agentId`

## Why

A mod can rely on the size of the current context, so a session never fills up behind its back.

## Goal

none

## Current state

The number is right until the first compaction of a running process, and one further ahead after each.

## Solution

The row Claude Code appends is the only thing that moves the context. cmod makes none up.

## User's perspective

1. A session compacts twice.
2. A mod in it asks for the current context, and gets the number and the turns the saved record gives.

## UX

No `UX.md` changes.

## Architecture

```text
core/src/runtime/conversations.ts
└── ~ recordCompaction    - the made-up `compact_boundary` row
                          keeps why a compaction was refused, as today

core/src/testing.ts
└── ~ claudeCodeRuns      + appends one `compact_boundary` through `session.append`
                            after a `session.compact` that was not refused, as Claude Code does
```

- **A refused compaction and a `precompute`** append no boundary, so the context stays.
- **Listeners to the end and the start of a context** hear them once, right after the compaction returns.
- **A session that already runs ahead** is right again once its mods reload, because it starts from the saved record.
- **Load:** one row less for each compaction.

1. **One Precedent?** Yes, event sourcing. State moves only on an event of the log, and the log here is the conversation Claude Code writes.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the saved record is built from Claude Code's rows, so a running session built from the same rows can't differ from it.
4. **Does today's code support it?** Yes. `recordAppend` already takes the row, for the session and for a subagent.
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
Designs: [test-kit-skips](/Users/jordan/Developer/cmod/docs/designs/test-kit-skips/design.md) changes `core/src/testing.ts` at the same time, in another function.

## Overlaps

none

## Plan

1. The tests below, red first.
2. The made-up row goes, and the test kit appends Claude Code's.
3. The tests that send a `session.compact` with no row after it send the row too.

## Verification

`env -C core bun test tests/runtime/conversations.test.ts tests/testing.test.ts` passes, with these tests:

- A running session compacts twice, each time with the row Claude Code appends. `sessions.current.context()` and `turns()` answer what a conversation built from the same rows answers. Red today.
- The same for a subagent, whose own context moves once and the session's not at all. Red today.
- A refused compaction moves nothing.
- One listener to the end of a context hears each compaction once. Red today.

## Done when

- Those tests pass on GitHub.
- With the release that ships it, a session that compacted twice since its start gives the same number in `cmod sessions call-tool` as in `cmod sessions read contexts`.

## Revisions

- 1: the first.
