import { expect, test } from 'bun:test'
import { fakeClaude } from '../cli/node_modules/@cmodjs/core-35.4.0/claude-code/testing/fake-claude.js'
import { defineMod } from '../cli/node_modules/@cmodjs/core-35.4.0/mod.js'
import { createLifecycle } from '../cli/node_modules/@cmodjs/core-35.4.0/runtime/lifecycle.js'
import { Button } from '../cli/node_modules/@cmodjs/core-35.4.0/ui/elements.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { fakeClaude as currentClaude } from '../node_modules/@cmodjs/core/claude-code/testing/fake-claude.js'
import { defineMod as currentMod, mods } from '../node_modules/@cmodjs/core/mod.js'
import { createLifecycle as currentLifecycle } from '../node_modules/@cmodjs/core/runtime/lifecycle.js'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { Button as CurrentButton } from '../node_modules/@cmodjs/core/ui/elements.js'
import type { ModAsk } from '../node_modules/@cmodjs/core/mod.js'
import { cmodPlugin } from '../src/mod.js'

type Answer = { readonly value?: unknown; readonly deny?: string }
type Drawn = { readonly draw: number; readonly tree: unknown }

type Call = { readonly to: string; readonly method: string; readonly input: unknown; readonly caller?: string }
type Mod = {
  readonly fakes: { readonly cmod: { call?(call: Call): Promise<unknown> } }
  readonly toasts: readonly { readonly message: string }[]
  settle(): Promise<void>
  route(call: Call): Promise<Answer>
  start(): Promise<void>
}
type Library = (isDone: () => boolean, onPress: () => void) => Mod

const demo = { name: 'demo', root: '/plugins/demo' }
const signIn = { id: 'sign-in', title: 'Sign in' }
const signButton = { key: 'sign', label: 'Sign in with GitHub' }
const noMethod = async () => ({ deny: 'demo has no such method.' })
const located = async () => ({ ...demo, version: '0.1.0', store: '/test/store', isInstalled: true, shouldRecord: false, steps: {} })

const current: Library = (isDone, onPress) => {
  const claude = currentClaude(demo)
  const owner = currentLifecycle(currentMod({ name: 'demo', installer: [{ ...signIn, isDone, render: () => CurrentButton({ ...signButton, onPress }) }], setup() {} }))
  return { fakes: claude.fakes, get toasts() { return owner.toasts }, settle: claude.settle, route: (input) => owner.route('cmod.call', input, noMethod), start: () => owner.start(claude.claude, located) }
}

const released: Library = (isDone, onPress) => {
  const claude = fakeClaude(demo)
  const owner = createLifecycle(defineMod({ name: 'demo', installer: [{ ...signIn, isDone, render: () => Button({ ...signButton, onPress }) }], setup() {} }))
  return { fakes: claude.fakes, get toasts() { return owner.toasts }, settle: claude.settle, route: (input) => owner.route('cmod.call', input, noMethod), start: () => owner.start(claude.claude, located) }
}

const notice = { type: 'warning', message: 'Needs one more step', description: 'Starting with Sign in.' }

const stepAsk = (is: 'opened' | 'changed' | 'closed'): ModAsk => ({ mod: 'demo', asks: 'step', is })

function handlerOf(tree: unknown, key: string): number | undefined {
  if (typeof tree !== 'object' || tree === null) return undefined
  const { props } = tree as { readonly props?: { readonly key?: unknown; readonly onPress?: { readonly $cmodHandler: number } } }
  if (props?.key === key) return props.onPress?.$cmodHandler
  return Object.values(tree).reduce<number | undefined>((found, each) => found ?? handlerOf(each, key), undefined)
}

function screens(library: Library = released) {
  let isSignedIn = false
  const owner = library(
    () => isSignedIn,
    () => void (isSignedIn = true),
  )
  const plugin = testMod(cmodPlugin, { state: { global: { installedPlugins: [], boundHotkeys: Object.keys(cmodPlugin.hotkeys ?? {}) } } })
  const told: ModAsk[] = []
  const toldDuringOwnCall: ModAsk[] = []
  let calling = 0
  const toPlugin = plugin.fakes.cmod.call
  plugin.fakes.cmod.call = async (call) => {
    if (call.to === 'screen' && call.method === 'cmod:asked') {
      ;(calling > 0 ? toldDuringOwnCall : told).push(call.input as ModAsk)
      return null
    }
    if (call.to !== 'demo') return toPlugin?.(call)
    const answered = await owner.route({ ...call, caller: 'cmod' })
    if (answered.deny !== undefined) throw new Error(answered.deny)
    return answered.value
  }
  owner.fakes.cmod.call = async (call) => {
    if (call.to !== 'cmod') return null
    const answered = await plugin.fire('cmod.call', { ...call, caller: 'demo' })
    if (answered.deny !== undefined) throw new Error(answered.deny)
    return answered.value
  }
  const settled = async () => {
    for (let round = 0; round < 3; round++) {
      await owner.settle()
      await plugin.settle()
    }
  }
  const ask = async <Value>(method: string, input: object = {}) => {
    calling += 1
    try {
      const answered = await plugin.fire('cmod.call', { to: 'cmod', method, input, caller: 'screen' })
      if (answered.deny !== undefined) throw new Error(answered.deny)
      return answered.value as Value
    } finally {
      calling -= 1
    }
  }
  const openSteps = () => ask<readonly string[]>('cmod:openSteps', { hearsAsks: true })
  const draw = () => ask<Drawn>('cmod:drawStep', { name: 'demo', props: { columns: 80, isFocused: true, surface: 'terminal' } })
  const text = async () => JSON.stringify((await draw()).tree)
  const press = async (key: string) => {
    const drawn = await draw()
    const asks = await ask<readonly ModAsk[]>('cmod:pressStep', { name: 'demo', press: { draw: drawn.draw, handler: handlerOf(drawn.tree, key), args: [] } })
    await settled()
    return asks
  }
  const startPlugin = async () => {
    await claudeCodeOf(plugin).fire('SessionStart', { source: 'startup' })
    await plugin.settle()
  }
  const start = async () => {
    await startPlugin()
    await owner.start()
    await settled()
  }
  return { owner, plugin, startPlugin, told, toldDuringOwnCall, settled, ask, openSteps, text, press, start }
}

test.each([
  ['this library', current],
  ['the library of 35.4.0', released],
])('a screen hears the setup step of a mod on %s open, draws it, presses it, and hears it close', async (_, library) => {
  const { startPlugin, told, toldDuringOwnCall, openSteps, text, press, start } = screens(library)
  await startPlugin()
  await openSteps()
  await start()

  expect(told).toEqual([stepAsk('opened')])
  expect(await openSteps()).toEqual(['demo'])
  expect(await text()).toContain('Sign in with GitHub')

  expect(await press('next')).toContainEqual(stepAsk('changed'))
  expect(await text()).toContain('Finish Sign in first.')

  await press('sign')
  const asks = await press('next')

  expect([...asks, ...told].at(-1)).toEqual(stepAsk('closed'))
  expect(await openSteps()).toEqual([])
  expect(toldDuringOwnCall).toEqual([])
})

test('a screen that starts after a step opened reads its mod in openSteps', async () => {
  const { told, openSteps, text, start } = screens()
  await start()

  expect(await openSteps()).toEqual(['demo'])
  expect(told).toEqual([])
  expect(await text()).toContain('Sign in with GitHub')
})

test('a step closed as Not now opens again for finishSteps, and closeStep counts as Not now', async () => {
  const { owner, told, toldDuringOwnCall, settled, ask, openSteps, press, start, text } = screens()
  const waiting = () => owner.toasts.map((toast) => toast.message).filter((message) => message === 'Finish setting up')
  await start()
  await openSteps()

  const asks = await press('not-now')

  expect([...asks, ...told].at(-1)).toEqual(stepAsk('closed'))
  expect(await openSteps()).toEqual([])
  expect(owner.toasts).toContainEqual(notice as never)

  expect(await ask('cmod:modFinishSteps', { name: 'demo' })).toEqual([stepAsk('opened')])
  await settled()
  expect(await openSteps()).toEqual(['demo'])
  expect(waiting()).toEqual(['Finish setting up'])

  expect(await ask('cmod:closeStep', { name: 'demo' })).toEqual([stepAsk('closed')])
  await settled()
  expect(await openSteps()).toEqual([])
  expect(waiting()).toEqual([])
  expect(await text()).toContain('demo needs nothing from you now.')
  expect(toldDuringOwnCall).toEqual([])
})

test('a screen hears a mod ask for Settings, until it listens no more', async () => {
  const { plugin, startPlugin, told, openSteps, settled } = screens()
  await startPlugin()
  await openSteps()
  const asksSettings = () => plugin.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ settings: true }], isAsked: true }, caller: 'demo' })

  await asksSettings()
  await settled()
  expect(told).toEqual([{ mod: 'demo', asks: 'settings' }])

  await plugin.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] } }, caller: 'screen' })
  await asksSettings()
  await settled()
  expect(told).toHaveLength(1)
})

test('a mod in a session reads the name of a linked mod after its save, and none once that mod runs the new build', async () => {
  const plugin = testMod(cmodPlugin, { state: { global: { installedPlugins: [], boundHotkeys: Object.keys(cmodPlugin.hotkeys ?? {}) } } })
  const claude = currentClaude({ name: 'screen', root: '/plugins/screen' })
  const read: (readonly string[])[] = []
  const screen = currentLifecycle(
    currentMod({
      name: 'screen',
      setup() {
        mods.onAsk(async ({ asks }) => void (asks === 'reload' && read.push(await mods.needsReload())))
      },
    }),
  )
  const toPlugin = plugin.fakes.cmod.call
  plugin.fakes.cmod.call = async (call) => (call.to === 'screen' ? (await screen.route('cmod.call', { ...call, caller: 'cmod' }, async () => ({ deny: 'screen has no such method.' }))).value : toPlugin?.(call))
  claude.fakes.cmod.call = async (call) => (call.to === 'cmod' ? (await plugin.fire('cmod.call', { ...call, caller: 'screen' })).value : null)
  const settled = async () => {
    for (let round = 0; round < 5; round++) {
      await claude.settle()
      await plugin.settle()
    }
  }
  await claudeCodeOf(plugin).fire('SessionStart', { source: 'startup' })
  await screen.start(claude.claude, async () => ({ name: 'screen', root: '/plugins/screen', version: '0.1.0', store: '/test/store', isInstalled: true, shouldRecord: false, steps: {} }))
  await settled()
  const prompted = async () => {
    await claudeCodeOf(plugin).fire('prompt.submit', { text: 'go', origin: { kind: 'composer' } } as never)
    const row = { uuid: 'prompt-go', door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text: 'go' }] } }
    await claudeCodeOf(plugin).fire('session.append', row as never, row as never)
    await settled()
  }

  await plugin.fakes.fs.write?.('/test/home/.local/share/cmod/plugins-changed', '\n1000 probe\n')
  plugin.fakes.clock.now = async () => 100_000
  await prompted()
  await plugin.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] }, isStart: true }, caller: 'probe' })
  await settled()

  expect(read).toEqual([['probe'], []])
})
