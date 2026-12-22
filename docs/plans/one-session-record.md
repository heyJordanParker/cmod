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

## cli/src/harness, the sessions of the cmod program

### Capabilities

```diff
+ A person can force quit cmod, and every session keeps running where it is.
+ A person can wipe a computer, sign in again, and find its sessions with the same conversation,
+   agent, model, effort, parent, metadata, and open turn.
+ A person can type, prompt, and run tools while cmod serve is stopped or stalled.
+ A session whose Claude Code crashes starts again by itself.
```

### Precedent

Docker Engine, as `cli/src/harness/Precedent.md` says. cmod copied its commands and left out its core:

```text
Config, written at create        -> the record's config, written before a process starts
State.Status                     -> created, running, restarting, exited, with Docker's meanings
HasBeenManuallyStopped           -> wasStopped, which tells a stopped session from a crashed one
restart policy unless-stopped    -> a session with wasStopped false starts again
RestartCount                     -> crashStarts, the times of its last 3 starts after a crash
live restore                     -> Claude Code runs in herdr-core, never under cmod
```

- Deviation: `paused`, `removing`, and `dead` are absent <- no session pauses, and a delete is one write
- Deviation: the record holds the turn, `idle`, `open`, or `waiting` <- a cut turn continues
- Deviation: a session gives up after 3 starts in 5 minutes, where Docker retries for good <- the limit
  a cut turn has today, because each start costs model requests

`cli/Module.md` will say that VS Code is the Precedent of the `cmod` command and of how mods are served,
and that `cli/src/harness` is its own Module and copies Docker Engine. No other part claims sessions.

### API changes

None in `cmod/Sessions`: it answers the same `SessionData`, read from the record. `process.status` keeps
`starting`, which today already means that Claude Code runs and its plugin has not registered.
`cmod sessions run` goes. Its panes run `cmod sessions attach`.

### Depends on

- herdr-core, which keeps a terminal and its program alive with no cmod running.
- cmod's Database, for the record.
- anyhost, for everything that leaves the computer: it copies the `sessions` database between devices,
  keeps each conversation in R2, and its claim names the one device that holds a session.
  - **The conversation's copy is anyhost's journal in R2 today**, and each session is restored from it.
  - #th_ofzlchejknpd moves that copy to restic snapshots. It deletes a journal last, only once the
    snapshot is uploaded and opens. So one of the two always holds the conversation, and this Plan
    calls anyhost's restore, which reads whichever it is.

## The cmod plugin (core)

### Capabilities

None beyond the line above on typing.

### Precedent

The process inside a container: it runs whether or not `dockerd` answers.

### API changes

No signature changes. Two calls every mod makes through `@cmodjs/core` take another path:

- **`ask` and a provider's method**, when the provider is a mod in the same session, go to that mod
  through the cmod plugin, and no longer through `cmod serve`.
- **`program.ready()`** reads the address from the program's instance file, and no longer waits for
  `cmod serve` to name it.

### Depends on

`cmod serve`, which it tells and never waits for inside a hook.

## rulebook and totalrecall

### Capabilities

None. Their checks and their recall keep working while `cmod serve` is stopped.

### API changes

None, and no line of their code changes. A mod bundles `@cmodjs/core`, so each needs one release built on
the new one. Until then it asks through `cmod serve`, as today.

### Depends on

`@cmodjs/core`. The same holds for every other mod with a program or a provider.

## Overlaps

- Agent, model, effort, title, parent, and metadata are each kept two to four times. The record owns them.
- Which device holds a session is anyhost's claim. The record's `device` is a copy of it.
- The window layout is no part of this Plan. cmod's Workspace, #th_hf2ir2pfckqn, owns it on one Mac and
  across Macs, and goes to review with its own table of states.

## UX changes

```diff
  Force quitting cmod
-   ends every session and reopens it in a new terminal
+   leaves every session running where it is
  A session whose Claude Code crashes
-   stays closed
+   starts again in its pane, at most 3 times in 5 minutes
```

- **A change to a session whose computer is off** waits, where today it fails. The command and the
  session's row say `Waits for Jordans-M2-MBP`, and it lands when that computer is back.
- **Two computers that could not reach each other** may each have run one session, after a person opened
  it on the second. When they connect, the first ends its copy, and turns only it had stay as a session
  titled `(conflicted copy from <computer>)`, as today.
- **Opening a pane on a sleeping session still wakes it.** `attach` sends `start`, as today.
- **The reason a session ended** is drawn by `attach`, under the title, from the record's `end`.
- **Sessions open at the release** keep running under `cmod sessions run`. Each moves out at its next
  restart, which a cmod update already does once the session is idle. Until then a force quit ends it,
  and it comes back from its record.

## Architecture

### The states, and every event in each

`next(record, event)` in `core/src/session/record.ts` is a pure function and the only code that changes a
status. Every pair has an answer, so none throws.

**The record is written first, and the process is touched second**, as Docker saves
`HasBeenManuallyStopped` before it kills. So a kill of `cmod serve` between the two leaves a record that
says what was wanted, and the next `cmod serve` does it.

| Status | `start`: open, prompt | `started` | `stop`: end, sleep | `restart` | `exit` | `moved`: the claim names another device | `delete` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `created`: its first start is owed | `wasStopped` false | `running` | `wasStopped` true | `wasStopped` false | the start failed, see below | a late process is ended | refused |
| `running` | no change, or `restarting` when `wasStopped` is true | no change | `wasStopped` true, then the process is asked to end | `restarting`, then the process is asked to end | see below | process ended | refused |
| `restarting`: a start is owed, once the process the record names is gone | `wasStopped` false | `running` | `wasStopped` true | `wasStopped` false | the old process ended: its name is cleared and the start begins. With no name, the start failed, see below | process ended | refused |
| `exited` | `restarting`, `crashStarts` emptied | `running` | no change | `restarting`, `crashStarts` emptied | no change | no change | record gone |

`start` and `restart` set `wasStopped` to false in every row. A stop of a session that is starting does
not race that start: with `wasStopped` true, `started` leads to `running` and the process is asked to end,
and `exit` leads to `exited`.

- **`exit` with `wasStopped` true** goes to `exited`, in every row.
- **`exit` of a `running` session that the person quit** goes to `exited`. A quit is Claude Code ending
  with code 0, or its terminal closed while herdr-core ran. A restart never reads as one, because its
  record says `restarting` before the process is asked to end.
- **Every other `exit`, and a start that failed,** goes to `restarting` and adds the time to
  `crashStarts`. When 3 times there are under 5 minutes old, it goes to `exited` with `end.reason`
  `lost` instead.
  - Older times fall out by their age, so nothing resets a count.
  - The times are in the record, so a kill of `cmod serve` in a restart loop loses none.
- **An `exit` that no `cmod serve` saw** has no code to read. It goes to `restarting` and adds no time, as
  Docker starts every container again that nobody stopped. So a session the person quit in that moment
  comes back idle, and no session they wanted stays closed.
- **`moved`** ends this computer's process and writes nothing. The status now belongs to the device the
  record names, as a kubelet ends a container whose pod another node runs.
- **Asleep and crashed differ in the record.** Asleep is `exited`, `wasStopped` true, `end.reason` `idle`.
  Given up is `exited`, `wasStopped` false, `end.reason` `lost`. Crashed a moment ago is `restarting`.
- **A plugin that never registers** leaves the status `running`, because the process runs. Its
  `process.status` goes from `starting` to `error` after 20 s, today's `registerWithinMs`. Mail stays
  queued, and a stop or a restart works on it.

### Each fact, its store, and its one writer

Every row is in the `sessions` database unless it says otherwise. Its writer is the `cmod serve` of the
device the record names, and every other device sends its change there.

| Fact | Changes on |
| --- | --- |
| agent, model, effort, title, parent, fork source, metadata, folder | create, update, the plugin's report |
| status, `wasStopped`, `crashStarts`, when it last started, end, process, terminal | `next` |
| turn. A cut turn continues on each start, so `crashStarts` limits that too | the plugin's report, and the transcript at an exit |
| last used, which decides when it sleeps | a prompt, an open, a visit |
| pinned, resting | update. They move here from the `agents` table |
| a release to do once idle, from the Maps `rolls` and `pendingRelease` | a cmod or mod update, a prompt |
| terminal labels, from the Map `carriedLabels` | the terminal's own label change |
| device | anyhost's claim |
| conversation, in the transcript | the harness writes it |
| mail, and changes for another device's session, in `mail.sqlite` | send, hand over, deliver |
| a session's listeners, in `listeners/<session>.json`. The cmod plugin in that session writes it, today too | a mod listens, stops, or leaves the session |
| a program's address, in `instances/<mod>/<program>.json`. `cmod program` writes it, today too | each start of the program |

**When one of the two files is wrong:**

- **Listeners missing, as after a wipe.** Each mod says its listeners again while it loads, and a prompt
  waits for a mod's load, as today. So the file only spares a wait and holds nothing that can be lost.
- **Listeners of a mod that left.** The plugin's call to it fails as not installed, and the plugin
  removes them, as today.
- **An address that is old or missing, as during a mod update.** The hook reads the file again until its
  own deadline. After that it is a program with no answer, which the hook table below covers.

**What may stay in memory** is what a new `cmod serve` rebuilds by itself:

- connections and subscriptions, which each plugin and app opens again: `registrations`, `shownAt`
- work under way, which its caller asks again: `stopping`, `chains`, `movingTasks`, `handing`, `prompted`
- copies of a store: `known`, `titles`, `answers`, `latestStatus`

A lint rule on `cli/src/serve.ts` and `core/src/runtime/interfaces.ts` will refuse a new `Map` or `Set`
that lives as long as the program and does not name which of the three it is.

### What happens while cmod serve is down

Nothing depends on an event that was missed, because each side states what is true now:

1. The plugin connects again and sends its whole current state: turn, model, effort, title. A `/model`
   typed meanwhile and a turn that ended meanwhile reach the record this way.
2. `cmod serve` asks the harness once which processes live, and settles every record of this device
   that is not `exited`, before it answers a `start`:

   | Record | Its process lives | It does not |
   | --- | --- | --- |
   | `running` | nothing to do, and with `wasStopped` true it is asked to end again | `exit` that nobody saw |
   | `created`, or `restarting` with no process named | `started` | the start is made again, or `exited` when `wasStopped` is true |
   | `restarting` with its old process named | that one is asked to end again, and a newer one is `started` | the start is made, or `exited` when `wasStopped` is true |

   So a start that died with `cmod serve` is owed until it is made, and a prompt or an open that joins it
   always joins one that is under way.
3. Before that session starts again, its transcript's last rows correct the turn, model, and effort.
   A turn that has its end row is `idle`, so it never runs twice.

### A change made on another computer

It travels as that session's mail does. It is written to `mail.sqlite` on the computer where the person
made it, addressed to the session, and handed to the device the record names once that is reachable.

- **It never expires**, and changes land in the order they were made.
- **When another computer takes the session over meanwhile**, the change goes there, because the record
  names that one.
- This covers every change of the fact table, and `stop`, `restart`, and `delete`. An open is no such
  change: with the holder gone, it takes the claim.

### Which computer may start a session

- A `cmod serve` starts only sessions whose record names its device.
- **Another computer** starts one only after anyhost gives it the claim, by a move or by an open once the
  holder is gone. That writes `device`, so the first computer no longer starts it.
- **The wiped Mac** gets the same device id. `measureDevice` hashes the hardware's `IOPlatformUUID` with
  cmod's own key, and `device.json` only caches it. Run on this Mac with an empty store it answers
  `6649fe3715ce42ba91d9ea8ff5b8f67f`, the id in use. Linux hashes `/etc/machine-id`, which a new install
  replaces, so a wiped Linux computer is a new device, and an open there takes the claim. Once anyhost has
  copied the records and the transcripts back, it starts the sessions its claims still name.
- **A Mac that slept or was offline during a takeover** wakes with the session still running, because
  herdr-core keeps it. It gets `moved` and ends its process when it hears, from either of two places:
  the copied record, or anyhost's Pool refusing its rows with 409.
  - Until it can hear, two processes exist, as on a Kubernetes node cut off from its cluster. A person
    on a plane keeps working for the same reason.
  - Mail does not reach both. On each new connection a `cmod serve` reads the copied records before it
    delivers mail that waited.
  - When both wrote the record meanwhile, the claim's holder writes its own over the conflict.

### What waits on cmod serve today, and after

| Hook | Waits today | Will do |
| --- | --- | --- |
| session start | registering, and the read of its earlier state, up to 30 s each | send both, and wait for neither |
| prompt, tool call, tool result, turn end | registering, once per start | read the mods' listeners from their file |
| tool call and Board post, in rulebook | `rulebook/Rules` asked through `cmod serve` | call a provider in the same session directly |
| tool call, turn end, compaction | rulebook's and totalrecall's own programs | the same. Their address comes from the instance file |
| prompt, in the cmod plugin | the sync of mods' rules, only when a rule file changed | the same. It reads files and never asks `cmod serve` |
| message from another session | asked by `cmod serve` itself | the same. The message waits in the queue |
| a key | nothing | nothing |

With no answer from a mod's own program, a listener with `onFailure: 'refuse'` refuses and names its mod,
and every other passes, as today.

### Speed is a release gate

- `cmod serve` answers a read of a session from memory, and never asks the transcript index.
- No release step measures speed today. The release will start the built `cmod serve` and the last
  release's in turns, on the same load, with `cli/tests/speed.ts`, and fail when the new one is slower.
- **The load is this Mac's peak:** 69 Claude Code sessions, counted 12-22, and 3,075 calls in one minute,
  the highest from its Log that day.
- **The limit is 5%** on time and on CPU time, the tolerance `speed.ts` already uses between two builds.
- **A prompt and a key get 100 ms**, Nielsen's limit for a response that feels instant.

**Deleted:** seven tables of `mail.sqlite`, moved once into the record; the metadata row as a source;
`chosenFor`, `unwrittenStart`, `recordLineage`, `liveLaunch`, `diedAt`, `startAgain`; the seven Maps of the
Problem; `cli/src/supervise.ts` and `cmod sessions run`.

**Order:** the record and `next`, then Claude Code out of cmod's process tree, then the hooks' waits, then
the gate. The three failures already traced ship first, in 33.5.2.

## Verification

1. `core/tests/session/record.test.ts`: every status with every event gives the table's answer.
2. `cli/tests/serve.test.ts`: SIGKILL `cmod serve` in each status, and in `restarting` both before and
   after the old process ends. End a turn and change the model while it is down, and start it. Each record
   is right, every session caught in a start or a restart runs, a stopped one stays closed, and the ended
   turn does not run again.
3. On one computer, run cmod and anyhost with an empty home folder, and hand over no device id. After
   the sign-in, the same sessions start with the same conversation and settings.
   - **Takeover:** suspend one computer with a session running, open it on a second, and change its model
     from a third. Wake the first. The session has one process across all three, with that model, and
     each mail sent meanwhile was answered once.
4. With `cmod serve` under SIGSTOP and rulebook and totalrecall on, a session starts, takes a key, starts
   a turn, and runs a tool. Each takes at most 100 ms more than with no cmod plugin.
5. Live, with every session Jordan has open: kill every cmod process, and again within 40 seconds of a
   cmod update, while sessions restart. Compare each session's process
   id, agent, model, effort, parent, metadata, and terminal before and after.

## Done when

- Check 5 shows no difference.
- Check 3 shows the same `cmod sessions list --json` before and after the wipe.
- The release workflow prints both builds' speed and refuses a slower one.
