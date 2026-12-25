import { expect, test } from 'bun:test'
import type { ChangePage } from '@cmodjs/core/src/session/session.js'
import { NotHeld, readingAhead, type HeldSource } from '../src/source.js'

const pageAt = (cursor: string, options: { readonly isLast?: boolean; readonly isRestart?: boolean } = {}) => ({ cursor, isLast: options.isLast ?? false, isRestart: options.isRestart ?? false, changes: [], requests: [] }) as unknown as ChangePage

// An adapter of one session with pages p1, p2 and p3, which writes each question it is asked into `log`.
function adapter(log: string[], page: (after: string | null) => Promise<ChangePage> = async (after) => pageAt(after === null ? 'p1' : after === 'p1' ? 'p2' : 'p3', { isLast: after === 'p2' })): HeldSource {
  return {
    sessions: async () => [],
    holds: async () => true,
    messages: async () => [],
    changes: (native, after) => {
      log.push(`ask ${native} ${after}`)
      return page(after)
    },
  }
}

test('the next page is asked for before the index has written the one before it', async () => {
  const log: string[] = []
  const source = readingAhead(adapter(log))

  const first = await source.changes('s1', null)
  log.push(`write ${first.cursor}`)
  const second = await source.changes('s1', first.cursor)
  log.push(`write ${second.cursor}`)
  const third = await source.changes('s1', second.cursor)

  expect([first.cursor, second.cursor, third.cursor]).toEqual(['p1', 'p2', 'p3'])
  expect(log).toEqual(['ask s1 null', 'ask s1 p1', 'write p1', 'ask s1 p2', 'write p2'])
})

test('each page of a session is asked for once, and the last page asks for no more', async () => {
  const log: string[] = []
  const source = readingAhead(adapter(log))

  let page = await source.changes('s1', null)
  while (!page.isLast) page = await source.changes('s1', page.cursor)

  expect(log).toEqual(['ask s1 null', 'ask s1 p1', 'ask s1 p2'])
})

test('a page that says the conversation starts again is followed by no page read ahead, and the next question is read fresh', async () => {
  const log: string[] = []
  const source = readingAhead(adapter(log, async (after) => pageAt(after === null ? 'q1' : 'q2', { isRestart: after === null })))

  const restarted = await source.changes('s1', null)
  expect([restarted.isRestart, log]).toEqual([true, ['ask s1 null']])

  const fresh = await source.changes('s1', null)
  expect([fresh.cursor, log]).toEqual(['q1', ['ask s1 null', 'ask s1 null']])
})

test('a question from another place than the page read ahead gets its own read', async () => {
  const log: string[] = []
  const source = readingAhead(adapter(log))
  await source.changes('s1', null)

  const other = await source.changes('s2', null)

  expect([other.cursor, log]).toEqual(['p1', ['ask s1 null', 'ask s1 p1', 'ask s2 null', 'ask s2 p1']])
})

test('a page read ahead that fails is asked for again when the index comes to it', async () => {
  const log: string[] = []
  let failures = 1
  const source = readingAhead(
    adapter(log, async (after) => {
      if (after === 'p1' && failures-- > 0) throw new NotHeld('No adapter holds session s1.')
      return pageAt(after === null ? 'p1' : 'p2', { isLast: after === 'p1' })
    }),
  )

  const first = await source.changes('s1', null)
  const second = await source.changes('s1', first.cursor)

  expect([second.cursor, log]).toEqual(['p2', ['ask s1 null', 'ask s1 p1', 'ask s1 p1']])
})
