# cmod commands

The `cmod` command of Claude Mod Manager (cmod) builds, checks, and publishes mods, and installs them. `npm i -g @cmodjs/cli` puts it on `PATH`. `cmod <command> --help` prints a command's arguments, and `cmod --version` prints the version.

Each command below restates what `cmod <command> --help` prints, for a mod author. The help text is the full word.

## Build a mod

### cmod new

```text
cmod new <name> [--project]
```

Creates a mod in `./<name>`: a `defineMod` with one listener, a view, a widget, and a hotkey that shows the view, a Skill, a test, and a `CHANGELOG.md` ([mod.md](mod.md#release-notes)). Then installs its packages.

- `<name>` is lowercase letters, digits, and `-`, starting with a letter.
- `--project` creates a project-scope plugin in `./.claude/skills/<name>/` of the repository in the current folder, which loads for everyone who trusts the repository. Run it in the repository's root.
- `CMOD_CORE` sets the `@cmodjs/core` dependency it writes. By default it writes `^<the version of this cmod>`. To build against an unreleased `@cmodjs/core`, point it at a packed tarball, such as `file:/path/to/cmodjs-core-<version>.tgz`. Only a `.tgz` works: a folder installs as links into that folder, and `claude plugin validate --strict` refuses the mod.
- When the packages fail to install, it deletes the new folder.

### cmod link

```text
cmod link [path] [--option key=value]...
```

Loads the checkout at `path` (default: the current folder) in the Claude Code sessions that work in it, the running ones at their next `/reload-plugins`, in place of the installed mod, as VS Code's Extension Development Host loads an extension only in the window that develops it. Every other session keeps running the installed release. Installs the cmod plugin when Claude Code lacks it, unless the checkout is cmod itself. Then installs the checkout's packages, builds the program `cli/` declares and links it into cmod's programs folder and `~/.local/bin`, and runs the checkout's install step. The build is `bin/<program>/<version>/<program>.linked` in the cmod store, beside the released program of the installed copy, which it never replaces.

It loads the checkout through a marketplace cmod keeps in the checkout's parent folder:

1. It lists the checkout in `<parent>/.claude-plugin/marketplace.json`, named `<parent folder>-linked`, beside the cmod plugin from the `release` branch of `heyJordanParker/cmod`, so the mod's `cmod` dependency resolves in that marketplace. Every checkout linked from one folder shares its marketplace. The checkout's own `.claude-plugin/marketplace.json`, the one `cmod publish` writes, stays as it was.
2. It adds that file, and `<parent>/.claude/settings.local.json` beside it, to the parent's `.git/info/exclude` when the parent is inside a git repository.
3. It adds the marketplace to Claude Code with `claude plugin marketplace add <parent> --scope local`, which declares it in `<parent>/.claude/settings.local.json`, so the `settings.json` you share between computers holds no path of this one, the way `npm link` keeps a link out of the shared `package.json`. Then it installs `<mod>@<parent folder>-linked` from it, which loads the checkout's own files in every session, in any project, at the next reload.
4. It turns off the installed copy of the mod from any other marketplace, and records it in `links.json` in the cmod store, so `cmod unlink` turns that copy back on.

It refuses a parent folder whose `.claude-plugin/marketplace.json` cmod did not write. It installs the checkout and turns the installed copy off with `--scope local`, run in the checkout, so Claude Code enables the checkout only in that project. Once a change builds, `cmod watch` tells every session, and each one running the old build of that mod offers Reload, 35 seconds after the last change and between turns. cmod never reloads a session by itself: the session reloads when the person presses Reload or runs `/reload-plugins`. Linking a checkout an older cmod installed for every session moves it to its own folder. When Claude Code holds no copy of the mod, it adds the mod's GitHub repository from `plugin.json` as a marketplace and installs the release from its `release` branch for every session, as `cmod install <owner/repo>` does, and when the mod publishes none it keeps the checkout on for every session and says so. To test your edits without pressing Reload, start the session with `claude --plugin-dir <checkout>`: Claude Code then reloads the checkout by itself between turns, in that session only, and that session offers nothing for it.

- `--option key=value` sets one of the mod's options through `claude plugin configure`, once per option, under the linked id, `<mod>@<parent folder>-linked`. It refuses a key the mod does not declare, and names the keys it does ([options.md](options.md)).

### cmod unlink

```text
cmod unlink [path]
```

Stops loading the checkout at `path` (default: the current folder). Uninstalls it through Claude Code and takes it out of the marketplace in its parent folder. Once that marketplace lists no checkout, it uninstalls the cmod plugin the marketplace installed, removes the marketplace and its declaration in `<parent>/.claude/settings.local.json` from Claude Code, and deletes its file and its line in `.git/info/exclude`. The line for `settings.local.json` stays while that file does, because Claude Code leaves it behind, empty. Then it turns back on the copy of the mod `cmod link` turned off and sets up the copy of the mod Claude Code still has, which keeps the mod's data and secrets and links the released program that copy already has, with no download, then deletes the program `cmod link` built. Only when Claude Code has no other copy does it run the checkout's uninstall step and remove what cmod set up.

### cmod check

```text
cmod check [path]
```

Runs every check this device can run on the mod at `path` (default: the current folder), each failure with its fix:

1. Installs its packages.
2. Checks its layout.
3. Writes the plugin's `version` into `package.json` when it has none, and fails when `package.json` and `.claude-plugin/plugin.json` hold different versions.
4. Checks that each step runs a script.
5. Checks that `package.json` `"os"` and `"cpu"` list only machines cmod runs mods on, darwin and linux on arm64 and x64, and that the install step downloads a program for each machine they list.
6. Checks the permission check. It adds `"approve": true` to `package.json` `"cmod"` when the mod allows or asks on Claude Code's permission check and `hooks/register.ts` calls `registerPermissionCheck`. It fails a mod whose `src/` hears the permission check while `register.ts` does not call `registerPermissionCheck`, and a mod on `@cmodjs/core` 5.0.0 or later whose `package.json` `"cmod"` still declares `"permissions"`, with the fix `Delete "permissions" from package.json "cmod", and write "approve": true there if the mod approves tool calls.`
7. Reads the metadata of every file in the mod, and names each file whose metadata cmod cannot read.
8. Writes the options `defineMod` declares into `.claude-plugin/plugin.json` `userConfig`, and its hotkeys into `package.json` `"cmod"` `hotkeys`, keeping each file's own formatting, so Claude Code shows the options in `/config` ([options.md](options.md)). It loads `hooks/register.ts` to read them, without starting the mod.
9. Writes the `cmod` dependency in `.claude-plugin/plugin.json` as `>=` the oldest cmod the `@cmodjs/core` the mod installed runs on, `oldestCmodVersion` in its `records.js`, such as `>=8.0.0`, so every newer cmod runs the mod. When the mod needs a newer cmod than that, such as one whose cmod plugin carries out a call the mod makes, write that minimum yourself as `>=` its version, such as `>=8.1.0`, and `cmod check` keeps it. It raises only a minimum below that oldest cmod, and writes any other range as `>=` that oldest cmod. A `@cmodjs/core` that does not export `oldestCmodVersion` runs on the cmod of its own version, so the range is `>=` that version, such as `>=4.3.4`. A mod still on `@cmodjs/core` 3 keeps its own range ([dependencies.md](dependencies.md#call-the-methods-mod-dependencies)). Claude Code turns a mod off when its cmod is older than that dependency, so `cmod check` first compares it with every cmod plugin Claude Code installed on this device. When an installed copy is older, it updates them as `cmod update cmod` does. When one is still older, as when your `@cmodjs/core` needs a cmod newer than every published one, the check fails, keeps the old dependency, and names the `@cmodjs/core` to install instead. When a cmod linked from a checkout is older, the check fails the same way and says to pull that checkout, because no update reaches it. On a device without Claude Code or without a cmod plugin, such as CI, it writes the dependency at once.
10. Checks the imports of every file the release ships, the files `cmod publish` would release. It fails a file that imports the `claude-code` module, because every type a mod writes comes from `@cmodjs/core` ([index.md](index.md#what-a-mod-is)). A provider's types file adds to that module with `declare module 'claude-code'`, which imports nothing, so the check keeps it. A folder the release leaves out, such as a library its `"files"` list does not name, may import anything.
11. Looks for prebuilt binaries outside `cli/`.
12. Builds the release in a temporary folder as `cmod publish` builds it, with its `"files"` list and its bundled hooks module, and validates the release with Claude Code, `claude plugin validate --strict`. So it fails on a path `plugin.json` names that `"files"` leaves out, a `"files"` path that matches no file in the mod, and each reason a bundle fails, and prints every line the validator writes. Then it deletes the folder.
13. Loads the checkout itself as `cmod link` and `claude --plugin-dir` load it, with `claude plugin validate <folder>`, and fails with each reason Claude Code refuses it, such as a hooks module that imports a package by name, which the release's bundle inlines but a checkout Claude Code loads as it is cannot.
14. Compiles it against Claude Code's API with `tsc`, with `tsconfig.json`, and then with `tests/tsconfig.json` when it exists. `cmod new` writes both: the root config leaves Bun out of `src/`, which runs inside Claude Code, and the tests config adds `bun-types`, so a test can run a real program with `Bun.spawn` or read files with `node:fs`. When `.claude-plugin/types/` is missing, as in a fresh clone or in CI, Claude Code writes it first: cmod loads the mod in one `claude -p` run with a config folder of its own and no model to reach, so the run sends nothing. Claude Code writes no types while a plugin the mod depends on is not loaded, so the run loads a stand-in for each one, holding only the types of the copy this computer has, and runs none of its code. The check fails, naming the plugin, when this computer has no copy, and fails whenever a mod with a `tsconfig.json` gets no types.
15. Lints it with `oxlint`.
16. Runs, with `bun test`, every test file that does not import `claude-code/testing`. When `bunfig.toml` names a `[test]` `root`, it runs only the test files under that folder, as `bun test` does.
17. Runs, with `claude plugin test`, the test files that import `claude-code/testing`. It skips this when none does.
18. Checks its name against other plugins. Only a project plugin, in `.claude/skills/<name>/` of a repository, runs this check: it fails when an installed or linked plugin has the same name and hides the project plugin. Any other mod passes it at once.

The checks that read the mod's files, the binaries, permission check, and test files, skip every file git ignores, such as scratch work in an ignored folder, because no release holds it. The metadata and imports checks read only the files a release holds, the files `package.json` `"files"` lists, so a test fixture outside them never fails a check.

`cmod check` fetches `tsc` 7.0.2 and `oxlint` 1.86.0 into the cmod store the first time. A check it cannot run, such as one that needs Claude Code on a device without it, fails with the reason, and the later checks still run. It ends with a count of passed, failed, and skipped checks, and exits 1 when one failed.

### cmod try

```text
cmod try <owner/repo | path>... [--option key=value]... [--home <folder>] [-- claude arguments]
```

Starts one throwaway Claude Code session with mods set up, for trying a mod by hand or testing it with an agent. Installs each mod's packages, installs the cmod plugin when Claude Code lacks it, and runs each mod's install step. Then starts one Claude Code session that loads every mod with `--plugin-dir`.

- `--option key=value` sets one option of the mod. With several mods, write `--option <mod>.key=value`.
- The session runs with a new home folder, so it sees only the mods named here and changes none of your Claude Code settings, mods, key bindings, or history. The folder is deleted when the session ends.
- The session stays logged in as you, with no login screen:
  - On macOS, Claude Code reads your login from the keychain, which `cmod try` links into the new home as `~/Library/Keychains`. Deleting the home removes only the link.
  - Elsewhere, `CLAUDE_SECURESTORAGE_CONFIG_DIR` points Claude Code at the folder that holds your login, so it reads and refreshes that login where it is.
  - `ANTHROPIC_CONFIG_DIR` points at your `~/.config/anthropic` login profiles, and `CLAUDE_CODE_OAUTH_TOKEN` and `ANTHROPIC_API_KEY` pass through.
- The session keeps how Claude Code reaches the model and what it must never do, so a try is as safe as your own session. From your `settings.json` it keeps `env` (a proxy or `ANTHROPIC_BASE_URL`), the credential helpers (`apiKeyHelper`, `awsAuthRefresh`, `awsCredentialExport`, `gcpAuthRefresh`, `otelHeadersHelper`, `proxyAuthHelper`), the login pins (`forceLoginMethod`, `forceLoginOrgUUID`, `forceLoginGatewayUrl`, `gatewayInternalNetworks`), `sandbox`, and `permissions.deny`. From `~/.claude.json` it keeps your account and the API keys you approved. A `~/` in a helper still means your own home. Hooks, plugins, allow rules, the model, and every other preference stay behind. Managed settings apply as always.
- `--home <folder>` runs in that folder and keeps it, so the next `cmod try --home <folder>` starts from it. `--home ~` runs in your own home, with your settings and mods.
- A checkout's program is built from its `cli/` the way `cmod link` builds it, with your own home and environment, so the build finds your toolchains and caches. A GitHub mod's program downloads from the GitHub release of the mod's version, so it fails until `cmod publish` has released that version.
- When the session ends, even when its terminal closes, it runs each mod's uninstall step and deletes its record, data folder, cache folder, approval, key bindings, and program, so the mod stays uninstalled. A checkout already set up from the same folder keeps its setup.
- A GitHub mod is cloned into a temporary folder, which is deleted too.
- A mod another folder has set up in that home is refused, so `cmod try` never replaces an installed copy.
- Arguments after `--` go to `claude`, such as `-- -p "hello"`. An agent tests a mod with one `cmod try <path> -- -p "<prompt>"` run.

### cmod log

```text
cmod log [<mod>] [--json]
```

Prints the Log that Settings shows in cmod's entry, newest first: each failure and warning a mod or cmod met in any session on this computer, with the text `Copy` gives, the versions of the mod, its `@cmodjs/core`, cmod, and Claude Code it happened on, and how often it repeated in its session ([ui.md](ui.md#toasts)). `<mod>` keeps one mod's entries, so an agent working on a mod reads what went wrong in every session without opening Settings. `--json` prints the entries as a list of `{ mod, id, level, message, details, at, firstAt, count, session, versions }`.

### cmod publish

```text
cmod publish [path] [--dry-run]
```

Releases the mod at `path` (default: the current folder) at the version in its `package.json`.

1. Runs the checks of `cmod check` that read what the release ships, steps 2 to 10 of `cmod check`, and releases nothing when one fails, so a mod whose layout, steps, options, `cmod` dependency, or imports are wrong never reaches the people who install it. It runs no `tsc`, lint, or tests: `cmod check` runs those on each commit, on your computer and in CI, and the release is built from a commit they already passed, as `cargo publish` builds a crate and runs none of its tests. Where `cmod check` writes a fix, such as the options `defineMod` declares into `userConfig`, its hotkeys, or the `cmod` dependency, `cmod publish` fails that check instead and leaves the file as it is, with the fix `Run cmod check, which writes it, commit <file>, then run the command again.` So `--dry-run` changes no file either.
2. Builds the release from the files git does not ignore, leaving out `cli/`, `.github/`, and `.claude/`. A `"files"` list in `package.json` limits the release to the paths it lists, a path in those three folders included, such as `cli/bin/<launcher>`, plus the folders of the install and uninstall steps, `.claude-plugin/`, `package.json`, `tsconfig.json`, the README, the license, and `CHANGELOG.md`, the way `npm publish` reads it. `tsconfig.json` holds the JSX settings the bundle in step 3 needs. List every folder the hooks module imports from, such as `"files": ["hooks", "src", "skills"]`, because the bundle in step 3 is built from the release.
3. Bundles the hooks module that `hooks/hooks.json` names, with the mod's source and packages, into one readable `.js` file, writes each control character in it as a `\u` escape, and points `hooks/hooks.json` at it. Anthropic's plugin directory reads a repository without installing its packages, so it can follow a mod only when all its code is in one file. Without `"approve": true` in `package.json` `"cmod"`, the bundle leaves out the code that allows and asks on Claude Code's permission check, because Anthropic's plugin directory does not list a mod that can approve Claude's tool calls ([mod.md](mod.md#register-the-mod-with-claude-code)).
4. Checks the release's `.claude-plugin/plugin.json`, and its `.claude-plugin/marketplace.json` when it has one, with `claude plugin validate --strict`, and stops with every line the validator writes when it fails. A release whose only failures are Claude Code's warning that its name reads as one of Anthropic's own passes, because Claude Code installs a plugin of that name. `cmod check` builds and validates the release the same way, so it fails first.
5. Commits the release as the `release` branch, and builds the release archive from that commit.
6. Builds the program `cli/` declares, and writes `SHA256SUMS` for every file of the release.
7. Writes `.claude-plugin/marketplace.json`, listing the archive, the cmod plugin, and each other mod `plugin.json` depends on. The cmod entry points at the `release` branch of `heyJordanParker/cmod`, so the mod's `"cmod"` dependency resolves in this marketplace and follows each cmod release with no new publish of the mod. Each other dependency's entry points at the `release` branch of the GitHub repository of the marketplace Claude Code added on your computer that lists it ([dependencies.md](dependencies.md#call-the-methods-mod-dependencies)).
8. Commits that file, pushes the tag `v<version>`, creates the GitHub release with every file, or uploads them again to the release an earlier run created, then pushes the tag `<name>--v<version>` on the release commit, which Claude Code installs a version range from when a marketplace lists the mod from its git repository, with the `release` branch, then pushes the branch that holds `marketplace.json`. So Claude Code never updates anyone to a release whose files are not up yet, and a run that GitHub failed can run again. Its notes are the version's section of the committed `CHANGELOG.md`, above GitHub's compare link ([mod.md](mod.md#release-notes)). `--dry-run` prints them.
9. Prints the link to paste as the Repository when you submit the mod at [claude.ai/directory/manage](https://claude.ai/directory/manage), such as `https://github.com/owner/my-mod/tree/release`. The portal reads the branch from the link, so the directory follows `release`.

The release keeps `package.json`, so Claude Code still installs the mod's packages for its install and uninstall steps. It keeps `bun.lock` too, unless a `"files"` list leaves it out. `main` keeps the source only.

It needs, and refuses to start without:

- the mod's folder as the root of a git repository with at least one commit, because the release is committed as the `release` branch
- a `## [<version>]` section with notes in the committed `CHANGELOG.md`
- `node_modules` in the mod's folder, from `bun install`, when the hooks module imports a package
- each mod `plugin.json` depends on, other than cmod, listed in a GitHub marketplace Claude Code added on your computer, so install it from its marketplace first
- a `register` declared as a function in the hooks module, as `cmod new` writes it, because the validator refuses a bundled `register` that is not one
- the `claude` command, which validates the release
- an `origin` remote on GitHub
- a `package.json` with no dependency on a `file:` or `link:` path, which no user has
- a `"files"` list, when `package.json` has one, whose every path matches a file in the mod
- a `"program"` in the `cmod` key of `package.json` that names the program `cli/` declares, when `cli/` declares one
- a `cmod` dependency in `.claude-plugin/plugin.json` of `>=` the oldest cmod the `@cmodjs/core` the mod bundles runs on, which `cmod check` writes
- for a real publish, a working tree with no uncommitted changes, no `v<version>` or `<name>--v<version>` tag yet, a `git push` to `origin` that succeeds, and the `gh` command, which creates the GitHub release

`--dry-run` builds everything into a temporary folder, and pushes nothing. It writes `marketplace.json` there too, so the working tree stays as it was. It allows uncommitted changes and an existing tag, and builds from the working tree, uncommitted changes included. It prints the folder that holds the release, so you can read what the directory will read. A real publish deletes that folder once the release is out.

## Install mods

`cmod install`, `cmod update`, `cmod remove`, `cmod enable`, `cmod disable`, `cmod link`, `cmod unlink`, and `cmod try` write the time to `plugins-changed` in the cmod store, then write `store-changed` beside it and tell `cmod serve` that the plugins changed, when they finish, also when they fail partway, such as an update that updated some mods. `cmod serve` tells the cmod plugin of every running session through `cmod/Store` ([dependencies.md](dependencies.md#interfaces-several-mods-answer-one-name)), and tells it the same when Claude Code's `installed_plugins.json` changes, so the session reads them again, and reads the `enabledPlugins` of the user's `settings.json` each time Claude Code reports that file changed and at each prompt, whether a `cmod` command, `/plugin`, `claude plugin`, or Claude Code's automatic update changed them. While `plugins-changed`, `installed_plugins.json`, or `enabledPlugins` differs from what the session loaded, the session keeps running the plugins it loaded and shows one `Plugins changed` toast with a Reload button. It names each change, such as `my-mod updated to 1.3.0` or `my-mod turned on`, or counts them past 3, and each further change updates the same toast. The person presses Reload, which runs `/reload-plugins`, or when the turn ends if Claude is working, and the prompt the person is typing stays. A change back to what the session loaded, or the person's own `/reload-plugins`, takes the toast away. A session no app shows, such as `claude -p`, shows nothing. A reload keeps the prompt cache: the next request reads the whole conversation from the cache and pays only for the plugins' new content. A reload clears each mod's `memory` state. A device where cmod set up no mod has no store, and these commands write nothing there.

### cmod install

```text
cmod install <owner/repo | path> [name] [--option key=value]...
cmod install <name | name@marketplace> [--option key=value]...
cmod install <name>@<version>
```

Adds the plugin's marketplace to Claude Code and installs the plugin through Claude Code. A mod also gets the cmod plugin when Claude Code lacks it, and its install step runs. Any other plugin installs through Claude Code alone, and cmod keeps no record of it.

- When the marketplace lists several plugins, name the one to install after it.
- Given `name@marketplace` of a marketplace Claude Code has added, it installs that plugin.
- Given the name of a plugin Claude Code already holds, it runs a mod's install step again.
- Given `name@version` of digits and dots, such as `modes@1.3.1`, it installs that release of an installed mod from its git tag `<name>--v<version>` into every project, and turns the mod's other copies off. `cmod update <name>` returns it to the newest.
- Given `cmod@version`, it holds this computer's `cmod` program on that version, which it downloads first. The version stays through new sessions and plugin updates until `cmod update cmod`, and the cmod plugin stays on its own version. It refuses a version that can't be held, or that can't read the conversation index, and changes nothing.
- A path holds a `/`, such as `./my-mod`. A folder's marketplace is declared in that folder's `.claude/settings.local.json`, so the `settings.json` you share between computers holds no path of this one, and an `owner/repo` marketplace is declared in `settings.json`. In a git checkout, that file goes into `.git/info/exclude`, so `git status` stays clean. `cmod remove` keeps the line, because the marketplace and its file stay after the plugin is gone.
- `--option key=value` sets one of the mod's options through `claude plugin configure`, once per option, so a scripted install needs no visit to `/config`. It refuses a key the mod does not declare, and names the keys it does ([options.md](options.md)).

### cmod update

```text
cmod update [name]
```

`cmod update cmod` also ends a hold that `cmod install cmod@<version>` put on the program.

Updates the named plugin, or every plugin Claude Code has installed, through Claude Code, then runs the install step of each mod whose version or scripts changed. A linked plugin is skipped, because saving its files updates it. When Claude Code fails to update a plugin, `cmod update` names it, updates the rest, and exits 1. An updated cmod plugin also downloads its cmod program, as a session start does, so `cmod serve` moves to the new version without one. Every running session then loads the new version.

### cmod remove

```text
cmod remove <name>
```

Uninstalls the plugin through Claude Code. When cmod set the plugin up as a mod and Claude Code still has another copy of it, such as one from another marketplace or a linked checkout, it sets that copy up, which keeps the mod's data and secrets. When no copy is left, it runs the uninstall step cmod saved and removes what cmod set up.

### cmod enable and cmod disable

```text
cmod enable <name>
cmod disable <name>
```

Turns the plugin on or off through Claude Code, as `/plugin` does, and every running session follows. A mod keeps its setup, its data, and its program while it is off, and runs no install or uninstall step either way. They refuse a plugin linked with `cmod link`, which `cmod unlink` stops loading. The `Turn off` and `Turn on` buttons in Settings run them.

### cmod list

```text
cmod list [--json]
```

Lists every plugin Claude Code has installed or linked, with its version. A mod shows whether cmod set it up, and any other plugin shows whether Claude Code enabled it. A plugin Claude Code turned off shows Claude Code's reason, such as `Requires "cmod@market" >=4.2.0, installed 4.0.0`. It also lists every mod Claude Code removed whose uninstall step has not run yet. A mod that runs a program as a service of this computer, for a `program` job with `isService` ([jobs.md](jobs.md#program)), names it, as in `ready, runs <program> as a service of this computer`.

- `--json` prints the list as JSON: one object per row with its `name`, `version`, `state`, and `unsatisfied`, the dependencies Claude Code turned the plugin off for because they are older than the plugin needs. A plugin whose folder exists also has `folder`, the folder it runs from: the checkout for a linked mod, and Claude Code's copy for any other. A mod also has `dataFolder`, and the two are the folders its `mod.folder` and `mod.dataFolder` name. A mod that runs programs as services of this computer also has `services`, their names. A removed mod has only `dataFolder`, because its data stays until `cmod teardown` deletes it.

- The `cmod` commands count a plugin as a mod only when its `package.json` has a `cmod` step key or cmod holds an install record for it. A mod made with `cmod new` has neither until its first Claude Code session sets it up, so until then `cmod list` shows it as `enabled`, like any other plugin.

## Read and drive your sessions

### cmod sessions

```text
cmod sessions list [--every-project] [--since 2d] [--running] [--device <name>] [--timeout 5s] [--metadata <name>.<key>=<json>]... [--project <folder>] [--json]
cmod sessions search <text> [--every-project] [--since 2d] [--running] [--timeout 5s] [--metadata <name>.<key>=<json>]... [--project <folder>] [--session <id> [--subagent <id>] [--turn <id>] [--context <n>] [--agent]] [--limit <n>] [--before <session>:<id>] [--json]
cmod sessions read messages [<session>] [--subagent <id>] [--turn <id>] [--after <id>] [--last <n>] [--json]
cmod sessions read turns [<session>] [--subagent <id>] [--context <n>] [--last <n>] [--json]
cmod sessions read contexts [<session>] [--subagent <id>] [--json]
cmod sessions read subagents [<session>] [--subagent <id> | --nested] [--json]
cmod sessions read usage [<session>] [--subagent <id>] [--json]
cmod sessions read state [<session>] [--json]
cmod sessions read mail [<session>] [--last <n>] [--json]
cmod sessions read metadata [<session>] [--json]
cmod sessions read surfaces [<session>] [--json]
cmod sessions read commands [<session>] [--json]
cmod sessions read hooks [<session>] [--json]
cmod sessions read <part> <session> --exports <file>... [the read flags] [--json]
cmod sessions export <session> --output <file> [--since <cursor>] [--json]
cmod sessions import <file>... [--cwd <folder>] [--id <session>] [--title <title>] [--json]
cmod sessions send <session> <text> [--note] [--reply-to <mail>] [--task <board task>] [--json]
cmod sessions start [<prompt>] [--title <title>] [--id <session>] [--parent <session>] [--attach] [--fork <session> [--at <message>] [--device <name>] | [--harness <id>] [--cwd <folder>] [--device <name>]] [--agent-type <type>] [--model <model>] [--effort <level>] [--color <color>] [--task <board task>] [--metadata <name>=<json>]... [--plugin-dir <folder>]... [--disable-plugins] [--<field> <value>]... [--json] [-- <program arguments>...]
cmod sessions update [<session>] [--title <title>] [--model <model>] [--effort <level>] [--agent-type <type>] [--color <color>] [--metadata <name>=<json>|null] [--pinned <true|false>] [--resting <true|false>] [--repository-url <url>|''] [--parent '']
cmod sessions open <session>
cmod sessions release <session>
cmod sessions attach <session>
cmod sessions harnesses [--json]
cmod sessions current [--json]
cmod sessions call-tool <session> <tool> <json>
cmod sessions visit [<session>] [--at <time>]
cmod sessions answer <session> <number | words> [--json]
cmod sessions stop <session>
cmod sessions end <session> [--message <text>]
cmod sessions wait [<session>] [--condition <status>[,<status>]...] [--held <duration>] [--timeout <duration>] [--notify] [--json]
cmod sessions compact [<session>] [--keep <text>]
cmod sessions reload [<session>]
cmod sessions restart [<session>] [--plugin-dir <folder>]...
cmod sessions delete <session>
cmod sessions follow [<session>...] [--running] [--json]
cmod sessions index
```

A command that changes a session names who does it: the session it runs in, else the app `CMOD_AS=app+<name>` names, else you in a terminal you type in. Any other is refused with `Say who does this`.

Reads every conversation Claude Code saved, as the sessions, contexts, turns, subagents, and messages `sessions` answers a mod ([session.md](session.md)), and acts on them, so a person or an agent reads and drives them in a terminal as a mod does. `list`, `search`, `read`, and each action go through `cmod serve`, as a mod's `sessions` import does, so they reach the sessions of this computer and of each device a sessions provider serves. A `<session>` is the id `list` prints, or any start of it that no other session shares, as git takes a commit, and a start two sessions share fails and lists both. A `<session>` left out is the one the command runs in, which Claude Code names in `CLAUDE_CODE_SESSION_ID`.

- `list` lists the conversations of the current folder's project, or `--project`'s, newest first, each with its time, id, title, whether it runs or waits on a dialog, and its device. `--every-project` lists every project's, `--since` keeps those active in the last `30m`, `6h`, `2d`, or `1w`, or since a date such as `2026-10-01`, and `--running` keeps those open in Claude Code now, in every project unless `--project` names one, as `hc ls` lists every live terminal. `--device <name>` asks only that device's `cmod serve`, by the name or id `cmod device` prints, as `docker -H` asks one daemon, so a list of this computer's sessions sends nothing to other devices. `--timeout 5s` takes `30s`, `5m`, `6h`, `2d`, or `1w`, and a provider on another device that does not answer in that time is left out and named on stderr, as one line, or one `{"skipped":[...]}` line with `--json`. A project is a repository: a folder in a Git checkout with an `origin` remote lists every session of that repository, whatever folder each ran in, a moved or deleted checkout's included, and any other folder lists its own ([session.md](session.md#sessions)). `search` scopes the same way.
- `search` prints the 50 messages that best match the text, as cass ranks them: by BM25, which weighs prompts and replies 3, notes 2, tool calls 1, and any other message 1.5, the newest first among equals, each with its time, session, message id, and the words around the match, and leaves out earlier `cmod sessions search` calls. Its words are ANDed, any case, and `OR`, `NOT`, `-word`, `"a phrase"`, `prefix*`, and parentheses work. When fewer than 3 messages hold all the words as typed, those come first, then the messages that hold every word as typed or near, then those that hold any of the words. When the words as typed fill less than the limit, messages with words near them follow, after an `Also found:` line that names those words, as [`sessions.search`](session.md) reads near words. The matches of several devices merge by reciprocal rank fusion, as cass fuses its rankings. Each tool input value is searched in its first 1,024 characters, and tool results are not searched. `--every-project`, `--since`, and `--running` scope it as they scope `list`, `--limit` changes the 50, and `--before <session>:<id>` prints the page after the message it names, the last one of the page before. `--session` searches one conversation, and inside it `--task` searches a subagent and the subagents it started, `--turn` one turn, `--context` one context, and `--agent` keeps the main agent's messages, or with `--task` that subagent's own, without the subagents it started. `--sessions` prints each session with its number of matches instead, as cass's `--robot-format sessions`, and `--max-tokens <n>` stops the output at about n tokens, four characters each. `--timeout` bounds each other provider's answer as it does for `list`, and a provider that does not answer in time is left out and named on stderr.
- `read messages` prints one conversation's messages in order, each with its id: the session named, or the one the command runs in when Claude Code runs it. `--task` reads a subagent's messages instead, `--turn` keeps one turn's, `--after` starts after a message id, `--last` keeps that many from the end, and `--around <id>` keeps one message and the 3 before and after it, or `-C <n>`, as cass's `expand -C`.
- `read turns` prints the conversation's turns, each opened by a prompt and closed when Claude finishes. `--context` keeps one context's, and `--last` keeps that many from the end. With `--json`, a turn names the `device` it ran on, as `Turn.device` does ([session.md](session.md#turn-context-and-subagent)).
- `read contexts` prints the conversation's contexts, a new one after each compaction. Once a compacted session's process ends, and before cmod resumes one, cmod moves the rows the last compaction summarized out of the transcript into `<session>/summarized/` beside it, so Claude Code opens only what that compaction kept, and every read, search, export, and fork still holds the whole conversation. The move reads only what Claude Code then loads, because cmod follows each transcript as it grows.
- `--subagent <id>`, on `read` and `search`, picks a subagent, as `--task` did before 19.0.0, and `--task` still works there. On `start`, `--task` is a Board task.
- `read subagents` prints the subagents the conversation started, with `--subagent` the subagents that subagent started, and with `--nested` every subagent at any depth. A cmod before 19.0.0 runs it as `read tasks`, which still works.
- `read usage` prints the model and the context's tokens as of the last reply.
- `--task` reads the `turns`, `contexts`, and `usage` of the session a subagent's owner runs, the way they read the conversation's.
- `read state` prints what a running conversation on this computer resumes from. It reads the index without writing to it, so it never waits for another cmod that is writing the index.
- `read --exports <file>...` reads the conversation from export files, in order, such as ones copied from a computer that is off, through an index of its own that lives only while the command runs. So the index of this computer's conversations never lists it, and a mod that serves another device's sessions answers `cmod/Sessions` `read` in cmod's own shapes. It reads the messages, turns, contexts, subagents, usage, and state, with every flag each part takes, through the harness each file's header names.
- `export` writes the session's files to `--output`, as `docker export -o <file> <container>` does, through the harness that runs the session, and prints the cursor of what it wrote. It never pauses a running session. With `--since <cursor>` it writes only the bytes appended since the export that printed that cursor for an appended file, the whole of a file whose modification time or size changed, and each file that went away since as a removal that `import` deletes, so an app that uploads every few seconds copies only what changed. `import` reads the export files in order, as `docker import` does, through the harness each file's header names, puts the session on this computer under this computer's home and the harness's own folders with every path in it rewritten, and indexes it before it answers, so `open` and `read` find it at once with no `--exports`. `--cwd` names the folder the session ran in here, and by default that is the exporting computer's folder moved to this home. `--id <session>` places the files under a new session id, replacing the old id in every file's name and text, and `--title <title>` appends the title row that `/rename` writes, with no launch, for a conflicted copy of a session. `export` and `import` read and write files on the computer whose `cmod serve` they ask, as `docker` reads and writes on the daemon's host.
- `read mail` prints the mail sent to the session and sent by it, oldest first, each with its time, id, state, sender and recipient, and first line. `--last` keeps that many from the end. `--json` also gives each stretch of its delivery: `askedAt`, `heardAt`, `beforeMail`, `turnAt`, and `deliveredAt`.
- `send --task <board task>` counts the message, and the turn it starts, to that Board task. Without it, a message counts to the one task its text names.
- `send` sends the session a prompt, which it answers as its next turn, or with `--note` a note it reads with its next prompt, and prints `Sent message <id> to session <id start> (<title>) in <project> on <device>.` once `cmod serve` stored the message, without waiting on the session, then when the message arrives: it starts a turn now when the session is idle or ended, reaches a working session at its next tool call or once its turn ends, waits in its mail while the session waits for the person to answer a dialog, and waits there while no cmod plugin in a running session reaches `cmod serve`, failing once 10 minutes pass. With `--json` it prints the mail's `id`, `state`, and `isConnected`, the `session` it reached with its `title`, `project`, `device`, `isRunning`, `process`, and `waitingFor`, and `startsTurn`, which is `true` when the message starts a turn now and `false` when it waits, and is left out when cmod does not know the session's status. Inside Claude Code the mail goes from this session. The session takes it through its own cmod plugin, which counts it delivered only once Claude has it, as soon as no turn runs, or, when its cmod plugin has not reached `cmod serve`, as when Claude Code turns a session's mods off after its hooks worker crashes, once the session is resumed, and reads it inside `<cmod-message from="<id>" title="<title>" reply="cmod sessions send <id start> --reply-to <mail>">`, which names this session and the command that answers it, and leaves `title` out for a session with no title. Its terminal shows one line, `Message <mail> from <title> (<id start>): <first line>`, or `Message <mail>: <first line>` for mail sent from outside any session. The `cmod serve` of the session's device stores the mail in `mail.sqlite` in the cmod store before it delivers it, so a restart of either side never drops it, and the session's cmod plugin gets each queued mail, in order, when it reaches `cmod serve` again. `--reply-to <mail>` marks the mail as the answer to that one. A session that ended resumes on the prompt, unless it ran headless, with no terminal, as `claude -p` and the Agent SDK run one: its mail bounces to the Log as a warning naming the mail, and nothing wakes it.
- `start` starts a background session this session owns, and prints it, as one line of JSON with `--json`, while it is still starting. A start that fails after that tells the session that ran it why. `--task <board task>` hands it a Board task: `cmod serve` claims the task as the new session's Board profile before it launches the session, renews the claim while it runs, completes the task with the session's last reply once it ends or answers, and fails it with the end reason otherwise, and a claim Board refuses refuses the start with Board's error. `--agent-type`, `--model`, `--effort`, `--cwd`, and `--device` pick its agent, model, effort, folder, and device. `--fork <session>` starts it on a copy of that session's conversation, whole or through the message `--at` names, as `claude --resume <id> --fork-session` does, in the folder and harness of the session it copies, with each `--plugin-dir` folder loaded. With `--device <name>` of another device than the one that holds the session, it starts a fresh session there, whose first prompt carries the session's prompts and replies as text, newest messages first up to 100,000 bytes, ahead of the prompt, so the source's device can be off. That fork runs in the source's folder and harness unless `--cwd` and `--harness` name others, so a fork onto a device that lacks the source's folder takes `--cwd`. The session a fork copies is only its source and gets no mail of the task. Outside Claude Code, a start with `--fork` is a session of its own that no session owns, on the computer that holds the conversation it copies. Outside Claude Code, a start without `--fork` is a session of its own that no session owns, in `--cwd` or the folder the command runs in, on `--device` or this computer, and cmod releases its Claude Code once it idles. There the prompt and `--title` are optional, so a start with neither opens an empty Claude Code that names itself from the person's first prompt, and `--parent <session>` makes that session, on any device, its owner, which gets every answer. `--id <session>` starts it under that id, a UUID for Claude Code, and a start whose id already runs or has a conversation answers that session and starts nothing, so a caller that records the id first can retry. `--attach` then runs `attach` on the new session in this terminal, as `docker start --attach` does, so a terminal app's `claude` command, such as Herdr's, opens a session cmod releases when it idles and opens again in the same tab on a key, an open, or a message. The Claude Code harness marks the folder a session starts in as trusted in Claude Code's `.claude.json`, unless it or a folder above it already is, so the session never stops on Claude Code's trust question. `--color` gives the new session the color `/color` picks, at its first start. A start from inside Claude Code makes this session the new session's `parent`. Each `--metadata <name>=<json>` gives the new session the metadata entry `<name>`, a mod's name, holding the JSON value, such as `--metadata anyhost='{"effort":"high"}'`, and a value that is no JSON is taken as a string.
- `start --plugin-dir <folder>`, repeatable, starts the session with each folder loaded in place of its installed copy for that session only, as `claude --plugin-dir` does, and `restart --plugin-dir <folder>` restarts a running session that way, keeping its conversation. Before the session starts, cmod writes `development/<session>.json` in the cmod store and builds each folder's program to `development/<session>/programs/<program>`, so a program job in that session runs its own copy of that build, and `providers()` and `provider(name)` there reach it, while every other session keeps the installed copy. Nothing is installed, no install or uninstall step runs, and no service is written. Once the session has ended, and 10 minutes after its last start at the earliest, `cmod serve` deletes the programs it built, and opening the session builds them again. A folder that is gone, or a build that fails, still opens the session, with the installed program, and the Log names the folder. `delete` deletes the files. Inside Claude Code the session still has this one as its parent. `--disable-plugins` turns off every installed plugin but cmod and the `--plugin-dir` folders for that session only, as `code --disable-extensions` does, so a probe measures one mod alone. Arguments after `--` go to the harness's program, as `docker run IMAGE [ARG...]` passes them to the container's command, such as `-- --debug-file /tmp/probe.log` for Claude Code.
- A session that another session's process starts, through any command, such as `claude` in a Bash call or `hc run claude`, becomes that session's task, as a Unix process's parent is whoever started it. `cmod serve` follows the new process's parents to a Claude Code session, then the parent of the herdr-core terminal it runs in. `hc run --no-parent` starts a session nobody owns.
- `start --harness <id>` starts the session in that harness instead of Claude Code, through the `cmod/Harness` provider that runs it ([session.md](session.md#harnesses)), with this session as its parent. `--model`, `--effort`, and `--agent-type` reach every harness. Each flag `start` does not know goes to the harness as a field, camelCase from kebab-case, so `--reasoning-effort low` goes as `reasoningEffort: 'low'`, and the harness refuses a field it does not take and names the ones it takes.
- `update` changes the session, or the one the command runs in, and prints `Updated session <id>.`: `--parent ''` clears the session's parent, so it leaves its starter's tasks and mails the starter no more, and a session cannot get a new parent, `--repository-url <url>` sets the repository of a session that has none, from a remote URL such as `git@github.com:Alice/Dent.git`, and fails with an error naming the session's repository when it has one. `--repository-url ''` clears a session's repository when its folder no longer names it, and the folder names the session's repository again, so a wrong import can be undone. It fails with the same error when the folder names that repository, and for a folder macOS guards, the repository the session's own cmod plugin read is the one the folder names. A token in an `https:` URL never reaches the stored `repositoryUrl`. `--title`, `--model`, and `--effort` are written by `cmod serve` into the session's transcript, the title as Claude Code's own `/rename` row, so they hold whether the session runs, waits for the person, or ended, and nothing runs `/model` or `/effort`, which change the person's default for every new session. A session cmod opened reopens on the same conversation with the new model and effort, at once when idle or once its running turn ends. One running in a terminal the person opened keeps running, and `update` prints `Updated session <id>. It runs in a terminal you opened, so cmod leaves it running, and it takes model <model> the next time cmod resumes it.` A `/model` or `/effort` typed in the session later wins, as the newer choice. `--color` runs `/color` in it, at once between turns or once its running turn ends. A session that ended refuses `--color` with `<id> is not running, so its <setting> changes when it runs again. Resume it, then update it.` `--metadata <name>=<json>` sets the session's entry `<name>` to the JSON value, as that mod, and `<name>=null` removes it. A running session's cmod plugin writes the change into its transcript, and for a session that ended `cmod serve` appends it to the end of the transcript, so `claude --resume` carries on the same conversation. A session's whole metadata holds at most 262,144 bytes of JSON. `read metadata` prints each entry, `list --json` and a mod's `sessions.list({ metadata })` read it back, and `list` and `search` with `--metadata <name>.<key>=<json>` keep the sessions whose entry `<name>` holds that key with an equal value, or with `--metadata <name>=<json>` those whose whole entry equals it.
- `call-tool` runs a tool in the session, as a mod's `Session.callTool` does, with its input as a JSON object, and prints the result as JSON.
- `visit` marks the session's reply read now, or at `--at`, which moves its `visitedAt`.
- `read surfaces` prints each app that shows the session, one a line.
- `read commands` prints each slash command and Skill the running session takes, with its description, one a line.
- `read hooks` prints, for the cmod plugin and for each mod that answers `cmod:hookTimes`, each Claude Code event it handled since it loaded: its calls, the milliseconds its own handler ran, and the milliseconds the plugins after it ran, longest first. It names which plugin holds a busy hooks thread. A mod built on an older `@cmodjs/core` does not answer.
- `current` prints the id of the session that runs the command, which Claude Code names in `CLAUDE_CODE_SESSION_ID`, and with `--json` that session's data as `list --json` prints it. Outside a session it fails with `cmod sessions current prints the session that runs it, and this command runs in none. Run it inside a session.`
- `harnesses` prints each harness a session can start in, one for each `cmod/Harness` provider on this computer: `claude-code`, and each one a mod's program provides.
- `answer` answers the question a session is stopped at, the one Claude Code shows on its screen, and prints the question with the answer. A number, counted from 1 as the screen counts, presses that choice. Words decline the question, and reach the session as a message from the session the command runs in. With no question on its screen, it presses no key and fails. The session that started one is told its question, its choices, and this command.
- `stop` stops the session's running turn, as Esc does. `end` ends its Claude Code now between turns, or once its running turn ends, and stops the background work it runs. A session that is `waiting` at a question ends at once, because its turn never ends on its own. Each message another session handed on to it goes back to that session. A message another session sent before the end no longer starts the session, and its sender is told. A Board post and a person's message still do. It ends each session this way: a `claude --bg` session through `claude stop`, a session in a herdr-core terminal by ending the terminal's program, and any other with SIGTERM to its Claude Code, then SIGKILL after 5 seconds, so the session's mods never read the end as the person quitting. It records the session's `end` first, as `end` with the command as `by` and the signal it sent, and `read` and `list --json` show it for a session that runs nowhere, with `release`, `idle`, `quit`, `lost`, and `shutdown` as the other reasons ([The end of a session](session.md#session)). Between turns it waits up to 10 seconds for Claude Code's record of the session to go, as `docker stop` waits for the container, then prints `Session <id> ended.`, or fails naming what the session still waits on, such as the dialog `/exit` opened. It exits 0 once the process ended, and names each task of the session on a device it no longer reaches on stderr, as `unreached` with `--json`, because that task still runs. During a turn it prints `Session <id> ends once its turn ends.` With `--message <text>`, `end` keeps the text in the session's `end` as `message`, which `list --json` shows, and once the process ended it writes `\r\n<text>\r\n` to the terminal the process ran in, when that terminal still exists, as `docker stop` leaves a container's last words in its log. It then prints `Ended <id>. Its terminal shows the message.` or, for a terminal that closed with the process, `Ended <id>. Its terminal closed with it, so the message is only in its end.` With `--notify`, `wait` returns at once and `cmod serve` mails the session that ran it, as a note from the waited session, when the condition is reached. `wait` waits for the session's process to reach a status, as `docker wait` waits for a container to stop, and `--condition` takes `starting`, `ready`, `running`, `waiting`, `stopped`, or `error`, or `ended` for a session that runs no process, separated by commas, `ended` by default. `--held` keeps waiting until the condition has held that long without a break, and `--timeout` fails once that long passes, each as `30s`, `5m`, `6h`, `2d`, or `1w`. It prints `Session <id> reached <status>.`, or the session's data as `list --json` prints it with `--json`, and exits 0, and a timeout or an end it did not wait for prints why and exits 1. `compact` compacts its conversation once its turn ends, keeping what `--keep` names, and waits for the next turn when the person stopped this one with Esc. `reload` reloads the session's plugins and skills, and `restart` runs Claude Code's `/restart` in it: at once between turns, printing `Session <id> reloads its plugins and skills now.` or `Session <id> runs /restart now.` as soon as the session took it, since both restart the cmod plugin that answers, or once its running turn ends, printing the same line with `once its turn ends.` Claude Code restarts a session only for a `/restart` typed at its prompt, so `restart` types it in the session's terminal through `cmod/Terminal` ([cmod terminal](#cmod-terminal)), and fails for a session no terminal runs, as one `claude --bg` started. A draft the person left in the prompt box is taken out before the keys and put back, unsent, once the session is up again. `delete` deletes a session that ended.
- `attach` is the program a pane runs for a session's whole life, as `tmux attach` and `docker attach` are. While the session's process runs in a herdr-core terminal it runs `hc attach` on that terminal, and for a session on another device on that device's machine, which `hc machine ls` names. In a herdr-core terminal it labels that terminal `cmod.session=<session>` while it runs, so a Herdr dock shows that session's views. Detach with ctrl+`\`, and `attach` exits 0 while the process keeps running. Once the process ends, as `release` ends it, `attach` draws the session's title, `Released` or its process status, and its last reply, so the pane keeps the session. Enter then opens the session again and attaches to its new terminal, as does a message or another app's `open`, and `q` exits 0.
- `follow` prints each message, turn, context, and subagent change of this computer's sessions named as Claude Code saves it, until stopped with Ctrl+C. `--running` follows every running session of the project too, and each one that starts later.
- `--json` prints JSON instead of one line each.
- `index` reads every saved conversation into the index at `~/.local/share/cmod/history.sqlite` and its weekly files in `history/`, which hold where each message is in its transcript, its searchable text, a compressed copy without tool output, and each conversation's turns, with the device each ran on, contexts, and tasks. While cmod has set up a mod other than cmod, the cmod plugin runs it in the background at each session's start, and a second run while one is running exits at once. The index forgets a conversation whose transcript is deleted.

A cmod plugin before 8.0.0 runs `cmod history`, with `sessions` for `list`, each part of `read` without `read`, and `--all` for `--every-project`, which still works.

### cmod terminal

```text
cmod terminal screen <session>
cmod terminal press <session> <keys>
cmod terminal show <session> [focus|peek|tab|right|down|hide]
```

Reaches the terminal that runs a session through each program that provides `cmod/Terminal`, such as Herdr. `screen` prints it as the person sees it, `press` types keys into it, such as `"1\\r"` to answer a dialog's first choice, where `\\r` is Enter and `\\e` is Esc, and `show` shows it in a pane of the app, focused unless a place is given. A session `claude --bg` started has no terminal.

`press` types as the account that runs it: the session it runs in, else `CMOD_AS=app+<name>`, else you in a terminal you type in, and any other is refused with `Say who does this`. When a session or an app pressed, what that terminal's session does as the person in the next 10 seconds, on the Board or to a session, is the presser's.

### cmod workspace

```text
cmod workspace [--json]
cmod workspace close <pane>...
```

Prints the spaces, tabs, and splits every app draws, one layout for all of your computers, with each pane's id and the title of the session it shows ([dependencies.md](dependencies.md#cmod-workspace-the-layout-every-app-draws)). `close` removes panes, and archives each session no other pane shows.

### cmod ui

```text
cmod ui list <widgets|views|pages> <session>
cmod ui draw <session> <mod> <id> [--columns <n>] [--surface <surface>] [--area <area>]
cmod ui press <session> <handler> [<json>]
cmod ui open <session> <mod> <id>
cmod ui close <session> <mod> <id>
cmod ui show <session> <client> [<mod>/<id>...] [--host]
cmod ui follow [<session>...] [--after <cursor>]
```

Reaches each running session's widgets, views, and pages from a script, as an app that draws them does over `cmod serve`'s WebSocket ([cmod serve](#cmod-serve)). Each one is a call of the `cmod/UI` interface ([ui.md](ui.md#every-app-reaches-them-through-cmod-ui)) through `cmod serve`, which sends it to the cmod plugin of the session it names, and prints the answer as JSON. A session no cmod plugin on this computer holds fails with `No session <session> runs on this computer, so it shows no UI.`

- `list` prints the session's widgets, each `{ mod, id, areas }`, or its views or pages, each `{ mod, id, title }`.
- `draw` prints the widget, view, or page as element data, with each handler as `{ "$cmodHandler": <number> }`, or `null` while the mod has not drawn it yet. `--columns` is the width it draws in, 80 unless given, and `--surface` the app that draws it: `terminal`, the default, `desktop`, `mobile`, `vscode`, `browser`, or `herdr`. `--area` is the area a widget shows in, one of the areas it lists: `abovePrompt`, `belowPrompt`, `working`, `turnEnd`, or `dashboard`. Without it, a widget draws for the Dashboard when it lists the Dashboard, else for its first area. For `turnEnd`, it draws the session's last finished turn, and prints `null` before the first one finishes.
- `press` runs the handler with that number from one of the part's last two drawings, with the press `<json>` gives: `{ surface, key, kind, value, link }`, whose `surface` is `terminal` unless it names one. A press a session makes is that session's, so what the handler posts is the session's and not the person's.
- `open` and `close` show or take away the view or page in the session's Sidebar.
- `show` tells which views and pages one place an app draws in shows, as `cmod/UI` `show` does ([ui.md](ui.md#every-app-reaches-them-through-cmod-ui)), so each one counts as `isShown` in its mod. `<client>` names that place, and each part is `<mod>/<id>`. It replaces that client's last list, a run with no parts clears it, and `cmod serve` forgets a list 16 seconds after its client's last `show`, so an app runs it again before then. `--host` says the place hosts the session's views, as `isHost` does, and a run with `--host` and no parts keeps the host. `--visible` says the place shows the session's screen with no view or page, as `isVisible` does, so cmod holds off releasing the session.
- `follow` prints the next batch of `Change`, `Redraw`, `Open`, `Close`, and `Notify` events of the sessions named, or of every session, as `{ cursor, events, missed }`, and exits: at once when events came after the `--after` cursor, else on the next event, else after 8 seconds, the time `cmod serve` answers each poll within. Each event is `{ event: "Change", session, part }`, `{ event: "Redraw", session, mod, id }`, or `{ event: "Open" or "Close", session, mod, id }` for a view or page its mod opened or closed itself, and an `Open` the person asked for carries `isAsked: true`, or `{ event: "Notify", session, mod, id, title, text }` for a computer view's `notify`. Pass the `cursor` it printed to `--after` on the next run, so a loop that runs it again misses no event. `missed` is true when the events before the cursor are unknown: on a run without `--after`, once `cmod serve` started again, or once more events passed than `cmod serve` keeps, 500 of each. Then read every list and drawing again.

### cmod telemetry

```
cmod telemetry sum [--by <key>]... [--task <thread>] [--agent <agent>] [--project <channel>] [--commit <sha>] [--session <session>]... [--role <role>]... [--since 2d] [--until <time>] [--every-device] [--json]
cmod telemetry query [--session <session>]... [--role <role>]... [--name <span>] [--attribute <key>=<json>]... [--since 2d] [--limit <count>] [--every-device] [--json]
cmod telemetry commit
```

`cmod telemetry sum` prints what sessions' model requests cost: dollars, tokens, requests, and active time, one line for each group of `--by`, most dollars first, as `telemetry.sum` answers them ([mod.md](mod.md#telemetry-what-sessions-did-how-long-it-took-and-what-it-cost)). `--by` takes `task`, `agent`, `project`, `commit`, `session`, `model`, `kind`, or `day`, once for each key to group by, or several with commas. `--task`, `--agent`, `--project`, and `--commit` keep the requests of one, and `--every-device` adds up every device cmod reaches.

```console
$ cmod telemetry sum --by task --agent ag_x4p1vq7mzk2t --since 1d
task             cost   input  output  cache read  cache write  requests  active
th_osws74wktu3h  $42.94  1.2M  310.4k       61.0M         2.4M       988   1h15m
```

`cmod telemetry query` prints the OpenTelemetry spans and events of the sessions on this device, oldest first, each with its device, session, name, and duration, as `telemetry.query` answers them ([mod.md](mod.md#telemetry-what-sessions-did-how-long-it-took-and-what-it-cost)). `--every-device` asks every device cmod reaches and names each one that did not answer.

`cmod telemetry commit` records the commit a session just made as a `commit` span, with its hash in `vcs.ref.head.revision` and its checkout in `cmod.repository`, and each commit an amend or a rebase rewrote as a `commit.rewrite` span, whose `cmod.commit.rewritten` is the old hash. git 2.54 and later runs it by itself in every session cmod launches, through config in the session's environment, beside the repository's own hooks and with no file written to any repository. A checkout in a temporary folder records none.

### cmod board

```text
cmod board <command> [arguments] [--json]
cmod board read|tasks|inbox|schedules --store <folder> --device <id> [--json]
```

`cmod board` posts to channels, hands tasks to sessions, reads an inbox, and schedules posts on this computer's Board through `cmod serve`, as the session `CLAUDE_CODE_SESSION_ID` names, else the account `--as` or `CMOD_AS` names, else you in a terminal you type in. `cmod board --help` lists every command, and [board.md](board.md#from-a-shell) shows them.

`cmod board channels [list] [<prefix>] [--limit n] [--after <path>]` lists the channels by path, each with its last activity, and a saved view with its rules. `channels create <path> [--rules <json>]` makes a channel before anything posts to it, or a query channel with `--rules`, a JSON list such as `[{"channels":[],"labels":["task.blocked=jordan"]}]`, and says `exists` for a path that is taken. `channels rename <path> <to>`, `channels archive <path>`, `channels unarchive <path>`, and `channels delete <path>` change one, and a missing channel exits 1 with `channel not found`. A post to a query channel exits 1 with `<path> shows threads from other channels; post to one of them`, and a post to a message id's path with `<id> is a message; reply to it with cmod board reply <id>`. [board.md](board.md#channels) says what each does to a posted channel and to a query channel.

`--store <folder>` reads another computer's Board from a folder laid out as the cmod store keeps it, as `git --git-dir` reads any repository, and `--device <id>` names that computer's cmod device id, so its own thread ids (`<8 hex>-<n>`) read as `cmod serve` on it named them. `--device` is required with `--store`. `read`, `tasks` (the list), `inbox` (the list), and `schedules` run in this process on the files of every session found under `sessions/`. They reach no `cmod serve`, start no scheduler, fire no schedule, wake no session, and write no file. Every other command, `tail`, and `wait` refuse `--store`.

### cmod run

```text
cmod run <file> [arguments…]
```

Runs a TypeScript script that reads and drives sessions, for a person or an agent at a terminal. The script imports `sessions` from `@cmodjs/core/mod.js`, as a mod does, and `cmod run` connects it to `cmod serve` ([cmod serve](#cmod-serve)): `sessions.list`, `sessions.get`, and `sessions.search` read every session on this computer and through each sessions provider ([session.md](session.md#sessions-providers)), and a session's `send`, `start`, and `end` reach the session that runs it. A script hears no session, because a listener lives in the session it listens to, as a mod hears only the session it runs in, so its `on` and `before` methods throw `<script>: <method> works only in a mod's own session.` The script also imports `provide` and `providers`, which reach the programs that provide interfaces on this computer through the same connection to `cmod serve`, and a `provide` answers every session while the script runs ([dependencies.md](dependencies.md#interfaces-several-mods-answer-one-name)). The script reads its arguments from `Bun.argv[2]` on. Any other import of `mod.js` throws `a cmod run script imports only sessions, provide and providers from @cmodjs/core/mod.js`, because it belongs to a Claude Code session. `cmod run` ends once the script's top level has run.

```ts
import { Prompt, sessions } from '@cmodjs/core/mod.js'

const session = await sessions.get(Bun.argv[2])
const [last] = await session.messages({ last: 1 })
console.log(last?.type === 'reply' ? last.text : session.title)
await session.send({ type: Prompt, text: 'Run the tests again.' })
```

## Run in an install script

### cmod watch

```text
cmod watch
```

Tells every running session once a checkout `cmod link` linked builds after a change, so each one still running the old build offers Reload. It watches each file git lists in a linked folder, or each file outside `node_modules` and `.git` when the folder is no git repository. It compares each file's modification time and size with its last look whenever a file event hints at a change, every 400 ms for a minute after a change, and every 30 seconds after that, because macOS drops file events under load. It skips a change to a file git ignores, such as the `.claude-plugin/types/` Claude Code writes each time it loads the mod, a change inside the program's `output` folder, and a change to a file that is gone again and git does not track, such as a build's temporary file. Once a folder has had no change for 2 seconds, it bundles the mod's hooks module as `cmod publish` does, and checks that Claude Code loads the checkout with `claude plugin validate <folder>`, so a checkout Claude Code refuses fails as `Claude Code refuses to load <mod>` with its reasons. When a changed file is one the program's build reads, a file in `cli/` or one the JavaScript or TypeScript file `cli/package.json` `bin` names imports, such as the mod's own `src/`, it also builds the program `cli/` declares and links it as `cmod link` does, so the program in cmod's programs folder is never older than the mod. A change no program build reads builds no program. A program whose build failed builds again at the next change, whatever it changed. A build that changes the program stops its running copy, so a `singleInstance` or `isService` program restarts on the new build ([cmod program](#cmod-program)), and a build that writes the same program leaves the file and the copy as they are. A mod that builds writes the time of its last change to `plugins-changed`, then tells `cmod serve` through `cmod/Store`. A session that has not started the mod since then shows the `Plugins changed` toast once 35 seconds passed since the change and no turn runs, the time Claude Code takes at most to restart a `--plugin-dir` copy by itself, and no session reloads by itself. A bundle, load check, or program build that still fails 10 seconds after the last change is written to `build-failures.json`, told through `cmod/Store` too, and shows `<mod> does not build` with the error as one toast in each session working inside the checkout, the last program that built keeps running, and the toast goes once the mod builds. So an agent's half-written file offers nothing and shows nothing. At its start it bundles again each mod whose failure it finds in `build-failures.json`, so a failure an older cmod wrote goes once the mod builds. The cmod plugin starts one only in a session that an app shows, once a mod is linked, at the session's start or later, so a device with no linked mod runs none. The first holds `watch.lock` in the cmod store, watches, and touches its file there every 5 seconds. Another one exits at once while it runs, and the cmod plugin of each such session starts one again once that file is gone or 15 seconds old, so a device runs one watcher however many sessions it has open. Once it listens to `cmod serve`, or finds no `cmod serve` to reach, each time it connects again or loses `cmod serve`, and on each `cmod/Store` change of the links or the plugins, it reads the linked folders and the newest cmod in the cmod store, the newest version folder of `bin/cmod` that the launcher runs. The launcher tells that a newer cmod landed, as a `cmod/Store` change of the plugins, the first time it runs it. A `cmod watch` older than that exits and lets go of `watch.lock`, so after a cmod update the new cmod's watcher judges the linked mods by its own rules. It also exits once the process that started it ends, so a session that crashed leaves no watcher behind.

A cmod before 4.1.0 linked a checkout by writing it into `CLAUDE_CODE_PLUGIN_DIRS` in the `env` block of Claude Code's `settings.json`. `cmod watch` at its start, and `cmod setup`, link each folder still in that list as `cmod link` does now and take it out of the list. A folder that fails to link stays in the list, and its error prints on stderr.

### cmod download

```text
cmod download <program> <machine> <url> <sha256> [<machine> <url> <sha256> …]
```

Downloads a program for an install script: fetches the download for this machine, checks its SHA-256, unpacks it, and moves `<program>` to `$CMOD_CACHE/bin/<program>`, the mod's cache folder. It links cmod's programs folder and `$CMOD_DATA/bin/<program>`, where cmod 7 put it, to that file. Before the install step, `cmod setup` moves each program cmod 7 downloaded to `$CMOD_DATA/bin/` there and leaves that link in its place. [install-steps.md](install-steps.md#download-a-program-in-an-install-step) explains it.

## Run from a mod's program

A mod's own program runs outside any session, as one copy per computer or over `ssh` on a computer with no Claude Code open. These give it what a mod reads in a session.

### cmod options

```text
cmod options get <mod> [--project <folder>]... [--json]
cmod options set <mod> <key> <value>
cmod options unset <mod> <key>
```

`unset` takes the person's value of one option off, so the mod reads the default its declaration gives, or a project's or the organization's value, at its next start, and keeps the person's other values. It leaves a secret option, which Claude Code keeps in the system keychain.

`get` prints a mod's option values in two levels. `person` holds the values the person set in `/config`. `projects` holds the values each project's committed `.claude/cmods/<mod>/options.json` sets, keyed by the project's git root as `git rev-parse --show-toplevel` prints it, or by the project's own folder outside git. With no `--project`, it reads every project cmod's conversation index holds a session of, and lists only those whose `options.json` exists. It skips a project inside `~/Desktop`, `~/Documents`, `~/Downloads`, `~/Library/Mobile Documents`, `/Volumes`, or `/home`, because macOS asks the person before cmod reads those folders. Each skipped folder prints on stderr as `cmod options get: skipped <folder>: <reason>` and lands in `unread`. `--project <folder>` reads each folder it names, protected or not. It leaves out secrets, and the entries a session would ignore, and names each of those on stderr. A session uses a project's value over the person's, and a value the person's organization locks over both, which this command cannot read outside Claude Code. `--json` prints `{ person, projects, unread }`:

```json
{ "person": { "<option>": "<value>" }, "projects": { "<project>": { "<option>": "<value>" } }, "unread": [{ "folder": "<folder>", "reason": "<why>" }] }
```

`set` sets one option of an installed plugin through `claude plugin configure`, the way `/config` sets it, such as `cmod options set my-mod branch main`. A list option takes its items separated by commas. It refuses a key the plugin's `plugin.json` `userConfig` does not declare. A field in Settings and the option questions a mod asks at its first start run it, and the mod reads the new value at its next start ([options.md](options.md)).

A mod built on `@cmodjs/core` before 8.0.0 runs `cmod options <mod>` for `get` and `cmod option <mod> <key> <value>` for `set`, and both still work.

### cmod device

```text
cmod device [--json]
```

Prints the computer as a mod's `device.read()` gives it: its id, name, operating system, and architecture ([mod.md](mod.md#device-the-computer-the-session-runs-on)). It runs the same reader, so a program names each computer by the id its mod sees. `--json` prints `{ id, name, os, arch }`. On a computer with no machine id, it exits 1 and says so.

### cmod data

```text
cmod data [--json]
```

Prints the data folder of each mod cmod set up, the folder its `mod.dataFolder` names, so a program that moves a person's work to another computer knows what to copy. It reads the mods from the install records in the cmod store, as `cmod list` does, adds the cmod plugin, which has no install record but keeps each session's subagents and Log in its data folder, and leaves out a mod whose data folder does not exist. It leaves out each `mod.cacheFolder`, such as the programs `cmod download` fetches, because a mod builds that folder again wherever it is missing ([mod.md](mod.md#mod-this-mod)). It leaves out `secrets.json`, which sits at the root of the cmod store, outside every data folder. It prints one `<mod> <folder>` line for each mod, and `--json` prints a list:

```json
[{ "mod": "<mod>", "folder": "<absolute path of its data folder>" }]
```

## Run by cmod

cmod runs these itself. A person runs them to see a step's whole log, or to finish a step.

### cmod setup

```text
cmod setup <plugin-root> [--events]
```

Refuses a machine the `os` and `cpu` keys of the mod's `package.json` leave out. Downloads the program its `cmod.program` names, or builds it from the checkout's `cli/` when `cmod link` loaded the mod, so a linked checkout whose version has no release yet still sets up, and links it into cmod's programs folder, which Claude Code runs it from by its name, and into `~/.local/bin` unless a file there is not cmod's. Runs the mod's install step, saves its uninstall step, binds its hotkeys, and records the mod as set up, asking nothing first ([install-steps.md](install-steps.md#when-the-steps-run)). Linking a new version stops the running copy of a program the mod runs as one copy or as a service of the computer, so it restarts on the new program, and an install step that fails links the old version back and stops the new one's copy the same way ([cmod program](#cmod-program)). A mod installed from a marketplace whose automatic updates the person has not turned on or off gets them turned on, unless the marketplace is a folder, which Claude Code reads in place, through `"autoUpdate": true` on the marketplace's `extraKnownMarketplaces` entry in Claude Code's `settings.json`, and the setup says so. An unchanged mod runs nothing. `--events` prints one event per line for a program to read, and the mod's install toast in Claude Code reads them. Before all of that, it links each folder a cmod before 4.1.0 left in `CLAUDE_CODE_PLUGIN_DIRS`, as [`cmod watch`](#cmod-watch) does.

### cmod teardown

```text
cmod teardown <plugin-name> [--events]
```

Runs a removed mod's saved uninstall step, then deletes its install record, the saved step, every version of its program, its data folder, its cache folder, and `instances/<plugin-name>/`, where its `singleInstance` and `isService` programs keep each running copy's pid and address, stops and deletes each service of the computer it runs a program as, with its record and log in `services/<plugin-name>/` ([cmod program](#cmod-program)), takes each web app it put on the person's tailnet off it and deletes `tailnet/<plugin-name>/`, takes out each Claude Code setting it changed that still has the value it set, deletes its secrets ([cmod secrets](#cmod-secrets)), and deletes its entry in `consent.json`. It keeps the mod's config folder, `~/.claude/cmods/<plugin-name>`. A failed uninstall step keeps the record, so `cmod teardown` can run again.

### cmod hotkeys

```text
cmod hotkeys list <mod | plugin-root>
cmod hotkeys set <mod | plugin-root> <hotkey> <combo>
cmod hotkeys reset <mod | plugin-root> <hotkey>
```

`list` prints each hotkey of a mod on a line: its name, the combo it has now or `none`, its title, and its default combo. `reset` binds a hotkey to its default combo again, or takes its combo off when it has no default.

`set` binds one hotkey of a mod to a new combo in Claude Code's `keybindings.json`, such as `cmod hotkeys set my-mod toggle ctrl+shift+n`, and removes the combo it had. It binds a hotkey without a default combo the same way. A plugin root holds a `/`, such as `./my-mod`, so a mod Claude Code loads with `--plugin-dir`, which has no install record, binds its hotkeys too. A combo in Settings, under the mod, Hotkeys, runs it, and so does the cmod plugin for its own two hotkeys at its first start, with its own plugin folder. It refuses a combo that is not one, and a combo the person already bound to something else, with `<combo> already runs something else in ~/.claude/keybindings.json. Pick another combo.` The mod's next update keeps the combo ([mod.md](mod.md#hotkeys)). A cmod plugin before 8.0.0 runs `cmod hotkey` with the same arguments, which still works.

### cmod preferences

```text
cmod preferences [--json]
cmod preferences set <name> <true|false>
```

The list prints each thing cmod itself does for all your mods on a line: its name, `on` or `off`, and its title. `--json` prints each as `{ name, title, value }`. `set` turns one on or off, such as `cmod preferences set servesTailnet false`, which takes every web app off your tailnet. It writes `preferences.json` in the cmod store, and every session and `cmod serve` read it again, as Settings does when you press one there.

### cmod secrets

```text
cmod secrets store <mod> <key>
cmod secrets get <mod> <key>
cmod secrets delete <mod> <key>
cmod secrets list <mod>
```

`list` prints the keys a mod keeps, one per line, and never a value.

Keeps a mod's secrets, for `mod.secrets` and the mod's own programs ([mod.md](mod.md#mod-secrets)). `store` reads the value from stdin, such as `printf '%s' "$TOKEN" | cmod secrets store my-mod token`, and refuses a terminal, where the value would show, and an empty value. `get` prints the value to stdout as it was stored, with no newline added, and prints nothing for a secret the mod does not have. `delete` removes one secret. A value never goes in the arguments, where every process on the computer can read it. A mod built on `@cmodjs/core` before 8.0.0 runs `cmod secret` with the same arguments, which still works.

Every mod's secrets live as plain values in `secrets.json` at the root of the cmod store, mode 600, as `{ "<mod>": { "<key>": "<value>" } }`, on every platform and with no keychain. A value cmod 7.0.0 or older sealed on macOS is opened once with the `cmod Safe Storage` key in the login keychain and written back plain, the first time it is read or the file changes. `cmod teardown` deletes the secrets of a removed mod.

### cmod settings

```text
cmod settings update <mod> <user|project|local> <json> [--project <folder>]
```

`update` changes Claude Code settings for a set-up mod, as its `settings.user.update`, `settings.project.update`, and `settings.local.update` do ([mod.md](mod.md#settings-claude-code-s-settings-files)), such as `cmod settings update my-mod user '{"env":{"EDITOR":"vim"}}'`. It merges the JSON object into the user, project, or local settings as a JSON Merge Patch: an object merges into the object already there, `null` removes the key, and an array or any other value replaces it. The project and local settings are those of `--project`, the current folder when it is left out, and `mcpServers` in the project settings goes to `.mcp.json`. cmod keeps every other key and the file's formatting, and `cmod teardown` takes out each value the mod set that is still the same, then each object that leaves empty. A cmod plugin before 8.0.0 runs `cmod settings <mod> <user|project|local> <json>`, with no `update`, which still works.

### cmod rules

```text
cmod rules sync [--project <folder>] [--plugin <folder>] [--json]
```

`sync` links the `rules/` folder of each mod that is on into Claude Code's rules folder, and removes the link of each that is off or removed ([mod.md](mod.md#rules)). A mod the person installed links at `<config>/rules/<mod>`, and one turned on only for `--project`, the current folder when it is left out, links at `<project>/.claude/rules/<mod>`. It prints the rules it linked. With `--json` it prints `{ linked, placed, removed, watched }`, where `placed` and `removed` name the mods whose link this run made or took away, and `watched` lists the files and folders whose change can change the next run. `--plugin` names the cmod plugin's own folder, whose `rules/` links for every project, because the cmod plugin has no install record. `cmod install`, `update`, `remove`, `enable`, `disable`, `setup`, `teardown`, `link`, and `unlink` run it after they succeed. The cmod plugin runs it with `--plugin` when a session starts and before a prompt, each time only when a `watched` path changed since its last run. A cmod plugin before 8.0.0 runs `cmod rules` with no `sync`, which still works.

### cmod task

```text
cmod task start <prompt> --title <title> [--clone [--at <message>]] [--agent <type>] [--model <model>] [--cwd <folder>] [--metadata <name>=<json>]... [--harness <id>] [--<field> <value>]... [--json]
```

Starts a task in a new background session, for a mod's `startTask` with `isBackground` on a cmod plugin before 16.8.0, which runs this command ([session.md](session.md#act-on-a-session)). It hands the task to `cmod serve` as `cmod sessions start` does, with the session it runs in as its `parent`, which `cmod serve` finds as it finds the starter of `cmod sessions start`, so `cmod serve` keeps the task and wakes that session at each answer, question, failure, and end. `--clone` forks that session's conversation, through the message `--at` names and nothing after it. `--agent` and `--model` pick the agent definition and the model, `--cwd` the folder, the current folder when it is left out, and each `--metadata <name>=<json>` entry reaches the new session's metadata. Each flag `start` does not know goes to the harness as a field, camelCase from kebab-case, as `cmod sessions start` hands one. It prints the task, as one line of JSON with `--json`.

### cmod program

```text
cmod program <mod> [--web-app] [--start-timeout <seconds>] [--no-wait | --service [--env <name>]... [--process-type <type>] [--socket <path>] | --remove-service [--reason <text>]] -- <command…>
```

Runs one copy of a mod's program for the whole computer, for a `program` job with `singleInstance` ([jobs.md](jobs.md#program)). The first one takes `instances/<mod>/<program>.json.lock` in the cmod store, runs the command without `CLAUDE_CODE_SESSION_ID`, because the copy serves every session, and with `CMOD_MOD`, the mod's name, and `CMOD_PROGRAM`, the program's, which `connect()` reads to provide interfaces ([dependencies.md](dependencies.md#connect-a-program-s-connection-to-cmod-serve)), and `CMOD_DATA` and `CMOD_CACHE`, the mod's data and cache folders, which an install step gets too ([install-steps.md](install-steps.md#how-a-step-runs)), writes its first line on standard output, its address, with the copy's pid and start time to `instances/<mod>/<program>.json`, and prints it. It tells `cmod serve` through `cmod/Programs` each time it writes or deletes that file, so every session reads it again at once. For a program that prints nothing and only provides interfaces through `connect()`, it writes the copy's pid and start time there, with no address, once `cmod serve` says the copy provided one, so every command that stops a copy finds both kinds, and prints `provided`, which the session reads as the copy's start. It asks `cmod serve` again every 5 seconds while `cmod serve` is down or starts again. It touches its file in the lock every 5 seconds. With `--no-wait`, which a mod's session passes, another one touches the holder's file, prints `held`, and exits 0, and the session reads the address from `instances/<mod>/<program>.json` and runs `cmod program` again once that file is gone or the holder's file is 15 seconds old. Without it, as a mod built on `@cmodjs/core` before 5.3.0 runs it, another one prints the address in that file, then each new one as it changes, and reads the file and tries the lock again each time that file changes and every 5 seconds, so it takes over once a holder that was killed leaves its lock stale. A lock whose process is gone counts as free. The holder stops its copy and gives up the lock on SIGTERM, SIGINT, or SIGHUP, and when the session that started it exits, which it checks every 5 seconds. When the copy exits on its own, the holder exits with the copy's exit code, and the copy's standard error passes through. The cmod command that replaces the program's file in the cmod store's `programs` folder stops the copy itself: `cmod setup` when it links a new version, or links the old one back after a failed install step, `cmod link` and `cmod watch` when a build of the linked checkout changes the program, and `cmod download`. It sends SIGTERM, then SIGKILL after 5 seconds, to the copy each `instances/<mod>/<program>.json` names, once its process and start time match, so the copy restarts whatever cmod program holds it, an older one included. The holder then deletes that file and exits with the copy. The session that ran it runs `cmod program` again a second later, and every other session does too once that file is gone, so one of them starts the new file and the others follow its address. A service's holder exits the same way, and launchd or systemd starts it again. A build with the same bytes, and a link placed again at the same file, leave the program as it was, so the copy keeps running. A new holder that finds a copy an earlier holder left running sends it SIGTERM, then SIGKILL after 5 seconds, and starts its own copy only once that one is gone, so two copies never run at once.

With `--start-timeout <seconds>`, the holder stops a copy that has not printed its address or provided an interface within that time, as systemd's `TimeoutStartSec` does, and a service's holder counts that as a failed start. Without it, a copy may wait as long as it needs before it serves, such as a program that serves only on the computer that holds its data. Until the copy is ready, the holder asks `cmod serve` every 5 seconds whether it provided an interface, so a `cmod serve` that restarts while the copy starts delays the record and never loses it.

With `--service`, which a session passes for a `program` job with `isService`, it makes the holder a service of the computer named `com.claudemodmanager.<mod>.<program>`: a launchd agent in `~/Library/LaunchAgents` on macOS, loaded into the person's login session, and a systemd user service in `~/.config/systemd/user` on Linux, enabled for `default.target`. Its file is mode 600, because it holds the program's environment. The service runs `cmod program <mod> -- <command…>` through the cmod store's `programs/cmod` at login and again whenever it exits, launchd at most once every 10 seconds and systemd 10 seconds after the exit, with `HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_CONFIG_HOME`, `CLAUDE_CONFIG_DIR`, and `HERDR_APP_HOME` as the session has them, so the program reads the same folders the session does, such as its `CMOD_DATA` and `CMOD_CACHE` and the Herdr home, a `PATH` of the cmod store's `programs` folder, `/usr/local/bin`, `/opt/homebrew/bin`, `/usr/bin`, `/bin`, `/usr/sbin`, and `/sbin`, `CLAUDE_CODE_EXECPATH`, and each `--env` variable, which the job passes for each key of its `environment`, `PATH` included. The `PATH` is fixed, because sessions started from different shells hold different ones, and a service rewritten for each would restart at every session start. `CLAUDE_CODE_EXECPATH` names the Claude Code of the session that wrote the service, so a `cmod` command the program runs finds Claude Code though the `PATH` holds none. It names the path Claude Code's updates keep, `~/.local/bin/claude` when that launcher runs the same install, because the updater deletes old versions and a service rewritten for each version would restart at every update. cmod records it in `services/<mod>/<program>.json` in the cmod store. On macOS the launchd agent writes the service's standard error, the program's and cmod's own, to `services/<mod>/<program>.log` beside that record, because launchd keeps no output of its own. Each holder that starts the program first cuts a log over 1 MiB to the whole lines of its last 512 KiB, so a program that fails at every restart, which launchd starts again every 10 seconds, never fills the disk. Linux keeps the program's output in the systemd journal, so the systemd user service writes no log. It holds the mod's lock in the cmod store while it writes and loads the service, so sessions that start the mod at once, as every session does after an update, never load it beside each other or beside `cmod setup` or `cmod teardown` of the mod. It loads the service when it is new, changed, or not loaded, prints `held`, and exits 0, so the session follows the instance file as with `--no-wait`, and no session removes a service every session shares because its program was slow or restarted. The service's own holder judges the program: a run that exits before `instances/<mod>/<program>.json` names it, which the holder writes when the program prints its address or `cmod serve` holds an interface its connection provided, or ends within 10 seconds of its start with a code other than 0, is a failed start, recorded in `instances/<mod>/<program>.starts`, which any other run clears. After a failed start the holder exits only once 10 seconds have passed since that start, so a program that fails at each start starts once in 10 seconds. Any other one runs again at once under systemd, and no sooner than 10 seconds after its last start under launchd. At the 5th failed start in a row, which those 10 seconds reach about 40 seconds after the first, the holder writes a failure to the Log naming what shows why, on macOS the service's log in the cmod store and on Linux `journalctl --user -u <label>.service`, and stops, disables, and deletes the service and its record as `cmod remove` does, keeping the log, and [`cmod list`](#cmod-list) shows the program `stopped` with the reason until a session applies the service again. When the computer does not take the service, such as a Linux device without a systemd user session, it deletes what it wrote, says why on standard error, and runs as `--no-wait` does. When the computer took the service, a loaded launchd agent or an enabled systemd user service, and starting it still failed, such as systemd refusing a program that exited too often, it stops, disables, and deletes the service and its record as `cmod remove` does, and fails with the service manager's error and what shows why, because the program fails and the person needs that error. The service restarts on a new program as every copy does, and `cmod teardown` stops and deletes each one.

With `--web-app --port <tailnet port> [--target-port <port>]`, which a session passes for a `program` job with `isWebApp`, `port`, and `targetPort`, the holder puts the copy on the person's tailnet while `servesTailnet` in `preferences.json` in the cmod store is on, as it is unless the person turned it off, and `tailscale status --json` says Tailscale is signed in with HTTPS on. It finds `tailscale` on its `PATH`, then at `/Applications/Tailscale.app/Contents/MacOS/Tailscale`, the macOS app's own copy. It runs the copy with `CMOD_TAILNET_NAME`, the computer's tailnet name, and `CMOD_TAILNET_LOGIN`, the login of the computer's owner, and gives the copy `CMOD_PORT`, the target port, which is the tailnet port unless `--target-port` names another, and once the copy prints `127.0.0.1:<target port>`, runs `tailscale serve --bg --https=<tailnet port> http://127.0.0.1:<target port>` before it writes the address, so the instance file carries `tailnetUrl`, `https://<name>/` for port 443 and `https://<name>:<tailnet port>/` for another, from the moment a session reads it. A copy that prints another address is stopped. `tailnet/<mod>/<program>.json` in the cmod store keeps the declared port with the address, or the reason the copy is not on the tailnet, such as Tailscale signed out, HTTPS off, or that port already serving something else on the tailnet, which Settings shows. When another process holds the target port, the holder starts no copy, writes the holder from `lsof` to the Log, and exits 1 without counting a failed start. When the copy exits, the holder runs `tailscale serve --https=<tailnet port> off`, so no address on the tailnet points at a port the copy left. It stops the copy, which starts again as after any exit, when `cmod/Store` tells that `servesTailnet` changed, and when Tailscale becomes ready for a copy that started without it, which it checks every minute. A service passes `--web-app` on to the `cmod program` its service runs.

With `--socket`, which a session passes for a `program` job with `socket`, beside `--service`, the service manager holds that unix socket for every run of the service: a launchd agent's `Sockets` key on macOS, and a systemd `.socket` unit beside the service on Linux. The service's holder takes the socket once it starts, with `launch_activate_socket` on macOS or `LISTEN_FDS` on Linux, and gives it to its copy as file descriptor 3 with `LISTEN_FDS=1` and `LISTEN_PID`, the holder's own pid, so a call made while the copy restarts waits in the socket's backlog and the next copy answers it. When the path is gone or names another socket, the holder starts the copy with no socket and writes a warning to the Log, and the copy binds as it did before.

With `--process-type`, which a session passes for a `program` job with `processType`, the launchd agent carries that `ProcessType`: `Interactive` runs the program at the priority of an app, where launchd throttles a service with none on a loaded Mac, and `Background` runs it at the lowest. systemd has no such class, so a Linux service carries none.

With `--remove-service`, it stops the program's service, deletes its file, its record in `services/<mod>/<program>.json`, and its log, and exits 0, holding the mod's lock in the cmod store so it never runs beside `cmod setup` or `cmod teardown` of the mod. A program with no service changes nothing. With `--reason <text>`, which a failing service's holder passes, the removal line in the log gives that reason and the log stays. A session that starts a mod runs it for each record in `services/<mod>/` whose program the mod's setup no longer adds as an `isService` program, so a new version that dropped `isService` or renamed the program leaves no service of the old one. A session reads that folder without a process, so a mod with no `services/<mod>/` folder runs nothing for it.

With `--development <session>`, which a program job passes in a session `cmod sessions start --plugin-dir` started for the mod's folder, `cmod program` holds `instances/<mod>/<program>@<session>.json.lock`, runs `development/<session>/programs/<program>` of the cmod store in place of the programs folder's copy, and adds `CMOD_SESSION` beside `CMOD_MOD` and `CMOD_PROGRAM`, which `connect()` sends so only that session reaches the copy. It takes no `--service`.

### cmod serve

```text
cmod serve
cmod serve status [--json]
cmod serve profile <minutes>
```

`cmod serve profile <minutes>` sets `profileServeUntil` in `preferences.json` to that many minutes from now, and the running `cmod serve` samples its own CPU until then and writes `profiles/serve-<start>.txt` in the cmod store, leaving its service unit as it is.

Serves this computer's sessions to every session and script on it. The cmod plugin runs it as a service of the computer, `com.claudemodmanager.cmod.cmod`, of launchd's `Interactive` class on macOS, because every session waits on it ([cmod program](#cmod-program)). It listens on `serve.sock` in the cmod store, which only the person can open, and prints `unix:<socket>` once it listens.

On that socket it answers the `cmod/Sessions` interface as JSON-RPC ([dependencies.md](dependencies.md#interfaces-several-mods-answer-one-name)): it lists and reads every session from the conversation index it keeps open, as [`cmod sessions`](#cmod-sessions) does, carries each action on a session to the cmod plugin of the session that runs it, and tells a `Change` for each session that starts or stops running, is visited or deleted, or changes its tasks, goal, or status, of `part: 'messages'` for each session whose transcript changed, of `part: 'indexed'` for each session it indexed, and of `part: 'release'` for each session whose release policy an update changed, each only while a listener's matcher names that part. It keeps its conversation index current by itself, as `cass index --watch` does: it indexes a changed transcript 2 seconds after its last change and at most 5 seconds after its first, and every transcript at its start and every 5 minutes, so a list or a search reads the index and never waits to index. It lists each running session's `status` and `waitingFor` from Claude Code's record of it, `sessions/<pid>.json`, and adds what only the session's cmod plugin hears: a turn's start and end, the tool call a permission prompt or a question waits on, `contextPercent`, and `lastTurn`, which it reads from the conversation index when no cmod plugin tells one. It answers a session it does not hold with the not-held code, `-32098`, and a listener on anything but `Change` with `cmod/Sessions tells only Change, because a mod hears only the session it runs in.` It answers the same calls under `cmod/SessionStore` and `cmod/Session`, the names a cmod plugin from 7.0.0 calls it by. Each session's cmod plugin holds one connection to it and names its session. It provides `cmod/Store` and `cmod/Programs` itself, and tells their `Change` when Claude Code's `installed_plugins.json` changes and whenever a cmod command or session tells it it wrote a file of the cmod store or an instance file. It watches every file it follows as `cmod watch` does: a file event is only a hint to compare each file's modification time and size with its last look, which it also does every 400 ms for a minute after a change and every 30 seconds after that. It also holds every interface a program on this computer provides through `connect()`, and carries each call and listener to the connection that provides it, so each session reaches a program through its one connection to `cmod serve`. A program's providers end with its connection. It reaches a program from a 7.0.0 core, which serves its own wire and names its interfaces as `provides` in `instances/<mod>/<program>.json`, by connecting to the address there. It connects to the `cmod serve` of each device a `cmod/Devices` provider names, at the address the provider gives, or over the messages the provider carries with its `send` and `Message` ([dependencies.md](dependencies.md#cmod-devices-providers-on-your-other-devices)), lists that device's providers with its `device`, and carries each call and listener on one of them there. It offers another device only this computer's providers, and starts a background task whose `device` names this computer. A `Prompt` to a session that has ended goes to the `cmod/Sessions` program on this computer whose `session` answers for it, and otherwise wakes it under its own session id with `claude --resume` in a herdr-core terminal, a sub-agent of its owner's terminal when it is a task whose owner runs in one, `delete` deletes an ended session, and `visit` keeps when each session's reply was last read in `visited.json` in the cmod store. At its start it deletes each file of the cmod plugin's `before` folder, where a cmod plugin from before 7.0.0 kept its session's `before` listeners, whose session no longer runs, and moves `web-read.json`, the replies marked read before 7.0.0, to `visited.json`.

An app on this computer that is no session, such as cmod-herdr-ui, reaches the same calls over a WebSocket, as an editor reaches its language server. `cmod serve` listens for it on 127.0.0.1 at `/ui`, on a port the system picks, and writes the address and the token to `serve.json` in the cmod store, which only the person can read, as `{ "url", "token" }`. The same port answers `POST /rpc` with one JSON-RPC 2.0 request or a batch, and the answers in the response, as Ethereum's and MCP's HTTP transports do, and `/rpc/connect` and `/rpc/<connection>`, the long poll `serve.sock` speaks. It answers a request only with the token, as `Authorization: Bearer <token>` or `?token=<token>`, and deletes `serve.json` when it stops. cmod makes the token once and keeps it as cmod's secret `serveToken` ([cmod secrets](#cmod-secrets)), so a client keeps it across restarts.

While `Let agents on your tailnet reach your sessions` and `Open web apps from your other devices, through Tailscale` are on in Settings, under cmod, Preferences, Tailscale serves that port to the person's tailnet at `https://<computer>.<tailnet>.ts.net:8443/`, as Docker serves its one API on a TCP address once it is turned on, and `serve.json` names it as `api`. An agent on another device, a tagged one or a container behind one included, reaches every `cmod/Sessions` method there with the token: `cmod/Sessions.sessions`, `search`, and `read` read, and `send`, `startTask`, `abort`, and `end` act, each with the positional arguments a provider takes ([dependencies.md](dependencies.md#interfaces-several-mods-answer-one-name)). A `send` takes `from: { session, title }` to name its sender. It records the address in `tailnet/cmod/api.json`, always uses tailnet port 8443, and takes the address off once either preference is off. `cmod serve status` prints the socket, the apps address, the tailnet address or why it is off, and the token, and `--json` prints `{ socket, apps, api?, token }`:

```sh
curl -H "Authorization: Bearer $TOKEN" -d '{"jsonrpc":"2.0","id":1,"method":"cmod/Sessions.sessions","params":[{"running":true}]}' https://studio.example.ts.net:43120/rpc
```

At its start it also deletes the Herdr mod an older cmod placed in `mods/cmod/` of Herdr's home, each file that still holds what cmod wrote, as `herdr.json` in the cmod store records them, because cmod-herdr-ui draws every session in Herdr ([ui.md](ui.md#herdr-draws-them-through-cmod-herdr-ui)). A file it did not write stays.
