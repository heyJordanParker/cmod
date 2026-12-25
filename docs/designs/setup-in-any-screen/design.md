# A person finishes a mod's setup in whichever mod draws the screens

## Request

Jordan, on 20 December:

> cmod should stop drawing anything in claude code

cmod-claude-code can then draw a mod's setup step and open Settings when a mod asks, so cmod can stop.

> (it should stop knowing about claude code fundamentally - this logic all moves & gets redesigned in cmod-claude-code)

cmod names no screen and no harness here. Any mod of the session can listen, and today only cmod-claude-code will.

## Related requests

On 21 December, about the widgets, views, and pages of a mod:

> we're deleting ui from cmod; mods can have their own UI if they want

So cmod draws nothing new. A setup step is the mod's own drawing already, and the screen places it.

## Problem

anyhost and oneclaude each ask a person for something before they work: a Cloudflare login, and a key. When cmod stops drawing, that question appears nowhere, so a person can't finish either setup. The Settings button on the "Installed" notice of each new mod opens nothing.

Nobody has lost either yet, because cmod still draws. How often a person meets them is unknown. Each new computer meets both steps once.

### Cause

A mod sends "my step is open", "draw it again", and "open Settings" to the cmod plugin alone. It also draws its step, and takes a press in it, only for the cmod plugin. The cmod plugin does these with its own screens, and passes none of them on.

## Why

Jordan keeps the setup of anyhost and oneclaude, and the Settings button, on the day cmod lets go of the screens.

## Goal

none

## Current state

`mods.pendingSteps` names the steps a mod still has to finish. `mods.finishSteps` asks the first one again, in cmod's Sidebar only, and answers the view it stands in. No release has either yet.

## Solution

The cmod plugin holds which mods ask a step right now. Any mod reads that, hears each change of it, and draws the step from its owner's drawing. `finishSteps` only makes a mod ask again, and the step then shows as any other. The mods with steps change nothing and need no new build, because they still talk to the cmod plugin.

## User's perspective

1. A person installs anyhost. Its step "Connect your machines" opens in cmod-claude-code's screen, as it opens in cmod's Sidebar today.
2. They press Connect Cloudflare, then Next, and the step closes.
3. They press Settings on the "Installed" notice of another mod, and cmod-claude-code's Settings open.

## UX

No `UX.md` changes. Where the step stands and what surrounds it belong to cmod-claude-code. The step's own text, buttons, "Next", and "Not now" stay as the library draws them.

## Architecture

```text
a mod with a step          the cmod plugin             the mod that draws the screens
installer, Settings button
  | opens, changes, closes
  +----------------------->  + holds what is open <--- mods.openSteps
                             + tells a change ------->  mods.onAsk
                             + mods.drawStep <--------  asks for the drawing
  <---- draw, press -------  as today
```

- **Installed mods work as they are.** Each bundles its own copy of the library, and what it sends and answers stays the same.
- **What is open has one source,** the cmod plugin's list of the mods that ask now. A screen that starts after a step opened, or after a reload, subscribes with `onAsk` and then reads `openSteps`, as a client of Kubernetes watches and lists. A mod that is loaded again asks its step again, as today, so the list is whole after a reload.
- **There is one way to show a step.** A step a mod asks at its start, one from "Continue" or "Finish", and one from `finishSteps` all enter that list, and the screen draws each with `drawStep`. `finishSteps` answers no view any more. cmod's own Settings, its one caller, never used that answer.
- **A press answers with what it changed.** Claude Code skips a call back into a mod while that mod's own call runs, as a run on 2.1.358 showed. So the cmod plugin never calls the screen from inside the screen's own press. The answer of the press carries the change, and the library raises `onAsk` from it. `finishSteps` and `closeStep` do the same.
- **Until cmod's screens go**, cmod draws the step and opens Settings as today, and tells listeners too. The screen reads `cmod:screens` once, as it already plans to, and does nothing while that says cmod draws. cmod's Sidebar reads the same list.
- **With nobody listening** and no screens of cmod, the mod's "Finish setting up" notice stays, and its Continue asks again.
- **Load:** one call to each listener when a step opens, changes, or closes, or a mod asks for Settings. No draw of a step goes through `cmod serve`.

1. **One Precedent?** Yes, VS Code. An extension fills its own view, and the workbench places it.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** the mod owns the question, the screen owns its place, and cmod only connects the two.
4. **Does today's code support it?** Yes. The cmod plugin already draws a step from the mod's answer, and already hears each of the requests.
5. **One call for each action?** Yes.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes. "A mod author can offer an interface to other mods, and call theirs." covers a mod that draws another's step:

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
    pendingSteps(name: string): Promise<readonly string[]>
-   finishSteps(name: string): Promise<{ view: string } | null>
+   finishSteps(name: string): Promise<void>
+   openSteps(): Promise<readonly string[]>
+   onAsk(listener: (asked: ModAsk) => unknown): Subscription
+   drawStep(name: string, props: ViewProps<undefined>): Promise<JSX.Element>
+   closeStep(name: string): Promise<void>
```

```ts
type ModAsk =
  | { readonly mod: string; readonly asks: 'settings' }
  | { readonly mod: string; readonly asks: 'step'; readonly is: 'opened' | 'changed' | 'closed' }
```

- `openSteps` names each mod whose step is open now.
- `finishSteps` makes that mod ask its first unfinished step, for "Finish setup" in Settings. With none left, nothing opens.
- `onAsk` hears each request of any mod in this session. After `opened` or `changed`, the screen draws the step again.
- `drawStep` answers the open step of that mod, for the screen to place in a view of its own. Its buttons and fields run in the mod that owns the step. With no step open it answers the line the library shows today, "<mod> needs nothing from you now."
- `closeStep` says the person closed the view, which counts as "Not now", as closing the tab does today.

### Depends on

none

## The cmod plugin, `src`

### Capabilities

No line changes until its screens go. "A person can turn a mod off or on, remove it, and finish its setup." then moves to cmod-claude-code whole:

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

No call a person or another project types changes. The calls above reach it inside the session.

### Depends on

As today.

## Related work

Decisions: none
Designs: [mods-read](/Users/jordan/Developer/cmod/docs/designs/mods-read/design.md) added `pendingSteps`, `finishSteps`, and `cmod:screens`. [cmod names no harness](/Users/jordan/Developer/cmod/docs/plans/cmod-names-no-harness.md) deletes cmod's screens in its last step, and needs this first.

## Overlaps

The place of a step and of Settings belongs to the mod that draws the screens. The step's content belongs to its mod.

## Plan

1. The tests below, red first.
2. `openSteps`, `onAsk`, `drawStep`, and `closeStep` in the library, and `finishSteps` without its view, and the cmod plugin's side of them.
3. A probe mod that draws the screens, in a real session with a build of cmod that draws nothing.
4. After the release, cmod-claude-code uses these calls in its Settings.

## Verification

Each red first, in `core/tests` and the plugin's `tests/mod.test.ts`:

- A mod with one step opens it at its start. Another mod hears `opened`, draws it with `drawStep`, presses Next while `isDone` answers false, and draws "Finish <title> first." It presses again once `isDone` answers true, and hears `closed`.
- The same with a mod built on the library of 35.4.0.
- A mod that starts after the step opened reads its owner in `openSteps`, and draws it. After every mod is loaded again, it reads the same.
- `finishSteps` after "Not now" puts the mod back in `openSteps`, and its caller hears `opened`.
- `closeStep` counts as "Not now", and the "Needs one more step" notice comes.
- The Settings button of an "Installed" notice gives `{ asks: 'settings' }` with that mod's name.
- With cmod's screens on, a step opens in cmod's Sidebar as today.

In a real session, with a build of cmod that draws nothing and a probe mod that draws the screens: the step of a test mod is finished by its buttons and a typed field, also when the probe starts last and after `/reload-plugins`, and the Settings button reaches the probe.

## Done when

- Those tests pass on GitHub, and the real session shows both.
- With the release that ships it, cmod-claude-code says that no part of Settings lacks a call.

## Revisions

- 2: a screen reads what is open from one list, and `finishSteps` makes a mod ask and shows nothing itself. Revision 1 named neither.
- 1: the first.
