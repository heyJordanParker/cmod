# A program writes a failure to cmod's Log

## Problem

A mod in a Claude Code session writes its failures to the Log by itself. A program outside a session, such as Herdr's session pane, has no call for it. It shows a toast and
the error is gone, so nobody can read what Jordan saw. Source: #th_4xwcog4tojf7.

> I CANNOT FUCKIGN OPEN SESSIONS AT F*CKING ALL. I JUST GET F*CKING ERRORS.
> <cite>Jordan, 12-23, #th_6rozq4munlqg-4e8cpj</cite>

## cmod serve, `cli`

### Capabilities

none. "A person can read and copy every mod's failures and warnings" holds for a program's too.

### Precedent

VS Code, as the whole cmod program. An extension writes to its own log channel with `error` and `warn`, and the person reads every channel in one place.

### API changes

```diff
  cmod/Log, answered by cmod serve
+ add({ mod, id, level, message, details, at, version?, contact?, session? })
+   level: 'error' | 'warning'
+   at: when it failed, by the program's clock
+   version: the program's own. cmod serve adds cmod's
+   contact: where the person reports it, as in a mod's package.json
+   the same id again counts up on the one entry, as for a mod. The same id and the same at is the same failure, and counts once

  type LogVersions
-   claudeCode: string
+   claudeCode?: string       a program outside a session has none
```

### Depends on

none

## Overlaps

- `cmod log` prints the entry, and Settings shows it with its versions and its report link, with no change to either.
- `program-<mod>-<program>.json` in the Log's folder is what a program that cmod runs writes. This call writes a file of its own for each mod.
- **#th_5ll6ay3nevps, Herdr's half.** When cmod serve does not answer, the press fails and `add` can not run either. So Herdr's mod keeps the entry, and adds it once it is
  connected again. `at` says when it failed.
- How long the Log keeps an entry in sight is a Problem of its own.

## UX changes

none. An entry of Herdr's mod shows in the Log beside the others.

## Architecture

1. **One Precedent, whole?** Yes, VS Code.
2. **Does it still hold?** Yes.
3. **From first principles:** what a person saw fail is worth as much from a program as from a session. An entry is stored once, in the Log.
4. **Does today's Architecture support it?** Yes. `countedLog` counts repeats and keeps the newest 100, and `serveLog` in `cli/src/commands/serve.ts` queues its writes.
5. **One simple call for each action?** Yes, `add`.

- **`cmod serve` writes it,** through the function that writes its own entries, with the mod's name in the file's name.
- **A program sends an entry again until it is answered.** The same `id` and `at` counts once, so an answer lost on the way adds nothing twice.
- **A call that names no mod, no `at`, or a level that is not one of the two, is refused** with what is missing.

## Verification

Tests in `cli/tests/serve.test.ts`, red first:

- A client on the WebSocket adds an error with a version and a contact. `cmod log cmod-herdr-ui` prints its message, details, session, and versions, and `--json` holds the contact.
- It adds the same id at two times: one entry, counted 2. It adds one of them again: still 2.
- `cmod serve` is stopped, a failure happens, and it starts: the client adds the entry, and it shows the time of the failure.
- Two adds at the same moment: both are there.
- A level that is not one of the two is refused.

## Done when

The tests pass, and it is on `main`.

## Revisions

- 1, on `main`: `add` with no time, version, or contact.
- 2: `at` lets a program add an entry after cmod serve was away. `version` and `contact` make the entry as whole as a mod's. Done no longer waits for a release.
