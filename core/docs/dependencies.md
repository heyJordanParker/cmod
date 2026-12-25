# Call another mod

A mod offers methods to other mods by returning them from `setup`, as a VS Code extension returns its API from `activate`. Another mod lists it as a dependency and calls those methods through `mod.dependencies`, typed from the provider's own types file.

## Offer methods: return them from setup

What `setup` returns is the mod's API: an object whose every value is a method. Each method gets the caller's input and returns its result or a promise of it. It reaches the provider's `mod` and state through `setup`'s scope. Inputs and results cross from one plugin to another, so keep them plain JSON data. A `mod.state` value in a result goes as its plain copy. A `setup` that returns anything else stops the mod with `<mod>: setup returns its API, an object of methods other mods call, or nothing.` A one-line `setup` returns what its call returns, so `setup: () => sessions.current.onPrompt(…)` offers that `Subscription`'s `remove` to other mods. Give such a `setup` braces.

```ts
import { defineMod, fs } from '../node_modules/@cmodjs/core/mod.js'

export const provider = defineMod({
  name: 'provider',
  setup() {
    return {
      lines: async ({ path }: { path: string }) => (await fs.read(path)).split('\n').length,
    }
  },
})
```

A call that reaches the mod while it is still starting waits for `setup` to return.

## Type the methods: CmodDependencies

The provider types the methods its `setup` returns in `types/index.d.ts`, and its `.claude-plugin/plugin.json` names that file as `"types": "./types/index.d.ts"`. The file adds the mod to `CmodDependencies`, which the Claude Mod Manager (cmod) plugin declares on the `claude-code` module:

```ts
export type Provider = {
  lines(input: { path: string }): Promise<number>
}

declare module 'claude-code' {
  interface CmodDependencies {
    provider: Provider
  }
}
```

- Each method takes one input and returns a promise.
- A `Session` passed to a provider's method, or answered by one, arrives as a `Session`, as VS Code passes a `Uri` between extensions: cmod sends its reference and rebuilds it on the other side. A program, which speaks JSON-RPC, gets the session's id. `cmod check` refuses a types file that types a `session` or `device` as `string`, `SessionId`, or `DeviceId`.
- Once the name is in `CmodDependencies`, `tsc` checks what the provider's own `setup` returns against it, so a method that returns another shape fails `cmod check`.
- A types file augments only `'claude-code'`. Claude Code refuses a types file that augments any other module.

## Call the methods: mod.dependencies

A mod that calls the provider lists it in its own `.claude-plugin/plugin.json`, and Claude Code installs it with the mod:

```json
"dependencies": [{ "name": "cmod", "version": ">=8.0.0" }, "provider"]
```

Write the dependency bare, by its name alone. Claude Code looks for a bare dependency only in the mod's own marketplace, so `cmod publish` lists the provider there, from the `release` branch of the GitHub repository that the `"repository"` of the provider's `plugin.json` names. Install or link the provider before you publish, or `cmod publish` stops and says to. A dependency that names its `"marketplace"` loads for the people who install your mod, but not from the marketplace `cmod link` writes for your checkout.

A provider that changes or removes a method breaks every mod that calls it, and with automatic updates the provider can update first. Name the versions you tested with a range, and Claude Code turns your mod off with a clear error instead of letting its calls fail one by one:

```json
"dependencies": [{ "name": "cmod", "version": ">=8.0.0" }, { "name": "provider", "version": "^1.0" }]
```

Claude Code checks the range against the provider's `version` when it loads your mod. Every mod's marketplace lists cmod and each provider from its git repository, so Claude Code also installs it at the highest `<name>--v<version>` tag inside the range, which `cmod publish` pushes for every release ([Claude Code's plugin dependencies](https://code.claude.com/docs/en/plugins/dependencies)).

cmod is a provider too, with one difference: every newer cmod runs every mod built on an older `@cmodjs/core`. So a mod names only the oldest cmod it runs on, which the `@cmodjs/core` it bundles names as `oldestCmodVersion` in its `records.js`, as `>=8.0.0`. When the mod needs a newer cmod, such as one whose cmod plugin carries out a call the mod makes, write that minimum as `>=` its version, as `>=8.1.0`. `cmod check` writes the newer of the two whenever the mod's `@cmodjs/core` changes, and `cmod publish` refuses a release whose range is not `>=` a version at or above `oldestCmodVersion`. A caret range such as `^8.0.0` stops Claude Code from updating cmod past 8.x for every mod on the computer, so leave it to `cmod check`.

Each mod's marketplace lists its own copy of cmod and of each provider, and Claude Code loads only one copy of each. When a mod needs a newer cmod than a copy Claude Code installed, the cmod plugin updates every copy of cmod, and when two copies of any plugin differ, it updates every copy of that plugin. Then each session offers Reload, so a mod never waits for the person to update its providers, only to press Reload.

Claude Code then lays the provider's types file beside the mod's own types, so the call is typed:

```ts
import { defineMod, sessions } from '../node_modules/@cmodjs/core/mod.js'

export const myMod = defineMod({
  name: 'my-mod',
  setup(mod) {
    sessions.current.onToolResult(async ({ files }) => {
      for (const path of files.changed) mod.log(`${path}: ${await mod.dependencies.provider.lines({ path })} lines`)
    })
  },
})
```

## Call a mod only when it runs: mods.isLoaded

A mod that works without another mod, and only uses it when the person has it, does not list it, because Claude Code installs every listed dependency for everyone who installs your mod. Ask whether it runs first, then call it through `mod.dependencies` as usual:

```ts
if (await mods.isLoaded('provider')) await mod.dependencies.provider.lines({ path })
```

```ts
isLoaded(name: string): Promise<boolean>
```

- `isLoaded` answers true when the mod runs in this Claude Code process, as one Claude Code loaded or one run from its checkout with `--plugin-dir`. A mod the person installed but turned off answers false.
- Claude Code lays a provider's types file beside your mod's only for a listed dependency, so type the methods you call in your own `types/index.d.ts`, with the shape the provider's types file exports, such as `interface CmodDependencies { provider: Provider }`.
- A mod that calls `mods.isLoaded` runs on cmod 5.4.0 or later, which the `cmod` range `cmod check` writes says.

## Interfaces: several mods answer one name

A provider is a mod, or a mod's program, that implements a feature an interface defines. It follows VS Code's providers: an extension registers a `HoverProvider` with `registerHoverProvider`, and VS Code asks every registered `HoverProvider` for its hover. A caller asks `providers(name)` for every provider that runs and calls each one, where a dependency is one mod your mod calls by name. So a terminal app, a remote device, or a Markdown styler can each come from any mod.

An interface is named `<mod>/<Name>`, after the mod that defines it, such as `demo/Platform`, and cmod defines eleven:

- `cmod/Sessions` lists, searches, finds one by its id with `session`, and reads sessions, acts on them, and tells a `Change` for each session that starts or stops running, is visited or deleted, or changes its tasks, goal, or status, and for each session whose messages changed when the listener's matcher names `part: 'messages'`, as one VS Code `FileSystemProvider` reads, writes, and reports changes for its scheme. `cmod serve` provides it for this computer, the `cmod serve` of each device a `cmod/Devices` provider names provides it for that device, and a mod whose program serves another device's sessions provides it for that device ([session.md](session.md#sessions-providers)).
- `cmod/Harness` starts, resumes, forks, exports, and reads the sessions of one harness, the program a session runs in, and tells a `Change { session, part }` when one of its sessions is discovered, writes messages, changes status, or ends. `cmod serve` starts the installed `cmod-claude-code` program, which provides it for Claude Code, and a mod's program provides it for another harness, such as Codex ([session.md](session.md#harnesses)).
- `cmod/HarnessSession` stops, compacts, and reloads one running session, and calls a tool in it. The harness's mod provides it from session code, so it answers for the session it runs in ([session.md](session.md#harnesses)).
- `cmod/Store` tells a `Change { part }` each time a cmod command or session writes a file of the cmod store a session reads, where `part` is `plugins`, `widgets`, `buildFailures`, `preferences`, or `links`, and when Claude Code's `installed_plugins.json` changes. Its `changed(part)` is how a writer tells it. `cmod serve` provides it, so a reader reads the file again on each `Change` and each time it connects, and watches no file.
- `cmod/Database` keeps named databases of documents on this device, each with its revision history, as CouchDB does, and gives a replicator the tools to copy them between devices. `cmod serve` provides it ([cmod/Database](#cmod-database-documents-on-this-device)).
- `cmod/Log` adds a failure or a warning of a program that runs outside a session to the Log, as a mod's own entries are, which `cmod log` and Settings print. `cmod serve` provides it ([cmod/Log](#cmodlog-a-programs-failures-in-the-log)).
- `cmod/Workspace` holds the spaces, tabs, and splits every app draws, one layout for all of a person's computers, as a tmux server holds its windows and panes. `cmod serve` provides it ([cmod/Workspace](#cmod-workspace-the-layout-every-app-draws)).
- `cmod/Archive` archives and unarchives a session, and lists the archived ones. A mod provides it. `cmod serve` calls `archive` when the last pane that shows a session closes, and on each `Change { session, isArchived }` with `isArchived` true it takes that session out of every pane and ends it.
- `cmod/Programs` tells a `Change { mod, program }` each time the holder of a `singleInstance` or `isService` program writes or deletes `instances/<mod>/<program>.json`, so a session reads that file again at once. `cmod serve` provides it.
- `cmod/Devices` says where the `cmod serve` of each of your other devices listens, or carries its messages, so `cmod serve` reaches the providers there ([cmod/Devices](#cmod-devices-providers-on-your-other-devices)).
- `cmod/Repository` keeps whole files in storage off this computer, so cmod moves weeks of its conversation index there and reads them back when a search reaches them, as an Elasticsearch snapshot repository does ([cmod/Repository](#cmod-repository-files-kept-off-this-computer)).
- `cmod/UI` lists, draws, and presses each session's widgets, views, and pages, and tells a `Change` when a mod adds or removes one and a `Redraw` when one may draw new data, so an app draws every mod's UI. Each session's cmod plugin answers it for its own session, and `cmod serve` sends each call to the plugin that holds the session the call names ([ui.md](ui.md#every-app-reaches-them-through-cmod-ui)).
- `cmod/Terminal` reads a session's screen, types keys into it, and shows it in a pane. `cmod serve` provides it, first in the list, for each session that runs in a terminal of herdr-core, the terminals the Herdr app shows, and answers not held for any other, so a mod whose program hosts other terminals provides it for those. Its provider tells `Shown { session, place }` after each `show` and `Pressed { session }` after each `press`, so a program that keeps track of which sessions are in use hears an agent's use of one.
- `cmod/Opener` opens a reference to an agent, thread, channel, project, or artifact. `kinds()` lists the reference kinds the provider opens, and `open(reference)` answers `{ href }` for a link the caller opens, `{ isOpened: true }` after it opened the reference itself, or `null` when it cannot ([References](#references-tags-that-open-a-page-or-an-agent)). The cmod plugin provides it for `agent`, by showing that session's terminal focused through `cmod/Terminal`.
- `cmod/Providers` tells a `Change { interface, device }` each time a provider of an interface starts or stops: a program on this computer or on a device `cmod serve` reaches, or a mod's session code in your own session, and once for each interface you listen for when a device is reached or lost, as VS Code's `extensions.onDidChange` fires when the set of extensions changes. `cmod serve` of this computer provides it, so a caller that waits for a provider listens and calls `providers(name)` again on each `Change`:

  ```ts
  const [watch] = await providers('cmod/Providers')
  watch?.onChange({ interface: 'demo/Platform' }, async () => platforms.set(await providers('demo/Platform')))
  ```

- `cmod/Style` draws Markdown in a mod's own style. Every mod with a Markdown style provides it, with no `provide` call ([ui.md](ui.md#styles-change-how-claude-code-draws)).

`@cmodjs/core` types cmod's own interfaces, so they type-check in every mod. The mod that defines any other interface types it in its types file, on `CmodInterfaces`, with its methods and the events it tells:

```ts
declare module 'claude-code' {
  interface CmodInterfaces {
    'demo/Platform': {
      methods: { machines(region: string): string[] }
      events: { MachineChange: { readonly name: string } }
    }
  }
}
```

A mod provides an interface with `provide`, imported from `mod.js` beside `providers`, as VS Code's `registerXProvider` is a function of its namespace. `provide` returns a `Provided`: its `remove()` stops providing, its `tell` tells one of the interface's events to every `onE` listener on this provider, as a VS Code provider fires its own `onDidChange` event, and its `ask` asks every `beforeE` listener before the provider acts, as VS Code's `onWillSaveTextDocument` waits for its listeners. Its `ready` resolves once callers can list the provider: from session code once the cmod plugin holds the mod's parts that list it, and from a program once `cmod serve` holds it. A program or script that tells another process it serves, such as by printing a line, awaits `ready` first, as a server says it is ready only once it listens.

```ts
provide<Name extends InterfaceName>(name: Name, methods: InterfaceMethods<Name>): Provided<Name>

type Provided<Name> = Subscription & {
  readonly ready: Promise<void>
  tell<Event>(event: Event, payload: EventsOf<Name>[Event]): void
  ask<Event>(event: Event, payload: EventsOf<Name>[Event], options?: { first?: boolean }): Promise<unknown[]>
}
```

`ask` asks the listeners one at a time and resolves with each answer in the order it asked, leaving out a listener that answered nothing. It stops at the first answer that holds `refuse`, and with `{ first: true }` at the first answer of any kind, as Tapable's `AsyncSeriesBailHook` does, so a caller that reads one answer asks one listener, not every session's. No listener after it is asked. Each listener runs within its own `timeoutMs`, 10 seconds when it gives none, and a listener that throws, passes its `timeoutMs`, or cannot be reached counts as its `onFailure` says: `'pass'`, the default, leaves its answer out, and `'refuse'` answers `{ refuse: '<its error>' }`. A provider reads the answers as its interface defines them:

```ts
const rules = provide('demo/Rules', {})
const answers = (await rules.ask('Check', { tool: 'Bash' })) as { readonly refuse?: string; readonly rules?: Record<string, 'off' | 'warn'> }[]
```

Another mod in the session answers with a `beforeE` listener on that provider:

```ts
const [rules] = await providers('demo/Rules')
rules?.beforeCheck((check) => (check.tool === 'Bash' ? { rules: { 'no-rm': 'off' } } : undefined), { timeoutMs: 2000 })
```

A mod's call to a provider waits until every listener the mod added to that interface before the call holds, so a `check` right after `beforeCheck` reaches the new listener.

From session code, `provide` answers the methods while the mod runs in that session, and only callers in that session reach it and hear what it tells, as a VS Code window's provider serves only that window. The cmod plugin carries each `tell` and `ask` to the session's listeners, as `cmod serve` carries a program's, so a `tell` inside a method that answers a call, or an `ask` inside the mod's own `beforeToolCall` listener, still reaches the caller:

```ts
const platform = provide('demo/Platform', { machines: async (region) => listMachines(region) })
platform.tell('MachineChange', { name: 'eu-1' })
```

Claude Code copies each answer it passes to another mod, so a method answers plain data. A `mod.state` value goes as its plain copy, and an answer holding a function or a symbol rejects the caller with `<interface>.<method> returned a value Claude Code cannot pass between plugins: <field> is a function.` `testMod`'s `fire` of another mod's call to a provided method copies the answer the same way.

From a program that a `program` job with `singleInstance` or `isService` runs ([jobs.md](jobs.md#program)), `provide` answers the methods and tells the events for the whole computer, through the program's connection to `cmod serve`, which `connect()` opens:

```ts
import { provide } from '@cmodjs/core/mod.js'
import { connect } from '@cmodjs/core/rpc.js'

await connect()
const platform = provide('demo/Platform', { machines: async (region) => listMachines(region) })
platform.tell('MachineChange', { name: 'eu-1' })
```

### connect: a program's connection to cmod serve

`connect`, imported from `rpc.js`, opens the program's one connection to this computer's `cmod serve`, the hub that holds every program's providers and carries each call to the provider it names, as VS Code's window holds every extension's providers:

```ts
connect(options?: { stdio?: boolean }): Promise<Connection>

type Connection = {
  call(name: string, method: string, params: readonly unknown[]): Promise<unknown>
  listen(name: string, event: string, listener: (payload: unknown, signal: AbortSignal) => unknown, options?: ConnectionListen): Subscription
  tell(name: string, event: string, payload: unknown): void
  ask(name: string, event: string, payload: unknown, options?: { first?: boolean }): Promise<unknown[]>
  close(): Promise<void>
  readonly views: ComputerViews
}

type ConnectionListen = {
  readonly matcher?: Readonly<Record<string, unknown>>
  readonly initial?: Readonly<Record<string, unknown>>
  readonly onMissed?: () => unknown
  readonly onSynced?: () => unknown
}
```

- It names the mod by `CMOD_MOD` and the program by `CMOD_PROGRAM`, which `cmod program` sets for each program it starts, and rejects with `connect() names its mod by CMOD_MOD, which cmod program sets for every program it starts, and CMOD_MOD is not set.` outside one.
- It resolves once `cmod serve` answers on `serve.sock` in the cmod store, and connects again, and provides again, whenever `cmod serve` starts again.
- `connect({ stdio: true })` connects the program to the program that started it instead, over its standard input and output, as an MCP server or a language server started with `--stdio` runs, so it works on a computer with no `cmod serve`. It speaks the same JSON-RPC 2.0 messages, one per line: it sends `$/provide` for each interface it provides, and the parent calls `<interface>.<method>`. The program writes only messages to its standard output, and the connection closes when the parent closes its standard input.
- After it, the program imports `provide` and `providers` from `mod.js`. Every other import throws `<mod>'s program imports only provide and providers from @cmodjs/core/mod.js, because <import> belongs to a Claude Code session.`
- `tell` is what `Provided`'s `tell` runs: it tells every `onE` listener on this program's provider of `name`.
- `ask` is what `Provided`'s `ask` runs: it asks every `beforeE` listener on this program's provider of `name`, in a session or a program, on this computer or a device `cmod serve` reaches.
- `call` and `listen` reach an interface without picking a provider: `cmod serve` answers `cmod/Sessions` and `cmod/UI` itself, sends any other interface to its one provider, on this computer or a device it reaches, and refuses when no program or several provide it. `providers` picks one.
- `call` rejects with `<interface>.<method> passed its 30 s deadline` when the provider has not answered after 30 seconds, such as a provider on a device that went to sleep mid-call. It then sends `$/cancelRequest`, so the provider's handler sees its signal abort.
- `options.matcher` is the matcher an `onChange` takes, and `cmod serve` tells the listener only the payloads it matches. A `cmod/Sessions` listener whose matcher names parts gets each `Change`'s payload, `data` or `status`, so it applies each `Change` with no read of the session. A provider that no longer answers a session it did not delete, as one that moved to another device, tells `{ session, part: 'running', data: null }`, and every list of that provider's sessions drops it ([session.md](session.md), the `Change` paragraph).
- `options.initial` asks for the listener's starting set in its own stream, as a Kubernetes watch with `sendInitialEvents` does. For `cmod/Sessions` it is the scope a `sessions()` call takes, such as `{ running: true, everyProject: true }`: `cmod serve` tells a `running` `Change` with `data` for each session that scope lists, then calls `onSynced`, then tells every later `Change`, including each that came while it read the list, so no `Change` falls between the list and the listen and the newest one is applied last. The starting set goes to that listener alone.
- When `connect` reaches a new `cmod serve`, or one that dropped the `Change`s since the listener's last one past the 500 it keeps, a listener with `initial` gets `onMissed`, then its starting set again, then `onSynced`: it starts a fresh set in `onMissed` and drops each session the fresh set lacks in `onSynced`. A listener without `initial` hears what `cmod serve` still keeps, and gets `onMissed` first when `cmod serve` no longer holds the events after its cursor, because it restarted or dropped them past its 500.
- `close` ends the connection, and `cmod serve` drops the program's providers with it.
- `views.add` draws a computer view, which an app shows with no session running ([ui.md](ui.md#computer-views-draw-with-no-session)).
- A program that only provides prints no address, so its job's `ready()` rejects once it runs. Its mod waits with the job's `provider(name)` instead, which resolves with that program's provider of `name` once the program provides it ([jobs.md](jobs.md#program)).

A `cmod/Sessions` provider tells each `Change` with its payload, `data` for `running`, `title`, `metadata`, `visit`, `indexed`, and `release`, and `status` for `status`, as a Kubernetes watch event carries its object. When it tells one without, and some listener's matcher names that part, `cmod serve` reads the session from that provider once with `session(id)` and relays the `Change` with the payload to every listener, so no listener reads it back. A `NotHeld` from that read, or any other failure, relays the `Change` as it was told.

A `cmod/Sessions` provider answers every method its type in the cmod plugin's types file names. Each method on one session takes the session's id first. For a session the provider does not hold, the method throws `NotHeld`, imported from `rpc.js`, so cmod asks the next provider, as a VS Code `FileSystemProvider` throws `FileSystemError.FileNotFound`. Its message is `This provider holds no session <id>.`, which the caller reads when no provider holds the session. A `cmod/Board` provider names what it lacks as the second argument, as `new NotHeld(id, 'thread')`, whose message is `This provider holds no thread <id>.` Any other error ends the call with its message, and cmod asks no further provider:

```ts
import { provide } from '@cmodjs/core/mod.js'
import { connect, NotHeld } from '@cmodjs/core/rpc.js'

await connect()
provide('cmod/Sessions', {
  read: async (session, part, options) => {
    const device = await deviceOf(session)
    if (device === undefined) throw new NotHeld(session)
    return device.read(session, part, options)
  },
  ...
})
```

`startTask` takes the whole task, `device` included: a provider that serves the device the task names starts the session there and answers its task, and any other throws `NotHeld`. The provider tells a `Change` with `part: 'running'` when one of its sessions stops running, which closes the task of the session that started it.

A caller asks `providers`, imported from `mod.js`, for the providers that run now, and calls each one's methods, typed from the interface:

```ts
providers<Name extends InterfaceName>(name: Name): Promise<InterfaceProvider<Name>[]>
```

```ts
for (const platform of await providers('demo/Platform')) {
  mod.log(`${platform.mod}: ${(await platform.machines('eu')).join(', ')}`)
  platform.onMachineChange((machine) => mod.log(`${machine.name} changed`))
}
```

- Each provider names its `mod`, its `program` when a program provides it, and its `device`, the `{ id, name }` of the computer it runs on, in the shape `device.read()` answers ([mod.md](mod.md#device-the-computer-the-session-runs-on)). The list holds every mod that provides the interface in this session, every program that provides it on this computer, which `cmod serve` holds, and every program that provides it on a device `cmod serve` reaches ([cmod/Devices](#cmod-devices-providers-on-your-other-devices)), in no set order.
- Each method returns a promise of what the provider's method returns, and rejects with the provider's error. A method the provider lacks rejects with `This program answers no <interface>.<method>.`, or `<mod> provides no <interface>.<method>.` from session code. A method that has not answered after 30 seconds rejects with `<interface>.<method> passed its 30 s deadline`, as a `mod.dependencies` call does ([When a call fails](#when-a-call-fails)).
- Each event `E` has an `onE` and a `beforeE` method, as the session's listeners do ([session.md](session.md#listen-to-a-record)): an `onE` listener hears what the provider tells with `Provided`'s `tell`, and a `beforeE` listener's answer reaches the provider that asks it with `Provided`'s `ask`, or a program that asks it with `$/before`, which reads it as it defines. Both take a matcher, `timeoutMs`, and `onFailure`.
- A provider that stops running leaves the list at the next call of `providers`. A program's providers leave when its connection closes, and a program that dies closes it at once, because `cmod serve` closes a connection whose poll the program left, and one whose copy has exited once a message waits for it between two polls. A slow program that polls late keeps its connection for 30 seconds. A call to a provider that left fails with `<mod>'s <program> program does not run, so it answers no <interface>.`

A program in a language with no `connect()` speaks the wire `connect()` speaks, JSON-RPC 2.0 over HTTP on `serve.sock` in the cmod store:

- `POST /rpc/connect` opens a connection and answers `{ "connection": <id> }`.
- `POST /rpc/<id>` takes a JSON-RPC message or batch from the program and answers 204.
- `GET /rpc/<id>` answers the messages `cmod serve` has for the program, as a list, within 8 seconds, empty when it has none: the answers to its requests, and the requests and notifications of its callers.
- `DELETE /rpc/<id>` closes the connection, and so does a `GET` the program leaves before its answer, or no poll for 30 seconds. A call on a closed connection answers 410, and the program connects again.
- `$/provide` with `{ interface, mod, program }` makes the connection that program's provider of the interface, and `$/unprovide` with `{ interface }` stops it. `cmod serve` sends the program each call as a request that names `<interface>.<method>`, such as `demo/Platform.machines`, with the method's arguments as its `params` array.
- A `cmod/Sessions` provider answers a call on a session it does not hold with the JSON-RPC error code `-32098`, the answer `NotHeld` sends, and cmod asks the next provider. Any other error code ends the call with the error's message.
- `cmod serve` sends each listener as `$/listen` with `{ id, interface, kind, event, args?, matcher?, after? }`, and `$/unlisten` with `{ id }` removes it. The program tells an `on` listener with the notification `$/on` `{ id, payload, cursor }`, and asks a `before` listener with the request `$/before` `{ id, payload }`, whose result is its answer. A listener that names `after`, a cursor it last heard, hears the events since. `$/cancelRequest` with `{ id }` cancels a request.
- A `$/listen` or call that names a program that does not run, or a device `cmod serve` does not reach, fails with the JSON-RPC error code `-32097`. `cmod serve` tells `cmod/Providers` `Change` with `{ interface, device }` once a provider of that interface comes, and `connect()` sends each listener that failed so again then.
- `$/providers` with `{ interface }` answers each program that provides it as `{ mod, program, device }`, and `$/call` with `{ interface, method, args, mod, program, device }` calls that program's method. `$/providers` with `{ interface, device }` answers only the providers of this computer, and only when `device` is its id, which is how one `cmod serve` asks another.
- `$/provider` with `{ interface, mod, program }` answers `{ mod, program, device }` once that program on this computer provides the interface, at once when it already does. `$/cancelRequest` stops the wait.

### cmod/Devices: providers on your other devices

A mod that links your devices, such as one that reaches them over ssh, a tailnet, or a relay, provides `cmod/Devices` from its program. For each other device it gives where that device's `cmod serve` listens, or carries that `cmod serve`'s messages itself, as a VS Code `RemoteAuthorityResolver` answers an address or a `ManagedMessagePassing`:

```ts
'cmod/Devices': {
  methods: {
    devices(): { id: string; name: string; address?: string }[]
    send(device: string, message: unknown): void
  }
  events: { Change: { readonly device: string }; Message: { readonly device: string; readonly message: unknown } }
}
```

- `id` is the device's cmod device id, which `cmod device --json` prints on that device, and `name` its name.
- `cmod serve` asks every `cmod/Devices` provider on this computer for its devices when it provides the interface, reaches the `cmod serve` of each device, and lists that device's providers beside this computer's, each with its `device`.
- The provider tells `Change`, with the id of the device that changed, whenever its list changes. `cmod serve` then reads every list again: it reaches a new device, reaches again a device whose address or provider changed, and drops a device no list holds.

A device with an `address` is reached there. The address is where that device's `cmod serve` answers the wire above: a unix socket path, such as the end of an ssh tunnel, or an `http://` URL. The mod opens the link its own way, and cmod reaches the address with its own JSON-RPC over HTTP, which polls every 8 seconds.

A device with no `address` is reached through its provider, over one message channel. `cmod serve` sends each JSON-RPC message for that device's `cmod serve` with `send`, and the provider tells each message from that device as `Message`, in the order they came, and never reads one. A provider that links devices through a relay carries them both ways:

```ts
await connect()
const devices = provide('cmod/Devices', {
  devices: () => relay.peers().map(({ id, name }) => ({ id, name })),
  send: (device, message) => relay.send(device, message),
})
relay.onMessage((device, message) => devices.tell('Message', { device, message }))
relay.onPeersChange((device) => devices.tell('Change', { device }))
```

- The channel is a peer link: the same `cmod serve` both asks and answers over it, so each device's provider lists the other.
- Nothing polls across it. It carries a message only when a call, a listener, or an event needs one.
- Each `cmod serve` opens its end with the notification `$/link` `{ link }`, and answers the other end's with `$/link` `{ link, answers }`. It lists that device's providers once the two ends linked, so a device whose `cmod serve` never answers stays out of `providers`.
- A `$/link` from a device it already linked with means that device's `cmod serve` started again. `cmod serve` fails each call still waiting on the old link with `The connection closed: the cmod serve of <device> linked again`, and listens there again.
- A call whose message `send` fails rejects with `<mod>'s <program> program carried no message to <device>: <its error>`.
- `cmod serve` carries each call and listener on another device's provider to that device's `cmod serve`. Each `cmod serve` offers another device only its own computer's providers, never ones it carries, so a call takes one hop even when two devices list each other.
- A session's own providers stay in that session, as a VS Code window's do.

### cmod/Workspace: the layout every app draws

A space holds tabs, and a tab holds a tree of splits and panes. A pane shows a session, a shell, or a mod's page, and names no terminal, so it keeps its place when the session ends, starts again, or moves to another computer.

```ts
'cmod/Workspace': {
  methods: {
    get(): { spaces: Space[]; tabs: Tab[] }
    change(change: { id: string; app: string; operations: Operation[] }): { revisions: Record<string, Revision>; skipped: number[] }
  }
  events: { Change: { spaces: Space[]; tabs: Tab[]; removed: { id: string; revision: Revision }[] } }
}
```

- An app draws what `get` answers when it starts, and sends what the person did as operations: `addSpace`, `addTab`, `split`, `move`, `resize`, `update`, and `close`. Each applies to the newest layout, so two apps that change it at once both count. The types are in `@cmodjs/core/src/workspace.js`.
- The app makes every id, a UUID, before it sends. It names itself in `app`, and sends one change at a time. The same `id` sent twice applies once, so an app that heard no answer sends it again.
- An operation on a pane, tab, or space that is gone is skipped, and `skipped` holds its place in the list.
- Only `close` removes a pane. It archives each session that no other pane shows, through `cmod/Archive`, before the pane leaves. When that fails, the pane stays and the call fails. With no provider it ends the session.
- One `cmod serve` writes the Workspace, and the others send it their changes. When it has been out of reach for 10 s, the one with the change writes from then on.
- Two versions of one tab, changed while two computers were cut off from each other, both stay: one is a tab beside the other, named `<name> (from <computer>)`.
- Focus, zoom, and scroll are each app's own.

### cmod/Database: documents on this device

`cmod serve` keeps every database in one SQLite file, `cmod.sqlite` in the cmod store, as Couchbase Lite runs CouchDB's database on SQLite. A program reaches it through `connect()`:

```ts
'cmod/Database': {
  methods: {
    databases(): DatabaseInfo[]
    create(options: { name: string; isReplicated: boolean }): DatabaseInfo
    info(database: string): DatabaseInfo
    get(database: string, id: string): Document | null
    all(database: string, options?: { prefix?: string }): Document[]
    put(database: string, write: { id: string; body: JsonValue; base: Revision | null; isDeleted?: boolean }): Document
    changes(database: string, options?: { since?: number; limit?: number; to?: Device; prefix?: string; style?: 'main_only' | 'all_docs' }): Change[]
    revsDiff(database: string, offered: { id: string; revisions: Revision[] }[]): { id: string; missing: Revision[] }[]
    bulkGet(database: string, wanted: { id: string; revision: Revision }[]): Document[]
    bulkDocs(database: string, documents: Document[]): null
    conflicts(database: string, id: string): Document[]
    getLocal(database: string, name: string): JsonValue | null
    putLocal(database: string, name: string, body: JsonValue): null
    setRevisionLimit(database: string, limit: number): null
  }
  events: { Change: { database: string; sequence: number } }
}
type Revision = { edits: number; hash: string }
type Document = { id: string; revision: Revision; history: Revision[]; isDeleted: boolean; body: JsonValue }
type Change = { sequence: number; document: Document; leaves?: Revision[] }
```

- A database name is lowercase, such as `board` or `mod:anyhost`. `create` makes one, or changes whether it is replicated, and a mod keeps its shared state in `mod:<its name>`.
- `put` writes a document on top of `base`, the revision it read, or `null` for a new one, and answers the new revision. A `base` that is no longer the newest fails with `ConflictError`, as CouchDB answers 409, so the writer reads again. `isDeleted` deletes it, and the delete replicates like any change.
- `changes` lists each document whose newest change comes after the sequence `since`, oldest first, with its winning revision. `prefix` keeps only the documents whose ids start with it, as the Board reads its `e/` entries. `style: 'all_docs'` adds `leaves`, every leaf revision of each document, the winner and each conflict, so a replicator copies a losing revision on to a third device, as CouchDB's replicator reads `_changes?style=all_docs`. `to` keeps only the documents the database's filter sends to that device, as a CouchDB filter function does. `Change` tells each one as it commits.
- `revsDiff`, `bulkGet`, and `bulkDocs` are CouchDB's replication steps: which offered revisions this device lacks, each revision with its history, and writing another device's revisions as they were, with no new revision. A document two devices changed apart keeps both, and every device picks the same winner by CouchDB's rule: a revision that is not a delete wins over one that is, then the most edits, then the highest hash. `conflicts` lists the losing revisions for the system that owns the document.
- `getLocal` and `putLocal` keep a replicator's checkpoints, which never leave this device and never appear in `changes`.
- `setRevisionLimit` keeps at most that many revisions of each document, 1000 by default.

### cmod/Log: a program's failures in the Log

A program outside a session, such as Herdr's session pane, writes its failures to the Log through `connect()`, as a mod in a session does, and `cmod log <mod>` and Settings print them beside the others. An extension of VS Code writes to its own log channel the same way.

```ts
'cmod/Log': {
  methods: {
    add(entry: { mod: string; id: string; level: 'error' | 'warning'; message: string; details: string; at: string; version?: string; contact?: Contact; session?: string }): null
  }
}
type Contact = { kind: 'github'; repository: string } | { kind: 'email'; address: string }
```

- `at` is when it failed, by the program's clock. A program keeps an entry while `cmod serve` does not answer, and adds it again until `cmod serve` has, so an entry that says when it failed outlives the failure it records.
- The same `mod` and `id` again counts up the one entry. A time inside the entry's first and newest times is a failure it counted, so a repeat of an add counts once.
- `version` is the program's own, and `cmod serve` adds cmod's. An entry has no Claude Code version, because no session ran it. `contact` is where a person reports it, as in a mod's `package.json`.
- A call with no `mod`, `id`, `message`, or `at`, a `level` that is neither, or a `mod` that is not a name, fails and says what is missing.

### cmod/Repository: files kept off this computer

A mod that keeps files in storage off this computer, such as cloud object storage, provides `cmod/Repository` from its program, as an Elasticsearch repository plugin gives its `BlobContainer`:

```ts
'cmod/Repository': {
  methods: {
    list(prefix: string): { name: string; size: number; etag: string }[]
    read(name: string, into: { path: string; range?: { position: number; length: number } }): void
    write(name: string, from: { path: string; ifAbsent?: boolean }): void
    delete(names: string[]): void
  }
  events: {}
}
```

- A name is a path such as `cmod/history/<device>/2026-W49.sqlite`, and `list(prefix)` answers every whole file whose name starts with `prefix`.
- `read` writes the file, or `length` bytes of it from `position`, to `path` on this computer, and `write` stores the file at `path` under `name`. The bytes go through the file, because a provider answers over JSON-RPC, which carries no binary data.
- `write` with `ifAbsent` fails when a file of that name exists, as Elasticsearch's `failIfAlreadyExists` does.
- The provider keeps a large file whole: `list`, `read`, and `delete` never see the parts it stores it in.

## References: tags that open a page or an agent

A reply or a Board post names an agent, a person, a thread, a channel, a project, or a time with a written reference, and an app draws each as a tag a person presses. Six kinds are written in a text, each one way:

- agent: `@[person+<session id>]`
- person: `@[person]`, the person the Board belongs to, with the id `person`
- thread: `@<thread id>`, a Board thread id such as `th_u433li6gtpsc`, or `@<thread id>-<reply>` for a reply
- channel: `@channel:<path>`
- project: `@project:<owner>/<name>`
- time: `@time:<UTC time ending in Z>`, such as `@time:2026-12-20T03:30Z` or `@time:2026-12-20T03:30:15Z`, with its id the time as written, so an app draws it in the reader's own zone. A date alone, a time with no `Z`, and a value that is no real time stay plain text, and `describe` answers a time's id as its label.

The Board stores a new post with each of these in the `@` form, also one typed with `#`. `references` reads the `#` form too, because older posts hold it.

`references`, `describe`, `open`, and `timeLabel` are imported from `mod.js`, so a mod that draws replies finds each reference, names it, and opens it with no knowledge of the app that shows it, as VS Code's `env.openExternal` routes a link to the extension that claimed it:

```ts
import { describe, open, references, timeLabel } from '@cmodjs/core/mod.js'

const found = references(reply.text)
const labels = await describe(found)
const opened = await open(found[0])
const when = timeLabel(found[0].id)
```

- `references(text)` answers each reference in the text as `{ kind, id, start, end }`, in order, where `text.slice(start, end)` is the written form. A thread id is `<8 hex>-<name>` or `th_<12 letters or digits>` with an optional `-<reply>`, and counts only after a `#` with no word character before it, so a bare or backticked `th_` id stays plain text. The `id` omits the `#`, and the punctuation after it is not part of the id.
- `describe(found)` answers one label per reference, in order: an agent's session title, a thread's first line of words with no tag and no Markdown marks, cut to 80 characters, a channel's path, a project's `<owner>/<name>`, an artifact's title, and `person` for the person, whose name the Board's own `references` carry. A session, thread, or artifact it cannot read answers the first 8 characters of the session id, the thread id, or the artifact id, and `describe` never throws.
- `timeLabel(at, { now, format })` answers a time as every app of cmod shows it, in the reader's own zone. `at` is an ISO time, such as a `time` reference's `id`, and a text that is no time answers itself. `format` is `'relative'` by default and `'clock'` on request. Relative reads `now`, `5m ago`, `in 2h`, `3d ago`, and a date from 30 days away, such as `2 Nov`, or `2 Nov 2025` in another year. A clock time is 24-hour and never shows the date of a time from today: `14:30`, `yesterday 18:30`, `Sat 19 Dec 14:30`, `2 Nov 14:30`.
- A seventh kind, `artifact`, is never written this way: `artifactsIn(markdown)` finds the artifacts a text places. `describe` and `open` take one, such as `open({ kind: 'artifact', id })`.
- `open(reference)` asks each `cmod/Opener` provider whose `kinds()` lists the reference's kind, and answers the first `{ href }` or `{ isOpened: true }`. It answers `undefined` when no provider lists the kind, so a mod draws the tag as plain text then.

A mod or program that opens a kind provides `cmod/Opener` ([interfaces](#interfaces-several-mods-answer-one-name)):

```ts
provide('cmod/Opener', {
  kinds: () => ['thread', 'channel', 'project'],
  open: (reference) => ({ href: `https://app.example/${reference.kind}/${reference.id}` }),
})
```

## When a call fails

A call that cannot answer rejects with one of these reasons:

```text
<provider> is not installed. Install it in Plugins.
<provider> is not set up: <why its setup failed>
<provider> is installing. Try again when it's ready.
<provider> has no method <method>.
<provider>: <the message of the error the method threw>
```

- `<provider> is not installed` covers a provider whose code did not load. The caller's error toast shows a `Plugins` button, which opens Claude Code's `/plugin`.
- `<provider> is not set up` covers a provider the person declined to install and one whose install failed, and names why. The provider's own toast shows the same reason, with `Retry` or `Install`.
- `<provider> is installing` covers a provider whose install step still runs when the call's 30 s deadline passes. A call to a provider that is installing or only starting waits for it and goes out again each second until it answers, as a VS Code extension's call waits for the extension it depends on to activate, so a call made during an install answers once the install ends.
- When the provider is disabled, Claude Code unloads the mod that lists it, with its own error, which starts `Dependency "<provider>" is disabled`.
- A call fails with `mod.dependencies.<provider>.<method> passed its 30 s deadline` when the other mod takes longer than 30 seconds. A call to a provider's method keeps the same 30 s deadline, from session code and from a program, and fails with `<interface>.<method> passed its 30 s deadline`, such as `demo/Platform.machines passed its 30 s deadline`, and cancels the request it left with the provider. A listener is no call, so it keeps no deadline, and `Provided`'s `ask` bounds each listener by its own `timeoutMs`. A job bounds the whole function that makes the call by its own deadline ([jobs.md](jobs.md)), so a slow call inside `slashCommand` can fail the command first, with `/<command> passed the 30 s deadline of slashCommand`.

```ts
notInstalled(name: string): string
```

`notInstalled`, exported from `mod.js`, returns the first reason for a mod name: `<name> is not installed. Install it in Plugins.` A test uses it to expect that message.

## Test the calls

`testMod(myMod, { dependencies: { provider: { lines: async () => 3 } } })` answers the provider's methods with the functions given. A call to a mod the test does not fake fails with `<provider> is not installed. Install it in Plugins.`, as in Claude Code. [testing.md](testing.md) covers it.

`testMod(myMod, { providers: [{ name: 'demo/Platform', mod: 'demo', program: 'platform', methods: { machines: () => ['eu-1'] } }] })` fakes a provider of an interface, on this computer or on a device it names, and `tested.providers` tells its events and asks its `beforeE` listeners ([testing.md](testing.md#providers)).

A test of the provider's own methods fires `cmod.call`, as a caller's `mod.dependencies` does. The answer is `{ value }` with what the method returned, or `{ deny }` with the reason it failed:

```ts
const tested = testMod(provider, { files: { '/work/a.ts': 'a\nb\nc' } })

expect(await tested.fire('cmod.call', { to: 'provider', method: 'lines', input: { path: '/work/a.ts' } })).toEqual({ value: 3 })
```
