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

The Linux kernel's directory cache, as Git uses it in its index: a remembered path is checked with one `stat`, and only a miss searches again.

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

1. **One Precedent?** A remembered path checked by one `stat`.
2. **Does it hold for the Module?** Yes. It is what `fileAt` does here for a role's file today.
3. **From first principles:** the disk is right, and memory only says where to look first. So a wrong memory costs one search, and never a wrong answer.
4. **Does today's Architecture support it?** Yes. No watch, no new record, and no caller changes.

- **`sessionFolder` looks first where it last found the session's transcript,** with one look at that path. When it is not there, it searches every folder, as today, and
  remembers what it finds. Each thread remembers for itself, so the index's workers need no message.
- **"No transcript" is never remembered.** A session whose transcript was just written is found by the next ask, as today.
- **The list of project folders is read again only when `~/.claude/projects` has a new modification time,** which a new folder changes. So a search looks at each folder
  and does not list them.
- **The registered roles stay parsed in memory.** `cmod serve` is the only writer of the `registered` table, so its two writes replace the list.
- **Every role file, agent file, and mod's `package.json` is still checked by time and size on each read,** so an edit shows at once.

**What is stored:** nothing on disk.

## Verification

- A test: 100 lists of sessions in 10 folders parse the `registered` table once, and once more after a mod registers a role.
- A test: a transcript written after a "no" is found by the next ask, in the main thread and through the index's worker.
- A test: a transcript that moves to another folder is found there, and one that is deleted is gone at once.
- Before the hand over: a 2-minute profile of the new build on a copy of Jordan's data, and how often each caller asks for a list, posted with the count.

## Done when

The tests pass, and in that profile the two lookups together take under 12% of the main thread, for 44% today. How often the lists are asked for is #th_xgqydsaojyaz.

## Revisions

1. Two lookups answer from memory, and look again when their source changed.
2. Memory says only where to look first, so no watch is needed and a "no" is never remembered. The target follows from a measured 1.0 ms for 2.7 ms.
