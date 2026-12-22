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
RestartCount                     -> restartCount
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
  keeps each transcript in R2, and its claim names the one device that holds a session.

## The cmod plugin (core)

### Capabilities

None beyond the line above on typing.

### Precedent

The process inside a container: it runs whether or not `dockerd` answers.

### API changes

None.

### Depends on

`cmod serve`, which it tells and never waits for inside a hook.

## Overlaps

- Agent, model, effort, title, parent, and metadata are each kept two to four times. The record owns them.
- Which device holds a session is anyhost's claim. The record's `device` is a copy of it.
- The window layout is no part of this Plan. cmod's Workspace, #th_hf2ir2pfckqn, owns it across devices.
  #th_37kyfauy3a2k builds the part this Mac needs first: a pane runs `cmod sessions attach <session>`,
  so it names a session. Each goes to review with its own table of states.

## UX changes

```diff
  Force quitting cmod
-   ends every session and reopens it in a new terminal
+   leaves every session running where it is
  A session whose Claude Code crashes
-   stays closed
+   starts again in its pane, at most 3 times in 5 minutes
```

- **Opening a pane on a sleeping session still wakes it.** `attach` sends `start`, as today.
- **The reason a session ended** is drawn by `attach`, under the title, from the record's `end`.
- **Sessions open at the release** keep running under `cmod sessions run`. Each moves out at its next
  restart, which a cmod update already does once the session is idle. Until then a force quit ends it,
  and it comes back from its record.

## Architecture

### The states, and every event in each

`next(record, event)` in `core/src/session/record.ts` is a pure function and the only code that changes a
status. Every pair has an answer, so none throws.

| Status | `start`: open, prompt | `started` | `stop`: end, sleep | `restart` | `exit` | `delete` |
| --- | --- | --- | --- | --- | --- | --- |
| `created`: its first process is being started | joins that start | `running` | `exited`, and a late process is ended | joins that start | `restarting` | refused |
| `running` | `wasStopped` false | no change | `wasStopped` true, process asked to end | process asked to end | see below | refused |
| `restarting`: no process, and one is being started | joins that start | `running` | `exited`, and a late process is ended | joins that start | `restarting`, count + 1 | refused |
| `exited` | `restarting` | `running` | no change | `restarting` | no change | record gone |

- **`exit` of a running session:** `exited` when `wasStopped` is true or the person quit it, else
  `restarting`. A quit is Claude Code ending with code 0, or its terminal closed while herdr-core ran.
- **A prompt or an open during a stop** clears `wasStopped`, so that exit starts the session again.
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
| status, `wasStopped`, `restartCount`, when it last started, end, process, terminal | `next` |
| turn, and how often a cut turn was continued | the plugin's report, and the transcript at an exit |
| last used, which decides when it sleeps | a prompt, an open, a visit |
| pinned, resting | update. They move here from the `agents` table |
| a release to do once idle, from the Maps `rolls` and `pendingRelease` | a cmod or mod update, a prompt |
| terminal labels, from the Map `carriedLabels` | the terminal's own label change |
| device | anyhost's claim |
| conversation, in the transcript | the harness writes it |
| mail, in `mail.sqlite` | send, hand over, deliver |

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
2. `cmod serve` asks the harness once which processes live. A `running` record with none gets `exit`.
3. Before that session starts again, its transcript's last rows correct the turn, model, and effort.
   A turn that has its end row is `idle`, so it never runs twice.

### Which computer may start a session

- A `cmod serve` starts only sessions whose record names its device.
- **Another computer** starts one only after anyhost gives it the claim, by a move or by an open once the
  holder is gone. That writes `device`, so the first computer no longer starts it.
- **The wiped Mac** gets the same device id, because it comes from the hardware's id. Once anyhost has
  copied the records and the transcripts back, it starts the sessions its claims still name.
- **A Mac that was offline during a takeover** may start its old copy before it hears. anyhost's Pool
  refuses that copy's rows and keeps the turn as a conflicted copy, as today.

### What waits on cmod serve today, and after

| Hook | Waits today | Will do |
| --- | --- | --- |
| session start | registering, and the read of its earlier state, up to 30 s each | send both, and wait for neither |
| prompt, tool call, tool result, turn end | registering, once per start | read the mods' listeners from their file |
| tool call and Board post, in rulebook | `rulebook/Rules` asked through `cmod serve` | call a provider in the same session directly |
| tool call, turn end, compaction | rulebook's and totalrecall's own programs | the same. Their address comes from the instance file |
| prompt, in the cmod plugin | the sync of mods' rules, up to 60 s | sync after the turn starts, and add a changed rule to the next prompt |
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
2. `cli/tests/serve.test.ts`: SIGKILL `cmod serve` in each status, end a turn and change the model while
   it is down, and start it. Each record is right, and the ended turn does not run again.
3. On a computer with an empty home folder and the first one's device id, sign in to anyhost. The same
   sessions start with the same conversation and settings. With a second computer on, each session has
   one process across both.
4. With `cmod serve` under SIGSTOP and rulebook and totalrecall on, a session starts, takes a key, starts
   a turn, and runs a tool. Each takes at most 100 ms more than with no cmod plugin.
5. Live, with every session Jordan has open: kill every cmod process, and compare each session's process
   id, agent, model, effort, parent, metadata, and terminal before and after.

## Done when

- Check 5 shows no difference.
- Check 3 shows the same `cmod sessions list --json` on both computers.
- The release workflow prints both builds' speed and refuses a slower one.
