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

GitHub's Linux runner has neither. I ran the comparison there with `bun run test`, 5 rounds of each version in turns
([run 51268838228](https://github.com/heyJordanParker/cmod/actions/runs/51268838228)). A file's time below counts only the tests both versions hold:

| Compared | Suite, processor time | Suite, fastest wall time | Files over the limit |
| --- | --- | --- | --- |
| 33.14.0 with itself | 327 s and 331 s, +1.1% | 154 s and 154 s | `install`, `tailnet` |
| 33.13.0 with 33.14.0 | 448 s and 461 s, +2.9% | 172 s and 179 s | `check`, `history`, `try` |
| 33.14.0 with a test that keeps a processor busy | 402 s and 431 s, +7.1% | 162 s and 166 s | `hotkey`, `check`, `history`, `new` |
| 33.14.0 with one test of 1 s added | 288 s and 287 s, -0.2% | 143 s and 135 s | `install`, `publish`, `new` |

Three things follow from it:

- **Processor time finds what wall time hides.** The busy test shows in it, and equal versions stay within 1.1%.
- **The suite's wall time says nothing.** It differed by 5.2% in the wrong direction in the last row, with nothing slower.
- **A new test is not a slowdown.** `attach.test.ts` went from 39 s to 70 s in 33.14.0 because of one new test. Its 10 old tests kept their time.

## The cmod program, `cli`

### Capabilities

none

### Precedent

rustc-perf, which times each version of the Rust compiler on a machine that runs nothing else, apart from the tests that say whether it is correct.

### API changes

- `test:speed` runs in a workflow of its own, on each push to a branch named `speed-*`, and compares that commit with the newest release.
- It ends with 0, or with 1 when something is slower. A failed test no longer ends it with 2.

### Depends on

none

## Overlaps

- The `test` job of the release already runs the whole suite and stops the release on a failure. So the comparison need not judge a failure again.
- #th_2dvc6yekgv24 sets limits for the start of a session and the everyday commands, and closes once they are met. This comparison stays.
- The number of files at once is written in the `test` script of `cli/package.json`. The comparison will run that script, so it is written once.

## UX changes

none

## Architecture

1. **One Precedent?** rustc-perf.
2. **Does it hold for the Module?** Yes. cmod compares two builds of one program.
3. **From first principles:** a comparison says something only when nothing else on the machine changes between its rounds.
4. **Does today's Architecture support it?** Yes. The workflow already builds and tests on the same runner.

- **The agent that releases judges the result, as today.** A job only measures. /release pushes the commit to `speed-<version>` before it pushes
  `release-<version>`, reads the result, and posts in the release's thread why each named file is no fault, or fixes it. A new test that costs time
  is such a reason, so it never holds a release up. Nothing is published while the comparison runs.
- **One round is one `bun run test`** of a version. Each test's time comes from the report that run writes.
- **A file's time is the sum of the tests both versions hold.** A new test is listed with its own time, and names no file as slower.
- **A file over the limit runs alone, 3 times on each version in turns,** and only that second result names it. This is where the files of the first
  row drop out.
- **The suite's limit is processor time alone, 5%.** Its wall time is printed and has no limit.
- **When the suite is over that limit, every file runs alone once on each version,** and the result names the files whose processor time is over
  the file limit of today, 15% and half a second. This replaces the 3 runs of the files over the limit. The rounds can not name them, because
  `bun run test` shares its processes between files.
  A file also counts as slower there when its wall time is over that limit both in the rounds and alone, so a file that only waits longer is named too.
- **When more than 10 files are over the limit in the rounds and the suite is not, no file runs alone.** Everything waits longer then, so the run ends
  with 1 and names all of them from the rounds. In the trial, equal versions never had more than 4 files over it.
- **A file that fails in a round gives no time for that round.** One that fails in every round is named as not measured.
- **What only a Mac runs is not compared:** launchd and `/bin/ps`. The tests give every home a stand-in for `launchctl`, so today's comparison on Mac
  Studio does not time launchd either. No release is known to have slowed this part, and each comparison would load the Mac Jordan works on.

## Verification

- 33.14.0 with itself: it ends with 0 and names no file.
- One old test made 1 s slower on purpose: it ends with 1 and names that file alone.
- One old test that keeps a processor busy for 30 s: it ends with 1, and names the suite's processor time and that file.
- 33.13.0 with 33.14.0: `attach.test.ts` is not named as slower, and its new test is listed with its time.
- One test made to fail in one round: the result still goes by speed, and names the failed test.
- Every test made to wait 16% longer: it ends with 1 within the limit, and names the files from the rounds.
- One old test that keeps a processor busy, and another file that only waits 1 s longer: it names both files.
- Each run ends within its limit of 90 minutes. The rounds take about 30 and the builds a few more. The busy run then takes 20 for every file alone. A
  run with only slow files takes 9 for the slowest pair of files.

## Done when

Every run above ends as it says, and the next release's thread holds the result from before its push.

## Revisions

1. The comparison runs as many files at once as the test run, and a failed test ends it.
2. It moves to GitHub's Linux runner, because Mac Studio is shared and scans each new program. A failed test no longer ends it, because the release's
   own test job does.
3. The agent that releases judges the result before the push, so a new test stops nothing. A file counts only the tests both versions hold, and the
   suite counts only processor time.
4. The Mac's own part is not compared, and the design says so. The run that looks for a busy file replaces the 3 runs, uses today's file limit, and has
   time to end.
5. When everything waits longer, the run ends in time and says so. When the suite is over its processor limit, a file that only waits longer is named.
