import type { ModSession, Timer } from '../harness.js'

export const restMs = 60_000

export const touchMs = 30_000

export const settleMs = 5000

export type Pace = { readonly isActive: boolean; readonly isOpen: boolean }

export type Redraw = {
  (): void
  now(): void
  hold(key: string, action: (wasHeld: boolean) => unknown): void
  every(ms: number, run: () => unknown): { cancel(): void }
  isResting(): boolean
  touch(): void
  tell(pace: Pace): void
  readonly isActive: boolean
  onActiveChange(listener: (isActive: boolean) => unknown, failed: (error: unknown) => void): { remove(): void }
}

export function createRedraw(claude: ModSession, failed: (error: unknown) => void = () => undefined): Redraw {
  let isActive = true
  let isOpen = false
  let isTouched = false
  const held = new Map<string, (wasHeld: boolean) => unknown>()
  type Repeat = { readonly ms: number; readonly run: () => unknown; lastAt: number; own?: Timer }
  const repeats = new Set<Repeat>()
  let beating: Timer | undefined
  let touching: Timer | undefined
  const listeners = new Set<(isActive: boolean) => unknown>()
  const failures = new Map<(isActive: boolean) => unknown, (error: unknown) => void>()

  const isFull = () => isActive || isOpen || isTouched

  const flush = () => {
    const actions = [...held.values()]
    held.clear()
    for (const action of actions) void Promise.resolve(action(true)).catch(failed)
  }

  const runOf = (repeat: Repeat) => {
    void claude.clock.now().then((at) => (repeat.lastAt = at))
    return Promise.resolve(repeat.run()).catch(failed)
  }

  const own = (repeat: Repeat, firstMs: number) => {
    repeat.own?.cancel()
    repeat.own = claude.clock.after(firstMs, () => {
      void runOf(repeat)
      repeat.own = claude.clock.every(repeat.ms, () => void runOf(repeat))
    })
  }

  const beat = async () => {
    const at = await claude.clock.now()
    const due = [...repeats].filter((repeat) => repeat.lastAt + repeat.ms < at + restMs)
    for (const repeat of due) repeat.lastAt = at
    const runs = Promise.allSettled(due.map((repeat) => Promise.resolve(repeat.run()).catch(failed)))
    let waiting: Timer | undefined
    await Promise.race([runs, new Promise<void>((resolve) => (waiting = claude.clock.after(settleMs, resolve)))])
    waiting?.cancel()
    flush()
  }

  const settled = (wasFull: boolean) => {
    if (isFull()) {
      beating?.cancel()
      beating = undefined
      flush()
      if (!wasFull) void claude.clock.now().then((at) => repeats.forEach((repeat) => own(repeat, Math.max(0, repeat.lastAt + repeat.ms - at))))
    } else if (wasFull) {
      for (const repeat of repeats) repeat.own?.cancel()
      beating = claude.clock.every(restMs, () => void beat())
      void beat()
    }
  }

  const hold = (key: string, action: (wasHeld: boolean) => unknown) => {
    if (isFull()) return void Promise.resolve(action(false)).catch(failed)
    held.set(key, action)
  }

  const every = (ms: number, run: () => unknown) => {
    const repeat: Repeat = { ms, run, lastAt: 0 }
    repeats.add(repeat)
    void claude.clock.now().then((at) => (repeat.lastAt ||= at))
    if (isFull()) own(repeat, ms)
    return {
      cancel() {
        repeat.own?.cancel()
        repeats.delete(repeat)
      },
    }
  }

  const invalidate = () => claude.ui.invalidate('ui.render')

  const now = () => {
    held.delete('ui.render')
    invalidate()
  }

  const redraw = () => hold('ui.render', invalidate)

  const methods = {
    now,
    hold,
    every,
    isResting: () => !isFull(),
    touch() {
      const wasFull = isFull()
      isTouched = true
      touching?.cancel()
      touching = claude.clock.after(touchMs, () => {
        const wasFull = isFull()
        isTouched = false
        settled(wasFull)
      })
      settled(wasFull)
    },
    tell(pace: Pace) {
      const wasFull = isFull()
      const before = isActive
      isActive = pace.isActive
      isOpen = pace.isOpen
      settled(wasFull)
      if (before === isActive) return
      for (const listener of listeners) {
        try {
          void Promise.resolve(listener(isActive)).catch(failures.get(listener))
        } catch (error) {
          failures.get(listener)?.(error)
        }
      }
    },
    onActiveChange(listener: (isActive: boolean) => unknown, failed: (error: unknown) => void) {
      listeners.add(listener)
      failures.set(listener, failed)
      return {
        remove() {
          listeners.delete(listener)
          failures.delete(listener)
        },
      }
    },
  }
  return Object.defineProperty(Object.assign(redraw, methods), 'isActive', { get: () => isActive, enumerable: true }) as Redraw
}
