# The release's speed comparison runs on a machine of its own

## Problem

Each release of cmod runs `bun run --cwd cli test:speed v<last version>` to learn whether it got slower. On Mac Studio that comparison fails 29 tests
in every round, of the old version and of the new one. Most of them hang until their limit of 60 s, and that wait is timed as their speed.
Source: #th_znkgqbyxn7uv.

Two causes:

- **It starts all 56 test files at the same moment.** `bun run test` starts two thirds of the cores, 13 on Mac Studio. On the same files of 33.14.0,
  56 at once fail 52 tests, and 13 at once fail 2, in about the same time.
- **Mac Studio is shared.** Two virtual machines and a build of another project used about 19 of its 20 cores at #time:2026-12-23T07:22Z. Its malware
  scanner also checks each new program one at a time: 13 fresh copies of the `cmod` program take 23.9 s to start, and 0.04 s the second time. The
  tests write new programs for every home.

GitHub's Linux runner has neither. I ran the comparison there with `bun run test`, 5 rounds of each version in turns:

| Compared | Fastest suite, old and new | Files over the limit | Failed tests |
| --- | --- | --- | --- |
| 33.14.0 with itself | 153 s and 153 s | 2, and neither is slower | 1 in 10 suites |
| 33.14.0 with one file made slower | 142 s and 134 s | that file, and 1 more | 0 in 10 suites |
| 33.13.0 with 33.14.0 | 171 s and 178 s | `attach.test.ts`, and 4 more | 2 in 10 suites |

Each trial took 25 to 31 minutes.

## The cmod program, `cli`

### Capabilities

none

### Precedent

rustc-perf, which times each version of the Rust compiler on a machine that runs nothing else, apart from the tests that say whether it is correct.

### API changes

- `test:speed` runs in the release workflow, as a job beside `test`, and no longer on Mac Studio.
- It ends with 0 or 1, by speed alone. A failed test no longer ends it with 2.

### Depends on

none

## Overlaps

- The `test` job of the release already runs the whole suite and stops the release on a failure. So the comparison need not judge a failure again.
- The number of files at once is written in the `test` script of `cli/package.json`. The comparison will run that script, so it is written once.

## UX changes

none

## Architecture

1. **One Precedent?** rustc-perf.
2. **Does it hold for the Module?** Yes. cmod compares two builds of one program.
3. **From first principles:** a comparison says something only when nothing else on the machine changes between its rounds.
4. **Does today's Architecture support it?** Yes. The workflow already builds and tests on the same runner.

- **One round is one `bun run test`** of a version. Each file's time comes from the report that run writes.
- **A file over the limit runs alone, 5 times on each version in turns,** as today, and only that second result names it as slower. So the 2 files
  that vary in the first table stop no release.
- **A file that fails in a round gives no time for that round.** One that fails in every round is named as not measured, and does not stop the release.
- **The release waits for this job,** because it runs beside the tests. A slower version ends the release before anything is published.
- **What only a Mac runs is not timed:** launchd services, launchd sockets, and reading processes with `ps`. Mac Studio can not time them while other
  projects use it, and GitHub's Mac runners left 2 of 3 jobs waiting. The time of a session's start and of the everyday commands on Jordan's Mac is
  measured by #th_2dvc6yekgv24, and those use all three.

## Verification

- The job compares 33.14.0 with itself: it ends with 0 and names no file.
- One test file made 1 s slower on purpose: the job ends with 1 and names that file alone.
- One test made to fail in one round: the job still ends by speed, and names the failed test.
- The job compares 33.13.0 with 33.14.0 and names `attach.test.ts`, whose own test got 33 s longer.
- The job ends within 35 minutes.

## Done when

The first four runs above end as they say on GitHub's runner, and the next release waits for this job.

## Revisions

1. The comparison runs as many files at once as the test run, and a failed test ends it.
2. It moves to GitHub's Linux runner, because Mac Studio is shared and scans each new program. A failed test no longer ends it, because the release's
   own test job does.
