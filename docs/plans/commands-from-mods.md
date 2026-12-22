# A mod's own command in cmod

## Problem

A mod with a program ships it as a second command on PATH, such as `totalrecall import`. `cmod --help`
never names it, so a person or an agent has to know it exists.

Source: Jordan, 12-17: "cmod doesn't have an extension point for CLI commands - and we need one no
matter what #2 does". Jordan, 12-22, on the earlier design, where a mod chose any command name and a
second mod with the same name failed its setup: "would a consumer who installed two mods be hard
blocked from using them? that sounds dodgy as hell". It would have been, because a mod whose setup
fails never starts.

## Modules

- The cmod program (`cli/`): `Module.md` gains the Precedent of its command line, below.
  - Capabilities: the lines below.
  - Depends on: cmod core.
- cmod core (`core/`): no change to its `Module.md`. A mod's `package.json` gains one key.
  - Capabilities: the line below.
  - Depends on: nothing new.
- totalrecall: its `package.json` gains the key, in its own release (#th_g2ol5jqyen4b).

Overlaps: none. A mod's program stays the one place its arguments and its `--help` are written.

## Capability changes

`cli/Capabilities.md`:

```diff
+ A person or an agent can run a mod's program as `cmod <mod>`, and see it in `cmod --help`.
```

`core/Capabilities.md`:

```diff
+ A mod author can offer the mod's program as a cmod command (`cmod.command` in `package.json`).
```

## UX changes

In a terminal:

```diff
- $ totalrecall import
+ $ cmod totalrecall import
  $ cmod --help
    ...
+
+ From your mods:
+   totalrecall   Bring your past chats into total recall.
```

Two mods never compete for a command, because the command is the mod's own name. A mod you turned off
says so:

```diff
+ totalrecall is off. Turn it on with cmod enable totalrecall.
```

## Precedent

GitHub's command line, `gh`, and its extensions: https://cli.github.com/manual/gh_extension. It is the
system a command line copies when others add commands to it.

```text
an extension's repository, gh-<name>  -> a mod with a program
gh <name> <arguments>                 -> cmod <mod> <arguments>
the extension reads its arguments     -> the mod's program reads its arguments
"Extension commands" in gh --help     -> "From your mods" in cmod --help
gh's own command wins a name          -> cmod's own command wins a name
```

- Deviation: a mod is listed only when its author wrote a line for it, where `gh` lists every extension
  <- cmod-claude-code's program serves cmod, and no person runs it
- Deviation: a mod named like one of cmod's own commands still installs and works, where `gh` refuses it
  <- a command's name never stops a mod

`Module.md` names VS Code for the program today. VS Code's `code` command takes no commands from
extensions, so it answers nothing here.

## Architecture

```json
"cmod": { "program": "totalrecall", "command": "Bring your past chats into total recall." }
```

- `core/src/records.ts`: `readSteps` reads `command`, one line of text, and `InstallRecord` keeps it.
  `command` without `program` is an error that names both keys.
- `cli/src/main.ts`: a name that is none of cmod's own is looked up in the records. When that mod has
  a `command`, cmod runs `<store>/programs/<program> <arguments>` with the terminal's own input and
  output, and exits with its code. `--help` goes to the program too.
- `cmod --help` reads the records and nothing else, so it stays at 0.02 s, and prints no `From your mods`
  when no mod has a command.
- Whether the mod is on is asked of `plugins` in `cmod/Harness`, so this ships after step 2 of
  #th_tjel3u2ojqvt. A mod that is off keeps its line in `--help`, because the list waits on nothing.
- `cmod check` tells an author whose mod is named like one of cmod's own commands that `cmod <name>` runs
  cmod's.
- `cmod remove` deletes the record, and the command with it.
- `core/docs/install-steps.md` documents the key.

## Verification

- `cli/tests/mod-commands.test.ts` sets up a mod whose program prints its arguments: `cmod demo a --help`
  prints `a --help` and exits with the program's code, and `cmod --help` lists `demo`. After
  `cmod remove`, `cmod demo` answers `"demo" is not a command`.
- The same file: a mod named `list` sets up and starts, and `cmod list` is still cmod's.
- The same file: with the mod off, `cmod demo` says so and how to turn it on.
- `cmod --help`, `cmod --version`, and `cmod board --help` keep today's 0.02 s, by `cli test:speed`.
- `cmod demo` starts the program within 0.25 s, from Jordan's "everything runs in sub 250ms unless it has
  a good reason to".

## Done when

- On this Mac, `cmod totalrecall import --help` prints what `totalrecall import --help` prints, and
  `cmod --help` lists totalrecall with its line.
- Two mods that each offer a command both install, start, and run.
