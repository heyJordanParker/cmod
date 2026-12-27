# Contributing to Claude Mod Manager

This guide runs Claude Mod Manager (cmod) from a checkout, runs the gate every change passes, and releases a new version.

## Run cmod from a checkout

In the clone's folder:

```sh
bun install --cwd cli
bun install --cwd core
bun install --cwd lint
bun cli/src/main.ts link .
```

`cmod link .` builds the cmod program into `~/.local/bin` and loads the checkout as the cmod plugin in every Claude Code session, the running ones too, from a marketplace it writes in the clone's parent folder. The clone's own `.claude-plugin/marketplace.json` stays the release marketplace. The first time, it asks consent to put the cmod program in `~/.local/bin`: answer `y`. Link cmod before any mod, because `cmod link` of a mod first looks for the cmod plugin in Claude Code.

`cmod link .` refuses when `PATH` finds another `cmod` in a folder ahead of `~/.local/bin`, such as one `npm i -g @cmodjs/cli` installed: `PATH finds cmod at <path> ahead of ~/.local/bin, so the cmod program cmod installs would never run.` It also refuses a `~/.local/bin/cmod` that cmod did not make. Uninstall that `cmod`, such as with `npm uninstall -g @cmodjs/cli`, or put `~/.local/bin` before its folder in `PATH`, then run `bun cli/src/main.ts link .` again.

`types/` holds what Claude Code writes into a plugin's `.claude-plugin/types/`: `tsconfig.json`, `claude-code/`, `claude-code-tools/`, and `claude-code-mcp/`, which git tracks at the Claude Code version AGENTS.md names, so a fresh clone builds and runs every type check with no Claude Code installed. The build and the type checks read `claude-code/` and `claude-code-tools/`, and the `cmod new` tests copy all four into each new mod's `.claude-plugin/types/`. To move them to another Claude Code version, run this from the repository root, then run the gate and commit `types/`:

```sh
types/write-claude-code.sh <version>
```

The script installs that Claude Code into a scratch folder, loads the checkout in it with a config of its own, and copies the types it writes. The [Latest Claude Code workflow](.github/workflows/claude-code.yml) runs it daily with `latest` and runs every Linux suite on the result, so a Claude Code release that breaks cmod shows within a day.

To build a mod against library changes that are not on npm yet, run `bun run --cwd core build`, then `env -C core bun pm pack`, and set `CMOD_CORE=file:<clone>/core/cmodjs-core-<version>.tgz` before `cmod new`. Only a `.tgz` works: a folder installs as links into that folder, and `claude plugin validate --strict` refuses the mod. Then move out of the clone, such as with `cd ..`, before `cmod new`, so the new mod is not created inside the cmod checkout.

## Run the gate

Every command passes, from the repository root:

```sh
bun run --cwd lint test
env -C core bun run test
bun run --cwd core check
bun run --cwd cli test
bun run --cwd cli check
bun run test
env -C . bun x tsc --noEmit
env OXLINT_TSGOLINT_PATH=lint/node_modules/.bin/tsgolint lint/node_modules/.bin/oxlint --type-aware --deny-warnings src hooks setup tests
```

- `lint/` holds the repository's own lint rules and the pinned `oxlint` that every check runs. Its tests run on Node 22 or newer, because oxlint's rule tester refuses Bun.

Then make a mod on the packed library in a scratch folder outside the clone, and check it:

```sh
env -C core bun pm pack
env -C <scratch> CMOD_CORE=file:<clone>/core/cmodjs-core-<version>.tgz bun run <clone>/cli/src/main.ts new <name>
env HOME=<scratch home> bun run cli/src/main.ts check <scratch>/<name>
```

- `cmod check` fetches `tsc` and `oxlint` into the cmod store under `HOME`, so it runs with a scratch `HOME`.
- `cmod check` runs `claude plugin validate --strict`, which nothing else in the gate runs.
- A mod runs the packed `@cmodjs/core`, never `core/src/`, so the mod is made from the tarball. The `/repack-core` Skill in `.claude/skills/` holds the whole Process.

## Release

`.claude-plugin/plugin.json`, `package.json`, `core/package.json`, and `cli/package.json` share one version, which is the version of the cmod program too. To release:

1. Raise the version in all four files to the same new version, and `coreVersion` in `core/src/records.ts`, which a bundled mod reports when someone copies its error. A core test fails while it differs from `core/package.json`. The version comes in on the release thread's branch.
2. Once the thread is accepted, push that branch to `main`, and then push the same commit as `release-<version>`. The push of `release-<version>` releases, and a push to `main` releases nothing.

The [release workflow](.github/workflows/release.yml) then runs on GitHub:

1. It fails when the four versions differ.
2. On Linux, it tests the lint rules in `lint/` and `@cmodjs/core`, checks `@cmodjs/cli`, checks and builds `@cmodjs/core` on the types in `types/`, and tests `@cmodjs/cli`.
3. On Linux, it unpacks that `@cmodjs/core` into the cmod plugin's `node_modules` and tests the cmod plugin on it.
4. On macOS, at the same time, it runs the tests that reach code only macOS runs: the keychain, the device a Mac reads, the launcher's macOS build, and `cmod try`'s Claude Code credentials.
5. Once both pass, on Linux, it publishes `@cmodjs/core` and `@cmodjs/cli` to npm through npm trusted publishing, with provenance.
6. It releases the cmod plugin on GitHub with `cmod publish`, which bundles that `@cmodjs/core` into the plugin's hooks module, builds the cmod program for each machine, attaches the builds to the release, and pushes the `release` branch that Anthropic's plugin directory follows.

Each step skips what is already done: a version npm already has, or a tag that already exists. So pushing again finishes a release that stopped halfway. Steps 5 and 6 also skip when `main`'s `.github/workflows/` changed since the run's commit, because GitHub refuses the workflow token a tag whose `.github/workflows/` differs from `main`'s, and `concurrency: release` queues the run for that `main`, which releases instead. The [Test workflow](.github/workflows/test.yml) runs every suite on each push to `main` and to a thread's branch.

The workflow's GitHub release holds a link to the commits, opened by a `## Breaking changes` list that `cmod publish` builds from each `BREAKING CHANGE:` footer and each `!` commit, such as `feat!:`, since the last tag. A commit that changes what a mod author writes carries both. Once the workflow finishes, write what the version lets people do from the commits since the last tag, with each breaking change's before and after, and set it with `gh release edit v<version> --notes-file <file>`. The `/release` Skill in `.claude/skills/` runs every step, the changelog included.

A package never published before needs one manual publish, and npm trust for the workflow, before the workflow can publish it. Run these in the package's folder, `core/` or `cli/`:

```sh
npm publish
npm trust github <package> --repository heyJordanParker/cmod --file release.yml --allow-publish
```
