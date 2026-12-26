# Define a mod

`defineMod` describes a mod: its name, its state, its options, its hotkeys, and the `setup` function that adds everything to Claude Code and returns the methods it offers other mods. `registerMod` registers the definition with Claude Code.

## defineMod

```ts
defineMod<State, Name, Options, Hotkeys>(definition: ModDefinition<State, Name, Options, Hotkeys>): ModDefinition<State, Name, Options, Hotkeys>
```

```ts
type ModDefinition<State, Name, Options, Hotkeys> = {
  readonly name: Name
  readonly state?: State
  readonly options?: Options
  readonly hotkeys?: Hotkeys
  readonly installer?: readonly Step<State>[]
  setup(mod: Mod<State, Options, Hotkeys>): Api | void | Promise<Api | void>
}
```

- `name` is the mod's name. Use the `name` in `.claude-plugin/plugin.json`. Claude Mod Manager (cmod) keys the saved state and the options by this name, and the data folder and the Skill overrides by the plugin's name, so the two must match. `defineMod` throws `defineMod: the mod needs a name, such as the name in .claude-plugin/plugin.json.` for a blank name.
- `state` holds the starting values, grouped by how long they last. [state.md](state.md) explains the groups.
- `options` declares what a person sets, such as a token, and types `mod.options`. [options.md](options.md) explains them.
- `hotkeys` declares the key combos the mod listens for, each with a title and an optional default combo the person can change ([Hotkeys](#hotkeys)).
- `installer` lists the steps the person finishes in Claude Code after the options, such as signing in. [install-steps.md](install-steps.md#steps-in-claude-code) explains them.
- `setup` runs once when the mod starts. It adds listeners, widgets, views, pages, panes, styles, and jobs. It may be `async`. What it returns is the mod's API: an object of methods other mods call. Return nothing for a mod that offers none. [dependencies.md](dependencies.md) explains it.

```tsx
import { defineMod, sessions } from '../node_modules/@cmodjs/core/mod.js'

export const myMod = defineMod({
  name: 'my-mod',
  state: { session: { isGreeted: false } },

  setup(mod) {
    sessions.current.onPrompt(() => {
      if (mod.state.session.isGreeted) return
      mod.state.session.isGreeted = true
      mod.toast(`Hello from ${mod.name}`)
    })
  },
})
```

## When setup runs

Claude Code loads the mod at the start of each session. cmod then checks that the mod is set up, and runs its install step when it is not, with a loading toast above the prompt ([install-steps.md](install-steps.md)). An option with no default and no value is asked on the mod's install view, the `Install <name>` tab of the Sidebar. Then cmod loads the saved state, runs `setup`, marks as open each of the mod's panes that Claude Code already shows, and opens the install view again for each `installer` step the mod declares that is not done.

The first time a mod starts on a device, cmod shows the toast `Installed` under its name. Opened, it lists the mod's `plugin.json` `description`, what setup added, such as `Adds the my-mod pane, the Branch widget and /deploy.`, and what its install step set up, with a Settings button that opens Settings at the mod. A new version shows no toast of the mod's own: each running session keeps the version it loaded, and the cmod plugin's `Plugins changed` toast names `<mod> updated to <version>` with a Reload button ([commands.md](commands.md#install-mods)). A new session and `/reload-plugins` show no toast.

When a step fails, the mod stays stopped. Once another session sets it up, the mod starts at the next prompt of every session it stopped in, with no `/reload-plugins`.

A mod that loads while a session runs, such as after `/reload-plugins` or `/plugin install`, hears no SessionStart from Claude Code. cmod runs its `onSessionStart` and `beforeSessionStart` listeners before the next prompt instead, once, with the source `resume`.

When a step fails, the mod does not start. An error toast above the prompt names the failure, with the fix under it:

- `<mod>: state.<group> is not a lifetime. …` or `<mod>: state.<group> is not an object of values. …` when the declared state is not valid ([state.md](state.md)).
- `its state did not load: <error>` when reading the saved values fails.
- `it needs <titles>` when the person chose Not now on an option with no default, or no one can answer, as in `claude -p` ([options.md](options.md)). This one says `Retry asks for it.`, and `Retry` opens the question again.
- `its setup function threw: <error>` when `setup` throws or rejects.
- `its open panes did not load: <error>` when Claude Code cannot list the open panes.
- `the details of its session did not load: <error>` when Claude Code cannot name the session's id, model, or start time.

Each of these has `Retry`, which starts the mod again, and `Report` and `✕` ([ui.md](ui.md#toasts)). A failed step is critical, so its toast shows for an installed mod too.

## Rules

A mod's `rules/` folder holds rules in Claude Code's own rule format: one Markdown file per rule, with an optional `paths` list in its front matter. A rule without `paths` applies to every conversation, and a rule with `paths` applies when Claude reads a matching file.

```
my-mod/
└── rules/
    ├── tests.md        <- applies to every conversation
    └── sql.md          <- front matter paths: ["**/*.sql"]
```

While the mod is on, cmod links the folder into Claude Code's rules folder: a mod the person installed links at `<config>/rules/<mod>`, and a mod turned on for one project at `<project>/.claude/rules/<mod>`. A mod turned off for one project keeps its rules out of that project through `claudeMdExcludes` in the project's `.claude/settings.local.json`. A rule the person excluded with `claudeMdExcludes` stays out of the notes too. Turning the mod off and removing the mod remove the link, and an update links the new version's folder. cmod changes only the links and exclusions it made.

Claude Code reads rules without `paths` only as a session starts. So when cmod links a mod's rules into a running session, it adds them to the conversation as one note, and when it removes the link, one note says the mod's rules no longer apply. A rule taken out of the folder is withdrawn by a note too. When an update changes a rule without `paths`, one note gives its new text. Claude Code loads rules with `paths` itself, at the read that matches.

The `Installed` toast lists the rules, as in `Adds 2 rules: sql and tests.`

## The mod's badge

A prompt the mod delivers with `sessions.current.send({ type: Prompt, text })` draws in the transcript as one row: the mod's badge, then the prompt's first line, as a message from another session draws. Pressing the row shows the whole prompt. The badge holds the mod's name, with an icon and a color the mod declares in its `package.json` `"cmod"`, as a VS Code extension declares its `icon` and `galleryBanner.color`:

```json
{ "cmod": { "icon": "check", "color": "cyan" } }
```

`icon` names an icon, such as `check`, `bolt`, or `rocket`, drawn with the terminal's Nerd Font or as its plain symbol. `color` is a color a `Badge` takes. A mod that declares neither draws its name in a plain badge.

## Release notes

A mod's `CHANGELOG.md`, at its root, holds what changed in each version, written for the people who use it. It follows the Keep a Changelog format: an `## [Unreleased]` section for what is not released yet, then one `## [<version>] - <date>` section per release, newest first, with its entries under `### Added`, `### Changed`, `### Removed`, and `### Fixed`. A breaking change goes under Changed or Removed, and raises the major version.

```markdown
# Changelog

## [Unreleased]

## [1.4.0] - 2026-10-13

### Added
- /rollback undoes the last deploy, including its database migration.

### Removed
- /deploy-old. Use /deploy --legacy instead.
```

- `cmod publish` releases the version's section as the GitHub release's notes, and refuses a version with no section ([commands.md](commands.md#cmod-publish)). Every release ships the file.
- Settings shows the mod's Changelog, the whole file with the installed version at the top of the view.
- A linked checkout whose version has no section yet shows its `[Unreleased]` section, so the notes show as soon as the version moves.
- `cmod new` writes the file with an `[Unreleased]` and a `[0.1.0]` section.

## Register the mod with Claude Code

`hooks/hooks.json` names `hooks/register.ts` as the plugin's hooks module. `register.ts` calls `registerMod` and does nothing else:

```ts
import { registerMod, type AddHook, type PluginOptions } from '../node_modules/@cmodjs/core/register.js'
import { myMod } from '../src/mod.js'

export function register(addHook: AddHook, options: PluginOptions): void {
  registerMod(addHook, myMod, options)
}
```

```ts
registerMod<State, Options>(addHook: AddHook, definition: ModDefinition<State, string, Options>, options: PluginOptions): void
registerPermissionCheck(addHook: AddHook): void
registeredMod(): ModDefinition | undefined
```

`AddHook` is the function Claude Code passes `register` to add each hook, and `PluginOptions` the values it passes with it.

`registerMod` registers one handler per Claude Code event the mod can use, and routes each event to the mod. `options` is what Claude Code passes `register`: the values of the mod's options ([options.md](options.md)). `registeredMod` returns the definition `registerMod` got, for `cmod check` to read the mod's options without starting it. `registerMod` leaves out Claude Code's permission check, the events `tool.check` and `PermissionRequest`.

A mod that hears permissions calls `registerPermissionCheck` after `registerMod`. That covers `sessions.current.onPermissionCheck`, `beforePermissionCheck`, `onPermissionRequest`, `beforePermissionRequest`, and the `permissions` job:

```ts
export function register(addHook: AddHook, options: PluginOptions): void {
  registerMod(addHook, myMod, options)
  registerPermissionCheck(addHook)
}
```

A mod that allows or asks, with a `before` method or an `ask` rule of the `permissions` job, also declares `"approve": true` in its `package.json` `"cmod"`. `cmod check` adds the line when it is missing. Anthropic's plugin directory does not list a mod that can approve Claude's tool calls, so `cmod publish` leaves the code that allows and asks out of the bundle of a mod without `"approve": true`, and Claude Code decides those calls itself. A mod that only refuses needs no `approve`, and its bundle holds no code that allows, so the plugin directory can list it. A mod without `registerPermissionCheck` has no part in Claude Code's permission check, so the plugin directory reads it as one that never answers a permission. Without it, each of those methods and `mod.use(permissions(…))` throws `<mod>: <method> hears Claude Code's permission check, so hooks/register.ts must call registerPermissionCheck(addHook) after registerMod.` where it is called, so a mod that calls one in `setup` does not start. `cmod check` fails a mod whose `src/` uses one while `register.ts` does not call `registerPermissionCheck`.

Where an organization manages Claude Code, Claude Code passes a mod the person installed over on its classic hooks, the notes it adds to a prompt, its Skill and instruction-file text, and compactions, and runs those only for a plugin the organization lists in managed settings. There, the `on` and `before` methods built on them hear nothing until the organization lists the mod and the cmod plugin. `claude plugin validate` names each such hook.

Keep `register.ts` this small. Claude Code checks a hooks module before it loads it, and refuses some shapes, such as a `$` passed to a function in another module. The plugin directory reads the bundled module too, and flags it when the name of `register`'s first parameter is declared anywhere else in the bundle. `@cmodjs/core` declares `on` as a key, so name that parameter `addHook`. Declare `register` as a function, as here: `cmod publish` bundles the hooks module into one file, and Claude Code refuses a bundled `register` that is not one.

## mod: this mod

`setup` gets `mod`, of type `Mod<State, Options, Hotkeys>`. Every listener, render, and job gets the same `mod`. `mod` holds what belongs to this mod: its name, its folders, its values, its hotkeys, and what it adds to Claude Code.

```ts
type Mod<State, Options, Hotkeys> = {
  readonly name: string
  readonly folder: string
  readonly dataFolder: string
  readonly cacheFolder: string
  readonly secrets: { get(key): Promise<string | undefined>; store(key, value): Promise<void>; delete(key): Promise<void> }
  readonly state: Readonly<State>
  readonly options: OptionValues<Options>
  readonly hotkeys: { readonly [name in keyof Hotkeys]: Hotkey }
  every(ms, listener): Timer
  after(ms, listener): Timer
  use(job): Handle
  log(text, options?): void
  readonly widgets: { add(widget): Widget }
  readonly views: { add(view): View }
  readonly pages: { add(page): Page }
  readonly resources: { add(resource): Resource }
  readonly settings: { add(view): View; open(): Promise<void> }
  readonly panes: { add(pane): Pane }
  readonly styles: { add(style): Style }
  readonly toast: Toast
  ask(question, options?): Promise<string>
  readonly dependencies: CmodDependencies
}
```

- `name` is the mod's name from `defineMod`.
- `folder` is the plugin's own folder, where the files the mod ships live.
- `dataFolder` is the mod's own folder in the cmod store: `$XDG_DATA_HOME/cmod/data/<plugin name>`, or `~/.local/share/cmod/data/<plugin name>` when `XDG_DATA_HOME` is not set. The install step and each `program` job's program get the same folder as `CMOD_DATA`. cmod deletes it when the mod is removed ([install-steps.md](install-steps.md)). It holds what the mod cannot rebuild, such as a chat history, and `cmod data` lists it so a person can move it to another computer ([commands.md](commands.md#cmod-data)).
- `cacheFolder` holds what the mod can rebuild, such as an index or a download: `$XDG_CACHE_HOME/cmod/<plugin name>`, or `~/.cache/cmod/<plugin name>` when `XDG_CACHE_HOME` is not set. The install step and each `program` job's program get the same folder as `CMOD_CACHE`, and `cmod download` puts each program it fetches in its `bin/`. cmod creates it with `dataFolder` before the install step, and deletes it with `dataFolder` when the mod is removed. Nothing copies it to another computer, so the mod builds it again wherever it is missing.
- `secrets` keeps the mod's own keys, such as a token it got from a sign-in, out of its files ([mod.secrets](#mod-secrets)).
- `state` holds the mod's values. Assign to a key to change it ([state.md](state.md)).
- `options` holds the values a person set for the mod's options, typed from their declaration. Read-only ([options.md](options.md)).
- `hotkeys` holds each hotkey `defineMod` declared ([Hotkeys](#hotkeys)).
- `every` and `after` run a listener on a timer while the session runs.
- `use` adds a job, such as a slash command or a tool, and returns its handle ([jobs.md](jobs.md)).
- `log` writes a line, under the mod's name, to Claude Code's debug log.
- `resources` adds the HTML pages that the mod's app views and pages show ([mod.resources](#mod-resources)).
- `widgets`, `views`, `pages`, `settings`, `panes`, and `styles` add the mod's widgets, views, pages, views in Settings, panes, and styles. `toast` shows a short message and `ask` asks a question ([ui.md](ui.md)).
- `dependencies` calls the methods of other mods ([dependencies.md](dependencies.md)).

Everything that is Claude Code's or the computer's rather than the mod's is an import from `mod.js`, so a function in any file calls it without being handed `mod`:

```ts
import { agents, clipboard, commands, config, device, fs, hooks, http, instructions, metadata, model, process, providers, sessions, settings, skills, tools } from '../node_modules/@cmodjs/core/mod.js'
```

- `sessions` is the conversations: the one the mod runs in, every other one, and search across them. Everything that happens in a session, from a prompt to a permission dialog, is a method on it ([session.md](session.md)).
- `commands` is every slash command: it lists them, runs one, and hears or changes each run.
- `tools` lists the session's tools, and `agents`, `roles`, `skills`, `hooks`, and `instructions` list what a project's sessions have, whichever harness runs them. Each tells a change.
- `settings` is Claude Code's `settings.json` files: the person's, the project's, and the project's local one.
- `config` is the rows of Claude Code's `/config` menu.
- `model` asks a model one question, outside the conversation.
- `fs` reads, writes, lists, finds, and watches files.
- `metadata` reads and changes the mod's keys in one file's metadata.
- `process` runs a program.
- `http` fetches a URL.
- `device` is the computer the session runs on.
- `clipboard` puts text on the person's clipboard ([ui.md](ui.md#toasts)).

Each import works once the mod has started, in `setup` and anything it adds.

### mod.resources

`mod.resources.add({ uri, read })` adds one HTML page that an app view or page of this mod shows ([ui.md](ui.md#an-app-one-html-page-as-a-view-or-page)). It follows MCP Apps' `ui://` resources.

```ts
type ResourceInit = {
  readonly uri: string
  read(uri: string): ResourceRead | Promise<ResourceRead>
}
type ResourceRead = { readonly contents: readonly { readonly uri: string; readonly mimeType: 'text/html;profile=mcp-app'; readonly text: string; readonly _meta?: { readonly ui?: { readonly csp?: object; readonly permissions?: object; readonly prefersBorder?: boolean } } }[] }
type Resource = { changed(): void; dispose(): void }
```

- `uri` is matched exactly and starts with `ui://<mod name>/`. Any other uri throws `mod.resources.add takes a ui://<name>/ uri of this mod, got <uri>.`, with the mod's name.
- `read` returns MCP's `resources/read` result for the uri, or a promise of it. An app reads it once per session, and again after `changed()`.
- `changed()` tells every app that the page changed, so it reads it again. `dispose()` takes the resource back.

```ts
const runs = mod.resources.add({ uri: 'ui://demo/runs', read: async (uri) => ({ contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: await pageOf(mod.state.global.runs) }] }) })
mod.after(0, () => runs.changed())
```

### Take back what the mod added

Every `add` call, every `on` and `before` method, `fs.onChange`, `settings.beforeChange`, `settings.onChange`, and `hotkey.onPress` return a part or a `Subscription`, and each has `remove()`, which takes back what the call added. So a mod turns a feature off and on while it runs. Everything a mod adds is taken back when the mod stops, so a mod that keeps a feature for the whole session ignores what the call returns.

```ts
type Subscription = { remove(): void }
```

```ts
const watching = sessions.current.onToolCall({ name: 'Edit' }, () => void (mod.state.session.edits += 1))
mod.use(slashCommand({ name: 'stop-counting', description: 'Stop counting edits', reply: () => watching.remove() }))
```

### mod.secrets

```ts
mod.secrets.get(key: string): Promise<string | undefined>
mod.secrets.store(key: string, value: string): Promise<void>
mod.secrets.delete(key: string): Promise<void>
```

`secrets` keeps a key the mod gets by itself, such as the token a sign-in returns, apart from its files, as VS Code's `SecretStorage` does. `get` answers `undefined` for a secret the mod never stored or deleted, `store` replaces the value a key had, and `delete` of a missing key does nothing. A key the person types in is an option instead: `option.secret` shows it in `/config`, where Claude Code keeps it ([options.md](options.md)).

```ts
const token = (await mod.secrets.get('token')) ?? (await signIn())
await mod.secrets.store('token', token)
```

- Every mod's secrets live as plain values in `secrets.json` at the root of the cmod store, such as `~/.local/share/cmod/secrets.json`, which only you can read and write, on every platform and with no keychain, so a Mac nobody sits at never waits on a keychain prompt. The file sits outside every mod's data folder, so copying a mod's data never copies its secrets.
- Each mod gets only its own secrets. They are kept apart, not locked away: any program you run can read your files.
- A value never goes in a command's arguments, a log, a toast, or an error. `mod.secrets` hands it to `cmod secrets` on stdin, and a mod's own program reads it from stdout of `cmod secrets get <mod> <key>`, run as `programs/cmod` in the cmod store, such as `~/.local/share/cmod/programs/cmod` ([commands.md](commands.md#cmod-secrets)).
- `store` of an empty value fails, because `delete` removes a secret.
- cmod deletes the mod's secrets with its data folder when the mod is removed.

### mod.every and mod.after

```ts
mod.every(ms: number, listener: () => unknown): Timer
mod.after(ms: number, listener: () => unknown): Timer

type Timer = { readonly isRunning: boolean; stop(): void }
```

`every` runs `listener` every `ms` milliseconds until the session ends or the mod calls `stop()`. A tick that comes while the last run is still going is skipped, so a slow run never stacks up. A run that goes on past three ticks and a minute, such as one awaiting a request that never answers, writes one warning to the Log in Settings, `<mod>: one run of its every <ms> ms timer has gone on for <s> s, so the timer skipped every tick since.`, so give what a run awaits a deadline. `after` runs `listener` once, `ms` milliseconds from now, unless the mod calls `stop()` first. `isRunning` is true until the timer stops, and an `after` timer stops once it ran. A run that throws shows the error toast `The every <ms> ms timer failed`, or `The after <ms> ms timer failed`, and the next tick of an `every` runs again. `ms` is a whole number above 0 and at most `2147483647`, and any other `ms` stops `setup` with `<mod>: mod.every is <ms>. Give a whole number of milliseconds above 0 and at most 2147483647.`

A session at rest has one beat a minute, which starts as the session comes to rest. An `every` of 60,000 ms or more runs on the last beat before it is due, so an hourly one still runs once an hour, and the mod's lines then redraw once those runs have settled, or after 5 seconds. For a line that is at most a minute old at rest, read its data in an `every` of 60,000 ms and return the promise of the read. A shorter `every` keeps its own time, so its number can be up to `ms` older.

A watch that reacts on its own is `every` plus `mod.state` plus a `prompt` with no trigger: `every` checks the outside world, writes what it found to `mod.state`, and the panes and the prompt follow the state ([jobs.md](jobs.md#prompt)).

```ts
mod.every(60_000, async () => {
  const { stdout } = await process.run(['gh', 'run', 'list', '--limit', '1', '--json', 'conclusion'])
  mod.state.session.ci = JSON.parse(stdout)[0]?.conclusion ?? 'running'
})
```

### mod.log

```ts
mod.log(text: string, options?: { to?: 'debug' | 'transcript'; level?: 'warning' | 'error' }): void
```

`log` writes `<mod>: <text>` to Claude Code's debug log, which `claude --debug` shows. It is for what helps the mod's author find a fault and the person never needs to see. Tell the person with a toast instead ([ui.md](ui.md#toasts)).

With `{ to: 'transcript' }`, the line shows dim in the conversation, where the person reads it and Claude never does, such as "Formatted 3 files" after a turn.

With a `level`, the line is a failure the mod works around and goes on past, and it goes to the Log in Settings and `cmod log` too, which counts each repeat with the versions it happened on. An `error` shows a toast only where cmod shows a failure the mod throws: for a mod run from its checkout, in a session working inside it ([ui.md](ui.md#toasts)). A `warning` never shows one. Throw instead when the listener or handler cannot go on.

```ts
mod.log(`The rule ${name} did not load, so ${mod.name} skips it: ${messageOf(error)}`, { level: 'error' })
```

Every mod of a session runs its hooks in one worker, and Claude Code restarts that worker, every mod in it, when it answers no heartbeat for 20 s. So cmod times each listener, hook, slash command, tool, draw, and provider call from its start to its first `await`, as Chrome's Long Tasks time a script, and writes a warning to the Log for each one that holds the worker past 200 ms, a `ui.render` hook named with its component: `<mod>: <listener> took <ms> ms, any wait for a busy processor included, and every mod's hooks in this session waited. This time does not show that the mod is slow. To find out, run this work alone on every input this session gave it, with the data the mod holds, and measure its processor time.` Work after an `await` is not timed, so split a long loop with `await` between its parts.

To find out whether a mod is slow, draw each message of a session in the test kit and read the processor time the draw used. The first draw loads code, so each message is drawn four times and the quickest of the last three counts:

```ts
const tested = testMod(myMod)
const used: number[] = []
const draw = async () => {
  const before = process.cpuUsage()
  await tested.lines(BelowPrompt)
  const { user, system } = process.cpuUsage(before)
  return (user + system) / 1000
}
for (const message of messages) {
  await tested.add(message)
  await draw()
  used.push(Math.min(await draw(), await draw(), await draw()))
}
console.log(`the slowest draw used ${Math.max(...used)} ms of processor time`)
```

### Hotkeys

A hotkey is a key combo the mod listens for, such as `alt+shift+p` to show a view. The mod declares each one with a title and an optional default combo, and the person changes the combo in Settings, under the mod, Hotkeys, the way VS Code handles an extension's keybindings.

```ts
hotkeys?: { readonly [name: string]: { readonly title: string; readonly default?: Combo } }

type Hotkey = {
  readonly title: string
  readonly combo: Combo | undefined
  onPress(listener: () => unknown): Subscription
}
```

- A name is letters, digits, and `_`, starting with a letter. `title` is the label Settings shows beside the combo.
- A combo is one or two of `ctrl`, `alt`, `shift`, and `meta`, in that order, then a key: a letter, a digit, `f1` to `f12`, `tab`, `enter`, `escape`, `space`, `backspace`, `delete`, an arrow, `home`, `end`, `pageup`, `pagedown`, or a mark such as `/`. `ctrl+q`, `alt+shift+p`, and `ctrl+shift+k` are combos.
- `defineMod` throws for a name, a title, or a combo that is not one, and for two hotkeys with one default.
- `cmod check` writes the hotkeys into `package.json` `"cmod".hotkeys`, and `cmod publish` refuses a mod whose `package.json` differs from `defineMod`. The install question lists each default combo, and `cmod setup` binds it in Claude Code's `keybindings.json`. A combo the person already bound to something else keeps their binding, and the hotkey has no combo until they pick one in Settings.
- A hotkey without a `default` starts unbound. The install question and the Installed toast leave it out, and Settings lists it as unbound until the person binds it there or with `cmod hotkeys set` ([commands.md](commands.md#cmod-hotkeys)). Leave out `default` when the person should choose the key, such as for an action few people press.
- `combo` is the combo bound when the mod started, or `undefined` when `keybindings.json` binds none to the hotkey, such as when another binding kept the default or the hotkey has no default.
- `onPress` runs `listener` each time the person presses the combo. A view, page, or pane the listener opens shows at any width, because the press is the person's own ([ui.md](ui.md#views-and-pages)).
- `tested.hotkey(name)` presses a hotkey in a test ([testing.md](testing.md)).

```tsx
export const myMod = defineMod({
  name: 'my-mod',
  hotkeys: {
    toggle: { title: 'Show or hide the view', default: 'alt+shift+n' },
  },
  setup(mod) {
    const view = mod.views.add(myView)
    mod.hotkeys.toggle.onPress(() => view.toggle({ focus: true }))
  },
})
```

## commands: slash commands

```ts
commands.list(): Promise<CommandInfo[]>
commands.run(name: string, args?: string): Promise<{ text?: string; note?: string }>
commands.beforeRun(matcher?, listener: (run: CommandRun) => Answer | void, options?): Subscription
commands.onRun(matcher?, listener: (run: CommandRun) => unknown, options?): Subscription

type CommandInfo = { name: string; description: string; source: 'builtin' | 'plugin' | 'user' | 'mcp'; plugin?: string }
type CommandRun = { name: string; args: string; source?: 'builtin' | 'plugin' | 'user' | 'mcp'; from: Sender; session: string; cwd: string }
```

- `list` answers every command the person can type: Claude Code's own, each plugin's, the person's and the project's, and each MCP server's prompts.
- `run` runs a command, a built-in such as `compact` included, the way the person typing `/<name> <args>` would. It resolves the text the command printed and the note it left Claude.
- `beforeRun` runs just before any command runs, typed or run by a mod, and its answer changes it: `{ args?, note? }` runs it with new arguments and adds a note Claude reads after its output, `{ result, exitCode? }` answers in its place without running it, and `{ refuse }` runs nothing and shows the reason as its output. `exitCode` is what a `claude -p "/lint"` run exits with.
- `onRun` hears each command once it ran.
- A command a project or a plugin writes as a Markdown prompt, such as `/review`, also reaches `beforePrompt` after `beforeRun`, as its text goes to Claude ([session.md](session.md#change-what-happens)). A built-in such as `/model` reaches only these two.

```ts
commands.beforeRun({ name: 'compact' }, () => (mod.state.session.isDeploying ? { refuse: 'Compact once the deploy finishes.' } : undefined))
commands.onRun({ name: 'model' }, (run) => mod.log(`model set to ${run.args}`))
```

A command of the mod's own is a `slashCommand` job ([jobs.md](jobs.md#slashcommand)).

## tools: the session's tools

```ts
tools.list(): Promise<ToolInfo[]>
tools.onChange(listener: () => unknown): Subscription

type ToolInfo = { readonly name: string; readonly description: string; readonly inputSchema?: JsonValue }
```

- `list` answers every tool the session has: Claude Code's own, each plugin's, and each MCP server's. `inputSchema` is the tool's input as a JSON schema, and it is absent for a tool the session lists without one.
- `onChange` runs when Claude Code rebuilds its tools, which it does when plugins, settings, or MCP servers change.

## agents and roles: who an agent is and what it may do

```ts
agents.list(): Promise<readonly Agent[]>
agents.get(name: string, project: Project | null): Promise<Agent | null>
agents.register(agents: readonly AgentDefinition[]): Promise<void>
agents.onChange(listener: () => unknown): Subscription
roles.list(): Promise<readonly Role[]>
roles.onChange(listener: () => unknown): Subscription

type AgentDefinition = {
  readonly name: string
  readonly description: string
  readonly roles: readonly Role[]
  readonly instructions: readonly File[] | string
  readonly model: Model | null
  readonly effort: Effort | null
  readonly color: Color | null
  readonly tools: readonly Tool[] | null
  readonly settings: AgentSettings
}
type Listed<Item> = Item & { readonly project: Project | null }
type Agent = Listed<Omit<AgentDefinition, 'instructions'>> & { readonly instructions: Instructions; readonly definedBy: AgentFile | AgentFolder | AgentMod; readonly isDefault: boolean }
type Instructions = { readonly files: readonly File[]; read(): Promise<string>; onChange(listener: () => unknown): Subscription }
type Tool = { readonly name: string; readonly pattern: string | null }
type Role = { readonly name: string; readonly description: string; readonly color: string; readonly instructions: string; readonly permissions: RolePermissions; readonly model: Model | null; readonly effort: Effort | null; readonly tools: readonly Tool[] | null; readonly settings: AgentSettings }
type RolePermissions = { readonly deny: readonly string[]; readonly ask: readonly string[] }
```

`Model`, `Effort`, and `Color` are `{ name }`. `File`, `Folder`, and `Project` are `{ path }`, a whole path.

Roles join as NixOS modules do: an agent lists its roles in order, each role holds what every agent with it shares, the type of each field says how the roles' values join, and the agent's own line overrides them.

- A role is one Markdown file, `~/.agents/roles/<role>.md` for every project or `<project>/.agents/roles/<role>.md`, which replaces the role of the same name for that project. Its frontmatter holds every field an agent's file takes except `roles`, `permissions` (`deny` and `ask`, in Claude Code's permission rule form), and any [setting](#agents-and-roles-who-an-agent-is-and-what-it-may-do) a mod declares, at the top level, as an agent file takes it. Its body is its `instructions`.
- An agent is one file, `.agents/agents/<agent>.md`, whose frontmatter holds `description`, `roles` as a list, `model`, `effort`, `color`, and `tools`, and whose body is its instructions. It can also be a folder, `.agents/agents/<agent>/`, with the same file as `AGENT.md` and more instructions in `instructions/*.md`, read in the order of their names. Both live in `~` for every project or in a project for that one.
- Every other frontmatter key, in an agent file or a role file, is a setting, at the top level: `history: linear`. A mod declares the ones it reads in its `package.json`, and reads them with `session.settings('<mod>')`:

  ```json
  { "cmod": { "agentSettings": { "history": { "type": "string", "enum": ["linear", "branched"] } } } }
  ```

  Name a key no harness reads itself: `memory` in a `.claude/agents` file also turns on the agent memory Claude Code has of its own. When two mods declare one key, the first by name reads it, and the Log names both. A mod types its keys by adding to `AgentSettings` in `'claude-code'` in its own types file.
- An agent's fields and settings, as `list` and `session.settings` answer them, join the `default` role, then each of its roles in order, then its own file:
  - A list, such as `tools`, and a field no mod declares keep every value, in the roles' order, each once. A setting declared as a list also takes one value, as a list of one.
  - A map joins key by key, each key by these rules.
  - `model`, `effort`, and a setting declared as text, a number, or true or false hold one value, the later role's. When two roles set different ones, `cmod roles` names both.
  - The agent's own value replaces the joined one, and its keys of a map replace theirs.
  - An agent without its own `description` or `color` gets the later role's.
  - A value of another type than its field's reaches its mod as written, and `cmod roles` names its file.
- `register` adds agents to every project, and replaces every agent this mod registered before, so `register([])` removes them. A mod whose agents differ by project answers `beforeList`, below. A listed agent's `project` is the project it belongs to, or `null` when every project has it.
- One name is one agent. The project's own files come first, then the agents mods answer for the project, then the person's own files, then agents registered for every project.
- `isDefault` is `true` for the agent a session started in this project runs as when its start names none. The harness's mod answers it, as `defaultAgent` in `beforeList`, from the harness's own settings.
- `instructions.read()` reads the files again at each call, so an edit shows with no new `list`.
- A role an agent lists that no file holds is skipped, and the Log names it.
- `onChange` runs when a role file or an agent changes, is added, or goes.
- A session on a [profile](session.md) reads `.agents` in the profile's folder in place of `~/.agents`. A named agent that only the usual folder holds, and a role an agent lists that the profile and the project lack, refuse its start by name.
- `cmod roles` prints the roles and agents a session in a folder reads.

## skills, hooks, and instructions: what a harness reads

```ts
skills.list(): Promise<readonly Listed<SkillDefinition>[]>
skills.register(skills: readonly SkillDefinition[]): Promise<void>
hooks.list(): Promise<readonly Listed<Hook>[]>
hooks.register(hooks: readonly Hook[]): Promise<void>
instructions.list(): Promise<readonly File[]>
instructions.register(files: readonly File[]): Promise<void>

type SkillDefinition = { readonly name: string; readonly description: string; readonly folder: Folder | null; readonly isUserInvocable?: boolean; readonly isAgentInvocable?: boolean }
type Hook = { readonly event: HookEvent; readonly tools: readonly Tool[] | null; readonly run: HookCommand; readonly definedIn: File }
type HookCommand = { readonly line: string }
```

Each has `onChange(listener)` too. A harness's mod registers what its harness reads, such as cmod-claude-code for Claude Code, and any mod lists it. `list` answers for the project the mod runs in, and an item whose `project` is `null` lists in every project. Each `register` adds to every project and replaces what this mod registered before, so an empty list removes it, and cmod keeps it across restarts.

- `skills` lists every Skill the harness reads. `folder` is the folder that holds its `SKILL.md`, or `null` for a Skill the harness holds in no folder, such as one built into its program. `isUserInvocable` is `false` for a Skill only the agent may call, so an app leaves it out of what a person types. `isAgentInvocable` is `false` for a Skill only a person may call. A Skill without either takes both. A project's Skill comes before one of the same name for every project.
- `hooks` lists the hooks a person or a project set in the harness's own settings. They keep running there. `event` is a method of `sessions.current` that hears the same event, such as `beforeToolCall`, `tools` the tools the hook matches, or `null` for every one, and `definedIn` the settings file.
- `instructions` lists the files a session's instructions come from. cmod reads `~/.agents/AGENTS.md`, then the `AGENTS.md` of each folder from the outermost down to the project. A harness adds its own files, such as `CLAUDE.md`.

### beforeList: what one project has

A project's agents, Skills, hooks, and instruction files are read when someone asks for that project, as VS Code asks a provider. cmod asks at the first `agents.list()`, `agents.get()`, or other `list()` of a project, or before the first session starts there, so a folder no session ran in has its own agents too. It keeps the answer, and every later list answers from it at once. It asks again when a mod tells `changed`, and in the background when the answer is over 30 s old.

```ts
import { providers } from '@cmodjs/core'

const [catalog] = await providers('cmod/Agents')
catalog?.beforeList(async ({ project }) => ({ mod: 'my-harness', agents: await agentsOf(project), skills: await skillsOf(project) }))
```

- The answer is a `CatalogAnswer`, `{ mod, agents?, defaultAgent?, skills?, hooks?, instructions? }`, with the mod's own name. `defaultAgent` is `{ name }`, or `null` when a session with no agent named runs none. It replaces the mod's last answer for that project.
- A listener that answers nothing, fails, or passes its `timeoutMs` leaves its last answer in place.
- For a session on a [profile](session.md), the listener's event also holds `profile`. The answer is then the whole lists that session reads, the project's and the person's, and cmod leaves out of them what the mod registered for every project.
- `onChange` runs only when an answer differs from the last one. A mod that sees its files change calls `catalog.changed('<its name>')`, and each reader lists again.
- A list of sessions asks nothing. It reads the answers cmod holds.
- One mod answers from one place, its program or one session, because every listener is asked.

## settings: Claude Code's settings files

```ts
settings.user.read(): Promise<Settings>
settings.user.update(values: Readonly<Record<string, unknown>>): Promise<void>
settings.project.read(): Promise<Settings>
settings.project.update(values: Readonly<Record<string, unknown>>): Promise<void>
settings.local.read(): Promise<Settings>
settings.local.update(values: Readonly<Record<string, unknown>>): Promise<void>
settings.beforeChange(matcher?, listener: (change: SettingsFileChange) => { refuse: string } | void): Subscription
settings.onChange(matcher?, listener: (change: SettingsFileChange) => unknown): Subscription
```

`settings.user` is the person's own `~/.claude/settings.json`, `settings.project` is the project's `.claude/settings.json`, and `settings.local` is the project's `.claude/settings.local.json`.

- `read` answers the values in that one file, such as `(await settings.user.read())['enabledPlugins']`.
- `update` merges `values` into that file as a JSON Merge Patch ([RFC 7396](https://www.rfc-editor.org/rfc/rfc7396)). `mcpServers` in `settings.project` goes to the project's `.mcp.json`, where Claude Code reads a project's servers.
- An object merges into the object already at that key, at every depth, so every key it does not name stays as it was. `null` removes the key at its depth. An array or any other value replaces the value. To replace a whole object, read it and set each key you drop to `null`.
- The file's comments and formatting stay as they were.
- Removing the mod takes out each value it set that still equals what it set, then each object that leaves empty. A value the person changed since stays.
- Change a Claude Code settings file with `update`, never `fs.write`, because a whole-file write loses the person's own edits and leaves the mod's values behind when it is removed.

A mod that points Claude Code at its local proxy sets one variable in `env`, and the person's other variables stay:

```ts
await settings.user.update({ env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:8317' } })
```

`beforeChange` hears each settings file Claude Code sees edited while the session runs, and a Skill file edited, before Claude Code loads it, and `{ refuse }` keeps Claude Code on the values it had. `onChange` hears the same change once Claude Code loaded it, so `read` answers the new values there, and never hears a change a `beforeChange` refused. `source` is `'user'`, `'project'`, `'local'`, `'policy'`, or `'skills'`, and `path` is the file, when Claude Code names it:

```ts
type SettingsFileChange = { source: 'user' | 'project' | 'local' | 'policy' | 'skills'; path?: string }

settings.beforeChange({ source: /^(user|project)$/ }, () => ({ refuse: 'Settings are locked while the deploy runs.' }))
settings.onChange({ source: 'user' }, async () => mod.log(`The theme is ${String((await settings.user.read())['theme'])}.`))
```

## config: the /config menu

```ts
config.list(): Promise<ConfigRow[]>

type ConfigRow = { key: string; label: string; description?: string; kind: 'boolean' | 'choice' | 'text' | 'number'; value: boolean | string | number | readonly string[]; options?: readonly string[]; plugin?: string; isLocked: boolean }
```

`config.list` answers every row of Claude Code's `/config` menu, its own and each plugin's, with the value each holds now. `plugin` names the plugin a row belongs to, and Claude Code's own rows have none. `isLocked` is true when a managed setting or the organization's policy holds the value.

## model: one question outside the conversation

```ts
model.complete(request: ModelCompleteRequest, options?: ModelCompleteOptions): Promise<ModelCompleteResult>
```

`complete` asks a model one question through Claude Code's own login, outside the conversation, so the answer costs no context and the person sees no turn. The request names the `model`, such as `'haiku'`, and the `prompt`, and takes `system`, `maxTokens`, `effort`, and `timeoutMs`. `system` and `prompt` are each a string or a list of `ModelTextBlock`s, `{ text, cache? }`, where `cache: true` caches the blocks up to that one for the next call. `prompt` also takes a list of API messages, `{ role, content }`, whose content passes images through. `timeoutMs` stops a model that is slow or down, so the listener that waits on it still answers in time. `options.signal` stops the call when its `AbortController` aborts.

The call never rejects for what the model did. The result's `isAnswered` is true with the reply's `text`, or false with a `reason`, such as `'api-error'` or `'aborted'`.

Give the listener that waits on it time too, with its `timeoutMs` ([session.md](session.md#give-a-listener-time)), which also covers the work around the call:

```ts
sessions.current.beforeTurnEnd(async (turn, { signal }) => {
  const verdict = await model.complete({ model: 'haiku', prompt: `Does this reply ask the person to do work Claude could do itself? Answer yes or no.\n\n${turn.answer ?? ''}`, timeoutMs: 8000 }, { signal })
  if (verdict.isAnswered && verdict.text.trim().toLowerCase().startsWith('yes')) return { refuse: 'Do that work yourself, then reply.' }
}, { timeoutMs: 9000 })
```

## process: run a program

```ts
process.run(argv: readonly string[], options?: ProcessRunOptions): Promise<ProcessRunResult>
process.spawn(argv: readonly string[], options?: ProcessSpawnOptions): Subprocess
```

Both run a program without a shell. `argv[0]` is the program and the rest are its arguments. A bare name that cmod installed, such as `hello`, runs from cmod's programs folder ([install-steps.md](install-steps.md#run-a-program-by-its-name)), and any other name runs through Claude Code's `PATH`.

- `options.cwd` is the program's folder, absolute or relative to the session's working folder. Without it the program runs in the session's working folder.
- `options.env` sets variables over Claude Code's own environment.
- `run` takes `stdin`, and `spawn` takes `input`: text written to standard input, which then closes.
- `run` takes `timeoutMs`: Claude Code kills the program after it, 30 seconds by default and 10 minutes at most. `longestMs`, exported from `mod.js`, is those 10 minutes in milliseconds, `600000`.
- `run` resolves `{ exitCode, stdout, stderr, isStdoutTruncated, isStderrTruncated }` once the program exits, whatever its exit code. It keeps the first 4 MiB of each stream. A program ended by a signal has `exitCode` 1.
- `run` rejects when the program cannot start, and when it is still running at `timeoutMs`. It reads the whole output, so a background process the program leaves writing holds the call until the timeout.
- `spawn` answers a `Subprocess`, which streams `{ stream: 'stdout' | 'stderr', text }` pieces as the program writes them. Its `result` resolves `{ code, signal }` once the stream is read to its end. Its first pull rejects when the program cannot start.
- The `for await` loop over a `spawn` is the program's life. Leaving the loop, or calling `return()` on the stream, kills the program, and so does unloading the mod. Returning from the listener does not.

A job's deadline bounds the whole callback that makes these calls ([jobs.md](jobs.md#deadlines)).

```ts
import { defineMod, process, sessions } from '../node_modules/@cmodjs/core/mod.js'

export const myMod = defineMod({
  name: 'my-mod',
  setup() {
    sessions.current.beforeSessionStart(async () => {
      const { exitCode, stdout } = await process.run(['git', 'branch', '--show-current'], { cwd: sessions.current.project })
      if (exitCode !== 0) return
      return { note: `The git branch is ${stdout.trim()}.` }
    })
  },
})
```

## fs: files

```ts
fs.read(path: string): Promise<string>
fs.write(path: string, text: string): Promise<void>
fs.list(path?: string): Promise<Entry[]>
fs.exists(path: string): Promise<boolean>
fs.stat(path: string, options?: StatOptions): Promise<Stat>
fs.find(glob: string | readonly string[]): Promise<readonly FileMatch[]>
fs.onChange({ path: string | readonly string[] }, listener: (change: FileChange) => unknown): Subscription
```

```ts
type FileChange = { path: string; type: 'change' | 'add' | 'unlink' }
type Entry = { name: string; isFile: boolean; isFolder: boolean; isLink: boolean; size: number; modifiedAt: number }
type Stat = { isFile: boolean; isFolder: boolean; isLink: boolean; size: number; modifiedAt: number; realPath?: string }
```

- A relative path is under the session's working folder. An absolute path is used as given. `~/.claude` and `$CLAUDE_CONFIG_DIR` are Claude Code's config folder, and `~` and `$HOME` are the home folder. Text is UTF-8.
- `read` rejects a missing file and a file over 4 MiB.
- `write` writes the whole file and creates its folders.
- `list` lists a folder, the working folder without a path. A symbolic link is neither a file nor a folder, with `isLink` true. `modifiedAt` is the time it last changed, in milliseconds since 1970.
- `exists` answers whether the path leads to a file or a folder.
- `stat` answers what the path leads to, following a symbolic link, and rejects a missing path. With `StatOptions` `{ resolve: true }` it also answers `realPath`: the absolute path, every symbolic link followed.
- `onChange` hears each file that changes, appears, or goes at a path or under a folder, the mod's own saves included. One `cmod serve` follows the paths of every session's mods from the computer's file events, so a change arrives within a second and a watch costs the session nothing while no file changes. It follows at most 2000 files under one call's folders. A call over more stops, with an error toast that names its paths. It works from `setup` or any time later, and for a path that does not exist yet. A relative path is under the session's working folder. `path` takes strings only, unlike other matchers:

```ts
fs.onChange({ path: `${mod.dataFolder}/history` }, ({ path, type }) => mod.toast(`${path}: ${type}`))
```

A file the mod ships is under `mod.folder`. A file the mod keeps for itself belongs in `mod.dataFolder`, or in `mod.cacheFolder` when the mod can build it again.

`find` answers every file a glob matches, each with its metadata, so a mod finds the Skills, agents, scripts, or notes it acts on in one call. `cmod serve` reads the files, so a mod's bundle carries no YAML reader:

```ts
type FileMatch = { readonly path: string; readonly name?: string; readonly description?: string; readonly body?: string; readonly metadata: Readonly<Record<string, JsonValue>>; readonly data: Readonly<Record<string, JsonValue>>; readonly error?: string }
```

- A glob starting with `~/.claude` starts at Claude Code's config folder, `CLAUDE_CONFIG_DIR` when it is set. One starting with `~/` starts at home, one starting with `/` is absolute, and any other starts at the project. Several globs answer each file once.
- `path` is absolute. `name` and `description` are a Markdown file's frontmatter `name` and `description`, and `body` is the Markdown after its frontmatter. `metadata` holds the mod's own value, as `metadata.read` answers it. `data` holds the whole frontmatter, parsed from YAML with its lists and maps, as gray-matter's `data` does, so a mod reads keys of its own file format, such as a mode's `tools: [Edit, Write]`, with no YAML reader of its own.
- `find` follows symbolic links into the folders they point at, once each. It skips `.git` and `node_modules` unless the glob names them.
- A file whose metadata cmod cannot read comes back with empty `metadata` and an `error` naming the line, and cmod logs it once. A file cmod cannot open comes back the same way, with an `error` naming the reason.
- A folder cmod cannot list, such as one it has no permission to read, is left out, and `cmod serve` writes a warning to the Log.
- cmod keeps what it read of each file until the file's modified time or size changes.

```ts
const skills = await fs.find(['~/.claude/skills/*/SKILL.md', '.claude/skills/*/SKILL.md'])
const planning = skills.filter((skill) => (skill.metadata['tags'] as string[] | undefined)?.includes('plan'))
```

## metadata: a file's own value

```ts
metadata.read(path: string): Promise<Readonly<Record<string, JsonValue>>>
metadata.update(path: string, change: (entry: JsonValue | undefined) => JsonValue | undefined): Promise<void>
```

Metadata is each mod's own JSON value kept in a file, so it moves and is committed with the file, as VS Code's `ExtensionContext.workspaceState` keeps one value per extension. The file stores every mod's value under `metadata:`, one key per mod, in YAML, and each mod reads and writes only its own.

Where a file keeps its metadata depends on its type:

```markdown
---
name: plan
metadata:
  my-mod:
    tags: [plan, build]
---
```

```sh
#!/bin/sh
# /// metadata
# my-mod:
#   tags: [plan, build]
# ///
```

- A Markdown file keeps it in its frontmatter, under `metadata:`.
- A `.sh`, `.py`, `.ts`, `.js`, `.yaml`, or `.toml` file keeps it in a `/// metadata` comment block after any shebang, in the file's own comment, `#` or `//`, the way PEP 723 keeps a Python script's dependencies.
- Any other file keeps it in a sidecar, `<file>.meta`, under `metadata:`.
- A `my-mod.tags: plan build` line, which cmod before 18.0.0 wrote, reads as `{ tags: 'plan build' }`, and cmod rewrites it in the new form only when the mod updates that file.

`read` answers the mod's value when it is a map, and `{}` when the file holds none. `update` hands `change` the mod's current value, or `undefined`, and writes what `change` returns, and `undefined` removes the mod's value. It changes only the metadata block, keeps other mods' values, writes nothing when nothing changed, and removes an empty block. It writes through a symbolic link to the file it points at. When the file changes between the read and the write, `update` reads it again and runs `change` again, as an HTTP `If-Match` write does, up to 5 times.

`read` rejects when cmod cannot open the file or read its metadata, with the reason or the line. `update` rejects the same way and writes nothing, so it never overwrites metadata it could not read.

```ts
await metadata.update('.claude/skills/plan/SKILL.md', (entry) => ({ ...(entry as object), tags: ['plan', 'build'] }))
```

`cmod check` reads the metadata of every file the mod ships, and fails one cmod cannot read.

## http: fetch a URL

```ts
http.fetch(url: string, options?: HttpOptions): Promise<HttpResponse>
```

- `options` takes `method` (`GET` by default), `headers`, `body` as text, and `socketPath`, the absolute path of a Unix socket the request goes over.
- The response is `{ status, ok, headers, text }`. `ok` is true for a 2xx status. Header names are lower case.
- A mod reaches the address its own `program` job answers on the same way ([jobs.md](jobs.md#program)).

## device: the computer the session runs on

```ts
device.read(): Promise<Device>
device.list(): Promise<readonly { device: Device; isReachable: boolean }[]>
device.add(target: SshTarget): Promise<Device>
device.remove(device: Device): Promise<void>

type Device = { id: DeviceId; name: string; os: 'darwin' | 'linux'; arch: 'arm64' | 'x64' }
type SshTarget = { host: string; user?: string; port?: number }
```

`list`, `add`, and `remove` go to the mod that provides `cmod/Devices`, anyhost, which links your devices: `list` answers each device it links with whether cmod reaches it now, `add` links the computer at `target` over ssh and answers it, and `remove` unlinks one. With no such mod each rejects with `No mod provides cmod/Devices, so cmod reaches no other device. anyhost links your devices.`

- `id` is the same on one computer for every session, mod, and reinstall, and differs between computers. `cmod serve` reads the device from the operating system at each start and writes it to `device.json` in the cmod store, so a renamed computer shows its new name after the next start. Every other reader reads that file, and the operating system only while the file is missing: the IOPlatformUUID on macOS, and on Linux `/etc/machine-id`, or `/var/lib/dbus/machine-id` when that holds none, as systemd and D-Bus read them, hashed for cmod the way systemd's `sd_id128_get_machine_app_specific` hashes a machine id for an app, so the id never shows the computer's own.
- `name` is the name the computer goes by on its network: its LocalHostName on macOS, such as `Mac-mini`, and its hostname on Linux.
- `os` and `arch` are the names cmod's builds use, such as `darwin` and `arm64`.
- `read` reads the computer the first time the mod calls it, and answers the same device after that. It rejects on a computer other than macOS or Linux on arm64 or x64. It also rejects on a Linux computer where neither `/etc/machine-id` nor `/var/lib/dbus/machine-id` holds a machine id, as in many containers, with a sentence that names both files.
- A mod's program that runs with no session, such as over `ssh`, reads the same device with `cmod device --json` ([commands.md](commands.md#cmod-device)).
- Each turn names the device it ran on, as `turn.device` ([session.md](session.md#turn-context-and-subagent)), so a mod tells which computer ran each turn of a session that moved between computers. A start on a computer without a machine id names no device, so the turns after it keep the device of the start before, or have none.

```ts
const here = await device.read()
const elsewhere = (await sessions.current.turns()).filter((turn) => turn.device !== undefined && turn.device.id !== here.id)
```

## telemetry: what sessions did, how long it took, and what it cost

```ts
telemetry.query(filter: TelemetryFilter, options?: { on?: 'every' }): Promise<TelemetryPage>
telemetry.sum(filter: CostFilter, options: { by: readonly CostKey[]; on?: 'every' }): Promise<CostPage>
telemetry.onChange(listener: (change: { readonly session: SessionId }) => unknown): Subscription
```

Answers the OpenTelemetry spans and events of the sessions on this device, oldest first, as `{ spans, unreached }`. Each `Span` holds its `trace`, `id`, `parent` span id, `name`, `session`, `device`, `start`, `end`, and `attributes`. `cmod serve` receives them on `127.0.0.1:4318`, which the service manager holds while it restarts, as OTLP http/json from every session cmod starts or resumes, whose harness turns its export on from the launch intent's `telemetry`, as the spans of a turn, its tool calls, and its model requests with their cost. `filter` narrows by `since`, `sessions`, `roles`, `name`, and `attributes`, and `limit` caps each device's answer, 1000 by default. `{ on: 'every' }` asks every device cmod reaches, and `unreached` names each one that did not answer.

A device keeps its own spans and never backs them up. A session keeps them for the `telemetry.keep` its roles or its agent set, as in `telemetry: { keep: 14d }`, the longest when two roles set one, and for good without one ([agents and roles](#agents-and-roles-who-an-agent-is-and-what-it-may-do)).

```ts
const slow = await telemetry.query({ name: 'claude_code.tool', since: new Date(Date.now() - 86_400_000).toISOString() }, { on: 'every' })
```

`sum` adds up what the sessions' model requests cost, one `CostRow` for each group of `by`, most dollars first: `group` names the group, `costUsd` its dollars, `input`, `output`, `cacheRead`, and `cacheCreation` its tokens, `requests` how many it counts, `missing` how many replies of a session's messages have no request in the telemetry, and `activeMs` how long at least one of them ran. A row counts the work of its task or commit alone. Work it shares with another task or commit, such as a turn whose prompt names two tasks or one turn that made two commits, is never in those numbers, and the row's `shared` holds it, with `with` naming the others. A task's row also holds `leftOut`, what its agent did while it held the task in turns whose prompts name no task, counted apart. `by` takes any of `task`, `agent`, `project`, `commit`, `session`, `model`, `kind`, and `day`, and `[]` answers one row. A request's `kind` is `turn`, `subagent`, `compaction`, `other`, or `mod`, and a request a mod made of its own, `mod`, is kept in no sum. The filter keeps the requests of a time, of `sessions` or `roles`, or of one `task`, `agent`, `project`, or `commit`, which its first characters name. The harness names the price of each request it sends. The replies from before this device first received telemetry are read once from every session's messages, priced from their tokens with Langfuse's public price table, and kept as requests, and `isInferred` is true for a sum that holds them. A missing reply is a later one with no request, whether or not its session ever sent telemetry. It counts its tokens and no dollars, once it is 10 minutes old, and a request that arrives later takes its place.

```ts
const { rows } = await telemetry.sum({ agent: 'ag_x4p1vq7mzk2t', since: '2026-12-21T00:00:00Z' }, { by: ['task'], on: 'every' })
```

Each request counts to one Board task, or to `none` or `several`:

1. The prompt that started its turn decides. A message sent with `task` counts to that task, and any other counts to the one thread it names, as `mail.context.tasks` says. One that names several threads counts to `several`.
2. A prompt a person typed, or one that names no thread, counts to `none`. The prompt another session starts a session with counts to the thread it names.
3. A turn that a background command's or a subagent's report started counts to the task of the turn that started that work.
4. A subagent's requests count to its parent's turn that started it, with that parent's agent and project, when its harness passed `openedBy` to `sessions.start`.

A commit costs every turn on its task since that session's commit before it. Commits of one turn are one group, whose name lists each hash. A task's requests after its last commit count to the commit `none`.

`onChange` runs its listener for each session whose requests changed, so an app that shows a sum asks for it again then, and never on a timer.

## mods: the other mods

```ts
mods.isLoaded(name: string): Promise<boolean>
mods.list(options?: { folder?: string }): Promise<readonly ModRow[]>
mods.onChange(listener: () => unknown): Subscription
mods.pendingSteps(name: string): Promise<readonly string[]>
mods.finishSteps(name: string): Promise<void>
mods.openSteps(): Promise<readonly string[]>
mods.needsReload(): Promise<readonly string[]>
mods.onAsk(listener: (asked: ModAsk) => unknown): Subscription
mods.drawStep(name: string, props: ViewProps<undefined>): Promise<JSX.Element>
mods.closeStep(name: string): Promise<void>

type ModAsk =
  | { readonly mod: string; readonly asks: 'settings' }
  | { readonly mod: string; readonly asks: 'step'; readonly is: 'opened' | 'changed' | 'closed' }
  | { readonly mod: string; readonly asks: 'reload'; readonly is: 'opened' | 'closed' }
```

`isLoaded` answers whether a mod runs in this Claude Code process, so a mod calls another mod it does not list only when the person has it ([dependencies.md](dependencies.md#call-a-mod-only-when-it-runs-mods-isloaded)).

`list` answers every mod and plugin on the computer as `cmod list --json` prints them, as VS Code's `extensions.all` does. `folder` picks the project whose plugins it lists, and is this session's project when you leave it out. It answers at once with the list that stands, and `onChange` runs its listener once a new list stands.

```ts
for (const row of await mods.list()) if (row.buildError !== null) mod.toast.error(`${row.name} does not build: ${row.buildError}`)
```

- `name`: the plugin's id, such as `demo@market`, or the mod's name once it is removed.
- `version` and `state`: the version, and the state in one line.
- `isEnabled`, `isLinked`, `isRemoved`: whether it loads, whether it runs from a checkout, and whether it was removed with its uninstall step still to run.
- `hotkeys`: each `{ name, title, combo, default }`, `combo` null while unbound.
- `webApps`: each `{ program, url, reason }`, `reason` saying why `url` is null.
- `changedAt`: when a linked checkout last changed, or null.
- `buildError`, `needsCmod`, `uninstallError`: why a linked mod does not build, why it is off until `cmod update cmod` runs, and why its uninstall step failed, each null when nothing went wrong.
- `folder`, `dataFolder`, `projectPath`, `services`, `stopped`, `unsatisfied`: as `cmod list --help` says.

`pendingSteps` answers the titles of a running mod's setup steps that are not done, and `finishSteps` makes that mod ask the first of them, for a "Finish setup" button. With no step left, nothing opens. Each takes the mod's name, as `isLoaded` does.

A mod that draws the screens places the setup step of another mod, as VS Code's workbench places a view an extension fills:

- `openSteps` names each mod whose step is open now.
- `onAsk` hears each request of any mod in the session: a step that opened, changed, or closed, or a mod that asked for Settings. Draw the step again after `opened` or `changed`. Call `onAsk` first and then `openSteps`, so a step that opened before your mod started is not missed.
- `drawStep` answers the open step, for you to place in a view of your own. Its buttons and fields run in the mod that owns the step. With no step open, it says that the mod needs nothing.
- `closeStep` says the person closed your view of the step, which counts as "Not now".

```tsx
let step: JSX.Element | undefined
const view = mod.views.add({ id: 'setup', title: 'Setup', render: (own) => (own.state.memory.drawn > 0 && step !== undefined ? step : <Text>Nothing to set up.</Text>) })
const draw = async (name: string) => {
  step = await mods.drawStep(name, { columns: 80, isFocused: true, surface: 'terminal', params: undefined })
  mod.state.memory.drawn += 1
}
mods.onAsk(async (asked) => {
  if (asked.asks === 'step' && asked.is !== 'closed') await draw(asked.mod)
})
for (const name of await mods.openSteps()) await draw(name)
```

A linked mod that was saved usually loads its new build by itself. `needsReload` names each one this session still runs old 35 s after its save, once no turn runs, for a Reload button. `onAsk` hears `asks: 'reload'`, `opened` when a mod joins that list and `closed` once it starts again or the session reloads. Call `onAsk` first and then `needsReload`.

In a test, a mod has no open step and no mod to reload unless the test fakes the call to cmod.

## provide and providers: the mods that answer an interface

```ts
provide<Name extends InterfaceName>(name: Name, methods: InterfaceMethods<Name>): Provided<Name>
providers<Name extends InterfaceName>(name: Name): Promise<InterfaceProvider<Name>[]>

type Provided<Name> = Subscription & { tell(event, payload): void; ask(event, payload, options?: { first?: boolean }): Promise<unknown[]> }
```

`provide` answers the interface's methods while the mod runs in this session, for callers in this session, until `remove()` on the `Provided` it returns. From a program, after `connect()` from `rpc.js`, it answers them for every session on the computer. `tell` tells one of the interface's events, typed from its `events`, to every `on` listener that hears this provider, and `ask` asks every `before` listener of the event and resolves their answers, or with `{ first: true }` only up to the first answer. `providers` answers each mod and program that provides the interface now, with its methods and its events ([dependencies.md](dependencies.md#interfaces-several-mods-answer-one-name)).

## messageOf

```ts
messageOf(error: unknown): string
```

Returns an `Error`'s `message`, or the value as text. Use it in a `catch`, where the error is `unknown`.

```ts
import { defineMod, fs, messageOf, sessions } from '../node_modules/@cmodjs/core/mod.js'

export const myMod = defineMod({
  name: 'my-mod',
  setup(mod) {
    sessions.current.onTurnEnd(async () => {
      await fs.write(`${mod.dataFolder}/last-stop.txt`, new Date().toISOString()).catch((error: unknown) => {
        mod.toast.error('Could not save the last stop', { description: messageOf(error) })
      })
    })
  },
})
```

## shell.js and path.js: read a command line

`shell.js` reads a Bash line the way cmod does for a tool call's `files` ([session.md](session.md#files-what-a-tool-call-reads-and-changes)), and `path.js` is `node:path`'s POSIX functions, which a mod cannot import from Node:

```ts
parseShell(line: string): ParsedShell

type ParsedShell = { commands: ShellCommand[]; reads: string[]; writes: string[]; fetches: string[]; isFullyParsed: boolean }
type ShellCommand = { argv: [string, ...string[]]; folder: string; input?: number; runner?: number }

resolve(...paths): string   join(...paths): string   dirname(path): string   basename(path, suffix?): string
extname(path): string        relative(from, to): string   isAbsolute(path): boolean   normalize(path): string
```

- `commands` lists every command the line runs, those inside `sudo`, `bash -c`, `$(…)`, and heredocs included, with flags such as `-rf` split into `-r` and `-f`.
- `folder` is where a command runs, as the line wrote it: `''` for the folder the line starts in, `src` after `cd src`, `/tmp` after `cd /tmp`, and `~/p` after `cd ~/p`. A variable the line set to fixed text is filled in, so `T=/tmp/x; cd $T/scratch` gives `/tmp/x/scratch`, and a variable it cannot know stays as written. `argv`, `reads`, and `writes` keep their words as written. `resolve(call.cwd, folder)` makes it absolute.
- `input` is the index in `commands` of the command whose output this one reads through `|` or `|&`, and is absent for a command that reads no pipe. `cat a.ts | head -5` gives `head` the `input` `0`. A wrapper such as `timeout 5 cat a.ts` writes the output of the command it runs, so `input` names `cat`, not `timeout`.
- `runner` is the index in `commands` of the command that runs this one, such as `sudo`, `xargs`, `find -exec`, or `bash -c`, and is absent for a command the line's own shell runs, `$(…)` and `( … )` included. `sudo rm x` gives `rm` the `runner` `0`, and in `sudo bash -c 'rm x'` the runners chain from `rm` to `bash` to `sudo`.
- `reads`, `writes`, and `fetches` are the paths and URLs the commands name, as written. A `{}` in a `find -exec` action stands for each start path of the `find`, so `find build -exec rm {} +` writes `build`, as `find build -delete` does, while its `argv` keeps `{}`. A path that holds a shell expansion makes `isFullyParsed` false, and so does a line the parser cannot read.
- `resolve` has no working folder to start from in Claude Code, so pass an absolute folder first, such as `resolve(sessions.current.cwd, path)`.

```ts
import { basename, resolve } from '../node_modules/@cmodjs/core/path.js'
import { parseShell } from '../node_modules/@cmodjs/core/shell.js'
import { sessions } from '../node_modules/@cmodjs/core/mod.js'

sessions.current.onToolCall({ name: 'Bash' }, (call) => {
  for (const { argv, folder } of parseShell(String(call.input['command'])).commands) {
    if (basename(argv[0]) === 'git') mod.toast(`git runs in ${resolve(call.cwd, folder)}`)
  }
})
```
