import { expect, test } from 'bun:test'
import type { EngineInterface, HookFailure, On, RenderElement } from 'claude-code'
import { registerCmodPlugin, registerMod, registerPermissionCheck } from '../src/register.js'
import { commands, defineMod, device, DeviceId, sessions, type Device } from '../src/mod.js'
import { permissions } from '../src/jobs/permissions.js'
import { processEvents } from '../src/session/session.js'
import { Message } from '../src/session/context/turn/message/message.js'
import { ToolCall } from '../src/session/context/turn/message/tool-call.js'
import { engineOf } from '../src/runtime/engine.js'
import { conversationMethods } from '../src/runtime/sessions.js'
import type { Hotkeys } from '../src/hotkeys.js'
import { bundleOptions, hotkeyCommand, readSteps } from '../src/records.js'
import { elements, textOf } from '../src/claude-code/testing/fake-elements.js'
import { Text } from '../src/ui/elements.js'
import { messageOf } from '../src/utils/text.js'
import * as markdownSource from '../src/vendor-markdown.js'

type Registration = {
  readonly pattern: string
  readonly hasMatcher: boolean
  readonly matcher?: unknown
  readonly hook: (...args: never[]) => unknown
  caught?: (...args: never[]) => unknown
}

function fakeOn() {
  const registrations: Registration[] = []
  const on = (pattern: unknown, matcherOrHook: unknown, hook?: unknown) => {
    if (typeof pattern !== 'string') throw new Error('the event name passed to on() is not a string literal')
    const hasMatcher = hook !== undefined
    const twin = registrations.find((registration) => registration.pattern === pattern && !registration.hasMatcher)
    if (!hasMatcher && twin !== undefined) throw new Error(`on("${pattern}") is registered twice without a matcher. Register each event once, or give the second a matcher.`)
    const registration: Registration = { pattern, hasMatcher, ...(hasMatcher ? { matcher: matcherOrHook } : {}), hook: (hasMatcher ? hook : matcherOrHook) as Registration['hook'] }
    registrations.push(registration)
    return {
      catch: (handler: (...args: never[]) => unknown) => void (registration.caught = handler),
    }
  }
  return {
    on: on as unknown as On,
    registrations,
    fail(event: string, $: EngineInterface, e: unknown, below: unknown, error: HookFailure, caller = 'engine', called = false): Promise<unknown> {
      const caught = registrations.find((registration) => registration.pattern === event)?.caught
      if (caught === undefined) throw new Error(`on("${event}") has no .catch`)
      const next = Object.assign(async () => (below instanceof Error ? Promise.reject(below) : below), { event, error, called, origin: { plugin: caller } })
      return Promise.resolve((caught as (...args: unknown[]) => unknown)($, e, next))
    },
    dispatch(event: string, $: EngineInterface, e: unknown, below: unknown): Promise<unknown> {
      const chain = registrations.filter((registration) => registration.pattern === event)
      const call = async (index: number, current: unknown): Promise<unknown> => {
        const registration = chain[index]
        if (registration === undefined) return below instanceof Error ? Promise.reject(below) : below
        const next = Object.assign((passed: unknown) => call(index + 1, passed), { event })
        return (registration.hook as (...args: unknown[]) => unknown)($, current, next)
      }
      return call(0, e)
    },
  }
}

function engine(files: Record<string, string>, env: Record<string, string> = { HOME: '/home/test' }) {
  const shown = { logs: [] as string[] }
  const store = new Map<string, unknown>()
  const under = (folder: string) => Object.keys(files).filter((path) => path.startsWith(`${folder}/`))
  const kindOf = (path: string) => (files[path] !== undefined ? 'file' : 'dir')
  const $ = {
    plugin: { name: 'demo', root: '/plugins/demo' },
    ui: {
      log: (text: string, options?: { to?: string }) => (options?.to === 'debug' ? undefined : shown.logs.push(text)),
      invalidate: () => undefined,
      resolve: () => elements,
    },
    fs: {
      exists: async (path: string) => files[path] !== undefined || under(path).length > 0,
      stat: async (path: string) => ({ kind: kindOf(path) }),
      read: async (path: string) => files[path],
      list: async (folder: string) => [...new Set(under(folder).map((path) => path.slice(folder.length + 1).split('/')[0] as string))].map((name) => ({ name, kind: kindOf(`${folder}/${name}`) })),
    },
    store: {
      get: async (key: string) => store.get(key),
      set: async (key: string, value: unknown) => store.set(key, value),
    },
    env: { get: async (name: string) => env[name] },
    config: { list: async () => [] },
    settings: { read: async () => ({}) },
    session: { surfaces: async () => ['terminal'], id: async () => 'session-1', root: async () => '/work/app', cwd: async () => '/work/app', model: async () => 'test-model', usage: async () => ({ startedAt: 0, context: { window: 200000 }, rateLimits: [] }), info: async () => ({ transcriptPath: '/home/test/.claude/projects/-work-app/session-1.jsonl' }) },
    clock: { now: async () => 0, every: () => ({ cancel: () => undefined }), after: () => ({ cancel: () => undefined }) },
  } as unknown as EngineInterface
  return { $, shown }
}

declare function setTimeout(run: () => void, ms: number): unknown
declare function clearTimeout(timer: unknown): void

function keepTime($: EngineInterface): void {
  Object.assign($.clock, {
    after: (ms: number, run: () => void) => {
      const timer = setTimeout(run, ms)
      return { cancel: () => clearTimeout(timer) }
    },
  })
}

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const demo = defineMod({
  name: 'demo',
  setup() {
    sessions.current.beforeToolBatch((batch) => ({ note: `demo saw ${batch.calls.map((call) => call.name).join(', ')}` }))
  },
})

const files = {
  '/plugins/demo/.claude-plugin/plugin.json': '{ "name": "demo", "version": "1.0.0" }',
  '/plugins/demo/package.json': '{ "dependencies": { "@cmodjs/core": "^0.1.1" } }',
  '/home/test/.local/share/cmod/records/demo.json': JSON.stringify({
    name: 'demo',
    version: '1.0.0',
    root: '/plugins/demo',
    installedAt: '2026-10-05T00:00:00.000Z',
    scriptsSha256: '',
    uninstall: null,
    program: null,
  }),
}

test('a mod with hotkeys registers command.describe for its own hotkey commands by name, and a mod without hotkeys registers none', () => {
  const withHotkeys = fakeOn()
  const bare = fakeOn()

  registerMod(withHotkeys.on, defineMod({ name: 'demo', hotkeys: { cycle: { title: 'Switch mode', default: 'shift+tab' }, peek: { title: 'Peek' } }, setup: () => undefined }), {})
  registerMod(bare.on, defineMod({ name: 'bare', setup: () => undefined }), {})

  expect(withHotkeys.registrations.filter((registration) => registration.pattern === 'command.describe').map((registration) => registration.matcher)).toEqual([{ command: ['demo--cycle', 'demo--peek'] }])
  expect(bare.registrations.map((registration) => registration.pattern)).not.toContain('command.describe')
})

test("a mod's command.describe hook hides its hotkey command before the mod has started", async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  registerMod(fake.on, defineMod({ name: 'demo', hotkeys: { cycle: { title: 'Switch mode', default: 'shift+tab' } }, setup: () => undefined }), {})

  const described = await fake.dispatch('command.describe', $, { command: 'demo--cycle', description: 'Switch mode', isHidden: false, immediate: true, provider: { plugin: 'demo@market', tier: 'user' } }, { description: 'Switch mode', isHidden: false })

  expect(described).toEqual({ description: 'Switch mode', isHidden: true })
})

test("a mod's command.describe hook that throws still answers its hotkey command hidden, so the typeahead never lists it", async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  registerMod(fake.on, defineMod({ name: 'demo', hotkeys: { cycle: { title: 'Switch mode', default: 'shift+tab' } }, setup: () => undefined }), {})

  const described = await fake.fail('command.describe', $, { command: 'demo--cycle', description: 'Switch mode', isHidden: false, immediate: true, provider: { plugin: 'demo@market', tier: 'user' } }, { description: 'Switch mode', isHidden: false }, { kind: 'throw', message: 'the hook read past its input', budget: 1000 })

  expect(described).toEqual({ description: 'Switch mode', isHidden: true })
})

test('a mod with no panes, styles, toasts, or listeners registers 43 Claude Code events once each and no permission check, and the cmod plugin 54', () => {
  const bare = fakeOn()
  const cmod = fakeOn()

  registerMod(bare.on, defineMod({ name: 'bare', setup: () => undefined }), {})
  registerCmodPlugin(cmod.on, defineMod({ name: 'cmod', setup: () => undefined }), {})

  const everyMod = [
    'session.start',
    'classic.Setup',
    'classic.SessionStart',
    'classic.SessionEnd',
    'classic.UserPromptSubmit',
    'classic.UserPromptExpansion',
    'classic.InstructionsLoaded',
    'classic.ConfigChange',
    'classic.DirectoryAdded',
    'classic.PreModelSwitch',
    'classic.PostModelSwitch',
    'classic.PermissionDenied',
    'classic.PostToolUse',
    'classic.PostToolUseFailure',
    'classic.PostToolBatch',
    'classic.MessageDisplay',
    'classic.SubagentStart',
    'classic.SubagentStop',
    'classic.TaskCreated',
    'classic.TaskCompleted',
    'classic.TeammateIdle',
    'classic.Elicitation',
    'classic.ElicitationResult',
    'classic.Notification',
    'classic.PreCompact',
    'classic.PostCompact',
    'classic.Stop',
    'classic.StopFailure',
    'classic.WorktreeCreate',
    'classic.WorktreeRemove',
    'tool.call',
    'tool.list',
    'prompt.submit',
    'prompt.context',
    'command.run',
    'session.measure',
    'skill.prompt',
    'ui.press',
    'ui.scroll',
    'ui.close',
    'cmod.call',
    'session.compact',
    'ui.render',
  ]
  expect(bare.registrations.map((registration) => registration.pattern)).toEqual(everyMod)
  expect(cmod.registrations.map((registration) => registration.pattern)).toEqual([...everyMod, 'session.append', 'session.receive', 'session.end', 'agent.spawn', 'tool.offer', 'agent.offer', 'prompt.attachment', 'turn.start', 'turn.step', 'turn.complete', 'ui.press'])
  expect([bare.registrations.length, cmod.registrations.length]).toEqual([43, 54])
})

test("a model's streamed response passes through the cmod plugin piece by piece, unchanged", async () => {
  const cmod = fakeOn()
  registerCmodPlugin(cmod.on, defineMod({ name: 'cmod', setup: () => undefined }), {})
  const hook = cmod.registrations.find((registration) => registration.pattern === 'turn.step')?.hook as unknown as (...args: unknown[]) => AsyncGenerator<string, string>
  const response = async function* () {
    yield 'The '
    yield 'build passed.'
    return 'whole response'
  }

  const stream = hook({}, { turnId: 'turn-1', index: 0 }, response)

  expect([await stream.next(), await stream.next(), await stream.next()]).toEqual([{ done: false, value: 'The ' }, { done: false, value: 'build passed.' }, { done: true, value: 'whole response' }])
})

test("the cmod plugin's ui.render matches only the components it draws, so its redraws never reach the transcript, and a mod's matches only the components core draws for a mod", () => {
  const mod = fakeOn()
  const cmod = fakeOn()

  registerMod(mod.on, defineMod({ name: 'demo', setup: () => undefined }), {})
  registerCmodPlugin(cmod.on, defineMod({ name: 'cmod', setup: () => undefined }), {})

  const drawing = (registrations: readonly Registration[]) => registrations.find((registration) => registration.pattern === 'ui.render')
  expect(drawing(mod.registrations)?.matcher).toEqual({ component: ['AbovePrompt', 'Pane', 'UserMessage', 'AssistantMessage', 'ToolUse', 'ToolResult', 'InfoNotice', 'ToolGroup', 'ToolProgress', 'CommandOutput', 'AskUserQuestion', 'Spinner', 'TurnDuration'] })
  expect(drawing(cmod.registrations)?.matcher).toEqual({ component: ['AbovePrompt', 'PromptHint', 'SessionMode', 'Spinner', 'TurnDuration', 'Pane', 'UserMessage', 'AssistantMessage'] })
})

test("a redraw of the prompt hint, the session mode, or the status line reaches only the cmod plugin's worker, and a toast's band every mod's", () => {
  const chain = registeredChain(['cmod', 'other', 'third'])
  const render = (component: string) => hearersOf(chain, 'ui.render', { surface: 'terminal', component, requestId: 'r1', props: {} })

  expect([render('PromptHint'), render('SessionMode'), render('StatusLine'), render('AbovePrompt'), render('ToolUse')]).toEqual([['cmod'], ['cmod'], [], ['cmod', 'other', 'third'], ['other', 'third']])
})

const isMatched = (matcher: unknown, value: unknown): boolean => {
  if (matcher instanceof RegExp) return true
  if (Array.isArray(matcher)) return matcher.some((each) => isMatched(each, value))
  if (typeof matcher !== 'object' || matcher === null) return matcher === value
  return typeof value === 'object' && value !== null && Object.entries(matcher).every(([key, wanted]) => isMatched(wanted, (value as Record<string, unknown>)[key]))
}

const hearersOf = (chain: Readonly<Record<string, ReturnType<typeof fakeOn>>>, event: string, e: unknown) =>
  Object.keys(chain).filter((name) => chain[name]?.registrations.some((registration) => registration.pattern === event && (!registration.hasMatcher || isMatched(registration.matcher, e))))

const registeredChain = (names: readonly string[], hotkeys: Readonly<Record<string, Hotkeys>> = {}) =>
  Object.fromEntries(
    names.map((name) => {
      const plugin = fakeOn()
      const register = name === 'cmod' ? registerCmodPlugin : registerMod
      const declared = hotkeys[name]
      register(plugin.on, defineMod({ name, ...(declared === undefined ? {} : { hotkeys: declared }), setup: () => undefined }), {})
      return [name, plugin]
    }),
  )

test("a command.describe pass reaches a worker only for that mod's own hotkey commands, because Claude Code 2.1.332 compares a string matcher before the hop and passes every RegExp", () => {
  const chain = registeredChain(['cmod', 'other', 'demo'], { cmod: { sidebar: { title: 'Sidebar' }, settings: { title: 'Settings' } }, demo: { cycle: { title: 'Switch mode' } } })
  const listed = [...Array.from({ length: 188 }, (_, index) => `skill-${index}`), hotkeyCommand('cmod', 'sidebar'), hotkeyCommand('cmod', 'settings'), hotkeyCommand('demo', 'cycle')]

  const hops = listed.map((command) => [command, hearersOf(chain, 'command.describe', { command, description: '', isHidden: false, immediate: true, provider: { plugin: 'cmod', tier: 'user' } })] as const).filter(([, hearers]) => hearers.length > 0)

  expect(hops).toEqual([
    [hotkeyCommand('cmod', 'sidebar'), ['cmod']],
    [hotkeyCommand('cmod', 'settings'), ['cmod']],
    [hotkeyCommand('demo', 'cycle'), ['demo']],
  ])
})

test('a cmod.call runs the hook of the mod it names only, never every mod in the chain', () => {
  const chain = registeredChain(['cmod', 'other', 'third'])

  expect([hearersOf(chain, 'cmod.call', { to: 'third', method: 'cmod:draw', input: null }), hearersOf(chain, 'cmod.call', { to: 'cmod', method: 'cmod:changed', input: {} }), hearersOf(chain, 'cmod.call', { to: 'missing', method: 'list', input: null })]).toEqual([['third'], ['cmod'], []])
})

test('registerPermissionCheck registers tool.check and PermissionRequest once each', () => {
  const fake = fakeOn()

  registerMod(fake.on, demo, {})
  registerPermissionCheck(fake.on)

  expect(fake.registrations.map((registration) => registration.pattern).slice(-2)).toEqual(['tool.check', 'classic.PermissionRequest'])
})

test('every hook registerMod and registerPermissionCheck add after session.start carries a .catch', () => {
  const fake = fakeOn()

  registerMod(fake.on, demo, {})
  registerPermissionCheck(fake.on)

  expect(fake.registrations.filter((registration) => registration.caught === undefined).map((registration) => registration.pattern)).toEqual(['session.start'])
})

test('a hook Claude Code stopped shows its failure, and the event goes on as if the mod were not there', async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  await $.store.set('cmod:announced', { version: '1.0.0', added: [] })
  registerMod(fake.on, demo, {})
  await fake.dispatch('session.start', $, {}, {})
  const below = { additionalContext: ['from below'] }

  let redraws = 0
  Object.assign($.ui, { invalidate: () => void (redraws += 1) })
  keepTime($)

  const timedOut = await fake.fail('classic.PostToolBatch', $, {}, below, { kind: 'timeout', budget: 1000 })
  await settled()
  const drawnOnce = redraws
  await fake.fail('classic.PostToolBatch', $, {}, below, { kind: 'timeout', budget: 1000 })
  const reentered = await fake.fail('classic.Stop', $, {}, below, ({ kind: 're-entry', budget: 1000 } as unknown as HookFailure))
  await settled()
  const shown = textOf((await fake.dispatch('ui.render', $, abovePrompt, prompt)) as RenderElement)

  expect([timedOut, reentered]).toEqual([below, below])
  expect([drawnOnce > 0, redraws]).toEqual([true, drawnOnce])
  expect(shown).toContain('Claude Code stopped its PostToolBatch hook')
  expect(shown).not.toContain('Stop hook')
})

const releasedPress = { plugin: 'cmod', element: 'demo/items:open', component: 'Pane', requestId: 'sidebar', surface: 'terminal' }

const released = new Error('ui.press/ui.input/ui.select: no handler is held under handle 5483')

test('a press on a drawing Claude Code already let go of shows the person no failure, because it failed beneath the mod, and the failure passes on', async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  await $.store.set('cmod:announced', { version: '1.0.0', added: [] })
  registerMod(fake.on, demo, {})
  await fake.dispatch('session.start', $, {}, {})

  const pressed = await fake.dispatch('ui.press', $, releasedPress, released).catch(messageOf)
  const caught = await fake.fail('ui.press', $, releasedPress, released, { kind: 'throw', message: released.message, budget: 1000 }, 'engine', true).catch(messageOf)
  const shown = textOf((await fake.dispatch('ui.render', $, abovePrompt, prompt)) as RenderElement)

  expect([pressed, caught]).toEqual([released.message, released.message])
  expect(shown).not.toContain('stopped')
})

test("the cmod plugin hears a press on what another mod drew, marks the session touched for 30 s, and lets the press through unchanged, and a mod hears no press but its own", async () => {
  const mod = fakeOn()
  const cmod = fakeOn()
  const { $ } = engine(files)
  const rests: number[] = []
  Object.assign($.clock, { after: (ms: number) => (rests.push(ms), { cancel: () => undefined }) })
  await $.store.set('cmod:announced', { version: '1.0.0', added: [] })
  registerMod(mod.on, demo, {})
  registerCmodPlugin(cmod.on, defineMod({ name: 'cmod', setup: () => undefined }), {})
  await cmod.dispatch('session.start', $, {}, {})
  const foreign = { plugin: 'other', element: 'other/block:open', component: 'Pane', requestId: 'reply', surface: 'terminal' }
  const heard = (chain: ReturnType<typeof fakeOn>) => chain.registrations.filter((registration) => registration.pattern === 'ui.press' && registration.hasMatcher).map((registration) => registration.matcher)
  const before = rests.filter((ms) => ms === 30_000).length

  const answer = await cmod.registrations.find((registration) => registration.pattern === 'ui.press' && registration.hasMatcher)?.hook({} as never, foreign as never, Object.assign(async (passed: unknown) => ({ passed }), { event: 'ui.press' }) as never)

  expect([heard(cmod), heard(mod)]).toEqual([[{ plugin: '*' }], []])
  expect(answer).toEqual({ passed: foreign })
  expect(rests.filter((ms) => ms === 30_000).length).toBeGreaterThan(before)
})

test('a press on a button of the cmod plugin itself runs its handler once, though two hooks hear it', async () => {
  const cmod = fakeOn()
  const { $ } = engine(files)
  await $.store.set('cmod:announced', { version: '1.0.0', added: [] })
  let ran = 0
  registerCmodPlugin(cmod.on, defineMod({ name: 'cmod', setup: (mod) => void engineOf(mod).router.add('ui.press', async (e, next) => (ran++, next(e))) }), {})
  await cmod.dispatch('session.start', $, {}, {})
  await settled()

  await cmod.dispatch('ui.press', $, { ...releasedPress, element: 'cmod/block:open' }, { element: 'cmod/block:open' })

  expect(ran).toBe(1)
})

test('a hook that fails on its own after the hooks beneath it failed still shows its own failure', async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  await $.store.set('cmod:announced', { version: '1.0.0', added: [] })
  registerMod(fake.on, demo, {})
  await fake.dispatch('session.start', $, {}, {})
  keepTime($)

  await fake.fail('ui.press', $, releasedPress, released, { kind: 'throw', message: 'the press handler read past the list', budget: 1000 }, 'engine', true).catch(messageOf)
  await settled()
  const shown = textOf((await fake.dispatch('ui.render', $, abovePrompt, prompt)) as RenderElement)

  expect(shown).toContain('Claude Code stopped its ui.press hook')
  expect(shown).toContain('the press handler read past the list')
})

test('a before ask that reaches the mod inside its own hook answers nothing and shows no failure', async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  const guard = defineMod({ name: 'demo', setup: () => void sessions.current.beforeToolCall(() => undefined, { onFailure: 'refuse' }) })
  registerMod(fake.on, guard, {})
  await fake.dispatch('session.start', $, {}, {})
  const ask = { to: 'demo', method: conversationMethods.before, input: { session: 'session-1', event: ToolCall, change: { type: Message, message: { id: 't1', at: '', type: ToolCall, session: 'session-1', context: 1, callId: 't1', name: 'Bash', input: {}, cwd: '/work/app', files: { read: [], changed: [] } } } } }

  expect(await fake.fail('cmod.call', $, ask, { deny: 'unanswered' }, ({ kind: 're-entry', budget: 1000 } as unknown as HookFailure), 'cmod')).toEqual({ value: null })
  expect(textOf((await fake.dispatch('ui.render', $, abovePrompt, prompt)) as RenderElement)).not.toContain('stopped')
})

test('a permission check, a permission dialog, or a command whose hook Claude Code stopped is refused in its own answer, and the permissions job denies', async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  Object.assign($, { command: { list: async () => [{ name: 'deploy', source: 'plugin' }] } })
  const guard = defineMod({
    name: 'demo',
    setup() {
      sessions.current.beforePermissionCheck({ name: 'Bash', decision: 'allow' }, () => undefined, { onFailure: 'refuse' })
      sessions.current.beforePermissionRequest(() => undefined)
      commands.beforeRun({ name: 'deploy', source: 'plugin' }, () => undefined, { onFailure: 'refuse' })
    },
  })
  registerMod(fake.on, guard, {})
  registerPermissionCheck(fake.on)
  await fake.dispatch('session.start', $, {}, {})
  const stopped: HookFailure = { kind: 'timeout', budget: 1000 }
  const checked = (tool: string) => ({ tool, input: {}, tool_use_id: 'toolu_1' })

  expect(await fake.fail('tool.check', $, checked('Bash'), { decision: 'allow' }, stopped)).toEqual({ decision: 'deny', reason: 'demo: it ran past the 10 s Claude Code gives a hook' })
  expect(await fake.fail('tool.check', $, checked('Read'), { decision: 'allow' }, stopped)).toEqual({ decision: 'allow' })
  expect(await fake.fail('classic.PermissionRequest', $, { session_id: 'session-1', cwd: '/work/app', tool_name: 'Bash', tool_input: {} }, {}, stopped)).toEqual({ decision: { behavior: 'deny', message: 'demo: it ran past the 10 s Claude Code gives a hook' } })
  expect(await fake.fail('command.run', $, { command: 'deploy', args: '', origin: { kind: 'composer' } }, { text: 'Deployed' }, stopped)).toEqual({ text: 'demo: it ran past the 10 s Claude Code gives a hook' })
  expect(await fake.fail('command.run', $, { command: 'status', args: '', origin: { kind: 'composer' } }, { text: 'Clean' }, stopped)).toEqual({ text: 'Clean' })
})

test('a permissions job whose hook Claude Code stopped denies the call', async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  registerMod(fake.on, defineMod({ name: 'demo', setup: (mod) => mod.use(permissions({ deny: [{ command: 'git push --force' }] })) }), {})
  registerPermissionCheck(fake.on)
  await fake.dispatch('session.start', $, {}, {})

  expect(await fake.fail('tool.check', $, { tool: 'Read', input: {}, tool_use_id: 'toolu_1' }, { decision: 'allow' }, { kind: 'throw', message: 'its hooks worker ended', budget: 1000 })).toEqual({
    decision: 'deny',
    reason: 'Claude Code stopped the permissions job of demo, so it denies the call: its hooks worker ended',
  })
})

test("a before ask whose hook Claude Code stopped still refuses for a listener with onFailure: 'refuse'", async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  Object.assign($, { cmod: { call: async () => null } })
  const guard = defineMod({
    name: 'demo',
    setup() {
      sessions.current.beforeToolCall({ name: 'Bash' }, () => undefined, { onFailure: 'refuse' })
      sessions.current.beforeToolCall({ name: 'Read' }, () => undefined)
    },
  })
  registerMod(fake.on, guard, {})
  await fake.dispatch('session.start', $, {}, {})
  const ask = (name: string) => ({ to: 'demo', method: conversationMethods.before, input: { session: 'session-1', event: ToolCall, change: { type: Message, message: { id: 't1', at: '', type: ToolCall, session: 'session-1', context: 1, callId: 't1', name, input: {}, cwd: '/work/app', files: { read: [], changed: [] } } } } })

  const bash = await fake.fail('cmod.call', $, ask('Bash'), { deny: 'unanswered' }, { kind: 'throw', message: 'boom', budget: 1000 }, 'cmod')
  const read = await fake.fail('cmod.call', $, ask('Read'), { deny: 'unanswered' }, { kind: 'throw', message: 'boom', budget: 1000 }, 'cmod')

  expect([bash, read]).toEqual([{ value: { refuse: 'demo: boom' } }, { value: null }])
})

test("a model switch whose hook Claude Code stopped is refused for a beforeModelChange listener with onFailure: 'refuse'", async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  const keepsOpus = defineMod({ name: 'demo', setup: () => void sessions.current.beforeModelChange({ model: /haiku/ }, () => undefined, { onFailure: 'refuse' }) })
  registerMod(fake.on, keepsOpus, {})
  await fake.dispatch('session.start', $, {}, {})
  const switched = (to_model: string) => ({ session_id: 'session-1', cwd: '/work/app', from_model: 'opus', to_model, source: 'command', context_tokens: 0, prompt_cache_warm: true, cache_ttl: '5m', estimated_cache_write_usd: 0 })

  const toHaiku = await fake.fail('classic.PreModelSwitch', $, switched('haiku'), {}, { kind: 'timeout', budget: 1000 })
  const toSonnet = await fake.fail('classic.PreModelSwitch', $, switched('sonnet'), {}, { kind: 'timeout', budget: 1000 })

  expect([toHaiku, toSonnet]).toEqual([{ permissionDecision: 'deny', permissionDecisionReason: 'demo: it ran past the 10 s Claude Code gives a hook' }, {}])
})

test('session.start through the engine chain reads the plugin, runs setup, and announces the mod once', async () => {
  const fake = fakeOn()
  const { $, shown } = engine(files)
  registerMod(fake.on, demo, {})

  await fake.dispatch('session.start', $, {}, {})
  const answer = await fake.dispatch('classic.PostToolBatch', $, { hook_event_name: 'PostToolBatch', session_id: 'session-1', cwd: '/work/app', tool_calls: [{ tool_name: 'Edit', tool_input: { file_path: 'a.ts', old_string: 'a', new_string: 'b' }, tool_response: {}, tool_use_id: 't' }] }, {})

  expect(answer).toEqual({ additionalContext: ['<demo_mod>\ndemo saw Edit\n</demo_mod>'] })
  expect(textOf((await fake.dispatch('ui.render', $, abovePrompt, prompt)) as RenderElement)).toStartWith('>\n✓  demo              Installed')
  expect(shown.logs).toEqual([])
})

test("a store write that meets another Claude Code's lock on the store is tried again, so a busy store fails no write", async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  const set = $.store.set.bind($.store)
  let refusals = 2
  let written: () => void = () => undefined
  const isWritten = new Promise<void>((resolve) => (written = resolve))
  Object.assign($.store, {
    set: async (key: string, value: unknown) => {
      if (refusals > 0) {
        refusals -= 1
        throw new Error('demo@inline: $.store.set failed: Lock file is already being held')
      }
      await set(key, value)
      written()
    },
  })
  registerMod(fake.on, demo, {})

  await fake.dispatch('session.start', $, {}, {})
  await isWritten

  expect([refusals, await $.store.get('cmod:announced')]).toEqual([0, { version: '1.0.0' }])
})

test('a mod starts while the plugins below it start, so its start can wait on one of them', async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  let startBelow = () => undefined as void
  const isBelowStarted = new Promise<void>((resolve) => (startBelow = resolve))
  registerMod(fake.on, defineMod({ name: 'demo', setup: () => isBelowStarted }), {})
  fake.registrations.push({ pattern: 'session.start', hasMatcher: false, hook: (_$: never, e: never, next: (e: unknown) => unknown) => (startBelow(), next(e)) })

  await fake.dispatch('session.start', $, {}, {})

  expect(textOf((await fake.dispatch('ui.render', $, abovePrompt, prompt)) as RenderElement)).toStartWith('>\n✓  demo              Installed')
})

test('a pane opened during setup is drawn again once the mod is active', async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  const drawn: unknown[] = []
  const redraws: string[] = []
  Object.assign($.ui, {
    open: async () => {
      drawn.push(await fake.dispatch('ui.render', $, { surface: 'terminal', component: 'Pane', requestId: 'files', props: { id: 'files' } }, undefined))
      return { isPlaced: true }
    },
    invalidate: (event: string) => redraws.push(event),
    panes: async () => [],
  })
  const opensPane = defineMod({
    name: 'demo',
    async setup(mod) {
      await mod.panes.add({ id: 'files', title: 'Files', render: () => Text({ children: 'src/' }) }).open()
    },
  })
  registerMod(fake.on, opensPane, {})

  await fake.dispatch('session.start', $, {}, {})

  expect(drawn).toEqual([undefined])
  expect(redraws).toContain('ui.render')
})

test('a mod that draws nothing hands the claude drawing back unchanged', async () => {
  const fake = fakeOn()
  const { $ } = engine(files)
  await $.store.set('cmod:announced', '1.0.0')
  registerMod(fake.on, demo, {})
  await fake.dispatch('session.start', $, {}, {})

  const drawn = await fake.dispatch('ui.render', $, abovePrompt, prompt)

  expect(drawn).toBe(prompt)
})

const abovePrompt = { surface: 'terminal', component: 'AbovePrompt', requestId: 'band', props: { hasSurvey: false } }

const prompt = { type: 'Text', children: ['>'] }

const modSkill = { '/plugins/demo/skills/architecture-diagram/SKILL.md': '---\nname: architecture-diagram\n---\nThe mod text.\n' }

const userSkill = { '/home/test/.claude/cmods/demo/skills/architecture-diagram/SKILL.md': '---\nname: architecture-diagram\ndescription: My diagrams\n---\nMy own diagram rules.\n' }

async function registeredDemo(skillFiles: Record<string, string>, env?: Record<string, string>) {
  const fake = fakeOn()
  const all: Record<string, string> = { ...files, ...skillFiles }
  const { $ } = engine(all, env)
  registerMod(fake.on, demo, {})
  await fake.dispatch('session.start', $, {}, {})
  const expand = (skill: string, below: { text: string } = { text: `${baseLine}The mod text.\n` }) => fake.dispatch('skill.prompt', $, { skill, text: below.text }, below)
  return { expand, files: all }
}

const baseLine = 'Base directory for this skill: /plugins/demo/skills/architecture-diagram\n\n'

test("a Skill file in the mod's config folder replaces the Skill's text, without its frontmatter", async () => {
  const { expand } = await registeredDemo({ ...modSkill, ...userSkill })

  expect(await expand('demo:architecture-diagram')).toEqual({ text: `${baseLine}My own diagram rules.\n` })
})

test('the replacement keeps the base directory line', async () => {
  const { expand } = await registeredDemo({ ...modSkill, ...userSkill })

  const answer = (await expand('demo:architecture-diagram')) as { text: string }

  expect(answer.text.startsWith('Base directory for this skill: /plugins/demo/skills/architecture-diagram\n\n')).toBe(true)
})

test("without a file the Skill keeps the mod's text", async () => {
  const { expand } = await registeredDemo(modSkill)
  const below = { text: `${baseLine}The mod text.\n` }

  expect(await expand('demo:architecture-diagram', below)).toBe(below)
})

test("deleting the Skill file brings the mod's text back on the next expansion", async () => {
  const { expand, files: all } = await registeredDemo({ ...modSkill, ...userSkill })
  expect(await expand('demo:architecture-diagram')).toEqual({ text: `${baseLine}My own diagram rules.\n` })
  delete all['/home/test/.claude/cmods/demo/skills/architecture-diagram/SKILL.md']
  const below = { text: `${baseLine}The mod text.\n` }

  expect(await expand('demo:architecture-diagram', below)).toBe(below)
})

test('a Skill of another plugin with the same name is not replaced', async () => {
  const { expand } = await registeredDemo({ ...modSkill, ...userSkill })
  const below = { text: 'The other plugin text.' }

  expect(await expand('other:architecture-diagram', below)).toBe(below)
})

test('a Skill file for a Skill the mod does not ship replaces nothing', async () => {
  const { expand } = await registeredDemo({ ...modSkill, '/home/test/.claude/cmods/demo/skills/commit/SKILL.md': 'My own commit rules.\n' })
  const below = { text: 'The commit text.' }

  expect(await expand('demo:commit', below)).toBe(below)
})

test('a bare Skill name is never replaced', async () => {
  const { expand } = await registeredDemo({ ...modSkill, ...userSkill })
  const below = { text: 'A Skill of the same name from the user or a project.' }

  expect(await expand('architecture-diagram', below)).toBe(below)
})

test('a project Skill file overrides the system Skill file', async () => {
  const { expand } = await registeredDemo({ ...modSkill, ...userSkill, '/work/app/.claude/cmods/demo/skills/architecture-diagram/SKILL.md': 'The team diagram rules.\n' })

  expect(await expand('demo:architecture-diagram')).toEqual({ text: `${baseLine}The team diagram rules.\n` })
})

test('CLAUDE_CONFIG_DIR moves the system tier', async () => {
  const { expand } = await registeredDemo(
    { ...modSkill, ...userSkill, '/profiles/work/cmods/demo/skills/architecture-diagram/SKILL.md': 'Rules from the work profile.\n' },
    { HOME: '/home/test', CLAUDE_CONFIG_DIR: '/profiles/work' },
  )

  expect(await expand('demo:architecture-diagram')).toEqual({ text: `${baseLine}Rules from the work profile.\n` })
})

declare const Bun: {
  Glob: new (pattern: string) => { scan(options: { cwd: string }): AsyncIterable<string> }
  file(path: string): { text(): Promise<string> }
  write(path: string, text: string): Promise<number>
  build(options: {
    entrypoints: string[]
    format: 'esm'
    target: 'browser'
    external: string[]
    define?: Record<string, string>
    minify?: boolean
    plugins?: { name: string; setup(build: { onResolve(options: { filter: RegExp }, resolve: () => { path: string }): void }): void }[]
  }): Promise<{ outputs: { text(): Promise<string> }[] }>
  spawnSync(argv: string[], options?: { cwd: string }): { exitCode: number; stdout: { toString(): string }; stderr: { toString(): string } }
}

const builtVendors = new Map<string, Promise<string>>()

async function bundleOf(entry: string, options: Omit<Parameters<typeof Bun.build>[0], 'entrypoints'>): Promise<string> {
  const folder = `${import.meta.dir}/../node_modules/.bundle-${crypto.randomUUID()}`
  await Bun.write(`${folder}/entry.ts`, entry)
  try {
    const built = await Bun.build({ entrypoints: [`${folder}/entry.ts`], ...options })
    return (await built.outputs[0]?.text()) ?? ''
  } finally {
    Bun.spawnSync(['rm', '-rf', folder])
  }
}

function vendorTheBuildShips(name: 'vendor' | 'vendor-markdown'): Promise<string> {
  const building =
    builtVendors.get(name) ??
    (async () => {
      const core = import.meta.dir.replace(/\/tests$/, '')
      const { scripts } = JSON.parse(await Bun.file(`${core}/package.json`).text()) as { readonly scripts: { readonly build: string } }
      const step = scripts.build.split(' && ').find((command) => command.includes(`src/${name}.ts `)) ?? ''
      if (!step.includes(`--outfile ${name}.js`)) throw new Error(`the build script has no step that writes ${name}.js: ${scripts.build}`)
      const built = `${core}/node_modules/.bundle-${name}.js`
      const ran = Bun.spawnSync(['sh', '-c', step.replace(`--outfile ${name}.js`, `--outfile ${built}`)], { cwd: core })
      if (ran.exitCode !== 0) throw new Error(`${step} failed: ${ran.stderr.toString()}`)
      return built
    })()
  builtVendors.set(name, building)
  return building
}

test('no module a hook loads holds import(), which makes Claude Code refuse the whole hooks module', async () => {
  const src = `${import.meta.dir}/../src`
  const holding: string[] = []
  for await (const path of new Bun.Glob('**/*.{ts,tsx}').scan({ cwd: src })) {
    if (path === 'testing.ts' || path.startsWith('testing/')) continue
    if (/\bimport\s*\(/.test(await Bun.file(`${src}/${path}`).text())) holding.push(path)
  }

  expect(holding).toEqual([])
})

test('only registerPermissionCheck with "approve": true, or a 4.x "approve" permission, brings in an allow, so the bundle of a mod that only refuses passes the plugin directory', async () => {
  const bundled = async (body: string, steps: Record<string, unknown>) => {
    return bundleOf(`import { registerMod, registerPermissionCheck } from '${import.meta.dir}/../src/register.ts'\nexport function register(on) {\n  registerMod(on, { name: 'demo', setup() {} }, {})\n  ${body}\n}\n`, bundleOptions(readSteps({ cmod: steps }) ?? {}))
  }
  const shape = (code: string) => ({
    hearsPermissions: /\(\s*"(tool\.check|PermissionRequest|classic\.PermissionRequest)",/.test(code),
    refuses: /decision:\s*"deny"/.test(code) && /behavior:\s*"deny"/.test(code),
    allows: /(decision|behavior):\s*"allow"|decision:\s*"ask"|updatedPermissions/.test(code),
  })

  expect(shape(await bundled('', { approve: true }))).toEqual({ hearsPermissions: false, refuses: false, allows: false })
  expect(shape(await bundled('registerPermissionCheck(on)', {}))).toEqual({ hearsPermissions: true, refuses: true, allows: false })
  expect(shape(await bundled('registerPermissionCheck(on)', { approve: true }))).toEqual({ hearsPermissions: true, refuses: true, allows: true })
  expect(shape(await bundled('registerPermissionCheck(on)', { permissions: { approve: true } }))).toEqual({ hearsPermissions: true, refuses: true, allows: true })
})

test("a mod that uses nothing bundles under 41 percent of Claude Code's 1 MB hooks module limit, so the rest of the limit stays the mod's own", async () => {
  const vendor = await vendorTheBuildShips('vendor')
  const src = `${import.meta.dir}/../src`
  const code = await bundleOf(`import { defineMod } from '${src}/mod.ts'\nimport { registerMod } from '${src}/register.ts'\nexport function register(on, options) {\n  registerMod(on, defineMod({ name: 'minimal', setup: () => undefined }), options)\n}\n`, {
    ...bundleOptions({}),
    plugins: [{ name: 'the built vendor', setup: (build) => build.onResolve({ filter: /\/vendor\.js$/ }, () => ({ path: vendor })) }],
  })
  const hooksModuleLimit = 1_048_576

  expect(code).toContain('"session.start"')
  expect(code.length).toBeLessThan((hooksModuleLimit * 41) / 100)
})

test("a mod's bundle registers each hook on a line of its own and declares no second register, addHook, or passOn, as Anthropic's plugin directory reads it", async () => {
  const vendor = await vendorTheBuildShips('vendor')
  const src = `${import.meta.dir}/../src`
  const code = await bundleOf(`import { defineMod } from '${src}/mod.ts'\nimport { registerMod } from '${src}/register.ts'\nexport function register(addHook, options) {\n  registerMod(addHook, defineMod({ name: 'readable', setup: () => undefined }), options)\n}\n`, {
    ...bundleOptions({}),
    plugins: [{ name: 'the built vendor', setup: (build) => build.onResolve({ filter: /\/vendor\.js$/ }, () => ({ path: vendor })) }],
  })
  const lines = code.split('\n')
  const declaring = (name: string) => {
    const word = new RegExp(`(^|[^\\w$])${name.replace('$', '\\$')}($|[^\\w$])`)
    const parameters = (line: string) => [...line.matchAll(/\bfunction\s*[\w$]*\s*\(([^)]*)\)|\(([^()]*)\)\s*=>/g)].map((found) => found[1] ?? found[2] ?? '')
    return lines.filter((line) => new RegExp(`\\b(?:var|let|const|function|class)\\s+${name}\\b`).test(line) || parameters(line).some((list) => word.test(list)))
  }

  expect(lines.filter((line) => line.includes('addHook("')).every((line) => line.trim().startsWith('addHook("') && line.split('addHook(').length === 2)).toBe(true)
  expect(lines.filter((line) => line.includes('addHook("')).length).toBeGreaterThan(40)
  expect(declaring('register')).toEqual(['function register(addHook, options) {'])
  expect(declaring('addHook').every((line) => /^(export )?function \w+\(addHook\b/.test(line.trim()))).toBe(true)
  expect(declaring('passOn').every((line) => /^(async )?function \w+\(_?\$, eventInput, passOn\)/.test(line.trim()))).toBe(true)
})

test("a mod that styles reply blocks bundles the markdown reader the build ships minified, so a mod near Claude Code's 1 MB hooks module limit still fits", async () => {
  const reader = await vendorTheBuildShips('vendor-markdown')
  const code = await bundleOf(
    `import { defineMod } from '${import.meta.dir}/../src/mod.ts'\nimport { List, Paragraph } from '${import.meta.dir}/../src/ui/markdown.ts'\nexport const styles = defineMod({ name: 'demo', setup(mod) {\n  mod.styles.add({ kind: Paragraph, render: () => undefined })\n  mod.styles.add({ kind: List, render: () => undefined })\n} })\n`,
    {
      format: 'esm',
      target: 'browser',
      external: ['claude-code'],
      plugins: [{ name: 'the built reader', setup: (build) => build.onResolve({ filter: /\/vendor-markdown\.js$/ }, () => ({ path: reader })) }],
    },
  )
  const minifiedBytes = 156_853

  expect(code).toContain('.bundle-vendor-markdown.js')
  expect(code.length).toBeLessThan(minifiedBytes + 5_000)
})

test('the markdown reader the build ships minified parses a GFM reply to the same tree as its source', async () => {
  const built = (await import(await vendorTheBuildShips('vendor-markdown'))) as typeof markdownSource
  const text = '# Title &amp; more\n\nA [link](file:///x.md) and ~~gone~~ www.example.com.[^1]\n\n| a | b |\n|:-|-:|\n| 1 | 2 |\n\n- [x] done\n- open &nbsp;\n\n```ts\nconst a = 1\n```\n\n[^1]: A note.\n'
  const tree = (vendor: typeof markdownSource) => vendor.fromMarkdown(text, { extensions: [vendor.gfm()], mdastExtensions: [vendor.gfmFromMarkdown()] })

  expect(tree(markdownSource).children.map((node) => node.type)).toEqual(['heading', 'paragraph', 'table', 'list', 'code', 'footnoteDefinition'])
  expect(tree(built)).toEqual(tree(markdownSource))
  expect(built.toString(tree(built))).toBe(markdownSource.toString(tree(markdownSource)))
})

test("registerMod names each event as a string literal, which Claude Code's hooks loader requires, and registers every hook a mod hears", async () => {
  const source = await Bun.file(`${import.meta.dir}/../src/register.ts`).text()
  const fake = fakeOn()
  registerMod(fake.on, demo, {})
  registerPermissionCheck(fake.on)
  const classic = fake.registrations.map((registration) => registration.pattern).filter((pattern) => pattern.startsWith('classic.'))

  expect([...source.matchAll(/addHook\(\s*([^,]+),/g)].map((match) => match[1]).filter((name) => !/^'[a-zA-Z.]+'$/.test(name ?? ''))).toEqual([])
  const heard = Object.values(processEvents).flatMap((event): string[] => ['before' in event ? [event.on, event.before] : [event.on]].flat())
  expect([...heard, 'ConfigChange'].filter((hook) => !hook.includes('.') && hook !== 'CwdChanged' && !classic.includes(`classic.${hook}`))).toEqual([])
})

declare const process: { readonly platform: string; readonly arch: string }

async function readDeviceOn(computer: { readonly run: (argv: readonly string[]) => { readonly exitCode: number; readonly stdout: string }; readonly read?: (path: string) => string; readonly stored?: Readonly<Record<string, string>> }): Promise<readonly Device[]> {
  const fake = fakeOn()
  const { $, shown } = engine({ ...files, ...computer.stored })
  Object.assign($.ui, { log: (text: string) => void shown.logs.push(text) })
  Object.assign($, { process: { run: async (argv: readonly string[]) => ({ stderr: '', ...computer.run(argv) }) } })
  const read = $.fs.read
  if (computer.read !== undefined) Object.assign($.fs, { read: async (path: string) => (path.endsWith('/machine-id') ? computer.read?.(path) : read(path)) })
  let reads: Promise<readonly Device[]> | undefined
  keepTime($)
  registerMod(fake.on, defineMod({ name: 'demo', setup: () => void (reads = Promise.all([device.read(), device.read()])) }), {})
  await fake.dispatch('session.start', $, {}, {})
  for (let ticks = 0; reads === undefined && ticks < 20; ticks += 1) await settled()
  if (reads === undefined) throw new Error(`the mod never ran its setup: ${shown.logs.join('\n')}`)
  return reads
}

test("a mod reads this computer as its device: one id every time the mod starts, and the os and arch cmod's builds are named for", async () => {
  const thisComputer = {
    run: (argv: readonly string[]) => {
      const ran = Bun.spawnSync([...argv])
      return { exitCode: ran.exitCode, stdout: ran.stdout.toString() }
    },
    read: (path: string) => Bun.spawnSync(['cat', path]).stdout.toString(),
  }

  const [first, again] = await readDeviceOn(thisComputer)
  const [restarted] = await readDeviceOn(thisComputer)

  expect(first?.id).toMatch(/^[0-9a-f]{32}$/)
  expect([again, restarted]).toEqual([first, first])
  expect([first?.os, first?.arch] as readonly unknown[]).toEqual([process.platform, process.arch])
})

test("a device id is the computer's machine id hashed for cmod the way systemd's sd_id128_get_machine_app_specific hashes it, so the raw id never shows", async () => {
  const linux = {
    run: () => ({ exitCode: 0, stdout: 'Linux host aarch64\n' }),
    read: () => 'b08dfa6083e7567a1921a715000001fb\n',
  }
  const mac = {
    run: (argv: readonly string[]) => {
      if (argv[0] === 'uname') return { exitCode: 0, stdout: 'Darwin Mac-mini.local x86_64\n' }
      if (argv[0] === 'scutil') return { exitCode: 0, stdout: 'Mac-mini\n' }
      return { exitCode: 0, stdout: '+-o Mac14,5  <class IOPlatformExpertDevice>\n    {\n      "IOPlatformSerialNumber" = "A1B2C3D4E5"\n      "IOPlatformUUID" = "E1F9C9A2-6B5E-4B9A-9D2C-0A1B2C3D4E5F"\n    }\n' }
    },
  }

  expect((await readDeviceOn(linux))[0]).toEqual({ id: DeviceId.parse('dc896649b2c644849a1caf192c072c77'), name: 'host', os: 'linux', arch: 'arm64' })
  expect((await readDeviceOn(mac))[0]).toEqual({ id: DeviceId.parse('2e08a4bd6c674208b4d150deaa95ebc6'), name: 'Mac-mini', os: 'darwin', arch: 'x64' })
})

test("a mod reads its device from device.json in the cmod store, which cmod serve writes, and runs no process while the file holds a device", async () => {
  const ran: string[] = []
  const stored: Device = { id: DeviceId.parse('2e08a4bd6c674208b4d150deaa95ebc6'), name: 'Mac-mini', os: 'darwin', arch: 'arm64' }
  const computer = (device: string) => ({
    run: (argv: readonly string[]) => {
      ran.push(argv[0] ?? '')
      return { exitCode: 0, stdout: 'Linux host aarch64\n' }
    },
    read: () => 'b08dfa6083e7567a1921a715000001fb\n',
    stored: { '/home/test/.local/share/cmod/device.json': device },
  })

  const [fromFile] = await readDeviceOn(computer(JSON.stringify(stored)))
  const ranForFile = [...ran]
  const [fromBrokenFile] = await readDeviceOn(computer('{ "id": 7'))

  expect([fromFile, ranForFile]).toEqual([stored, []])
  expect([fromBrokenFile, ran]).toEqual([{ id: DeviceId.parse('dc896649b2c644849a1caf192c072c77'), name: 'host', os: 'linux', arch: 'arm64' }, ['uname']])
})

test("a Linux computer whose /etc/machine-id is missing or empty reads D-Bus's /var/lib/dbus/machine-id as systemd does, and one with neither names both files", async () => {
  const id = 'b08dfa6083e7567a1921a715000001fb\n'
  const linuxWith = (files: Readonly<Record<string, string>>) => ({
    run: () => ({ exitCode: 0, stdout: 'Linux host aarch64\n' }),
    read: (path: string) => {
      const text = files[path]
      if (text === undefined) throw new Error(`ENOENT: no such file or directory, open '${path}'`)
      return text
    },
  })
  const host: Device = { id: DeviceId.parse('dc896649b2c644849a1caf192c072c77'), name: 'host', os: 'linux', arch: 'arm64' }

  expect((await readDeviceOn(linuxWith({ '/var/lib/dbus/machine-id': id })))[0]).toEqual(host)
  expect((await readDeviceOn(linuxWith({ '/etc/machine-id': '', '/var/lib/dbus/machine-id': id })))[0]).toEqual(host)
  await expect(readDeviceOn(linuxWith({ '/etc/machine-id': '\n' }))).rejects.toThrow('cmod could not read this computer: neither /etc/machine-id nor /var/lib/dbus/machine-id holds a machine id.')
})

test('a mod registered through one copy of core is the registered mod of every other copy, so cmod check reads the hotkeys of a mod that registers through a package that bundles its own core', async () => {
  const copy: string = '../src/claude-code/register.js?another-copy-of-core'
  const other = (await import(copy)) as typeof import('../src/claude-code/register.js')
  const hotkeys: Hotkeys = { toggle: { title: 'Toggle', default: 'shift+tab' } }

  registerMod(fakeOn().on, defineMod({ name: 'wrapped', hotkeys, setup: () => undefined }), {})

  expect(other.registeredMod()?.hotkeys).toEqual(hotkeys)
})
