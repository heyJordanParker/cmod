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

none for a mod author. Behind it, `HarnessSession.fs` gains `rename`.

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

**The values of today are read where they are, and move a few sessions at a time.** The file always wins. The old keys are only a
fallback, and the new version never writes one.

```text
who writes      the file:      its own session, alone. cmod serve deletes it once the transcript is gone.
                               One that does not run gets its file from the start that moves it.
                the old keys:  a session still on an older version, its own alone, and only while it has no file.
who reads       the file:      its own session, a fork of it, and the search for a tip.
                the old keys:  the same three, only when that session has no file.
```

- **A session with no file** reads its old keys, writes its file, and then deletes those keys. A stop before the file leaves the
  old keys in use. A stop after it leaves keys that nobody reads, because the file wins.
- **A fork, and a `/branch`, of a session on an older version** finds the parent by its old tip key and copies its old values.
- **Each start moves five old sessions, oldest first.** It writes the file of one that has none, and then deletes its keys. It asks
  `cmod serve` which sessions run and passes those over, because one on an older version would write its keys again. A session
  that does not run can only start on the new version. Five sessions are about 13 deletes of 12 ms, so 0.2 s a start, and
  cmod's 3,134 are gone after about two days. Jordan keeps every transcript, so waiting for them to end would free nothing.
- **Two starts that move the same session** write the same values and delete the same keys. One that began to run meanwhile
  has read the keys or the file, which hold the same.
- **A store at 4 MiB** still answers reads and deletes, so a session that starts on the new version keeps its values and makes
  the store smaller. Nothing the new version keeps for a session can be refused there.

**Each mod gets this with its own release, because each carries its own copy of the library.** On the day of the cmod release,
I file one task for each mod with a store over 200 KB: cmod-claude-code, totalrecall, oneclaude, claude-modes, and claude-roles.

**The two files near their limit before that.** At the pace of 21:16Z to 21:28Z, cmod-claude-code's reaches 4 MiB near 23:45Z and
cmod's near 01:00Z. 2.5 MB of the first are thread titles, which the Board can answer again. So cmod-claude-code keeps them in
memory and deletes the kept ones in a release of its own tonight, without waiting for this. cmod's release is due before 01:00Z.

**Deleted:** `forgetEndedSessions`, every write of a `$transcripts` and a `cmod.tips.<tip>.sessions.<id>` key, and the wait
for the store's lock on every session value. The 386 `cmod:task-answered:<id>` keys stay: 22 KB that no code writes or reads.

## Verification

- `bun test core/tests/runtime/lifecycle.test.ts core/tests/mod.test.ts`: a start with 3,000 kept sessions makes the same
  number of store and file calls as a start with 3. It fails today.
- The same files: a session with old keys and no file keeps its values. With both, the file wins, also after a stop between the
  file and the deletes. A fork of a parent with only old keys gets its values. A write in one session changes no other file.
- The same files, with a store that refuses every `set`: a session's value is kept.
- `bun test cli/tests/serve.test.ts`: the file of a session whose transcript is gone is deleted, and one that changed today stays.
- **Before the release,** the built plugin and the installed one start side by side on a copy of the full store, five times, as the
  17.7 s and the 4.6 s were measured. The release waits until each of the five is under 5 seconds.

## Done when

- A start with cmod alone uses under 5 seconds of processor time in each of five runs, on Jordan's Mac with a copy of its real store, before the release.
- A start with every mod on does the same, once the mods above are released. #th_qjjiuezhzal2 stays open until then.
- No other session's values are read or written by a start or by a set value.
- A session on the new version writes no session value to `~/.claude/plugins/store`.
- A session open before the update still has its values after its reload.

## Revisions

1. The first version.
2. No bulk move: the file wins, old keys are read only without one, and each mod's own release is named.
3. Five old sessions move at each start, the fullest store gets its own release tonight, and the 5 s are proven before the release.
