# The Log says what held a session, and that waiting is part of the time

## Problem

An agent that looks for what makes typing slow reads the Log. The Log warns when one piece of a mod's work holds a session for more than 200 ms. It counts
the time that passed, so on a full Mac that time includes the wait for a processor, and the warning does not say so. Source: #th_j6rqccbntvep.

- One warning named 390 ms for a line that takes 0.3 ms of processor time.
- The same warning found two real faults of cmod-claude-code. Both were quick in most runs: a reply parsed on every draw, and a copy of 16,020 Board titles.

> my input is still not exactly smooth inside here & is progressively worse in other sessions
> <cite>Jordan, in #th_2dvc6yekgv24</cite>

**Nothing inside a session can tell the two apart.** I asked in a session of Claude Code 2.1.357: a mod has `performance.now` and no `process`, and Claude
Code's API gives no processor time. The usual time of the work does not tell either, because both real faults were quick in most runs.

An agent can tell them apart outside the session, with a run that measures processor time. No single run tells it which input to use: the longest one is often
one that only waited, and the newest one is any. So the input is all of them. A session keeps every message it drew, and an agent can draw each one alone.

**I ran that on the known fault, and it finds it.** I drew the 6,736 replies of one long session alone, with cmod-claude-code before its fix, 0.1.7, and with
0.1.53, on this Mac at a load of about 130:

| A reply drawn again, processor time | Before the fix | Now |
| --- | --- | --- |
| the usual reply | 0.45 ms | 0.19 ms |
| the slowest reply | 31.5 ms | 6.4 ms |
| replies over 16 ms | 15 | 0 |

One reply named by the Log would most likely have been a usual one, and 0.45 ms would have cleared the fault.

## The mod library, `core`

### Capabilities

```diff
+ - An agent reads in the Log which work of a mod held a session, that waiting is part of the time, and what to run to see whether the mod is slow.
```

### Precedent

Chrome's `[Violation] 'click' handler took 390ms`. It states the time that passed, names the handler, and blames nobody.

### API changes

No signature changes. The warning's text changes:

```diff
- cmod-claude-code: held the hooks worker 390 ms in ui.render ToolGroup without yielding, which delays every mod's hooks in this session
+ cmod-claude-code: ui.render ToolGroup took 390 ms, any wait for a busy processor included, and every mod's hooks in this session waited. This time does not show that the mod is slow. To find out, run this work alone on every input this session gave it, with the data the mod holds, and measure its processor time.
```

### Depends on

none

## Overlaps

- #th_jwvgm3ofem45 measures from outside how much later a key shows with our mods. It finds that there is a wait. This names what to look at.

## UX changes

The Log in Settings and `cmod log` show the new text. The same warnings appear as today, and none is left out.

## Architecture

1. **One Precedent?** Chrome's long-handler violations.
2. **Does it hold for the Module?** Yes. The library calls each hook of a mod, as Chrome calls a page's handlers.
3. **From first principles:** the library states what it knows, and leaves the judgment to a run that can measure it.
4. **Does today's Architecture support it?** Yes. Every piece of a mod's work already runs through `heldFor` in `core/src/runtime/holds.ts`.

- **Only the text in `heldFor` changes.** It names no input, counts nothing, and keeps nothing. The Log already counts the warnings of each work in a session,
  and the mod's guide, `core/docs/mod.md`, gets the same sentence with an example that draws every reply of a session in the test kit.
- **Which run the Log keeps no longer matters,** because the text sends the agent to every input and not to that one.
- **One text serves draws and listeners.** The time of a listener can come from what the mod holds, as with the 16,020 titles, so the text asks for that data too.
- **It judges nothing.** Revision 1 did, by the usual time of the work, and would have cleared both real faults.

## Verification

- A test for a draw, a listener, and a command that each work 250 ms: the warning has the new text with the name of that work.
- The example in the guide runs as written, on a session of this Mac.
- On Jordan's Mac: the listener with the most warnings runs on a copy of his Board, and its processor time is posted.

## Done when

The test passes, the example has run, and the listener's processor time is posted in the thread.

## Revisions

1. The usual time of the work decides whether the Log calls a mod slow.
2. It decides nothing. It names what the work ran on and says the wait is included, because the usual time would have cleared two real faults.
3. The text names the longest run, because the Log keeps only the newest text. For a listener it says that a small test does not clear the mod.
4. The text names no run. It asks for a run over every input of the session, because the longest run is often one that only waited. A trial on the known reply fault finds it this way.
