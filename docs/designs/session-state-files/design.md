# Each session's values live in that session's own file

## Problem

Every session start on Jordan's Mac burns 13 seconds of processor time in cmod alone, and more in each other mod.
Jordan and every agent pay it on each of about 340 starts a day, with a load of 80 to 260 on 12 cores.

A mod's `state.session` values go to Claude Code's `$.store`. That is one JSON file per plugin, and each `get`, `set`,
and `keys` reads and parses the whole file. Three faults follow from it:

- **A start reads the file once per known session.** `forgetEndedSessions` in `core/src/runtime/state.ts` asks for
  each session's transcript path. cmod's file holds 3,060 sessions in 2.1 MB, and one read costs 3.6 ms.
- **A write in one session rewrites every session's values.** cmod-claude-code's 2.9 MB file was written 45 times
  in 12 seconds, mostly for the titles of one session.
- **The file is close to its limit.** Claude Code refuses a store over 4 MiB. cmod's file grew from 1.2 MB to 2.1 MB
  between 19:26 and 22:50 on 12-22, and at the limit every mod value is refused.

Measured side by side on the installed 33.12.1, with a copy of the full file, processor time after 110 seconds:

```text
the plugin as released                       17.7 s, still growing
the same plugin without the cleanup           4.6 s, flat since 50 s
```

Source: #th_xgqydsaojyaz and #th_qjjiuezhzal2.

> make sure that your entire app is F*CKING FAST
> <cite>Jordan, 12-22</cite>

## The mod library, `core`

### Capabilities

none. "A mod author can keep values per session, project, and computer (`mod.state`)" stays as it is.

### Precedent

VS Code, which `mod.state` already copies. `globalState` is one shared storage, and each workspace's `workspaceState` is
its own storage under `workspaceStorage/<workspace id>/`, so one workspace never reads another's.

```text
globalState                             -> state.global and state.project, in $.store as today
workspaceStorage/<workspace id>/        -> data/<mod>/sessions/<session id>.json, for state.session
UnusedWorkspaceStorageDataCleaner,      -> cmod serve, once per computer, deletes the files of
  in the one shared process                sessions that are gone
```

- Deviation: `state.project` stays in `$.store` <- a mod keeps at most a few projects, so it adds no size

### API changes

none for a mod author. Behind it, `HarnessSession.fs` gains `remove`.

### Depends on

Claude Code's `$.fs`, as `data/cmod/listeners/<session id>.json` already does.

## The cmod program, `cli`

### Capabilities

none

### Precedent

VS Code's shared process, as `cli/Module.md` says. Its cleaner runs once, 30 seconds after the start.

- Deviation: it runs again every day <- `cmod serve` runs for weeks, and VS Code restarts

### API changes

none

### Depends on

`sessionStatePath` in `core/src/records.ts`, the one place that names the file.

## Overlaps

Which sessions are gone was each mod's work in each session. It is now `cmod serve`'s alone.

## UX changes

none

## Architecture

1. **One system Precedent?** VS Code, whole. The one shape that is ours is the daily repeat.
2. **Does it still hold for the Module?** Yes, and better: today's session values are the one part that did not follow it.
3. **From first principles:** a session's values are written by that session, read by that session, and end with it. So they
   are one file, and nothing else reads it. The transcript path stands in the file once.
4. **Does today's Architecture support it?** No. One file for every session is the fault, so this moves the values.
   A cheaper cleanup alone would leave the rewrites and the 4 MiB limit.

```text
<store>/data/<mod>/sessions/<session id>.json     { "transcript": "<path>", "values": { "titles": {} } }
```

- **A start** reads its own file, once. No start looks at another session.
- **A write** writes that file alone, in the order the values were set, through a second file and `$.fs.rename`, so a crash
  leaves the old one whole.
- **A fork** reads its parent's file and writes its own.
- **The other values under a session key move into the same file:** the draft, `commandReplies`, `hidingReload`, and the tip.
  To find the parent of a `/branch`, cmod reads the files newest first and stops at the one that holds the tip.
- **`cmod serve`** reads each file 30 seconds after its start and then daily. It deletes one whose transcript is gone and
  whose file has not changed for a day.

**The values of today move, and none is lost:**

- A session that finds its own keys in `$.store` moves them into its file and deletes them. A key there always wins over the
  file, because only a session on an older version wrote it.
- Each start also moves at most 25 other sessions: it writes the file if the transcript exists, and deletes the keys. It
  leaves a session whose transcript changed in the last day, because that one may still run on an older version.
  At 340 starts a day, cmod's 3,060 are moved in a day.

**Deleted:** `forgetEndedSessions`, the `$transcripts` keys, the `cmod.tips.<tip>.sessions.<id>` keys, and the wait
for the store's lock on every session value.

## Verification

- `bun test core/tests/runtime/lifecycle.test.ts core/tests/mod.test.ts`: a start with 3,000 kept sessions makes the same
  number of store and file calls as a start with 3. It fails today.
- The same files: a value of an older version is read, moved, and deleted. A crash between the two writes keeps the old value.
  A fork gets its parent's values, and a write in one session changes no other file.
- `bun test cli/tests/serve.test.ts`: the file of a session whose transcript is gone is deleted, and one that changed today stays.
- The probe of #th_qjjiuezhzal2 on the installed release, five starts with the full store.

## Done when

- A start with cmod installed uses under 5 seconds of processor time in each of five runs, on Jordan's Mac with its real store.
- No other session's values are read or written by a start or by a set value.
- cmod's file under `~/.claude/plugins/store` is under 200 KB one day after the release.
- A session open before the update still has its values after its reload.

## Revisions

1. The first version.
