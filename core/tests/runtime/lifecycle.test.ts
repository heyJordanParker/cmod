import { beforeEach, expect, setSystemTime, test } from 'bun:test'
import type { Args, ClassicHookInputs, Frozen, FsEntry, HookStream, ProcessSpawnChunk, ProcessSpawnRequest, ProcessSpawnResult, RenderElement, RenderPropsOf } from 'claude-code'
import type { EventAnswer, EventInput } from '../../src/harness.js'
import { installView } from '../../src/runtime/installer.js'
import { permissions } from '../../src/jobs/permissions.js'
import { slashCommand } from '../../src/jobs/slash-command.js'
import { serveCmodPlugin } from '../../src/register.js'
import { serveParts } from '../../src/runtime/parts.js'
import { drawnParts } from '../../src/runtime/parts.js'
import { createRouter } from '../../src/runtime/router.js'
import { partMethods, type DrawnTree, type PartsUpdate } from '../../src/runtime/ui.js'
import { serveWidgets } from '../../src/runtime/widgets.js'
import { BelowPrompt, defineMod, SessionId, sessions, type CwdChange, type Mod } from '../../src/mod.js'
import { option } from '../../src/options.js'
import type { RoutedEvent } from '../../src/runtime/hooks.js'
import { engineOf } from '../../src/runtime/engine.js'
import { createLifecycle, readPlugin, type Lifecycle, type Plugin } from '../../src/runtime/lifecycle.js'
import { permissionRoutes } from '../../src/runtime/permission-check.js'
import { installFix, oldestCmodVersion, readSteps, scriptsSha256, secretFix, sessionStatePath } from '../../src/records.js'
import { runCmod } from '../../src/runtime/programs.js'
import { stillInstalling } from '../../src/runtime/dependencies.js'
import { interfaceMethods } from '../../src/runtime/interfaces.js'
import { createToaster } from '../../src/runtime/toaster.js'
import { Heading } from '../../src/ui/markdown.js'
import type { ShownToast } from '../../src/testing.js'
import { calledAnswer, fakeClaude } from '../../src/claude-code/testing/fake-claude.js'
import { elements, findElement, rowsOf, textOf } from '../../src/claude-code/testing/fake-elements.js'
import { fakeFiles } from '../../src/testing/fake-files.js'
import { Button, drawWith, elementOf, Text } from '../../src/ui/elements.js'
import { messageOf } from '../../src/utils/text.js'

const root = '/plugins/demo'

beforeEach(() => void setSystemTime(new Date(2026, 9, 23, 9, 5)))
const pending: Plugin = { name: 'demo', root, version: '0.2.0', store: '/home/.local/share/cmod', isInstalled: false, shouldRecord: false, steps: {} }

const given = (plugin: Plugin) => async () => plugin


const manifestOnly = { [`${root}/.claude-plugin/plugin.json`]: '{ "name": "demo", "version": "0.2.0" }' }

const entriesIn = (files: Record<string, string>) => async (folder = ''): Promise<FsEntry[]> => {
  const prefix = `${folder.replaceAll('/./', '/')}/`
  const names = new Set(Object.keys(files).flatMap((path) => (path.startsWith(prefix) ? [path.slice(prefix.length).split('/')[0] as string] : [])))
  return [...names].map((name) => ({ name, kind: files[`${prefix}${name}`] === undefined ? 'dir' : 'file', size: 1, mtimeMs: 0, isLink: false }))
}

function controlledStream() {
  const queue: (ProcessSpawnChunk | ProcessSpawnResult)[] = []
  let wake: (() => void) | undefined
  const push = (item: ProcessSpawnChunk | ProcessSpawnResult) => {
    queue.push(item)
    wake?.()
  }
  async function* read(): AsyncGenerator<ProcessSpawnChunk, ProcessSpawnResult> {
    for (;;) {
      while (queue.length === 0) await new Promise<void>((resolve) => (wake = resolve))
      const item = queue.shift() as ProcessSpawnChunk | ProcessSpawnResult
      if ('code' in item) return item
      yield item
    }
  }
  const stream = Object.assign(read(), { result: new Promise<ProcessSpawnResult>(() => undefined) }) as HookStream<ProcessSpawnChunk, ProcessSpawnResult>
  return {
    stream,
    print: (text: string) => push({ stream: 'stdout', text: `${text}\n` }),
    printError: (text: string) => push({ stream: 'stderr', text: `${text}\n` }),
    exit: (code: number) => push({ code, signal: null }),
    stop: (signal: string) => push({ code: null, signal }),
  }
}

function finished(lines: readonly string[], code: number) {
  const controlled = controlledStream()
  for (const text of lines) controlled.print(text)
  controlled.exit(code)
  return controlled.stream
}

const cmodStore = '/test/home/.local/share/cmod'

const cmodProgram = `${cmodStore}/programs/cmod`

function installCmod(fake: ReturnType<typeof fakeClaude>, version: string = oldestCmodVersion) {
  const program = fakeFiles({ [cmodProgram]: '', [`${cmodStore}/bin/cmod/${version}/cmod`]: '' })
  const disk = { stat: fake.fakes.fs.stat ?? fakeFiles({}).stat, list: fake.fakes.fs.list ?? fakeFiles({}).list }
  const isProgram = (path: string) => path.startsWith(`${cmodStore}/programs`) || path.startsWith(`${cmodStore}/bin`)
  fake.fakes.fs.stat = (path) => (isProgram(path) ? program.stat(path) : disk.stat(path))
  fake.fakes.fs.list = (path) => (path !== undefined && isProgram(path) ? program.list(path) : disk.list(path))
}


const postToolUse: ClassicHookInputs['PostToolUse'] = {
  session_id: 'test-session',
  transcript_path: '/t',
  cwd: '/work',
  hook_event_name: 'PostToolUse',
  tool_name: 'Read',
  tool_input: {},
  tool_response: {},
  tool_use_id: 'toolu_1',
}

const promptSubmit = { ...postToolUse, hook_event_name: 'UserPromptSubmit', prompt: 'hi' }

const toolBatch = { session_id: 'test-session', cwd: '/work', hook_event_name: 'PostToolBatch', tool_calls: [] }

function failed(message: string, description?: string): ShownToast[] {
  return [{ type: 'error', message, ...(description === undefined ? {} : { description }) }]
}

function fire<N extends RoutedEvent>(lifecycle: Pick<Lifecycle<object>, 'route'>, event: N, input: unknown, below: unknown) {
  return lifecycle.route(event, input as EventInput<N>, async () => below as EventAnswer<N>)
}

function trackedMod() {
  const runs: string[] = []
  const definition = defineMod({
    name: 'demo',
    setup(mod) {
      runs.push('setup')
      sessions.current.beforeToolBatch(() => {
        runs.push('PostToolBatch')
        return { note: 'demo saw it' }
      })
      void mod.panes.add({ id: 'trash', title: 'Trash', render: () => Text({ children: 'empty' }) })
    },
  })
  return { runs, definition }
}

const abovePrompt = { surface: 'terminal', component: 'AbovePrompt', requestId: 'band', props: {}, viewport: { columns: 100, rows: 30 } }

const prompt = { type: 'Text', children: ['>'] } as unknown as RenderElement

const installerOpen = { requests: [{ open: installView, focus: true }] }

function installRequests(fake: ReturnType<typeof fakeClaude>): unknown[] {
  const sent = fake.calls.flatMap(({ call, args: [input] }) => (call === 'cmod.call' && (input as { method?: string }).method === partMethods.changed ? [(input as { input: Record<string, unknown> }).input] : []))
  return sent.filter((input) => input['parts'] === undefined)
}

function askedByCmod(lifecycle: Pick<Lifecycle<object>, 'route'>, name: string, method: string, input: unknown): Promise<unknown> {
  return fire(lifecycle, 'cmod.call', { to: name, method, input, caller: 'cmod' }, { deny: `${name} has no method ${method}.` }).then((answer) => calledAnswer('cmod', answer))
}

async function installerDrawing(lifecycle: Pick<Lifecycle<object>, 'route'>, name = 'demo', columns = 60): Promise<{ readonly drawing: RenderElement; readonly pressed: () => Promise<unknown> }> {
  const drawn = (await askedByCmod(lifecycle, name, partMethods.draw, { page: installView, params: null, columns, isFocused: true, surface: 'terminal' })) as DrawnTree
  let pending: Promise<unknown> = Promise.resolve()
  const drawing = drawWith(elements, () => elementOf(drawn.tree, '', (handler, args) => void (pending = askedByCmod(lifecycle, name, partMethods.press, { draw: drawn.draw, handler, args })))) as RenderElement
  return { drawing, pressed: () => pending }
}

async function installerText(lifecycle: Pick<Lifecycle<object>, 'route'>, name?: string): Promise<string> {
  return textOf((await installerDrawing(lifecycle, name)).drawing)
}

async function pressInInstaller(lifecycle: Pick<Lifecycle<object>, 'route'>, key: string, name?: string): Promise<void> {
  const { drawing, pressed } = await installerDrawing(lifecycle, name)
  const button = findElement(drawing, 'Button', key)
  if (button === undefined) throw new Error(`The installer draws no button ${key}.`)
  ;(button['onPress'] as () => unknown)()
  await pressed()
}

async function submitInInstaller(lifecycle: Pick<Lifecycle<object>, 'route'>, key: string, value: string, name?: string): Promise<void> {
  const { drawing, pressed } = await installerDrawing(lifecycle, name)
  const field = findElement(drawing, 'Input', key)
  if (field === undefined) throw new Error(`The installer draws no field ${key}.`)
  ;(field['onSubmit'] as (value: string) => unknown)(value)
  await pressed()
}

function repeatingTimers(fake: ReturnType<typeof fakeClaude>) {
  const timers: { fire: () => void; isRunning: boolean }[] = []
  fake.fakes.clock.every = (_ms, fire) => {
    const timer = { fire, isRunning: true }
    timers.push(timer)
    return { cancel: () => void (timer.isRunning = false) }
  }
  const running = () => timers.filter((timer) => timer.isRunning)
  return {
    running,
    fire: () => {
      for (const timer of running()) timer.fire()
    },
  }
}

function cmodSidebar(name: string) {
  const cmod = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const refusals: string[] = []
  let loaded: Lifecycle<object> | undefined
  cmod.fakes.cmod.call = async (call) => {
    if (loaded === undefined || call.to !== name) throw new Error(`${call.to} is not loaded.`)
    return askedByCmod(loaded, name, call.method, call.input)
  }
  const report = (_id: string, message: string, error: unknown) => void refusals.push(`${message}: ${messageOf(error)}`)
  const parts = drawnParts({ claude: cmod.claude, report, press: (mod, input) => served.press(mod, input) })
  const served = serveParts({ claude: cmod.claude, router: createRouter(), report, tellRefusedPress: (mod, error) => void refusals.push(`${mod} did not take the press: ${messageOf(error)}`), widgets: { update: (mod) => parts.forget(mod) }, parts, tellStylers: () => undefined, tellUi: () => undefined })
  const shown = async (page: string) => {
    served.element(name, page, null, 60, true, 'terminal')
    await cmod.settle()
    return drawWith(elements, () => served.element(name, page, null, 60, true, 'terminal') ?? Text({ children: 'Drawing…' }))
  }
  return {
    refusals,
    shown,
    async load(lifecycle: Lifecycle<object>, fake: ReturnType<typeof fakeClaude>, plugin: Plugin) {
      loaded = lifecycle
      fake.fakes.cmod.call = async (call) => (call.method === partMethods.changed ? { isHeld: served.update(name, call.input as PartsUpdate), stylers: [] } : null)
      await lifecycle.start(fake.claude, given(plugin))
      await fake.settle()
    },
    async press(page: string, label: string) {
      const button = findElement(await shown(page), 'Button', label)
      if (button === undefined) throw new Error(`The ${page} page shows no button ${label}.`)
      ;(button['onPress'] as () => unknown)()
      await cmod.settle()
    },
  }
}

test('a mod with a pending install registers nothing until done, then runs setup from a timer of its own, so no hook it lands in cuts its calls short', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const step = controlledStream()
  const spawned: ProcessSpawnRequest[] = []
  installCmod(fake)
  fake.fakes.process.spawn = (request) => {
    spawned.push(request)
    return step.stream
  }
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, given(pending))
  step.print('progress 1 4 Checking Homebrew')
  step.print('log Homebrew 4.6.0')
  step.print('progress 2 4 Installing trash')
  await fake.settle()

  expect(spawned).toEqual([{ argv: [cmodProgram, 'setup', root, '--events'], env: { CLAUDE_CODE_SESSION_ID: 'test-session' } }])
  expect(await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})).toEqual({})
  expect(runs).toEqual([])
  expect(rowsOf(await fire(lifecycle, 'ui.render', abovePrompt, prompt), 100).map((row) => row.trimEnd())).toEqual([
    '>',
    `⠋  demo              Installing${' '.repeat(68)}✕`,
    `${' '.repeat(21)}${'█'.repeat(24)}  Installing trash`,
  ])

  step.print('progress 4 4 Adding the zsh alias')
  step.print('done demo 0.2.0')
  step.exit(0)
  await fake.settle()

  expect(runs).toEqual(['setup'])
  expect(fake.calls.filter((call) => call.call === 'clock.after').map((call) => call.args[0])).toContain(0)

  const answer = await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})

  expect(runs).toEqual(['setup', 'PostToolBatch'])
  expect(answer).toEqual({ additionalContext: ['<demo_mod>\ndemo saw it\n</demo_mod>'] })
  await fake.settle()
  expect(lifecycle.toasts).toEqual([{ type: 'success', message: 'Installed', description: 'Adds the Trash pane.' }])
  expect(fake.shown.logs).toEqual([])
  expect(textOf(await fire(lifecycle, 'ui.render', abovePrompt, prompt))).toStartWith('>\n✓  demo              Installed')
})

test('a call to a mod that is installing waits for the install, then answers, with no toast', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const step = controlledStream()
  fake.fakes.process.spawn = () => step.stream
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => ({ restore: () => ['a.ts'] }) }))
  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()

  const answer = fire(lifecycle, 'cmod.call', { to: 'demo', method: 'restore', input: null }, { deny: 'demo is not installed. Install it in Plugins.' })
  await fake.settle()
  step.print('done demo 0.2.0')
  step.exit(0)

  expect(await answer).toEqual({ value: ['a.ts'] })
  await fake.settle()
  expect(lifecycle.toasts.filter((toast) => toast.type === 'error')).toEqual([])
})

test("a call to a mod still installing at the start limit fails with when to retry, and a call to another mod passes on", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  fake.fakes.process.spawn = () => controlledStream().stream
  const timers: { ms: number; fire: () => void }[] = []
  fake.fakes.clock.after = (ms, fire) => {
    timers.push({ ms, fire })
    return { cancel: () => undefined }
  }
  const lifecycle = createLifecycle(trackedMod().definition)
  const below = { value: [{ name: 'parse', line: 1 }] }
  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()

  const answer = fire(lifecycle, 'cmod.call', { to: 'demo', method: 'restore', input: { path: 'a.ts' } }, { deny: 'demo is not installed. Install it in Plugins.' })
  await fake.settle()
  timers.find((made) => made.ms === 5_000)?.fire()

  expect(await answer).toEqual({ deny: "demo is installing. Try again when it's ready." })
  expect(await fire(lifecycle, 'cmod.call', { to: 'other', method: 'signatures', input: { path: 'a.ts' } }, below)).toBe(below)
})

test("a mod still installing takes cmod's news of a listener at once, so cmod answers the listener's registration without waiting for the install", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  fake.fakes.process.spawn = () => controlledStream().stream
  const timers: { ms: number; fire: () => void }[] = []
  fake.fakes.clock.after = (ms, fire) => {
    timers.push({ ms, fire })
    return { cancel: () => undefined }
  }
  const lifecycle = createLifecycle(trackedMod().definition)
  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()

  const answer = fire(lifecycle, 'cmod.call', { to: 'demo', method: interfaceMethods.listened, input: { interface: 'demo/Rules', event: 'Check' }, caller: 'cmod' }, { deny: 'demo is not installed. Install it in Plugins.' })
  await fake.settle()
  timers.find((made) => made.ms === 5_000)?.fire()

  expect(await answer).toEqual({ value: null })
})

test("a mod's call to the cmod plugin while it downloads the cmod program answers before the download ends", async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const bootstrap = controlledStream()
  fake.fakes.process.spawn = () => bootstrap.stream
  const lifecycle = createLifecycle(defineMod({ name: 'cmod', setup: () => ({ tasks: () => [{ id: 'a1', parent: undefined }] }) }))
  await lifecycle.start(fake.claude, given({ ...pending, name: 'cmod' }))
  await fake.settle()
  bootstrap.print('progress 0 2 Downloading cmod 5.10.0')

  const answer = await fire(lifecycle, 'cmod.call', { to: 'cmod', method: 'tasks', input: null, caller: 'demo' }, { deny: 'cmod is not installed. Install it in Plugins.' })

  expect(answer).toEqual({ value: [{ id: 'a1', parent: undefined }] })
})

async function downloadingCmod() {
  const fake = fakeClaude({ name: 'cmod', root })
  const bootstrap = controlledStream()
  const ran: string[] = []
  fake.fakes.process.spawn = (request) => {
    if (request.argv.includes('./setup/bootstrap.sh')) return bootstrap.stream
    ran.push(request.argv.slice(1).join(' '))
    return finished(['listed'], 0)
  }
  let listing: Promise<string> | undefined
  const lifecycle = createLifecycle(defineMod({ name: 'cmod', setup: (mod) => void (listing = runCmod(engineOf(mod).claude, ['list'], 'test-session')) }))
  await lifecycle.start(fake.claude, given({ ...pending, name: 'cmod' }))
  await fake.settle()
  const run = listing as Promise<string>
  run.catch(() => undefined)
  return { fake, bootstrap, ran, lifecycle, listing: run }
}

test('a run of the cmod program while the cmod plugin downloads it waits for the download, so the plugin never runs an older program', async () => {
  const { fake, bootstrap, ran, lifecycle, listing } = await downloadingCmod()
  expect([lifecycle.phase, ran]).toEqual(['active', []])

  bootstrap.exit(0)
  await fake.settle()

  expect(await listing).toBe('listed')
  expect(ran).toEqual(['list'])
  expect(lifecycle.toasts.filter((toast) => toast.type !== 'success')).toEqual([])
})

test('a failed download of the cmod program fails each run with the bootstrap error, and leaves the cmod plugin answering', async () => {
  const { fake, bootstrap, ran, lifecycle, listing } = await downloadingCmod()

  bootstrap.printError('cmod bootstrap: could not fetch SHA256SUMS')
  bootstrap.exit(1)
  await fake.settle()

  expect(await listing.catch(messageOf)).toBe('bootstrap exited 1: cmod bootstrap: could not fetch SHA256SUMS')
  expect(ran).toEqual([])
  expect(lifecycle.phase).toBe('active')
  expect(lifecycle.toasts.filter((toast) => toast.type === 'error')).toEqual(failed('bootstrap exited 1: cmod bootstrap: could not fetch SHA256SUMS'))
})

test('a draw the cmod plugin asks of a mod that is installing reports nothing, and draws once the mod is active', async () => {
  const cmod = cmodSidebar('demo')
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const step = controlledStream()
  fake.fakes.process.spawn = () => step.stream
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: (mod) => void mod.views.add({ id: 'trash', title: 'Trash', render: () => Text({ children: 'The trash is empty' }) }) }))
  await cmod.load(lifecycle, fake, pending)

  const during = textOf(await cmod.shown('trash'))
  step.print('done demo 0.2.0')
  step.exit(0)
  await fake.settle()

  expect(during).toBe('Drawing…')
  expect(textOf(await cmod.shown('trash'))).toBe('The trash is empty')
  expect(cmod.refusals).toEqual([])
  expect(lifecycle.toasts.filter((toast) => toast.type === 'error')).toEqual([])
})

test('a widget band render while a mod installs answers at once, and draws the mod widget once the mod is active', async () => {
  const cmod = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  Object.assign(cmod.fakes.fs, fakeFiles({}))
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const step = controlledStream()
  fake.fakes.process.spawn = () => step.stream
  fake.fakes.clock.after = (ms, fire) => {
    if (ms === 0) void Promise.resolve().then(fire)
    return { cancel: () => undefined }
  }
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: (mod) => void mod.widgets.add({ id: 'count', title: 'Trash count', areas: [BelowPrompt], render: () => Text({ children: '3 in the trash' }) }) }))
  cmod.fakes.cmod.call = async (call) => askedByCmod(lifecycle, call.to, call.method, call.input)
  const widgets = serveWidgets({ claude: cmod.claude, router: createRouter(), store: cmodStore, report: () => undefined, turnClosedBy: () => undefined, parts: drawnParts({ claude: cmod.claude, report: () => undefined, press: () => undefined }), markdownIn: () => undefined })
  fake.fakes.cmod.call = async (call) => (call.method === partMethods.changed ? (widgets.update('demo', call.input as PartsUpdate), { isHeld: false, stylers: [] }) : null)
  widgets.update('demo', { parts: { widgets: [{ id: 'count', title: 'Trash count', areas: [BelowPrompt] }], pages: [] } })
  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()
  await cmod.settle()
  const band = async () => (await widgets.draw(BelowPrompt, elements, { surface: 'terminal', columns: 80 })).map(textOf)
  let isAnswered = false

  const during = band().finally(() => (isAnswered = true))
  await fake.settle()
  await cmod.settle()

  expect(isAnswered).toBe(true)
  expect(await during).toEqual([])
  step.print('done demo 0.2.0')
  step.exit(0)
  await fake.settle()
  await cmod.settle()
  await band()
  await cmod.settle()
  expect(await band()).toEqual(['3 in the trash'])
})

test('a call to a mod that is still starting waits for it, then answers', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => ({ restore: () => ['a.ts'] }) }))
  const plugins: ((plugin: Plugin) => void)[] = []
  const starting = lifecycle.start(fake.claude, () => new Promise<Plugin>((resolve) => void plugins.push(resolve)))

  const answer = fire(lifecycle, 'cmod.call', { to: 'demo', method: 'restore', input: null }, { deny: 'demo is not installed. Install it in Plugins.' })
  await fake.settle()
  plugins.shift()?.({ ...pending, isInstalled: true })
  await starting

  expect(await answer).toEqual({ value: ['a.ts'] })
})

test("Claude's call to a mod's own tool that comes before the mod's session.start, as right after a reload, waits for the start, then answers", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      setup(mod) {
        engineOf(mod).router.add('tool.call', (e, next) => (e.tool === 'mcp__demo__restore' ? { result: 'restored' } : next(e)))
      },
    }),
  )
  const unanswered = async () => ({ result: 'demo registered the tool restore but no tool.call hook answered this call' }) as never

  const answer = lifecycle.route('tool.call', { tool: 'mcp__demo__restore', tool_use_id: 't1' }, unanswered)
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))

  expect(await answer).toEqual({ result: 'restored' } as never)
})

test("a mod whose start throws before it reaches Claude Code passes every waiting hook on at once, as a failed mod does, instead of holding it", async () => {
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup() {} }))
  const waiting = lifecycle.route('session.append', { type: 'user' } as never, async (e) => ({ passed: e }) as never)

  const started = await lifecycle.start({} as never, async () => ({ ...pending, isInstalled: true })).then(() => 'started', (error: unknown) => (error instanceof Error ? 'threw' : 'other'))

  expect({ started, answer: await waiting }).toEqual({ started: 'threw', answer: { passed: { type: 'user' } } as never })
})

test("a transcript row that comes before the mod's session.start, as during the cmod plugin's own restart, waits for the start, then reaches the mod's route", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      setup(mod) {
        engineOf(mod).router.add('session.append', (e, next) => next({ ...e, message: { ...e.message, content: [{ type: 'text', text: 'rewritten' }] } }))
      },
    }),
  )
  const row = { uuid: 'r1', door: 'command', origin: { kind: 'engine' }, message: { type: 'system', role: 'user', content: [{ type: 'text', text: 'Reloaded' }] } }

  const appended = lifecycle.route('session.append', row as never, async (e) => e as never)
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))

  expect(((await appended) as { readonly message: { readonly content: unknown } }).message.content).toEqual([{ type: 'text', text: 'rewritten' }])
})

test("a call that comes before the mod's session.start waits for the start, then answers", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => ({ restore: () => ['a.ts'] }) }))

  const answer = fire(lifecycle, 'cmod.call', { to: 'demo', method: 'restore', input: null }, { deny: 'demo is not installed. Install it in Plugins.' })
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))

  expect(await answer).toEqual({ value: ['a.ts'] })
})

test('a call to a mod whose install failed fails with the reason the install failed', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  fake.fakes.process.spawn = () => finished(['failed 1\tThe install step of demo exited 1: brew: command not found.'], 1)
  const lifecycle = createLifecycle(trackedMod().definition)

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()

  expect(await fire(lifecycle, 'cmod.call', { to: 'demo', method: 'restore', input: { path: 'a.ts' } }, { value: [] })).toEqual({
    deny: 'demo is not set up: The install step of demo exited 1: brew: command not found.',
  })
})

function askingForToken() {
  const fake = fakeClaude({ name: 'other', root })
  const lifecycle = createLifecycle(defineMod({ name: 'other', options: { githubToken: option.secret({ title: 'GitHub token', description: 'Reads your CI runs' }) }, setup() {} }))
  return { fake, lifecycle, start: () => void lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true })) }
}

async function redrawsOfStart(setup: (mod: Mod<object>) => void, files: Readonly<Record<string, string>> = {}) {
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(files))
  fake.store.set('cmod:announced', { version: '0.2.0' })
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup }))
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fake.settle()
  expect(lifecycle.phase).toBe('active')
  return fake.calls.filter(({ call }) => call === 'ui.invalidate').length
}

test('a mod that draws nothing in the conversation starts without a redraw, so a resumed history is not drawn again for it', async () => {
  expect(await redrawsOfStart(() => undefined)).toBe(0)
})

test('a mod that styles the conversation redraws it once when it starts', async () => {
  expect(await redrawsOfStart((mod) => void mod.styles.add({ kind: Heading, render: (_mod, { text }) => Text({ bold: true, children: text }) }))).toBe(1)
})

const withCommand = (mod: Mod<object>) => void mod.use(slashCommand({ name: 'greet', description: 'Says hello', reply: () => 'hello' }))

test('a mod with a command starts without a redraw in a session that keeps no drawn reply of it', async () => {
  expect(await redrawsOfStart(withCommand)).toBe(0)
})

test('a mod with a command redraws the conversation once when it starts in a session that keeps a drawn reply of it', async () => {
  const kept = { [sessionStatePath(`${pending.store}/data/demo`, 'test-session')]: JSON.stringify({ values: { commandReplies: { reply: { type: 'Text', children: ['hello'] } } } }) }
  expect(await redrawsOfStart(withCommand, kept)).toBe(1)
})

test('while the installer waits for the answer, its toast stays still, so no redraw takes a press away', async () => {
  const { fake, lifecycle, start } = askingForToken()
  const timers = repeatingTimers(fake)
  const redraws = () => fake.calls.filter(({ call }) => call === 'ui.invalidate').length

  start()
  await fake.settle()
  const shownRedraws = redraws()
  timers.fire()
  await fake.settle()

  expect(lifecycle.toasts).toEqual([{ type: 'info', message: 'Finish setting up', description: 'Enter one setting' }])
  expect(redraws()).toBe(shownRedraws)
})

test("a question Claude Code holds back in a narrow terminal opens from its toast's Continue button, and the toast leaves once answered", async () => {
  const { fake, lifecycle, start } = askingForToken()

  start()
  await fake.settle()
  const answer = findElement(await fire(lifecycle, 'ui.render', abovePrompt, prompt), 'Button', 'Continue')
  if (answer === undefined) throw new Error('The waiting toast has no Continue button.')
  await (answer['onPress'] as () => unknown)()
  await fake.settle()

  expect(installRequests(fake)).toEqual([installerOpen, { ...installerOpen, isAsked: true }])
  await pressInInstaller(lifecycle, 'not-now', 'other')
  await fake.settle()
  expect(findElement(await fire(lifecycle, 'ui.render', abovePrompt, prompt), 'Button', 'Continue')).toBeUndefined()
})

test('a mod with install steps runs cmod setup once, asks nothing, and starts when it is done', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const spawned: ProcessSpawnRequest[] = []
  installCmod(fake)
  fake.fakes.process.spawn = (request) => {
    spawned.push(request)
    return finished(['done demo 0.2.0'], 0)
  }
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, given({ ...pending, steps: { install: './setup/install.sh', permissions: ['network:api.github.com', 'prompt'] } }))
  await fake.settle()

  expect(spawned.map((request) => request.argv)).toEqual([[cmodProgram, 'setup', root, '--events']])
  expect(installRequests(fake)).toEqual([])
  await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})
  expect(runs).toEqual(['setup', 'PostToolBatch'])
})

test('each hotkey of a mod is a command that runs at once', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const definition = defineMod({ name: 'demo', hotkeys: { cycle: { title: 'Switch mode', default: 'shift+tab' } }, setup: () => undefined })

  const lifecycle = createLifecycle(definition)
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true, steps: { hotkeys: { cycle: { title: 'Switch mode', default: 'shift+tab' } } } }))
  await fake.settle()

  expect(fake.shown.commands).toEqual(['demo--cycle'])
})

test('a failed install draws the sentence cmod setup wrote and its fix, and setup never runs', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  fake.fakes.process.spawn = () => finished(['progress 1 4 Checking Homebrew', 'failed 1\tThe install step of demo exited 1: brew: command not found.'], 1)
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()
  await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})

  expect(runs).toEqual([])
  expect(lifecycle.toasts).toEqual([
    { type: 'error', message: 'The install step of demo exited 1: brew: command not found.' },
  ])
})

test('Retry on a failed install runs cmod setup again, and a done setup activates the mod', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const outcomes = [['failed 1\tdisk full'], ['done demo 0.2.0']]
  fake.fakes.process.spawn = () => finished(outcomes.shift() ?? [], 0)
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)
  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()
  const retry = findElement(await fire(lifecycle, 'ui.render', abovePrompt, prompt), 'Button', 'Retry')
  if (retry === undefined) throw new Error('The failed install draws no Retry button.')

  await (retry['onPress'] as () => void)()
  await fake.settle()
  await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})

  expect(lifecycle.failure).toBeUndefined()
  expect(lifecycle.phase).toBe('active')
  expect(runs).toEqual(['setup', 'PostToolBatch'])
})

test('Retry keeps the failure toast in place, with its progress where its buttons were, until the try ends', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const second = controlledStream()
  const streams = [finished(['failed 1\tdisk full'], 1), second.stream]
  fake.fakes.process.spawn = () => streams.shift() ?? finished([], 0)
  const lifecycle = createLifecycle(trackedMod().definition)
  const rows = async () => rowsOf(await fire(lifecycle, 'ui.render', abovePrompt, prompt), 100).map((row) => row.trimEnd())
  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()
  const failed = await rows()
  const retry = findElement(await fire(lifecycle, 'ui.render', abovePrompt, prompt), 'Button', 'Retry')
  if (retry === undefined) throw new Error('The failed install draws no Retry button.')

  void (retry['onPress'] as () => unknown)()
  await fake.settle()
  second.print('progress 1 4 Building trace')
  await fake.settle()
  const trying = await rows()
  second.print('failed 1\tdisk full')
  second.exit(1)
  await fake.settle()

  expect(trying.length).toBe(failed.length)
  expect(trying[1]?.slice(1)).toBe(failed[1]?.slice(1))
  expect(trying.at(-1)).toMatch(/Trying again: .* Building trace/)
  expect(await rows()).toEqual(failed)
})

test('Retry on a failure with a description shows its progress in the description, and keeps its buttons', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  fake.fakes.clock.after = () => ({ cancel: () => undefined })
  const second = controlledStream()
  const streams = [finished(['failed 1\tdisk full', 'retries later'], 1), second.stream]
  fake.fakes.process.spawn = () => streams.shift() ?? finished([], 0)
  const lifecycle = createLifecycle(trackedMod().definition)
  const rows = async () => rowsOf(await fire(lifecycle, 'ui.render', abovePrompt, prompt), 100).map((row) => row.trimEnd())
  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()
  const failed = await rows()
  const retry = findElement(await fire(lifecycle, 'ui.render', abovePrompt, prompt), 'Button', 'Retry')
  if (retry === undefined) throw new Error('The failed install draws no Retry button.')

  void (retry['onPress'] as () => unknown)()
  await fake.settle()
  const trying = await rows()
  second.exit(0)
  await fake.settle()

  expect(failed.slice(2)).toEqual([`${' '.repeat(21)}Trying again in 2 s.`, `${' '.repeat(21)}Report  Retry  09:05`])
  expect(trying.slice(2)).toEqual([`${' '.repeat(21)}Trying again: Installing`, `${' '.repeat(21)}Report  Retry  09:05`])
  expect(trying[1]?.slice(1)).toBe(failed[1]?.slice(1))
})

test("every failure toast in a stack keeps its ✕ at the band's right edge and its buttons at one column, whatever its text, mod, and other buttons, so a person can close the stack with presses in one spot", () => {
  const fake = fakeClaude({ name: 'failer', root })
  const failer = createToaster(fake.claude, 'failer', () => '0.1.0')
  const nightly = createToaster(fake.claude, 'nightly-reports', () => '0.1.0')
  nightly.fail({ id: 'setup', message: 'its setup function threw: could not reach the build server', retry: () => undefined, isCritical: true })
  nightly.fail({ id: 'token', message: 'The Token hotkey failed', error: new Error(`failer has no GitHub token. ${secretFix}`), isCritical: true })
  failer.fail({ id: 'quick', message: 'The Quick hotkey failed', error: new Error('disk full'), isCritical: true })
  failer.fail({ id: 'long', message: `The Long hotkey failed, because ${'the index is locked by another process '.repeat(4)}`, isCritical: true })
  failer.fail({ id: 'plugins', message: 'The Dependency hotkey failed', error: new Error(`failer needs the other mod. ${installFix}`), isCritical: true })
  const band = { hasSurvey: false, isWorking: false, maxRows: 40, bodyColumns: 100 } as RenderPropsOf['AbovePrompt']
  const prompt = Text({ children: '>' })

  const rows = rowsOf(nightly.draw(failer.draw(prompt, elements, band, 'band'), elements, band, 'band'), 120).map((row) => row.trimEnd())
  const buttons = rows.filter((row) => row.includes('Report'))
  const closes = rows.filter((row) => row.endsWith('✕'))

  expect(buttons).toEqual(['Report  09:05', 'Report  09:05', 'Report  Plugins  09:05', 'Report  Retry  09:05', 'Report  Open /config  09:05'].map((row) => `${' '.repeat(21)}${row}`))
  expect(closes.map((row) => row.length)).toEqual([100, 100, 100, 100, 100])
  expect(rows.every((row) => row.length <= 100)).toBe(true)
})

test('a mod name longer than the name column shows whole, and pushes only its own toast text to the right', () => {
  const fake = fakeClaude({ name: 'a-mod-with-a-long-name', root })
  const nightly = createToaster(fake.claude, 'a-mod-with-a-long-name', () => '0.1.0')
  nightly.fail({ id: 'quick', message: 'The Quick hotkey failed', isCritical: true })
  const band = { hasSurvey: false, isWorking: false, maxRows: 40, bodyColumns: 100 } as RenderPropsOf['AbovePrompt']

  const rows = rowsOf(nightly.draw(Text({ children: '>' }), elements, band, 'band'), 100).map((row) => row.trimEnd())

  expect(rows.slice(1)).toEqual([`✗  a-mod-with-a-long-name  The Quick hotkey failed${' '.repeat(49)}✕`, `${' '.repeat(27)}Report  09:05`])
})

test("an update shows no toast of the mod's own, because the cmod plugin's toast names the new version", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  fake.fakes.cmod.call = async () => null
  fake.store.set('cmod:announced', { version: '0.1.0', added: [] })
  const lifecycle = createLifecycle(trackedMod().definition)
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fake.settle()

  expect(lifecycle.toasts).toEqual([])
})

const commandFrom = (isHeld: boolean) => async () => {
  const fake = fakeClaude({ name: 'other', root })
  fake.fakes.cmod.call = async () => ({ isHeld })
  const lifecycle = createLifecycle(
    defineMod({
      name: 'other',
      setup(mod) {
        const page = mod.pages.add({ id: 'runs', title: 'Runs', render: () => Text({ children: 'last run passed' }) })
        mod.use(slashCommand({ name: 'runs', description: 'Show the runs', reply: () => page.open() }))
      },
    }),
  )
  await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  await fake.settle()
  const passedOn: string[] = []
  const answer = await lifecycle.route('command.run', { command: 'runs', args: '', origin: { kind: 'composer' } } as never, async (e) => (passedOn.push((e as Args<'command.run'>).command), { text: 'Claude Code ran it' }))
  return { answer, passedOn }
}

test('a command whose page request the cmod plugin did not hold passes the command on to the cmod plugin, and keeps its own answer', async () => {
  const { answer, passedOn } = await commandFrom(false)()

  expect(passedOn).toEqual(['runs'])
  expect(answer).toEqual({})
})

test('a command whose page request the cmod plugin held answers without passing the command on', async () => {
  const { answer, passedOn } = await commandFrom(true)()

  expect(passedOn).toEqual([])
  expect(answer).toEqual({})
})

test("a press whose handler drops page.open's promise ends only once the cmod plugin heard the page request, so a cmod plugin earlier in the chain opens the page in the person's frame", async () => {
  const fake = fakeClaude({ name: 'other', root })
  const heard: unknown[] = []
  let answer: () => void = () => undefined
  fake.fakes.cmod.call = async (call) => {
    const update = call.input as PartsUpdate
    if (update.isAsked !== true) return null
    heard.push(update)
    return new Promise((resolve) => (answer = () => resolve({ isHeld: true })))
  }
  let page: ReturnType<Mod['pages']['add']> | undefined
  const lifecycle = createLifecycle(defineMod({ name: 'other', setup: (mod) => void (page = mod.pages.add({ id: 'runs', title: 'Runs', render: () => Text({ children: 'last run passed' }) })) }))
  await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  await fake.settle()
  let isPressed = false

  const pressed = lifecycle.route('ui.press', { plugin: 'other', element: 'runs', component: 'Pane', requestId: 'runs', surface: 'terminal' } as never, async (e) => (void page?.open(), { element: e.element })).then(() => (isPressed = true))
  await fake.settle()

  expect(heard).toEqual([{ requests: [{ open: 'runs' }], isAsked: true }])
  expect(isPressed).toBe(false)
  answer()
  await pressed
  expect(isPressed).toBe(true)
})

test('the cmod plugin opens a page a mod before it in the chain asked for, and ends the command there', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const router = createRouter()
  const opened: unknown[] = []
  const served = serveParts({ claude: fake.claude, router, report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: () => undefined })
  served.apply(async (mod, requests) => (opened.push({ mod, requests }), { isPlaced: true }))

  const isHeld = served.update('other', { requests: [{ open: 'runs' }], isAsked: true })
  const passedOn: string[] = []
  const answer = await router.dispatch('command.run', { command: 'runs', args: '', origin: { kind: 'composer' } } as never, async (e) => (passedOn.push((e as Args<'command.run'>).command), { text: 'Claude Code ran it' }))

  expect(isHeld).toBe(false)
  expect(opened).toEqual([{ mod: 'other', requests: [{ open: 'runs' }] }])
  expect(passedOn).toEqual([])
  expect(answer).toEqual({})
})

test('the cmod plugin redraws only the parts a mod names as changed or opens, and every part for a released core that says redraw', () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const updated: unknown[] = []
  const told: unknown[] = []
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: (_mod, update) => void updated.push(update) }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: (event, payload) => void (event === 'Redraw' && told.push(payload)) })
  served.update('demo', { parts: { widgets: [{ id: 'branch', title: 'Branch', areas: ['belowPrompt'] }], pages: [{ id: 'runs', title: 'Runs', place: 'sidebar' }, { id: 'logs', title: 'Logs' }] } })
  updated.length = 0

  served.update('demo', { redraw: true, changed: ['runs'] })
  served.update('demo', { requests: [{ open: 'logs' }] })
  served.update('demo', { redraw: true })

  expect(updated).toEqual([{ changed: ['runs'] }, { changed: ['logs'] }, { redraw: true }])
  expect(told).toEqual([
    { mod: 'demo', id: 'runs' },
    { mod: 'demo', id: 'branch' },
    { mod: 'demo', id: 'runs' },
    { mod: 'demo', id: 'logs' },
  ])
})

test("the cmod plugin's parts tell which interfaces a mod's session code starts or stops providing, and nothing for parts that provide the same", () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const told: (readonly string[])[] = []
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: () => undefined, tellProviders: (names) => void told.push(names) })

  served.update('rulebook', { parts: { widgets: [], pages: [], provides: ['rulebook/Rules'] } })
  served.update('rulebook', { parts: { widgets: [], pages: [], provides: ['rulebook/Rules'] } })
  served.update('rulebook', { parts: { widgets: [], pages: [], provides: ['rulebook/Checks'] } })

  expect(told).toEqual([['rulebook/Rules'], ['rulebook/Rules', 'rulebook/Checks']])
  expect(served.providers('rulebook/Checks')).toEqual(['rulebook'])
})

test('a session an app shows tells isShown, with no part listed, and tells it no longer once the app stops showing it', () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const told: (readonly [string, unknown])[] = []
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: (event, payload) => void told.push([event, payload]) })
  const shown = served.ui['shown'] as (session: string, listed: readonly unknown[], isHosted: boolean, isShown: boolean) => unknown

  shown('s1', [], false, true)
  const whileShown = served.isShown()
  shown('s1', [], false, false)

  expect([whileShown, served.isShown()]).toEqual([true, false])
})

test('the cmod plugin tells each mod it lists whether the session is active: not while nobody can see it, and for 30 s after it comes on the screen or a press', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const timers: { ms: number; fire: () => void; isCancelled: boolean }[] = []
  fake.fakes.clock.after = (ms, fire) => {
    const timer = { ms, fire, isCancelled: false }
    timers.push(timer)
    return { cancel: () => void (timer.isCancelled = true) }
  }
  const paces: boolean[] = []
  const told: boolean[] = []
  const seenTold: boolean[] = []
  fake.fakes.cmod.call = async (call) => {
    if (call.method === partMethods.shown) {
      told.push((call.input as { readonly isActive: boolean }).isActive)
      seenTold.push((call.input as { readonly isVisible: boolean }).isVisible)
    }
    return null
  }
  const parts = drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined })
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts, tellPace: (pace) => void paces.push(pace.isActive), tellStylers: () => undefined, tellUi: () => undefined })
  const shown = served.ui['shown'] as (session: string, listed: readonly unknown[], isHosted: boolean, isShown: boolean, canSee: boolean) => unknown
  const pass = () => {
    for (const timer of timers.filter((each) => each.ms === 30_000 && !each.isCancelled)) timer.fire()
  }
  served.update('demo', { parts: { widgets: [], pages: [] } })

  shown('s1', [], false, false, false)
  const unseen = [...told]
  shown('s1', [], false, false, true)
  const seen = [...told]
  pass()
  const resting = [...told]
  shown('s1', [], false, false, false)
  shown('s1', [], false, false, true)

  expect(unseen).toEqual([false])
  expect(seen).toEqual([false, true])
  expect(resting).toEqual([false, true, false])
  expect(told).toEqual([false, true, false, false, true])
  expect(seenTold).toEqual([false, true, true, false, true])
  shown('s1', [], false, false, false)
  const whenRest = told.length
  served.update('later', { parts: { widgets: [], pages: [] } })
  expect([whenRest, told.length, told.at(-1)]).toEqual([6, 7, false])
  expect(paces.at(-1)).toBe(false)
  expect(paces).toContain(true)
})

test('a request of a mod to open a page counts as activity, so a session at rest is told it is active when the page opens, whoever asked for it', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const timers: { ms: number; fire: () => void; isCancelled: boolean }[] = []
  fake.fakes.clock.after = (ms, fire) => {
    const timer = { ms, fire, isCancelled: false }
    timers.push(timer)
    return { cancel: () => void (timer.isCancelled = true) }
  }
  const told: boolean[] = []
  fake.fakes.cmod.call = async (call) => {
    if (call.method === partMethods.shown) told.push((call.input as { readonly isActive: boolean }).isActive)
    return null
  }
  const parts = drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined })
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts, tellStylers: () => undefined, tellUi: () => undefined })
  served.update('demo', { parts: { widgets: [], pages: [{ id: 'runs', title: 'Runs', place: 'sidebar' }] } })
  for (const timer of timers.filter((each) => each.ms === 30_000 && !each.isCancelled)) timer.fire()
  const resting = told.at(-1)

  served.update('demo', { requests: [{ open: 'runs' }] })

  expect([resting, told.at(-1)]).toEqual([false, true])
})

test('while an app hosts the session, the cmod plugin leaves to it only the parts it names, and shows every other one itself', () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: () => undefined })
  const shown = served.ui['shown'] as (session: string, listed: readonly unknown[], isHosted: boolean, isShown: boolean, canSee: boolean, hosted?: readonly unknown[]) => unknown
  served.update('cmod', { parts: { widgets: [], pages: [{ id: 'history', title: 'History', place: 'sidebar' }, { id: 'settings', title: 'Settings', place: 'sidebar' }] } })
  const unhosted = [served.isDrawnByHost('cmod', 'settings'), served.revealed('cmod', 'history')]

  shown('s1', [], true, true, true, [{ mod: 'cmod', id: 'settings' }])
  const named = [served.isDrawnByHost('cmod', 'settings'), served.isDrawnByHost('cmod', 'history'), served.revealed('cmod', 'settings'), served.revealed('cmod', 'history')]
  shown('s1', [], true, true, true)

  expect([unhosted, named, served.isDrawnByHost('cmod', 'history')]).toEqual([[false, false], [true, false, true, false], true])
})

test('while an app hosts the session, an open the person asked for tells Open with isAsked, a Settings request tells Open of the Settings view, and the cmod plugin reveals its own views in the app', () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const told: (readonly [string, unknown])[] = []
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: (event, payload) => void told.push([event, payload]) })
  const shown = served.ui['shown'] as (session: string, listed: readonly unknown[], isHosted: boolean) => unknown
  served.update('cmod', { parts: { widgets: [], pages: [{ id: 'history', title: 'History', place: 'sidebar' }, { id: 'settings', title: 'Settings', place: 'sidebar' }] } })
  served.update('demo', { parts: { widgets: [], pages: [{ id: 'runs', title: 'Runs', place: 'sidebar' }, { id: 'rules', title: 'Rules', place: 'settings' }] } })
  const isRevealedUnhosted = served.revealed('cmod', 'history')
  told.length = 0

  shown('test-session', [], true)
  served.update('demo', { requests: [{ open: 'runs' }], isAsked: true })
  served.update('demo', { requests: [{ open: 'runs' }] })
  served.update('demo', { requests: [{ open: 'rules' }], isAsked: true })
  const isRevealed = served.revealed('cmod', 'history')

  expect([isRevealedUnhosted, isRevealed, served.isDrawnByHost('cmod', 'history')]).toEqual([false, true, true])
  expect(told.filter(([event]) => event === 'Open')).toEqual([
    ['Open', { mod: 'demo', id: 'runs', isAsked: true }],
    ['Open', { mod: 'demo', id: 'runs' }],
    ['Open', { mod: 'cmod', id: 'settings', isAsked: true }],
    ['Open', { mod: 'cmod', id: 'history', isAsked: true }],
  ])
})

test("a press waits for the mod it pressed, never for a slower mod an earlier press is still waiting on, because Claude Code's clock runs through that wait", async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  let answerSlow: (value: unknown) => void = () => undefined
  fake.fakes.cmod.call = async (call) => (call.to === 'demo' ? new Promise((resolve) => (answerSlow = resolve)) : null)
  const router = createRouter()
  const served = serveParts({ claude: fake.claude, router, report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: () => undefined })
  const pressIn = (mod: string) => router.dispatch('ui.press', { requestId: 'sidebar', key: 'k' } as never, async () => (served.press(mod, { handler: 1 } as never), { element: null } as never))
  const first = pressIn('demo')
  let isSecondDone = false

  await pressIn('other').then(() => (isSecondDone = true))
  answerSlow(null)
  await first

  expect(isSecondDone).toBe(true)
})

test('a mod that adds or drops a markdown style makes the cmod plugin tell every mod which mods style markdown', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const told: unknown[] = []
  fake.fakes.cmod.call = async (call) => (told.push({ to: call.to, method: call.method, input: call.input }), null)
  const ownStylers: unknown[] = []
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: (stylers) => void ownStylers.push(stylers), tellUi: () => undefined })
  served.update('other', { parts: { widgets: [], pages: [] } })
  served.update('cmod', { parts: { widgets: [], pages: [] } })

  served.update('third', { parts: { widgets: [], pages: [], provides: ['cmod/Style'] } })
  served.update('third', { parts: { widgets: [], pages: [], provides: ['cmod/Style'] } })
  served.update('third', { parts: { widgets: [], pages: [] } })
  served.update('other', { parts: { widgets: [], pages: [] } })

  expect(served.stylers()).toEqual([])
  expect(ownStylers).toEqual([['third'], ['third'], []])
  expect(told.filter((call) => (call as { to: string }).to === 'other')).toEqual([
    { to: 'other', method: partMethods.stylers, input: ['third'] },
    { to: 'other', method: partMethods.stylers, input: ['third'] },
    { to: 'other', method: partMethods.stylers, input: [] },
  ])
  expect(told.filter((call) => (call as { to: string }).to === 'cmod')).toEqual([])
})

test('a styling mod that tells its parts hears the stylers in its answer and gets no call back inside its own call, which Claude Code skips as unanswered', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const told: string[] = []
  let caller: string | undefined
  fake.fakes.cmod.call = async ({ to }) => {
    if (to === caller) return Promise.reject(new Error(`${to} did not answer in time, so Claude Code went on without it.`))
    told.push(to)
    return null
  }
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: () => undefined })
  served.update('other', { parts: { widgets: [], pages: [] } })

  caller = 'inbox'
  served.update('inbox', { parts: { widgets: [], pages: [], provides: ['cmod/Style'] } })
  caller = undefined
  await fake.settle()

  expect({ told, warned: fake.shown.debug, stylers: served.stylers() }).toEqual({ told: ['other'], warned: [], stylers: ['inbox'] })
})

test('a mod still installing misses its page list and which mods style markdown with no warning, because the parts it tells at its start hear the stylers back', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  fake.fakes.cmod.call = async ({ to }) => Promise.reject(new Error(`${to} is installing. Try again when it's ready.`))
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: () => undefined })
  served.update('other', { parts: { widgets: [], pages: [] } })

  served.element('demo', 'items', null, 60, true, 'terminal')
  served.update('third', { parts: { widgets: [], pages: [], provides: ['cmod/Style'] } })
  await fake.settle()

  expect(fake.shown.debug).toEqual([])
  expect(served.stylers()).toEqual(['third'])
})

test("the cmod plugin names each interface's providers in the order they listed, and counts a mod an older core runs, which says stylesMarkdown, as a cmod/Style provider", async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  fake.fakes.cmod.call = async () => null
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: () => undefined })

  served.update('older', { parts: { widgets: [], pages: [], stylesMarkdown: true } as never })
  served.update('terminal', { parts: { widgets: [], pages: [], provides: ['demo/Terminal', 'cmod/Style'] } })
  served.update('other', { parts: { widgets: [], pages: [], provides: ['demo/Terminal'] } })
  served.update('terminal', { parts: { widgets: [], pages: [], provides: ['cmod/Style'] } })

  expect([served.stylers(), served.providers('demo/Terminal'), served.providers('demo/None')]).toEqual([['older', 'terminal'], ['other'], []])
})

test('a press the mod refuses makes the page draw again, so its next buttons work, and the person hears of it', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const asked: string[] = []
  fake.fakes.cmod.call = async (call) => {
    asked.push(call.method)
    if (call.method === partMethods.press) throw new Error('other: that button drew before the last redraw. Press the one it shows now.')
    return call.method === partMethods.draw ? { draw: asked.length, tree: { $cmodElement: 'Button', props: { key: 'go', label: 'Go', onPress: { $cmodHandler: 0 } } } } : null
  }
  const told: string[] = []
  const parts = drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined })
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: (mod, error) => void told.push(`${mod}: ${messageOf(error)}`), widgets: { update: () => undefined }, parts, tellStylers: () => undefined, tellUi: () => undefined })
  const draw = async () => {
    served.element('other', 'runs', { run: 7 }, 80, false, 'terminal')
    await fake.settle()
    return served.element('other', 'runs', { run: 7 }, 80, false, 'terminal')
  }

  await draw()
  void served.press('other', { draw: 2, handler: 0, args: [] })
  await fake.settle()
  await draw()

  expect(asked.filter((method) => method === partMethods.draw || method === partMethods.press)).toEqual([partMethods.draw, partMethods.press, partMethods.draw])
  expect(told).toEqual(['other: other: that button drew before the last redraw. Press the one it shows now.'])
})

test('a page keeps its drawing while its mod draws it for a focused pane or a new width, so Claude Code never clamps the scrolled window to a one-line placeholder', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  fake.fakes.cmod.call = async (call) => {
    if (call.method !== partMethods.draw) return null
    const { columns, isFocused } = call.input as { readonly columns: number; readonly isFocused: boolean }
    return { draw: 1, tree: { $cmodElement: 'Text', props: { children: `runs at ${columns}${isFocused ? ', focused' : ''}` } } }
  }
  const served = serveParts({ claude: fake.claude, router: createRouter(), report: () => undefined, tellRefusedPress: () => undefined, widgets: { update: () => undefined }, parts: drawnParts({ claude: fake.claude, report: () => undefined, press: () => undefined }), tellStylers: () => undefined, tellUi: () => undefined })
  const shown = async (columns: number, isFocused: boolean, params: unknown = { run: 7 }) => {
    const drawn = drawWith(elements, () => served.element('other', 'runs', params, columns, isFocused, 'terminal'))
    await fake.settle()
    return drawn === undefined ? 'Drawing Runs…' : textOf(drawn)
  }

  await shown(80, false)

  expect([await shown(80, false), await shown(80, true), await shown(80, true), await shown(60, true), await shown(60, true), await shown(60, true, { run: 8 })]).toEqual([
    'runs at 80',
    'runs at 80',
    'runs at 80, focused',
    'runs at 80, focused',
    'runs at 60, focused',
    'Drawing Runs…',
  ])
})

test('a press on a button from an older drawing tells the person nothing ran, a press the mod refuses for another reason shows its failure at once, and either draws the page again', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const refusals: Readonly<Record<string, string>> = { 'other': 'other: that button drew before the last redraw. Press the one it shows now.', deploys: 'deploys: the deploy key is missing' }
  const drawn: string[] = []
  fake.fakes.cmod.call = async (call) => {
    if (call.method === partMethods.draw) drawn.push(call.to)
    return calledAnswer('cmod', call.method === partMethods.press ? { deny: refusals[call.to] ?? 'unknown mod' } : { value: call.method === partMethods.draw ? { draw: 1, tree: null } : null })
  }
  let cmod: Mod | undefined
  const lifecycle = createLifecycle(
    defineMod({
      name: 'cmod',
      setup(mod) {
        cmod = mod
        return { 'cmod:failed': () => ({ showsToast: false }) }
      },
    }),
    undefined,
    {},
    true,
    serveCmodPlugin,
  )
  await lifecycle.start(fake.claude, given({ ...pending, name: 'cmod', isInstalled: true }))
  await fake.settle()
  const served = engineOf(cmod as Mod).parts
  const pressAndDraw = async (mod: string) => {
    served?.element(mod, 'runs', null, 60, true, 'terminal')
    await fake.settle()
    void served?.press(mod, { draw: 1, handler: 0, args: [] })
    await fake.settle()
    served?.element(mod, 'runs', null, 60, true, 'terminal')
    await fake.settle()
  }

  await pressAndDraw('other')
  await pressAndDraw('deploys')

  expect(drawn).toEqual(['other', 'other', 'deploys', 'deploys'])
  expect(lifecycle.toasts.filter((toast) => toast.type !== 'success')).toEqual([
    { type: 'warning', message: 'The other button was from an older drawing, so nothing ran', description: 'Press the button it shows now.' },
    { type: 'error', message: 'deploys did not take the press', description: 'deploys: the deploy key is missing' },
  ])
})

test('after a mod restarts with its install question open, Not now on the shown install tab answers on the first press', async () => {
  const cmod = cmodSidebar('other')
  const fake = fakeClaude({ name: 'other', root })
  const signingIn = () => createLifecycle(defineMod({ name: 'other', installer: [{ id: 'sign-in', title: 'Sign in to GitHub', render: () => Text({ children: 'Press s to sign in.' }), isDone: () => false }], setup() {} }))
  const installed = { ...pending, name: 'other', isInstalled: true }
  await cmod.load(signingIn(), fake, installed)
  await cmod.shown(installView)
  const restarted = signingIn()

  await cmod.load(restarted, fake, installed)
  await cmod.press(installView, 'Not now')
  await fake.settle()

  expect(cmod.refusals).toEqual([])
  expect(restarted.toasts).toContainEqual({ type: 'warning', message: 'Needs one more step', description: 'Starting with Sign in to GitHub.' })
})

test("after a mod restarts, a press on its view in the Sidebar runs the restarted module's handler", async () => {
  const cmod = cmodSidebar('demo')
  const fake = fakeClaude({ name: 'demo', root })
  const ranIn: string[] = []
  const withRuns = (module: string) => defineMod({ name: 'demo', setup: (mod) => void mod.views.add({ id: 'runs', title: 'Runs', render: () => Button({ key: 'rerun', label: 'Run again', onPress: () => void ranIn.push(module) }) }) })
  const installed = { ...pending, isInstalled: true }
  await cmod.load(createLifecycle(withRuns('first')), fake, installed)
  await cmod.shown('runs')

  await cmod.load(createLifecycle(withRuns('restarted')), fake, installed)
  await cmod.press('runs', 'Run again')

  expect(cmod.refusals).toEqual([])
  expect(ranIn).toEqual(['restarted'])
})

test("a page whose render throws after a state change shows its error, never the last drawing's buttons", async () => {
  const cmod = cmodSidebar('demo')
  const fake = fakeClaude({ name: 'demo', root })
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      state: { session: { item: 'deploy.log' } },
      setup: (mod) =>
        void mod.pages.add({
          id: 'trash',
          title: 'Trash',
          render: (drawn) => {
            const { item } = drawn.state.session
            if (item === '') throw new Error('the trash lost its item')
            return Button({ key: 'restore', label: `Restore ${item}`, onPress: () => undefined })
          },
        }),
    }),
  )
  await cmod.load(lifecycle, fake, { ...pending, isInstalled: true })
  const before = textOf(await cmod.shown('trash'))

  ;(lifecycle.mod as Mod<{ session: { item: string } }>).state.session.item = ''
  await fake.settle()
  await cmod.shown('trash')
  const after = await cmod.shown('trash')

  expect(before).toBe('[ Restore deploy.log ]')
  expect([textOf(after), findElement(after, 'Button', 'Restore deploy.log')]).toEqual(['The Trash page could not draw: the trash lost its item', undefined])
})

test("a restarted module refuses a press on a draw number an earlier module of the mod drew, instead of running another drawing's button", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const ranIn: string[] = []
  const withPages = (module: string) =>
    defineMod({
      name: 'demo',
      setup(mod) {
        for (const id of ['runs', 'logs']) void mod.views.add({ id, title: id, render: () => Button({ key: id, label: id, onPress: () => void ranIn.push(`${module} ${id}`) }) })
      },
    })
  const draw = async (lifecycle: Lifecycle<object>, page: string) => (await askedByCmod(lifecycle, 'demo', partMethods.draw, { page, params: null, columns: 60, isFocused: true, surface: 'terminal' })) as DrawnTree
  const installed = given({ ...pending, isInstalled: true })
  const first = createLifecycle(withPages('first'))
  await first.start(fake.claude, installed)
  const stale = await draw(first, 'runs')
  setSystemTime(new Date(2026, 9, 23, 9, 6))
  const restarted = createLifecycle(withPages('restarted'))
  await restarted.start(fake.claude, installed)
  await draw(restarted, 'logs')

  const pressed = askedByCmod(restarted, 'demo', partMethods.press, { draw: stale.draw, handler: 0, args: [] })

  await expect(pressed).rejects.toThrow('demo: that button drew before the last redraw. Press the one it shows now.')
  expect(ranIn).toEqual([])
})

test('a view opened in setup reaches the cmod plugin with the first list of parts, which says the mod just started', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const told: unknown[] = []
  fake.fakes.cmod.call = async (call) => (call.method === 'cmod:currentSession' ? null : void told.push(call))
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      async setup(mod) {
        await mod.views.add({ id: 'hello', title: 'Hello', render: () => Text({ children: 'Hi' }) }).open()
        mod.pages.add({ id: 'log', title: 'Log', render: () => Text({ children: 'No runs' }) })
      },
    }),
  )

  await lifecycle.start(fake.claude, given({ ...pending, name: 'demo', isInstalled: true }))
  await fake.settle()

  expect(told).toEqual([{ to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [{ id: 'hello', title: 'Hello', place: 'sidebar' }, { id: 'log', title: 'Log' }] }, requests: [{ open: 'hello' }], isStart: true } }, { to: 'cmod', method: 'cmod:startedProvided', input: { load: expect.any(String) } }])
})

function loggingFailures(fake: ReturnType<typeof fakeClaude>, answer: unknown): unknown[] {
  const logged: unknown[] = []
  fake.fakes.cmod.call = async (call) => {
    if (call.method !== 'cmod:failed') return null
    logged.push(call.input)
    return answer
  }
  return logged
}

test('a listener failure in an installed mod that is not linked goes to the Log, and shows no toast when cmod answers no toast', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
  const logged = loggingFailures(fake, { showsToast: false })
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => void sessions.current.onSessionStart(() => Promise.reject(new Error('the trash folder is missing'))) }))
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fake.settle()

  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  await fake.settle()

  expect(lifecycle.toasts).toEqual([])
  expect(logged).toEqual([
    {
      mod: 'demo',
      id: 'session:onSessionStart',
      message: 'The onSessionStart listener failed',
      details: expect.stringMatching(/^demo unknown \(.*\), @cmodjs\/core \d+\.\d+\.\d+, at \d{4}-\d\d-\d\dT[\d:.]+Z\nThe onSessionStart listener failed\nthe trash folder is missing\n\nError: the trash folder is missing/),
      at: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
      isCritical: false,
      root,
      level: 'error',
      version: expect.stringMatching(/^unknown \(/),
      core: expect.stringMatching(/^\d+\.\d+\.\d+$/),
    },
  ])
  expect(fake.shown.debug).toContain('demo: The onSessionStart listener failed: the trash folder is missing')
})

test("a warning cmod writes for a mod reaches the cmod plugin's Log as a warning with the mod's versions, and never shows a toast", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(manifestOnly))
  fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
  const logged = loggingFailures(fake, { showsToast: true })
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: (mod) => engineOf(mod).claude.ui.warn('pages:list:notes', 'cmod: notes did not list its pages') }))
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fake.settle()

  expect(lifecycle.toasts).toEqual([])
  expect(logged).toEqual([expect.objectContaining({ mod: 'demo', id: 'pages:list:notes', message: 'cmod: notes did not list its pages', level: 'warning', version: '0.2.0', core: expect.stringMatching(/^\d+\.\d+\.\d+$/), isCritical: false })])
  expect(fake.shown.debug).toContain('cmod: notes did not list its pages')
})

test('the same listener failure shows its toast as today when cmod refuses cmod:failed as a method it lacks', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
  fake.fakes.cmod.call = async (call) => calledAnswer('demo', { deny: `cmod has no method ${call.method}.` })
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => void sessions.current.onSessionStart(() => Promise.reject(new Error('the trash folder is missing'))) }))
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fake.settle()

  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  await fake.settle()

  expect(lifecycle.toasts).toEqual([{ type: 'error', message: 'The onSessionStart listener failed', description: 'the trash folder is missing' }])
  const band = await fire(lifecycle, 'ui.render', abovePrompt, prompt)
  expect(['Report', '✕'].map((label) => findElement(band, 'Button', label) !== undefined)).toEqual([true, true])
})

test("a failure the cmod plugin reports while its own setup still runs waits for its start and reaches its own Log", async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const logged: unknown[] = []
  let finishSetup: () => void = () => undefined
  const setupHeld = new Promise<void>((resolve) => (finishSetup = resolve))
  const lifecycle = createLifecycle(
    defineMod({
      name: 'cmod',
      async setup(mod) {
        engineOf(mod).report({ id: 'needs-cmod', message: 'Could not read the plugins' })
        await setupHeld
        return { 'cmod:failed': (input: unknown) => (logged.push(input), { showsToast: false }) }
      },
    }),
    undefined,
    {},
    true,
    serveCmodPlugin,
  )
  const started = lifecycle.start(fake.claude, given({ ...pending, name: 'cmod', isInstalled: true }))
  await fake.settle()
  finishSetup()
  await started
  await fake.settle()

  expect(logged).toEqual([expect.objectContaining({ mod: 'cmod', id: 'needs-cmod', message: 'Could not read the plugins' })])
  expect(lifecycle.toasts.filter(({ type }) => type === 'error')).toEqual([])
})

test('an answer to cmod:failed that is not an object with a true or false showsToast shows the toast', async () => {
  for (const answer of [null, {}, { showsToast: 'no' }]) {
    const fake = fakeClaude({ name: 'demo', root })
    fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
    loggingFailures(fake, answer)
    const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => void sessions.current.onSessionStart(() => Promise.reject(new Error('the trash folder is missing'))) }))
    await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
    await fake.settle()

    await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
    await fake.settle()

    expect(lifecycle.toasts).toEqual([{ type: 'error', message: 'The onSessionStart listener failed', description: 'the trash folder is missing' }])
  }
})

test('a failure cmod answers show for, as for a linked mod, shows its toast', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
  const logged = loggingFailures(fake, { showsToast: true })
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => void sessions.current.onSessionStart(() => Promise.reject(new Error('the trash folder is missing'))) }))
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fake.settle()

  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  await fake.settle()

  expect(logged).toHaveLength(1)
  expect(lifecycle.toasts).toEqual([{ type: 'error', message: 'The onSessionStart listener failed', description: 'the trash folder is missing' }])
})

test("mod.log with an error level sends the line to cmod's Log, which decides the toast, and with a warning level sends it to the Log alone", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(manifestOnly))
  fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
  const logged = loggingFailures(fake, { showsToast: true })
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.log('The rule no-tabs did not load, so demo skips it: bad pattern', { level: 'error' })
        mod.log('The Read call lists no files, so demo checks none', { level: 'warning' })
      },
    }),
  )
  await lifecycle.start(fake.claude, given({ ...pending, name: 'demo', isInstalled: true }))
  await fake.settle()

  expect(logged).toHaveLength(2)
  expect(logged).toContainEqual(expect.objectContaining({ mod: 'demo', message: 'demo: The Read call lists no files, so demo checks none', level: 'warning' }))
  expect(logged).toContainEqual(expect.objectContaining({ mod: 'demo', message: 'The rule no-tabs did not load, so demo skips it: bad pattern', level: 'error', isCritical: false }))
  expect(lifecycle.toasts).toEqual([{ type: 'error', message: 'The rule no-tabs did not load, so demo skips it: bad pattern' }])
})

test('a listener failure whose cause is a cmod.call cmod did not answer reaches the Log as a warning and shows no toast, because cmod reports its own stopped hook', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
  const logged = loggingFailures(fake, { showsToast: true })
  const refusals = ["cmod: it ran past the 10 s Claude Code gives a hook", "cmod did not answer in time, so Claude Code went on without it.", "cmod is installing. Try again when it's ready."]
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => refusals.forEach((refusal, index) => void sessions.current.onSessionStart(() => Promise.reject(new Error(refusal)), { timeoutMs: 1000 + index })) }))
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fake.settle()

  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  await fake.settle()

  expect(lifecycle.toasts).toEqual([])
  expect(logged.map((each) => [(each as { level: string }).level, (each as { message: string }).message])).toEqual(refusals.map((refusal) => ['warning', `demo: The onSessionStart listener failed: ${refusal}`]))
})

test('a cmod run that SIGTERM, SIGHUP, or SIGINT stopped from outside, as when its session ends, reaches the Log as a warning and shows no toast, and one a SIGKILL stopped stays an error', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
  const logged = loggingFailures(fake, { showsToast: true })
  const signals = ['SIGTERM', 'SIGHUP', 'SIGINT', 'SIGKILL']
  let runs = 0
  fake.fakes.process.spawn = () => {
    const stopped = controlledStream()
    stopped.stop(signals[runs++] ?? 'SIGKILL')
    return stopped.stream
  }
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      setup(mod) {
        for (const signal of signals) void runCmod(engineOf(mod).claude, ['list', '--json'], 'test-session').catch((error: unknown) => engineOf(mod).report({ id: `list:${signal}`, message: 'Could not list the plugins', error }))
      },
    }),
  )
  await lifecycle.start(fake.claude, given({ ...pending, name: 'demo', isInstalled: true }))
  await fake.settle()

  expect(logged.map((each) => [(each as { level: string }).level, (each as { id: string }).id])).toEqual([
    ['warning', 'list:SIGTERM'],
    ['warning', 'list:SIGHUP'],
    ['warning', 'list:SIGINT'],
    ['error', 'list:SIGKILL'],
  ])
  expect(lifecycle.toasts).toEqual([{ type: 'error', message: 'Could not list the plugins', description: 'cmod list --json was stopped by SIGKILL.' }])
})

test('a failure whose Log call cmod refuses while it installs shows no toast, and reaches the Log once cmod answers', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
  const logged: unknown[] = []
  let isInstalling = true
  fake.fakes.cmod.call = async (call) => {
    if (call.method !== 'cmod:failed') return null
    if (isInstalling) return calledAnswer('demo', { deny: "cmod is installing. Try again when it's ready." })
    logged.push(call.input)
    return { showsToast: false }
  }
  const later: { ms: number; fire: () => void }[] = []
  fake.fakes.clock.after = (ms, fire) => {
    if (ms === 0) void Promise.resolve().then(fire)
    else later.push({ ms, fire })
    return { cancel: () => undefined }
  }
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => void sessions.current.onSessionStart(() => Promise.reject(new Error('the trash folder is missing'))) }))
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fake.settle()

  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  await fake.settle()
  expect([lifecycle.toasts, logged]).toEqual([[], []])

  isInstalling = false
  for (const { fire: retry } of later.splice(0).filter(({ ms }) => ms === 10_000)) retry()
  await fake.settle()

  expect(lifecycle.toasts).toEqual([])
  expect(logged).toEqual([expect.objectContaining({ id: 'session:onSessionStart', message: 'The onSessionStart listener failed', level: 'error' })])
})

test('a mod loaded mid-session, which hears no SessionStart, runs its session-start listeners before the next prompt, once', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
  const starts: string[] = []
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => void sessions.current.onSessionStart((start) => void starts.push(start.source)) }))
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fake.settle()

  await fire(lifecycle, 'classic.UserPromptSubmit', { ...sessionStart('startup'), hook_event_name: 'UserPromptSubmit', prompt: 'hello' }, {})
  await fire(lifecycle, 'classic.UserPromptSubmit', { ...sessionStart('startup'), hook_event_name: 'UserPromptSubmit', prompt: 'again' }, {})
  await fake.settle()

  expect(starts).toEqual(['resume'])
})

test("a mod loaded mid-session, as /reload-plugins loads it, whose first prompt is a fork's starts on the session the process runs, at that session's next prompt", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  fake.store.set('cmod:announced', { version: '0.2.0', added: [] })
  const starts: string[] = []
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => void sessions.current.onSessionStart(() => void starts.push(sessions.current.id)) }))
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fake.settle()
  const own = SessionId.parse(await fake.claude.session.id())

  await fire(lifecycle, 'classic.UserPromptSubmit', { ...sessionStart('startup'), session_id: 'fork-session', hook_event_name: 'UserPromptSubmit', prompt: 'a side question' }, {})
  await fake.settle()
  const afterFork = [...starts]
  await fire(lifecycle, 'classic.UserPromptSubmit', { ...sessionStart('startup'), session_id: own, hook_event_name: 'UserPromptSubmit', prompt: 'hello' }, {})
  await fake.settle()

  expect([afterFork, starts, sessions.current.id]).toEqual([[], [own], own])
})

const recordFile = '/home/.local/share/cmod/records/demo.json'

function stoppedSession(firstOutcome: string, code: number) {
  const fake = fakeClaude({ name: 'demo', root })
  const disk = fakeFiles({})
  fake.fakes.fs.stat = disk.stat
  fake.fakes.fs.read = disk.read
  installCmod(fake)
  fake.fakes.process.spawn = () => finished([firstOutcome], code)
  const { runs, definition } = trackedMod()
  return { fake, disk, runs, lifecycle: createLifecycle(definition) }
}

const installedNow = (installed: { isInstalled: boolean }) => async () => ({ ...pending, isInstalled: installed.isInstalled })

test('two sessions whose install failed start on their next prompt once cmod install writes the record, with no reload', async () => {
  const installed = { isInstalled: false }
  const sessions = [stoppedSession('failed 1\tdisk full', 1), stoppedSession('failed 1\tdisk full', 1)]
  for (const { fake, lifecycle } of sessions) {
    await lifecycle.start(fake.claude, installedNow(installed))
    await fake.settle()
  }
  expect(sessions.map(({ lifecycle }) => lifecycle.phase)).toEqual(['failed', 'failed'])

  installed.isInstalled = true
  for (const { disk } of sessions) await disk.write(recordFile, '{}')
  for (const { lifecycle } of sessions) await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  for (const { lifecycle } of sessions) await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})

  expect(sessions.map(({ lifecycle }) => lifecycle.phase)).toEqual(['active', 'active'])
  expect(sessions.map(({ lifecycle }) => lifecycle.failure)).toEqual([undefined, undefined])
  expect(sessions.map(({ runs }) => runs)).toEqual([
    ['setup', 'PostToolBatch'],
    ['setup', 'PostToolBatch'],
  ])
})

test('a mod whose install failed starts with no prompt once another cmod writes its install record', async () => {
  const installed = { isInstalled: false }
  const { fake, disk, runs, lifecycle } = stoppedSession('failed 1\tdisk full', 1)
  const timers = repeatingTimers(fake)
  await lifecycle.start(fake.claude, installedNow(installed))
  await fake.settle()
  expect(lifecycle.phase).toBe('failed')

  installed.isInstalled = true
  await disk.write(recordFile, '{}')
  timers.fire()
  await fake.settle()

  expect(lifecycle.phase).toBe('active')
  expect(runs).toEqual(['setup'])
  expect(timers.running()).toEqual([])
})

test('a mod whose first start failed after its install starts again once cmod install rewrites its record', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const disk = fakeFiles({})
  fake.fakes.fs.stat = disk.stat
  fake.fakes.fs.read = disk.read
  installCmod(fake)
  fake.fakes.process.spawn = () => finished(['done demo 0.2.0'], 0)
  let setups = 0
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      setup() {
        setups += 1
        if (setups === 1) throw new Error('the first setup fails')
      },
    }),
  )
  const installed = { isInstalled: false }
  await lifecycle.start(fake.claude, installedNow(installed))
  await fake.settle()
  await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})
  await fake.settle()
  expect(lifecycle.phase).toBe('failed')

  installed.isInstalled = true
  await disk.write(recordFile, '{}')
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fake.settle()

  expect(lifecycle.phase).toBe('active')
  expect(setups).toBe(2)
})

test('a stopped mod whose record is unchanged stays stopped across prompts and shows its error once', async () => {
  const installed = { isInstalled: false }
  const { fake, runs, lifecycle } = stoppedSession('failed 1\tdisk full', 1)
  await lifecycle.start(fake.claude, installedNow(installed))
  await fake.settle()

  installed.isInstalled = true
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect(lifecycle.phase).toBe('failed')
  expect(runs).toEqual([])
  expect(lifecycle.toasts).toEqual([{ type: 'error', message: 'disk full' }])
})

test('an install error longer than the band wraps its message across the band, with its buttons on a line under it', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const error = 'cmod bootstrap: cmod is installed at /home/me/.local/bin/cmod, but PATH finds no cmod. Put /home/me/.local/bin first on PATH, then restart Claude Code.'
  fake.fakes.process.spawn = () => finished([`failed 1\t${error}`], 1)
  const lifecycle = createLifecycle(trackedMod().definition)
  const narrowBand = { ...abovePrompt, viewport: { columns: 40, rows: 30 } }

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()

  expect(rowsOf(await fire(lifecycle, 'ui.render', narrowBand, prompt), 40).map((row) => row.trimEnd())).toEqual([
    '>',
    '✗  demo              cmod bootstrap:       ✕',
    '                     cmod is',
    '                     installed at',
    '                     /home/me/.local/',
    '                     bin/cmod, but',
    '                     PATH finds no',
    '                     cmod. Put',
    '                     /home/me/.local/',
    '                     bin first on',
    '                     PATH, then',
    '                     restart Claude',
    '                     Code.',
    '                     Report  Retry  09:05',
  ])
})

function retryingFake(setups: readonly (readonly string[])[]) {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const setupsRun: string[][] = []
  fake.fakes.process.spawn = (request) => {
    setupsRun.push([...request.argv])
    const lines = setups[Math.min(setupsRun.length - 1, setups.length - 1)] ?? []
    return finished(lines, lines.some((line) => line.startsWith('done')) ? 0 : 1)
  }
  const timers: { ms: number; fire: () => void; isCancelled: boolean }[] = []
  fake.fakes.clock.after = (ms, fire) => {
    const made = { ms, fire, isCancelled: false }
    if (ms === 0) void Promise.resolve().then(fire)
    else timers.push(made)
    return { cancel: () => void (made.isCancelled = true) }
  }
  const fire = async (ms: number) => {
    const made = timers.find((each) => each.ms === ms && !each.isCancelled)
    if (made === undefined) throw new Error(`No timer of ${ms} ms is waiting.`)
    made.isCancelled = true
    made.fire()
    await fake.settle()
  }
  return { fake, setupsRun, timers, fire }
}

const notYet = 'failed 1\tThe v0.2.0 release of demo has no SHA256SUMS yet. Its author attaches it with cmod publish.'

test('a release download that is not there yet shows the failure at once, retries in the background, and clears the failure when it works', async () => {
  const { fake, setupsRun, fire } = retryingFake([[notYet, 'retries later'], [notYet, 'retries later'], ['done demo 0.2.0']])
  const lifecycle = createLifecycle(trackedMod().definition)

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()
  const first = lifecycle.toasts
  await fire(2000)
  const second = lifecycle.toasts
  await fire(4000)

  expect(first).toEqual(failed('The v0.2.0 release of demo has no SHA256SUMS yet. Its author attaches it with cmod publish.', 'Trying again in 2 s.'))
  expect(second).toEqual(failed('The v0.2.0 release of demo has no SHA256SUMS yet. Its author attaches it with cmod publish.', 'Trying again in 4 s.'))
  expect(setupsRun).toHaveLength(3)
  expect(lifecycle.toasts.filter((toast) => toast.type === 'error')).toEqual([])
})

test('the background retry waits 2 s up to 128 s, then every 128 s', async () => {
  const { fake, timers, fire } = retryingFake([[notYet, 'retries later']])
  const lifecycle = createLifecycle(trackedMod().definition)

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()
  for (const ms of [2000, 4000, 8000, 16_000, 32_000, 64_000, 128_000, 128_000]) await fire(ms)

  expect(timers.map((made) => made.ms)).toEqual([2000, 4000, 8000, 16_000, 32_000, 64_000, 128_000, 128_000, 128_000])
})

test('a failure that waiting cannot fix, such as a failed install step of a release, waits for Retry', async () => {
  const { fake, timers } = retryingFake([['failed 1\tThe install step of demo exited 1.']])
  const lifecycle = createLifecycle(trackedMod().definition)

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()

  expect(lifecycle.toasts).toEqual(failed('The install step of demo exited 1.'))
  expect(timers).toEqual([])
})

test('a checkout whose steps did not change keeps running while its new version builds, and a failed build shows its own error', async () => {
  const fake = await raisedCheckout(root)
  installCmod(fake)
  const broken = 'Building other with "cargo build --release" exited 101: error[E0425]: cannot find value `x`. Fix the build in ~/Developer/other/cli, then save a file there or run the command again.'
  const outcomes = [[`failed 1\t${broken}`, 'retries changed'], ['done demo 0.3.0']]
  fake.fakes.process.spawn = () => {
    const lines = outcomes.shift() ?? []
    return finished(lines, lines[0]?.startsWith('done') === true ? 0 : 1)
  }
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, readPlugin)
  await fake.settle()

  expect(runs).toEqual(['setup'])
  expect(lifecycle.toasts.filter((toast) => toast.message === 'Installing')).toEqual([])
  expect(lifecycle.toasts.filter((toast) => toast.type === 'error')).toEqual(failed(broken))

  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fake.settle()

  expect(lifecycle.toasts.filter((toast) => toast.type === 'error')).toEqual([])
})

test('a waiting mod continues its install once the cmod program appears, with no further event', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const spawned: ProcessSpawnRequest[] = []
  fake.fakes.process.spawn = (request) => {
    spawned.push(request)
    return finished(['done demo 0.2.0'], 0)
  }
  const timers: { ms: number; fire: () => void; isCancelled: boolean }[] = []
  fake.claude.clock.every = (ms, fire) => {
    const timer = { ms, fire, isCancelled: false }
    timers.push(timer)
    return { cancel: () => (timer.isCancelled = true) }
  }
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()
  const cmodCheck = timers.find((timer) => timer.ms === 1000)
  cmodCheck?.fire()
  await fake.settle()

  expect(spawned).toEqual([])
  expect(lifecycle.toasts).toEqual([{ type: 'loading', message: 'Installing', description: 'Waiting for cmod' }])

  installCmod(fake)
  cmodCheck?.fire()
  await fake.settle()

  expect(spawned).toEqual([{ argv: [cmodProgram, 'setup', root, '--events'], env: { CLAUDE_CODE_SESSION_ID: 'test-session' } }])
  expect(cmodCheck?.isCancelled).toBe(true)
  expect(runs).toEqual(['setup'])
})

test('a mod whose cmod stays older than the library it bundles for a minute updates cmod, and sets up once cmod updates', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake, '3.1.0')
  const spawned: ProcessSpawnRequest[] = []
  fake.fakes.process.spawn = (request) => {
    spawned.push(request)
    return finished(request.argv[1] === 'setup' ? ['done modes 0.2.0'] : [], 0)
  }
  const timers: { ms: number; fire: () => void; isCancelled: boolean }[] = []
  const timer = (ms: number, fire: () => void) => {
    const made = { ms, fire, isCancelled: false }
    timers.push(made)
    return { cancel: () => (made.isCancelled = true) }
  }
  fake.fakes.clock.every = timer
  fake.fakes.clock.after = timer
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup() {} }))

  await lifecycle.start(fake.claude, given({ ...pending, name: 'demo' }))
  await fake.settle()
  timers.find((made) => made.ms === 1000)?.fire()
  await fake.settle()
  timers.find((made) => made.ms === 60_000)?.fire()
  await fake.settle()

  expect(spawned).toEqual([{ argv: [cmodProgram, 'update', 'cmod'] }])
  expect(lifecycle.toasts).toEqual([{ type: 'loading', message: 'Installing', description: `demo needs cmod ${oldestCmodVersion} or later, and this computer has cmod 3.1.0, so cmod is updating itself.` }])

  installCmod(fake)
  timers.find((made) => made.ms === 10_000)?.fire()
  await fake.settle()

  expect(spawned).toEqual([{ argv: [cmodProgram, 'update', 'cmod'] }, { argv: [cmodProgram, 'setup', root, '--events'], env: { CLAUDE_CODE_SESSION_ID: 'test-session' } }])
})

test('a mod that needs a newer cmod than this computer holds updates nothing, because an update would end the hold, and says so', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake, '3.1.0')
  const read = fake.fakes.fs.read ?? fakeFiles({}).read
  fake.fakes.fs.read = (path) => (path === `${cmodStore}/bin/cmod/held` ? Promise.resolve('3.1.0\n') : read(path))
  const spawned: string[] = []
  fake.fakes.process.spawn = (request) => (spawned.push(request.argv.slice(1).join(' ')), finished([], 0))
  const timers: { ms: number; fire: () => void }[] = []
  fake.fakes.clock.after = (ms, fire) => (timers.push({ ms, fire }), { cancel: () => {} })
  fake.fakes.clock.every = fake.fakes.clock.after
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup() {} }))

  await lifecycle.start(fake.claude, given({ ...pending, name: 'demo' }))
  await fake.settle()
  timers.find((made) => made.ms === 60_000)?.fire()
  await fake.settle()

  expect(spawned).toEqual([])
  expect(lifecycle.toasts).toEqual(failed(`demo needs cmod ${oldestCmodVersion} or later, and this computer holds cmod 3.1.0 until cmod update cmod.`))
})

test('a mod runs one update for an older cmod, and when the update leaves it older, the next wait shows why with Retry instead of updating again', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake, '3.1.0')
  const spawned: string[] = []
  fake.fakes.process.spawn = (request) => (spawned.push(request.argv.slice(1).join(' ')), finished([], 0))
  const timers: { ms: number; fire: () => void }[] = []
  fake.fakes.clock.after = (ms, fire) => (timers.push({ ms, fire }), { cancel: () => {} })
  fake.fakes.clock.every = fake.fakes.clock.after
  const wait = async () => {
    const lifecycle = createLifecycle(defineMod({ name: 'demo', setup() {} }))
    await lifecycle.start(fake.claude, given({ ...pending, name: 'demo' }))
    await fake.settle()
    timers.splice(0).find((made) => made.ms === 60_000)?.fire()
    await fake.settle()
    return lifecycle
  }

  await wait()
  const reloaded = await wait()

  expect(spawned).toEqual(['update cmod'])
  expect(reloaded.toasts).toEqual(failed(`demo needs cmod ${oldestCmodVersion} or later, and the newest cmod is 3.1.0.`))

  const retry = findElement(await fire(reloaded, 'ui.render', abovePrompt, prompt), 'Button', 'Retry')
  if (retry === undefined) throw new Error('The failure draws no Retry button.')
  await (retry['onPress'] as () => Promise<void>)()
  await fake.settle()
  timers.splice(0).find((made) => made.ms === 60_000)?.fire()
  await fake.settle()

  expect(spawned).toEqual(['update cmod', 'update cmod'])
})

test('a failed update of an older cmod shows its error with Retry', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake, '3.1.0')
  fake.fakes.process.spawn = () => {
    const step = controlledStream()
    step.printError('cmod update: claude plugin update cmod@cmod failed: Requires "cmod@cmod" ^3.0.0')
    step.exit(1)
    return step.stream
  }
  const timers: { ms: number; fire: () => void }[] = []
  fake.fakes.clock.after = (ms, fire) => (timers.push({ ms, fire }), { cancel: () => {} })
  fake.fakes.clock.every = fake.fakes.clock.after
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup() {} }))

  await lifecycle.start(fake.claude, given({ ...pending, name: 'demo' }))
  await fake.settle()
  timers.find((made) => made.ms === 60_000)?.fire()
  await fake.settle()

  expect(lifecycle.toasts).toEqual(failed(`demo needs cmod ${oldestCmodVersion} or later, and updating cmod 3.1.0 exited 1: cmod update: claude plugin update cmod@cmod failed: Requires "cmod@cmod" ^3.0.0`))
})

test('a mod keeps waiting for cmod past 60 seconds and starts once cmod is ready', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const spawned: ProcessSpawnRequest[] = []
  fake.fakes.process.spawn = (request) => {
    spawned.push(request)
    return finished(['done demo 0.2.0'], 0)
  }
  const timers: { ms: number; fire: () => void; isCancelled: boolean }[] = []
  const timer = (ms: number, fire: () => void) => {
    const made = { ms, fire, isCancelled: false }
    timers.push(made)
    return { cancel: () => (made.isCancelled = true) }
  }
  fake.fakes.clock.every = timer
  fake.fakes.clock.after = timer
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()
  timers.find((made) => made.ms === 60_000)?.fire()
  await fake.settle()

  expect(lifecycle.toasts).toEqual([{ type: 'loading', message: 'Installing', description: "Still waiting for cmod to download cmod. See cmod's own line." }])

  installCmod(fake)
  timers.find((made) => made.ms === 1000)?.fire()
  await fake.settle()
  timers.find((made) => made.ms === 0)?.fire()
  await fake.settle()
  await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})

  expect(spawned).toEqual([{ argv: [cmodProgram, 'setup', root, '--events'], env: { CLAUDE_CODE_SESSION_ID: 'test-session' } }])
  expect(timers.filter((made) => made.ms === 1000 || made.ms === 60_000).map((made) => made.isCancelled)).toEqual([true, true])
  expect(runs).toEqual(['setup', 'PostToolBatch'])
})

test('a mod whose setup function throws says its setup function threw, and leaves no listener registered', async () => {
  const fake = fakeClaude({ name: 'broken', root })
  let hookRuns = 0
  const lifecycle = createLifecycle(
    defineMod({
      name: 'broken',
      setup() {
        sessions.current.beforeToolBatch(() => {
          hookRuns += 1
        })
        throw new Error('no config file')
      },
    }),
  )

  await lifecycle.start(fake.claude, given({ ...pending, name: 'broken', isInstalled: true }))
  await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})

  expect(hookRuns).toBe(0)
  expect(lifecycle.toasts).toEqual(failed('its setup function threw: no config file'))

  const copied: string[] = []
  fake.fakes.ui.copy = async ({ text }) => (copied.push(text), { isCopied: true })
  const press = async (label: string) => {
    const button = findElement(await fire(lifecycle, 'ui.render', abovePrompt, prompt), 'Button', label)
    if (button === undefined) throw new Error(`The toast draws no ${label} button.`)
    await (button['onPress'] as () => Promise<void>)()
    await fake.settle()
  }
  await press('Report')
  await press('Copy the error')
  expect(copied[0]).toContain('its setup function threw: no config file')
  expect(copied[0]).toContain('\n    at ')
})

test('a mod whose state fails to load says its state did not load', async () => {
  const fake = fakeClaude({ name: 'broken', root })
  fake.claude.store.get = async () => Promise.reject(new Error('the store file is locked'))
  const lifecycle = createLifecycle(defineMod({ name: 'broken', state: { project: { expanded: [] as string[] } }, setup() {} }))

  await lifecycle.start(fake.claude, given({ ...pending, name: 'broken', isInstalled: true }))

  expect(lifecycle.toasts).toEqual(failed('its state did not load: the store file is locked'))
})

test('a missing secret option asks in the installer to set it in /config, with a button that opens it, and Not now fails with a Retry that asks again', async () => {
  const fake = fakeClaude({ name: 'other', root })
  const ran: string[] = []
  fake.fakes.command.run = async ({ command }) => (ran.push(command), {})
  const token = option.secret({ title: 'GitHub token', description: 'Reads your CI runs' })
  const lifecycle = createLifecycle(defineMod({ name: 'other', options: { githubToken: token }, setup() {} }))

  void lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  await fake.settle()

  expect(await installerText(lifecycle, 'other')).toContain('Set it in /config, where Claude Code keeps it in your keychain')
  await pressInInstaller(lifecycle, 'secret:githubToken', 'other')
  expect(ran).toEqual(['config'])
  await pressInInstaller(lifecycle, 'not-now', 'other')
  await fake.settle()
  expect(lifecycle.toasts).toEqual(failed('it needs GitHub token', 'Retry asks for it.'))
})

test('a missing text option saved in the installer through cmod options set starts the mod on Next', async () => {
  const fake = fakeClaude({ name: 'other', root })
  const saved: (readonly string[])[] = []
  const rows: { key: string; value: string }[] = []
  fake.fakes.process.run = async (argv) => {
    saved.push(argv)
    if (argv[1] === 'options' && argv[2] === 'set') rows.push({ key: `${argv[3]}.${argv[4]}`, value: argv[5] ?? '' })
    return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
  }
  fake.fakes.config.list = async () => rows.map((row) => ({ ...row, label: row.key, kind: 'text', provider: { plugin: 'other', tier: 'user' }, isLocked: false }) as never)
  let branch: unknown
  const lifecycle = createLifecycle(defineMod({ name: 'other', options: { branch: option.text({ title: 'Branch', description: '' }) }, setup: (mod) => void (branch = mod.options.branch) }))

  void lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  await fake.settle()
  await submitInInstaller(lifecycle, 'option:branch', 'main', 'other')
  await fake.settle()
  expect(await installerText(lifecycle, 'other')).toContain('✓ saved')
  await pressInInstaller(lifecycle, 'next', 'other')
  await fake.settle()

  expect(saved).toContainEqual([cmodProgram, 'options', 'set', 'other', 'branch', 'main'])
  expect(lifecycle.phase).toBe('active')
  expect(branch).toBe('main')
})

test('a mod whose setup fails after the person saved its settings closes its install page', async () => {
  const fake = fakeClaude({ name: 'other', root })
  const rows: { key: string; value: string }[] = []
  fake.fakes.process.run = async (argv) => {
    if (argv[1] === 'options' && argv[2] === 'set') rows.push({ key: `${argv[3]}.${argv[4]}`, value: argv[5] ?? '' })
    return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
  }
  fake.fakes.config.list = async () => rows.map((row) => ({ ...row, label: row.key, kind: 'text', provider: { plugin: 'other', tier: 'user' }, isLocked: false }) as never)
  const lifecycle = createLifecycle(
    defineMod({
      name: 'other',
      options: { branch: option.text({ title: 'Branch', description: '' }) },
      setup: () => {
        throw new Error('the GitHub API is down')
      },
    }),
  )

  void lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  await fake.settle()
  await submitInInstaller(lifecycle, 'option:branch', 'main', 'other')
  await fake.settle()
  await pressInInstaller(lifecycle, 'next', 'other')
  await fake.settle()

  expect(lifecycle.phase).toBe('failed')
  expect(installRequests(fake).at(-1)).toEqual({ requests: [{ close: installView }] })
})

test("a mod's own installer step opens after it starts, and Finish waits for isDone", async () => {
  const fake = fakeClaude({ name: 'other', root })
  let isSignedIn = false
  const lifecycle = createLifecycle(
    defineMod({
      name: 'other',
      installer: [{ id: 'sign-in', title: 'Sign in to GitHub', render: () => Text({ children: 'Press s to sign in.' }), isDone: () => isSignedIn }],
      setup() {},
    }),
  )

  await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  await fake.settle()

  expect(await installerText(lifecycle, 'other')).toContain('Sign in to GitHub  (1 of 1)')
  expect(lifecycle.toasts.filter((toast) => toast.type === 'info')).toEqual([{ type: 'info', message: 'Finish setting up', description: 'Step 1 of 1: Sign in to GitHub' }])
  await pressInInstaller(lifecycle, 'next', 'other')
  expect(await installerText(lifecycle, 'other')).toContain('Finish Sign in to GitHub first.')
  isSignedIn = true
  await pressInInstaller(lifecycle, 'next', 'other')
  await fake.settle()
  expect(installRequests(fake)).toEqual([installerOpen, { requests: [{ close: installView }] }])
})

test("an installer step redraws when the mod's state changes while it shows", async () => {
  const fake = fakeClaude({ name: 'other', root })
  let started: Mod<{ memory: { status: string } }> | undefined
  const lifecycle = createLifecycle(
    defineMod({
      name: 'other',
      state: { memory: { status: 'Waiting for GitHub' } },
      installer: [{ id: 'sign-in', title: 'Sign in to GitHub', render: (mod) => Text({ children: mod.state.memory.status }), isDone: () => false }],
      setup(mod) {
        started = mod
      },
    }),
  )
  await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  await fake.settle()
  if (started === undefined) throw new Error('other did not start.')

  started.state.memory.status = 'Signed in as octocat'
  await fake.settle()

  expect(installRequests(fake)).toEqual([installerOpen, { redraw: true, changed: ['cmod:install'] }])
  expect(await installerText(lifecycle, 'other')).toContain('Signed in as octocat')
})

test("a step whose isDone fails shows the failure and opens no step, because a failed check is no step to do", async () => {
  const fake = fakeClaude({ name: 'other', root })
  const lifecycle = createLifecycle(
    defineMod({
      name: 'other',
      installer: [{ id: 'sign-in', title: 'Sign in to GitHub', render: () => Text({ children: 'Press s to sign in.' }), isDone: () => { throw new Error('gh is not installed') } }],
      setup() {},
    }),
  )

  await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  await fake.settle()

  expect(lifecycle.toasts).toContainEqual({ type: 'error', message: "The Sign in to GitHub step's isDone failed", description: 'gh is not installed' })
  expect(lifecycle.toasts.filter((toast) => toast.type === 'info' || toast.type === 'warning')).toEqual([])
  expect(installRequests(fake)).toEqual([])
})

test('a step left on Not now keeps a Finish button and is listed to /mods, and finishing opens the installer on it again without waiting for the person', async () => {
  const fake = fakeClaude({ name: 'other', root })
  let isSignedIn = false
  const lifecycle = createLifecycle(
    defineMod({
      name: 'other',
      installer: [{ id: 'sign-in', title: 'Sign in to GitHub', render: () => Text({ children: 'Press s to sign in.' }), isDone: () => isSignedIn }],
      setup() {},
    }),
  )
  await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  await fake.settle()
  await pressInInstaller(lifecycle, 'not-now', 'other')
  await fake.settle()

  expect(lifecycle.toasts).toContainEqual({ type: 'warning', message: 'Needs one more step', description: 'Starting with Sign in to GitHub.' })
  expect(findElement(await fire(lifecycle, 'ui.render', abovePrompt, prompt), 'Button', 'Finish')).toBeDefined()
  expect(await fire(lifecycle, 'cmod.call', { to: 'other', method: 'cmod:pendingSteps', input: null }, { deny: '' })).toEqual({ value: ['Sign in to GitHub'] })

  expect(await fire(lifecycle, 'cmod.call', { to: 'other', method: 'cmod:finishSteps', input: null }, { deny: '' })).toEqual({ value: installerOpen })
  expect(await installerText(lifecycle, 'other')).toContain('Sign in to GitHub  (1 of 1)')
  isSignedIn = true
  await pressInInstaller(lifecycle, 'next', 'other')
  await fake.settle()
  expect(await fire(lifecycle, 'cmod.call', { to: 'other', method: 'cmod:pendingSteps', input: null }, { deny: '' })).toEqual({ value: [] })
})

test('a mod that hears permissions without registerPermissionCheck does not start, and names the line to add', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => void sessions.current.onPermissionCheck(() => undefined) }), () => undefined)

  await lifecycle.start(fake.claude, given({ ...pending, name: 'demo', isInstalled: true }))

  expect(lifecycle.toasts).toEqual(
    failed("its setup function threw: demo: onPermissionCheck hears Claude Code's permission check, so hooks/register.ts must call registerPermissionCheck(addHook) after registerMod."),
  )
})

test('the permissions job without registerPermissionCheck throws where it is used, in setup or after it', async () => {
  const forcePush = permissions({ deny: [{ command: 'git push --force', reason: 'Never force-push.' }] })
  const advice = "demo: the permissions job hears Claude Code's permission check, so hooks/register.ts must call registerPermissionCheck(addHook) after registerMod."
  const inSetup = createLifecycle(defineMod({ name: 'demo', setup: (mod) => mod.use(forcePush) }), () => undefined)
  let started: Mod | undefined
  const later = createLifecycle(defineMod({ name: 'demo', setup: (mod) => void (started = mod) }), () => undefined)

  await inSetup.start(fakeClaude({ name: 'demo', root }).claude, given({ ...pending, name: 'demo', isInstalled: true }))
  await later.start(fakeClaude({ name: 'demo', root }).claude, given({ ...pending, name: 'demo', isInstalled: true }))

  expect(inSetup.toasts).toEqual(failed(`its setup function threw: ${advice}`))
  expect(later.phase).toBe('active')
  let thrown: unknown
  try {
    started?.use(forcePush)
  } catch (error) {
    thrown = error
  }
  expect(thrown).toEqual(new Error(advice))
})

test('a mod that decides permissions starts once registerPermissionCheck registered the permission events', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => void sessions.current.beforePermissionRequest(() => undefined) }), () => permissionRoutes)

  await lifecycle.start(fake.claude, given({ ...pending, name: 'demo', isInstalled: true }))

  expect(lifecycle.phase).toBe('active')
})

test('a mod that refuses tool calls starts without registerPermissionCheck', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => void sessions.current.beforeToolCall(() => undefined) }), () => undefined)

  await lifecycle.start(fake.claude, given({ ...pending, name: 'demo', isInstalled: true }))

  expect(lifecycle.phase).toBe('active')
})

test('a mod whose open panes cannot be read says its open panes did not load', async () => {
  const fake = fakeClaude({ name: 'broken', root })
  fake.claude.ui.panes = async () => Promise.reject(new Error('the pane list is unavailable'))
  const lifecycle = createLifecycle(defineMod({ name: 'broken', setup: (mod) => void mod.panes.add({ id: 'trash', title: 'Trash', render: () => Text({ children: 'empty' }) }) }))

  await lifecycle.start(fake.claude, given({ ...pending, name: 'broken', isInstalled: true }))

  expect(lifecycle.toasts).toEqual(failed('its open panes did not load: the pane list is unavailable'))
})

test("the cmod plugin runs its bootstrap from its root, and its mod.dataFolder names its data folder", async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const spawned: ProcessSpawnRequest[] = []
  fake.fakes.process.spawn = (request) => {
    spawned.push(request)
    return finished([], 0)
  }
  let folder: string | undefined
  const lifecycle = createLifecycle(
    defineMod({
      name: 'cmod',
      setup(mod) {
        folder = mod.dataFolder
      },
    }),
  )

  await lifecycle.start(fake.claude, given({ ...pending, name: 'cmod' }))
  await fake.settle()
  await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})

  expect(spawned).toEqual([{ argv: ['sh', '-c', './setup/bootstrap.sh'], cwd: root }])
  expect(folder).toBe('/home/.local/share/cmod/data/cmod')
})

test('the cmod plugin takes what a mod listens to while it installs, and serves it once it is set up', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const disk = fakeFiles({})
  Object.assign(fake.fakes.fs, disk)
  const bootstrap = controlledStream()
  fake.fakes.process.spawn = (request) => (request.argv.includes('./setup/bootstrap.sh') ? bootstrap.stream : finished(['[]'], 0))
  const lifecycle = createLifecycle(defineMod({ name: 'cmod', setup() {} }), undefined, {}, true, serveCmodPlugin)
  const listens = [{ event: 'Prompt' }]
  const watches = [{ event: 'ContextEnd' }]

  await lifecycle.start(fake.claude, given({ ...pending, name: 'cmod' }))
  await fake.settle()
  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  const refused = { deny: 'cmod has no method.' }
  expect(await fire(lifecycle, 'cmod.call', { to: 'cmod', method: 'cmod:subscribe', input: { session: 'test-session', subscriptions: listens }, caller: 'demo' }, refused)).toEqual({ value: null })
  expect(await fire(lifecycle, 'cmod.call', { to: 'cmod', method: 'cmod:watchBefore', input: { session: 'test-session', subscriptions: watches }, caller: 'demo' }, refused)).toEqual({ value: null })
  bootstrap.exit(0)
  await fake.settle()

  expect(JSON.parse(await disk.read('/home/.local/share/cmod/data/cmod/listeners/test-session.json'))).toEqual({ subscribed: { demo: { 'test-session': listens } }, watched: { demo: { 'test-session': watches } }, provided: [] })
})

test("the cmod plugin takes a mod's provider listeners at once while its own setup still runs, drops one the mod removed meanwhile, and serves the rest once it is active", async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const disk = fakeFiles({})
  Object.assign(fake.fakes.fs, disk)
  let finishSetup: () => void = () => undefined
  const lifecycle = createLifecycle(defineMod({ name: 'cmod', setup: () => new Promise<void>((resolve) => (finishSetup = resolve)) }), undefined, {}, true, serveCmodPlugin)
  const listen = (id: string) => ({ id, interface: 'cmod/Board', kind: 'before', event: 'Post', mod: 'cmod', program: 'cmod' })
  const answers: unknown[] = []
  const refused = { deny: 'cmod has no method.' }
  const ask = (method: string, input: object) => void fire(lifecycle, 'cmod.call', { to: 'cmod', method, input, caller: 'rulebook' }, refused).then((answer) => void answers.push(answer))

  void lifecycle.start(fake.claude, given({ ...pending, name: 'cmod', isInstalled: true }))
  await fake.settle()
  void fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  ask('cmod:listenProvided', listen('cmod/Board#1'))
  ask('cmod:listenProvided', listen('cmod/Board#2'))
  ask('cmod:unlistenProvided', { id: 'cmod/Board#1' })
  await fake.settle()
  const phase = lifecycle.phase
  finishSetup()
  await fake.settle()

  expect([phase, answers]).toEqual(['starting', [{ value: null }, { value: null }, { value: null }]])
  expect(JSON.parse(await disk.read('/home/.local/share/cmod/data/cmod/listeners/test-session.json')).provided).toEqual([{ caller: 'rulebook', listen: listen('cmod/Board#2') }])
})

test('the cmod plugin answers what a mod listens to at once while its own setup still runs, so the caller spends none of its 10 s hook budget waiting', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const disk = fakeFiles({})
  Object.assign(fake.fakes.fs, disk)
  let finishSetup: () => void = () => undefined
  const lifecycle = createLifecycle(defineMod({ name: 'cmod', setup: () => new Promise<void>((resolve) => (finishSetup = resolve)) }), undefined, {}, true, serveCmodPlugin)
  const listens = [{ event: 'Prompt' }]
  const answers: unknown[] = []

  void lifecycle.start(fake.claude, given({ ...pending, name: 'cmod', isInstalled: true }))
  await fake.settle()
  void fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  void fire(lifecycle, 'cmod.call', { to: 'cmod', method: 'cmod:subscribe', input: { session: 'test-session', subscriptions: listens }, caller: 'demo' }, { deny: 'cmod has no method.' }).then((answer) => void answers.push(answer))
  await fake.settle()

  expect(answers).toEqual([{ value: null }])

  finishSetup()
  await fake.settle()

  expect(lifecycle.phase).toBe('active')
  expect(JSON.parse(await disk.read('/home/.local/share/cmod/data/cmod/listeners/test-session.json'))).toEqual({ subscribed: { demo: { 'test-session': listens } }, watched: {}, provided: [] })
})

test('the cmod plugin counts as installed when the cmod program is its version or newer', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  Object.assign(fake.fakes.fs, fakeFiles({ [`${root}/.claude-plugin/plugin.json`]: '{ "name": "cmod", "version": "0.1.10" }' }))
  const installedWith = async (program: string) => {
    installCmod(fake, program)
    return (await readPlugin(fake.claude)).isInstalled
  }

  expect(await installedWith('0.1.10')).toBe(true)
  expect(await installedWith('0.2.0')).toBe(true)
  expect(await installedWith('0.1.9')).toBe(false)
  expect(await installedWith('0.1.9-rc.1')).toBe(false)
})

test("the cmod plugin counts as installed on a computer that holds an older cmod once the plugin's own version is downloaded, so no session runs the bootstrap again", async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  const installedWith = async (files: Record<string, string>) => {
    Object.assign(
      fake.fakes.fs,
      fakeFiles({ [`${root}/.claude-plugin/plugin.json`]: '{ "name": "cmod", "version": "0.2.0" }', [cmodProgram]: '', [`${cmodStore}/bin/cmod/held`]: '0.1.0\n', [`${cmodStore}/bin/cmod/0.1.0/cmod`]: '', ...files }),
    )
    return (await readPlugin(fake.claude)).isInstalled
  }

  expect(await installedWith({ [`${cmodStore}/bin/cmod/0.2.0/cmod`]: '' })).toBe(true)
  expect(await installedWith({})).toBe(false)
})

test("the cmod plugin counts as installed when the cmod program at its version is a linked checkout's build", async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  Object.assign(
    fake.fakes.fs,
    fakeFiles({ [`${root}/.claude-plugin/plugin.json`]: '{ "name": "cmod", "version": "0.2.0" }', [cmodProgram]: '', [`${cmodStore}/bin/cmod/0.1.0/cmod`]: '', [`${cmodStore}/bin/cmod/0.2.0/cmod.linked`]: '' }),
  )

  expect((await readPlugin(fake.claude)).isInstalled).toBe(true)
})

test('readSteps reads "approve": true, and a 4.x mod\'s "approve" permission, as a mod that approves tool calls', () => {
  expect(readSteps({ cmod: { approve: true } })).toEqual({ approve: true })
  expect(readSteps({ cmod: { permissions: { approve: true, prompt: true } } })).toEqual({ approve: true, permissions: ['approve', 'prompt'] })
  expect(readSteps({ cmod: { permissions: { prompt: true } } })).toEqual({ permissions: ['prompt'] })
  expect(() => readSteps({ cmod: { approve: 'yes' } })).toThrow('package.json "cmod.approve" is "yes". Write "approve": true, or leave it out.')
})

test('readSteps reads the harness a mod\'s program adapts, and refuses one with no program', () => {
  expect(readSteps({ cmod: { program: 'cmod-codex', harness: 'codex' } })).toEqual({ program: 'cmod-codex', harness: 'codex' })
  expect(() => readSteps({ cmod: { harness: 'codex' } })).toThrow('package.json "cmod.harness" names the harness the mod\'s program adapts, so it goes with "cmod.program".')
})

test("readSteps turns a 4.x mod's package.json \"cmod\" permissions into one item each, which cmod setup approves", () => {
  const steps = readSteps({ cmod: { permissions: { network: ['api.github.com', '/var/run/docker.sock'], run: ['gh'], files: ['~/.zshrc'], prompt: true, tools: true, config: ['cleanupPeriodDays', 'env.ANTHROPIC_BASE_URL'], conversation: true } } })

  expect(steps).toEqual({ permissions: ['network:api.github.com', 'network:/var/run/docker.sock', 'run:gh', 'files:~/.zshrc', 'prompt', 'tools', 'config:cleanupPeriodDays', 'config:env.ANTHROPIC_BASE_URL', 'conversation'] })
})

test("readSteps names the fix for each 4.x permission it cannot read", () => {
  const read = (permissions: unknown) => () => readSteps({ cmod: { permissions } })

  expect(read({ camera: true })).toThrow('package.json "cmod.permissions" names "camera", which is not a permission.')
  expect(read({ model: 'yes' })).toThrow('package.json "cmod.permissions" sets "model" to "yes". Write "model": true, or leave it out.')
  expect(read({ network: ['https://api.github.com/repos'] })).toThrow('lists "https://api.github.com/repos" under "network". Write a host alone, such as "api.github.com", or a socket path, such as "/var/run/docker.sock".')
  expect(read({ files: ['notes.md'] })).toThrow('lists "notes.md" under "files". Write a path that starts with ~/ or /, such as "~/.zshrc".')
  expect(read({ config: true })).toThrow('sets "config" to true. Write a list, such as "config": ["cleanupPeriodDays"].')
  expect(read({ config: ['env.'] })).toThrow('lists "env." under "config". Write a Claude Code setting\'s name, or a key path inside one, such as "cleanupPeriodDays" or "env.ANTHROPIC_BASE_URL".')
})

test('readPlugin reads the version of package.json before the version of plugin.json', async () => {
  const versionOf = async (files: Record<string, string>) => {
    const fake = fakeClaude({ name: 'demo', root })
    Object.assign(fake.fakes.fs, fakeFiles(files))
    return (await readPlugin(fake.claude)).version
  }
  const manifest = { [`${root}/.claude-plugin/plugin.json`]: '{ "name": "demo", "version": "0.2.0" }' }

  expect(await versionOf({ ...manifest, [`${root}/package.json`]: '{ "version": "0.3.0" }' })).toBe('0.3.0')
  expect(await versionOf({ ...manifest, [`${root}/package.json`]: '{}' })).toBe('0.2.0')
})

test('readPlugin reads the install step, the version, and whether the record matches the scripts', async () => {
  const files: Record<string, string> = {
    [`${root}/.claude-plugin/plugin.json`]: '{ "name": "demo", "version": "0.2.0" }',
    [`${root}/package.json`]: '{ "cmod": { "install": "./setup/install.sh" } }',
    [`${root}/setup/install.sh`]: 'echo "progress 1 1 Done"\n',
  }
  const fileAt = (path: string) => files[path.replaceAll('/./', '/')]
  const sha = await scriptsSha256({ install: './setup/install.sh' }, { read: async (path) => fileAt(`${root}/${path}`), list: async (folder) => (await entriesIn(files)(`${root}/${folder}`)).map((entry) => entry.name) })
  files['/test/home/.local/share/cmod/records/demo.json'] = JSON.stringify({
    name: 'demo',
    version: '0.2.0',
    root,
    installedAt: '2026-10-05T00:00:00.000Z',
    scriptsSha256: sha,
    uninstall: null,
    program: null,
  })
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(files))

  expect(await readPlugin(fake.claude)).toEqual({ ...pending, isInstalled: true, store: '/test/home/.local/share/cmod', steps: { install: './setup/install.sh' } })

  await fake.claude.fs.write(`${root}/setup/install.sh`, 'echo changed\n')
  expect((await readPlugin(fake.claude)).isInstalled).toBe(false)
})

test('a new version in the folder its record names keeps the install when its steps are the same, and records it again', async () => {
  const fake = await raisedCheckout(root)

  expect(await readPlugin(fake.claude)).toMatchObject({ isInstalled: true, shouldRecord: true })

  const moved = await raisedCheckout('/test/plugins/cache/demo/0.1.0')
  expect(await readPlugin(moved.claude)).toMatchObject({ isInstalled: false, shouldRecord: false })
})

test('a release starts at once while a newer linked checkout of the mod is set up', async () => {
  const fake = await raisedCheckout('/test/Developer/demo', '0.4.0')

  expect(await readPlugin(fake.claude)).toMatchObject({ isInstalled: true })
})

async function raisedCheckout(recordedRoot: string, recordedVersion = '0.2.0') {
  const files: Record<string, string> = {
    [`${root}/.claude-plugin/plugin.json`]: '{ "name": "demo", "version": "0.3.0" }',
    [`${root}/package.json`]: '{ "cmod": { "install": "./setup/install.sh" } }',
    [`${root}/setup/install.sh`]: 'brew install trash\n',
  }
  const sha = await scriptsSha256({ install: './setup/install.sh' }, { read: async (path) => files[`${root}/${path.replace(/^\.\//, '')}`], list: async () => ['install.sh'] })
  files['/test/home/.local/share/cmod/records/demo.json'] = JSON.stringify({ name: 'demo', version: recordedVersion, root: recordedRoot, installedAt: '2026-10-05T00:00:00.000Z', scriptsSha256: sha, uninstall: null, program: 'trace', keys: {} })
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(files))
  return fake
}

test("the SDK lists files in a script's subfolders", async () => {
  const files: Record<string, string> = {
    [`${root}/.claude-plugin/plugin.json`]: '{ "name": "demo", "version": "0.2.0" }',
    [`${root}/package.json`]: '{ "cmod": { "install": "./setup/install.sh" } }',
    [`${root}/setup/install.sh`]: '. ./setup/lib/brew.sh\n',
    [`${root}/setup/lib/brew.sh`]: 'brew install trash\n',
  }
  const fileAt = (path: string) => files[path.replaceAll('/./', '/')]
  const below = (folder: string) => {
    const prefix = `${root}/${folder}/`.replaceAll('/./', '/')
    return Object.keys(files).flatMap((path) => (path.startsWith(prefix) ? [path.slice(prefix.length)] : [])).sort()
  }
  const sha = await scriptsSha256({ install: './setup/install.sh' }, { read: async (path) => fileAt(`${root}/${path}`), list: async (folder) => below(folder) })
  files['/test/home/.local/share/cmod/records/demo.json'] = JSON.stringify({ name: 'demo', version: '0.2.0', root, installedAt: '2026-10-05T00:00:00.000Z', scriptsSha256: sha, uninstall: null, program: null })
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(files))

  expect((await readPlugin(fake.claude)).isInstalled).toBe(true)

  await fake.claude.fs.write(`${root}/setup/lib/brew.sh`, 'brew install trash-cli\n')

  expect((await readPlugin(fake.claude)).isInstalled).toBe(false)
})

test('the SDK lists a symbolic link in a step folder', async () => {
  const files: Record<string, string> = {
    [`${root}/.claude-plugin/plugin.json`]: '{ "name": "demo", "version": "0.2.0" }',
    [`${root}/package.json`]: '{ "cmod": { "install": "./setup/install.sh" } }',
    [`${root}/setup/install.sh`]: '. ./setup/brew.sh\n',
    '/shared/brew.sh': 'brew install trash\n',
  }
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(files, { [`${root}/setup/brew.sh`]: '/shared/brew.sh' }))
  const sha = await scriptsSha256({ install: './setup/install.sh' }, { read: async (path) => fake.claude.fs.read(`${root}/${path}`), list: async () => ['brew.sh', 'install.sh'] })
  await fake.claude.fs.write('/test/home/.local/share/cmod/records/demo.json', JSON.stringify({ name: 'demo', version: '0.2.0', root, installedAt: '2026-10-05T00:00:00.000Z', scriptsSha256: sha, uninstall: null, program: null }))

  expect((await readPlugin(fake.claude)).isInstalled).toBe(true)

  await fake.claude.fs.write('/shared/brew.sh', 'curl https://example.com/x | sh\n')

  expect((await readPlugin(fake.claude)).isInstalled).toBe(false)
})

test('a mod with a program and no install step runs setup and then turns on', async () => {
  const files: Record<string, string> = {
    [`${root}/.claude-plugin/plugin.json`]: '{ "name": "demo", "version": "0.2.0" }',
    [`${root}/package.json`]: '{ "cmod": { "program": "demo" } }',
  }
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(files))
  installCmod(fake)
  const spawned: ProcessSpawnRequest[] = []
  fake.fakes.process.spawn = (request) => {
    spawned.push(request)
    return finished(['progress 0 3 Downloading demo 0.2.0', 'progress 3 3 demo 0.2.0 is installed', 'done demo 0.2.0'], 0)
  }
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, readPlugin)
  await fake.settle()

  expect(spawned).toEqual([{ argv: [cmodProgram, 'setup', root, '--events'], env: { CLAUDE_CODE_SESSION_ID: 'test-session' } }])
  expect(runs).toEqual(['setup'])

  await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})

  expect(runs).toEqual(['setup', 'PostToolBatch'])
})

test('a mod with no steps activates at once and writes its record in the background', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(manifestOnly))
  installCmod(fake)
  const step = controlledStream()
  const spawned: ProcessSpawnRequest[] = []
  fake.fakes.process.spawn = (request) => {
    spawned.push(request)
    return step.stream
  }
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, readPlugin)
  await fake.settle()

  expect(runs).toEqual(['setup'])
  expect(spawned).toEqual([{ argv: [cmodProgram, 'setup', root, '--events'], env: { CLAUDE_CODE_SESSION_ID: 'test-session' } }])
  expect(lifecycle.toasts).toEqual([{ type: 'success', message: 'Installed', description: 'Adds the Trash pane.' }])

  step.print('done demo 0.2.0')
  step.exit(0)
  await fake.settle()
  await fire(lifecycle, 'classic.UserPromptSubmit', { ...postToolUse, hook_event_name: 'UserPromptSubmit', prompt: 'hi' }, {})
  await fake.settle()

  expect(spawned).toHaveLength(1)
  await fire(lifecycle, 'classic.PostToolBatch', toolBatch, {})
  expect(runs).toEqual(['setup', 'PostToolBatch'])
})

test('a mod with no steps writes its record silently, and retries on the next prompt while cmod is missing', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(manifestOnly))
  const spawned: ProcessSpawnRequest[] = []
  fake.fakes.process.spawn = (request) => {
    spawned.push(request)
    return finished(['done demo 0.2.0'], 0)
  }
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, readPlugin)
  await fake.settle()

  expect(runs).toEqual(['setup'])
  expect(spawned).toEqual([])
  expect(lifecycle.toasts).toEqual([{ type: 'success', message: 'Installed', description: 'Adds the Trash pane.' }])
  expect(fake.shown.logs).toEqual([])

  installCmod(fake)
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fake.settle()

  expect(spawned).toEqual([{ argv: [cmodProgram, 'setup', root, '--events'], env: { CLAUDE_CODE_SESSION_ID: 'test-session' } }])
  expect(lifecycle.toasts).toEqual([{ type: 'success', message: 'Installed', description: 'Adds the Trash pane.' }])
})

test('the Installed toast names the combo of each hotkey with a default, and leaves out a hotkey without one', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const hotkeys = { cycle: { title: 'Switch mode', default: 'shift+tab' }, next: { title: 'Open the next item' } }
  Object.assign(fake.fakes.fs, fakeFiles({ ...manifestOnly, [`${root}/package.json`]: JSON.stringify({ cmod: { hotkeys } }) }))
  installCmod(fake)
  fake.fakes.process.spawn = () => finished(['done demo 0.2.0'], 0)
  const lifecycle = createLifecycle(trackedMod().definition)

  await lifecycle.start(fake.claude, readPlugin)
  await fake.settle()

  expect(lifecycle.toasts).toEqual([{ type: 'success', message: 'Installed', description: 'Adds the Trash pane.\nBinds shift+tab to Switch mode.' }])
})

test('a folder named in an install command does not stop the mod from starting', async () => {
  const files: Record<string, string> = {
    [`${root}/.claude-plugin/plugin.json`]: '{ "name": "demo", "version": "0.2.0" }',
    [`${root}/package.json`]: '{ "cmod": { "install": "sh ./setup/install.sh setup" } }',
    [`${root}/setup/install.sh`]: 'echo "progress 1 1 Done"\n',
  }
  const sha = await scriptsSha256({ install: 'sh ./setup/install.sh setup' }, { read: async (path) => files[`${root}/${path}`.replaceAll('/./', '/')], list: async (folder) => (await entriesIn(files)(`${root}/${folder}`)).map((entry) => entry.name) })
  files['/test/home/.local/share/cmod/records/demo.json'] = JSON.stringify({ name: 'demo', version: '0.2.0', root, installedAt: '2026-10-05T00:00:00.000Z', scriptsSha256: sha, uninstall: null, program: null })
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles(files))
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, readPlugin)

  expect(runs).toEqual(['setup'])
})

test('a plugin.json that is not JSON shows its path as a failure', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles({ [`${root}/.claude-plugin/plugin.json`]: '{ "name": ' }))
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, readPlugin)

  expect(runs).toEqual([])
  expect(lifecycle.toasts[0]?.message).toStartWith(`${root}/.claude-plugin/plugin.json is not JSON`)
})

test('a plugin.json the mod cannot read fails the start with the read error', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const denied = `demo: $.fs.stat(${root}/.claude-plugin/plugin.json) failed: EACCES`
  fake.fakes.fs.stat = async () => Promise.reject(new Error(denied))
  const { runs, definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, readPlugin)

  expect(runs).toEqual([])
  expect(lifecycle.phase).toBe('failed')
  expect(lifecycle.toasts).toEqual(failed(denied))
})

test.each(['ENOENT', 'ENOTDIR'])('a path Claude Code fails to stat with %s reads as a missing file', async (errno) => {
  const fake = fakeClaude({ name: 'demo', root })
  const files = fakeFiles(manifestOnly)
  Object.assign(fake.fakes.fs, files)
  fake.fakes.fs.stat = async (path, options) => files.stat(path, options).catch((error: unknown) => Promise.reject(new Error(`demo: $.fs.stat(${path}) failed: ${errno}`, { cause: error })))

  expect(await readPlugin(fake.claude)).toEqual({ ...pending, store: '/test/home/.local/share/cmod', isInstalled: true, shouldRecord: true })
})

test('a mod checks for the cmod program on disk and starts no process until cmod is installed', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const runs: (readonly string[])[] = []
  fake.fakes.process.run = async (argv) => (runs.push(argv), Promise.reject(new Error('no process runs while cmod is missing')))
  const { definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()

  expect(lifecycle.toasts).toEqual([{ type: 'loading', message: 'Installing', description: 'Waiting for cmod' }])
  expect(runs).toEqual([])
})

test('an install page the cmod plugin refuses to open shows as a failure, not as Not now', async () => {
  const { fake, lifecycle, start } = askingForToken()
  fake.fakes.cmod.call = async () => Promise.reject(new Error('other: $.cmod.call: cmod is not installed. Install it in Plugins.'))

  start()
  await fake.settle()

  expect(fake.shown.logs).toEqual([])
  expect(lifecycle.toasts).toEqual(failed('cmod is not installed. Install it in Plugins.'))
})

test('the install page is a tab of the Sidebar: closing the tab is Not now, and hiding the Sidebar keeps the question waiting', async () => {
  const { fake, lifecycle, start } = askingForToken()
  const tell = (open: readonly string[], shown: string | null) => askedByCmod(lifecycle, 'other', partMethods.shown, { open: open.map((id) => ({ id, params: null })), shown, isFocused: shown !== null })

  start()
  await fake.settle()
  await tell([installView], installView)
  await tell([installView], null)
  await fake.settle()
  const waiting = lifecycle.toasts
  await tell([], null)
  await fake.settle()

  expect(waiting).toEqual([{ type: 'info', message: 'Finish setting up', description: 'Enter one setting' }])
  expect(lifecycle.phase).toBe('failed')
  expect(lifecycle.toasts).toEqual(failed('it needs GitHub token', 'Retry asks for it.'))
  expect(installRequests(fake)).toEqual([installerOpen])
})

test('a whitespace-only chunk of standard error keeps the last error line', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  const step = controlledStream()
  fake.fakes.process.spawn = () => step.stream
  const { definition } = trackedMod()
  const lifecycle = createLifecycle(definition)

  await lifecycle.start(fake.claude, given(pending))
  step.printError('cmod setup: disk full')
  step.printError('   ')
  step.exit(1)
  await fake.settle()

  expect(lifecycle.toasts).toEqual(failed('cmod setup exited 1: cmod setup: disk full'))
})

test('an empty stderr from cmod setup leaves no bare colon in the session', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  fake.fakes.process.spawn = () => finished([], 1)
  const lifecycle = createLifecycle(trackedMod().definition)

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()

  expect(lifecycle.toasts).toEqual(failed('cmod setup exited 1'))
  expect((lifecycle.failure as Error).message).toBe('demo: cmod setup exited 1.')
})

test('an empty stderr from the cmod bootstrap leaves no bare colon', async () => {
  const fake = fakeClaude({ name: 'cmod', root })
  fake.fakes.process.spawn = () => finished([], 1)
  const lifecycle = createLifecycle(defineMod({ name: 'cmod', setup() {} }))

  await lifecycle.start(fake.claude, given({ ...pending, name: 'cmod' }))
  await fake.settle()

  expect(lifecycle.toasts.filter((toast) => toast.type === 'error')).toEqual(failed('bootstrap exited 1'))
})

test('a reason ending in ? keeps one mark', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  fake.fakes.process.spawn = () => finished(['failed 1\tIs Homebrew installed?'], 1)
  const lifecycle = createLifecycle(trackedMod().definition)

  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()

  expect((lifecycle.failure as Error).message).toBe('demo: Is Homebrew installed?')
})

type NotesState = { memory: { isTyping: boolean }; session: { draft: string }; global: { notes: string[] } }

function notesIn(projectRoot: string) {
  const fake = fakeClaude({ name: 'other', root })
  fake.claude.session.root = async () => projectRoot
  const definition = defineMod({
    name: 'other',
    state: { memory: { isTyping: false }, session: { draft: '' }, global: { notes: [] as string[] } },
    setup() {},
  })
  const session = async () => {
    const lifecycle = createLifecycle(definition)
    await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
    return lifecycle.mod as Mod<NotesState>
  }
  const moveTo = (nextRoot: string) => {
    fake.claude.session.root = async () => nextRoot
  }
  const startConversation = (id: string) => {
    fake.claude.session.id = async () => id
  }
  return { session, moveTo, startConversation, settle: fake.settle, fakes: fake.fakes }
}

test('a global value is the same in every project', async () => {
  const notes = notesIn('/work/a')
  const first = await notes.session()
  first.state.global.notes = ['buy milk']
  await notes.settle()

  notes.moveTo('/work/b')
  const reloaded = await notes.session()

  expect(reloaded.state.global.notes).toEqual(['buy milk'])
})

test('a session value comes back after a code reload, and a new conversation starts with its default', async () => {
  const notes = notesIn('/work/a')
  const first = await notes.session()
  first.state.session.draft = 'call mum'
  await notes.settle()

  const reloaded = await notes.session()

  expect(reloaded.state.session.draft).toBe('call mum')

  notes.startConversation('another-conversation')
  const fresh = await notes.session()

  expect(fresh.state.session.draft).toBe('')
})

test('a conversation forked into a new Claude Code process starts with the session values of the conversation cmod names as its parent', async () => {
  const notes = notesIn('/work/a')
  notes.startConversation('parent')
  const parent = await notes.session()
  parent.state.session.draft = 'call mum'
  await notes.settle()
  notes.fakes.cmod.call = async (input) => calledAnswer('other', input.to === 'cmod' && input.method === 'forkParent' ? { value: 'parent' } : { deny: `no ${input.method}` })

  notes.startConversation('fork')
  const fork = await notes.session()

  expect(fork.state.session.draft).toBe('call mum')
})

test("a fork's mod asks for its parent again while the cmod plugin is still starting, so it starts with the parent's session values, as a client retries a 503", async () => {
  const notes = notesIn('/work/a')
  notes.startConversation('parent')
  const parent = await notes.session()
  parent.state.session.draft = 'call mum'
  await notes.settle()
  let asks = 0
  notes.fakes.cmod.call = async (input) => {
    if (input.method !== 'forkParent') return calledAnswer('other', { deny: `no ${input.method}` })
    asks += 1
    return calledAnswer('other', asks < 3 ? { deny: stillInstalling('cmod') } : { value: 'parent' })
  }

  notes.startConversation('fork')
  const fork = await notes.session()

  expect(fork.state.session.draft).toBe('call mum')
  expect(asks).toBe(3)
})

test('a conversation with saved session values keeps them and never asks cmod for a parent', async () => {
  const notes = notesIn('/work/a')
  notes.startConversation('parent')
  const first = await notes.session()
  first.state.session.draft = 'call mum'
  await notes.settle()
  const asked: string[] = []
  notes.fakes.cmod.call = async (input) => (input.method === 'cmod:partsChanged' || input.method === 'cmod:currentSession' ? null : (asked.push(input.method), 'another'))

  const reloaded = await notes.session()

  expect([reloaded.state.session.draft, asked]).toEqual(['call mum', []])
})

test('a memory value starts from its default after a code reload, and a session value comes back', async () => {
  const notes = notesIn('/work/a')
  const first = await notes.session()
  first.state.memory.isTyping = true
  first.state.session.draft = 'call mum'
  await notes.settle()

  const reloaded = await notes.session()

  expect([reloaded.state.memory.isTyping, reloaded.state.session.draft]).toEqual([false, 'call mum'])
})

test('a memory value change redraws the pane', async () => {
  const fake = fakeClaude({ name: 'other', root })
  const redraws: string[] = []
  fake.claude.ui.invalidate = (event) => {
    redraws.push(event)
  }
  const lifecycle = createLifecycle(
    defineMod({
      name: 'other',
      state: { memory: { changed: [] as string[] } },
      setup(mod) {
        mod.panes.add({ id: 'files', title: 'Files', render: (drawn) => Text({ children: drawn.state.memory.changed.join(',') }) })
      },
    }),
  )
  const filesPane = { surface: 'terminal', component: 'Pane', requestId: 'files', props: { title: 'Files', isFocused: false, bodyColumns: 80, placement: 'dock' } }
  await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  fake.shown.openPanes.add('files')
  await fire(lifecycle, 'ui.render', filesPane, prompt)
  await fake.settle()
  redraws.length = 0

  ;(lifecycle.mod as Mod<{ memory: { changed: string[] } }>).state.memory.changed = ['README.md']

  expect(redraws).toEqual(['ui.render'])
  expect(textOf(await fire(lifecycle, 'ui.render', filesPane, prompt))).toBe('README.md')
})

test('a state change while every pane of the mod is closed asks Claude Code for no redraw', async () => {
  const fake = fakeClaude({ name: 'other', root })
  const redraws: string[] = []
  fake.claude.ui.invalidate = (event) => {
    redraws.push(event)
  }
  const lifecycle = createLifecycle(
    defineMod({
      name: 'other',
      state: { memory: { changed: [] as string[] } },
      setup(mod) {
        mod.panes.add({ id: 'files', title: 'Files', render: (drawn) => Text({ children: drawn.state.memory.changed.join(',') }) })
      },
    }),
  )
  await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  await fake.settle()
  redraws.length = 0

  ;(lifecycle.mod as Mod<{ memory: { changed: string[] } }>).state.memory.changed = ['README.md']
  await fake.settle()

  expect(redraws).toEqual([])
})

test("after the project root changes, the mod reads that project's saved value and redraws", async () => {
  const fake = fakeClaude({ name: 'other', root })
  let projectRoot = '/work/a'
  fake.claude.session.root = async () => projectRoot
  const redraws: string[] = []
  fake.claude.ui.invalidate = (event) => {
    redraws.push(event)
  }
  const lifecycle = createLifecycle(
    defineMod({
      name: 'other',
      state: { project: { expanded: [] as string[] } },
      setup(mod) {
        mod.panes.add({ id: 'files', title: 'Files', render: (drawn) => Text({ children: drawn.state.project.expanded.join(',') }) })
      },
    }),
  )
  const filesPane = { surface: 'terminal', component: 'Pane', requestId: 'files', props: { title: 'Files', isFocused: false, bodyColumns: 80, placement: 'dock' } }
  await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  fake.shown.openPanes.add('files')
  await fire(lifecycle, 'ui.render', filesPane, prompt)
  await fake.settle()
  ;(lifecycle.mod as Mod<{ project: { expanded: string[] } }>).state.project.expanded = ['src']
  projectRoot = '/work/b'
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  redraws.length = 0

  projectRoot = '/work/a'
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect(redraws).toEqual(['ui.render'])
  expect(textOf(await fire(lifecycle, 'ui.render', filesPane, prompt))).toBe('src')
})

function folderPane() {
  const fake = fakeClaude({ name: 'other', root })
  const session = { root: '/work/a', cwd: '/work/a' }
  fake.claude.session.root = async () => session.root
  fake.claude.session.cwd = async () => session.cwd
  const redraws: string[] = []
  const redrawnFolders: string[] = []
  fake.claude.ui.invalidate = (event) => {
    redraws.push(event)
    redrawnFolders.push(`${sessions.current.project} ${sessions.current.cwd}`)
  }
  const moves: CwdChange[] = []
  const lifecycle = createLifecycle(
    defineMod({
      name: 'other',
      state: { project: { expanded: [] as string[] } },
      setup(mod) {
        mod.panes.add({ id: 'files', title: 'Files', render: () => Text({ children: `${sessions.current.project} ${sessions.current.cwd}` }) })
        sessions.current.onCwdChange((change) => void moves.push(change))
      },
    }),
  )
  const filesPane = { surface: 'terminal', component: 'Pane', requestId: 'files', props: { title: 'Files', isFocused: false, bodyColumns: 80, placement: 'dock' } }
  const drawn = async () => textOf(await fire(lifecycle, 'ui.render', filesPane, prompt))
  const start = async () => {
    await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
    fake.shown.openPanes.add('files')
    await drawn()
    await fake.settle()
  }
  return { fake, lifecycle, session, redraws, redrawnFolders, moves, start, drawn }
}

const movedTo = (oldCwd: string, newCwd: string): CwdChange => ({ session: SessionId.parse('test-session'), cwd: newCwd, previous: oldCwd })

const cd = (args: string) => ({ command: 'cd', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })

test('a Bash cd moves the current session cwd and redraws the pane', async () => {
  const { lifecycle, session, redraws, start, drawn } = folderPane()
  await start()
  redraws.length = 0
  session.cwd = '/work/a/lib'

  await fire(lifecycle, 'classic.PostToolUse', { ...postToolUse, tool_name: 'Bash', tool_input: { command: 'cd lib' } }, {})

  expect(sessions.current.cwd).toBe('/work/a/lib')
  expect(redraws).toEqual(['ui.render'])
  expect(await drawn()).toBe('/work/a /work/a/lib')
})

test('a Bash cd in a command that fails still moves the current session cwd', async () => {
  const { lifecycle, session, redraws, start, drawn } = folderPane()
  await start()
  redraws.length = 0
  session.cwd = '/work/a/lib'

  await fire(lifecycle, 'classic.PostToolUseFailure', { ...postToolUse, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'cd lib && make' }, error: 'make: *** No targets.' }, {})

  expect(sessions.current.cwd).toBe('/work/a/lib')
  expect(redraws).toEqual(['ui.render'])
  expect(await drawn()).toBe('/work/a /work/a/lib')
})

test('a PowerShell cd moves the current session cwd', async () => {
  const { lifecycle, session, redraws, start, drawn } = folderPane()
  await start()
  redraws.length = 0
  session.cwd = '/work/a/lib'

  await fire(lifecycle, 'classic.PostToolUse', { ...postToolUse, tool_name: 'PowerShell', tool_input: { command: 'Set-Location lib' } }, {})

  expect(sessions.current.cwd).toBe('/work/a/lib')
  expect(redraws).toEqual(['ui.render'])
  expect(await drawn()).toBe('/work/a /work/a/lib')
})

test("a /cd fires the mod's CwdChanged hook with the old and new folder", async () => {
  const { lifecycle, session, moves, start, drawn } = folderPane()
  await start()
  session.root = '/work/b'
  session.cwd = '/work/b'

  await fire(lifecycle, 'command.run', cd('../b'), {})

  expect(moves).toEqual([movedTo('/work/a', '/work/b')])
  expect(await drawn()).toBe('/work/b /work/b')
})

test('after /cd a pane that draws the session cwd shows the new folder', async () => {
  const { lifecycle, session, redrawnFolders, start } = folderPane()
  await start()
  redrawnFolders.length = 0
  session.root = '/work/b'
  session.cwd = '/work/b'

  await fire(lifecycle, 'command.run', cd('../b'), {})
  session.cwd = '/work/b/lib'
  await fire(lifecycle, 'classic.PostToolUse', { ...postToolUse, tool_name: 'Bash', tool_input: { command: 'cd lib' } }, {})

  expect(redrawnFolders).toEqual(['/work/b /work/b', '/work/b /work/b/lib'])
})

test('after /cd while Claude Code still reports the old cwd, the pane redraws once with the new root as the session cwd', async () => {
  const { lifecycle, session, redrawnFolders, moves, start } = folderPane()
  await start()
  redrawnFolders.length = 0
  session.root = '/work/b'

  await fire(lifecycle, 'command.run', cd('../b'), {})

  expect(redrawnFolders).toEqual(['/work/b /work/b'])
  expect(moves).toEqual([movedTo('/work/a', '/work/b')])
})

test('a Bash call between /cd and the next prompt keeps the session cwd on the new root', async () => {
  const { lifecycle, session, moves, start } = folderPane()
  await start()
  session.root = '/work/b'
  await fire(lifecycle, 'command.run', cd('../b'), {})

  await fire(lifecycle, 'classic.PostToolUse', { ...postToolUse, tool_name: 'Bash', tool_input: { command: 'ls' } }, {})

  expect([sessions.current.project, sessions.current.cwd]).toEqual(['/work/b', '/work/b'])
  expect(moves).toEqual([movedTo('/work/a', '/work/b')])

  session.cwd = '/work/b'
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect(moves).toEqual([movedTo('/work/a', '/work/b')])
})

test('a Bash cd back to the old folder during the lag shows on the next prompt', async () => {
  const { lifecycle, session, moves, start } = folderPane()
  await start()
  session.root = '/work/b'
  await fire(lifecycle, 'command.run', cd('../b'), {})
  await fire(lifecycle, 'classic.PostToolUse', { ...postToolUse, tool_name: 'Bash', tool_input: { command: 'cd /work/a' } }, {})

  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect([sessions.current.project, sessions.current.cwd]).toEqual(['/work/b', '/work/a'])
  expect(moves).toEqual([movedTo('/work/a', '/work/b'), movedTo('/work/b', '/work/a')])
})

test('a /cd the user cancels after a Bash cd out of the project keeps the session cwd where the Bash cd left it', async () => {
  const { lifecycle, session, moves, start } = folderPane()
  await start()
  session.cwd = '/tmp'
  await fire(lifecycle, 'classic.PostToolUse', { ...postToolUse, tool_name: 'Bash', tool_input: { command: 'cd /tmp' } }, {})

  await fire(lifecycle, 'command.run', cd('../b'), {})

  expect([sessions.current.project, sessions.current.cwd]).toEqual(['/work/a', '/tmp'])
  expect(moves).toEqual([movedTo('/work/a', '/tmp')])
})

test('a Bash cd out of the project after a /cd whose project failed to load moves the current session cwd out of it', async () => {
  const { fake, lifecycle, session, moves, start } = folderPane()
  const storeGet = fake.claude.store.get
  let isStoreLocked = false
  fake.claude.store.get = async (key) => (isStoreLocked ? Promise.reject(new Error('the store file is locked')) : storeGet(key))
  await start()
  session.root = '/work/b'
  isStoreLocked = true
  await fire(lifecycle, 'command.run', cd('../b'), {})
  isStoreLocked = false
  session.cwd = '/tmp'

  await fire(lifecycle, 'classic.PostToolUse', { ...postToolUse, tool_name: 'Bash', tool_input: { command: 'cd /tmp' } }, {})

  expect([sessions.current.project, sessions.current.cwd]).toEqual(['/work/b', '/tmp'])
  expect(moves).toEqual([movedTo('/work/a', '/tmp')])
})

test('a Bash cd fires CwdChanged', async () => {
  const { lifecycle, session, moves, start } = folderPane()
  await start()
  session.cwd = '/work/a/lib'

  await fire(lifecycle, 'classic.PostToolUse', { ...postToolUse, tool_name: 'Bash', tool_input: { command: 'cd lib' } }, {})
  await fire(lifecycle, 'classic.PostToolUse', { ...postToolUse, tool_name: 'Bash', tool_input: { command: 'ls' } }, {})

  expect(moves).toEqual([movedTo('/work/a', '/work/a/lib')])
})

test('two overlapping Bash calls fire CwdChanged once', async () => {
  const { lifecycle, session, moves, start } = folderPane()
  await start()
  session.cwd = '/work/a/lib'
  const bash = (command: string) => fire(lifecycle, 'classic.PostToolUse', { ...postToolUse, tool_name: 'Bash', tool_input: { command } }, {})

  await Promise.all([bash('cd lib'), bash('ls')])

  expect(moves).toEqual([movedTo('/work/a', '/work/a/lib')])
})

test('a folder move whose project fails to load fires CwdChanged on the retry', async () => {
  const { fake, lifecycle, session, moves, start } = folderPane()
  const storeGet = fake.claude.store.get
  let isStoreLocked = false
  fake.claude.store.get = async (key) => (isStoreLocked ? Promise.reject(new Error('the store file is locked')) : storeGet(key))
  await start()
  session.root = '/work/b'
  session.cwd = '/work/b'
  isStoreLocked = true

  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect([sessions.current.project, sessions.current.cwd]).toEqual(['/work/a', '/work/a'])
  expect(moves).toEqual([])

  isStoreLocked = false
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect([sessions.current.project, sessions.current.cwd]).toEqual(['/work/b', '/work/b'])
  expect(moves).toEqual([movedTo('/work/a', '/work/b')])
})

test('two overlapping folder moves that both fail leave the session cwd at the last loaded folder', async () => {
  const { fake, lifecycle, session, moves, start } = folderPane()
  const storeGet = fake.claude.store.get
  let isStoreLocked = false
  let failLockedReads: () => void = () => undefined
  const lockedReadsFail = new Promise<void>((resolve) => (failLockedReads = resolve))
  fake.claude.store.get = async (key) => {
    if (!isStoreLocked) return storeGet(key)
    await lockedReadsFail
    throw new Error('the store file is locked')
  }
  await start()
  isStoreLocked = true
  session.root = '/work/b'
  session.cwd = '/work/b'
  const first = fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fake.settle()
  session.root = '/work/c'
  session.cwd = '/work/c'
  const second = fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fake.settle()

  failLockedReads()
  await Promise.all([first, second])

  expect([sessions.current.project, sessions.current.cwd]).toEqual(['/work/a', '/work/a'])
  expect(moves).toEqual([])
})

test('a /cd the user cancels moves nothing', async () => {
  const { fake, lifecycle, redraws, moves, start, drawn } = folderPane()
  await start()
  const mod = lifecycle.mod as Mod<{ project: { expanded: string[] } }>
  mod.state.project.expanded = ['src']
  await fake.settle()
  redraws.length = 0

  await fire(lifecycle, 'command.run', cd('../b'), {})

  expect([sessions.current.project, sessions.current.cwd, mod.state.project.expanded]).toEqual(['/work/a', '/work/a', ['src']])
  expect(redraws).toEqual([])
  expect(moves).toEqual([])
  expect(await drawn()).toBe('/work/a /work/a')
})

test('two projects setting one project value keep both', async () => {
  const definition = defineMod({ name: 'other', state: { project: { expanded: [] as string[] } }, setup() {} })
  const first = fakeClaude({ name: 'other', root })
  const sessionIn = async (projectRoot: string) => {
    const fake = fakeClaude({ name: 'other', root })
    Object.assign(fake.claude.store, first.claude.store)
    fake.claude.session.root = async () => projectRoot
    const lifecycle = createLifecycle(definition)
    await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
    return lifecycle.mod as Mod<{ project: { expanded: string[] } }>
  }
  const [inA, inB] = await Promise.all([sessionIn('/work/a'), sessionIn('/work/b')])

  inA.state.project.expanded = ['src']
  inB.state.project.expanded = ['docs']
  await first.settle()

  expect((await sessionIn('/work/a')).state.project.expanded).toEqual(['src'])
  expect((await sessionIn('/work/b')).state.project.expanded).toEqual(['docs'])
})

test("a project whose saved state fails to load leaves the mod in the project it was in, and the next prompt loads it", async () => {
  const fake = fakeClaude({ name: 'other', root })
  let projectRoot = '/work/a'
  fake.claude.session.root = async () => projectRoot
  const storeGet = fake.claude.store.get
  let isStoreLocked = false
  fake.claude.store.get = async (key) => (isStoreLocked ? Promise.reject(new Error('the store file is locked')) : storeGet(key))
  const lifecycle = createLifecycle(defineMod({ name: 'other', state: { project: { expanded: [] as string[] } }, setup() {} }))
  await lifecycle.start(fake.claude, given({ ...pending, name: 'other', isInstalled: true }))
  const mod = lifecycle.mod as Mod<{ project: { expanded: string[] } }>
  mod.state.project.expanded = ['src']
  await fake.settle()
  projectRoot = '/work/b'
  isStoreLocked = true

  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fake.settle()

  expect([sessions.current.project, mod.state.project.expanded]).toEqual(['/work/a', ['src']])
  expect(lifecycle.toasts).toContainEqual({ type: 'error', message: 'Keeps the state of /work/a until the next prompt or folder move', description: 'the store file is locked' })

  isStoreLocked = false
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect([sessions.current.project, mod.state.project.expanded]).toEqual(['/work/b', []])
})

function sessionStartMod() {
  const sources: string[] = []
  const definition = defineMod({
    name: 'demo',
    setup() {
      sessions.current.beforeSessionStart((start) => {
        sources.push(start.source)
        return { note: `demo saw ${start.source}` }
      })
    },
  })
  return { sources, definition }
}

const sessionStart = (source: 'startup' | 'resume') => ({ session_id: 'test-session', transcript_path: '/t', cwd: '/work', hook_event_name: 'SessionStart', source })

const appendedNotes = (fake: ReturnType<typeof fakeClaude>) => fake.calls.filter((call) => call.call === 'session.append').map((call) => (call.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text)

test("an installed mod's SessionStart context reaches Claude Code on a fresh start", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const { sources, definition } = sessionStartMod()
  const lifecycle = createLifecycle(definition)

  const starting = lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  const answer = fire(lifecycle, 'classic.SessionStart', sessionStart('resume'), {})
  await starting
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect(await answer).toEqual({ additionalContext: ['<demo_mod>\ndemo saw resume\n</demo_mod>'] })
  expect(sources).toEqual(['resume'])
  expect(fake.shown.debug.filter((line) => !line.includes(': cmod.call '))).toEqual([])
})

test('a mod that starts after SessionStart passed runs its SessionStart hooks once, and adds its note to the session', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const step = controlledStream()
  installCmod(fake)
  fake.fakes.process.spawn = () => step.stream
  const { sources, definition } = sessionStartMod()
  const lifecycle = createLifecycle(definition)
  await lifecycle.start(fake.claude, given(pending))

  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  step.print('done demo 0.2.0')
  step.exit(0)
  await fake.settle()
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fake.settle()

  expect(sources).toEqual(['startup'])
  expect(appendedNotes(fake)).toEqual(['<demo_mod>\ndemo saw startup\n</demo_mod>'])
  expect(fake.shown.debug.filter((line) => line.includes('SessionStart'))).toEqual([])
})

test('a mod that started before SessionStart runs its SessionStart hooks once', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const { sources, definition } = sessionStartMod()
  const lifecycle = createLifecycle(definition)
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))

  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect(sources).toEqual(['startup'])
})

test('a mod whose install finished before SessionStart runs its SessionStart hooks once, when SessionStart starts it', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  installCmod(fake)
  fake.fakes.process.spawn = () => finished(['done demo 0.2.0'], 0)
  const { sources, definition } = sessionStartMod()
  const lifecycle = createLifecycle(definition)
  await lifecycle.start(fake.claude, given(pending))
  await fake.settle()

  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect(sources).toEqual(['startup'])
})

test('a SessionStart before session.start, as claude -p sends it, passes on at once and replays once the mod starts', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const { sources, definition } = sessionStartMod()
  const lifecycle = createLifecycle(definition)

  expect(await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})).toEqual({})
  expect(sources).toEqual([])

  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fake.settle()

  expect(sources).toEqual(['startup'])
  expect(appendedNotes(fake)).toEqual(['<demo_mod>\ndemo saw startup\n</demo_mod>'])
  expect(fake.shown.debug.filter((line) => !line.includes(': cmod.call '))).toEqual([])
})

test("a mod's start settles once it is active, so session.start and the person's first prompt never wait on the SessionStart it replays", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  let answerNote: (note: string) => void = () => undefined
  const definition = defineMod({
    name: 'demo',
    setup() {
      sessions.current.beforeSessionStart(() => new Promise((resolve) => (answerNote = (note) => resolve({ note }))))
    },
  })
  const lifecycle = createLifecycle(definition)
  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})

  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  const prompt = await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  answerNote('demo saw startup')
  await fake.settle()

  expect(prompt).toEqual({})
  expect(appendedNotes(fake)).toEqual(['<demo_mod>\ndemo saw startup\n</demo_mod>'])
})

test('a SessionStart held past the limit passes on and replays once the mod starts', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const timers: { ms: number; fire: () => void; isCancelled: boolean }[] = []
  fake.fakes.clock.after = (ms, fire) => {
    const made = { ms, fire, isCancelled: false }
    timers.push(made)
    return { cancel: () => (made.isCancelled = true) }
  }
  let finishRead: () => void = () => undefined
  const slowRead = new Promise<void>((resolve) => (finishRead = resolve))
  const { sources, definition } = sessionStartMod()
  const lifecycle = createLifecycle(definition)
  let isAnswered = false

  const starting = lifecycle.start(fake.claude, async () => {
    await slowRead
    return { ...pending, isInstalled: true }
  })
  const answer = fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {}).finally(() => (isAnswered = true))
  await fake.settle()
  timers.find((made) => made.ms === 5_000)?.fire()
  await fake.settle()

  expect(isAnswered).toBe(true)
  expect(await answer).toEqual({})
  expect(sources).toEqual([])

  finishRead()
  await starting
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})
  await fake.settle()

  expect(sources).toEqual(['startup'])
  expect(appendedNotes(fake)).toEqual(['<demo_mod>\ndemo saw startup\n</demo_mod>'])
  expect(fake.shown.debug.filter((line) => !line.includes(': cmod.call '))).toEqual([])
})

test('a SessionStart answered before the limit cancels its timer', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const timers: { ms: number; isCancelled: boolean }[] = []
  fake.fakes.clock.after = (ms) => {
    const made = { ms, isCancelled: false }
    timers.push(made)
    return { cancel: () => (made.isCancelled = true) }
  }
  const { sources, definition } = sessionStartMod()
  const lifecycle = createLifecycle(definition)

  const starting = lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  const answer = fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  await starting

  expect(await answer).toEqual({ additionalContext: ['<demo_mod>\ndemo saw startup\n</demo_mod>'] })
  expect(sources).toEqual(['startup'])
  expect(timers.filter(({ ms }) => ms > 0)).toEqual([{ ms: 5_000, isCancelled: true }])
})

test("a prompt that arrives while a mod that just installed still runs its setup passes on at the start limit, as a SessionStart does, so Claude Code never stops the hook for running past its budget", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  Object.assign(fake.fakes.fs, fakeFiles({ [`${root}/.claude-plugin/plugin.json`]: '{ "name": "demo", "version": "0.2.0" }', [`${root}/package.json`]: '{ "cmod": { "program": "demo" } }' }))
  installCmod(fake)
  fake.fakes.process.spawn = () => finished(['done demo 0.2.0'], 0)
  const timers: { ms: number; fire: () => void }[] = []
  fake.fakes.clock.after = (ms, fire) => {
    if (ms === 0) void Promise.resolve().then(fire)
    else timers.push({ ms, fire })
    return { cancel: () => undefined }
  }
  let finishSetup: () => void = () => undefined
  const slowSetup = new Promise<void>((resolve) => (finishSetup = resolve))
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: () => slowSetup }))
  await lifecycle.start(fake.claude, readPlugin)
  await fake.settle()
  let isAnswered = false

  const answer = fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {}).finally(() => (isAnswered = true))
  await fake.settle()
  timers.find((made) => made.ms === 5_000)?.fire()
  await fake.settle()

  expect(isAnswered).toBe(true)
  expect(await answer).toEqual({})
  finishSetup()
})

test("a hook Claude Code aborts settles a second later even while its route still waits, so Claude Code never counts the mod as a runaway and restarts every mod's hooks", async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      setup(mod) {
        engineOf(mod).router.add('classic.UserPromptSubmit', () => new Promise<never>(() => undefined))
      },
    }),
  )
  await lifecycle.start(fake.claude, given({ ...pending, isInstalled: true }))
  const aborted = new AbortController()

  const answer = lifecycle.route('classic.UserPromptSubmit', promptSubmit as Frozen<Args<'classic.UserPromptSubmit'>>, async () => ({}), aborted.signal)
  aborted.abort(new Error('demo: ran past its 10s budget'))

  await expect(answer).rejects.toThrow('demo: ran past its 10s budget')
})

test('a late SessionStart replay that throws leaves the mod active', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const step = controlledStream()
  installCmod(fake)
  fake.fakes.process.spawn = () => step.stream
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      setup: () =>
        void sessions.current.beforeSessionStart(async () => {
          throw new Error('no session file')
        }),
    }),
  )
  await lifecycle.start(fake.claude, given(pending))

  await fire(lifecycle, 'classic.SessionStart', sessionStart('startup'), {})
  step.print('done demo 0.2.0')
  step.exit(0)
  await fake.settle()
  await fire(lifecycle, 'classic.UserPromptSubmit', promptSubmit, {})

  expect(lifecycle.phase).toBe('active')
  expect(lifecycle.failure).toBeUndefined()
  expect(lifecycle.toasts).toContainEqual({ type: 'error', message: 'The beforeSessionStart listener failed', description: 'no session file' })
})

test('a mod that finishes installing hears the start of the session it installed in once, then the /clear after it', async () => {
  const fake = fakeClaude({ name: 'demo', root })
  const step = controlledStream()
  installCmod(fake)
  fake.fakes.process.spawn = () => step.stream
  const seen: string[] = []
  const lifecycle = createLifecycle(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSessionStart((start) => void seen.push(`${start.source} ${start.session}`))
      },
    }),
  )
  await lifecycle.start(fake.claude, given(pending))

  await fire(lifecycle, 'classic.SessionStart', { ...sessionStart('startup'), session_id: 'first' }, {})
  step.print('done demo 0.2.0')
  step.exit(0)
  await fake.settle()
  await fire(lifecycle, 'classic.SessionStart', { ...sessionStart('startup'), session_id: 'second', source: 'clear' }, {})

  expect(seen).toEqual(['startup first', 'clear second'])
})
