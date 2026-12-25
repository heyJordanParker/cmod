# A reopened conversation keeps the first prompt a person sent

## Request

none. The orchestrator of the Claude Code adapter saw it in two hidden sessions.

## Related requests

> but the compaction rows WERE FUCKIGN HIDDEN FOR FUCKS SAKE.
> <cite>Jordan, 12-17</cite>

A compaction's summary stays hidden. This design hides nothing else.

## Problem

A person reopens a conversation to see what they asked. Their first prompt shows, and goes away some seconds later, once the mods have loaded. Its answer then stands alone.

### Cause

`isSummary` in `core/src/runtime/before.ts` takes the first message of the conversation for a mod's compaction summary, in every conversation. After a reopen Claude Code gives each typed prompt the origin `unclassified`, so the first prompt passes every check that hides a summary.

- With it taken away: the prompt stays in a conversation that was never compacted.
- With it back: the prompt goes away.

## Why

A person who comes back to a conversation reads what they asked.

## Goal

none

## Current state

The first prompt is hidden in every reopened conversation of a person who has cmod.

## Solution

The first message counts as a summary only in a conversation that was compacted.

## User's perspective

- **A person** sees each prompt they sent. A summary stays behind <kbd>ctrl+o</kbd>.

## UX

It brings back what a person had before cmod hid summaries. No `UX.md` changes.

## Architecture

```text
a prompt row is drawn, origin `unclassified`
  ├── its text is a summary a mod gave in this process  -> hidden, as today
+ ├── the session is in its first context               -> drawn
  └── its text is the conversation's first message      -> hidden, as today
```

- **The context:** `sessions.current.context()` gives its `number`, which starts at 1 and rises with each compaction. The check reads it once per load, beside the first message it already reads once.
- **When it can't be read,** the prompt is drawn, and the Log says why, as today for the first message.

1. **One Precedent?** Yes, Claude Code, which hides the summary of its own compaction and no prompt.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** whether the conversation was compacted. The session's context number says it.
4. **Does today's code support it?** Yes.
5. **One call for each action?** Yes, none changes.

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

No call changes.

### Depends on

As today.

## Related work

Decisions: none
Designs: none

## Overlaps

none

## Verification

In `core/tests/runtime/conversations.test.ts`, each red first unless it holds today:

- A reopened conversation in its first context draws its first prompt.
- A reopened conversation in its second context, whose first message is a mod's summary, still hides it. This one passes today and guards the summary.
- When the context can't be read, the first prompt is drawn.

In a real Claude Code session, with /verify-live: a conversation of two prompts is reopened, and both show once every mod has drawn. A compacted one is reopened, and its summary stays hidden.

## Done when

- Those tests pass on GitHub, and the two real runs hold, each with a picture.

## Revisions

- 1: the first.
