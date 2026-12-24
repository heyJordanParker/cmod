import { expect, mock, test } from 'bun:test'

const registered = '../node_modules/@cmodjs/core/register.js'
const real = (await import(registered)) as typeof import('../node_modules/@cmodjs/core/register.js')
const original = real.serveCmodPlugin
const captured: { ui?: { open(session: string, part: { mod: string; id: string }): Promise<unknown> } } = {}
void mock.module(registered, () => ({
  ...real,
  serveCmodPlugin: (...args: Parameters<typeof original>) => {
    const served = original(...args)
    captured.ui = served.parts.ui as unknown as NonNullable<typeof captured.ui>
    return served
  },
}))

const { testMod } = await import('../node_modules/@cmodjs/core/testing.js')
const { cmodPlugin } = await import('../src/mod.js')

const bound = { global: { installedPlugins: [], boundHotkeys: Object.keys(cmodPlugin.hotkeys ?? {}) } }

test("a session an app hosts opens a view the host does not draw in its own Sidebar, and opens none the host names there", async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const opened: string[] = []
  const fakeOpen = tested.fakes.ui.open
  tested.fakes.ui.open = async (pane) => {
    opened.push(pane.id)
    return fakeOpen === undefined ? { isPlaced: true } : fakeOpen(pane)
  }
  await tested.start()
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [{ id: 'tasks', title: 'Tasks', place: 'sidebar' }] } }, caller: 'inbox' })
  await tested.settle()
  const ui = captured.ui as unknown as { shown(session: string, listed: unknown[], isHosted: boolean, isShown: boolean, canSee: boolean, hosted: unknown[]): unknown }
  ui.shown('test-session', [], true, true, true, [{ mod: 'cmod', id: 'settings' }])

  await captured.ui?.open('test-session', { mod: 'inbox', id: 'tasks' })
  await tested.settle()
  const withTasks = [...opened]
  await captured.ui?.open('test-session', { mod: 'cmod', id: 'settings' })
  await tested.settle()

  expect([withTasks, opened]).toEqual([['sidebar'], ['sidebar']])
})

test("cmod ui open places the view like a mod's own open request", async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const opened: string[] = []
  const told: unknown[] = []
  const fakeOpen = tested.fakes.ui.open
  tested.fakes.ui.open = async (pane) => {
    opened.push(pane.id)
    return fakeOpen === undefined ? { isPlaced: true } : fakeOpen(pane)
  }
  tested.fakes.cmod.call = async (input) => {
    if (input.method === 'cmod:shown') told.push(input.input)
    return null
  }
  await tested.start()
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [{ id: 'tasks', title: 'Tasks', place: 'sidebar' }] } }, caller: 'inbox' })
  await tested.settle()

  const answer = await captured.ui?.open('test-session', { mod: 'inbox', id: 'tasks' })
  await tested.settle()

  expect(answer).toEqual({ isPlaced: true })
  expect(opened).toEqual(['sidebar'])
  expect(tested.state.session.shown).toBe('inbox/tasks')
  expect(told.some((each) => (each as { shown?: string }).shown === 'tasks')).toBe(true)
})
