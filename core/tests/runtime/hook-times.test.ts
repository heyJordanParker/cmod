import { expect, test } from 'bun:test'
import { hookTimes, recordHook } from '../../src/runtime/hook-times.js'

test("a hook's time splits into the time its own handler ran and the time the plugins after it ran, by event, with the call count", async () => {
  let now = 0
  const chain = Object.assign(async () => void (now += 30), { event: 'ui.render' })

  await recordHook('ui.render', () => now, async (timed) => {
    now += 5
    await timed(chain)()
    now += 2
  })
  await recordHook('ui.render', () => now, async (timed) => {
    now += 1
    expect(timed(chain).event).toBe('ui.render')
  })
  await recordHook('turn.start', () => now, async () => void (now += 4))

  expect(hookTimes()).toEqual({ 'ui.render': { calls: 2, ownMs: 8, chainMs: 30 }, 'turn.start': { calls: 1, ownMs: 4, chainMs: 0 } })
})
