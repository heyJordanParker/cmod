---
name: repack-core
description: Get a change to the `@cmodjs/core` package in `core/` into the code that runs it, because every mod runs the packed tarball, never `core/src/`, so a green core suite proves nothing about them. Use after any change under `core/src/` or `core/package.json`, before a live run, and on "repack", "rebuild the SDK", "reinstall the SDK", "end gate". Not for a change only in `cli/`, `src/`, or `hooks/`; run that folder's own suite.
---

# Repack Core

A consumer runs what was packed, never what is in `core/src/`. Prove the package, not the tree.

- The consumers are the Claude Mod Manager (cmod) plugin at the repository root and a mod `cmod new` makes from the tarball. The cmod plugin depends on `@cmodjs/core` from npm, so `bun install` gives it the published version, never this change.
- A mod reaches `@cmodjs/core` only as real files in its own `node_modules`, because Claude Code refuses a symbolic link there.
- The cmod program is the exception: `cli/tsconfig.json` maps `@cmodjs/core/*` to `../core/*`, so it reads `core/src/` edits with no repack.

## 1. Register a new source folder

IF the change adds a folder under `core/src/`:
### Add it to `core/package.json` `files`, `.gitignore`, and `core/.oxlintrc.json`
`tsc` writes `core/src/<folder>/` to `core/<folder>/`. Without the `files` entry the tarball leaves it out, and without the `core/<folder>/` line git sees the build output. Each `core/.oxlintrc.json` override lists the folders its layer may not import, so a folder missing from those lists is open to every layer, and a folder with no override of its own may import anything.

## 2. Delete the build output, then build

`tsc` never deletes the output of a module that was renamed, moved, or deleted, and the pack takes whatever lies in `core/`. The build output is every path `core/package.json` `files` names except `src/` and `docs/`, plus `core/*.tgz`.
The build reads Claude Code's types from `types/claude-code/` and `types/claude-code-tools/`, which git tracks, so a new worktree builds as it is.
Example: from the repository root, `rm -rf core/jobs core/runtime core/session core/testing core/ui core/utils core/*.js core/*.d.ts core/*.d.ts.map core/*.tgz`, then `bun run --cwd core build`.
Never: `env -C core rm -rf *.js …`. The shell expands the glob in its own folder before `env -C` moves, so zsh stops at a glob with no match there and deletes nothing. From another folder, write each path absolute.

## 3. Pack, then read the tarball

Run `env -C core bun pm pack`. It writes `core/cmodjs-core-<version>.tgz`.

### Check the tarball's file list against the change
`tar -tzf core/cmodjs-core-<version>.tgz` lists each module the change added under `package/`, and no module it renamed or deleted.

## 4. Unpack the tarball into the cmod plugin

Unpacking replaces the cmod plugin's installed `@cmodjs/core` and leaves `package.json` and `bun.lock` on the npm version. `bun add` of the tarball fails with a dependency loop.
Example: from the repository root, `tar -xzf core/cmodjs-core-<version>.tgz -C node_modules/@cmodjs/core --strip-components=1`.

IF the change edits `dependencies` in `core/package.json`:
### Run `bun add --no-save <dependency>@<range>` for each new dependency
Unpacking copies files only, so a dependency the published version lacks is missing until the next npm release.

IF the work is done with the change:
### Run `bun install --force` to put the npm version back

### Check the cmod plugin holds the new build
`diff -rq core/runtime node_modules/@cmodjs/core/runtime` prints nothing.

## 5. Run the end gate

The shell's `bun` is a function that turns `bun test` into `bun run test`. `env -C <folder> bun …` runs Bun itself. The root and `cli/` `test` scripts build this machine's `cmod` first, which their tests run. `cmod check` fetches `tsc` and `oxlint` into the cmod store under `HOME`, so it runs with a scratch `HOME`.

From the repository root, every command passes:
    bun run --cwd core check
    bun run --cwd cli check
    env -C . bun x tsc --noEmit
    env OXLINT_TSGOLINT_PATH=lint/node_modules/.bin/tsgolint lint/node_modules/.bin/oxlint --type-aware --deny-warnings src hooks setup tests
    env -C core bun test
    env -C <folder> bun test <each other test file the change touched>
    env HOME=<scratch home> bun run cli/src/main.ts check <mod>      (a mod on the tarball)

### Leave the whole lint, cli, and root suites to CI
The release workflow runs every suite on GitHub's runner before it publishes, and publishes nothing when one fails. The whole cli suite saturates the computer the person works on for minutes, and every session on it stalls meanwhile.
The core suite runs whole here, because it finishes in about a minute and every mod runs that package.
Never: the lint, cli, or root suite whole on the person's machine as a release step.

### Count `cmod check` as the gate's only run of Claude Code's validator
`cmod check` runs `claude plugin validate --strict`, which nothing else in the gate runs. It is also the only way a build-mode Agent reaches the validator, because the Harness refuses `claude` itself in build mode.

### Run `cmod check` on a mod whose `@cmodjs/core` is the tarball
`cmod check` runs `bun install` first, which puts the npm version back over an unpacked tarball. So in a scratch folder outside the clone, run `env CMOD_CORE=file:<clone>/core/cmodjs-core-<version>.tgz bun run <clone>/cli/src/main.ts new <name>`, use the changed API in its `src/mod.tsx`, and check that mod.
