# A page's storage works in a script in its head

## Request

> ALLOW ARTIFACTS TO USE SOME SORT OF FUCKIGN STORAGE.
> <cite>Jordan, 12-25</cite>

A script in the page's own head reaches the storage too.

## Related requests

none

## Problem

A page that reads its saved votes in a script in its head stops at that line. It draws nothing and keeps nothing. The web app's test of today's `main` hit it in Chrome: `localStorage` threw `SecurityError` in the head's script, and the script in the body got the stored text.

### Cause

`artifactPage` in `core/src/artifacts.ts` adds its script right before `</head>`, so each script the page has in its head runs first, in a frame where the browser refuses `localStorage`.

With it taken away: a page with no `</head>` gets the script ahead of everything, and its storage works.
With it back: the same page with a head throws.

`artifact.reply` is missing there for the same reason.

## Why

A person's votes stay, wherever the agent that wrote the page put its script.

## Goal

none

## Current state

Storage works in the body's scripts. None of the 20 published pages has a script in its head that uses it.

## Solution

The storage, `artifact.reply`, and the listener for new colors come first in the page, ahead of every script of its own.

## User's perspective

An agent writes its page as for any website, with its script in the head or in the body. A person's votes are there when the page loads again.

## UX

No `UX.md` changes.

## Architecture

```text
<!doctype html>
<head>
+   the script: localStorage, artifact.reply, new colors
    the page's own head, its scripts included
-   the script: localStorage, artifact.reply, new colors
    the app's colors, and the script that sends the page's height
</head>
```

- **The colors and the height script stay before `</head>`.** The app's `body` colors follow the page's own styles today, and a move would change how published pages look.
- **The script goes right after the opening `<head>`,** with or without attributes, and never after a `<header>`. A page with no `<head>` gets it after its doctype, as today.
- **Load:** the same bytes, in two places.

1. **One Precedent?** Yes, the browser's Web Storage, which every script of a page reaches.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** what a page finds in its window is there before the page runs.
4. **Does today's code support it?** Yes, `artifactPage` already places it first in a page with no head.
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

VS Code's extension API, unchanged.

### API

No call changes.

### Depends on

none

## Related work

Decisions: none
Designs: [artifact-storage](/Users/jordan/Developer/cmod/docs/designs/artifact-storage/design.md) made the storage.

## Overlaps

none

## Plan

1. The test below, red first.
2. The script moves, and the line of `CHANGELOG.md` about the storage stays as it is, because no version holds it yet.

## Verification

In `core/tests/artifacts.test.ts`:

- A page whose head holds a script gets the storage and `artifact.reply` ahead of that script. Red today.
- The same with attributes on `<head>`, and with a `<header>` in the body and no `<head>`.
- The app's colors still follow the page's own styles.

In a real browser, in a frame with `sandbox="allow-scripts"`: a script in the head reads the stored text.

## Done when

- Those tests pass on GitHub, and the head's script reads the stored text in the real browser.
- A release of cmod holds it, so the web app can build on it.

## Revisions

- 1: the first.
