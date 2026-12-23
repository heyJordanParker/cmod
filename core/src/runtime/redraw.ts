import type { ModSession, Timer } from '../harness.js'

export const restMs = 60_000

export const touchMs = 30_000

export type Pace = { readonly isActive: boolean; readonly isOpen: boolean }

export type Redraw = {
  (): void
  now(): void
  hold(key: string, action: (wasHeld: boolean) => unknown): void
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
  let cooling: Timer | undefined
  let touching: Timer | undefined
  const listeners = new Set<(isActive: boolean) => unknown>()
  const failures = new Map<(isActive: boolean) => unknown, (error: unknown) => void>()

  const isFull = () => isActive || isOpen || isTouched

  const flush = () => {
    const actions = [...held.values()]
    held.clear()
    for (const action of actions) void Promise.resolve(action(true)).catch(failed)
  }

  const cool = () => {
    cooling?.cancel()
    cooling = claude.clock.after(restMs, () => {
      cooling = undefined
      if (held.size === 0) return
      flush()
      cool()
    })
  }

  const settled = (wasFull: boolean) => {
    if (isFull()) {
      cooling?.cancel()
      cooling = undefined
      flush()
    } else if (wasFull) cool()
  }

  const hold = (key: string, action: (wasHeld: boolean) => unknown) => {
    if (isFull()) return void Promise.resolve(action(false)).catch(failed)
    held.set(key, action)
    if (cooling !== undefined) return
    flush()
    cool()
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
