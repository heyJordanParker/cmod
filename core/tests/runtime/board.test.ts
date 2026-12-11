import { expect, test } from 'bun:test'
import type { BoardWrite, InterfaceProvider } from '../../src/mod.js'
import { createModBoard } from '../../src/runtime/board.js'

test("a mod's beforePost hears only the writes of the session it runs in, with the matcher it gave", async () => {
  const registered: { matcher?: unknown; listener: (write: BoardWrite, signal: AbortSignal) => unknown }[] = []
  const served = {
    beforePost: (...args: unknown[]) => {
      const hasMatcher = typeof args[1] === 'function'
      registered.push({ ...(hasMatcher ? { matcher: args[0] } : {}), listener: (hasMatcher ? args[1] : args[0]) as (write: BoardWrite, signal: AbortSignal) => unknown })
      return { remove: () => undefined }
    },
  } as unknown as InterfaceProvider<'cmod/Board'>
  const board = createModBoard({ served: () => served, session: async () => 'worker' })

  board.beforePost({ action: 'post' }, (write) => ({ text: `${write.text} [checked]` }))
  const signal = new AbortController().signal
  const own = await registered[0]?.listener({ session: 'worker', action: 'post', target: 'dev', text: 'deployed' }, signal)
  const other = await registered[0]?.listener({ session: 'lead', action: 'post', target: 'dev', text: 'deployed' }, signal)

  expect(registered[0]?.matcher).toEqual({ action: 'post' })
  expect(own).toEqual({ text: 'deployed [checked]' })
  expect(other).toBeUndefined()
})
