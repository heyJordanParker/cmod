# cmod check loads a mod's dependencies before it reads the types

## Problem

An orchestrator runs `cmod check` before a release. For totalrecall it skips the type check and still ends with 0, so a release goes out with
no type check, and nothing fails. It happens on every run that has to write `.claude-plugin/types/`, such as in a fresh clone.
Source: #th_nee36c7y253q, hit in the release of #th_f5n5cwzg7dzq.

`tsc` needs the types that Claude Code writes into the mod's `.claude-plugin/types/`. `addClaudeApi` in `cli/tests/claude-code/claude.ts` starts Claude Code
once in a scratch home to have them written. It loads the mod beside a stand-in cmod plugin and no other plugin.

Claude Code writes no types for a mod whose listed dependency is not loaded. totalrecall lists cmod and oneclaude. Two starts of Claude Code
in fresh clones of totalrecall, with all else the same:

| Loaded beside totalrecall | `.claude-plugin/types/` |
| --- | --- |
| the stand-in cmod | not written |
| the stand-in cmod and a stand-in oneclaude | written |

## The cmod program, `cli`

### Capabilities

none. "A mod author can run every check on a mod, each failure with its fix (`cmod check`)" holds for a mod with a second dependency.

### Precedent

VS Code's extension architecture, as `cli/Module.md` says, with no new deviation.

### API changes

`cmod check` ends with 1 when it can not type-check a mod that has a `tsconfig.json`. It skipped the type check and ended with 0.

### Depends on

none

## Overlaps

`installedCopyFromFiles` in `cli/tests/claude-code/claude.ts` finds the copy of a plugin that this computer uses: the linked checkout first, then the enabled
one. `addClaudeApi` will call it, so no second search is added.

## UX changes

The type check's failure names the plugin that is missing and the command that installs it:

```diff
- – Compiling skipped: Claude Code wrote no .claude-plugin/types/ when cmod loaded totalrecall […]
+ ✘ totalrecall depends on oneclaude, which this computer does not have
+   fix: Install oneclaude with cmod install <owner/repo>, then run cmod check again.
```

## Architecture

1. **One system Precedent.** Yes. The change adds no part of its own.
2. **The Module's Precedent still holds.** Yes.
3. **From first principles.** The type check needs the types of the mod's dependencies. The mod's `plugin.json` holds which plugins those are, and
   each plugin's own `plugin.json` holds where its types are. Nothing is stored twice.
4. **Today's Architecture supports it.** Yes. The stand-in for cmod works this way already, and is the only one.

`addClaudeApi` makes one stand-in for each name `dependencyNames` reads from the mod's `plugin.json`:

- **cmod** keeps its stand-in as it is now.
- **Any other plugin** gets a stand-in with the `name`, `version`, and `types` of its installed copy's `plugin.json`, and a copy of the folder
  that holds those types. It gets no hooks and no dependencies, so a check never runs another plugin's code, and a dependency's own
  dependencies need no stand-in.
- **A plugin this computer does not have** ends the type check with the failure above.

`copyLinkedFiles` already turns each link into the scratch folder into a file, so the types stay after the scratch folder is deleted.

`checkCompiles` in `cli/src/commands/check.ts` reports an error of `addClaudeApi` as `fail` in place of `skip`, whatever the error is. A mod with no
`tsconfig.json` still skips.

- **The version of the installed copy is not compared.** Claude Code wrote the types beside a stand-in oneclaude 0.15.0, where totalrecall asks
  for 0.15.1 or newer. `tsc` then reports what the older types lack.

## Verification

- `cli/tests/check.test.ts`: a mod that lists cmod and a second plugin, with a stand-in Claude Code that writes types only when both are loaded.
  The type check passes. The test fails before the change.
- The same with no copy of the second plugin: the check ends with 1 and names it.
- The stand-in of the second plugin holds its types and no `hooks` folder.
- Real Claude Code: `cmod check` in a fresh clone of totalrecall runs `tsc`, and so does a second run that finds the folder there.
- Real Claude Code: a clone of totalrecall whose `.claude-plugin/types/oneclaude` links to a deleted folder gets its types back.
- `cmod check` in anyhost, rulebook, cmod-claude-code, cmod-web-ui, and cmod-herdr-ui, which list cmod alone, still runs `tsc`.

## Done when

In a clone of totalrecall with no `.claude-plugin/types`, `cmod check` prints that `tsc` found no type errors.

## Revisions

1. Each dependency gets a stand-in, and a type check that can not run fails.
