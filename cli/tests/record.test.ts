import { expect, test } from 'bun:test'
import { aliasOfRoot } from '../src/board/aliases.js'
import { emptyLog, foldEntry, type BoardEntry } from '../src/board/record.js'

const by = { actor: 'person+ag_one', principal: 'person', profile: 'ag_one' }
const other = { actor: 'person+ag_two', principal: 'person', profile: 'ag_two' }

const posted = (seq: number, id: string, re: string | null, labels: Record<string, string>): BoardEntry => ({ seq, at: `2026-12-23T04:00:0${seq}Z`, type: 'message.posted', payload: { id, key: null, channel: 'dev', text: id, re, replyTo: null, labels, noSync: false, by } })

test('a thread keeps its label changes in the order its entries arrived, whoever else the entries came between', () => {
  const log = emptyLog()
  foldEntry(log, posted(1, 'th_aaaaaaaaaaaa', null, { stage: 'todo' }))
  foldEntry(log, posted(2, 'th_bbbbbbbbbbbb', null, { stage: 'build' }))
  foldEntry(log, { seq: 3, at: '2026-12-23T04:00:03Z', type: 'labels.changed', payload: { id: 'th_aaaaaaaaaaaa', thread: 'th_aaaaaaaaaaaa', set: { stage: 'review', due: 'soon' }, unset: ['old'], by: other } })

  expect(log.labelChanges.get('th_aaaaaaaaaaaa')).toEqual([
    { label: 'stage', value: 'todo', by, at: '2026-12-23T04:00:01Z' },
    { label: 'stage', value: 'review', by: other, at: '2026-12-23T04:00:03Z' },
    { label: 'due', value: 'soon', by: other, at: '2026-12-23T04:00:03Z' },
    { label: 'old', value: null, by: other, at: '2026-12-23T04:00:03Z' },
  ])
  expect(log.labelChanges.get('th_bbbbbbbbbbbb')).toEqual([{ label: 'stage', value: 'build', by, at: '2026-12-23T04:00:02Z' }])
})

test('a thread is found by the alias of its old id, and a reply moves the thread stamp the reader caches against', () => {
  const log = emptyLog()
  foldEntry(log, posted(1, '6649fe37-1', null, {}))
  const stamped = log.touched.get('6649fe37-1')
  foldEntry(log, posted(2, '6649fe37-2', '6649fe37-1', {}))

  expect([log.aliases.get(aliasOfRoot('6649fe37-1')), stamped, log.touched.get('6649fe37-1')]).toEqual(['6649fe37-1', 1, 2])
})
