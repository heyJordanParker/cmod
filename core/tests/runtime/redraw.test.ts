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
  tested.fakes.clock.every = (ms, fire) => {
    const timer: Timer = { ms, fire, isCancelled: false }
    timers.push(timer)
    return { cancel: () => void (timer.isCancelled = true) }
  }
  const redraws = () => tested.calls.filter((call) => call.call === 'ui.invalidate').length
  const tell = (isActive: boolean, inApps: readonly string[] = []) =>
    tested.fire('cmod.call', { to: 'demo', method: partMethods.shown, caller: 'cmod', input: { open: [], shown: null, isFocused: false, inApps, isActive } })
  const bump = () => void (held!.state.session.count += 1)
  const pass = async (ms: number) => {
    for (const timer of timers.filter((each) => each.ms === ms && !each.isCancelled)) timer.fire()
    await tested.settle()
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
  await pass(restMs)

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

test('onVisibleChange tells each change of isVisible, and isVisible reads the last one told, apart from isActive', async () => {
  const heard: boolean[] = []
  const active: boolean[] = []
  let reads: [boolean, boolean][] = []
  let read = () => undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.onVisibleChange((isVisible) => void heard.push(isVisible))
        sessions.current.onActiveChange((isActive) => void active.push(isActive))
        reads = [[sessions.current.isVisible, sessions.current.isActive]]
        read = () => void reads.push([sessions.current.isVisible, sessions.current.isActive])
      },
    }),
  )
  await tested.start()
  const tell = (isActive: boolean, isVisible?: boolean) =>
    tested.fire('cmod.call', { to: 'demo', method: partMethods.shown, caller: 'cmod', input: { open: [], shown: null, isFocused: false, isActive, ...(isVisible === undefined ? {} : { isVisible }) } })

  await tell(false, true)
  read()
  await tell(false, false)
  await tell(false, false)
  read()
  await tell(true, true)
  read()
  await tell(true)

  expect(heard).toEqual([false, true])
  expect(active).toEqual([false, true])
  expect(reads).toEqual([[true, true], [true, false], [false, false], [true, true]])
})

type Virtual = { readonly session: never; now(): number; advance(ms: number): Promise<void>; settle(): Promise<void> }

const virtualClock = (): Virtual => {
  let at = 0
  const timers: { due: number; every?: number; fire: () => void; isCancelled: boolean }[] = []
  const add = (ms: number, fire: () => void, every?: number) => {
    const timer = { due: at + ms, ...(every === undefined ? {} : { every }), fire, isCancelled: false }
    timers.push(timer)
    return { cancel: () => void (timer.isCancelled = true) }
  }
  const session = {
    ui: { invalidate: () => undefined },
    clock: { now: () => Promise.resolve(at), after: (ms: number, fire: () => void) => add(ms, fire), every: (ms: number, fire: () => void) => add(ms, fire, ms) },
  }
  const settle = async () => {
    for (let each = 0; each < 8; each += 1) await Promise.resolve()
  }
  return {
    session: session as never,
    now: () => at,
    settle,
    async advance(ms) {
      for (let end = at + ms; at < end; ) {
        at += 100
        for (const timer of timers.filter((each) => !each.isCancelled && each.due <= at).toSorted((first, second) => first.due - second.due)) {
          if (timer.every === undefined) timer.isCancelled = true
          else timer.due += timer.every
          timer.fire()
        }
        await settle()
      }
    },
  }
}

const reading = (clock: Virtual, redraw: ReturnType<typeof createRedraw>, readMs: number) => {
  const screen = { shownAt: 0, oldest: 0 }
  let value = 0
  const draw = () => void (screen.shownAt = value)
  const sample = () => void (screen.oldest = Math.max(screen.oldest, clock.now() - screen.shownAt))
  const read = async () => {
    for (let each = 0; each < 4; each += 1) {
      await new Promise<void>((resolve) => void (clock.session as { clock: { after(ms: number, fire: () => void): unknown } }).clock.after(readMs / 4, resolve))
      value = clock.now()
      redraw.hold('line', draw)
    }
  }
  return { screen, read, sample, drawNow: () => redraw.hold('line', draw) }
}

test('a session at rest reads and redraws on one beat, so no number on its screen is older than 65 s', async () => {
  const clock = virtualClock()
  const redraw = createRedraw(clock.session)
  const line = reading(clock, redraw, 500)
  let other = 0
  redraw.every(60_000, line.read)
  redraw.tell({ isActive: false, isOpen: false })

  for (let minute = 0; minute < 10; minute += 1) {
    for (let second = 0; second < 60; second += 1) {
      await clock.advance(1000)
      line.sample()
      if (second === 17 + minute) redraw.hold('other', () => void (other += 1))
    }
  }

  expect(line.screen.oldest).toBeLessThanOrEqual(65_000)
  expect(other).toBeGreaterThan(0)
})

test('a timer of 90 s runs at least that often through rest and back, and an hourly one runs once an hour', async () => {
  const clock = virtualClock()
  const redraw = createRedraw(clock.session)
  const ran: Record<string, number[]> = { ninety: [], hour: [] }
  redraw.every(90_000, () => void ran['ninety']?.push(clock.now()))
  redraw.every(3_600_000, () => void ran['hour']?.push(clock.now()))

  await clock.advance(100_000)
  redraw.tell({ isActive: false, isOpen: false })
  await clock.advance(10_800_000)
  redraw.tell({ isActive: true, isOpen: false })
  await clock.settle()
  await clock.advance(200_000)

  const gaps = (times: number[]) => times.slice(1).map((time, at) => time - (times[at] as number))
  expect(Math.max(...gaps(ran['ninety'] ?? []))).toBeLessThanOrEqual(90_000)
  expect(Math.max(...gaps(ran['hour'] ?? []))).toBeLessThanOrEqual(3_600_000)
  expect((ran['hour'] ?? []).length).toBe(3)
})

test('at rest the redraw waits for the beat, and for a read that never answers it goes 5 s after the beat', async () => {
  const clock = virtualClock()
  const redraw = createRedraw(clock.session)
  const drawn: number[] = []
  redraw.every(60_000, () => new Promise(() => undefined))
  redraw.tell({ isActive: false, isOpen: false })
  await clock.settle()

  redraw.hold('line', () => void drawn.push(clock.now()))
  await clock.advance(59_000)
  const early = drawn.length
  await clock.advance(6_000)

  expect([early, drawn]).toEqual([0, [65_000]])
})

test('a session that becomes active draws what it held at once and its timers go on from their last run', async () => {
  const clock = virtualClock()
  const redraw = createRedraw(clock.session)
  const ran: number[] = []
  const drawn: number[] = []
  redraw.every(60_000, () => void ran.push(clock.now()))
  await clock.advance(60_000)
  redraw.tell({ isActive: false, isOpen: false })
  await clock.settle()
  redraw.hold('line', () => void drawn.push(clock.now()))
  await clock.advance(20_000)

  redraw.tell({ isActive: true, isOpen: false })
  await clock.settle()
  await clock.advance(100_000)

  expect(drawn).toEqual([80_000])
  expect(ran).toEqual([60_000, 120_000, 180_000])
})

test('a timer of 60 s that last ran 40 s before the session rests runs as it comes to rest, and its line is drawn then', async () => {
  const clock = virtualClock()
  const redraw = createRedraw(clock.session)
  const line = reading(clock, redraw, 500)
  redraw.every(60_000, line.read)
  await clock.advance(60_000)
  await clock.advance(40_000)
  const restedAt = clock.now()

  redraw.tell({ isActive: false, isOpen: false })
  await clock.advance(5_000)

  expect(line.screen.shownAt - restedAt).toBeGreaterThan(0)
  expect(line.screen.shownAt - restedAt).toBeLessThan(1_000)
})
