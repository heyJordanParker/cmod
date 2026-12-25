# A screen knows which linked mods a session still runs old

## Request

The orchestrator of cmod-claude-code, on 25 December:

> a call inside the session that names each linked mod whose running build is older than its checkout, and a way to hear it change. Its form is yours.

## Related requests

Jordan, on 20 December:

> cmod should stop drawing anything in claude code

The "Plugins changed" notice with its Reload button is one of the things cmod draws today.

## Problem

A person who works on a linked mod reads "demo changed. Reload to use them in this session." only while the session still runs the old build. cmod-claude-code takes that notice over, and can't tell when to show it. From `changedAt` alone it would offer Reload after every save, also when Claude Code already loaded the new build.

### Cause

`changedAt` is a fact of the computer. Which build runs is a fact of the session, and only the cmod plugin holds it, from the start each mod tells it.

## Why

Whoever builds a mod sees at a glance whether the session runs the last save, on the day cmod lets go of its screens.

## Goal

none

## Current state

`mods.list` gives `changedAt`. `mods.onAsk` and `mods.openSteps` tell a mod which setup steps are open. No release has them yet.

## Solution

A linked mod whose new build the session has not loaded counts as asking for a reload. `mods.needsReload` names each one, and `mods.onAsk` hears one begin and end. The cmod plugin answers both from the list its own notice shows today.

## User's perspective

1. A person saves a file of their linked mod "demo". Claude Code usually loads the new build by itself, and nothing shows.
2. When it has not, cmod-claude-code shows "demo changed" with Reload.
3. They press Reload, and the notice goes away.

## UX

No `UX.md` changes. The notice belongs to the mod that draws the screens.

## Architecture

```text
a linked mod        the cmod plugin                the mod that draws the screens
  | starts  ------->  start time of each mod
  | is saved ------>  + the mods that run old  <--- mods.needsReload
                      + tells a change ---------->  mods.onAsk
```

- **One source.** The list is the one the cmod plugin's own notice names. It leaves a mod out for 35 s after its save, because Claude Code usually loads the build in that time, and it waits for the end of a turn. So both show the same mods at the same moment.
- **Subscribe, then read.** A screen calls `onAsk` first and `needsReload` after it, as it does with `openSteps`, so it misses no change.
- **Until cmod's screens go**, cmod's notice stays as it is, and tells listeners too.
- **Load:** one call to each listener when a mod enters or leaves the list. Nothing goes through `cmod serve`.

1. **One Precedent?** Yes, VS Code. Its workbench knows for each window which extensions wait for a reload, as `runtimeState`, apart from the list of installed ones.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a fact of the session is answered in the session.
4. **Does today's code support it?** Yes. The cmod plugin already works this list out for its notice.
5. **One call for each action?** Yes. A row of `mods.list` can't hold it, because `cmod serve` writes the row for every session at once.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes. "A mod author can read every mod on the computer, and hear when one changes." covers it:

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

Every other call stays.

```diff
  mods
    isLoaded(name: string): Promise<boolean>
    list(options?: { folder?: string }): Promise<readonly ModRow[]>
    onChange(listener: () => unknown): Subscription
+   needsReload(): Promise<readonly string[]>
    pendingSteps(name: string): Promise<readonly string[]>
    finishSteps(name: string): Promise<void>
    openSteps(): Promise<readonly string[]>
    onAsk(listener: (asked: ModAsk) => unknown): Subscription
    drawStep(name: string, props: ViewProps<undefined>): Promise<JSX.Element>
    closeStep(name: string): Promise<void>
```

```diff
  type ModAsk =
    | { readonly mod: string; readonly asks: 'settings' }
    | { readonly mod: string; readonly asks: 'step'; readonly is: 'opened' | 'changed' | 'closed' }
+   | { readonly mod: string; readonly asks: 'reload'; readonly is: 'opened' | 'closed' }
```

- `needsReload` names each linked mod whose checkout changed after this session started it, once Claude Code had its 35 s to load it.
- `onAsk` hears `opened` when a mod enters that list, and `closed` when it starts again or the session reloads.

### Depends on

none

## The cmod plugin, `src`

### Capabilities

No line changes until its screens go:

- A person can show or hide the Sidebar.
- A person can open the views of a program that runs on this computer.
- A person can turn a mod off or on, remove it, and finish its setup.
- A person can read the Log of every mod's failures.
- A person can copy a failure, report it, or ask Claude to report it.
- A person can choose to see a toast for each error of a mod they installed.
- A person can see a session as a map of its prompts, and jump to one.
- A person can place each mod's widgets where they want them.
- A person can reload a session after a plugin changed.
- A person's running session can follow a rule or a role that changed since it started.
- A mod can reach every other session.

### Precedent

VS Code's workbench, until its screens go.

### API

No call a person or another project types changes. The call above reaches it inside the session.

### Depends on

As today.

## Related work

Decisions: none
Designs: [setup-in-any-screen](/Users/jordan/Developer/cmod/docs/designs/setup-in-any-screen/design.md) added `onAsk` and `openSteps`, which this extends. [mods-read](/Users/jordan/Developer/cmod/docs/designs/mods-read/design.md) added `changedAt`.

## Overlaps

A mod updated to a new version, turned on, or turned off stays with cmod-claude-code, which reads it from `mods.list`. The notice and its Reload button are its own too.

## Plan

1. The tests below, red first.
2. The list and its changes in the cmod plugin, and `needsReload` in the library and the test kit.
3. `core/docs/mod.md` and the line in `CHANGELOG.md`.

## Verification

Each red first, in the plugin's `tests/mod.test.ts` and `tests/screens.test.ts`:

- A linked checkout is saved. 35 s later `needsReload` names that mod, and a listener hears `opened` once.
- The mod starts again in the session. `needsReload` names none, and the listener hears `closed`.
- The mod starts again within the 35 s. The listener hears nothing.
- A second save while the mod is on the list tells nothing new.
- A save during a turn reaches the list after that turn.
- A Reload of the session empties the list.
- cmod's own notice shows as today.

## Done when

- Those tests pass on GitHub.
- A mod in a test session reads the name of a linked mod after its save, and none once that mod runs the new build.

## Revisions

- 1: the first.
