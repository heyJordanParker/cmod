import { expect, test } from 'bun:test'
import { labelsOf } from '../src/board/labels.js'
import { emptyLog, type Message } from '../src/board/record.js'

const by = { actor: 'person+ag_one', principal: 'person', profile: 'ag_one' }
const message = (id: string, re: string | null, text: string, deleted = false) => ({ id, re, text, deleted, channel: 'dev', by }) as unknown as Message

test('labels lists a reply under the thread it belongs to only when its id does not start with its thread id, and lists no deleted post', () => {
  const log = emptyLog()
  for (const each of [message('th_aaaa', null, 'Login loops\nmore'), message('th_aaaa-2', 'th_aaaa', 'prefixed'), message('6649fe37-gur', 'th_aaaa', 'old id'), message('th_bbbb', null, 'gone', true)]) log.messages.set(each.id, each)

  const labels = labelsOf([{ log, authorOf: () => ({ kind: 'agent', handle: 'one', name: 'One', avatar: null }) }], (id) => id, [['11111111-2222-4333-8444-555555555555', 'ag_one']], [])

  expect(labels).toEqual({
    threads: { 'th_aaaa': 'Login loops' },
    messages: { '6649fe37-gur': 'th_aaaa' },
    agents: { 'ag_one': 'One', '11111111-2222-4333-8444-555555555555': 'One' },
    channels: { dev: 'dev' },
    projects: {},
  })
})
