# cmod manages mods through the harness

## Problem

Nineteen `cmod` commands, `install` and `publish` among them, run `claude plugin` and write Claude Code's settings, hotkeys, and rules files themselves. So cmod manages mods for Claude Code alone, and cmod-claude-code keeps its own copy of the same files, `cli/src/cmod/`, that drifts with each cmod fix. `claude.ts` differs in 169 lines today.

It hurts the developer of cmod and cmod-claude-code, who fixes each Claude Code change twice. Jordan ordered it on 2026-12-17 in session d784a290: cmod "doesn't know about claude code or mention claude code". The harness Proposal in #th_tjel3u2ojqvt, which Jordan approved, names the methods. Source: #th_npsrr3lhgkjs. cmod-claude-code's half is #th_u3ipbggjzwjd.

## Modules

- The cmod program (`cli/Module.md`): `cmod/Harness` gains the plugin methods, and the program depends on the harness's program for every command.
  - Capabilities: install, update, remove, list, turn off and on, try, options, hotkeys, new, link, watch, check, publish. None is added or lost.
  - Depends on: `@cmodjs/core`, and the program of one harness mod, which cmod's own install brings.
- cmod-claude-code (`Module.md`, in its own repository): its program answers the same methods for Claude Code.
  - Capabilities: one line is added there, "cmod installs, links, checks, and publishes mods for Claude Code through this mod's program".
  - Depends on: cmod, as today.

Overlaps: how Claude Code installs a plugin and where it keeps settings is claimed by both today. cmod-claude-code owns it, and cmod's copy is deleted.

## Capability changes

```diff
- A person can install, update, and remove any Claude Code plugin, and cmod runs a mod's install and uninstall steps with it
+ A person can install, update, and remove any plugin of their harness, and cmod runs a mod's install and uninstall steps with it
- A person can list every plugin Claude Code has and what cmod set up for each
+ A person can list every plugin their harness has and what cmod set up for each
```

The words change and the acts do not. Every command keeps its arguments, its output, and its exit code.

## UX changes

Installing cmod downloads one program more, on a computer whose cmod-claude-code is missing or older than this cmod needs:

```diff
  $ cmod list          <- the first command after an install or an update
  Downloading cmod 34.0.0
+ Downloading cmod-claude-code 0.2.0
```

- Today that first command downloads cmod, 98 to 118 MB. It will download the harness's program with it, 93 to 113 MB more.
- Every later command works offline, as today. A computer that is offline during the install gets neither program, as it gets no cmod today.
- A mod author's CI that installs `@cmodjs/cli` downloads both, once per run, where it downloads cmod once per run today.

## Precedent

Docker Engine and its OCI runtimes, the Module's recorded Precedent (`cli/src/harness/Precedent.md`):

- `runc` is a program that `docker` runs. `cmod-claude-code` is the program `cmod` runs.
- Docker's packages install a pinned `runc` with `docker`, and no `docker` command fetches one. A cmod release pins one cmod-claude-code release, and cmod's launcher, `cli/bin/cmod`, installs its program in the step that installs cmod. No command fetches one.
- `docker info` names the default runtime once. cmod names its default harness in one constant.

- Deviation: one program answers a command over its standard input and output, and `cmod serve` over the socket, where `runc` takes arguments <- `cmod publish` runs in CI, where no `cmod serve` runs, and one typed interface serves both

## Architecture

**How a command reaches the harness.** `withHarness` in `cli/src/harness/command.ts` starts `cmod-claude-code serve --stdio` and calls `cmod/Harness` on it. This is the only way a command reaches the harness, with or without `cmod serve`. `cmod serve` keeps the connection it has.

**One program per computer.** The harness's program is one file, `programs/cmod-claude-code` in the cmod store, the file cmod-claude-code's own setup writes today. `cmod serve` and every command run that file, so one version writes Claude Code's files.

- The launcher replaces the file only when it is missing or older than the pin.
- cmod-claude-code's setup replaces it only when it is older than its own version, so an older plugin never puts an older program back.
- A replaced file stops the running copy, and `cmod serve` starts the new one, as `cmod setup` does for every mod's program today.
- Which build runs while a checkout is linked is #th_2gbjvaujbor7, a fix of its own that ships before step 3.

**The methods `cmod/Harness` gains.** Plugins:

```ts
plugins(in?: Folder): Plugin[]            // built-ins, links, and session copies too
changePlugin(change: PluginChange): void  // install, update, remove, enable, disable, autoUpdate
configurePlugin(plugin: Plugin, options: Options): void
link(checkout: Folder): Plugin
unlink(checkout: Folder): boolean
```

A mod author's checkout:

```ts
validate(checkout: Folder, use: 'link' | 'release'): Refusal | null
test(checkout: Folder): Refusal | null    // the harness's own test kit
types(checkout: Folder): File[]           // the harness's API, which the author's tsc reads
pluginFiles(checkout: Folder, use: 'link' | 'release'): File[]
```

A person's own files:

```ts
changeSettings(mod: Mod, changes: SettingChange[]): void   // [] puts back what was there
hotkeys(): Hotkey[]                                        // each key and what it runs now
bindKeys(mod: Mod, keys: Hotkey[]): { bound: Hotkey[]; kept: Hotkey[] }   // [] unbinds
linkRules(project: Folder, mods: Plugin[]): LinkedRules[]  // exactly these mods' rules
configRoot(): Folder
```

- The names are the approved list's. `test`, `types`, and `hotkeys` are new, because `cmod check` and `cmod hotkeys` read all three from Claude Code today. `home` answered the same folder as `configRoot`, so it is not built.
- `pluginFiles` and `types` return text and write nothing. `cmod check` writes it, and `cmod publish` fails on a difference, as each does today. For a release, `pluginFiles` answers the bundled hooks module and its `hooks.json` too, and `cmod new` writes what it answers for an empty mod. So no file of `.claude-plugin/` or `hooks/` is named in cmod.
- A `Plugin` says `isAutoUpdated` and its `source`, so `cmod setup` prints that it turned updates on only when they were off.
- `linkRules` makes the project hold the rules of the mods it is given and of no other mod. `cmod teardown` leaves the mod out, and `cmod try` adds its own.
- `changePlugin` takes the marketplace steps in: adding one and pinning a release are how Claude Code installs, so no cmod command names a marketplace.
- `cmod try` calls `launch` with `isTrial: true` and runs the command line it gets in the person's terminal. The harness puts its settings back when that process ends.

**Files.**

```text
cli/bin/cmod             ~ installs the pinned harness program with cmod
cli/src/
├── harness/command.ts   + withHarness
├── harness/fake.ts      ~ answers the new methods from a folder, for cmod's tests
├── arguments.ts         + jsonOf, pairOf, and the metadata flags, moved from claude.ts
├── claude.ts            - deleted, 540 lines
├── settings.ts          - deleted, 383 lines
├── rules.ts             - deleted
├── commands/publish.ts  ~ takes the hooks bundle from pluginFiles
└── plugin.ts            ~ keeps package.json, loses .claude-plugin/plugin.json
```

**Order.** Each step is a release that works alone:

1. cmod releases the methods' types as optional members, and `connect({ stdio: true })` in `@cmodjs/core/rpc.js`.
2. cmod-claude-code releases a program that answers them, with cmod's newest code in place of its copy. Its tests take over cmod's tests that run a fake `claude`.
3. cmod pins that release, switches each command, deletes its own code, and makes the methods required. This is a major version, because another harness mod must answer them.

An install never fails in the swap: until step 3 cmod runs its own code, and from step 3 the harness's program is on the computer before the first command runs. The launcher checks its SHA-256 as it checks cmod's. The release workflow, which runs cmod from source, installs the pinned program in a step of its own.

**Not in this Plan.** `history.ts` still reads Claude Code's transcripts, which #th_cq26fexajiyo owns. The variables `CLAUDE_CODE_SESSION_ID` and `CLAUDE_CONFIG_DIR` stay until #th_5fu66teqz4ly, which owns the session's host. A choice between two harnesses waits for a second one.

## Verification

- The commands: `bun test` in `cli/` passes with every plugin command run on the fake harness, and no test starts `claude`.
- The adapter: in cmod-claude-code, the moved tests pass on the program, `install`, `link`, `check`, `options`, `hotkeys`, `rules`, `try`, and `publish` each.
- The install: on a new home with only the cmod plugin, `cmod install heyJordanParker/roles` downloads both programs, then installs, and `cmod list` with the network off shows roles.
- One program: on a home where `cmod serve` runs an older cmod-claude-code, the install replaces its program. The older process then ends without a restart of `cmod serve`, and its replacement answers `cmod sessions harnesses` with the pinned version, as `cmod list` does.
- No `cmod serve`: `cmod publish --dry-run` passes in the release workflow.
- The same result: `cmod list --json` prints the same bytes before and after step 3 on this Mac.

## Done when

- `cmod install`, `link`, `check`, and `publish` work as before on this Mac, devbox, and Mac Studio, shown by running each once there.
- `grep -rE "claude plugin|settings\.json|keybindings\.json|\.claude/|\.claude-plugin|hooks\.json" cli/src` prints nothing.
- `cli/src/claude.ts`, `settings.ts`, and `rules.ts` are gone, and cmod-claude-code's copy is the only one.
