# The Log names a mod as slow only when it usually is

## Problem

An agent that looks for what makes typing slow reads the Log. The Log warns when one piece of a mod's work holds a session for more than 200 ms. It counts
the time that passed, so on a full Mac it also names work that waited for a processor. Source: #th_j6rqccbntvep.

- One warning named 390 ms for a line that takes 0.3 ms of processor time.
- At #time:2026-12-23T08:04Z, 31 of the 100 entries in the Log of Jordan's Mac are this warning, seen 5,065 times. They name every mod he uses.

> my input is still not exactly smooth inside here & is progressively worse in other sessions
> <cite>Jordan, in #th_2dvc6yekgv24</cite>

The thread asks for the mod's own processor time in the warning. **A mod can not read it.** I asked in a session of Claude Code 2.1.357: a mod has
`performance.now` and no `process`, and Claude Code's API gives no processor time.

What the library does see is every run of the same work. Work that is slow is slow in most runs. Work that waited is slow in a few.

## The mod library, `core`

### Capabilities

```diff
+ - An agent reads in the Log whether a mod is usually slow at a piece of work, or was slow once.
```

### Precedent

hyperfine. It times a command many times, and says `Statistical outliers were detected` when a few runs took far longer, because other programs on the
computer can cause them.

### API changes

No signature changes. The warning's text changes:

```diff
- cmod-claude-code: held the hooks worker 390 ms in ui.render ToolGroup without yielding, which delays every mod's hooks in this session
+ cmod-claude-code: ui.render ToolGroup held the hooks worker 390 ms, and usually takes 0.3 ms. The computer was busy, or this run had more to do
+ cmod-claude-code: ui.render ToolGroup usually holds the hooks worker 250 ms without yielding, which delays every mod's hooks in this session
+ cmod-claude-code: ui.render ToolGroup held the hooks worker 390 ms in one of its first 5 runs, too early to say why
```

### Depends on

none

## Overlaps

- #th_xgqydsaojyaz makes cmod itself lighter, so fewer runs wait for a processor. This design shortens no wait.

## UX changes

The Log in Settings and `cmod log` show the three texts above. The two kinds of a mod's work are separate entries, so a run that waited never replaces the
entry of work that is slow.

## Architecture

1. **One Precedent?** hyperfine.
2. **Does it hold for the Module?** Yes. The library runs the same work again and again, as hyperfine does.
3. **From first principles:** one time can not tell work from waiting. Many times of the same work can.
4. **Does today's Architecture support it?** Yes. Every piece of a mod's work already runs through `heldFor` in `core/src/runtime/holds.ts`.

- **`heldFor` keeps the times of the last 20 runs** of each piece of work, by its name, in the memory of the session.
- **A run over 200 ms is compared with the median of the runs before it.** Over 200 ms, the work is slow. Under it, this run was the exception. With fewer
  than 5 runs before it, the text says it is too early.
- **Nothing is computed for a run under 200 ms** beyond keeping its time.

I ran the rule on Jordan's Mac at a load of 56 to 62, in 3 processes at once:

| Work | Runs | Longest | Over 200 ms | Named as slow |
| --- | --- | --- | --- | --- |
| 0.3 ms | 12,000 | 75 ms | 0 | 0 |
| 5 ms | 4,500 | 233 ms | 2 | 0 |
| 250 ms | 90 | 1,332 ms | 75 | 75 |

**What it can not tell:** work of 150 ms that a full Mac always stretches past 200 ms is named as slow. It is close to the limit by itself, so the name is
fair. A single long run with more to do, such as one very long reply, reads as an exception, and its text says so.

## Verification

- A listener that works 250 ms in each of 10 runs: the text says it usually holds the worker.
- A listener that takes 1 ms in 10 runs and 390 ms in the next: the text gives both numbers and calls it no fault of the mod.
- Both in one session: the Log holds two entries.
- A listener whose second run takes 390 ms: the text says it is too early.
- On Jordan's Mac, a day after the release: each piece of work the Log calls slow is run alone, and takes over 100 ms there. This check is posted in
  #th_2dvc6yekgv24, because it needs the release.

## Done when

The first four checks pass as tests, and `cmod log` shows the new texts.

## Revisions

1. First version.
