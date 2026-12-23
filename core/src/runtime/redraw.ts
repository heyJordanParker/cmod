import type { ModSession, Timer } from '../harness.js'

export const restMs = 60_000

export const touchMs = 30_000

export type Pace = { readonly isActive: boolean; readonly isOpen: boolean }

export type Redraw = {
  (): void
  now(): void
  hold(key: string, action: () => unknown): void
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
  const held = new Map<string, () => unknown>()
  let resting: Timer | undefined
  let touching: Timer | undefined
  const listeners = new Set<(isActive: boolean) => unknown>()
  const failures = new Map<(isActive: boolean) => unknown, (error: unknown) => void>()

  const flush = () => {
    resting?.cancel()
    resting = undefined
    const actions = [...held.values()]
    held.clear()
    for (const action of actions) void Promise.resolve(action()).catch(failed)
  }

  const isFull = () => isActive || isOpen || isTouched

  const hold = (key: string, action: () => unknown) => {
    if (isFull()) return void Promise.resolve(action()).catch(failed)
    held.set(key, action)
    resting ??= claude.clock.after(restMs, flush)
  }

  const invalidate = () => claude.ui.invalidate('ui.render')

  const now = () => {
    held.delete('ui.render')
    invalidate()
    if (held.size === 0) {
      resting?.cancel()
      resting = undefined
    }
  }

  const redraw = () => hold('ui.render', invalidate)

  const methods = {
    now,
    hold,
    isResting: () => !isFull(),
    touch() {
      isTouched = true
      touching?.cancel()
      touching = claude.clock.after(touchMs, () => void (isTouched = false))
      if (isFull()) flush()
    },
    tell(pace: Pace) {
      const before = isActive
      isActive = pace.isActive
      isOpen = pace.isOpen
      if (isFull()) flush()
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
