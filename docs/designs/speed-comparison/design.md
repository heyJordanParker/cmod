# The release's speed comparison runs as many test files at once as the test run

## Problem

Each release of cmod runs `bun run --cwd cli test:speed v<last version>` to learn whether it got slower. On Mac Studio that comparison fails 29 tests
in every round, of the old version and of the new one. Most of them hang until their limit of 60 s, and that wait is timed as their speed.
Source: #th_znkgqbyxn7uv.

`suiteOf` in `cli/tests/speed.ts` starts all 56 test files at the same moment. `bun run test` starts two thirds of the processor's cores, 13 on Mac
Studio. The same files of 33.14.0 there, one run after the other:

| Files at once | Failed tests | Time | Processor time |
| --- | --- | --- | --- |
| 13, as in `bun run test` | 2 | 362 s | 560 s |
| 56, as in `test:speed` | 52 | 355 s | 588 s |

So starting them all at once saves 7 s and breaks 50 tests. During both runs macOS's malware scanner, `XprotectService`, used 57 to 77% of one core.

## The cmod program, `cli`

### Capabilities

none

### Precedent

`cargo test`, which `cli/tests/CLAUDE.md` names for the test run. The comparison is that run, twice.

### API changes

`test:speed` ends with 2 and no speed verdict when a test fails, before it times any file alone. It printed a verdict beside the failures.

### Depends on

none

## Overlaps

The number of files at once is written inside the `test` script of `cli/package.json`. The comparison needs the same number, so it moves to one
file that both read.

## UX changes

none

## Architecture

1. **One Precedent?** `cargo test`.
2. **Does it hold for the Module?** Yes.
3. **From first principles:** a comparison says something about the test run only when it runs as the test run does.
4. **Does today's Architecture support it?** Yes. Only the way `suiteOf` starts its files changes.

- **`suiteOf` keeps that many files running,** and starts the next one when one ends. It still times each file on its own.
- **A round with a failed test ends the comparison** with the failed tests and the path of their output. A hung test has no speed.

## Verification

- 5 rounds of 33.14.0 against 33.13.0 on Mac Studio, whole, with no other test run there.
- A test file made 1 s slower on purpose is named as slower.
- A test made to fail ends the comparison with 2, names the test, and prints no speed.

Two tests failed with 13 files at once. The one in `devices.test.ts` hung for 60 s and passes when its file runs alone, so the builder finds what
it waits on. The one in `telemetry.test.ts` fails alone too, because of the older git there, and that is its own thread.

## Done when

5 rounds on Mac Studio end with no failed test on either version, and the file made slower is named.

## Revisions

1. The comparison runs as many files at once as the test run, and a failed test ends it.
