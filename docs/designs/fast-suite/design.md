# cmod's whole test suite in 90 seconds

## Problem

Each builder waits for the suite before a push goes out, and each release waits for it again. The last run of `main` took 4 min 46 s of tests. Source: #th_2r6vo7qjjm62.

Where the time goes, from that run's log on #time:2026-12-23T16:07Z:

- **The suites wait for each other.** One job runs the lint rules, core, both checks, the program, and the plugin one after another. The program's tests start after 70 s.
- **The program's 59 test files take 202 s in 4 processes.** They start in the order of their names, so the longest one, `serve.test.ts`, starts after 103 s and then runs alone
  for most of its 93 s.
- **91 of its 1,204 tests take over 5 s each, 980 s in all.** Many of them wait for one of cmod's own time limits to pass. A harness that never answers, for example, is
  given up after 10 s, and a test of that waits the 10 s.

**On Jordan's Mac the program's tests took 612 s,** at a load of 77 to 182 (#th_2r6vo7qjjm62-4oaypj). All files together take 4,689 s in 8 processes, so there no order of the
files helps. The ten slowest, each run alone, show where it goes (#th_2r6vo7qjjm62-4pbnpj):

- 342 of their 365 s of processor time are in the cmod programs the tests start, 1,035 of them. The tests themselves take 23 s.
- `serve.test.ts`, `task.test.ts`, and `history.test.ts` hold 207 s of it.
- 778 of their 1,143 s pass with no processor at work: a limit of cmod, or the wait for a processor. Which of the two is not known.

12 of the last 62 runs of `main` failed on a test that passes in other runs, and each one costs a whole run more: #th_zgozezdrdrxi.

## The cmod program, `cli`

### Capabilities

none

### Precedent

GitHub Actions' own matrix, for running parts of a suite at the same time. Go's `testing/synctest`, for a test that waits for a time limit: the test gives the program its clock,
and no test sleeps through a real one. [oclif's own test kit](https://github.com/oclif/test), for a command run inside the test: its `runCommand` runs it in the test's process and answers what it printed.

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
3. **From first principles:** a run is as long as its longest part, and on a full Mac as long as the sum of its work. So the starts go first, then the waits, then the order.
4. **Does today's Architecture support it?** The waits are set in many places. They move to one.
5. **One call for each action?** Yes. `cmod(home, ...args)` runs a command inside the test, and `startCmod(home, ...)` starts the real program.

- **Only a test of a start, a stop, a crash, or an update starts the real program.** Every other one calls `runCommand(argv, { home, env, cwd, stdout, stderr })`, which
  `cli/src/main.ts` calls too, so both run the same code. What a command reads from its process, its folders, its environment, and its output, it gets from that one argument.
  `serveIn(home)` runs `cmod serve` in the test the same way, with a clock the test moves. The builder starts with the three files that hold 207 s, and measures after each.
- **One test in each of those files** keeps the real program for the same command, so a fault of the built program still shows.
- **`test.yml` runs four jobs at once:** the lint rules, core, and both checks; the program's tests in two jobs; and the plugin. The repository is public, so a job costs nothing.
  A last job named `test` fails when one of them did, so the release waits for one name as today.
- **The longest file starts first.** Each run writes how long each file took, and the next one shares the files out by that. Bun keeps those times in `test-timings.json` already.
- **`serve.test.ts` becomes three files** by what they test: a session's start and end, harnesses and their programs, and the service itself. No test changes.
- **For the tests that keep the real program, every time limit goes through one function,** `limit(ms)` in `cli/src/limits.ts`, which divides by `CMOD_TIME_SCALE`. A check in the lint rules refuses a timer
  set in another way. A test sets the scale only when the passing of a limit is what it tests. Every other test keeps the real limits, so a busy computer fails none of them.
- **A test that waits for a change waits for that change.** `Bun.sleep` stays only where the test shows that nothing happens.

## Verification

- The time of each job in the run of the last commit, before and after.
- The starts of the program and the processor time of each changed file, before and after, by the probe of #th_2r6vo7qjjm62-4pbnpj.
- `sessions read state names the agent a session was changed to`: its cause is named, since the program itself may answer wrong there. It is fixed where it is.
- 20 runs in a row of the program's tests on GitHub, with no failure.
- The count of tests is the same or higher.

## Done when

- `main`'s test run takes at most 90 s from its start to its end on GitHub.
- The whole suite takes at most 90 s on Jordan's Mac, with the load beside the number.
- 20 runs in a row pass.

## Revisions

- 1
- 2: the tests run cmod inside themselves, because the starts of the program are most of the work on the Mac.
