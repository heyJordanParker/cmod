import { expect, test } from 'bun:test'
import { defineMod, describe, references } from '../src/mod.js'
import { testMod } from '../src/testing.js'

const threadMessage = (text: string) => ({ message: { id: 'm', text }, replies: [], cursor: '' }) as never


test('references finds an agent, a thread, a channel, and a project in one reply with their ranges, in order', () => {
  const text = 'Ask @[person+af4cf5be-c629-4eb3-87ce-995ba7497689] about #6649fe37-6z7, posted in #channel:cmod/dev for #project:jordan/cmod.'

  const found = references(text)

  expect(found).toEqual([
    { kind: 'agent', id: 'af4cf5be-c629-4eb3-87ce-995ba7497689', start: 4, end: 51 },
    { kind: 'thread', id: '6649fe37-6z7', start: 58, end: 71 },
    { kind: 'channel', id: 'cmod/dev', start: 83, end: 102 },
    { kind: 'project', id: 'jordan/cmod', start: 107, end: 126 },
  ])
  expect(found.map((each) => text.slice(each.start, each.end))).toEqual(['@[person+af4cf5be-c629-4eb3-87ce-995ba7497689]', '#6649fe37-6z7', '#channel:cmod/dev', '#project:jordan/cmod'])
})

test('references leaves out the punctuation after a thread id, a thread id with a word before its #, and a bare #channel', () => {
  expect(references('Done in #af4cf5be-c629-4eb3-87ce-995ba7497689-g0.')).toEqual([{ kind: 'thread', id: 'af4cf5be-c629-4eb3-87ce-995ba7497689-g0', start: 8, end: 50 }])
  expect(references('abc#6649fe37-6z7 and a bare #channel and #channel: here')).toEqual([])
})

test('describe answers each kind\'s label, in order', async () => {
  const longLine = 'x'.repeat(100)
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }), {
    sessions: [{ id: 'af4cf5be-c629-4eb3-87ce-995ba7497689', title: 'Fix the login bug' }],
    providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods: { thread: (_as, id) => threadMessage(id === '6649fe37-6z7' ? 'Tag every reference\nsecond line' : longLine) } }],
  })
  await tested.start()

  const labels = await describe([
    { kind: 'agent', id: 'af4cf5be-c629-4eb3-87ce-995ba7497689' },
    { kind: 'thread', id: '6649fe37-6z7' },
    { kind: 'thread', id: '6649fe37-long' },
    { kind: 'channel', id: 'cmod/dev' },
    { kind: 'project', id: 'jordan/cmod' },
  ])

  expect(labels).toEqual(['Fix the login bug', 'Tag every reference', 'x'.repeat(80), 'cmod/dev', 'jordan/cmod'])
})

test('describe answers the first 8 characters of a missing session and the id of a missing thread, and never throws', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }), {
    providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods: { thread: () => { throw new Error('no such thread') } } }],
  })
  await tested.start()

  const labels = await describe([
    { kind: 'agent', id: 'af4cf5be-c629-4eb3-87ce-995ba7497689' },
    { kind: 'thread', id: '6649fe37-6z7' },
  ])

  expect(labels).toEqual(['af4cf5be', '6649fe37-6z7'])
})
