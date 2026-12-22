# cmod names no harness

One plan for what is left of the harness Proposal Jordan approved in #th_tjel3u2ojqvt. It replaces
the plans of #th_npsrr3lhgkjs and #th_cq26fexajiyo, and holds #th_5fu66teqz4ly.

## Problem

cmod still knows Claude Code in five places, and one of them is a dependency on its own adapter:

1. `cmod serve` starts the program `cmod-claude-code` by name, because `claude-code` is the built-in
   value of `CMOD_HARNESSES`, and 10 files fall back to `claudeCodeHarness`.
2. `cli/src/history.ts` parses Claude Code's transcripts for every list, search, and read.
3. Nineteen commands, `install` and `publish` among them, run `claude plugin` and write Claude Code's
   settings, hotkeys, and rules files.
4. `core/src/claude-code/` binds mods to Claude Code's `$`.
5. cmod draws its Sidebar, Settings, Log, and History in Claude Code.

So cmod works with one harness, and an adapter cannot be added without a change to cmod.

Source: Jordan, #th_npsrr3lhgkjs-30vs: "cmod should NOT depend on its adapters. that's what harness &
client agnostic means".

## Modules

- The cmod program (`cli/`): `Module.md` loses "Claude Code" from what the program manages.
  - Capabilities: the two lines below. Every other one stays.
  - Depends on: cmod core alone. An adapter depends on it.
- cmod core (`core/`): `cmod/Harness` gains `sessions`, `changes`, and `messages`. `register` moves out.
  - Capabilities: "a harness's mod answers cmod/Harness".
  - Depends on: nothing new.
- cmod-claude-code: registers itself, answers every `cmod/Harness` method, and ships `register`.
  - Depends on: cmod, as its `plugin.json` says today.

Overlaps: Claude Code's plugins, settings, transcripts, and hooks are claimed by both today.
cmod-claude-code owns them, and cmod's copies are deleted.

## Capability changes

```diff
~ A person can install, update, and remove any plugin of their harness.     It said Claude Code.
~ An agent can list and search sessions while their adapter is stopped. Reading a message's text needs
~   that adapter, as starting and ending its sessions do.
```

## UX changes

```diff
  A computer with cmod-claude-code: nothing. Jordan's three have it.
  A computer with cmod and no adapter:
~   cmod install, list, link, check, and publish say that no harness is set up here, and how to add one.
  A session whose adapter is stopped, off, or removed:
~   cmod sessions read names the adapter to turn on, where it shows the text today.
~   A search row shows the session, its time, and the adapter to turn on, where it shows the text today.
```

The transcripts stay on disk, so the text is back once the adapter runs.

## Precedent

Docker Engine and its OCI runtimes, as `cli/src/harness/Precedent.md` records.

```text
"runtimes" in daemon.json          -> the adapters cmod's store holds
runsc install                      -> an adapter's setup writes itself there
"default-runtime"                  -> the one registered, or --harness when there are several
an unknown runtime is refused      -> a command says no harness is set up here
LogDriver.ReadLogs, with Since     -> changes(native, { after })
```

gVisor's `runsc install` writes `runsc` into Docker's own configuration. Docker names no runtime it does
not hold there, and downloads none.

- Deviation: `messages(places)` reads single entries again, where `ReadLogs` only streams <- a search shows
  a message's text from 73 GB of history, and the index keeps places, not text
- Deviation: the index keeps what `changes` answers <- a person searches every past session at once
- Deviation: an adapter answers over its standard input and output for a command, and over the socket for
  `cmod serve` <- `cmod publish` runs in CI, where no `cmod serve` runs

## Architecture

**An adapter registers itself.** Its `package.json` says which harness it adapts:

```json
"cmod": { "program": "cmod-claude-code", "harness": "claude-code" }
```

`cmod setup` runs for every mod, and keeps `harness` in the mod's install record, beside `program`. That
record is the registration. `cmod serve` starts the program of each record that has one, and
`cmod teardown` takes it away. In CI the adapter's own `cmod-claude-code install` writes the same record.
`CMOD_HARNESSES`, `claudeCodeHarness`, and every fallback to it are deleted.

**A command uses the adapter that is registered.** `withHarness` in `cli/src/harness/command.ts` reads the
records, starts that program with `serve --stdio`, and calls `cmod/Harness` on it. With several,
`--harness` names one. With none, the command fails and says so. cmod downloads no adapter, pins no
version, and has no adapter's name in its code. An adapter too old to have a method is refused with the
version it has and `cmod update <its mod>`.

**Setup reads no harness's file.** `cmod setup` takes a mod's name and version from `package.json`, so it
can set up the first adapter while none is registered.

**The plugin methods** are the approved list's, and 33.5.0 has their types: `plugins`, `changePlugin`,
`configurePlugin`, `link`, `unlink`, `validate`, `test`, `types`, `pluginFiles`, `changeSettings`,
`hotkeys`, `bindKeys`, `linkRules`, and `configRoot`.

**The index reads through the harness.** The approved `messages(session, after)` becomes three methods,
because the index also needs turns, subagents, and compactions:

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
- `changes` answers a session's title, model, color, agent, and folder. `list` answers its process.

**Order.** Each step is a release that works alone, and each needs the one before it:

1. cmod: `harness` in `package.json` and the record, and the three read methods as types. `cmod serve`
   starts what is registered, and falls back to today's name only when nothing is.
2. cmod-claude-code: registers itself, and answers the read and plugin methods.
3. cmod, a major version: every command and the index go through the adapter. The fallback of step 1,
   `claude.ts`, `settings.ts`, `rules.ts`, and the parser in `history.ts` are deleted.
4. `register` and the test kit's fake Claude Code leave core for `@cmodjs/claude-code`, which is on npm.
   A mod changes one import in two files.
5. cmod's screens are deleted, once cmod-claude-code draws the Sidebar, Settings, Log, and History.

## Verification

1. A second adapter proves the claim. The test harness registers itself from its own `package.json`, and
   `cmod serve` starts it, with nothing named `claude-code` on the computer.
2. With no adapter registered, `cmod list` fails and names no adapter. With two, it asks for `--harness`.
3. The cli suite passes on the test harness, and starts no `claude`.
4. On this Mac, `cmod list --json` prints the same bytes before and after step 3. A sweep, a search, and a
   read of a 170 MB session take no longer, measured in turns.
5. With cmod-claude-code's program paused, a list answers, a search matches the same messages, and a read
   fails within 1 s and names it.
6. `cmod publish --dry-run` passes in CI after `cmod-claude-code install`.
7. A lint in `core/.oxlintrc.json` and `cli/`'s own refuses `claude`, `.claude`, and `CLAUDE_` in any file
   of `cli/src` and `core/src`.

## Done when

- `grep -riE "claude" cli/src core/src` prints nothing.
- Every `cmod` command works as before on this Mac, devbox, and Mac Studio.
- An adapter for another harness works with no change to cmod, shown by the test harness.
