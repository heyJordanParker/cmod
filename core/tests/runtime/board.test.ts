import { expect, test } from 'bun:test'
import { board, defineMod, type BoardEvent, type BoardWrite, type InterfaceProvider } from '../../src/mod.js'
import { createModBoard } from '../../src/runtime/board.js'
import { testMod } from '../../src/testing.js'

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

test("a test fakes cmod serve's Board, and every board.onEvent of the mod hears each Event the fake tells, and board.post reaches the fake", async () => {
  const heard: unknown[] = []
  const every: unknown[] = []
  let isHeard: () => void = () => undefined
  const told = new Promise<void>((resolve) => void (isHeard = resolve))
  const posted: unknown[] = []
  const postedIn = (channel: string) => ({ cursor: '1', type: 'message.posted', createdAt: '2026-12-11T12:00:00.000Z', payload: {}, message: { channel }, actor: { id: 'a', kind: 'session', handle: 'lead', name: 'lead', avatar: null } }) as BoardEvent
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        board.onEvent((each) => void every.push(each.message?.channel))
        board.onEvent({ message: { channel: 'inbox:items' } }, (each) => {
          heard.push(each.type)
          isHeard()
        })
      },
    }),
    { providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods: { post: (as, channel, input) => (posted.push([as, channel, input]), { id: 'm1' }) as never } }] },
  )
  await tested.start()
  await tested.settle()

  tested.providers[0].tell('Event', postedIn('other'))
  tested.providers[0].tell('Event', postedIn('inbox:items'))
  await told
  await board.post('inbox:items', { text: 'hi' })

  expect([heard, every, posted]).toEqual([['message.posted'], ['other', 'inbox:items'], [['test-session', 'inbox:items', { text: 'hi' }]]])
})
