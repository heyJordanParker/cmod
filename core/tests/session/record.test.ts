import { expect, test } from 'bun:test'
import { created, crashWindowMs, next, type RecordEvent, type RecordState } from '../../src/session/record.js'

const process = { pid: 7, terminal: 't1' }
const other = { pid: 8, terminal: 't2' }
const stop = { reason: 'end' as const, by: 'jordan' }

const states = {
  created,
  'created, stopped': { ...created, stop },
  running: { status: 'running', process, startedAt: 1, crashStarts: [] },
  'running, stopped': { status: 'running', process, startedAt: 1, crashStarts: [], stop },
  'restarting, old process named': { status: 'restarting', process, startedAt: 1, crashStarts: [] },
  'restarting, old process named, stopped': { status: 'restarting', process, startedAt: 1, crashStarts: [], stop },
  'restarting, no process': { status: 'restarting', startedAt: 1, crashStarts: [] },
  'restarting, no process, stopped': { status: 'restarting', startedAt: 1, crashStarts: [], stop },
  exited: { status: 'exited', startedAt: 1, crashStarts: [2, 3, 4], end: { reason: 'lost', at: 4 } },
} as const satisfies Readonly<Record<string, RecordState>>

const events = {
  start: { type: 'start', at: 10 },
  started: { type: 'started', process: other, at: 10 },
  stop: { type: 'stop', reason: 'idle', at: 10 },
  restart: { type: 'restart', at: 10 },
  'exit 0': { type: 'exit', code: 0, at: 10 },
  'exit 1': { type: 'exit', code: 1, at: 10 },
  'exit, power cut': { type: 'exit', at: 10 },
} as const satisfies Readonly<Record<string, RecordEvent>>

const said = (record: RecordState, before: RecordState): string => {
  if (JSON.stringify(record) === JSON.stringify(before)) return 'no change'
  const named = record.process === undefined ? '' : ` ${record.process.pid}`
  return `${record.status}${named}${record.stop === undefined ? '' : `, stop ${record.stop.reason}`}${record.end === undefined ? '' : ` ${record.end.reason}`}${record.crashStarts.length === 0 ? '' : `, ${record.crashStarts.length} crash`}`
}

const table: Readonly<Record<keyof typeof states, readonly string[]>> = {
  created: ['no change', 'running 8', 'created, stop idle', 'no change', 'restarting, 1 crash', 'restarting, 1 crash', 'restarting, 1 crash'],
  'created, stopped': ['created', 'running 8, stop end', 'no change', 'created', 'exited end', 'exited end', 'exited end'],
  running: ['no change', 'no change', 'running 7, stop idle', 'restarting 7', 'exited quit', 'restarting, 1 crash', 'restarting'],
  'running, stopped': ['restarting 7', 'no change', 'no change', 'restarting 7', 'exited end', 'exited end', 'exited end'],
  'restarting, old process named': ['no change', 'no change', 'restarting 7, stop idle', 'no change', 'restarting', 'restarting', 'restarting'],
  'restarting, old process named, stopped': ['restarting 7', 'no change', 'no change', 'restarting 7', 'exited end', 'exited end', 'exited end'],
  'restarting, no process': ['no change', 'running 8', 'restarting, stop idle', 'no change', 'restarting, 1 crash', 'restarting, 1 crash', 'restarting, 1 crash'],
  'restarting, no process, stopped': ['restarting', 'running 8, stop end', 'no change', 'restarting', 'exited end', 'exited end', 'exited end'],
  exited: ['restarting', 'running 8, 3 crash', 'no change', 'restarting', 'no change', 'no change', 'no change'],
}

for (const [name, record] of Object.entries(states)) {
  test(`a ${name} session answers every event as the Plan's table says`, () => {
    const answered = Object.values(events).map((event) => said(next(record, event), record))

    expect(answered).toEqual([...table[name as keyof typeof states]])
  })
}

test('a session that crashes three times in 5 minutes gives up, and one whose crashes are further apart starts again', () => {
  const crashes = (...times: readonly number[]) => times.reduce<RecordState>((record, at) => next(next(record, { type: 'started', process, at }), { type: 'exit', code: 1, at }), created)

  expect(crashes(0, 1000, 2000)).toMatchObject({ status: 'exited', end: { reason: 'lost', at: 2000, exitCode: 1 } })
  expect(crashes(0, 1000, crashWindowMs + 1)).toMatchObject({ status: 'restarting', crashStarts: [1000, crashWindowMs + 1] })
})

test('a session the person opens after it gave up starts with no crash counted, and a stop keeps who asked and why', () => {
  const opened = next(states.exited, events.start)
  const stopped = next(next(states.running, { type: 'stop', reason: 'end', by: 'jarvis', message: 'Moved', at: 5 }), { type: 'exit', code: 143, at: 6 })

  expect(opened).toEqual({ status: 'restarting', startedAt: 1, crashStarts: [] })
  expect(stopped.end).toEqual({ reason: 'end', by: 'jarvis', message: 'Moved', at: 6, exitCode: 143 })
})

test('a session whose program ended before Claude Code came up is lost, so its starter hears it once and nothing starts it again', () => {
  const record = next(next(created, { type: 'started', process, at: 1 }), { type: 'exit', code: 1, isUnstarted: true, at: 2 })

  expect(record).toMatchObject({ status: 'exited', end: { reason: 'lost', at: 2, exitCode: 1 } })
})
