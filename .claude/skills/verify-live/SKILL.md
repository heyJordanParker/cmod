---
name: verify-live
description: Prove a cmod behavior in a real Claude Code session, because the test kit's fake Claude Code passes code that real Claude Code breaks. Use when a change depends on which events Claude Code fires and in what order, what it draws, what its validator accepts, or when it loads mods, and on "live run", "verify live", "run book", "prove it in Claude Code". Not for logic the test kit runs whole, such as parsing, records, or state values; use /tdd.
---

# Verify Live

The test kit's fake Claude Code (`core/src/testing/fake-claude.ts`, driven by `testMod`) is a model of Claude Code, and the session is the truth. A behavior only a session shows is proven only in a session.

## 1. Name each claim only a session proves

List each claim of the change that depends on Claude Code itself: which events fire and in what order, what it draws, what its validator accepts, and when it loads mods. Tests prove the rest.

These Facts were observed in Claude Code 2.1.289. Under a newer `claude --version`, the run proves each one it relies on again.

- `/cd` fires the engine event `command.run` with `command: 'cd'`, and no classic hook. When its `next(e)` resolves, `$.session.root()` returns the new project, and `$.session.cwd()` still returns the old folder until the next prompt.
- `classic.CwdChanged` fires only after a Bash command changes the shell's folder, and only when a settings or `hooks.json` hook for `CwdChanged` or `FileChanged` exists, which a cmod mod never has. The SDK fires `CwdChanged` to a mod's own hooks from `followSession` in `core/src/runtime/lifecycle.ts`.
- A Bash `cd` moves the cwd, never `$.session.root()`.
- Claude Code fires `classic.SessionStart` before every mod's `setup` has finished, and gives each hook 10 seconds. The SDK holds it at most 5 seconds for the mod to start (`startHoldMs` in `core/src/runtime/lifecycle.ts`), and a `cmod.call` to a mod still starting waits for its start. A mod that starts later runs its SessionStart hooks then, and Claude Code never reads their answer.
- Elements built by Claude Code's `Box` are opaque: a render reads no `props` or `children` from them.
- The condensed `ToolGroup` row and the permission dialog draw from data no render changes.
- A hook cannot read `addMargin`.

## 2. Build the fixtures and an isolated home

Every fixture, home, log, and socket lives under a new `/private/tmp/<task-slug>/`. The real `~/.claude`, `~/.config`, and `~/.local` stay untouched.

- `<model url>` is a model the run reaches with no real key: a local model proxy, such as one on `http://127.0.0.1:8317`, or a fake model the run serves. So `ANTHROPIC_API_KEY` takes a placeholder.
- Once any plugin hears `classic.MessageDisplay`, which every mod does, Claude Code 2.1.317 draws a reply's text only in the first text block that carries its API `message.id`. A fake model that answers every request with one id draws its first reply and hides every reply after it, so a fake model gives each response its own id, as the API does.
- cmod reads a session's earlier turns, its compactions, and what `cmod sessions read` prints from the harness adapter, which the `cmod-claude-code` mod provides. Every run therefore installs `cmod-claude-code` in its home beside cmod, before it starts the first session.
- Claude Code fetches its official plugin catalog over the network even with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`.
- Each hook event a chain of mods handles logs a `hooks module <plugins> <event> settled in <ms>` line in the `--debug-file` log, and each call a mod makes logs a `$.<noun>.<method> (<mod>)` line.
- tmux wakes a process stopped with `kill -STOP` when that process is the pane's own command. A run that stops Claude Code starts a shell in the pane, and `claude` from that shell.
- `CMOD_DIST_SERVER=file://<folder>` points the cmod bootstrap at a local release folder holding `v<version>/cmod-<os>-<arch>` and its `SHA256SUMS`.

### Start every `claude` command and every tmux server under `env -i`, on a socket only the run uses
tmux ignores `-e PATH`, and a tmux server hands its own environment to every session it starts, so the default tmux server leaks `XDG_CONFIG_HOME` and `NPM_TOKEN` into Claude Code. Start `claude` by its absolute path, so the real `~/.local/bin` stays off PATH and only the `cmod` the run installs answers.
Template:
    env -i HOME=<scratch>/home CLAUDE_CONFIG_DIR=<scratch>/home/.claude ANTHROPIC_BASE_URL=<model url> ANTHROPIC_API_KEY=isolated-probe-placeholder CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 CMOD_DIST_SERVER=file://<scratch>/releases PATH=<scratch>/home/.local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin TERM=xterm-256color LANG=en_US.UTF-8 tmux -S <scratch>/tmux.sock new-session -d -s <session> -x 200 -y 50 -c <project> '<absolute path of claude> --debug-file <scratch>/logs/debug-1.log'

### Install the mods from a local directory marketplace
Run `claude plugin marketplace add <scratch>/marketplace`, then `claude plugin install <mod>@<marketplace name>`, each behind the same `env -i` prefix without tmux. Each entry carries its own `node_modules`, installed from the packed SDK through /repack-core, and no `bun.lock`. Claude Code runs `bun install` against the npm registry for an entry that has a `bun.lock`. The cmod plugin's entry is a `git archive` of this checkout without `cli/`, which is what `cmod publish` releases. Claude Code 2.1.305 loads a directory marketplace's plugin from the marketplace folder, not from the `installPath` in `installed_plugins.json`, so a fixture change goes into the marketplace folder.

## 3. Write the run book

Write it as `RUN.md` in the Task's Evidence folder, `docs/agents/<NNN>-<task-slug>/`. One step per claim, in order. Each command is one line, so no step depends on shell state.

Template:
    ## <N>. <the claim this step proves>

    ```bash
    <one command>
    ```

    Look at: <the `tmux -S <socket> capture-pane -p` output, the debug-log line, or the file>.
    Result: <the exact text or state expected>. Any other result is a difference: record it.

IF you work in build mode:
### Hand the run book to your dispatcher
The Harness refuses every `claude` command but `--version` and `--help` in build mode. Your dispatcher runs the book through the `cto` Agent, which runs sessions and writes no fixtures, so every fixture is built before you hand it over.

## 4. Run each step and keep its Evidence

Save each step's capture or matched debug-log line as `<NN>-<step>.txt` beside `RUN.md`.

### Capture the whole screen before each key, in its own call after the last key returned
A capture sent beside a key shows the screen before Claude Code read the key. A permission dialog's cursor starts on `1. Yes`, so an `Enter` sent on a stale capture approves the prompt as the person.
Never: a `send-keys` in the same parallel batch as the capture it relies on, or an `Enter` while the pane shows `Do you want to proceed?`.

## 5. Correct the fake with every difference

IF the session contradicts the test kit's fake:
### Change the fake in the same change, with a test that fails on the old fake
Write the test with /tdd and watch it fail before you change the fake. A fake that stays wrong passes the next Agent's broken code.
