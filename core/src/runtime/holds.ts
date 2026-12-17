import type { ModSession } from '../harness.js'

export const longHoldMs = 200

export function heldFor<Value>(ui: Pick<ModSession['ui'], 'warn'>, mod: string, label: string, run: () => Value): Value {
  const started = performance.now()
  try {
    return run()
  } finally {
    const held = performance.now() - started
    if (held > longHoldMs) ui.warn(`held:${label}`, `${mod}: held the hooks worker ${Math.round(held)} ms in ${label} without yielding, which delays every mod's hooks in this session`)
  }
}
