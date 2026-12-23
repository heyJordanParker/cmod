declare function queueMicrotask(run: () => void): void

import { expect, test } from 'bun:test'
import { defineMod, sessions, type Mod } from '../../src/mod.js'
import { Text } from '../../src/ui/elements.js'
import { testMod } from '../../src/testing.js'
import { partMethods } from '../../src/runtime/ui.js'
import { createRedraw, restMs } from '../../src/runtime/redraw.js'

type Timer = { ms: number; fire: () => void; isCancelled: boolean }

const resting = () => {
  let held: Mod<{ session: { count: number } }> | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { session: { count: 0 } },
      async setup(mod) {
        held = mod
        await mod.panes.add({ id: 'count', title: 'Count', render: () => Text({ children: String(mod.state.session.count) }) }).open()
      },
    }),
  )
  const timers: Timer[] = []
  tested.fakes.clock.after = (ms, fire) => {
    const timer: Timer = { ms, fire, isCancelled: false }
    if (ms !== restMs) {
      let isCancelled = false
      queueMicrotask(() => (isCancelled ? undefined : fire()))
      return { cancel: () => void (isCancelled = true) }
    }
    timers.push(timer)
    return { cancel: () => void (timer.isCancelled = true) }
  }
  const redraws = () => tested.calls.filter((call) => call.call === 'ui.invalidate').length
  const tell = (isActive: boolean, inApps: readonly string[] = []) =>
    tested.fire('cmod.call', { to: 'demo', method: partMethods.shown, caller: 'cmod', input: { open: [], shown: null, isFocused: false, inApps, isActive } })
  const bump = () => void (held!.state.session.count += 1)
  const pass = (ms: number) => {
    for (const timer of timers.filter((each) => each.ms === ms && !each.isCancelled)) {
      timer.isCancelled = true
      timer.fire()
    }
  }
  return { tested, redraws, tell, bump, pass, timers, mod: () => held }
}

test('a session at rest keeps its redraws and makes one when the minute is over', async () => {
  const { tested, redraws, tell, bump, pass } = resting()
  await tested.start()
  await tested.shown.pane.lines()
  await tell(false)
  const before = redraws()

  for (let each = 0; each < 5; each += 1) bump()
  await tested.settle()
  const held = redraws()
  pass(restMs)

  expect(held).toBe(before)
  expect(redraws()).toBe(before + 1)
})

test('an active session redraws at once, and a session that becomes active draws what it held', async () => {
  const { tested, redraws, tell, bump } = resting()
  await tested.start()
  await tested.shown.pane.lines()
  await tell(false)
  const before = redraws()
  bump()
  await tested.settle()
  expect(redraws()).toBe(before)

  await tell(true)

  expect(redraws()).toBe(before + 1)
  bump()
  await tested.settle()
  expect(redraws()).toBe(before + 2)
})

test('a view an app shows redraws at full pace in a session at rest', async () => {
  const { tested, redraws, tell, bump } = resting()
  await tested.start()
  await tested.shown.pane.lines()
  await tell(false, ['count'])
  const before = redraws()

  bump()
  await tested.settle()

  expect(redraws()).toBe(before + 1)
})

test('a toast comes at full pace in a session at rest', async () => {
  const { tested, redraws, tell, mod } = resting()
  await tested.start()
  await tested.shown.pane.lines()
  await tell(false)
  const before = redraws()

  mod()?.toast('Saved')
  await tested.settle()

  expect(redraws()).toBeGreaterThan(before)
})

test('onActiveChange tells each change of isActive, and isActive reads the last one told', async () => {
  const heard: boolean[] = []
  let reads: boolean[] = []
  let read = () => undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.onActiveChange((isActive) => void heard.push(isActive))
        reads = [sessions.current.isActive]
        read = () => void reads.push(sessions.current.isActive)
      },
    }),
  )
  await tested.start()
  const tell = (isActive: boolean) => tested.fire('cmod.call', { to: 'demo', method: partMethods.shown, caller: 'cmod', input: { open: [], shown: null, isFocused: false, isActive } })

  await tell(true)
  await tell(false)
  await tell(false)
  read()
  await tell(true)
  read()

  expect(heard).toEqual([false, true])
  expect(reads).toEqual([true, false, true])
})

test('a held partial redraw of each component runs once, with the held full redraw, when the minute is over or the session becomes active', () => {
  const timers: { fire: () => void }[] = []
  const invalidated: string[] = []
  const session = {
    ui: { invalidate: (event: string) => void invalidated.push(event) },
    clock: { after: (_ms: number, fire: () => void) => (timers.push({ fire }), { cancel: () => void timers.splice(0, timers.length, ...timers.filter((each) => each.fire !== fire)) }) },
  }
  const redraw = createRedraw(session as never)
  const drawn: string[] = []
  redraw.tell({ isActive: false, isOpen: false })

  redraw.hold('part:AbovePrompt', () => void drawn.push('AbovePrompt'))
  redraw.hold('part:AbovePrompt', () => void drawn.push('AbovePrompt'))
  redraw.hold('part:Spinner', () => void drawn.push('Spinner'))
  redraw()
  redraw()
  const held = [drawn.length, invalidated.length, timers.length]
  timers[0]?.fire()
  const afterMinute = [[...drawn], [...invalidated]]
  redraw.hold('part:Pane', () => void drawn.push('Pane'))
  redraw.tell({ isActive: true, isOpen: false })

  expect(held).toEqual([0, 0, 1])
  expect(afterMinute).toEqual([['AbovePrompt', 'Spinner'], ['ui.render']])
  expect(drawn).toEqual(['AbovePrompt', 'Spinner', 'Pane'])
})

test('at rest, two redraws are a minute apart, and one after a quiet minute comes at once', () => {
  const timers: { fire: () => void }[] = []
  const session = {
    ui: { invalidate: () => undefined },
    clock: { after: (_ms: number, fire: () => void) => (timers.push({ fire }), { cancel: () => void timers.splice(0, timers.length, ...timers.filter((each) => each.fire !== fire)) }) },
  }
  const redraw = createRedraw(session as never)
  const drawn: string[] = []
  redraw.tell({ isActive: false, isOpen: false })

  redraw.hold('a', () => void drawn.push('first'))
  const waiting = [drawn.length, timers.length]
  timers.shift()?.fire()
  const afterMinute = [...drawn]
  redraw.hold('a', () => void drawn.push('second'))
  const waitsAgain = [drawn.length, timers.length]
  timers.shift()?.fire()
  timers.shift()?.fire()
  redraw.hold('a', () => void drawn.push('third'))

  expect(waiting).toEqual([0, 1])
  expect(afterMinute).toEqual(['first'])
  expect(waitsAgain).toEqual([1, 1])
  expect(drawn).toEqual(['first', 'second', 'third'])
})
