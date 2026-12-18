import { expect, test } from 'bun:test'
import { references } from '../src/mod.js'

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
