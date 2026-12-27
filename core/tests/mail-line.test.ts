import { expect, test } from 'bun:test'
import { boardPostOf, mailLineOf, subjectOf } from '../src/records.js'
import { saysMail } from '../src/runtime/held-mail.js'

const root = { id: 'th_aaaaaaaaaaaa', channel: 'cmod', text: 'Fix the build\n\nSource: the run', thread: 'th_aaaaaaaaaaaa' }
const board = { id: 'board', kind: 'system', handle: 'board', name: 'Board' }
const orchestrator = { id: 'person+ag_cg4otpowt7am', kind: 'agent', handle: 'af4cf5be', name: 'cmod' }
const mailOf = (id: number, event: Record<string, unknown>) => `<cmod-message id="${id}">\n<board-event>${JSON.stringify(event)}</board-event>\n</cmod-message>`
const eventOf = (type: string, actor: Record<string, unknown>, more: Record<string, unknown> = {}, message: Record<string, unknown> = root) => ({ cursor: 'c', type, payload: { id: root.id, thread: root.id, ...more }, message, actor })

test('a task.ready, a task.assigned, and a labels.changed event each read as a sentence that names the thread', () => {
  const lines = [
    mailLineOf(mailOf(1, eventOf('task.ready', board, { for: 'person+ag_x' }))),
    mailLineOf(mailOf(2, eventOf('task.assigned', orchestrator, { for: 'person+ag_x' }))),
    mailLineOf(mailOf(3, eventOf('labels.changed', orchestrator, { set: { stage: 'build', due: '2026-12-24' }, unset: [] }))),
    mailLineOf(mailOf(4, eventOf('labels.changed', orchestrator, { set: {}, unset: ['due'] }))),
    mailLineOf(mailOf(5, eventOf('labels.changed', orchestrator, { set: { stage: 'verify' }, unset: ['due', 'wake'] }))),
  ]

  expect(lines).toEqual([
    'Message 1 in #cmod: Fix the build is ready for you',
    'Message 2 from cmod (af4cf5be) in #cmod: Fix the build is assigned to you',
    'Message 3 from cmod (af4cf5be) in #cmod: Fix the build now has stage=build, due=2026-12-24',
    'Message 4 from cmod (af4cf5be) in #cmod: Fix the build no longer has due',
    'Message 5 from cmod (af4cf5be) in #cmod: Fix the build now has stage=verify and no longer has due, wake',
  ])
})

test('every other Board event reads as its type in words and the title, also one this version does not know, and none shows as JSON', () => {
  const lines = [
    mailLineOf(mailOf(6, eventOf('task.canceled', orchestrator, { reason: 'dropped' }))),
    mailLineOf(mailOf(7, eventOf('task.blockedByAdded', board))),
    mailLineOf(mailOf(8, { cursor: 'c', type: 'thing.happened', payload: {}, actor: board })),
    mailLineOf(mailOf(9, { type: 'inbox.resumed', items: [{ thread: 'th_a' }] })),
  ]

  expect(lines).toEqual([
    'Message 6 from cmod (af4cf5be) in #cmod: task canceled: Fix the build',
    'Message 7 in #cmod: task blocked by added: Fix the build',
    'Message 8: thing happened',
    'Message 9: inbox resumed',
  ])
})

test('boardPostOf answers for every Board event, with no sender when the Board itself acted', () => {
  const body = (event: Record<string, unknown>) => `<board-event>${JSON.stringify(event)}</board-event>`
  const posted = { id: 'th_aaaaaaaaaaaa-1', channel: 'cmod', text: 'Done.\nMore.', author: { kind: 'person', handle: 'jordan', name: 'jordan', avatar: null } }

  expect([
    boardPostOf(body(eventOf('task.ready', board))),
    boardPostOf(body(eventOf('task.assigned', orchestrator))),
    boardPostOf(body(eventOf('message.posted', orchestrator, {}, posted))),
    boardPostOf('<board-event>{"nothing":1}</board-event>'),
  ]).toEqual([
    { channel: 'cmod', text: 'Fix the build is ready for you' },
    { sender: 'cmod (af4cf5be)', channel: 'cmod', text: 'Fix the build is assigned to you' },
    { sender: 'jordan', channel: 'cmod', text: 'Done.\nMore.' },
    undefined,
  ])
})

test('a link in a line reads as its text, and the cut comes after it', () => {
  const posted = { id: 'th_aaaaaaaaaaaa-2', channel: 'cmod', text: '[revision 4](https://github.com/heyJordanParker/cmod/commit/abcdef12) is up', author: { kind: 'person', handle: 'jordan', name: 'jordan', avatar: null } }

  expect(mailLineOf(mailOf(10, { type: 'message.posted', payload: {}, message: posted }))).toBe('Message 10 from jordan in #cmod: revision 4 is up')
})

test('a subject reads as plain words, with no tag and no markup', () => {
  expect(subjectOf('Read <u>this</u> <ins>now</ins> **bold**')).toBe('Read this now bold')
  expect(subjectOf('The deploy is <mark>Blocked</mark> on the key')).toBe('The deploy is Blocked on the key')
})

test('a subject that is cut ends at a whole word and a mark, and one word longer than the limit is cut where it stands', () => {
  const long = Array.from({ length: 40 }, (_, each) => `word${each}`).join(' ')
  const cut = subjectOf(long)

  expect([cut.length <= 120, cut.endsWith('…'), long.startsWith(cut.slice(0, -1)), long[cut.length - 1]]).toEqual([true, true, true, ' '])
  expect(subjectOf('x'.repeat(200))).toBe(`${'x'.repeat(119)}…`)
  expect(subjectOf('a short one')).toBe('a short one')
})

test('a long title is cut so that the sentence about it keeps its ending', () => {
  const title = Array.from({ length: 40 }, (_, each) => `word${each}`).join(' ')
  const line = mailLineOf(mailOf(11, eventOf('task.ready', board, {}, { ...root, text: title })))

  expect(line?.endsWith('… is ready for you')).toBe(true)
  expect(line?.slice('Message 11 in #cmod: '.length).length).toBeLessThanOrEqual(120)
})

test('a message without its own tag is found in the hook feedback that wraps it in one', () => {
  const said = 'Stop hook blocking error from command "Stop": <cmod-message id="4" by="the person">\nShip it.\n</cmod-message>'

  expect(saysMail([said], 4, 'Ship it.')).toBe(true)
  expect(saysMail([said], 5, 'Ship it.')).toBe(false)
})
