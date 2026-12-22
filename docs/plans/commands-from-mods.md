# A mod adds its own `cmod` command

## Problem

`cmod` runs only the commands written into the cmod program, in the `commands` table of
`cli/src/main.ts`. A mod with something to run from a terminal ships a second command on the
person's PATH, such as `totalrecall import`, so a person or an agent must already know its name:
`cmod --help` lists none of them.

Source: Jordan, 12-17, kept in #th_guvdd4ccsqax: "cmod doesn't have an extension point for CLI
commands - and we need one no matter what #2 does".

## Modules

- The cmod program (`cli/`): no change to its `Module.md`. It runs a mod's command and lists it.
  - Capabilities: the new line below.
  - Depends on: cmod core, for the install records.
- cmod core (`core/`): no change to its `Module.md`. `package.json` `"cmod"` gains `commands`,
  and the install record keeps it.
  - Capabilities: the new line below.
  - Depends on: nothing new.

Overlaps: none. A mod's program stays on PATH under its own name, as today.

## Capability changes

`cli/Capabilities.md`:

```diff
+ A person or an agent can run a command a mod adds, and find it in `cmod --help`
+   (`cmod <the mod's command>`).
```

`core/Capabilities.md`:

```diff
+ A mod author can add a command to `cmod` that the mod's program runs (`cmod.commands`).
```

## UX changes

The program has no `UX.md`. In a terminal, once totalrecall declares `import-chats`:

```diff
- $ totalrecall import go
+ $ cmod import-chats go
  $ cmod --help
    ...
    program     Run one copy of a mod's program for every session.
    download    Download a program for an install script: fetch, check, unpack.
+
+ From your mods:
+   import-chats   Bring past Claude Code, Codex, Claude.ai, and ChatGPT chats into totalrecall.
```

`totalrecall import` keeps working. `cmod remove totalrecall` takes the line away. While the mod is off
the line stays, and the command says why it does not run:

```diff
  $ cmod disable totalrecall
  $ cmod import-chats go
+ totalrecall adds "import-chats", and it is off. Turn it on with cmod enable totalrecall.
```

On a computer with no harness's adapter, `cmod import-chats` answers the line every command answers
there, which Jordan approved in #th_tjel3u2ojqvt.

## Precedent

VS Code's `contributes.commands`, from the Module's Precedent, VS Code's extension
architecture: an extension's `package.json` declares each command with a `title`, the
application lists it without loading the extension, and running it runs the extension.
`cmod.hotkeys` already copies VS Code's `contributes.keybindings` in the same place and form.

- Deviation: a command runs the mod's program, not its hooks module, because a terminal has no
  Claude Code session to load one in.

## Architecture

A mod declares its commands beside its program:

```json
"cmod": {
  "program": "totalrecall",
  "commands": { "import-chats": { "title": "Bring past … chats into totalrecall." } }
}
```

`cmod import-chats <arguments>` runs `<store>/programs/totalrecall import-chats <arguments>` with the
terminal's own input and output, and exits with its code. `--help` goes to the program too.

- `core/src/records.ts`: `readSteps` reads `commands`, and `InstallRecord` keeps it, so
  `cmod` finds a command without opening a mod's folder. `commands` without `program` is an
  error that names both keys.
- `cli/src/commands/setup.ts`: writes `commands` into the record. It refuses a command that
  cmod or another set-up mod already has, naming which, as VS Code refuses a command id
  registered twice.
- `cli/src/main.ts`: a name outside `commands` is looked up in the records. cmod's own commands
  never read them, so they start as fast as today.
- `cmod --help` prints a second list, `From your mods`, one line per command: its name, its
  title, and its mod. With no such command it prints what it prints today.
- `cmod check` refuses a declared command that cmod itself has.
- `core/docs/install-steps.md` documents the key.

`cmod --help` reads the records and nothing else, so it needs neither `cmod serve` nor the adapter.
Running a mod's command asks `plugins` of `cmod/Harness`, through `cmod serve`, whether the mod is on.
Its type is on `main` since 33.5.0, and cmod-claude-code answers it in step 2 of #th_tjel3u2ojqvt, so this
ships after that step. With `cmod serve` not running, the command starts it, as every command does after
step 1 there.

- Deviation: a mod that is off keeps its line in `--help`, where VS Code hides it <- the list never
  waits on another program

`cmod remove` deletes the record, and the command with it.

totalrecall's orchestrator adds the declaration above in its own release, so the first real
command ships with this (#th_g2ol5jqyen4b).

## Verification

- `cli/tests/mod-commands.test.ts` sets up a mod whose program prints its arguments:
  `cmod demo a --help` prints `demo a --help` and exits with the program's code, `cmod --help`
  lists `demo`, and after `cmod remove` `cmod demo` answers `"demo" is not a command`.
- The same file: a second mod with the command `demo` is refused by `cmod setup`, naming the
  first mod, and `cmod check` refuses `check` as a command.
- The same file: with the mod off, `cmod demo` names the mod and how to turn it on.
- `cmod --help`, `cmod --version`, and `cmod board --help` keep today's 0.02 s, by `cli test:speed`.
- The question `cmod import-chats` asks before it runs takes at most 0.25 s, from Jordan's "everything
  runs in sub 250ms unless it has a good reason to". The same call through `cmod serve` to
  cmod-claude-code takes 0.06 to 0.09 s on this Mac, by `cmod sessions harnesses`. The first one after
  the adapter starts took 0.33 s, because it waits for that start.

## Done when

- On this Mac, `cmod import-chats` prints what `totalrecall import` prints, and `cmod --help` lists it
  with its title.
