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

**Proof:** three programs ran together on Jordan's Mac at a load of 168, about 14 times its 12 cores. macOS counts for each process how long it ran or stood in the queue, `ri_runnable_time` of `proc_pid_rusage`. In a program with one thread, the clock minus that time is the wait:

- A program that only slept for 1,000 ms: 1,009 ms by the clock, 996 ms of wait.
- A program that worked, then slept for 500 ms: 34,430 ms by the clock, 485 ms of wait.
- A program that only worked: 47,023 ms by the clock, no wait.

That sum covers every thread, so it can't measure `cmod serve`. A program that blocked its main thread for 1,000 ms beside 4 busy workers showed 0 ms of wait. macOS also tells the state of each single thread, and by the main thread's state the same wait was 1,007 ms.

**Decided by:** cmod's orchestrator.

## Why

A slow version never reaches Jordan, and a good one never waits for a quiet Mac.

## Goal

none

## Current state

`trial.ts` times a start, a list of every session, a Board read, and two reads after a turn by the clock. The step after the install times three lists with `time`.

## Solution

Each step is judged by one number: its processor seconds plus its waits. A wait is the time in which no thread that answers the step ran or stood in the queue for a processor. A failure names the longest wait.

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
+└── work.ts        reads from macOS what a process used, and the state of its threads

cli/src/history.ts
+└── names each index worker by its job, so macOS shows which thread is which
```

One step is measured like this:

```text
before    read processor time of cmod serve and each program it started
step      the trial asks cmod serve over its socket, as every app does
          every few ms: read the state of the threads that answer
after     read processor time again
work      processor time used + that of the same command, run once more by itself
wait      the time in which every thread that answers was waiting
judged    work + wait, against the limit of today
```

- The limits stay: 5 s for a list, 1 s for a Board read, and twice the last release for a start.
- The command is a program that ends, and macOS keeps no queue time of one that ended. So the wait is measured on the call to `cmod serve`, and the command adds only its processor time.
- The threads that answer are the main thread of `cmod serve`, its index worker for reads, and the main thread of each program it started. While one of them runs, its processor time already counts as work. While one stands in the queue, only the Mac's load decides, so that time counts as nothing.
- Every other thread is background work. A list that waits for the index worker for writes is waiting, also while that worker runs.
- `startIndexWorker` gives its `Worker` a `name`: `index reads`, `index scans`, `index writes`, `index texts`, or `index moves`. macOS shows it as the thread's name. A version without names has no thread for reads, so its waits read higher. Only the last release can be one, and only its start counts.
- `proc_pidinfo` gives each thread's state and name. Running and queued are one state there.
- Each sample counts for the time since the sample before it, so a sampler that a busy Mac holds up loses no time.
- For another process of this Mac, `ri_user_time` and `ri_system_time` are in ticks, which `mach_timebase_info` turns into nanoseconds.
- The trial starts each `cmod serve` with `CMOD_SLOW_CALL_MS=0`, so its log holds the steps of each list and read. A FAIL prints the longest step of that line. For a version that writes no such line, it says that this version names none.
- `trial.ts installed` uses the `cmod serve` that runs on this Mac. Work it does for other callers meanwhile counts, because the list waits for it. The names come from the lines of over 5 s in its own log.
- The trial still runs both versions twice, and the lower number of each counts, so a cache that one run filled decides nothing.
- It prints the clock seconds beside the verdict, and judges nothing by them.
- On a computer that is no Mac, it refuses to run and says so. Every release is cut on a Mac.

1. **One Precedent?** Yes, Brendan Gregg's off-CPU analysis, which our `/benchmark` follows: time is work, wait, or the queue for a processor.
2. **Do the Modules' Precedents still hold?** Yes. No Module changes.
3. **First principles:** a check of a version may count only what the version decides.
4. **Does today's code support it?** Yes. Bun calls `proc_pid_rusage` and `proc_pidinfo` through `bun:ffi`, a named Bun worker shows its name there, and the trial already has a connection to its `cmod serve`.
5. **One call for each action?** Yes. One script judges a version before the release and after the install.

### Decision

none

## The release Skill, a tool of this repository

The `cli` Module only names its index workers. No call, answer, or screen of it changes.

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

Decisions: [0017](../../architecture/decisions/0017-this-cmod-gets-only-critical-fixes.md), this version of cmod gets only critical fixes. A release check that fails a good version holds up releases, and the product change is one name for each worker.
Designs: [a-slow-list-names-its-wait](../a-slow-list-names-its-wait/design.md), the line this check reads.

## Overlaps

none

## Verification

The tests of `work.ts`, each on a small program of its own:

- The main thread blocks for 1,000 ms beside 4 busy background workers: about 1,000 ms of wait.
- The main thread waits for a busy worker named `index reads`: no wait, also beside a load of twice the Mac's cores.
- The main thread waits for a busy worker named `index writes`: the whole time is a wait.

On Jordan's Mac:

- A build of `main` that blocks the main thread for 6 s in the roles of a list fails the list, and the FAIL names the roles. It fails on an idle Mac and beside a load of twice its cores. The slow folder check itself takes under a second there today, so it can't be the proof.
- `main` passes, on an idle Mac and beside that load, with the same verdict for each step.
- `trial.ts installed` prints three lists with their work and their wait.

## Done when

- Those tests pass, and those runs are in the Evidence.
- `SKILL.md` of the release calls `trial.ts installed` right after the install and 30 minutes later.

## Revisions

- 1: the first.
- 2: a wait is read from the threads that answer, because the sum over every thread hid it. The proof blocks the main thread on purpose, because the slow folder check is no longer slow.
