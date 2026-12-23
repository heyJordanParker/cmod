import type { ModSession, Timer } from '../harness.js'

export const restMs = 60_000

export const touchMs = 30_000

export type Pace = { readonly isActive: boolean; readonly isOpen: boolean }

export type Redraw = {
  (): void
  now(): void
  touch(): void
  tell(pace: Pace): void
  readonly isActive: boolean
  onActiveChange(listener: (isActive: boolean) => unknown, failed: (error: unknown) => void): { remove(): void }
}

export function createRedraw(claude: ModSession): Redraw {
  let isActive = true
  let isOpen = false
  let isTouched = false
  let isHeld = false
  let resting: Timer | undefined
  let touching: Timer | undefined
  const listeners = new Set<(isActive: boolean) => unknown>()
  const failures = new Map<(isActive: boolean) => unknown, (error: unknown) => void>()

  const now = () => {
    isHeld = false
    resting?.cancel()
    resting = undefined
    claude.ui.invalidate('ui.render')
  }

  const redraw = () => {
    if (isActive || isOpen || isTouched) return now()
    isHeld = true
    resting ??= claude.clock.after(restMs, () => {
      resting = undefined
      if (isHeld) now()
    })
  }

  const methods = {
    now,
    touch() {
      isTouched = true
      touching?.cancel()
      touching = claude.clock.after(touchMs, () => void (isTouched = false))
      if (isHeld) now()
    },
    tell(pace: Pace) {
      const before = isActive
      isActive = pace.isActive
      isOpen = pace.isOpen
      if (isHeld && (isActive || isOpen)) now()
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
