import type { ModSession } from '../harness.js'

export const longHoldMs = 200

export function heldFor<Value>(ui: Pick<ModSession['ui'], 'warn'>, mod: string, label: string, run: () => Value): Value {
  const started = performance.now()
  try {
    return run()
  } finally {
    const held = performance.now() - started
    if (held > longHoldMs) ui.warn(`held:${label}`, `${mod}: ${label} took ${Math.round(held)} ms, any wait for a busy processor included, and every mod's hooks in this session waited. This time does not show that the mod is slow. To find out, run this work alone on every input this session gave it, with the data the mod holds, and measure its processor time.`)
  }
}
