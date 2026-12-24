# A mod knows whether a person can see its session

## Request

From Jordan's yes to the artifacts, whose Proposal says:

> The page changes at most once a second while you read.

A page in a reply keeps moving while he reads, because its mod asks `sessions.current.isVisible`.

## Related requests

> make sure this isn't disparate work. Those are VERY f*cking connected ideas & should share 90% of their f*cking code.
> <cite>Jordan, 12-22, about idle and unfocused sessions</cite>

Both answers come from the one place that keeps them today, and share its code.

## Problem

Jordan reads a reply that holds a moving chart and touches nothing. After 30 seconds `sessions.current.isActive` turns false, and the mod that draws the
chart has no other answer, so the chart would freeze in front of him. A mod that ignores `isActive` would draw for ever in every hidden session.

## Why

A mod can keep something moving exactly as long as somebody can see it, and no hidden session costs anything.

## Goal

none

## Current state

`cmod serve` works out for each session whether a person can see it, and tells the cmod plugin of that session. The plugin joins that with the last touch
into `isActive`, and tells each mod only the joined answer.

## Solution

The cmod plugin tells each mod both answers: whether a person can see the session, and whether it is active.

## User's perspective

A person who reads sees what moves keep moving. A mod author asks one question more. `isActive` keeps its meaning, so usage lines still slow down in a session
nobody touches.

## UX

He reads the reply, and the chart moves until he leaves the tab. When he comes back, it moves again. No `UX.md` line changes here, because the artifact's own
design holds that screen.

## Architecture

```text
cmod serve                     works out who can see each session          (as today)
└── the cmod plugin            keeps canSee and the last touch             (as today)
    └── each mod
        ├── isActive           can be seen, and touched in the last 30 s   (as today)
      + └── isVisible          can be seen
```

1. **One Precedent?** VS Code. Its `WebviewView` has `visible` and `onDidChangeVisibility`, beside the window's `state.active`.
2. **Does it hold for the Module?** Yes, `core` follows VS Code's extension API.
3. **From first principles:** two facts, whether it can be seen and when it was last touched. The plugin keeps both once, and `isActive` is worked out from them.
4. **Does today's Architecture support it?** Yes. The plugin has the first fact and leaves it out of what it tells a mod.
5. **One simple call each?** Yes. One asks whether to keep moving, the other whether to keep reading fresh numbers.

- **What the plugin tells a mod gains `isVisible`,** beside `isActive` in the same message, sent when either changes.
- **Where nothing can tell, the answer is true,** as it is for `isActive` today: a plain terminal without Herdr or the web app says nothing about its tabs.
- **A mod on an older cmod plugin hears no `isVisible`,** and reads it as true. A mod that needs the answer names the release that sends it in its own `cmod`
  dependency. `oldestCmodVersion` stays, because the library itself runs without it.

It adds one field to a message that is sent already, and a message only when a session comes into sight or leaves it.

## The mod library, `core`

### Capabilities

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
+ - A mod author can keep something moving for as long as a person can see it.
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
  - A mod author can find what a text names, such as an agent or a thread, and open it.
  - A mod author can show a time as every app shows it.
  - A mod author can reach the mod's program on another computer.
  - A mod author can draw a view with no session running, and notify the person.
  - A mod author can test a mod without Claude Code.
```

### Precedent

VS Code's extension API, as `core/Module.md` says.

### API

```diff
  sessions.current.isActive
  sessions.current.onActiveChange(listener)
+ sessions.current.isVisible
+ sessions.current.onVisibleChange(listener)
```

Every other call stays. `core/docs/session.md` says beside `isActive` which of the two to ask.

### Depends on

the cmod plugin

## Related work

- [A press on anything a mod drew makes the session active](../press-active/design.md) changed what counts as a touch. It stays.
- [Artifacts](../artifacts/design.md) is the first to need this.

## Overlaps

none

## Plan

1. The field, the two members, their docs, and the tests. A mod author has the answer after it.
2. cmod's next release carries it, and cmod-claude-code's artifacts use it from there.

## Verification

- `env -C core bun test tests/runtime/redraw.test.ts`: a session that can be seen and was not touched for a minute has `isActive` false and `isVisible` true. One
  that leaves the screen has both false. A mod hears each change once.
- In real Claude Code in a hidden Herdr window: a test mod writes both answers. After a minute without a touch it says visible and not active, and with another
  tab in front it says neither.

## Done when

Both checks pass.

## Revisions

1. First version.
2. `oldestCmodVersion` stays, and a mod that needs `isVisible` requires the release itself.
