# cmod serve looks up a role and a transcript once

## Problem

Jordan's Mac has no processor left, and `cmod serve` is among its busiest programs. Source: #th_xgqydsaojyaz.

> make sure that your entire app is F*CKING FAST

I profiled `cmod serve` 33.16.0 on his Mac for 2 minutes from 13:51 UTC on 12-23, with about 50 sessions open. **Two lookups take 44% of the time of its main thread,**
and they give the same answer nearly every time:

| Lookup | Share | What it does each time |
| --- | --- | --- |
| The roles and agents a session list shows, `catalogFor` in `cli/src/agents.ts` | 24% | reads every registered role from `mail.sqlite` and parses it, and reads one file of each installed mod, once for each project folder in the list |
| Whether a session has a transcript, `hasTranscript` in `cli/src/history.ts` | 20% | looks for `<session>.jsonl` in each of the 672 folders of `~/.claude/projects`, until one has it |

The second one is worst for a session that has no transcript, such as a deleted one that wrote on the Board: it looks in all 672. The Board asks for the title of
every author again each time it is shown.

## The cmod program, `cli`

### Capabilities

none

### Precedent

VS Code, as `cli/Module.md` says. Its `CachedExtensionScanner` keeps the list of extensions it scanned and answers from it, and scans again when the folder changed.

### API changes

none

### Depends on

none

## Overlaps

- #th_xgqydsaojyaz is the whole goal: under 5% of a core and under 300 MB. This is its largest part that is not a call from a session.
- #th_nzbbhhbyzizi halves the calls that ask for a program's address. It touches neither lookup.
- #th_tjel3u2ojqvt moves the reading of Claude Code's files into cmod-claude-code. The answer of the second lookup moves with it. The first stays in cmod.

## UX changes

none

## Architecture

1. **One Precedent?** VS Code.
2. **Does it hold for the Module?** Yes. `cmod serve` is its shared process.
3. **From first principles:** a lookup whose answer changes a few times a day runs when the answer changes, and not when somebody asks.
4. **Does today's Architecture support it?** Yes. `cmod serve` already hears each change that matters here.

- **The registered roles stay in memory.** `cmod serve` is the only writer of the `registered` table, so its two writes replace the list it holds.
- **The settings each mod declares stay in memory.** `cmod serve` already watches the folder of install records, and that watch drops the list.
- **A role or agent file is still checked by its time and size on each read,** as `fileAt` does today, so an edit shows at once.
- **The folder of a transcript stays in memory.** Once found, it is checked with one look at that path. A session that has none is looked up again only after the
  files watch, which already lists `~/.claude/projects`, sees a new transcript or folder.
- **`hasTranscript`, `sessionFolder`, and `readOpenings` ask that one place.** No caller changes.

**What is stored:** nothing on disk. All of it is read again when `cmod serve` starts.

## Verification

- A test: 100 lists of sessions in 10 folders read the `registered` table once, and once more after a mod registers a role.
- A test: a mod installed while `cmod serve` runs shows its setting in the next list.
- A test: 100 titles of a session with no transcript list the projects folder once. A transcript written after that is found by the next ask.
- A test: a transcript that moves to another folder is found there.
- On Jordan's Mac after the release: the same 2-minute profile, posted next to this one.

## Done when

The tests pass, and in the profile after the release the two lookups together take under 4% of the main thread.

## Revisions

1. Two lookups answer from memory, and look again when their source changed.
