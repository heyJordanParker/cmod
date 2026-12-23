# A session that restarts stays one session

## Problem

Jordan talks to one agent, and a second copy of it works beside it under the same name. Source: #th_vzjlhdcdmytx.

> and report this to jarvis; this is a major issue - our sessions need to be durable & reliable & never duplicate randomly
> <cite>Jordan, 12-23</cite>

Three sessions ran twice on 12-23. In each, `cmod serve` resumed the session for a post while Claude Code restarted inside its own process.

| Session | cmod started the copy | Claude Code was up again in the first process |
| --- | --- | --- |
| `php#` | 11:28:21 UTC | 11:28:23 UTC |
| `project-manager` | 12:38:45 UTC | 12:38:48 UTC |
| `cmod` | 13:32:27 UTC | 13:33:52 UTC |

`/restart` and a reload start Claude Code again in the same process. Until it is up, its file in `~/.claude/sessions` is gone. On a full Mac that took up to
4 minutes, and 31 sessions reloaded within 3 minutes at 13:36 UTC.

**Why the copy can start:** `isLive` in `cli/src/serve.ts` decides whether a session runs. Before Claude Code first lists the session, it asks whether the
process lives. After that it asks only whether Claude Code lists it, so a living process in a restart reads as ended. A session with no launch record, such as
one Jordan started in his terminal, has only that list. `activeSessions`, the check in `resume`, reads the same list.

## The cmod program, `cli`

### Capabilities

```diff
+ - A person can restart a session and still have one of it.
```

### Precedent

Docker Engine, as `cli/src/harness/Precedent.md` says for every session. A container is `Running` while its `State.Pid` lives, `dockerd` keeps that state on
disk, and a start of a running container does nothing. No program inside a container decides whether it runs.

```diff
- - Deviation: a session keeps one process. An older copy of the same id branches away, where a container never runs twice
+ - Deviation: a person can start a second process of a session with Claude Code's own `claude --resume`, where a container never runs twice
```

The old line is not true. The code that made a copy branch away went with the launch record, and today's copies ran beside the first process for up to 2 hours.

### API changes

none

### Depends on

none

## Overlaps

- #th_d6ejx74gt74p gives each session one record, written before its process starts. This design keeps the process in that record right, and ships before it. That
  one starts a session whose record says `restarting` with no process, so the records of `php#` and `cmod` have to be right before it ships.
- #th_yzljcxl2pn22 changes when a message that starts a session counts as taken. This design does not need it: a post to a session that restarts starts nothing.
- #th_zh3qtvxugmeo is the alert on a post that waits. This design changes no alert.

## UX changes

none. A post to a session that restarts enters it once it is up, in place of starting a copy.

## Architecture

1. **One Precedent?** Docker Engine's `State`.
2. **Does it hold for the Module?** Yes. `cmod serve` is `dockerd` for sessions already.
3. **From first principles:** a session has ended when its process has ended. Claude Code's list says what the session does, never whether it lives.
4. **Does today's Architecture support it?** Yes. The session's record in `cmod.sqlite` already has `state.process`. Today only a launch of cmod writes it.

**Where the state is:**

| What | Where | Who writes it | After `cmod serve` is killed |
| --- | --- | --- | --- |
| The process that runs a session: its id and its start time | `state.process` of the session's record, in `cmod.sqlite` | `cmod serve`, at a launch, and when Claude Code lists a session whose record names no living process | It is still there, so a restart that is under way still reads as running |
| That the process ended | the same record, `exited` or `restarting` | `cmod serve`, which looks at the recorded process of every record, whoever started it | The next one looks at every recorded process at its start |
| What the session does now | `running`, in memory | `cmod serve`, from Claude Code's list | Read again |
| A post that waits | the `queue` table of `mail.sqlite` | `cmod serve` | It is still there |

- **One rule decides whether a session runs:** the process in its record lives, by its id and its start time, and Claude Code does not list that process under
  another session, as after `/clear`. `isLive` keeps this one case. `readRunning`, `launch`, `open`, the route of a post, and `resume` all ask it.
- **The record follows a living process.** When Claude Code lists a session and its record names no living process, the listed one goes into the record. So a
  session Jordan started in his terminal has one too. When a recorded process ends while another process of the session lives, the record takes that one, and
  nothing starts again.
- **That repairs the three sessions.** At the first list after the update, 71835 goes into the record of `php#` and 17973 into that of `cmod`. `project-manager`
  names the copy, 84850, until it ends, and then 4141.
- **A repaired session is cmod's own again.** herdr-core labels the terminal of each session cmod starts with `cmod.session`, and the terminals of 71835, 17973, and
  84850 carry it today. So when a listed process runs in a terminal with its own session's label, the record also gets the terminal and `openedAt`. Those
  sessions start again after a crash and are released when idle, as every session cmod started.
- **A process that ends is written for every record.** `endGoneLaunches` looks at each record with a process, where today it looks only at those with `openedAt`:
  - One in a terminal of cmod ends as today: herdr-core has its exit code, and a crash starts it again.
  - One that Jordan started in his own terminal ends as `exited`. Nobody knows its exit code, and cmod did not start it, so cmod never starts it again by itself. A
    message or an open does.
- **`restarting` with no process always means that a start is owed.** 113 more records on this Mac say it, and no start is owed: `dropRestart` takes `restartOwedAt`
  away and leaves the status. It will write `exited` with the reason `lost`. The first `cmod serve` of this version does the same once for each record that says
  `restarting` with no process and no `restartOwedAt`, unless Claude Code lists the session. So the accepted record of #th_d6ejx74gt74p starts none of them.
- **A post waits in the `queue` table.** Its route answers `wait` for a running session, and `cmod serve` delivers it when the session registers, which is the
  first thing it does once it is up. That path exists and serves every busy session today.
- **`resume` asks this rule in place of `activeSessions`.** That deletes a run of `claude agents` before each resume, and `activeSessions` with it.
- **A second process that cmod does not start is not refused.** The thread asked for that too. All three copies were cmod's own starts, and nobody has met the
  other case. Claude Code starts such a process itself, before cmod knows of it.

## Verification

With a real process in a test home:

- The session is listed, its file goes away while the process lives, and a post arrives. Nothing starts, and the post enters once the file is back.
- The same for a session that cmod did not launch.
- The same, with `cmod serve` killed and started again while the file is gone.
- The process ends while its file is gone: the post then starts the session once.
- The process is listed under another session, as after `/clear`: the first session reads as ended.
- A record that says `restarting` with no process, and one that names a copy, each end with the living process in it, and nothing starts. That process is then
  killed, and the session starts again once.
- A session started in a plain terminal is quit, and `cmod serve` is killed and started. Its record says `exited`, and nothing starts.
- 100 records that say `restarting` with no process and no owed start: `cmod serve` starts none, and each says `exited`.

With real Claude Code, in a test home whose `cmod serve` is the build of this change: a session reloads five times, with a post sent inside each gap. One process
holds the session each time, and each post enters it once.

## Done when

The tests pass, on a copy of this Mac's records none says `restarting` without an owed start, and the five reloads in the test home start no second process. After the release that ships it, its thread checks that no session on Jordan's
computers has two Claude Code processes.

## Revisions

1. A session runs while its process lives, whether or not Claude Code lists it.
2. The process is kept in the session's record, for every session, so it outlives `cmod serve` and repairs the three records. The Precedent is Docker Engine, as
   for every session.
3. The end of every recorded process is written too. A repaired session is cmod's own again, by the label of its terminal. The 113 records that say `restarting` with no
   start owed are ended.
