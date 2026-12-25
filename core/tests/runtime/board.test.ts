import { expect, test } from 'bun:test'
import { board, defineMod, type BoardCall, type BoardEvent, type View, type BoardWrite, type InterfaceProvider } from '../../src/mod.js'
import { createModBoard } from '../../src/runtime/board.js'
import { testMod } from '../../src/testing.js'
import { Button } from '../../src/ui/elements.js'

test("a mod's beforePost hears only the writes of the session it runs in, with the matcher it gave", async () => {
  const registered: { matcher?: unknown; listener: (write: BoardWrite, signal: AbortSignal) => unknown }[] = []
  const served = {
    beforePost: (...args: unknown[]) => {
      const hasMatcher = typeof args[1] === 'function'
      registered.push({ ...(hasMatcher ? { matcher: args[0] } : {}), listener: (hasMatcher ? args[1] : args[0]) as (write: BoardWrite, signal: AbortSignal) => unknown })
      return { remove: () => undefined }
    },
  } as unknown as InterfaceProvider<'cmod/Board'>
  const board = createModBoard({ served: () => served, session: async () => 'worker', acting: () => undefined })

  board.beforePost({ action: 'post' }, (write) => ({ text: `${write.text} [checked]` }))
  const signal = new AbortController().signal
  const own = await registered[0]?.listener({ session: 'worker', action: 'post', target: 'dev', text: 'deployed' }, signal)
  const other = await registered[0]?.listener({ session: 'lead', action: 'post', target: 'dev', text: 'deployed' }, signal)

  expect(registered[0]?.matcher).toEqual({ action: 'post' })
  expect(own).toEqual({ text: 'deployed [checked]' })
  expect(other).toBeUndefined()
})

test("a Board call a mod makes while its beforeCall listener decides says so, and its next call does not", async () => {
  const callers: unknown[] = []
  let decide: (call: BoardCall, signal: AbortSignal) => unknown = () => undefined
  const served = {
    beforeCall: (_matcher: unknown, listener: typeof decide) => ((decide = listener), { remove: () => undefined }),
    inboxItems: async (as: unknown) => (callers.push(as), { items: [], older: null, mentions: 0, unread: 0 }),
  } as unknown as InterfaceProvider<'cmod/Board'>
  const board = createModBoard({ served: () => served, session: async () => 'jarvis', acting: () => undefined })
  board.beforeCall({ method: 'inbox.items' }, async () => ({ result: await board.inbox.items() }))

  await decide({ session: 'copy', method: 'inbox.items', args: [] }, new AbortController().signal)
  await board.inbox.items()

  expect(callers).toEqual([{ account: 'person+jarvis', isDeciding: true }, { account: 'person+jarvis' }])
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
    { providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods: { post: (as: unknown, channel: string, input: unknown) => (posted.push([as, channel, input]), { id: 'm1' }) as never } }] },
  )
  await tested.start()
  await tested.settle()

  tested.providers[0].tell('Event', postedIn('other'))
  tested.providers[0].tell('Event', postedIn('inbox:items'))
  await told
  await board.post('inbox:items', { text: 'hi' })

  expect([heard, every, posted]).toEqual([['message.posted'], ['other', 'inbox:items'], [[{ account: 'person+test-session' }, 'inbox:items', { text: 'hi' }]]])
})

test("a Board write a person's press runs is the person's, so it wakes the session whose thread it answers, and the same write from the session's own code is the session's", async () => {
  const written: unknown[] = []
  const reply = (as: unknown, id: string, input: unknown) => (written.push([as, id, input]), { id: 'm2' }) as never
  const tested = testMod(
    defineMod({
      name: 'demo',
      hotkeys: { open: { title: 'Show the question', default: 'ctrl+i' } },
      setup(mod) {
        const view: View = mod.views.add({ id: 'question', title: 'Question', render: () => Button({ key: 'yes', label: 'Yes', onPress: () => void board.reply('m1', 'yes') }) })
        mod.hotkeys.open.onPress(() => view.toggle())
      },
    }),
    { providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods: { reply } }] },
  )
  await tested.hotkey('open')

  await tested.shown.view.press('Yes')
  await board.reply('m1', 'checked')

  expect(written).toEqual([
    [{ account: 'person', by: 'press' }, 'm1', 'yes'],
    [{ account: 'person+test-session' }, 'm1', 'checked'],
  ])
})

test("a mod's board.inbox reads and changes its session's inbox, and the Board has no inbox apart from it", async () => {
  const called: unknown[] = []
  const methods = {
    inboxItems: (as: unknown) => (called.push(['items', as]), { items: [], mentions: 0, unread: 0, next: null }) as never,
    inboxSnooze: (as: unknown, id: string, until: string | null) => (called.push(['snooze', as, id, until]), {}) as never,
    inboxDone: (as: unknown, id: string) => (called.push(['done', as, id]), { ok: true }) as never,
  }
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods }] })
  await tested.start()

  await board.inbox.items()
  await board.inbox.snooze('th_a', '2026-12-21T09:00:00Z')
  await board.inbox.done('th_a')

  const own = { account: 'person+test-session' }
  expect(called).toEqual([
    ['items', own],
    ['snooze', own, 'th_a', '2026-12-21T09:00:00Z'],
    ['done', own, 'th_a'],
  ])
  expect(Object.keys(board)).not.toContain('person')
})
