# cmod names no harness

One plan for what is left of the harness Proposal Jordan approved in #th_tjel3u2ojqvt. Every cmod and
cmod-claude-code thread on this work is closed into it.

## Problem

cmod still knows Claude Code in six places, and the first is a dependency on its own adapter:

1. `cmod serve` starts the program `cmod-claude-code` by name, because `claude-code` is the built-in
   value of `CMOD_HARNESSES`, and 10 files fall back to `claudeCodeHarness`.
2. `cli/src/history.ts` parses Claude Code's transcripts for every list, search, and read.
3. Nineteen commands, `install` and `publish` among them, run `claude plugin` and write Claude Code's
   settings, hotkeys, and rules files.
4. `core/src/claude-code/` binds a mod to Claude Code's `$`, inside the library every mod bundles.
5. cmod draws its Sidebar, Settings, Log, and History in Claude Code.
6. Its docs, Skills, rules, and site call it a Claude Code tool.

104 files in `cli/src` and `core/src` name Claude Code, the count of 12-20.

Source: Jordan, #th_npsrr3lhgkjs-30vs: "cmod should NOT depend on its adapters. that's what harness &
client agnostic means".

## Modules

- The cmod program (`cli/`): `Module.md` loses "Claude Code" from what it manages.
  - Capabilities: the lines below. Every other one stays.
  - Depends on: cmod core alone. An adapter depends on it.
- cmod core (`core/`): `cmod/Harness` gains `sessions`, `changes`, and `messages`.
  - Capabilities: "a harness's mod answers cmod/Harness".
  - Depends on: nothing new.
- cmod-claude-code: registers itself, answers every `cmod/Harness` method, and holds the binding.
  - Depends on: cmod, as its `plugin.json` says today.

Overlaps: Claude Code's plugins, settings, transcripts, and hooks are claimed by both today.
cmod-claude-code owns them, and cmod's copies are deleted.

## Capability changes

None with an adapter installed. The words "Claude Code" become "their harness" in the Capability lines on
installing and listing plugins.

Without one, cmod manages and reads no session, as Jordan approved in #th_tjel3u2ojqvt-2il1pj: "cmod alone
starts and reads no Claude Code session".

## UX changes

```diff
  Installing a mod in Claude Code: the same one command. It brings the adapter, as it brings cmod today.
    /plugin install <mod>@<marketplace>
  Installing cmod alone, as a mod's author does:
-   /plugin install cmod --marketplace heyJordanParker/cmod
+   /plugin install cmod-claude-code --marketplace heyJordanParker/cmod
  A computer with cmod and no adapter:
+   $ cmod list
+   No harness is set up here. Install its cmod adapter with the harness's own plugin command.
  A mod's workflow that runs cmod publish: one step more, which installs the adapter.
  A mod's author: package.json holds the version. cmod check moves it there once.
```

## Precedent

Docker Engine and its OCI runtimes for the harness, as `cli/src/harness/Precedent.md` records:

```text
"runtimes" in daemon.json       -> the adapters in cmod's store
runsc install                   -> an adapter's setup writes itself there
docker -> dockerd -> runc       -> a command -> cmod serve -> the adapter, and no other path
LogDriver.ReadLogs, with Since  -> changes(native, { after })
```

VS Code's extension architecture for mods, as `cli/Module.md` records:

```text
import * as vscode from 'vscode'  -> import from '@cmodjs/core'   types here, the host supplies the rest
package.json's version            -> package.json's version
```

- Deviation: `messages(places)` reads single entries again, where `ReadLogs` only streams <- a search shows
  a message's text, and keeping all of it would copy 32.7 GB of transcript lines into the index
- Deviation: the index keeps what `changes` answers <- a person searches every past session at once

## Architecture

**An adapter registers itself.** Its `package.json` names its harness:

```json
"cmod": { "program": "cmod-claude-code", "harness": "claude-code" }
```

`cmod setup` keeps `harness` in the mod's install record, beside `program`. That record is the
registration. `cmod serve` starts the program of each record that has one. `CMOD_HARNESSES`,
`claudeCodeHarness`, and every fallback to it are deleted. With several adapters, `--harness` picks one.

**The first adapter arrives through its harness.** Every mod's plugin file for Claude Code will list
`cmod-claude-code`, which lists `cmod`. The adapter writes that file, so no file of cmod names it. In CI,
the adapter's own `cmod-claude-code install` writes the record.

**One path.** A command asks `cmod serve`, which asks the adapter. A command that finds no `cmod serve`
starts it, in CI too. `connect({ stdio: true })`, which 33.5.0 added for a second path, is deleted.

**A version comes from `package.json`.** No mod of ours has one there today. `cmod check` copies it from the
plugin file once, and the adapter writes the plugin file from then on. An installed mod that still lacks it
is asked of the adapter. The adapter's own `package.json` has it from step 2, so the first setup reads it.

**An adapter is removed last.** `cmod teardown` runs every act through the adapter first: hotkeys, settings,
and rules. The program and the record go last. For the adapter's own removal the program is cmod's copy in
its store, so it still runs after the harness deleted the plugin.

**Mods keep their imports.** `hooks/register.ts` imports `@cmodjs/core/register.js` and tests import
`@cmodjs/core/testing.js`, as today. Core keeps their types. When cmod builds, links, or tests a mod, the
adapter supplies the code behind them, as VS Code supplies `vscode`. `pluginFiles` answers the bundle.

**The plugin methods** are the approved list's, and 33.5.0 has their types.

**The index reads through the adapter.** The approved `messages(session, after)` becomes three methods, as
#th_cq26fexajiyo-30yd told Jordan, because search also needs turns, subagents, and compactions:

```ts
sessions(): readonly { native: string; revision: string }[]
changes(native: string, options: { after: string | null }): ChangePage
messages(places: readonly string[]): readonly (Message | null)[]
type ChangePage = { changes: readonly { change: SessionChange; place: string | null }[]
  session: SessionFacts; cursor: string; isRestart: boolean; isLast: boolean }
```

- A place is the adapter's own text. cmod stores it and hands it back.
- The index writes a page and its cursor in one transaction, and asks again after a stop between the two.
  An adapter keeps the state of the last cursor asked and of the one it answered.
- `isRestart` reads a session again. The old rows stay in the list and the search until `isLast`.
- The switch hands the adapter the offsets cmod holds, so no session is read again from its start.

**Docs.** README.md, CONTRIBUTING.md, `core/docs/`, the four Skills, `rules/`, and `site/` describe any
harness. What an agent needs of Claude Code, the Facts of AGENTS.md included, moves to cmod-claude-code.

**The cmod plugin** stays, and the adapter builds it as it builds any mod. Its deletion, and that of the
original drawings in roles, totalrecall, oneclaude, and cmod, is for Jordan to approve apart, after his review of the new ones.

**Order.** Each step is a release that works alone:

1. cmod: `harness` in the record, the version from `package.json`, the read methods' types, and commands
   that go through `cmod serve`. Until an adapter registers, `cmod serve` starts today's.
2. cmod-claude-code: registers itself, and answers the read and plugin methods.
3. cmod, a major version: commands and the index use the adapter. `claude.ts`, `settings.ts`, `rules.ts`,
   the parser in `history.ts`, and step 1's fallback are deleted.
4. The binding and the test kit's fake Claude Code leave core, and the docs move.
5. cmod's screens are deleted, and with them the UI every mod draws through cmod: `mod.views`, `mod.pages`, `mod.widgets`,
   `cmod/UI`, `cmod/ComputerViews`, and `cmod ui`. Jordan, in #th_tjel3u2ojqvt-2o00pj: "we're deleting ui from cmod; mods can have
   their own UI if they want". It waits until nothing he uses is drawn through it:
   - cmod-claude-code draws the screens in Claude Code, and Jordan has reviewed them (#th_xyvrjmudqg4r), from the answers cmod adds
     in #th_bixyydq2p6ii.
   - oneclaude no longer calls `mod.views.add` and `mod.widgets.add` (#th_7x3btd4vsg76), nor anyhost (#th_53egbzx24sgv), nor
     rulebook (#th_nsgrcarj4hy5).
   - Herdr draws what it shows from each mod's own API.
   - No running session on a computer has a cmod plugin from before the release that draws no screens. Such a session asks `cmod/UI` for its
     Settings, History, and Sidebar, so without it their keys would open nothing until a reload. The same release moves those three
     keys, with any combo the person chose, to cmod-claude-code's commands.

## Verification

1. The test harness registers from its own `package.json` and runs every command's test, with nothing named
   `claude-code` on the computer.
2. On a new home, `/plugin install roles@<marketplace>` alone brings the adapter and cmod, and `cmod list`
   shows roles. After `cmod remove cmod-claude-code`, its rules, settings, and hotkeys are gone.
3. On this Mac, before and after step 3: `cmod list --json` prints the same bytes. The last 50 messages of a
   328 MB session take at most 0.05 s, a search 0.4 s, `cmod sessions list` 0.9 s, and `cmod list` 0.8 s,
   which are today's times.
4. Every mod installed here loads in one live session, and the same three sessions read the same before and
   after, each difference fixed or given a reason.
5. `cmod publish --dry-run` passes in CI after `cmod-claude-code install`.
6. One lint refuses `claude` in every file of the repository but `CLAUDE.md` files, `CHANGELOG.md`,
   `docs/plans/`, and `.claude-plugin/`, which the adapter writes. It runs from step 1 with a falling count.

## Done when

- That lint passes at 0 files. It is the one measure, and counts 104 in `cli/src` and `core/src` today.
- Every `cmod` command works as before on this Mac, devbox, and Mac Studio.
