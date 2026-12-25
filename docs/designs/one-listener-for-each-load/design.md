# A session at rest sends nothing, however often its plugins were reloaded

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant. This is running ALL of our claude sessions & bullshit like 5 gigs of ram or 200% CPU or multiple-second commands are not acceptable
> <cite>Jordan, 12-22</cite>

The whole design serves it: an idle session stops working.

## Related requests

> YOUR GODDMAN ORCHESTRATION allows for SLOW FCUKING TESTS, SLOW F*CKING CODE, SLOW F*CKING SOFTWARE, AND AN OVERLOADED FUCKIGN MACHINE.
> <cite>Jordan, on the same work</cite>

## Problem

Jordan keeps about 40 sessions open. A session at rest should do nothing, and each one answers calls all day. On 12-25 two sessions at rest sent 0.8 and 1.8 calls a second for one mod alone, and one at work sent 1.5.

The number grows with every update of a mod. The session of oneclaude held 239 listeners for its mods, 9 of them for one event that cmod-claude-code hears once.

### Cause

A mod listens to an event with an id it counts up from 1, and the cmod plugin keeps each listener under the mod's name and that id. It also writes them to a file, so they outlive its own reload. A mod that is reloaded, or a session that is resumed, listens again with new ids. Nothing tells the plugin that the old ones belong to code that is gone, so it keeps them, and each event is sent once for each. The new code finds no listener for an old id, answers nothing, and that answer is one more call.

With it back, as today, each session's calls follow the number of its listeners for `oneclaude/Pool`, over the same 40 seconds:

- 9 listeners: 1.78 calls a second, 0.20 for each.
- 7 listeners: 1.54, 0.22 for each.
- 4 listeners: 0.81, 0.20 for each.

With it taken away: the first test under Verification, which fails today.

## Why

Each update of a mod makes every open session slower until it is closed. Nobody can see it, and it takes processor time from the work.

## Goal

"make sure that your entire app is F*CKING FAST"

## Current state

An event reaches a session once for each time its mods were loaded. A `before` listener, such as the one that checks a Board post, is asked that often too, and the post waits for each answer.

## Solution

A listener belongs to one load of its mod. When a mod loads again, the plugin drops what its earlier load listened to.

## User's perspective

An open session costs the same after 20 updates as after none. Nothing else changes.

## UX

No `UX.md` changes.

## Architecture

```text
a mod's load, core/src/runtime/interfaces.ts
+ makes one id for itself, and sends it with each listen and with started

the cmod plugin, serveProviders in the same file
  listen(caller, listener)
+   from a load it does not know of that caller: drop every listener of the caller's other loads,
+   here and at cmod serve, then keep this one
+ started(caller) from a new load: the same, for a mod that now listens to nothing
  the file of a session's listeners
+   holds the newest load of each mod, so a reload of the plugin restores only live ones
```

- **The fault:** a listener had no owner that ends. Its owner is the load that made it, as VS Code drops all that an extension host registered when that host ends.
- **A reload of the cmod plugin alone** keeps every mod's listeners, as today, because their loads go on.
- **A mod built on an older `@cmodjs/core`** sends no load. The plugin keeps its listeners as today. Each of our mods gets the fix with its next release on the new library.
- **Load:** it removes work. A session that a mod's update reached 9 times sends one ninth.

1. **One Precedent?** Yes, VS Code's extension host, which cmod's library copies already.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** a listener is code that is running. When the code is gone, so is the listener.
4. **Does today's code support it?** No. It names a listener by the mod, and a mod loads many times in one session. So the load joins the name.
5. **One call for each action?** Yes.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes:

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
```

### Precedent

VS Code's extension API, as today.

### API

No call a mod author writes changes. The two messages `listen` and `started` between a mod and the cmod plugin gain `load`, which older ones leave out.

### Depends on

As today.

## Related work

Decisions: none
Designs: [run-exit](../run-exit/design.md) ends a finished `claude -p`, and shares no part with this.

## Overlaps

none

## Plan

1. The tests below, red first.
2. `load` in both messages, and the drop in `serveProviders`.

## Verification

- a mod that listens to one event is loaded twice in one session: the event reaches it once, and the plugin holds one listener.
- the second load listens to nothing: the plugin holds none for that mod.
- two mods listen to the same event, and one loads again: the other still hears each event once.
- the plugin is reloaded and the mods are not: each mod still hears each event once.
- a session is resumed with a file of two earlier loads: after its mods started, each event reaches each mod once.
- a `before` listener of a mod loaded twice is asked once.
- a mod that sends no `load` keeps its listeners.

## Done when

- The tests pass on GitHub.
- In a home of its own, a session with a linked mod that listens to a program's event is reloaded 5 times. `cmod sessions read hooks <session> --json` then shows one `cmod:reply` for each event.

## Revisions

- 1: the first.
