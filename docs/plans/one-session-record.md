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

Source: Jordan, 12-22, quoted in #th_d6ejx74gt74p, and his correction of revision 3 the same day:

> sessions live in their FUCKING MACHINES. R2 is FUCKING BACKUP.
> I can move a fucking session between machines. Not open it in 20 fucking places.

## Where a session lives

**A session lives on one computer, its home.** Its process, its conversation, and its record's writer are
there. Every other computer shows it from there. Only a move changes the home. R2 holds a backup, and
nothing runs from it.

## Each system and its Precedent

| System | Precedent | What is copied |
| --- | --- | --- |
| A session on its home | Docker Engine | config written at create, states, restart policy, live restore |
| Which computer is home, a move, and which record wins | Fly.io's platform, as anyhost's #th_t2pzmc4hizny | a server is the source of truth for what it runs, a migration goes straight from server to server, and the value changed more often wins |
| The copies of records on other computers | CouchDB | one writer per record here, and readers everywhere else. After a cut, the app picks the right version and writes it back |
| Mail between sessions | SMTP relays | store, forward, and keep until delivered |
| The cmod plugin while `cmod serve` is away | Envoy and its control plane | goes on with the last config it was given, and connects again behind the work |
| The backup | restic, in anyhost's #th_ofzlchejknpd | snapshots. This Plan only calls it |
| The speed gate | rustc-perf | each build is measured against the one before it |

The layout of windows is a system of its own, with tmux as its Precedent, in #th_hf2ir2pfckqn.

## cli/src/harness, the sessions of the cmod program

### Capabilities

```diff
+ A person can force quit cmod, and every session keeps running where it is.
+ A person can wipe a computer, sign in again, and find its sessions with the same conversation,
+   agent, model, effort, parent, metadata, and open turn.
+ A person can move a session off a computer that is down, from its backup, with the same command
+   that moves any session.
+ A person confirms every move, and reads what will happen before it does.
+ A person can type, prompt, and run tools while cmod serve is stopped or stalled.
+ A session whose Claude Code crashes starts again by itself.
```

### Precedent

**On one computer: Docker Engine**, as `cli/src/harness/Precedent.md` says. cmod copied its commands and
left out its core:

```text
Config, written at create        -> the record's config, written before a process starts
State.Status                     -> created, running, restarting, exited, with Docker's meanings
HasBeenManuallyStopped           -> wasStopped, which tells a stopped session from a crashed one
restart policy unless-stopped    -> a session with wasStopped false starts again
RestartCount                     -> crashStarts, the times of its last 3 starts after a crash
live restore                     -> Claude Code runs in herdr-core, never under cmod
containerd-shim's exit status    -> herdr-core keeps each ended program's exit code and reason
```

- Deviation: `paused`, `removing`, and `dead` are absent <- no session pauses, and a delete is one write
- Every transcript on this disk with no record gets one, with this computer as its home, when `cmod serve` indexes it.
- Deviation: the record holds the turn, `idle`, `open`, or `waiting` <- a cut turn continues
- Deviation: a session gives up after 3 starts in 5 minutes, where Docker retries for good <- the limit
  a cut turn has today, because each start costs model requests

**Across computers: Fly.io's platform**, the same system anyhost copies for sync, move, and backup. Each server is the source of
truth for the machines it runs, and no server or vote stands above them.

```text
a worker owns its Machines                 -> the record's home, which only the present home writes
Corrosion, SQLite from server to server    -> the `sessions` database on every computer
the biggest col_version wins, no clock     -> the higher `moves` wins
a migration, straight across               -> cmod sessions move, with restore(session, { from: Device })
host down: a new Machine from its snapshot -> the same cmod sessions move, with { from: 'backup' }
```

- Deviation: every move opens one window with the target and what will happen, and nothing moves before the person confirms
  it <- Jordan: "confirm every move"
- A session starts from its backup only once its home is known to be off.
- The old copy ends by itself when that computer returns <- Jordan: it acts "the same way any moved session" does

`cli/Module.md` will say that VS Code is the Precedent of the `cmod` command and of how mods are served,
and that `cli/src/harness` is its own Module and copies Docker Engine. No other part claims sessions.

### API changes

`cmod sessions move <session> --to <computer>` keeps its form. `session.move` keeps its own, and answers once
the person confirmed or cancelled. `cmod/Move`, which anyhost provides, becomes one call that cmod's own move makes on the new home:

```diff
  cmod/Move
-   move(session, to)
+   restore(session, { from: Device | 'backup' }): { folder }
```

From a computer, anyhost fetches the export from it over the tailnet, and nothing of that move goes through
R2. Two computers with no direct link, where a move works today, keep it: anyhost carries the export over the
link they have. `folder` is where the session's project is on the new home, because its path can differ there.

`export` of `cmod/Sessions` gains `from`, a folder that holds the session's files, so a restore from a snapshot needs no code that
knows those files outside cmod-claude-code.

```diff
  cmod/Move
+   backup(session): { takenAt } | null     the newest backup, for the confirmation
  cmod/Sessions
+   events: Confirm { session, to, by, text, answer }     the app that shows the session draws it
+   confirm(session, answer: 'move' | 'cancel')
  cmod/Devices, a Device
+   isOnline?: boolean
```

anyhost sets `isOnline` from Tailscale. It is absent when Tailscale does not run, or when anyhost cannot tell
which of its computers this is. `devices()` will also list a computer with no link, so being listed never means
being reached.

Everything else in `cmod/Sessions` answers the same `SessionData`, read from
the record. `process.status` keeps
`starting`, which today already means that Claude Code runs and its plugin has not registered.
`cmod sessions run` goes. Its panes run `cmod sessions attach`.

### Depends on

- herdr-core, which keeps a terminal and its program alive with no cmod running.
- cmod's Database, for the record.
- anyhost, for everything that leaves the computer: it copies the `sessions` database between computers,
  backs up each conversation to R2, and restores one on a new home.
  - Its journal in R2 is the backup today. #th_ofzlchejknpd moves it to restic, and deletes a journal only
    once the snapshot is uploaded and opens. This Plan calls `restore`, which reads whichever it is.

## anyhost

### Capabilities

None added. `anyhost move` and `anyhost resume` stay, and both call `cmod sessions move`.

### API changes

`cmod/Move` as above. The steps in `cli/src/move.ts`, held in the Maps `moves` and `stopping`, go to cmod's
record. anyhost carries the bytes and keeps no state of a move. Its claims table goes, as
`docs/plans/systems/anyhost.md` says, because the record names the home.

### Depends on

cmod's `cmod sessions move`.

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
- Which computer holds a session is kept twice today, in anyhost's claims table and in the record's `device`.
  The record owns it.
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
  Moving a session, whatever the state of its computer
-   it moves at once, and fails when its computer does not answer
+   the person confirms it first, in the one window below. No answer moves nothing
+   a computer that is off is no failure: the session continues from its backup
+   a computer that is on and does not answer is no failure: the session moves once it answers
```

- **Every move opens the same window, and only its middle line depends on the computer:**

  ```text
  Move "Fix the login test" to mac-studio?

  idle            It will stop on Jordans-M2-MBP and continue on mac-studio.
  working         It will finish its current turn on Jordans-M2-MBP, then continue on mac-studio.
  off             Jordans-M2-MBP is off. It will continue on mac-studio from its last backup, 4 minutes ago.
                  Anything newer opens as a separate session once Jordans-M2-MBP is back.
  not responding  Jordans-M2-MBP is on but not responding. It will move as soon as Jordans-M2-MBP responds.
  off, no backup  Jordans-M2-MBP is off, and this session has no backup yet. It will move once Jordans-M2-MBP
                  is back.

                                                             [Cancel]  [Move]
  ```

  An agent's move opens it too, titled `<agent> wants to move "..." to mac-studio`, and the agent's call waits for
  the answer. `cmod sessions move` typed in a terminal prints the same lines and asks `Move it? [y/N]`.
- **Opening a session on another computer shows it from its home**, as today. It never moves it.
- **A session whose home is off** shows its last messages, `Jordans-M2-MBP is off`, and the command that
  moves it here. Sending to it waits for its home, as today. Any other change is refused
  and names the computer, as today.
- **A session moved off a computer that was down** leaves that computer when it returns, exactly as after
  any move: its process there ends, and its pane shows it from its new home.
- **Opening a pane on a sleeping session still wakes it.** `attach` sends `start`, as today.
- **The reason a session ended** is drawn by `attach`, under the title, from the record's `end`.
- **Sessions open at the release** keep running under `cmod sessions run`. Each moves out at its next
  restart, which a cmod update already does once the session is idle. Until then a force quit ends it,
  and it comes back from its record.

## Architecture

### The states of a session on its home

`next(record, event)` in `core/src/session/record.ts` is a pure function and the only code that changes a
status. Every pair has an answer, so none throws. **The record is written first, and the process is
touched second.** So a kill of `cmod serve` between the two leaves a record that says what was wanted, and
the next `cmod serve` does it.

| Status | `start` | `started` | `stop` | `restart` | `exit` |
| --- | --- | --- | --- | --- | --- |
| `created`: its first start is owed | no change | `running` | `wasStopped` true | no change | the start failed: `restarting`, or `exited` |
| `running` | no change, or `restarting` after a `stop` | no change | `wasStopped` true | `restarting` | `restarting`, or `exited` |
| `restarting`, old process named: a start is owed once it is gone | no change | no change | `wasStopped` true | no change | `restarting`, old process cleared |
| `restarting`, no process named: a start is owed now | no change | `running` | `wasStopped` true | no change | the start failed: `restarting`, or `exited` |
| `exited` | `restarting` | `running` | no change | `restarting` | no change |

`start` and `restart` set `wasStopped` to false in every row, and empty `crashStarts` when they come from
`exited`. `delete` is refused in every row but `exited`.

**Where a cell names two states, one rule picks:** `exited` when `wasStopped` is true, when the person quit
it, or at the third crash in 5 minutes. Otherwise `restarting`. The operation Exit lists each case, and a
start that fails is a crash there.

### Each operation, step by step

Each step is one write, by the `cmod serve` of the computer in the third column. The last column is what
happens when `cmod serve` is killed after that write.

**Create**

| Step | Record | Written by | Killed here |
| --- | --- | --- | --- |
| 1 | `created`, with agent, model, effort, parent, metadata, folder | home | the start is made |
| 2 | `running`, with the process and terminal | home | nothing to do: herdr-core holds the process |

**Open, or a prompt to a session with no process**

| Step | Record | Written by | Killed here |
| --- | --- | --- | --- |
| 1 | `restarting` | home | the start is made |
| 2 | `running` | home | nothing to do |

**End, and sleep**

| Step | Record | Written by | Killed here |
| --- | --- | --- | --- |
| 1 | `running`, `wasStopped` true, then the process is asked to end | home | it is asked again |
| 2 | `exited`, `end.reason` `end` or `idle` | home | nothing to do |

A session that is still starting takes step 1 too. Its start finishes, and then it is asked to end.

**Restart, and a change of model, effort, or agent**

| Step | Record | Written by | Killed here |
| --- | --- | --- | --- |
| 1 | `running`, `restartOnceIdle` true | home | it goes on waiting for the turn to end |
| 2 | `restarting`, then the process is asked to end | home | it is asked again |
| 3 | `restarting`, its old process cleared | home | the start is made |
| 4 | `running` | home | nothing to do |

**Exit that nobody asked for**

| What herdr-core kept | Record | Why |
| --- | --- | --- |
| exit code 0, or the terminal closed by the person | `exited`, `end.reason` `quit` | the person quit it |
| any other exit code | `restarting`, its time added to `crashStarts` | it crashed |
| the same, as the third time in 5 minutes | `exited`, `end.reason` `lost` | it gives up |
| nothing, as after a power cut | `restarting`, no time added | the computer went down, and not the session |

herdr-core writes the exit code and reason to its `terminals.json`, so an exit while `cmod serve` was down
reads the same as one it saw. Tried on this Mac: a program that ended with code 3 and one with code 0 both
stood there after they ended. A start that fails counts as a crash.

**Move, with both computers on**

| Step | Record | Written by | Killed here |
| --- | --- | --- | --- |
| 1 | `move: { to, step: 'asked' }`. It keeps running until its turn ends | old home | it goes on waiting |
| 2 | `restarting`, `step: 'copying'`, then its process is asked to end | old home | the copy is made again |
| 3 | once the old process is gone and `restore` answered: the new home and its folder, `moves` one higher, `move` cleared. `restarting` still means a start is owed | old home, as its last write | before it, step 2 runs again. After it, the new home makes the start when the record reaches it |
| 4 | `running` | new home | nothing to do |

The old home is the record's one writer until step 3, and the new home is from then on. So no third party
decides, and a move needs the two computers and nothing in Cloudflare.

- **A move that fails before step 3** clears `move`, and the session starts again on its old home, because
  `restarting` already owes it a start. The person reads why. It fails when the new home does not answer
  for 30 s, today's deadline of a call, or cannot restore a file.
- **After step 3 it cannot fail back.** A start that fails there is a crash on the new home.
- **Messages sent meanwhile** wait in the queue, and go to the home the record names.

**Move from the backup, with the home down**

| Step | Record | Written by | Killed here |
| --- | --- | --- | --- |
| 1 | none. anyhost restores its files here from the backup | nobody | nothing changed. The person runs it again |
| 2 | this computer as home, with its folder, `moves` one higher, `move` cleared, `restarting` | new home | the start is made |
| 3 | `running` | new home | nothing to do |

**The person confirms every move, and the state of the home only picks which table runs:**

| The home | Known from | Runs |
| --- | --- | --- |
| answers | its answer | the first table |
| is on, and does not answer, as when it stalls | `isOnline` is true | the first table, once it answers |
| is off | `isOnline` is false | this table, when there is a backup. Without one, the first table, once it answers |
| cannot be told | `isOnline` is absent, and no link to it is open | this table. The window says `does not respond`, and the person's answer is the guard |

So a session never starts from its backup while its home is known to be on, and no timer decides it. The window
opens at once. Its middle line follows the home, and changes when the home does. A move that waits for the home
is the open call, and the window shows it with Cancel until it moves.

The confirmation is held by the call that asked, and nothing is written before the answer. A kill of
`cmod serve` meanwhile closes the window, and the person moves it again.

A computer that wakes waits for nothing, so its first prompt is as fast as any other. If a session was moved
off it meanwhile, a turn can run there in the moment before it hears so. That turn becomes a session of its
own, by the operation Leave, and is not lost.

This is the one case where two computers can write one record: the old home may have written while it was
cut off. **The version with the higher `moves` wins**, whatever CouchDB's own rule picks. Each `cmod serve`
that finds two versions writes that one on top, as CouchDB leaves to its app. Two computers that each
restored the same session while cut off have equal `moves`, and there CouchDB's rule decides.

**Leave: what every old home does, after either move**

| Step | Record | Written by | Killed here |
| --- | --- | --- | --- |
| 1 | the winning record names another home. Its process, if one is left, is asked to end | nobody here | it is asked again |
| 2 | none. Panes on this computer show the session from its new home | nobody here | nothing to do |

- After a move with both computers on, no process is left, so step 1 does nothing.
- A computer that was down or asleep hears it when it connects.
- Turns it ran that never reached the backup become a session of their own, as today.

**Return after a wipe**

| Step | Record | Written by | Killed here |
| --- | --- | --- | --- |
| 1 | copied back from the other computers and R2 | anyhost | copied again |
| 2 | none. anyhost restores the files of each session whose home is this computer | nobody | restored again |
| 3 | each that was not `exited`: `restarting` | home | the start is made |

The wiped Mac is the same computer to cmod. `measureDevice` hashes its `IOPlatformUUID`, and run on this
Mac with an empty store it answers `6649fe3715ce42ba91d9ea8ff5b8f67f`, the id in use. Linux hashes
`/etc/machine-id`, which a new install replaces, so its sessions are moved from the backup.

**Send a message**

| Step | Mail, in `mail.sqlite` | Written by | Killed here |
| --- | --- | --- | --- |
| 1 | waiting | the sender's computer | it waits |
| 2 | handed over, when another computer is the home | the home, then the sender's marks it | sent again, and the home drops the second by its id |
| 3 | delivered, once the session's plugin took it | home | asked again, and the plugin drops the second by its id |

A message to a session with no process runs Open first.

**Fork** is Create, with `forkedFrom` in the record. **Delete** is one write, from `exited` to gone, by the
home, and anyhost then deletes the backup.

### When cmod serve starts

It asks herdr-core once which processes live, and settles every record of this computer that is not
`exited`, before it answers a `start`:

| Record | Its process lives | It does not |
| --- | --- | --- |
| `running` | nothing to do, or asked to end again when `wasStopped` is true | the operation Exit |
| `created`, or `restarting` with its old process cleared | `started` | the start is made, or `exited` when `wasStopped` is true |
| `restarting` with its old process named | that one is asked to end again | the start is made, or `exited` when `wasStopped` is true |
| any, with a `move` | as above, and the move goes on from its step | the same |

A plugin that never registers leaves the status `running`, because the process runs. Its `process.status`
goes from `starting` to `error` after 20 s, today's `registerWithinMs`.

### Each fact, its store, and its one writer

Every row is in the `sessions` database unless it says otherwise. Its writer is the `cmod serve` of the
home, and every other computer sends its change there and gets an error while the home is off.

| Fact | Changes on |
| --- | --- |
| agent, model, effort, title, parent, fork source, metadata, folder and its repository | create, update, the plugin's report |
| when its last turn ended, so another computer's list shows it while this one is off | the plugin's report, and an exit |
| status, `wasStopped`, `crashStarts`, `restartOnceIdle`, when it last started, end, process, terminal | `next` |
| `move`, its target and step | the operation Move |
| turn. A cut turn continues on each start, so `crashStarts` limits that too | the plugin's report |
| `readTo`, how far into the transcript the record has taken its rows | the plugin's report, and an exit |
| last used, which decides when it sleeps | a prompt, an open, a visit |
| pinned, resting | update. They move here from the `agents` table |
| terminal labels, from the Map `carriedLabels` | the terminal's own label change |
| home and `moves` | step 3 of a move, step 2 of a move from the backup |
| conversation, in the transcript | the harness writes it |
| mail, in `mail.sqlite` | send, hand over, deliver |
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
2. `cmod serve` settles each record against herdr-core, by the table above.
3. **The transcript is a log of what happened, and the record is the state.** At an exit, `cmod serve` applies
   only the rows after `readTo`, which no plugin reported, and then moves `readTo` to the end. A turn whose
   end row is among them is `idle`, so it never runs twice. A row before `readTo` is never read again.
   - So a model set on a stopped session stays: its record is newer than every row, and each start passes
     the record's model, effort, and agent to Claude Code.
   - This settling comes before `cmod serve` answers any update, so no update can come before it.

### What a session's pane does while cmod serve is down

`cmod sessions attach` runs in every session's pane. Today it exits when `cmod serve` does not answer, so a
restart of `cmod serve` can end the pane. It will never exit for that reason:

| It is | `cmod serve` goes away |
| --- | --- |
| showing a live terminal | nothing changes. herdr-core sends the screen and takes the keys |
| showing a session with no process | it keeps the screen, connects again, and draws from the record it then reads. An `enter` meanwhile is sent then |
| just started | it says `Waiting for cmod`, and connects again |
| at the end of its terminal, as in a restart | it keeps the last screen until `cmod serve` names the next terminal |

It exits only when the person detaches, or when the session is deleted.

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
Problem; anyhost's Maps `moves` and `stopping`; `cli/src/supervise.ts` and `cmod sessions run`.

**Order:** the record and `next`, then Claude Code out of cmod's process tree, then the hooks' waits, then
the gate. The three failures already traced ship first, in 33.5.2.

## Verification

1. `core/tests/session/record.test.ts`: every status with every event gives the table's answer.
2. `cli/tests/serve.test.ts`: for every row of every operation, SIGKILL `cmod serve` after that write and
   start it. The session reaches the state the last column names, and an ended turn does not run again.
   A model set on a stopped session is the model it starts with.
3. On three test computers:
   - **Move:** with the relay refused, kill either `cmod serve` at each step. One process runs, on one computer, at every moment.
   - **Backup:** stop the home, move its session, and start the home again. Its copy
     ends, its pane shows the session from the new home, and each message was answered once. Do it once
     more with 20 changes written on the old home while it is cut off. The new home still wins.
   - **Wipe:** empty the home folder and sign in. `cmod sessions list --json` is the same as before.
4. End `cmod serve` with a pane on a live session, one on a session with no process, and one restarting. No
   pane ends, and each shows its session once it is back. With `cmod serve` under SIGSTOP and rulebook and totalrecall on, a session starts, takes a key, starts
   a turn, and runs a tool. Each takes at most 100 ms more than with no cmod plugin.
5. Live, with every session Jordan has open: kill every cmod process, and again within 40 seconds of a
   cmod update, while sessions restart. Compare each session's process
   id, agent, model, effort, parent, metadata, and terminal before and after.

## Done when

- Check 5 shows no difference.
- Check 2 passes for every row of every operation, and check 3 for the move, the backup, and the wipe.
- The release workflow prints both builds' speed and refuses a slower one.
