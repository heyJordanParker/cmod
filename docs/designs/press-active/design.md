# A press on anything a mod drew makes the session active

## Problem

A session a person uses is active, and its lines are up to date. The session page says a press counts. It does not when another mod than cmod drew the button.
Source: #th_s4lc5lorrdld, from the live check of #th_uzz4mtw6dzki, and the accepted design of #th_rtelxzairhmb, which serves:

> make sure this isn't disparate work. Those are VERY f*cking connected ideas & should share 90% of their f*cking code.
> <cite>Jordan, in #th_q5awvjdq37pw</cite>

cmod-claude-code pressed its own block in a reply every 8 seconds and did nothing else. About 30 seconds after the last turn the session stopped counting as
active, and its usage line reached 79.3 s old. After 10 minutes at rest, a message brought the next read in 2.7 s, and a press in 30.7 s.

The cause is in the API of Claude Code. A hook on `ui.press` that names no plugin hears only the presses on what its own plugin drew. The hook of the cmod
plugin, which decides when a session is active, names none.

How often a person only presses for 30 seconds is unknown.

## The cmod plugin

### Capabilities

none. This makes one it has true for every press.

### Precedent

VS Code's `window.state.active`. Any click in the window makes it active, whichever extension drew what was clicked.

### API changes

none. The session page already says it.

### Depends on

none

## Overlaps

none

## UX changes

A person who only presses in a session sees its lines at full pace, as after a message.

## Architecture

1. **One Precedent?** VS Code's `window.state.active`.
2. **Does it hold for the Module?** Yes. The cmod plugin is the one place that decides whether a session is active, for all mods.
3. **From first principles:** a press is a sign of a person, whoever drew the button.
4. **Does today's Architecture support it?** Yes. Claude Code gives a hook every press when it names `plugin: '*'`.

- **The cmod plugin gets one more hook on `ui.press`, with `plugin: '*'`.** It marks the session as touched and passes the press on, as it came, so the mod that
  drew the button still answers it. It waits for nothing.
- **The hook that runs cmod's own buttons stays as it is.** Were it widened, cmod would treat the button of another mod as one of its own.
- **No mod changes.** Each mod hears `isActive` from the cmod plugin today.

## Verification

- A test, red first: a press on what another mod drew, in a session at rest, makes the session active, and reaches that mod's handler once.
- A test: a press on a button of cmod still runs once.
- In a hidden session of real Claude Code at rest, with cmod-claude-code: a press on its block makes `isActive` true at once, and the usage is read within 5 s.
  With a press every 8 s and nothing else for 100 s, it is read every 30 s.
- In the same session, a typed key still wakes nothing.

## Done when

The four checks pass.

## Revisions

1. First version.
