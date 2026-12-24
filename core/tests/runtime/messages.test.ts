import { expect, test } from 'bun:test'
import { messagePages } from '../../src/runtime/messages.js'

const held = Array.from({ length: 250 }, (_, at) => ({ id: `m${at}` }))
const after = (options: Readonly<Record<string, unknown>>, messages = held) => messages.slice(messages.findIndex((message) => message.id === options['after']) + 1)

async function joined(ask: (options: Readonly<Record<string, unknown>>) => Promise<readonly { id: string }[]>, options: Readonly<Record<string, unknown>>) {
  const messages: { id: string }[] = []
  for await (const page of messagePages(ask, options)) messages.push(...page)
  return messages
}

test('a long session is read in pages that join to the whole, and only the first says who reads it', async () => {
  const asked: Readonly<Record<string, unknown>>[] = []

  const read = await joined(async (options) => {
    asked.push(options)
    return after(options).slice(0, options['limit'] as number)
  }, { turn: 't1', reader: 'person+s2' })

  expect(read).toEqual(held)
  expect(asked).toEqual([
    { turn: 't1', reader: 'person+s2', limit: 100 },
    { turn: 't1', after: 'm99', limit: 100 },
    { turn: 't1', after: 'm199', limit: 100 },
  ])
})

test('a device that ignores the page size is asked once more at most, and no message comes twice', async () => {
  for (const length of [250, 100]) {
    let asks = 0

    const read = await joined(async (options) => {
      asks += 1
      return after(options, held.slice(0, length))
    }, {})

    expect(read).toEqual(held.slice(0, length))
    expect(asks).toBeLessThanOrEqual(2)
  }
})
