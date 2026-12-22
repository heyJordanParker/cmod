# A mod's own command in cmod

## Problem

A mod with a program ships it as a second command on PATH, such as `totalrecall import`. `cmod --help`
never names it, so a person or an agent has to know it exists.

Source: Jordan, 12-17: "cmod doesn't have an extension point for CLI commands - and we need one no
matter what #2 does". Jordan, 12-22, on the earlier design, where a mod chose any command name and a
second mod with the same name failed its setup: "would a consumer who installed two mods be hard
blocked from using them? that sounds dodgy as hell". It would have been, because a mod whose setup
fails never starts.

## The cmod program

### Capabilities

The lines about a mod's program and `cmod` itself. The other 33 lines stay as they are.

```diff
  A mod author can run one copy of the mod's program for every session, or as a service (`cmod program`).
  A person can turn a plugin off and on again, keeping its setup (`cmod disable`, `cmod enable`).
+ A person or an agent can run a mod's program as `cmod <mod>`, and see it in `cmod --help`.
```

### Precedent

VS Code's extension architecture, whole, as `cli/Module.md` says. VS Code's `code` command takes no
commands from extensions, so this one Capability is a deviation, copied from GitHub's `gh` and its
extensions: https://cli.github.com/manual/gh_extension. `Module.md` gains it in its own form:

```diff
  # Deviations
+ - `cmod <mod>` runs the program of a mod that offers it, where VS Code's `code` runs no extension's
+   command. It works as GitHub's `gh <name>` runs the extension `gh-<name>`.
```

```text
gh <name> <arguments>                 -> cmod <mod> <arguments>
the extension reads its arguments     -> the mod's program reads its arguments
"Extension commands" in gh --help     -> "From your mods" in cmod --help
gh's own command keeps its name       -> cmod's own command keeps its name
```

- Two parts of `gh` stay out: it lists every extension, and it refuses to install one named like its own
  command. cmod lists a mod only when its author wrote a line for it, because no person runs
  cmod-claude-code's program, and a command's name never stops a mod from installing.

### API changes

```diff
+ cmod <mod> [arguments]     run the program of a mod that offers it
```

### Depends on

cmod core, and `cmod/Harness` for whether a mod is on.

## cmod core

### Capabilities

```diff
  A mod author can add a slash command, a tool, permission rules, a schedule, or a program.
+ A mod author can offer the mod's program as a cmod command (`cmod.command` in `package.json`).
```

### Precedent

VS Code's extension API, as `core/Module.md` says: an extension names what it adds in `package.json`.

### API changes

```diff
  "cmod": {
    "program": "totalrecall",
+   "command": "Bring your past chats into total recall."
  }
```

### Depends on

Nothing new.

## Overlaps

None. A mod's program stays the one place its arguments and its `--help` are written.

## UX changes

In a terminal:

```diff
- $ totalrecall import
+ $ cmod totalrecall import
  $ cmod --help
    ...
+ From your mods:
+   totalrecall   Bring your past chats into total recall.
```

Two mods never compete for a command, because the command is the mod's own name. A mod you turned off
says so:

```diff
+ totalrecall is off. Turn it on with cmod enable totalrecall.
```

A mod named like one of cmod's own commands, such as `list`, installs and works. `cmod list` stays cmod's,
`cmod --help` shows no second `list`, and the mod's program runs by its own name, as every mod's does
today. Its author hears it first: `cmod check` refuses `command` in a mod with such a name and says why.

## Architecture

- `core/src/records.ts`: `readSteps` reads `command`, one line of text, and `InstallRecord` keeps it.
  `command` without `program` is an error that names both keys.
- `cli/src/main.ts`: a name that is none of cmod's own is looked up in the records. When that mod has
  a `command`, cmod runs `<store>/programs/<program> <arguments>` with the terminal's own input and
  output, and exits with its code. `--help` goes to the program too.
- `cmod --help` reads the records and nothing else, so it stays at 0.02 s, prints no `From your mods` when
  no mod has a command, and leaves out a mod whose name is one of cmod's own commands.
- Whether the mod is on is asked of `plugins` in `cmod/Harness`, so this ships after step 2 of
  #th_tjel3u2ojqvt. A mod that is off keeps its line in `--help`, because the list waits on nothing.
- `cmod remove` deletes the record, and the command with it.
- totalrecall adds the key in its own release (#th_g2ol5jqyen4b).

## Verification

- `cli/tests/mod-commands.test.ts` sets up a mod whose program prints its arguments: `cmod demo a --help`
  prints `a --help` and exits with the program's code, and `cmod --help` lists `demo`. After
  `cmod remove`, `cmod demo` answers `"demo" is not a command`.
- The same file: a mod named `list` sets up and starts, `cmod list` is still cmod's, `cmod --help` names
  `list` once, and `cmod check` on that mod refuses its `command`.
- The same file: with the mod off, `cmod demo` says so and how to turn it on.
- `cmod --help`, `cmod --version`, and `cmod board --help` keep today's 0.02 s, by `cli test:speed`.
- `cmod demo` starts the program within 0.25 s, from Jordan's "everything runs in sub 250ms unless it has
  a good reason to".

## Done when

- On this Mac, `cmod totalrecall import --help` prints what `totalrecall import --help` prints, and
  `cmod --help` lists totalrecall with its line.
- Two mods that each offer a command both install, start, and run.
