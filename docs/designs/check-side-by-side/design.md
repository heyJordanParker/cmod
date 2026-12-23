# cmod check runs its steps side by side

## Problem

Every agent that changes a mod runs `cmod check` before each push, and it takes minutes. Sources: #th_z4khtlh3ew6o, #th_76nwhm3fb2ne.

> TESTS TAKE LESS THAN 2 F*CKING MINUTES

- On Jordan's Mac it took 204 s for cmod-claude-code, 159 s for oneclaude, and 142 s for totalrecall. Its limit is 90 s.
- `runChecks` in `cli/src/commands/check.ts` runs one step after another, and `checkTests` runs `bun test` with one file after another.
- totalrecall tried both changes in a copy of cmod. Files side by side took its check from 142 s to 58 s. Steps side by side as well took it to 28 to 38 s in four
  runs, at a load of 239 to 281, with every check passed.
- On a full Mac, `claude plugin validate` did not finish in time. The check then told oneclaude's agent that Claude Code refuses to load the mod, which was not so.

## The cmod program, `cli`

### Capabilities

```diff
  - A mod author can check a mod, and gets a fix for each failure.
```

It stays as it is, and takes a third of the time.

### Precedent

GNU Make's `make -j --output-sync=target`. Targets that need nothing from each other run together, and each one's output prints whole. Bun's `--parallel` does it
for the test files.

### API changes

none

### Depends on

none

## Overlaps

- #th_nee36c7y253q makes the check fail where it skips today. It changes what a step answers, and this changes when a step runs.
- #th_p5liujbfhjvj fixes the one test of cmod-claude-code that took 57 s alone. More files at once can not shorten one test, so that mod gets under 90 s with both.
- #th_773aouycd5fw is totalrecall's own part of its suite. It is on its `main` and waits for this.

## UX changes

none. The steps print in the order of today, each once it and those before it are done.

## Architecture

1. **One Precedent?** GNU Make's parallel run.
2. **Does it hold for the Module?** Yes. `cmod check` is a list of build steps, and the rest of the `cmod` command stays VS Code's `code`.
3. **From first principles:** two steps wait for each other only when one reads what the other writes.
4. **Does today's Architecture support it?** Yes. Each step is a function that returns its result, and `runChecks` alone prints.

- **The steps that write come first, one after another, as today:** the packages, the layout, the version, the metadata, and Claude Code's types, which `addClaudeApi`
  writes again in a fresh clone. It leaves the type check for a step of its own.
- **The steps that only read then start together:** building and validating the release, loading the checkout, the type check, lint, `bun test`, and
  `claude plugin test`. A step says in its own entry that it writes.
- **`bun test` runs with `--parallel=4`.** Bun keeps what a preload file sets only for the first file of a plain run, so this also makes each file get it.
- **A slow run is not a failure.** `claude plugin validate`, the load of the checkout, and `addClaudeApi` stop after 1 minute today. They get the 10 minutes a test
  already has, so on a full Mac the step ends late and gives its real answer. One that still ends without an answer fails as "did not finish", and never says that
  Claude Code refuses the mod.

## Verification

- A test: two reading steps are in progress at the same time, and their lines print in the order of the list.
- A test: a writing step ends before any reading step starts.
- A test: a mod with a preload file and two test files gets its setting in both.
- A test: a validator that answers after its old limit passes the step, and one that never answers fails with "did not finish".
- A test: in a fresh clone with no types folder, no reading step starts before the types are written.
- On Jordan's Mac: `cmod check` for cmod-claude-code, oneclaude, and totalrecall, three runs each, with the load beside each time.

## Done when

The tests pass. On Jordan's Mac at the load it has, the three mods' checks pass, and oneclaude's and totalrecall's take under 90 s. cmod-claude-code's is under 90 s
once #th_p5liujbfhjvj is on its `main`.

## Revisions

1. Reading steps run together, and test files run four at a time.
2. A slow run is not a failure, the types are written before the steps that read, and the slow test of cmod-claude-code is named.
