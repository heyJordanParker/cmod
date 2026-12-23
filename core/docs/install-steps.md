# Install steps

A mod that changes the device, such as by adding a shell alias or downloading a program, names its install and uninstall steps in its `package.json`. The cmod program of Claude Mod Manager (cmod) runs the install step when the person installs the mod, and the uninstall step after the person removes it. The library never runs them.

## The cmod key

```json
{
  "cmod": {
    "install": "./setup/install.sh",
    "uninstall": "./setup/uninstall.sh",
    "program": "hello",
    "hotkeys": { "cycle": { "title": "Cycle the mode", "default": "shift+tab" } }
  }
}
```

Each key is optional.

- `install` is one shell command that sets the mod up.
- `uninstall` is one shell command that undoes it.
- `program` is the name of a program cmod downloads from the mod's GitHub release, and Claude Code then runs by its name. [Ship a program](#ship-a-program) explains it.
- `harness` names the harness that `program` adapts, such as `claude-code`. `cmod serve` then runs `<program> serve`, which provides `cmod/Harness` ([session.md](session.md#harnesses)), from the mod's setup until its removal. It goes with `program`.
- `hotkeys` is the hotkeys `defineMod` declares, which `cmod check` writes here so cmod binds them at install without loading the mod. [Hotkeys](#hotkeys) explains it.

cmod refuses a `cmod` key that breaks these rules, with the fix in the message:

- `cmod` is an object.
- `install` and `uninstall` are each one command on one line, with no tab.
- Each names at least one script file inside the mod, and no script at the mod's root. cmod runs the steps again whenever anything in a script's folder changes, so put the scripts in a folder, such as `setup/`.
- A symbolic link in a script folder points at a file.
- `program` is a command name: letters, digits, `.`, `_`, and `-`, starting with a letter or digit.
- Each hotkey has a title and an optional default combo, as `defineMod` takes them ([mod.md](mod.md#hotkeys)).
- `package.json` has a `version`, which cmod reads before the one in `.claude-plugin/plugin.json`. `cmod check` writes the plugin's version into `package.json` once, and refuses two versions that differ.

## When the steps run

cmod runs the install step, installs the program, and binds the hotkeys when the person installs the mod, and again when an update changes a command or a file in a script folder, adds a hotkey, or changes its default combo. It asks nothing first.

- In Claude Code, the mod sets itself up as it loads, and a loading toast above the prompt shows the install with a progress bar.
- In a terminal, `cmod install`, `cmod link`, `cmod try`, and `cmod update` set the mod up and print each step.

The mod starts only once its install step has run ([mod.md](mod.md)).

## Automatic updates

Claude Code updates a plugin by itself only when its marketplace has automatic updates on, and they are off for every marketplace that is not Anthropic's. So the setup of a mod installed from a marketplace turns them on, through `"autoUpdate": true` on that marketplace's `extraKnownMarketplaces` entry in `settings.json`. The setup logs `<mod> now updates automatically from the <marketplace> marketplace. Turn it off in /plugin, Marketplaces.` The setup never changes a choice the person made, in `settings.json` or with the toggle under `/plugin` Marketplaces, and leaves alone a linked mod, or a mod from a folder's marketplace, which Claude Code reads in place. The cmod plugin's own `cmod` marketplace gets the same entry whenever a `cmod` command installs the cmod plugin or `cmod update` updates it.

Claude Code downloads an update in the background and loads it at the next launch or `/reload-plugins`. An update that changes a command or a script file, adds a hotkey, or changes its default combo runs the install step again.

In Claude Code, the mod sets itself up through the `cmod` program the cmod plugin installed, never one elsewhere on PATH, and only once that program is at least the oldest cmod the `@cmodjs/core` the mod bundles runs on, `oldestCmodVersion` in its `records.js`. Until then its toast says `Waiting for cmod`. After a minute it says `<mod> needs cmod <version> or later, and this computer has cmod <version>, so cmod is updating itself.` and runs `cmod update cmod` once. The mod sets up as soon as a new enough cmod is installed. When the update leaves cmod older, the next wait shows `<mod> needs cmod <version> or later, and the newest cmod is <version>.` with a Retry button instead of updating again.

## Steps in Claude Code

Some setup only the person can do, such as signing in to a service. A mod lists those steps in `installer`, and its install view shows each one after the options, once the mod has started:

```tsx
import { defineMod, type Step } from '../node_modules/@cmodjs/core/mod.js'
import { Button, Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import { isSignedIn, openSignIn } from './github.js'

const signIn: Step = {
  id: 'sign-in',
  title: 'Sign in to GitHub',
  render: () => <Button label="Open the sign-in page" onPress={() => void openSignIn()} />,
  isDone: () => isSignedIn(),
}

export const myMod = defineMod({ name: 'my-mod', installer: [signIn], setup(mod) { … } })
```

```ts
type Step<State> = {
  readonly id: string
  readonly title: string
  render(mod: Mod<State>, props: ViewProps<undefined>): JSX.Element
  isDone(mod: Mod<State>): boolean | Promise<boolean>
}
```

- `id` is 1 to 64 letters, digits, `_`, or `-`, unique among the steps. `title` is the line above the step, with `(1 of 2)`. `defineMod` throws for an id that is not one, a blank title, or two steps with one id.
- `render` draws the step's body, the way a view's `render` does, with the elements a view draws ([ui.md](ui.md#views-and-pages)). Give the step a `Button` that does the work or opens the place to do it, never a command to type.
- `isDone` says whether the step is finished. A step that is done is skipped, so the view opens only for what is left. `Next` checks `isDone`, and shows `Finish <title> first.` while it is false. The last step's button says `Finish`.
- An `isDone` that throws or rejects opens no step: the mod shows `The <title> step's isDone failed` with the error, and the step stays listed as left to do. Pressed on a step already open, `Next` shows `The <title> step's isDone failed: <error>`.
- `Not now` closes the view, and the mod keeps running. A toast stays above the prompt, `Needs one more step` with `Starting with <title>.` under it, and its `Finish` button opens the view on the first step left. Settings shows `Needs setup: <title>` with a `Finish setup` button too.

## Hotkeys

A plugin cannot bind a key in Claude Code: Claude Code reads key bindings only from the person's `keybindings.json`. So cmod writes each hotkey there as the setup's last step. A hotkey runs a hidden command of the mod, `<mod>--<hotkey>`, which the mod hears as `onPress` ([mod.md](mod.md#hotkeys)):

```json
{ "bindings": [{ "context": "Chat", "bindings": { "shift+tab": "command:my-mod--toggle" } }] }
```

- cmod writes each combo into the `Chat` bindings of `~/.claude/keybindings.json`, or of `$CLAUDE_CONFIG_DIR/keybindings.json` when that variable is set. When the file is a symbolic link, cmod writes the file it points to. Claude Code reads the change at once, with no restart.
- A combo the person already bound to something else stays theirs, and the hotkey has no combo. The person picks one in Settings, under the mod, Hotkeys.
- A mod loaded only from `claude --plugin-dir <checkout>` binds its hotkeys only when its session reads another config folder than the person's own, such as a test session's temporary `CLAUDE_CONFIG_DIR` or `HOME`, because the person's `~/.claude/keybindings.json` serves every session and outlives the test session. `cmod link` loads a checkout as installed, which binds them for every session, and `tested.hotkey` presses one in a test ([testing.md](testing.md)).
- A hotkey without a default combo binds nothing at setup. Settings lists it as unbound, and the person binds it there or with `cmod hotkeys set`.
- The combo the person picks in Settings runs `cmod hotkeys set <mod> <hotkey> <combo>`. An update keeps the combo each hotkey has in `keybindings.json`, whether Settings or the person's own edit bound it ([commands.md](commands.md#cmod-hotkeys)).
- An upgrade that drops a hotkey removes its binding. Removing the mod removes every binding that runs one of its hotkeys, and a `Chat` block that leaves empty. A binding the person moved to another action stays.
- A hotkey bound to `shift+tab` replaces Claude Code's own mode switch, and Claude Code then drops its `shift+tab` hint.

## How a step runs

cmod runs a step with `sh -c "<command>"` in the mod's folder. So `./setup/install.sh` runs the script itself, and the script must be executable: `chmod +x setup/*.sh`.

The step gets these environment variables:

| Variable | Value |
| --- | --- |
| `CMOD_PLUGIN_ROOT` | The mod's folder |
| `CMOD_DATA` | The mod's data folder, which cmod creates first. It is the folder `mod.dataFolder` names. It holds what the mod cannot build again. |
| `CMOD_CACHE` | The mod's cache folder, which cmod creates first. It is the folder `mod.cacheFolder` names. It holds what the mod can build or download again, such as a program `cmod download` fetches. |
| `CMOD_VERSION` | The mod's version from `package.json`, or from `plugin.json` when it has none |
| `PATH` | The person's `PATH`, with the cmod program's own folder first, so the step can run `cmod download`, then cmod's programs folder |

- A line `progress <done> <total> <label>` on standard output moves the progress bar.
- Every other line goes to the log.
- The last line on standard error names the failure when the step fails.

## When the install step runs again

The install step runs again on every new version of the mod and whenever its scripts change. An unchanged mod runs nothing. So the install step must work over an existing install.

## When the install step fails

- When the first install of a mod fails or is stopped, cmod runs the uninstall step to undo it. So the uninstall step must work on a partial install.
- When the install step of an upgrade fails or is stopped, cmod keeps the version it set up before.
- The failure shows at once as an error toast with `Report`, `Retry`, and `✕` ([ui.md](ui.md#toasts)).
- When waiting can fix the failure, cmod also retries in the background after 2, 4, 8, 16, 32, 64, and 128 seconds, then every 128 seconds, and the toast says `Trying again in <n> s.` A try that works replaces the toast with `Installed`. Waiting can fix two failures: a linked checkout whose build or install step failed, and a release download that got 404 or no answer, as when a release was published seconds ago. Any other failure waits for `Retry`. A linked checkout's failed build runs again only once a file in its program's folder changes, so a retry with no change shows the same error without building.
- A new version of a linked checkout whose install steps did not change keeps running on its last install while cmod builds the new version in the background, and other sessions wait for that one build. A failed build shows the build's own error.
- Before each try, cmod reads the mod's install record, so a mod another session installed starts without running its install again.

## The uninstall step

When the install step succeeds, cmod saves a copy of every script folder the uninstall step names. It runs the uninstall step from that copy, so it runs after the mod's own folder is gone.

- After the person removes the mod with `/plugin uninstall`, the cmod plugin runs the uninstall step at the next session start or prompt.
- `cmod remove <mod>` uninstalls the mod and runs the step at once.
- The step runs only once Claude Code has no copy of the mod left. When `cmod remove`, `cmod unlink`, or `/plugin uninstall` takes away one copy and another stays, such as an installed copy beside a linked checkout, cmod sets up the copy that stays and keeps the mod's data and secrets.
- In the copy, `CMOD_PLUGIN_ROOT` is the copy's folder, and `CMOD_DATA`, `CMOD_CACHE`, and `CMOD_VERSION` are the same as at install.
- After the step, cmod deletes the mod's install record, its program, its data folder, its cache folder, and the approvals of its scripts. It keeps the mod's config folders, because the files there are the person's.
- A failed uninstall step keeps the record. `cmod teardown <mod>` runs it again.

## Example

`setup/install.sh` works over an existing install. It writes the alias file again, and adds the line to `.zshrc` only when it is missing:

```sh
#!/bin/sh
set -e
echo 'progress 0 1 Writing the alias'
printf "alias gs='git status'\n" > "$CMOD_DATA/aliases.sh"
grep -qF "$CMOD_DATA/aliases.sh" "$HOME/.zshrc" 2>/dev/null || printf '. "%s"\n' "$CMOD_DATA/aliases.sh" >> "$HOME/.zshrc"
echo 'progress 1 1 Wrote the alias'
```

`setup/uninstall.sh` works on a partial install. It removes the line only from a `.zshrc` that exists, and writes the file in place, so a `.zshrc` that is a symbolic link stays one:

```sh
#!/bin/sh
set -e
[ -f "$HOME/.zshrc" ] || exit 0
kept=$(mktemp)
grep -vF "$CMOD_DATA/aliases.sh" "$HOME/.zshrc" > "$kept" || true
cat "$kept" > "$HOME/.zshrc"
rm "$kept"
```

cmod deletes `$CMOD_DATA` itself after the uninstall step.

## Download a program in an install step

```sh
cmod download <program> <machine> <url> <sha256> [<machine> <url> <sha256> …]
```

An install script runs `cmod download` to fetch a program built by someone else. It picks the download for this machine, checks its SHA-256, unpacks a `.tar.gz` or a `.zip` or takes the file as it is, and moves the file named `<program>` to `$CMOD_CACHE/bin/<program>`, which Claude Code then runs by its name. The program goes in the cache folder because cmod can download it again, and a program built for one machine is no use on another. A download whose SHA-256 differs installs nothing. Machines are `darwin-arm64`, `darwin-x64`, `linux-arm64`, and `linux-x64`.

Run the program by its name. cmod links it into its programs folder, so mod code runs it as `process.run(['mermaid-ascii', '--help'])`, and the `command` of a `program` job names it as `['mermaid-ascii']` ([Run a program by its name](#run-a-program-by-its-name)).

cmod 7 put the program at `$CMOD_DATA/bin/<program>`, `${mod.dataFolder}/bin/<program>` in mod code, and that path still runs it: `cmod download` links it to the file in the cache folder. When cmod 8 sets the mod up, it moves each program cmod 7 downloaded to the cache folder and leaves that link in its place. It moves no other file in `$CMOD_DATA/bin/`, so a file the install step wrote there itself stays where it is.

```sh
cmod download mermaid-ascii \
  darwin-arm64 https://example.com/mermaid-ascii_Darwin_arm64.tar.gz <sha256> \
  linux-x64    https://example.com/mermaid-ascii_Linux_x86_64.tar.gz <sha256>
```

## Ship a program

A mod that builds its own command-line program keeps its source in `cli/`, and cmod builds it, releases it, and puts it on the person's `PATH`.

1. `cli/package.json` declares the build:

   ```json
   {
     "name": "hello",
     "bin": { "hello": "bin/hello" },
     "cmod": { "build": "bun run build", "output": "dist" }
   }
   ```

   The program's name is the one `bin` command, or else `name`. A Rust program declares the same keys under `[package.metadata.cmod]` in `cli/Cargo.toml`, and its name is the one `[[bin]]` `name`, or else the `[package]` `name`.

2. The build writes one file per machine into `output`, each named `<program>-<os>-<arch>`, such as `hello-darwin-arm64`. cmod runs it with `CMOD_MACHINES` set to the machines it needs, separated by spaces: `cmod link` names this machine alone, and `cmod publish` names every machine the mod runs on ([Machines](#machines)), and fails when the build skips one. A build that ignores `CMOD_MACHINES` and builds every machine works too, only slower to link. cmod takes only the files the build wrote in that run, so a build left from an earlier run is never released.

3. The mod's own `package.json` names the program: `"cmod": { "program": "hello" }`. `.claude-plugin/plugin.json` names the GitHub `repository`.

Then:

- `cmod link` builds the program and links this machine's build into cmod's programs folder and `~/.local/bin`. `cmod watch` builds it again, at the same version too, after each change to a file in `cli/` or a file the `bin` entry imports, so the program never runs older code than the mod. When the linked checkout's version changes, the next session's setup builds it again from the checkout, so a version with no release yet still sets up.
- `cmod publish` builds every machine's file and attaches each to the GitHub release `v<version>`, with a `SHA256SUMS` file. It refuses a `cli/` program that the `package.json` `program` key does not name.
- On install, cmod downloads `<repository>/releases/download/v<version>/<program>-<machine>`, checks it against `SHA256SUMS`, runs `<program> --version`, and links it into cmod's programs folder and `~/.local/bin`.
- `cmod unlink` and the uninstall remove the program and both links.

## Run a program by its name

cmod links every program it installs into its programs folder, `~/.local/share/cmod/programs/<program>` (under `$XDG_DATA_HOME` when it is set): the program `cmod.program` names, each program `cmod download` installs, and `cmod` itself. Claude Code runs the one there by its name, whatever else `PATH` holds, so a mod's `hello` wins over `/usr/bin/hello`:

- The cmod plugin's `SessionStart` hook puts the programs folder first on `PATH` for every Bash command Claude runs.
- `process.run` and `process.spawn` run `[name, ...args]` from the programs folder when it holds `name`. A path such as `/usr/bin/hello` runs as given.
- Install and uninstall steps find the programs folder on `PATH` after cmod's own `bun`.

cmod also links the program into `~/.local/bin/<program>` so a terminal runs it, unless a file there is not cmod's. Setup then logs which program a terminal runs, and changes nothing outside cmod's folders.

## Machines

A mod runs on Macs with Apple silicon, and on Linux on arm64 and x64, unless the `os` and `cpu` keys of its `package.json` say less. They read as npm reads them, and a `!` in front leaves a value out:

```json
{ "name": "my-mod", "os": ["darwin"], "cpu": ["arm64"] }
```

- Setup refuses a machine the mod leaves out before any script runs, with `my-mod runs on macOS on arm64, and this is Linux, so cmod set up nothing.`, in the terminal and in the mod's error toast in Claude Code.
- `cmod publish` builds the program for each machine the mod runs on.
- `cmod check` fails when a `cmod download` line in the install step has no download for one of those machines, and when `os` or `cpu` names a value cmod does not run mods on, such as `win32`.

Claude Code itself has no field for this, and installs the mod on any machine.

The cmod repository ships the `cmod` program this way. Its `package.json` holds `"cmod": { "program": "cmod" }`, and its `cli/package.json` holds `"cmod": { "build": "bun run build", "output": "dist" }`.

Its `build` script passes `--no-compile-autoload-dotenv --no-compile-autoload-bunfig` to `bun build --compile`, because a compiled Bun program otherwise loads the `.env` and `bunfig.toml` of the folder it runs in, and runs that `bunfig.toml`'s `preload` scripts inside itself. It starts with `trap 'rm -f .*.bun-build' EXIT;`, because Bun 1.4.4 leaves an 89 MB `.<hash>-00000000.bun-build` file beside every compile, so a build run by hand leaves none either. cmod deletes each such file a build it runs leaves in `cli/`, whatever the build script does.
