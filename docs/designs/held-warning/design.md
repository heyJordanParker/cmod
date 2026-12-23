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

An agent can tell them apart in a minute, by running the same work on the same input alone and measuring its processor time. Today it can not, because the
warning names only `ui.render ToolUse`, which draws every tool call there is.

## The mod library, `core`

### Capabilities

```diff
+ - An agent reads in the Log what a mod worked on when it held a session, so it can run that work alone and see whether the mod is slow.
```

### Precedent

Chrome's `[Violation] 'click' handler took 390ms`. It states the time that passed, names the handler, and blames nobody.

### API changes

No signature changes. The warning's text changes:

```diff
- cmod-claude-code: held the hooks worker 390 ms in ui.render ToolGroup without yielding, which delays every mod's hooks in this session
+ cmod-claude-code: ui.render ToolGroup took 390 ms, any wait for a busy processor included, and every mod's hooks in this session waited. 3 of its 412 runs took over 200 ms. The longest, 1,081 ms, drew toolu_01AbC, 5,120 characters.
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

- **`heldFor` gets what the work ran on from its caller,** and reads it only for a run over 200 ms: the id of the drawn message or tool call and the length
  of its props, or the kind of Board event a listener heard. The text itself never goes in the Log.
- **It counts the runs of each piece of work,** and those over 200 ms, in the memory of the session.
- **It keeps the longest run,** its time and what it ran on, and each warning names that one. The Log keeps only the newest text for one piece of work
  in a session, so the text has to carry the longest run itself. One long run is then never overwritten by a later one that only waited.
- **A listener's time can come from what the mod holds,** not from the event, as with the 16,020 titles. So for a listener the text ends with
  `Its time can depend on what the mod holds, so a small test does not clear it.` An agent runs it with the mod's real data.
- **It judges nothing.** Revision 1 did, by the usual time of the work, and would have cleared both real faults.

## Verification

- A draw that works 250 ms on one tool call: the text names that call, its length, and the two counts.
- Two slow runs of one work on different tool calls, 1,081 ms and then 373 ms: the entry in the Log names the first one's call and time.
- A listener of Board events that works 250 ms on one kind of event: the text names that kind, and says a small test does not clear it.
- 50 runs with the times of the reply fault, 3 of them over 200 ms: the Log holds the warning, with 3 of 50.
- On Jordan's Mac: the listener with the most warnings runs on a copy of his Board, and its processor time is posted.
- On Jordan's Mac: the call of one warning is read with `cmod sessions read`, drawn alone in the test kit, and its processor time is posted.

## Done when

The first four checks pass as tests, and the last two are posted in the thread.

## Revisions

1. The usual time of the work decides whether the Log calls a mod slow.
2. It decides nothing. It names what the work ran on and says the wait is included, because the usual time would have cleared two real faults.
3. The text names the longest run, because the Log keeps only the newest text. For a listener it says that a small test does not clear the mod.
