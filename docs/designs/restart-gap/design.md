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

systemd, which the launch record already copies. A service is active while its main process lives. A service that reloads is `reloading`, which is still
active, so a second start of it starts nothing.

### API changes

none

### Depends on

none

## Overlaps

- #th_d6ejx74gt74p gives each session one record, written before its process starts. This design makes that record right during a restart, and ships before it.
- #th_yzljcxl2pn22 holds a message until it is in the conversation. A post in a restart waits in the same queue.
- #th_zh3qtvxugmeo is the alert on a post that waits. This design changes no alert.

## UX changes

none. A post to a session that restarts enters it once it is up, in place of starting a copy.

## Architecture

1. **One Precedent?** systemd's main process of a service.
2. **Does it hold for the Module?** Yes. `cmod serve` starts, stops, and restarts sessions as systemd does services.
3. **From first principles:** a session has ended when its process has ended. Claude Code's list says what the session does, never whether it lives.
4. **Does today's Architecture support it?** Yes. `cmod serve` already keeps the process of each session it has seen, in `running`.

- **One rule decides it, in `readRunning`:** a session `cmod serve` saw run stays in `running` while its process lives, unless Claude Code lists that process
  under another session, as after `/clear`. The process is the same one only when its id and its start time match, because a computer uses an id again.
- **`isLive` loses its second case.** A launch with a process is live by the same rule, whether it was ever listed or not.
- **Every reader gets it from there.** The route of a post answers `wait`, `launch` refuses a second start, and an open waits for the process it has.
- **`resume` asks `running` in place of `activeSessions`.** That deletes a run of `claude agents` before each resume, and `activeSessions` with it.
- **Limit:** a `cmod serve` that starts inside a restart, of a session cmod did not launch, has never seen it. It reads that session as ended, as today.

## Verification

- A test with a real process: its session is listed, its file goes away while the process lives, and a post arrives. No launch happens, and the post enters
  the session once the file is back.
- The same test for a session that cmod did not launch.
- A test that the process ends while its file is gone: the post then resumes the session once.
- A test that the process is listed under another session, as after `/clear`: the first session reads as ended.
- On Jordan's Mac: a throwaway session restarts five times, with a post sent inside each gap. One process holds the session each time.

## Done when

The tests pass, the five restarts start no second process, and no session on Jordan's computers has two Claude Code processes.

## Revisions

1. A session runs while its process lives, whether or not Claude Code lists it.
