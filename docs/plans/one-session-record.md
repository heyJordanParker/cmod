# A session is one record, changed one way

## Problem

Jordan force quit cmod on 12-22 at #time:2026-12-22T11:36Z, because the Mac stalled. His sessions
died with it, came back in new terminals, and some lost their parent, their settings, or their turn.
He asked for this review on 12-16, in #th_kafibgdt4q6h, and it stayed in the backlog.

No session has a state in cmod today. cmod infers it, each time, from what it finds in ten places:

```text
mail.sqlite    sessions, launches, started, starts, choices, defined_agents, agent_sessions
cmod.sqlite    the sessions database: device and agent type
transcript     the cmod_session_metadata row, and the model, effort, and title rows
memory         running, known, registrations, stopping, rolls, pendingRelease, carriedLabels
```

Each failure of today is two of those places disagreeing:

- **A cut turn stayed cut.** 17 of 23 reopened sessions were opened by their pane before `cmod serve`
  restored them, and only the restore continued a turn.
- **A parent and metadata were lost.** They lived in the first process's environment until the plugin
  wrote them into the transcript. That process ended first.
- **Every session died with cmod.** Claude Code runs as a child of `cmod sessions run`.
- **Everything waited.** One minute held 1,173 `getSession` calls: 148 s of waiting for 5.7 s of work.
  Each read of a session asks the transcript index again, because no record answers it.

Source: Jordan, 12-22, quoted in #th_d6ejx74gt74p.

## The cmod program

### Capabilities

```diff
+ A person can force quit cmod, or lose the computer, and every session keeps its agent, model,
+   effort, parent, settings, and open turn.
+ A person can type and send a prompt in a session while cmod serve is stopped or stalled.
```

### Precedent

Docker Engine, as `cli/src/harness/Precedent.md` names it. cmod copied its commands and left out its
core. This Plan copies the core:

```text
container's Config, written at create   -> SessionRecord.config, written before a process starts
container's State, one Status           -> SessionRecord.state, one status
restart policy unless-stopped           -> every session no one ended starts again
live restore: containers outlive dockerd -> Claude Code runs in herdr-core, never under cmod
docker attach only shows a container    -> a pane shows a session and never starts one
```

- Deviation: the record also holds the turn, `idle`, `open`, or `waiting` <- a cut turn continues
- Deviation: the record is copied to every device <- a wiped computer gets its sessions back

### API changes

None. `cmod/Sessions` answers the same `SessionData`, read from the record. `cmod sessions run`, which
only cmod itself runs, goes.

### Depends on

herdr-core, which already keeps a terminal alive with no cmod running. cmod's Store, for the record.

## The cmod plugin (core)

### Capabilities

None beyond the line above on typing.

### Precedent

The process inside a container: it runs whether or not `dockerd` answers.

### API changes

None.

### Depends on

`cmod serve`, told of each event and never waited for in a prompt, a turn's start, or a key.

## Overlaps

- Agent, model, effort, title, parent, and metadata are each kept two to four times. The record owns them.
- The pane layout names a terminal, so a new terminal loses its place. A pane must name a session. That is
  cmod-herdr-ui's layout, and #th_hf2ir2pfckqn holds its design.

## UX changes

```diff
  Force quitting cmod
-   ends every session and reopens it in a new terminal
+   leaves every session running where it is
```

## Architecture

**One table of states**, in `core/src/session/record.ts`. `next(state, event)` is a pure function, and
the only code that changes a status. A pair not listed throws and lands in the Log.

```text
created   --started--> starting   --registered--> running
running   --stop--> stopping      --exited--> exited
running, starting --exited--> restarting   when no one asked it to stop
restarting --started--> starting           at most 3 times in 5 minutes, then exited
exited    --open, prompt--> starting       exited --delete--> removed
```

**Each fact, its store, and its one writer:**

| Fact | Store | Writer | Changes on |
| --- | --- | --- | --- |
| agent, model, effort, title, parent, fork source, metadata, folder | `sessions` database | `cmod serve` | create, update |
| status, end, process, terminal | `sessions` database | `cmod serve`, through `next` | the table above |
| turn | `sessions` database | `cmod serve` | the plugin's turn start, wait, and end |
| conversation | transcript | the harness | each message |
| mail | `mail.sqlite` | `cmod serve` | send, hand over, deliver |

- `cmod serve` holds the records in memory as a copy of the table. A read of a session comes from there
  and never asks the index. A write goes to the table first.
- At its start it reads the records, asks the harness once which processes live, and feeds the
  differences to `next`. Nothing else restores a session.
- A `/model` typed in the session reaches the record as the plugin's update.
- Start writes the record, then the process. So an ended first process loses nothing.
- **Deleted:** seven tables of `mail.sqlite`, moved once into the record; the metadata row as a source;
  `chosenFor`, `unwrittenStart`, `recordLineage`, `liveLaunch`, `diedAt`, the seven maps above, and
  `cmod sessions run`.
- **Speed is a release gate.** No release step measures speed today, so a slower build ships unseen. The
  release will run the built `cmod serve` with 50 sessions and the 2,400 calls a minute this Mac makes,
  beside the last release in turns, and fail on a read over 50 ms at the 99th percentile or on 10% more
  CPU time.

Order: the record and `next`, then Claude Code out of cmod's process tree, then the plugin's waits, then
the gate. The three failures already traced ship first as fixes in 33.5.2.

## Verification

1. `core/tests/session/record.test.ts`: every status with every event gives the listed status or throws.
2. `cli/tests/serve.test.ts`: SIGKILL `cmod serve` in each status, start it, and each record reads the
   same config and reaches the status its policy names.
3. The same with an empty `~/.local/share/cmod` and the replicated `sessions` database.
4. With `cmod serve` under SIGSTOP, a prompt starts its turn within 100 ms.
5. Live, with every session Jordan has open: kill every cmod process, and compare each session's process
   id, agent, model, effort, parent, metadata, and tab before and after.

## Done when

- Check 5 shows no difference.
- `cmod sessions list --json` on a computer restored from nothing shows the same sessions and settings.
- The release workflow prints both builds' speed and refuses a slower one.
