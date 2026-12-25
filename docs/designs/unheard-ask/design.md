# A tool call waits only for the mods that listen for it

## Request

> make sure that your entire app is F*CKING FAST. Open a new thread & make sure we don't have architectural bullshit (shift left & think about that) and that eveyrthing is absolutely instant. This is running ALL of our claude sessions & bullshit like 5 gigs of ram or 200% CPU or multiple-second commands are not acceptable
> <cite>Jordan, 12-22</cite>

This design is one part of that request: the time each tool call waits for cmod's mods.

## Related requests

none

## Problem

Every tool call of every agent waits until each mod that listens has answered. On Jordan's Mac, on 35.4.0, that wait was 308, 258, and 223 ms a call in three working sessions, over 1,090 calls. rulebook's listener took 270, 189, and 132 ms of it.

rulebook makes two requests in that time. The first asks the other mods which rules to turn off, and no mod listens for it.

cmod also asks mods about calls they do not listen for. cmod-claude-code listens for `Agent` and `Bash` alone, and was asked before 635 of the 665 tool calls of one session, 36 ms each. Four `Read` calls and one `Bash` call in another session raised its count by five.

### Cause

A mod runs in a thread of its own, and each message between it and cmod waits for Claude Code to carry it. `provide().ask` always sends one, because only cmod knows who listens. The answer itself takes cmod under 1 ms.

One message there and back took 18 to 71 ms at the average in those sessions, as rulebook's listener before a result shows, which makes no request.

The second fault is in `deciders` in `core/src/runtime/conversations.ts`. It picks each mod by the event alone. The mod sends its matcher along when it registers, and cmod reads it only after a failure, in `refuses`. So the mod reads its own matcher, after the trip.

With the unheard ask taken away: not run yet. The first test of the plan is that run.
With it back: an ask with no listener took 25 ms on average over 120 calls on the Mac Studio.

## Why

Each agent waits for one trip less on every tool call.

## Goal

none

## Current state

A mod that offers others a say pays for it on every call, also when nobody takes it up.

## Solution

A mod remembers that nobody listens to an event it asked for, and answers the next ask itself. cmod tells it as soon as somebody does. cmod reads each mod's matcher itself, and asks only a mod with a listener that fits the call.

## User's perspective

Nothing changes but the time. A listener is still asked from the moment its registration is answered.

## UX

1. An agent runs a command.
2. rulebook asks who wants a rule turned off, and goes on at once, because nobody listens.
3. A person turns on a mod that does listen. The next command asks it.

No `UX.md` changes.

## Architecture

```text
a mod's session code (createProviders)
├── provide(name).ask(event)
│   ├── + known as unheard     → [] at once, and nothing is sent
│   └── cmod:askProvided         as today, + `takesUnheard: true`
└── + cmod:listenedProvided      forgets that the event is unheard

the cmod plugin (serveProviders)
├── ~ cmod:askProvided           + answers { isUnheard: true } when `takesUnheard` is set
│                                  and no `before` listener stands for that event
└── ~ cmod:listenProvided        + for a `before` listener on a mod's session code, sends that
                                   mod cmod:listenedProvided, and answers after it
```

```text
core/src/runtime/conversations.ts
└── ~ decide    before it asks a mod, tests that mod's listeners of the event against the
      call as the mods before it left it, and passes a mod with none that fits
```

- **A matcher is read against the latest call**, so a mod still hears one that an earlier mod changed into a fit.
- **The test is the mod's own**, `matches(payloadOf(change), matcher)`, as `decides` in `core/src/runtime/sessions.ts` runs it. A listener with no matcher hears every call. The scope stays with the mod, which can need an answer from cmod to read it.
- **Every `before` event gains it**, because all of them pass through `decide`.
- **The fault today:** a question whose answer changes a few times a day is asked before every tool call.
- **Unheard** means no `before` listener at all for the interface and the event. One whose matcher leaves the payload out still counts as a listener, so the matcher stays cmod's to read.
- **Each new listener is told**, whether or not cmod answered unheard before, because a cmod plugin that reloaded does not know what it answered. The mod's memory dies with the mod.
- **An answer that crosses a new listener:** the mod counts the `cmod:listenedProvided` of each event, and keeps an unheard answer only when none came since it asked.
- **Mixed versions:** each mod bundles its own library. An older mod sends no `takesUnheard` and gets the list it gets today. An older cmod answers a list, so a newer mod keeps asking. A mod that does not know `cmod:listenedProvided` answers with no such method, which cmod drops, and a listener's registration never fails for it.
- **A program's `ask`** is unchanged, because its listeners are in its own `cmod serve` connection already.

1. **One Precedent?** Yes, VS Code. Its extension host is told by `$setModel` and activation events what the window needs, and sends nothing that nobody asked for.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** who listens, which cmod holds. The mod keeps only that nobody does, and cmod ends it.
4. **Does today's code support it?** Yes. cmod already sends a mod `cmod:heard`, and `sessionCodeListeners` holds every listener.
5. **One call for each action?** Yes. `ask` stays the one call.

Rejected:
- All mods asked at once: over 48 runs it saved 13 ms with two mods and 3 with four. A mod would hear a call that another refuses, and one behind a changed input would be asked twice.

### Decision

none

## The mod library, `core`

### Capabilities

No line changes:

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

No public call changes. Between the library and the cmod plugin, `cmod:listenedProvided` is new.

### Depends on

As today.

## Related work

Decisions: none
Designs: [deaf-session](/Users/jordan/Developer/cmod/docs/designs/deaf-session/design.md) takes the other wait off each tool call, a shell hook.

## Overlaps

none

## Plan

1. The matcher read in `decide`, its tests red first. It is the smallest change, and it takes a whole trip off most calls.
2. The mod's memory and the plugin's answer, their tests red first.

## Verification

`env -C core bun test tests/runtime/interfaces.test.ts`, each red first:

- A second ask with no listener sends nothing to cmod and answers an empty list.
- A `before` listener added after an unheard answer gets the next ask, also when it registers while that ask is on its way.
- An ask answered by an older cmod, with a list, is sent again the next time.
- An older mod's ask gets a list, and a listener on it registers.

`env -C core bun test tests/runtime/conversations.test.ts`:

- A mod that listens before `Bash` calls is not asked about a `Read`. Red today.
- It is asked about a call that an earlier mod changed into one its matcher fits.
- A mod with one listener that fits and one that does not is asked, and one with no matcher hears every call.

Then builder 4's run on the Mac Studio, in the same rounds as `main`: 40 calls of `true` with a mod that asks once before each call and nobody listening.

## Done when

- Those tests pass.
- In that run an ask with no listener averages under 10 ms, for 25 ms today.

## Revisions

- 2: cmod reads a mod's matcher before it asks the mod.
- 1: the first.
