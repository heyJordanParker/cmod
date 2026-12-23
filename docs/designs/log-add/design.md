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
+ add({ mod, id, level, message, details, session? })
+   level: 'error' | 'warning'
+   the same id again counts up on the one entry, as for a mod
```

### Depends on

none

## Overlaps

- `cmod log` prints the entry, and Settings shows it, with no change to either.
- `program-<mod>-<program>.json` in the Log's folder is what a program's holder writes. This call writes a file of its own for each mod.

## UX changes

none. An entry of Herdr's mod shows in the Log beside the others.

## Architecture

1. **One Precedent?** VS Code.
2. **Does it hold?** Yes.
3. **From first principles:** what a person saw fail is worth as much from a program as from a session.
4. **Does today's Architecture support it?** Yes. `countedLog` counts repeats and keeps the newest 100, and `serveLog` in `cli/src/commands/serve.ts` queues its writes.

- **`cmod serve` writes it,** through the function that writes its own entries, with the mod's name in the file's name.
- **The time is cmod serve's,** so entries of two programs sort.
- **A call that names no mod, or a level that is not one of the two, is refused** with what is missing.

## Verification

Tests in `cli/tests/serve.test.ts`, red first:

- A client on the WebSocket adds an error. `cmod log cmod-herdr-ui` prints its message, details, and session.
- It adds the same id twice: one entry, counted 2.
- Two adds at the same moment: both are there.
- A level that is not one of the two is refused.

## Done when

The tests pass, and it is in a release.
