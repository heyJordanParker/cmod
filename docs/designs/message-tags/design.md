# A message looks the same in every app Jordan reads it in

## Request

> I need the option to underline
> <cite>Jordan, 2026-12-27, on the message box of the web app</cite>

- "underline": a line under words he picks, held as HTML's `<u>words</u>`, because Markdown has no sign for it. The web app writes and draws it. This design gives every other client the same list of tags, so each draws or cuts `<u>` as the web app does.

## Related requests

> Fix your fuckign bugs cmod & don't enshittify my F*CKING UX.
> <cite>Jordan, 2026-12-27, on tags that showed in a message's line</cite>

The fix that answered it gave `replyPreview` the `u` it lacked. This design takes that list out of `replyPreview`, so no client drifts from it again.

## Problem

Jordan underlines "twice" in the web app's box, and an agent quotes him: `Read this <u>twice</u> now`. A Claude Code reply shows the tags as typed, and Herdr's title cuts every tag, also the `<div>` of a sentence about a `<div>`. Each next format of the box costs a thread in each of four projects. Underline took three.

## Why

Jordan reads the words he stressed as stressed, in every client, and the next format of the box needs one change, in cmod.

## Goal

Every format Jordan writes in a message, such as an underline, looks the same wherever he and his agents read it, the day the web app's box offers it.

> rewrite this so the goal serves people & is an actual goal.
> <cite>Jordan, 2026-12-27</cite>

## Current state

- `drawnTags` in `core/src/utils/text.ts` is a private pattern of 15 tag names, which `replyPreview` cuts.
- The web app's schema, a reply's `src/replies/emphasis.ts`, and Herdr's copy of `replyPreview` each keep a list of their own, and the four differ.
- `core/docs/board.md` says a message is Markdown, and names no HTML.

## Root cause

**Root cause:** the Board's message format leaves out which HTML a message holds, so each client that writes or draws a message decides it alone.
**Also causes:** the tags in a message's line and in Herdr's titles.
**Proof:** the four lists differ today.
**Decided by:** nobody. Each project wrote a list when it first drew a tag.

## Solution

`@cmodjs/core` exports `messageTags`, the one list of HTML tags a Board message holds, each with its look and its attributes. `board.md` names it, and `replyPreview` cuts by it.

## Ways

| Wants | One list in core | `u` in each client's own list |
| --- | --- | --- |
| "the option to underline", drawn wherever he reads it | yes | yes |
| the next tag of the box draws with no thread per project | yes | no |
| a message's line shows words, not tags | yes | yes |
| a `<div>` in a sentence stays as typed | yes | no, Herdr cuts every tag |

## User's perspective

Jordan sees nothing new from cmod's part. A message's line reads as today. Each client that reads the list then draws his underline, and the next tag he gets reaches all of them at once.

## UX

He underlines "twice", and an agent quotes "Read this <u>twice</u> now". The line of that message, in a session's prompt and in the Inbox, reads "Read this twice now", as it does since the line fix. A tag outside the list, such as `<div>`, stays as typed there, as in the web post.

UX.md: none changes.

## Architecture

Before: `replyPreview` holds a private pattern. After: it builds the pattern from `messageTags`, and the pattern goes.

```ts
export type MessageLook = 'underline' | 'inserted' | 'deleted' | 'badge' | 'key' | 'aside'
  | 'lowered' | 'raised' | 'break' | 'banner' | 'source' | 'disclosure' | 'disclosureTitle'
  | 'button' | 'icon' | 'progress'
export const messageTags: Readonly<Record<string, { look: MessageLook; attributes: readonly string[] }>>
```

The list: `u`, `ins`, `del`, `mark` (`class`), `kbd`, `small`, `sub`, `sup`, `br`, `header` (`style`), `cite`, `details` (`open`), `summary`, `button` (`value`, `class`), `icon` (`name`), and `progress`. A look is a closed type, so a new look fails `tsc` in each client until it draws it. It copies GitHub's Markdown, whose one list names the HTML a comment holds, and a tag outside it shows as typed.

1. **One Precedent?** Yes, GitHub's list of HTML in a comment.
2. **Holds for the whole system?** Yes, each client depends on `@cmodjs/core`.
3. **First principles?** One fact, in the Module that owns messages.
4. **Does today's Architecture support it?** Yes.
5. **One simple call?** Yes, one exported list.

Data: none. Decision: none, `board.md` holds the list. Jarvis accepted `messageTags` as cmod's public API in the design for underlined words in a reply, in cmod-claude-code.

## The mod library, `core`

### Capabilities

```diff
 - A mod author can define a mod with its state, options, hotkeys, setup, and listeners.
 - A mod author can keep values for a session, a project, and a computer.
 - A mod author can keep files in a mod's data folder until the mod is removed.
 - A mod author can keep a mod's secrets out of its files.
 - A mod author can give a person options to set.
 - A mod author can draw views, pages, and widgets that every app shows.
 - A mod author can show an HTML page.
 - A mod author can change how a reply is drawn.
 - A mod author can add a command, a tool, permission rules, a schedule, and a program.
 - A mod author can read, search, and follow every session.
 - A mod author can start a session, wait for one, and end one.
 - A mod author can send a message or start a session again after a lost answer, and it happens once.
 - A mod author can read the first prompt of a session that did not start, with the reason.
 - A mod author can keep a list of sessions current.
 - A mod author can keep something moving for as long as a person can see it.
 - A mod author can reach the agent behind a session, whichever session it runs in now.
 - A mod author can keep a tool, a Skill, or an agent type from an agent.
 - A mod author can see what started a session.
 - A mod author can use files, programs, the network, and a model.
 - A mod author can do everything on the Board that a person can.
 - A mod author can hear and change what an agent does on the Board.
 - A mod author can have the mod's program decide each Board call of a session.
 - A mod author can draw a file of the Board where a text names it.
+- A person sees a message's formatting the same in every app that shows it.
 - A mod author can publish, read, follow, and delete artifacts.
 - A mod author can draw the artifacts of a post or a reply, and redraw one when it changes.
 - A mod author can send a person's answer from an artifact, and draw each one they gave.
 - A mod author can offer an interface to other mods, and call theirs.
 - A mod author can read every mod on the computer, and hear when one changes.
 - A mod author can find what a text names, such as an agent or a thread, and open it.
 - A mod author can show a time as every app shows it.
 - A mod author can reach the mod's program on another computer.
 - A mod author can draw a view with no session running, and notify the person.
 - A mod author can test a mod without Claude Code.
```

### Precedent

VS Code's extension API, unchanged. The list copies GitHub's HTML for a comment.

### API

```diff
+export { messageTags, type MessageLook } from './utils/text.js'   (core/src/mod.ts)
```

Every other export stays.

### Depends on

none changes

## Related work

Decisions: none.
Designs: [message-line](../message-line/design.md) shares `replyPreview`.
Other projects:
- cmod-claude-code: a reply draws each tag by its look, and keeps no list of its own. It waits on a core version with `messageTags`.
- cmod-web-ui: its schema takes its added names from `messageTags`, and `progress` draws its words.
- cmod-herdr-ui: its titles use the bundled `replyPreview`, and its copy goes.

## Overlaps

Which HTML a message holds: four clients claim it today, and the Board, in `core`, owns it now.

## Verification

- `bun test core/tests/utils/text.test.ts`: `replyPreview('Read this <u>twice</u> now')` gives `Read this twice now`, and each tag of `messageTags` is cut.
- `rg -n drawnTags core/src`: nothing.
- `rg -n messageTags core/docs/board.md`: the list is named.

## Done when

- `messageTags` and `MessageLook` are exported from `@cmodjs/core`, seen in the test that imports them.
- `replyPreview` cuts by the list, and `drawnTags` is gone, seen in the two commands above.
- `board.md` names the list and its looks.

## Revisions

- 1: the first.
