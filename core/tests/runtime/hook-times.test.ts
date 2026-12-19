import { expect, test } from 'bun:test'
import { hookTimes, recordAsk, recordHook } from '../../src/runtime/hook-times.js'

test("a hook's time splits into the time its own handler ran and the time the plugins after it ran, by event, with the call count", async () => {
  let now = 0
  const chain = Object.assign(async () => void (now += 30), { event: 'ui.render' })

  await recordHook('timed.render', () => now, async (timed) => {
    now += 5
    await timed(chain)()
    now += 2
  })
  await recordHook('timed.render', () => now, async (timed) => {
    now += 1
    expect(timed(chain).event).toBe('ui.render')
  })
  await recordHook('timed.start', () => now, async () => void (now += 4))

  expect(hookTimes()).toMatchObject({ 'timed.render': { calls: 2, ownMs: 8, chainMs: 30 }, 'timed.start': { calls: 1, ownMs: 4, chainMs: 0 } })
})

test('a mod the cmod plugin asks before an event counts its calls and the milliseconds it took to answer, by event and mod', async () => {
  let now = 0

  await recordAsk('before:prompt rulebook', () => now, async () => void (now += 7))
  await recordAsk('before:prompt rulebook', () => now, async () => void (now += 5))

  expect(hookTimes()['before:prompt rulebook']).toEqual({ calls: 2, ownMs: 12, chainMs: 0 })
})
