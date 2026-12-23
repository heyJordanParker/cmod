# A release no longer waits for the speed comparison

## Problem

Every release of cmod waits 30 to 40 minutes for a comparison that runs the program's whole test suite ten times, five on the last version and five on the new
one. Everyone who waits for a fix waits that long too. Source: #th_znkgqbyxn7uv, and:

> TESTS TAKE LESS THAN 2 F*CKING MINUTES. THE FULL F*CKING SUITES. TESTS ARE HOW AGENTS ITERATE ON F*CKING SHIT. NOT A F*CKING ONE-HOUR CHECK TO RUN ON DEPLOY.
> <cite>Jordan, 12-23, in #th_ba7nzemff2dl</cite>

It also says little. It times the tests and not the app, and it passes a slow suite when the last one was as slow. For 33.15.0 it found 4.4% more processor time,
from 19 new tests.

## The cmod program, `cli`

### Capabilities

none. A person never had one from it.

### Precedent

Bun's and SQLite's releases. The suite runs once for a commit, and its own time is the number people look at.

### API changes

- `bun run --cwd cli test:speed` is gone, with `cli/tests/speed.ts`, `.github/workflows/speed.yml`, and the branches named `speed-*`.
- `/release` loses the step "Prove the tests got no slower than the last release".

### Depends on

none

## Overlaps

- #th_2r6vo7qjjm62 brings the whole suite under 90 s. The Test run of each push prints that time, so a slower suite shows there, on the commit that made it slower.
- #th_xgqydsaojyaz holds how fast the app itself is, on Jordan's Mac.

## UX changes

A release of cmod reaches people 30 to 40 minutes sooner.

## Architecture

1. **One Precedent?** One run of the suite for each commit.
2. **Does it hold for the Module?** Yes. The Test workflow does it today.
3. **From first principles:** a slow suite is found by its time, and not by a comparison with another slow one.
4. **Does today's Architecture support it?** Yes. Only a deletion is left.

## Verification

- A search of the repository for `test:speed`, `speed.yml`, and `tests/speed` finds nothing outside `docs/`.
- `bun run --cwd cli check` and the Test run of the push pass.
- The release after it goes out with no such run.

## Done when

The three checks pass.

## Revisions

1 to 5. The comparison ran fewer files at once, on GitHub's runner, and named slow files more surely.
6. It is deleted.
