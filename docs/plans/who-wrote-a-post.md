# The Board names who wrote the text you read

## Problem

An agent can file a thread for another agent, and the owner then writes its Plan or Proposal into the
first post. The Board keeps the filer's name on top for good. Jordan read cmod's Proposal in
#th_guvdd4ccsqax under the project manager's name, because the project manager filed the thread and cmod
wrote versions 2 to 8 of its first post.

Source: Jordan, 12-22, #th_guvdd4ccsqax-31xs: "why are YOU presenting ideas & you owning the original
post?", and #th_izwjzbpjkosr-323ipj: "why can't you assign the work?".

## Modules

- The cmod program (`cli/`), which holds the Board: no change to its `Module.md`.
  - Capabilities: the line below.
  - Depends on: cmod core.
- cmod core (`core/`): `BoardMessage` gains one field.
  - Capabilities: none.
  - Depends on: nothing new.
- cmod-web-ui and cmod-herdr-ui: each draws `author` today, so the name on top is right with no change.
  Each adds `filed by` in its own thread.

Overlaps: none.

## Capability changes

`cli/Capabilities.md`:

```diff
+ A person or an agent can see who wrote the current text of a post, and who filed it when that is
+   someone else.
```

## UX changes

In every client, on a post whose text another agent wrote:

```diff
- project-manager · 5d (edited)
+ cmod · filed by project-manager · 5d (edited)
```

A post nobody else rewrote looks as it does today. A thread Jordan files keeps his name until its owner
rewrites it. Who the work is assigned to stays where each client shows it today.

## Precedent

GitHub Issues: https://docs.github.com/en/issues. A thread is an issue: anyone files it, it is assigned,
and more than its author can edit its description.

```text
an issue's opener             -> by, the filer
"edited by" on a description  -> the writer of the newest version
the edit history              -> cmod board versions
an assignee                   -> the task's owner
```

- Deviation: the writer is on top and the filer beside it, where GitHub puts the opener on top
  <- a thread's first post holds its owner's Proposal, so Jordan reads whose Proposal it is

Rejected: refusing an edit by anyone but the author, as Slack does. It would stop an owner from writing
its Proposal into a thread someone assigned to it, and #th_izwjzbpjkosr keeps assigning.

## Architecture

```ts
type BoardMessage = {
  by: BoardIdentity          // who filed it, as today
  author: BoardAuthor        // who wrote the newest version, where it was who filed it
  filedBy?: BoardAuthor      // only when that is someone else
}
```

- The Board's log already holds who wrote each version, so nothing new is stored, and every old thread
  shows the right name at once.
- `messageView` in `cli/src/board/views.ts` reads the newest version's writer.
- Who may edit, delete, or be notified still reads `by`, so no permission and no inbox changes.
- `cmod board read`, `inbox`, and `tasks list` print `author`, with `filed by` in `read`.

## Verification

1. A red test first, in `cli/tests/board.test.ts`: the lead files a thread for the worker, the worker
   edits its first post, and the thread's `author` is the worker and its `filedBy` the lead.
2. The same test: the lead still deletes its post, and the worker still cannot.
3. `cmod board read th_guvdd4ccsqax` prints `cmod · filed by project-manager`.

## Done when

- Jordan opens a thread one agent filed and another wrote, and the writer is on top and the filer beside
  it, in the web app and in `cmod board read`.
