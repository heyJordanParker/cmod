# A release passes or fails by its work and its waits, never by a busy Mac

## Request

> I want to time everything in processor seconds, not clock seconds. In all proejcts.
>
> I do NOT want to hear any more excuses that "the mac is overloaded". Shit should be fast & not accumulate. When agents use that excuse, they skip any performance work or half-ass it.
> <cite>Jordan, 12-26</cite>

- Every speed check of a cmod release counts processor seconds, plus each wait on anything but a processor.

## Related requests

> make sure that your entire app is F*CKING FAST
> <cite>Jordan</cite>

The checks this design changes are what stops a slow version before it reaches him.

## Problem

An agent that releases cmod can't trust the verdict of its speed checks. 37.0.0 failed the trial on Jordan's Mac and passed it on the Mac Studio, with the same program. The agent then blames the Mac, and a version that is slow passes the same way.

### Cause

1. The trial and the three lists after the install compare clock seconds with a limit.
2. Clock seconds hold three things: the work, the waits, and the time a program stood in the queue for a processor. Only the first two are cmod's.
3. The trial reads the processor time of `cmod serve` for the whole run and only prints it. Processor time alone would miss a wait: the slow list of 37.0.0 used 0.3 s of it and waited 14 s for macOS.

**Root cause:** the release's checks were written in clock seconds, and nothing took the queue for a processor out of them.

**Also causes:** the second trial on another Mac, which each release needed when the first failed.

**Proof:** three programs ran together on Jordan's Mac at a load of 168, about 14 times its 12 cores. macOS counts for each process how long it ran or stood in the queue, `ri_runnable_time` of `proc_pid_rusage`. The clock minus that time is the wait:

- A program that only slept for 1,000 ms: 1,009 ms by the clock, 996 ms of wait.
- A program that worked, then slept for 500 ms: 34,430 ms by the clock, 485 ms of wait.
- A program that only worked: 47,023 ms by the clock, no wait.

**Decided by:** cmod's orchestrator.

## Why

A slow version never reaches Jordan, and a good one never waits for a quiet Mac.

## Goal

none

## Current state

`trial.ts` times a start, a list of every session, a Board read, and two reads after a turn by the clock. The step after the install times three lists with `time`.

## Solution

Each step is judged by one number: the clock seconds it took, minus the seconds cmod stood in the queue for a processor. That number is its processor seconds plus its waits. A failure names the longest wait.

## User's perspective

- **An agent that releases cmod** gets the same verdict on a busy and on an idle Mac, and reads what a slow step waited for.
- **Jordan** gets no version that is slower for him.

## UX

none

## Architecture

```text
.claude/skills/release/
├── SKILL.md       the check after the install calls the script, now and 30 minutes later
├── trial.ts
-│   ├── judges each step by the clock
+│   ├── judges each step by its work and its waits
+│   └── `trial.ts installed` judges three lists on the cmod serve that runs here
+└── work.ts        reads from macOS what a process used, and how long it stood in the queue
```

One step is measured like this:

```text
before    read processor time and runnable time of cmod serve and each program it started
step      the trial asks cmod serve over its socket, as every app does
after     read both again
work      processor time used + that of the same command, run once more by itself
wait      clock - runnable time, never below 0
judged    work + wait, against the limit of today
```

- The limits stay: 5 s for a list, 1 s for a Board read, and twice the last release for a start.
- The command is a program that ends, and macOS keeps no queue time of one that ended. So the wait is measured on the call to `cmod serve`, and the command adds only its processor time.
- Runnable time adds up every thread. Threads that work beside a wait can hide a part of it, and never add one.
- For another process of this Mac, `ri_user_time`, `ri_system_time`, and `ri_runnable_time` are in ticks, which `mach_timebase_info` turns into nanoseconds.
- The trial starts each `cmod serve` with `CMOD_SLOW_CALL_MS=0`, so its log holds the steps of each list and read. A FAIL prints the longest step of that line. For a version that writes no such line, it says that this version names none.
- `trial.ts installed` uses the `cmod serve` that runs on this Mac. Work it does for other callers meanwhile counts, because the list waits for it. The names come from the lines of over 5 s in its own log.
- The trial still runs both versions twice, and the lower number of each counts, so a cache that one run filled decides nothing.
- It prints the clock seconds and the queue beside the verdict, and judges nothing by them.
- On a computer that is no Mac, it refuses to run and says so. Every release is cut on a Mac.

1. **One Precedent?** Yes, Brendan Gregg's off-CPU analysis, which our `/benchmark` follows: time is work, wait, or the queue for a processor.
2. **Do the Modules' Precedents still hold?** Yes. No Module changes.
3. **First principles:** a check of a version may count only what the version decides.
4. **Does today's code support it?** Yes. Bun calls `proc_pid_rusage` through `bun:ffi`, and the trial already has a connection to its `cmod serve`.
5. **One call for each action?** Yes. One script judges a version before the release and after the install.

### Decision

none

## The release Skill, a tool of this repository

No Module of cmod changes.

### Capabilities

none

### Precedent

Brendan Gregg's off-CPU analysis.

### API

```diff
  bun .claude/skills/release/trial.ts <new version or program> <last version or program>
+ bun .claude/skills/release/trial.ts installed
```

### Depends on

`@cmodjs/core`, for its connection to `cmod serve`, as today.

## Related work

Decisions: [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), this version of cmod gets only critical fixes. This changes no product code.
Designs: [a-slow-list-names-its-wait](../a-slow-list-names-its-wait/design.md), the line this check reads.

## Overlaps

none

## Verification

On Jordan's Mac, where the check of a folder under `/home` is slow:

- A build of `main` without the fix "a list of sessions no longer looks for another computer's folders" fails the list, and the FAIL names the roles.
- `main` passes, on an idle Mac and beside a load of twice its cores, with the same verdict for each step.
- `trial.ts installed` prints three lists with their work and their wait.

## Done when

- Those three runs are in the Evidence.
- `SKILL.md` of the release calls `trial.ts installed` right after the install and 30 minutes later.

## Revisions

- 1: the first.
