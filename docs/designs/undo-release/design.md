# A release that breaks a computer is undone with one command, within a minute

## Request

none from Jordan. The outage of 12-24 brought it: cmod 33.22.0 stopped the Board and every session list on his Mac for 21 minutes.

## Related requests

> make sure that your entire app is F*CKING FAST

A computer that waits for a new build is as slow as cmod gets.

## Problem

Jordan's agents all stop when `cmod serve` does. When a release breaks it, the older version has to come back at once. Each release thread names `cmod install cmod@<older version>` for that, and it failed on 12-24. The Mac stood still for 7 more minutes, until a fixed build was made and copied by hand.

No release was ever tried on a day of real mail either. The whole test suite, devbox, and the Mac Studio all passed 33.22.0, because none of them holds that much.

### Cause

**The newest version on the computer always runs, and nothing can say otherwise.** The launcher `cli/bin/cmod` starts the highest version in the cmod store, and `cmod serve` ends itself when it finds a higher one.

- `cmod install cmod@<older version>` never reaches the program. It swaps the cmod plugin in Claude Code, which refuses, because other mods need that plugin.
- Moving the newer version's folder away does not help. The newer plugin's next start downloads it again.
- The older version's file is gone, because each update turns it into a pointer to the newer one.

With it taken away: in a throwaway store with 34.0.0 and 34.0.1, a launcher that reads a held version ran 34.0.0, also when the plugin of 34.0.1 started it.
With it back: without the held version the same store ran 34.0.1. With 34.0.1 moved away, its plugin went to download it again.

## Why

An outage lasts as long as its undo. With one that works, a bad release costs a minute, and the fix is built without anyone waiting.

## Goal

none

## Current state

The newest version runs. An older one comes back only when somebody builds a new release from it.

## Solution

`cmod install cmod@<older version>` downloads that version's program and holds the computer on it. It stays until `cmod update cmod`. `/release` also tries each new version on a sealed copy of this Mac's mail and Board before the push.

## User's perspective

- An agent, or Jordan, undoes a release with the command the release thread names.
- The held version stays through new sessions and plugin updates, so nothing brings the broken one back.
- `cmod update cmod` ends the hold and runs the newest version, as it does today.
- The undo covers the program, which runs the Board, the sessions, and the messages. The cmod plugin in each session stays on its version, because other mods need it.

## UX

1. 34.1.0 stops the Board.
2. An agent runs `cmod install cmod@34.0.1`. It prints `cmod 34.0.1 runs on this computer until cmod update cmod.`
3. The Board answers again within the minute.
4. 34.1.1 fixes the fault. `cmod update cmod` installs it and ends the hold.

A version from before this design ends itself when it sees a newer one, so the command refuses it and names the oldest version it can go back to. It also refuses a version that can't read the conversation index the newer one wrote, and names both versions.

No `UX.md` changes.

## Architecture

```text
cmod install cmod@34.0.1
└── the cmod store, bin/cmod/
    ├── 34.0.1/cmod    downloaded, and checked against SHA256SUMS
    ├── 34.1.0/cmod    stays, so its plugin downloads nothing
    └── held           + one line, 34.0.1
        ├── cli/bin/cmod         + starts the held version, else the newest
        ├── readCmodVersion      + answers the held version, else the newest
        └── cmod serve           ~ ends when the version to run is not its own
cmod update cmod
└── deletes held, then updates as today
```

1. **One Precedent?** Yes, VS Code, which cmod follows. Its Install Another Version puts an extension on an older version, and an extension's Auto Update can be off, so it stays there.
2. **Do the Modules' Precedents still hold?** Yes.
3. **First principles:** one fact is missing today, the version a person chose. It is stored once, in `held`. The version to run is worked out from it and the folders.
4. **Does today's code support it?** Yes. The launcher and `readCmodVersion` are the only two places that pick a version, and both change.
5. **One call for each action?** Yes. `install` with a version holds, and `update` lets go.

**What it costs:** the launcher reads one more small file at each start. The undo waits for one download of 99 MB.

**Data an older version meets:** `mail.sqlite` gained columns only in 33.15.0 and 33.17.0 of the last 22 releases, and an older version opens it as it is. The conversation index did not change in any of them. An older version refuses a newer index, so the command compares the two before it holds.

**Files that change with it:**

- An update turns every older version's file into a pointer to the newest. It skips the held one.
- `keepVersions` in `cli/src/program.ts` keeps the held version's folder.
- `cmod watch` and `cmod program` end for a different version, as `cmod serve` does.

### The trial in `/release`

`.claude/skills/release/trial.ts` runs the new program and the last release, each in a home of its own:

- **A sealed copy.** It copies `mail.sqlite` and `cmod.sqlite` with SQLite's own backup, marks each session ended and each waiting message withdrawn, and puts stand-ins for `claude`, `hc`, and `ssh` on the PATH. So it starts no session and reaches no computer. This Mac's mail holds 1,112 sessions with no end, and an unsealed copy would open them.
- **Four measures:** the start, a session list, a Board read, and a Board read right after the busiest agent's turn ends.
- **It fails** when an answer fails, or takes over 1 s and more than twice the last release's time in the same run. The second half keeps a busy Mac from stopping a good release.

I ran it by hand on 12-24, on this Mac's mail with 74,000 messages:

| A Board read after the busiest agent's turn | 34.0.0 | 33.22.0, the broken one |
| --- | --- | --- |
| first turn starts | 829 ms | no answer in 30 s |
| first turn ends | 773 ms | 26,560 ms |

Neither run started a session. Both took 27 to 30 s to start in the copy, because the copy has no conversation index yet, so the trial copies `history.sqlite` too and the builder measures the start again.

### Decision

none

## The cmod program, `cli`

### Capabilities

none. The line "A person can install, update, and remove a plugin." already promises this, and `cmod install --help` names `<name>@<version>`. For cmod itself it never worked.

### Precedent

VS Code's extension manager, as its Module.md says. One deviation: the hold covers the program and leaves the plugin, because Claude Code refuses to swap a plugin other plugins need.

### API

```diff
~ cmod install cmod@<version>    holds the program on that version. It failed before
~ cmod update cmod               also ends a hold
~ cmod --version                 prints the version that runs, held or newest
```

`cmod install <mod>@<version>` of every other mod stays as it is.

### Depends on

`@cmodjs/core`, as today.

## The mod library, `core`

### Capabilities

none

### Precedent

VS Code's extension API, unchanged.

### API

none. `readCmodVersion` in `core/src/records.ts` is internal, and answers the held version.

### Depends on

none

## Related work

[restart-gap](/Users/jordan/Developer/cmod/docs/designs/restart-gap/design.md) keeps the Board answering while `cmod serve` changes its version. An undo is such a change, so it uses the same path.

## Overlaps

none

## Plan

1. `held`, read by the launcher and by `readCmodVersion`, and each check for a newer version becomes one for a different version.
2. `cmod install cmod@<version>` and `cmod update cmod`.
3. The trial, and its step in `/release` before the push. The undo line of each release names a version that holds.

## Verification

- `bun run --cwd cli test tests/install.test.ts`: with 34.0.1 held and a newer version in the store, the launcher, a plugin's bootstrap, and `cmod serve` all run 34.0.1. After `cmod update cmod` the newest runs. This fails today.
- The same file: a version that can't hold, and one with an older index, are refused by name, and nothing changes.
- `bun .claude/skills/release/trial.ts 33.22.0 33.21.1` exits 1, and `bun .claude/skills/release/trial.ts 34.0.0 33.22.1` exits 0.

## Done when

- On a Mac with cmod-herdr-ui and cmod-web-ui installed, `cmod install cmod@<older version>` has the Board answering on the older version within a minute, and an hour later it still runs. `cmod --version` shows it.
- `/release` stops before the push when the trial fails.

## Revisions

1. The first.
