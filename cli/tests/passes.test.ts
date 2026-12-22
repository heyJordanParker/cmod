import { expect, test } from 'bun:test'
import { sharedPass, waitAtMost } from '../src/passes.js'

const steppedPass = () => {
  const passes: ReturnType<typeof Promise.withResolvers<void>>[] = []
  const refresh = sharedPass(() => {
    const pass = Promise.withResolvers<void>()
    passes.push(pass)
    return pass.promise
  })
  return { passes, refresh }
}

test('a read asked while the process list is read waits for one more read of it, however many reads other callers keep asking for', async () => {
  const { passes, refresh } = steppedPass()
  const answered: string[] = []
  void refresh().then(() => answered.push('first'))
  void refresh().then(() => answered.push('second'))
  void refresh().then(() => answered.push('beside the second'))

  passes[0]?.resolve()
  await Bun.sleep(0)
  void refresh().then(() => answered.push('third'))
  passes[1]?.resolve()
  await Bun.sleep(0)

  expect(answered).toEqual(['first', 'second', 'beside the second'])
  expect(passes).toHaveLength(3)
})

test('a failed read of the process list fails its own callers, and the next caller reads it again', async () => {
  const { passes, refresh } = steppedPass()
  const first = refresh().catch((error: Error) => error.message)
  const second = refresh()

  passes[0]?.reject(new Error('the harness left'))
  await Bun.sleep(0)
  passes[1]?.resolve()

  expect(await first).toBe('the harness left')
  expect(await second).toBeUndefined()
})

test('a read waits for a slow process list once, the reads after it answer at once, and a read after the list came waits for a new one', async () => {
  const passes: ReturnType<typeof Promise.withResolvers<void>>[] = []
  const read = waitAtMost(1, () => {
    const pass = Promise.withResolvers<void>()
    passes.push(pass)
    return pass.promise
  })

  await read()
  await read()
  const askedWhileSlow = passes.length
  passes[0]?.resolve()
  await Bun.sleep(0)
  void read()

  expect([askedWhileSlow, passes.length]).toEqual([1, 2])
})
