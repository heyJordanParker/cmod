# Testing

`testMod` runs a mod against a fake Claude Code in `bun test`, so a test drives the mod the way a person and Claude do and reads what they would see. It needs no running Claude Code.

```ts
testMod<State, Options>(definition: ModDefinition<State, string, Options>, options?: TestOptions<State, Options>): TestedMod<State>
```

```ts
import { expect, test } from 'bun:test'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { myMod } from '../src/mod.js'

test('/todo adds the item to the project list', async () => {
  const tested = testMod(myMod)

  expect(await tested.type('/todo buy milk')).toEqual({ text: 'Added: buy milk', note: 'The to-do list is now: buy milk' })
  expect(tested.state.project.items).toEqual(['buy milk'])
})
```

Assert what a person or Claude sees: `tested.shown.view.lines()`, `tested.lines(...)`, `tested.shown`, `tested.state`, and what `tested.raise...`, `tested.type(...)`, and `tested.callTool(...)` return.

## TestOptions

```ts
type TestOptions<State, Options> = {
  readonly state?: { [Lifetime in keyof State]?: Partial<State[Lifetime]> }
  readonly options?: Partial<OptionValues<Options>>
  readonly scope?: 'user' | 'project'
  readonly projectRoot?: string
  readonly cwd?: string
  readonly dependencies?: { [Name in keyof CmodDependencies]?: CmodDependencies[Name] }
  readonly files?: Readonly<Record<string, string>>
  readonly links?: Readonly<Record<string, string>>
  readonly secrets?: Readonly<Record<string, string>>
  readonly sessions?: readonly FakeSession[]
  readonly providers?: readonly FakeProvider[]
  readonly programs?: readonly FakeProgramCopy[]
}

type FakeProvider = {
  readonly name: InterfaceName
  readonly mod: string
  readonly program?: string
  readonly device?: { readonly id: string; readonly name: string }
  readonly isStarted?: false
  readonly methods: Partial<InterfaceMethods<name>>
}
```

| Option | What it sets | Default |
| --- | --- | --- |
| `state` | Values over the declared starting state | The declared state |
| `options` | The option values Claude Code passes, as a person set them ([options.md](options.md)) | none: each option gets its default |
| `scope` | `'project'` makes the mod a project plugin, in `<projectRoot>/.claude/skills/<name>` | `'user'` |
| `projectRoot` | `sessions.current.project` | `/test/plugins/<name>`, or `/test/project` for a project plugin |
| `cwd` | `sessions.current.cwd` | `projectRoot` |
| `dependencies` | The methods other mods answer with, and the mods `mods.isLoaded` answers true for | none: every call fails with `<name> is not installed. Install it in Plugins.`, and `mods.isLoaded` answers true only for the tested mod and cmod |
| `files` | The fake file system, absolute path to text | no files |
| `links` | Symbolic links in the fake file system, absolute link path to its target | no links |
| `secrets` | The mod's secrets `mod.secrets` starts with, key to value. The fake keeps what the mod stores in memory, and `tested.calls` never holds a value | no secrets |
| `sessions` | The earlier conversations `sessions.list` and `sessions.search` read, each `{ id, messages?, … }` ([Build a conversation](#build-a-conversation)) | none: only the current session, `test-session` |
| `mail` | Mail `cmod serve` already holds, each a `Mail` with at least its `session`, such as a reply another session sent, which each named session's `mail()` reads | none |
| `providers` | The providers of interfaces other mods and programs run, which `providers(name)` and a `program` job's `provider(name)` find ([providers](#providers)) | none: only the tested mod's own `provide` |
| `programs` | The running copies of the tested mod's own `singleInstance` or `isService` programs, each `{ program, device?, fetch }`, on this computer or on the `device` it names by `id` and `name`. A `program` job's `devices()` lists each device with a copy, `ready({ device })` resolves an address for each, and an `http.fetch` to that address reaches the copy's `fetch` with `{ method, path, headers, body }`, which answers `{ status, text }` | none: `devices()` resolves `[]` |

A project plugin finds its repository through a `.git` entry at `projectRoot`, so a test of one puts it in `files`, such as `files: { '/test/project/.git': '' }`. Without it the project plugin has no repository, and its rules match calls in every folder, as a user mod's do.

The fake session's id is `test-session`, its model is `test-model`, and its home is `/test/home`. So `mod.dataFolder` is `/test/home/.local/share/cmod/data/<name>`, `mod.cacheFolder` is `/test/home/.cache/cmod/<name>`, and `mod.folder` is `/test/plugins/<name>`. The mod is installed and draws on a terminal 80 columns wide.

## TestedMod

```ts
type TestedMod<State, Given> = {
  start(): Promise<void>
  readonly raise: Raise
  fire(event, input, below?): Promise<EventResult>
  settle(): Promise<void>
  add(message: MessageDraft, options?: { task?: string }): Promise<Message[]>
  endTurn(ending?: { answer?: string; failure?: { type: string; text: string } }, options?: { task?: string }): Promise<void>
  compact(): Promise<void>
  startSession(start: { source: 'startup' | 'resume' | 'clear' | 'fork'; id?: string }): Promise<void>
  startSubagent(subagent: { title: string; agentType?: string; model?: string; openedBy?: string; parent?: string; isBackground?: true; forkedFrom?: string }): Promise<string>
  lines(area: Area, props?: { columns?: number }): Promise<string[]>
  lines(kind: Row, props, requestId?): Promise<string[]>
  type(line: string): Promise<CommandReply>
  hotkey(name: string): Promise<void>
  callTool(name: string, input: Record<string, unknown>): Promise<EventResult<'tool.call'>>
  press(area: Area, key: string): Promise<void>
  moveTo(projectRoot: string, cwd?: string): Promise<void>
  readonly api: { [method: string]: (input?: unknown) => Promise<unknown> }
  readonly state: Readonly<State>
  readonly calls: readonly TestCall[]
  readonly fakes: Fakes
  readonly shown: Shown
  readonly providers: { [Index in keyof Given]: Provided<Given[Index]['name']> }
}
```

### start

Starts the mod: loads its state, runs `setup`, and adds its listeners, views, pages, panes, widgets, and jobs. `raise`, `fire`, `lines`, `type`, `hotkey`, `callTool`, `press`, `moveTo`, and `api` start the mod first, so a test calls `start` only before it reads `state` or `shown` with nothing else to run. It rejects with the reason when the mod does not start.

### raise

`raise.<method>(payload)` runs the mod's listeners of that `on` or `before` method of `sessions.current`, and of `commands`, and returns the answer they combine to.

- Each process method takes its payload without `session` and `cwd`, which `raise` fills: `raise.beforeModelChange({ model: 'haiku', previous: 'opus', source: 'command', … })`, `raise.onCwdChange({ previous: '/work/old' })`, `raise.beforeRun({ name: 'compact', args: '', from: { type: Person } })`.
- Each message `before` method takes a `MessageDraft` without its `type`, placed in the open turn: `raise.beforeToolCall({ name: 'Bash', input: { command: 'rm -rf build' } })` and `raise.beforePrompt({ text: 'Deploy to prod' })`. `{ task }` places it in a subagent.
- `raise.beforeToolResult({ callId, output })` passes `output` to the listener as given, so a test gives what the tool answered Claude Code: `{ stdout: 'ok', stderr: '' }` for Bash, or Edit's `{ filePath, structuredPatch }`. A `ToolResult` that `tested.add` adds holds the text Claude read, as a transcript does.
- `raise.beforeSubagentStart({ title, agentType?, model? })` asks about a subagent about to start.
- `raise.beforeTurnEnd({ answer?, failure? })` asks about the open turn ending. It rejects when no turn is open: add a `Prompt` first.
- `raise.beforeContextEnd()` asks about a compaction of the open context, and resolves with the mod's answer, such as `{ summary }`. `{ task }` asks about the compaction of a subagent's context, a subagent `tested.startSubagent` started.
- `raise.beforeSessionStart({ source: 'compact' })` asks about the main agent's compaction.
- `raise.beforeMail({ text, from })` asks about a mail arriving for the session, as `cmod serve` asks it, and resolves with the answer, such as `{ session }` for a redirect. The listener may await any `sessions` call, as it may in a session. The kit keeps the mail as the answer leaves it, as `cmod serve` does: a redirect moves its `session` and adds this session to its `via`, a `{ refuse }` sets its `failure`, and a `{ discard }` sets its `discarded` reason, except on a person's mail, so each session's `mail()` reads it afterwards.
- A `note` that `raise` returns is the mod's own text. What Claude Code receives, as `claudeCodeOf(tested).fire` shows it, holds the note inside the mod's tag, such as `<my-mod_mod>…</my-mod_mod>`.

```ts
test('a force push is refused', async () => {
  const tested = testMod(myMod)
  await tested.add({ type: Prompt, text: 'Push it' })

  expect(await tested.raise.beforeToolCall({ name: 'Bash', input: { command: 'git push --force' } })).toEqual({ refuse: 'Force pushes rewrite shared history.' })
})
```

The `on` methods of the conversation, such as `onPrompt` and `onTurnEnd`, run when the test builds the conversation ([Build a conversation](#build-a-conversation)).

### fire

```ts
fire(event: 'tool.check' | 'prompt.context' | 'cmod.call' | 'ui.render' | 'ui.scroll' | 'ui.close', input: Args<event>, below?): Promise<EventResult<event>>
```

`fire` raises the Claude Code events no method covers:

- `fire('tool.check', { tool: 'Edit', input: { … }, tool_use_id: 'toolu_1' }, { decision: 'allow' })` asks the mod's `permissions` job and `beforePermissionCheck` listeners about any call. `below` is Claude Code's own verdict.
- `fire('prompt.context', { blocks: [] }, { blocks: [] })` starts the conversation's context, which gives each `prompt` job its first block.
- `fire('cmod.call', { to, method, input })` calls a method `setup` returned, as another mod's `mod.dependencies` does, and returns `{ value }` with what the method returned, or `{ deny }` with the reason it failed. `tested.api.<method>(input)` does the same and resolves the value, or rejects with the reason.
- A call into the mod while the mod's own `cmod.call` runs is skipped, as Claude Code skips it, and fails with `<mod> did not answer in time`. A test reaches this when a mod's call to another mod leads to a call back into it. Work set inside the call is skipped too while the call runs, such as a 0 ms timer the call waits for. It is answered once the call ended, and a call made from outside it is answered at any time.
- `ui.render`, `ui.scroll`, and `ui.close` are what `lines` and a pane's own events raise. `shown.pane.lines()` and `lines` are the way to draw.
- `fire('ui.close', { id, origin: { kind: 'person' } })` closes the pane as Escape or its ✕ does, and draws it once more before it closes, as Claude Code does. A pane's `ui.render` shows a pane Claude Code held back, as Claude Code does when the terminal widens.
- `claudeCodeOf(tested).fire('ConfigChange', { source: 'user_settings', file_path })` edits a settings file. It runs the `settings.beforeChange` listeners, and then, unless one of them or `below` refused, the `settings.onChange` listeners, as Claude Code loads the change.
- `claudeCodeOf(tested).fire('turn.complete', { …, isAborted: true })`, and a Stop fired with an aborted signal, are the person's Esc. From then on `claude.command.run` refuses with `the session was stopped and nobody has sent input since` until the person's next prompt, command, or press, as Claude Code holds every plugin's input after an Esc.

```ts
expect(await tested.fire('cmod.call', { to: 'my-mod', method: 'restore', input: { path: 'a.ts' } })).toEqual({ value: { restored: true } })
```

```ts
import { expect, test } from 'bun:test'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { myMod } from '../src/mod.js'

test('a force push is denied with the reason', async () => {
  const tested = testMod(myMod)

  const answer = await tested.fire('tool.check', { tool: 'Bash', input: { command: 'git push --force' }, tool_use_id: 'toolu_1' }, { decision: 'allow' })

  expect(answer).toEqual({ decision: 'deny', reason: 'Force pushes rewrite shared history.' })
})
```

### Test a note on matching prompts

A mod that adds a note to the prompts about a release answers `beforePrompt`, and `raise.beforePrompt` asks it:

```ts
import { defineMod, sessions } from '../node_modules/@cmodjs/core/mod.js'

export const myMod = defineMod({
  name: 'my-mod',
  setup() {
    sessions.current.beforePrompt({ text: /\brelease\b/i }, () => ({ note: 'Run bun run release, then push the tag.' }))
  },
})
```

```ts
import { expect, test } from 'bun:test'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { myMod } from '../src/mod.js'

test('a prompt about a release gets the release steps, and another prompt gets nothing', async () => {
  const tested = testMod(myMod)

  expect(await tested.raise.beforePrompt({ text: 'Cut a release' })).toEqual({ note: 'Run bun run release, then push the tag.' })
  expect(await tested.raise.beforePrompt({ text: 'Fix the bug' })).toBeUndefined()
})
```

### settle

Waits until the work a listener started without awaiting it has run, such as a `void` call in an `onTurnEnd` listener that reads the session or posts to a program, and until the cmod plugin heard each widget, view, and page whose drawing a state change changed, which the mod sends at most once per 100 ms. It returns while a fake the test holds open has not answered, and waits for no timer once the test sets `fakes.clock.after`, because the test then moves time itself. It sees work only through the calls that work makes to `@cmodjs/core`, so a test awaits work that waits on anything else, such as `setImmediate` or `Bun.file`, itself.

### Build a conversation

The current session, `test-session`, starts with one message: the cmod plugin's note naming the device, from `fakes.device.read`, as a live session starts with it. So each turn's `device` is `test-computer` unless the test sets `fakes.device.read` ([session.md](session.md#turn-context-and-subagent)). A test builds the rest of the conversation the mod reads through `sessions` ([session.md](session.md)), the way Claude Code would write it:

- `add(message, { task? })` adds a message and returns it, placed in its context and turn. A `Prompt` opens a new turn. With `task`, the message is that subagent's.
- `endTurn({ answer?, failure? })` ends the open turn, as Claude stopping does. `answer` is Claude's last words, and `failure` ends it on an error, such as `{ type: 'rate_limit', text: 'Rate limited' }`. `{ task }` ends the open turn of that subagent's owner instead, and the first one a background subagent's session ends also ends the subagent.
- `compact()` records a compaction boundary, which ends the context and starts the next, then the cmod plugin's device note, as a compaction does.
- `startSession({ source, id? })` starts a session as `/clear`, `/resume`, or a fork does, under `id` when it names one, and adds the cmod plugin's device note. A first `startup` is the session the test already started, so it adds no second note. The mod's `session` values are that session's, so a `resume` to `test-session` brings the first session's values back, and `onSessionStart` hears the `source`. Set `fakes.device.read` before a `resume` to test a session that moved to another computer.
- `startSubagent({ title, agentType?, model?, openedBy?, parent?, isBackground?, forkedFrom? })` starts a subagent and returns its id, under the subagent `parent` names when it has one. Its owner runs `agentType` on `model`, and a `Prompt` added with its `task` opens the owner's own turn. `forkedFrom: 'test-session'` starts a fork, `isBackground: true` a background subagent whose owner is a session of its own, and both together a background fork. A message added with a background subagent's `task` goes into its owner's session.

Each one runs the mod's session listeners, as a new message does in Claude Code. A `MessageDraft` is a message without its place: `{ type: Prompt, text, from? }`, `{ type: Note, text, from? }`, `{ type: Reply, text }`, `{ type: ToolCall, name, input?, callId? }`, `{ type: ToolResult, callId, output, isError? }`, `{ type: Skill, name, text }`, `{ type: InstructionFile, path, text }`, `{ type: AttachedFile, path, attachmentType, text }`, or `{ type: Notice, text }`.

The `sessions` option gives the earlier conversations, each a `FakeSession`: an `id`, its `messages` as drafts, and any `Session` field, such as `title`, `color`, `project`, or `isRunning`. A session that names no `project` is in the test's project, and one that names no `device` runs on `test-computer`, such as `{ id: 'remote', device: { id: '9c41d07e2b5a4f86a3e1c8d2f07b6e95', name: 'build-box' } }` for a session on another device. `{ id: 'test-session', color: 'cyan' }` gives the current session its `/color` from the mod's start, and `tested.type('/color cyan')` and `tested.type('/color default')` run Claude Code's `/color`, which changes `sessions.current.color`. `tested.type('/color')` throws, because Claude Code picks a random color for it.

```ts
import { expect, test } from 'bun:test'
import { Prompt, Reply } from '../node_modules/@cmodjs/core/mod.js'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { myMod } from '../src/mod.js'

test('/recall finds the earlier session about the deploy', async () => {
  const tested = testMod(myMod, { sessions: [{ id: 'older', title: 'Fix the deploy', messages: [{ type: Prompt, text: 'Why did the deploy fail?' }] }] })
  await tested.add({ type: Prompt, text: 'Recall the deploy' })
  await tested.add({ type: Reply, text: 'Looking.' })
  await tested.endTurn()

  expect(await tested.type('/recall deploy')).toEqual({ text: 'Fix the deploy: Why did the deploy fail?' })
})
```

`shown.sent` lists what the mod sent to other sessions and to subagents' owners, each with its `session`, its `task` for an owner, and `from`, the current session's id, which the test kit's cmod plugin adds to one sent with `as: Session`, as the cmod plugin does. Each `send` to a session resolves `{ id, state: 'queued' }`, as `cmod serve` answers once it stored the mail, with the place of the message in `shown.sent` counted from 1. A mail the tested session sends passes the mod's own `beforeSend` first, as in a session, and each session's `mail()` reads every mail whose `session`, `to`, `from`, or `sender` names it. `shown.ended` lists each `end` of a session the mod made, with its `session` and its `message`, and the end stops that session, so a `wait()` on it resolves. `fakes.agent.spawn` answers the Agent tool's spawn, such as `async () => ({ agentId: 'agent-7', model: 'test-model' })`, and `fakes.tool.call` the current session's `callTool`.

A `before` listener on the current session answers what `raise` asks, such as `tested.raise.beforePrompt({ text: 'Deploy to prod' })` or `tested.raise.beforeToolCall({ name: 'Bash', input: { command: 'rm -rf build' } })`.

### lines

- `shown.view.lines()` draws the view the mod shows in the Sidebar now, `shown.page.lines()` the page, and `shown.pane.lines()` the pane, and each returns its rows of text. Each rejects when the mod shows none, such as `No pane of my-mod shows. Open one with pane.open(), from a slash command, a hotkey, or setup.` A view or page gets `params`, `isFocused`, `columns`, 80 unless `lines({ columns })` gives another, and `surface: 'terminal'`. A pane gets `params`, `title`, `isFocused`, true once an `open` or `toggle` with `{ focus: true }` opened it, `bodyColumns`, which is the `columns` that `lines({ columns })` gives, else the pane's own `columns`, else 80, `placement: 'dock'`, `scroll: { offset: 0, bodyRows: 24 }`, and `view: {}`. `shown.view.id`, `shown.page.id`, and `shown.pane.id` name what shows, and `params` holds its params.
- A `Markdown` element in the mod's views, pages, panes, and widgets draws through the mod's own markdown styles, as it does in a session. Other mods' styles are not drawn.
- A key in a view, page, or widget draws as the cmod plugin gives it to Claude Code: `<mod>/<view or page>:<key>` in a view or page, `<mod>/<widget>:<key>` in a widget, and `<mod>/markdown:<scope>:<block>:<key>` in what a markdown style draws, where `<scope>` is the drawn key of the `Markdown` element that holds the block, or its place among the `Markdown` elements without a key, and `<block>` is the block's number in that element's markdown, each from `0`. In the mod's own pane, a style's key draws as `<scope>:<block>:<key>`, and in a reply as `<block>:<key>`. `press`, `input`, and `select` take the key the mod wrote, and a key two blocks share reaches the first.
- Claude Code refuses a whole tree in which two `Input`, `Select`, `Markdown`, `Client`, `Raster`, or `Image` elements have one key, anywhere in it, and a refused Sidebar draws blank for the session. So drawing a view, a page, a pane, a widget area, or a style that does it rejects with Claude Code's own text, such as `cmod: returned a tree Pane refuses: Markdown "my-mod/all:item-text:0" is drawn twice; each takes its own key`. Elements of different types, such as a `Box` and a `Markdown`, may share a key. Claude Code also refuses a `Box`, `Text`, or `Button` whose `hover` names no `scope` and has no `Box` with a key around it, the `Box` itself included, so drawing one rejects with `cmod: returned a tree Pane refuses: Button "my-mod/all:archive" hover has no Box with a key around it; the nearest keyed Box is what the pointer hovers, or a scope names its group`.
- A `Button` draws as Claude Code draws it: `[ Save ]`, or `1: Save` when it is `plain` with a `hotkey`, or `Save` when it is `plain` alone. Borders and colors are not drawn.
- `lines(area)` draws the mod's widgets in that area, in the rows the person would see, and returns them. A new widget is in the first row of its first area. A layout given in `files` as `/test/home/.local/share/cmod/widgets.json` places the widgets another way. `{ columns }` sets the row's width, 80 by default. `lines(TurnEnd)` draws under the last turn that ended, and rejects when none has: end one with `tested.endTurn()` first.
- `lines(kind, props, requestId?)` draws the mod's style of that kind with `props` and returns its rows. `Default` draws a plain listing of the props it gets, so a test sees what the style changed. Draw `Reply` with a reply's `text` to test a markdown style. Draws that pass one `requestId` grow one streamed reply. Draw `CommandOutput` with the `text` a slash command answered: the style gets it after the mod's name, as `my-mod: <text>`, as Claude Code draws a plugin command's output row.

```ts
import { expect, test } from 'bun:test'
import { BelowPrompt, Prompt } from '../node_modules/@cmodjs/core/mod.js'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { myMod } from '../src/mod.js'

test('the prompt count shows below the prompt', async () => {
  const tested = testMod(myMod)
  await tested.add({ type: Prompt, text: 'hello' })

  expect(await tested.lines(BelowPrompt)).toEqual(['Prompts: 1'])
})
```

### type

`type('/<command> <arguments>')` runs a slash command as the person types it and returns its reply, `{ text?, note? }`. The mod's `commands.beforeRun` listeners hear it first, so `type('/compact')` tests a listener that refuses a built-in. It rejects a line that does not start with `/`, a command nothing in the mod answers, and a command of the mod that calls `next(e)` on to Claude Code's own run of it, which shows the person `<mod> registered /<command> but no command.run hook answered it`. `hotkey` rejects the same way.

### hotkey

`hotkey(name)` presses the hotkey `defineMod` declared under `name`, as the person pressing its combo does, and awaits its listeners. A view it opens shows as `shown.view`, and a page as `shown.page`. It rejects a name the mod does not declare.

```ts
test('the hotkey shows the prompt count in the Sidebar', async () => {
  const tested = testMod(myMod)
  await tested.add({ type: Prompt, text: 'hello' })
  await tested.hotkey('toggle')
  expect(await tested.shown.view.lines()).toEqual(['Prompts this session: 1'])
})
```

### callTool

`callTool(name, input)` runs the mod's permission rules on a call of its own tool, then the tool. `name` is the name given to `tool`, without `mcp__<plugin>__`. It returns `{ result }`, or `{ deny }` when a rule or the input check denies the call. It rejects a call a rule would ask the person about, and a tool the mod does not add.

### press, input, and select

`shown.view`, `shown.page`, and `shown.pane` act on an element of what shows as the person does, and await its handler. Each rejects when it does not draw the element: `The pane "<pane>" of <mod> draws no <Element> with the key "<key>".`, or the same for a view or page.

- `press(key)` presses the `Button` whose `key` or `label` is `key`, and runs its `onPress`. A `Button` with `href` opens its page as a press in the terminal does ([ui.md](ui.md#a-button-opens-a-link-with-href)): it runs `uname -s` and the opener through `fakes.process.run`, or copies the link through `ui.copy` on a Linux with no display.
- `press(key, link)` presses the link `link` in the `Markdown` whose `key` is `key`, and runs its `onLinkPress`.
- `input(key, text)` types `text` into the `Input` whose `key` is `key` and presses Enter, which runs its `onSubmit`. With a third argument `'change'` it runs `onInput` instead, as one edit does.
- `select(key, value)` picks the option `value` of the `Select` whose `key` is `key`, and runs its `onSelect`. It rejects an option the `Select` does not have.
- `tested.press(area, key)` presses a `Button` one of the mod's widgets draws in that area, the way the person presses it in a row.

```ts
await tested.shown.view.input('search', 'deploy')
await tested.shown.view.select('agent', 'explorer')
expect(await tested.shown.view.lines()).toContain('deploy by explorer')
```

`shown.view.focusedKey()`, `shown.page.focusedKey()`, and `shown.pane.focusedKey()` return the `key` of the `Button`, `Input`, or `Select` that holds the keyboard in what shows, or `undefined` while it does not hold the keyboard or no element does. A view, page, or pane takes the keyboard when it opens with `{ focus: true }`, and its first `autoFocus` element takes it then. `focus(key)` moves it to another element until it closes or opens again.

```ts
await tested.shown.view.press('Answer')
expect(await tested.shown.view.focusedKey()).toBe('answer')
```

### moveTo

`moveTo(projectRoot, cwd?)` moves the session. A new `projectRoot` runs a `/cd` there, so the mod loads that project's state. A `cwd` then runs a Bash `cd` there. The mod's `onCwdChange` listeners run for each move, and `sessions.current` follows it.

### state

The mod's current values. Reading it before the mod starts throws.

### calls

Every call the mod made to the fake Claude Code, in order, as `{ call, args }`, such as `{ call: 'process.run', args: [['git', 'status'], { cwd: '/work' }] }` and `{ call: 'cmod.call', args: [{ to, method, input }] }`.

### fakes

```ts
type Fakes = {
  process: { run?, spawn? }
  fs: { read?, write?, list?, exists?, stat? }
  http: { fetch? }
  settings: { read? }
  config: { list? }
  command: { list?, run? }
  ui: { ask?, open?, scroll?, copy?, focus? }
  session: { messages?, append?, send?, surfaces?, usage? }
  prompt: { submit? }
  model: { complete? }
  agent: { list?, spawn? }
  clock: { now?, after?, every? }
  cmod: { call? }
  tool: { call? }
  device: { read? }
  serve: { sessions?, search?, read?, unheld?, visit?, remove? }
}
```

Set a fake to answer a call:

- `session.surfaces` answers `['terminal']` unless set. Set it to `async () => []` to test a session no Claude app shows, such as `claude -p`.
- `device.read` answers `{ id: '5f0e8c2a9b7d4e31a6c4d2b0e8f71a93', name: 'test-computer', os: 'linux', arch: 'x64' }` unless set, so `device.read()` and each turn's `device` answer the same in every test on every computer. Set it to test the mod on another computer, or to reject to test a computer cmod cannot read, where the cmod plugin's note is left out and turns have no `device`.
- A call with no fake throws `<call>(<args>) has no fake answer. Set fakes.<call> on the tested mod.` So set `fakes.process.run` before a test runs a program, and `fakes.ui.ask` before the mod asks a question.
- A `program` job is the exception: it catches the `process.spawn` error and retries after 1, 2, 4, 8 and 16 seconds on real timers, so its `ready()` waits past `bun test`'s 5-second timeout. Set `fakes.process.spawn` before a test starts a `program` job.
- A `program` job with `singleInstance` spawns `/test/home/.local/share/cmod/programs/cmod program <mod> --no-wait -- <command…>`, so `fakes.process.spawn` gets that `argv`, and the first line the fake writes to standard output is the address of the copy this session runs. A fake that writes `held` and ends tests a session another session runs the copy for: `ready()` resolves the address in `/test/home/.local/share/cmod/instances/<mod>/<program>.json`, which the test gives as `{"address":"unix:/tmp/x.sock"}` in `files`.
- A `program` job with `isService` spawns `/test/home/.local/share/cmod/programs/cmod program <mod> --service --env <name> -- <command…>`, with one `--env` for each key of its `environment`, every time it starts, and a fake that writes `held` and ends stands for the service: `ready()` resolves the address in the instance file, as above. A file `/test/home/.local/share/cmod/services/<mod>/<program>.json` in `files` stands for a service an earlier version of the mod wrote: when the mod's setup adds no `isService` program of that name, its start spawns `/test/home/.local/share/cmod/programs/cmod program <mod> --remove-service -- <program>`.
- A `program` job with `processType` puts `--process-type <type>` right after `--service`.
- A `program` job with `socket` puts `--socket <path>` after `--process-type`, or right after `--service` with none.
- `serve` answers what the cmod plugin asks `cmod serve` for the sessions of the computer, which only a test of the cmod plugin itself reaches: `sessions` lists them, `read(session, part, options)` answers a part such as `messages`, and `unheld(session, action, input)` answers an action on a session no running cmod plugin holds.
- A `program` job with `isWebApp` puts `--web-app --port <port> --target-port <targetPort>` right after `<mod>` in that `argv`. `ready()` resolves `tailnetUrl` when the instance file gives one, such as `{"address":"127.0.0.1:62021","tailnetUrl":"https://my-computer.my-tailnet.ts.net/"}` in `files`.
- A `program` job's `provider(name)` waits until the program is `fatal`, and then rejects as `ready()` does, unless the test fakes that program's provider in `providers` ([providers](#providers)). The test kit's cmod answers each of its asks with no provider 2.5 seconds later on `clock.after`, and the job asks again.
- `files` already fills the `fs` fakes: a write is read back, and `list` lists the given files. The fake file system resolves a relative path against `/`, not against the session's working folder, so a mod under test reads `${sessions.current.project}/<file>` rather than a relative path. `fs.list()` with no path rejects.
- `ui.open` places every pane by default. A fake that answers `{ isPlaced: false }` holds a pane back.
- `ui.openPart` lets every view and page `open()` show by default. A fake whose promise stays pending delays the open, so the mod's `await view.open()` waits until the test resolves it, and a fake that answers `{ isHeld: true }` holds the open back, so `open()` resolves and the view does not show. An `open()` never rejects, because the cmod plugin's refusal only logs a warning.
- `ui.scroll` answers `{}` by default, as when the window moved. A fake that answers `{ deny }` refuses the scroll.
- `clipboard.write(text)` reaches `ui.copy({ text })`, so a test keeps each copied text with a fake that answers `{ isCopied: true }`.
- `clock.now()` answers the real time unless a fake gives its own, so a test of a deadline can move time. `clock.after(ms, fn)` and `clock.every(ms, fn)` each return `{ cancel() }`, and so must a fake of either. `clock.after` runs a real timer by default. `clock.every` never fires unless a fake keeps `fn` for the test to call, so a test of `mod.every` keeps it and calls it once per tick. The test kit's `cmod serve` follows the files an `fs.onChange` or `agents.onChange` watches on the same `clock.every`, so each tick reads `fakes.fs` and tells each change since the last.
- `session.append` and `prompt.submit` take every note and prompt by default, into `shown.notes` and `shown.prompts`. A fake that answers `{ deny }` or `{ drop }` refuses one.
- `prompt.read` answers an empty prompt box, `{ text: '', cursor: 0 }`. Set `fakes.prompt.read` to answer a draft the person is typing.
- `model.complete` has no default: set it to the answer the model gives, such as `async () => ({ isAnswered: true, text: 'no', usage })`.
- `settings.read` answers `{}` by default, as Claude Code does with no `settings.json` files.
- `config.list` answers no `/config` rows by default. A `config.list` fake that answers a row with `isLocked: true` locks that option as managed settings do.
- `command.list` answers the slash commands the mod added by default, and `command.run` answers `{}`, a command that printed nothing.
- `tool.call` answers `CronCreate`, `CronDelete`, and `CronList` by default, keeping the crons a `schedule` makes in `shown.schedules`. A call to any other tool needs a fake.
- `files` takes symbolic links too: `testMod(mod, { files, links: { '/work/skills': '/shared/skills' } })` makes `/work/skills` a link to `/shared/skills`, so a test of `fs.find` or `metadata.update` follows it as a real file system does.
- `testMod` opens no install view: an option with no default and no value fails `start()` with its fix, and the `installer` steps are not shown. Test a step's `render` and `isDone` by calling them with the started `mod`.
- The mod below runs `git`, and the `process.run` fake answers in its place.

```ts
import { expect, test } from 'bun:test'
import { Prompt } from '../node_modules/@cmodjs/core/mod.js'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { myMod } from '../src/mod.js'

test('a Commit answer commits', async () => {
  const tested = testMod(myMod)
  tested.fakes.ui.ask = async () => 'Commit'
  tested.fakes.process.run = async () => ({ exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

  await tested.add({ type: Prompt, text: 'Fix the bug' })
  await tested.endTurn()
  await tested.settle()

  expect(tested.calls.filter(({ call }) => call === 'process.run').map(({ args }) => args[0])).toEqual([['git', 'commit', '-am', 'wip']])
})
```

### shown

```ts
type Shown = {
  readonly toasts: ShownToast[]
  readonly notes: string[]
  readonly prompts: string[]
  readonly logs: string[]
  readonly debug: string[]
  readonly openPanes: Set<string>
  readonly commands: string[]
  readonly tools: string[]
  readonly schedules: { readonly id: string; readonly cron: string; readonly prompt: string }[]
  readonly sent: { readonly session: string; readonly task?: string; readonly type: string; readonly text: string; readonly as?: string; readonly from?: string }[]
  readonly view: ShownPart
  readonly page: ShownPart
  readonly pane: ShownPart
}

type ShownPart = {
  readonly id: string
  readonly params: unknown
  lines(options?: { columns?: number }): Promise<string[]>
  press(key: string, link?: string): Promise<void>
  input(key: string, text: string, type?: 'submit' | 'change'): Promise<void>
  select(key: string, value: string): Promise<void>
  focusedKey(): Promise<string | undefined>
}

type ShownToast = { readonly type: ToastType; readonly message: string; readonly description?: string }
```

What the person and Claude would see: the toasts shown now, with a text description, the notes the mod added for Claude with `sessions.current.send`, those it gave beside a `UserPromptSubmit` or `PostToolBatch` the test fires with `claudeCodeOf(tested).fire`, such as a `prompt` that follows the state, and the `beforePrompt` notes a subagent reads as it starts from a spawn the test fires, the prompts it sent to the current session, the messages it sent to other sessions in `sent`, the log lines, the debug log lines, the open panes, the slash commands and tools the mod added, and the crons its `schedule` keeps now.

The test kit keeps no Log, so every error cmod catches for the mod shows in `toasts` ([ui.md](ui.md#toasts)).

```ts
test('the Mode prompt follows the mode', async () => {
  const tested = testMod(myMod)
  await tested.fire('prompt.context', { blocks: [] }, { blocks: [] })

  tested.state.session.mode = 'build'
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Go on' })

  expect(tested.shown.notes).toEqual(['# Mode\nYou are in build mode.'])
})
```

`testing.js` exports the types `TestOptions`, `TestedMod`, `Raise`, `Fakes`, `Shown`, `TestCall`, and `FakeProvider`, so a test helper can take them.

### providers

`providers` holds a fake for each provider the test lists in `TestOptions.providers`, in the same order, so a mod tests its side of an interface before the other side ships. Each fake answers its `methods` and runs where its fields say:

- With a `program`, it is that program of `mod`, connected to the test kit's `cmod serve`.
- With a `program` and a `device`, it is that program on that device. The test kit reaches the device as `cmod serve` does, through a `cmod/Devices` provider, the `devices` program of `testMod`, which `providers('cmod/Devices')` lists too.
- With no `program`, it is the session code of `mod`, another mod in this session. It takes no `device`, and `mod` is never the tested mod.
- Named `cmod/Mods` with `mod: 'cmod'`, `program: 'cmod'`, and no `device`, it is the list `mods.list` reads. Its `list` method answers it, and `tell('Change', { folder })` reaches every `mods.onChange` listener. Without this fake, `mods.list` answers no mod. It takes no `isStarted`, as `cmod/Board` below takes none.
- Named `cmod/Board` with `mod: 'cmod'`, `program: 'cmod'`, and no `device`, it is the test kit's `cmod serve`'s own Board. Its `methods` answer every `board` call, each with the account that makes it as its first argument, and `tell('Event', event)` reaches every `board.onEvent` listener whose matcher fits. It runs from the start and never leaves, so it takes no `isStarted`, and `start()` and `remove()` throw.

`providers(name)` lists each fake with its `device`, this computer's unless it names one. A `program` job's `provider(name)` resolves with the fake of its own program, and a fake of the tested mod's program stands for that program, so the job spawns nothing the test fakes.

Every call and listener goes through the routing a session uses: the cmod plugin's, then `cmod serve`'s, then the other device's. So a call past its 30 s deadline, a method the fake lacks, and a fake that left fail as they would in a session.

Each fake is a `Provided` ([dependencies.md](dependencies.md#interfaces-several-mods-answer-one-name)):

- `tell(event, payload)` tells each `onE` listener on the fake.
- `ask(event, payload, options?)` asks each `beforeE` listener and resolves with their answers, or with `{ first: true }` only the first.
- `remove()` makes the fake leave, so `providers(name)` no longer lists it, and a call to it fails with `<mod>'s <program> program does not run, so it answers no <interface>.`
- `start()` starts a fake listed with `isStarted: false`, which runs nothing until then, so a mod tests a provider that arrives after it starts. `cmod/Providers` tells its `Change` for a start and a `remove()` as it does in a session.

Each waits until the calls and listeners the mod already sent reach the fake, so a listener the mod just added hears the next `tell`.

The mod below keeps each machine change a `demo/Platform` provider tells, and the test fakes that provider as the `platform` program of the `demo` mod on another device:

```ts
const machines = defineMod({
  name: 'machines',
  state: { session: { changed: [] as readonly string[] } },
  async setup(mod) {
    for (const platform of await providers('demo/Platform')) {
      platform.onMachineChange((machine) => void (mod.state.session.changed = [...mod.state.session.changed, `${platform.device.name}: ${machine.name}`]))
    }
  },
})

test('a machine change on devbox is kept with its device', async () => {
  const tested = testMod(machines, {
    providers: [{ name: 'demo/Platform', mod: 'demo', program: 'platform', device: { id: 'devbox-id', name: 'devbox' }, methods: { machines: (region) => [`${region}-1`] } }],
  })
  await tested.start()

  tested.providers[0].tell('MachineChange', { name: 'eu-1' })
  await tested.settle()

  expect(tested.state.session.changed).toEqual(['devbox: eu-1'])
})
```

## Test against cmod serve with the fake harness

`testMod` fakes `cmod serve`. A test of a program that talks to the real `cmod serve`, such as an app that lists, waits for, and ends sessions, runs the real one with the `fake` harness, which keeps each session as one file and reads no Claude Code file. It is a `cmod/Harness` provider like Claude Code's, as an OCI runtime that a test controls is for `dockerd`.

Start `cmod serve` with `CMOD_HARNESSES=claude-code,fake`. `CMOD_HARNESSES` is a comma-separated list of harness names, `claude-code` by default, and `cmod serve` runs one adapter for each and prints its address once every one provides. `cmod sessions harnesses` then lists `fake` too.

A test scripts a session by writing `harness-fake/<native>.json` in the cmod store, as Claude Code writes its own record, and changes or removes the file to change or end the session:

```json
{ "native": "worker", "cwd": "/work", "status": "running", "startedAt": "2026-12-09T10:00:00.000Z" }
```

- `native` and `cwd` are the session's id and its folder, and `startedAt` is an ISO time. The file is called `<native>.json`.
- `status` is a `process.status`: `starting`, `ready`, `running`, `waiting`, `stopped`, or `error`.
- `title`, `waitingFor`, and `hasBackgroundWork` are optional. `waitingFor` is the dialog a `waiting` session waits on.
- `pid` is optional. A file that names a pid lists only while that process runs, and `cmod sessions end` sends it SIGTERM. A file with no pid lists until the file goes, and `cmod sessions end` deletes the file.

`cmod serve` tells a `status` `Change` when the file changes and an `ended` one when it goes, so a test moves a session from `running` to `ready` by writing the file again, and `cmod sessions wait worker --condition ready` returns. `cmod sessions start --harness fake` runs `cmod harness fake run <native>` in the folder, which writes the file for its own process with the status `ready` and deletes it on SIGTERM. The fake does not fork, and its exports hold the header and the file, and read as `{ session }` for `state` and as empty lists for every other part.

## Run the tests

Run `bun test` in the mod's folder. `cmod check` runs the test files the same way, all but those that import `claude-code/testing`. A test file that imports `claude-code/testing` is for Claude Code's own test kit, and `cmod check` runs those with `claude plugin test` instead. `testMod` tests import neither.
