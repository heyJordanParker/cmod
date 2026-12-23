# One bad folder never empties the list of sessions

## Problem

`cmod sessions list --every-project` and `cmod workspace` print no session on Jordan's Mac since 12:52 UTC on 12-23. They end on "ENOTDIR: not a directory, stat
'/private/tmp/dl/AGENTS.md'". Sources: #th_ea6ufj6dd5b3, #th_qw22e6z3o7yg.

A session once worked in `/private/tmp/dl`, and that path is a text file today. The list reads the roles of each session's folder. `fileAt` in `cli/src/agents.ts` calls
`statSync` with `throwIfNoEntry: false`, which answers nothing for a missing file and still throws when a part of the path is a file.

## The cmod program, `cli`

### Capabilities

none

### Precedent

`isMissing` in `core/src/utils/paths.ts`, which already counts both as missing.

### API changes

none

### Depends on

none

## Overlaps

- #th_k6wue2k5qbtp changes the same file, for its speed. This goes first.

## UX changes

none

## Architecture

1. **One Precedent?** `isMissing`.
2. **Does it hold?** Yes. `entriesOf`, two functions below, treats a file in place of a folder as empty.
3. **From first principles:** a folder that is gone has no roles, whatever stands there now.
4. **Does today's Architecture support it?** Yes.

- **`fileAt` answers nothing when `isMissing` says so,** and any other error still shows.

## Verification

- A test: one of three sessions has a folder that became a file. The list prints all three.
- On Jordan's Mac, with a build of `main`: `cmod sessions list --every-project` prints his sessions while `/private/tmp/dl` is a file.

## Done when

Both pass.
