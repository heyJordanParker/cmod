# cmod's whole test suite in 90 seconds

## Problem

Each builder waits for the suite before a push goes out, and each release waits for it again. The last run of `main` took 4 min 46 s of tests. Source: #th_2r6vo7qjjm62.

Where the time goes, from that run's log on #time:2026-12-23T16:07Z:

- **The suites wait for each other.** One job runs the lint rules, core, both checks, the program, and the plugin one after another. The program's tests start after 70 s.
- **The program's 59 test files take 202 s in 4 processes.** They start in the order of their names, so the longest one, `serve.test.ts`, starts after 103 s and then runs alone
  for most of its 93 s.
- **91 of its 1,204 tests take over 5 s each, 980 s in all.** Many of them wait for one of cmod's own time limits to pass. A harness that never answers, for example, is
  given up after 10 s, and a test of that waits the 10 s.

12 of the last 62 runs of `main` failed on a test that passes in other runs, and each one costs a whole run more: #th_zgozezdrdrxi.

## The cmod program, `cli`

### Capabilities

none

### Precedent

GitHub Actions' own matrix, for running parts of a suite at the same time. Go's `testing/synctest`, for a test that waits for a time limit: the test gives the program its clock,
and no test sleeps through a real one.

### API changes

none. `CMOD_TIME_SCALE` is read by the program and named in no help text, as its other test settings are.

### Depends on

`core`

## Overlaps

- #th_z4khtlh3ew6o makes `cmod check` run a mod's test files side by side. It changes no suite of cmod itself.
- #th_zgozezdrdrxi fixes the tests that fail by chance. It is a part of this work and closes with it.

## UX changes

none

## Architecture

1. **One Precedent for each part?** Yes, as above.
2. **Does cmod's own Precedent still hold?** Yes. Nothing a person uses changes.
3. **From first principles:** a run is as long as its longest part. A part is as long as what it computes, and never as long as what it waits for.
4. **Does today's Architecture support it?** The waits are set in many places. They move to one.
5. **One call for each action?** Yes. `startCmod(home, { timeScale: 10 })` starts a cmod whose limits pass ten times sooner.

- **`test.yml` runs four jobs at once:** the lint rules, core, and both checks; the program's tests in two jobs; and the plugin. The repository is public, so a job costs nothing.
  A last job named `test` fails when one of them did, so the release waits for one name as today.
- **The longest file starts first.** Each run writes how long each file took, and the next one shares the files out by that. Bun keeps those times in `test-timings.json` already.
- **`serve.test.ts` becomes three files** by what they test: a session's start and end, harnesses and their programs, and the service itself. No test changes.
- **Every time limit of the program goes through one function,** `limit(ms)` in `cli/src/limits.ts`, which divides by `CMOD_TIME_SCALE`. A check in the lint rules refuses a timer
  set in another way. A test sets the scale only when the passing of a limit is what it tests. Every other test keeps the real limits, so a busy computer fails none of them.
- **A test that waits for a change waits for that change.** `Bun.sleep` stays only where the test shows that nothing happens.

## Verification

- The time of each job in the run of the last commit, before and after.
- `sessions read state names the agent a session was changed to`: its cause is named, since the program itself may answer wrong there. It is fixed where it is.
- 20 runs in a row of the program's tests on GitHub, with no failure.
- The count of tests is the same or higher.

## Done when

- `main`'s test run takes at most 90 s from its start to its end on GitHub.
- The whole suite takes at most 90 s on Jordan's Mac, with the load beside the number.
- 20 runs in a row pass.

## Revisions

- 1
