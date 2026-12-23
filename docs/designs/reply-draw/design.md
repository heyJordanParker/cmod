# A long reply draws in short turns, so a key never waits for it

## Problem

A key a person types waits while a mod draws. The Goal, #th_iwrp3csaqupy, allows 16 ms. A reply of 3,400 characters that a session draws whole for the
first time holds it much longer. Source: #th_v6khbb34lkfr.

> my input is still not exactly smooth inside here & is progressively worse in other sessions
> <cite>Jordan, in #th_2dvc6yekgv24</cite>

Measured with cmod-claude-code on a reply of ten sections, each with a heading, a list, a table, a code block, and a callout. The time is the
processor time of the session's own thread, in three new processes at a load of 58 to 67:

| Reply | Longest stretch today | Longest stretch in a trial of this design |
| --- | --- | --- |
| the first of a session | 47 to 60 ms | 8 to 15 ms |
| each of the next three | 12 to 24 ms | 5 to 8 ms |

The #th_v6khbb34lkfr thread says 120 to 140 ms, because it also counts the threads that compile the code.

Two calls hold the thread, both in `core/src`:

- **The whole text is parsed in one call.** `createReader` in `ui/markdown.ts` parses a text it has not seen from its first to its last character.
- **All blocks are drawn in one go.** `routeMarkdown` in `runtime/ui.ts` starts the drawing of every block at once, with nothing between them.

## The mod library, `core`

### Capabilities

none

### Precedent

React's Scheduler. It works for 5 ms, gives the thread back so waiting input runs, and goes on where it stopped.

### API changes

none

### Depends on

none

## Overlaps

- #th_s5ypsaku3oek makes the start of a session faster. The code that draws the first reply still compiles during that reply, so both are needed.
- #th_j6rqccbntvep makes the Log tell a slow mod from a busy Mac. It shortens nothing.

## UX changes

none. Every reply shows the same lines. The first long one of a session appears as a whole, as today.

## Architecture

1. **One Precedent?** React's Scheduler.
2. **Does it hold for the Module?** Yes. The hook that draws a reply is already asynchronous, and Claude Code waits for its answer.
3. **From first principles:** a key waits for the longest piece of work, not for all of it.
4. **Does today's Architecture support it?** Yes. The reader already parses a reply that grows from its last finished block on, and gives the same blocks
   as a parse of the whole text.

- **A text that is new to the reader is read as if it grew,** 200 characters at a time. This is the path every streamed reply takes today, so no
  second parser is added.
- **The blocks are drawn one after the other,** in their order.
- **After each step the drawing gives the thread back once 5 ms have passed.** A reply that is done sooner never does, so a short reply and the
  growth of a streamed one draw as today.
- **A text with a link definition or a footnote** is still parsed whole at its end, because a definition can change a block above it.

## Verification

- In a new session, the reply above: no stretch of the session's own thread is longer than 16 ms of processor time. It fails on today's code.
- The same reply as it grows by 60 characters: no draw is longer than 16 ms.
- 600 replies of real sessions, drawn by the old and the new code: the same lines for each. In the trial 600 of 600 were the same.
- A reply with a footnote whose definition is in its last line draws the same lines as today.
- The time from the start to the end of the first draw is posted, old and new. The trial used 59 to 68 ms of processor time, against 51 to 65 ms.

## Done when

The first four checks pass, the first two as tests in cmod.

## Revisions

1. First version.
