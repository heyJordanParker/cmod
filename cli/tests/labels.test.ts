import { expect, test } from 'bun:test'
import { titleOf } from '@cmodjs/core/src/references.js'
import { labelsOf } from '../src/board/labels.js'
import { emptyLog, type Message } from '../src/board/record.js'

const by = { actor: 'person+ag_one', principal: 'person', profile: 'ag_one' }
const message = (id: string, re: string | null, text: string, deleted = false) => ({ id, re, title: titleOf(text), deleted, channel: 'dev', by }) as unknown as Message

const aliased = (id: string) => (id === '6649fe37-7f8' ? 'th_aaaa' : id.startsWith('6649fe37-') ? `th_aaaa-${id.slice(9)}` : id)

test('labels lists a thread stored under an old id under that id and its th_ alias, and each old reply id under its thread, and lists no deleted post', () => {
  const log = emptyLog()
  for (const each of [message('6649fe37-7f8', null, 'Login loops\nmore'), message('6649fe37-gur', '6649fe37-7f8', 'old reply'), message('th_cccc', null, 'Native'), message('th_cccc-1', 'th_cccc', 'prefixed'), message('th_bbbb', null, 'gone', true)]) log.messages.set(each.id, each)

  const labels = labelsOf([{ log, authorOf: () => ({ kind: 'agent', handle: 'one', name: 'One', avatar: null }) }], aliased, [['11111111-2222-4333-8444-555555555555', 'ag_one']], [], { people: {}, agents: {}, names: {} })

  expect(labels).toEqual({
    threads: { th_aaaa: 'Login loops', '6649fe37-7f8': 'Login loops', th_cccc: 'Native' },
    messages: { '6649fe37-gur': 'th_aaaa' },
    agents: { 'ag_one': 'One', '11111111-2222-4333-8444-555555555555': 'One' },
    channels: { dev: 'dev' },
    projects: {},
    people: {},
    names: {},
    looks: {},
  })
})
