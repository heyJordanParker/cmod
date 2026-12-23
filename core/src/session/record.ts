export type RecordStatus = 'created' | 'running' | 'restarting' | 'exited'

export type RecordProcess = { readonly pid?: number; readonly procStart?: string; readonly terminal?: string; readonly isExitKept?: true }

export type RecordStop = { readonly reason: 'end' | 'idle' | 'release'; readonly by?: string; readonly message?: string }

export type RecordEnd = { readonly reason: RecordStop['reason'] | 'quit' | 'lost'; readonly at: number; readonly by?: string; readonly message?: string; readonly exitCode?: number }

export type RecordState = {
  readonly status: RecordStatus
  readonly process?: RecordProcess
  readonly startedAt?: number
  readonly stop?: RecordStop
  readonly restartOnceIdle?: true
  readonly crashStarts: readonly number[]
  readonly end?: RecordEnd
}

export type RecordEvent = { readonly at: number } & (
  | { readonly type: 'start' }
  | { readonly type: 'started'; readonly process: RecordProcess }
  | ({ readonly type: 'stop' } & RecordStop)
  | { readonly type: 'restart' }
  | { readonly type: 'exit'; readonly code?: number; readonly isClosedByPerson?: true; readonly isUnstarted?: true }
)

export const maxCrashStarts = 3

export const crashWindowMs = 300_000

export const created: RecordState = { status: 'created', crashStarts: [] }

const without = <Key extends keyof RecordState>(record: RecordState, ...keys: readonly Key[]): Omit<RecordState, Key> => Object.fromEntries(Object.entries(record).filter(([key]) => !(keys as readonly string[]).includes(key))) as Omit<RecordState, Key>

const running = (record: RecordState, process: RecordProcess, at: number): RecordState => ({ ...without(record, 'end'), status: 'running', process, startedAt: at })

const ended = (record: RecordState, end: RecordEnd): RecordState => ({ ...without(record, 'process', 'stop', 'restartOnceIdle'), status: 'exited', end })

const owed = (record: RecordState): RecordState => ({ ...without(record, 'process', 'restartOnceIdle', 'end'), status: 'restarting' })

const reopened = (record: RecordState): RecordState => ({ ...owed(record), crashStarts: [] })

const crashed = (record: RecordState, at: number, exitCode: number | undefined): RecordState => {
  const crashStarts = [...record.crashStarts.filter((each) => at - each < crashWindowMs), at]
  return crashStarts.length >= maxCrashStarts ? { ...ended(record, { reason: 'lost', at, ...(exitCode === undefined ? {} : { exitCode }) }), crashStarts } : { ...owed(record), crashStarts }
}

const exited = (record: RecordState, { at, code, isClosedByPerson, isUnstarted }: Extract<RecordEvent, { readonly type: 'exit' }>): RecordState => {
  if (record.stop !== undefined) return ended(record, { ...record.stop, at, ...(code === undefined ? {} : { exitCode: code }) })
  if (isUnstarted === true) return ended(record, { reason: 'lost', at, ...(code === undefined ? {} : { exitCode: code }) })
  if (record.status === 'restarting' && record.process !== undefined) return owed(record)
  if (record.status !== 'running') return crashed(record, at, code)
  if (code === 0 || isClosedByPerson === true) return ended(record, { reason: 'quit', at, ...(code === undefined ? {} : { exitCode: code }) })
  return code === undefined ? owed(record) : crashed(record, at, code)
}

const stopAsked = ({ reason, by, message }: RecordStop): RecordStop => ({ reason, ...(by === undefined ? {} : { by }), ...(message === undefined ? {} : { message }) })

export function next(record: RecordState, event: RecordEvent): RecordState {
  switch (event.type) {
    case 'start':
      if (record.status === 'exited') return reopened(record)
      if (record.stop === undefined) return record
      return { ...without(record, 'stop'), status: record.status === 'running' ? 'restarting' : record.status }
    case 'started':
      return record.status === 'running' || (record.status === 'restarting' && record.process !== undefined) ? record : running(record, event.process, event.at)
    case 'stop':
      return record.status === 'exited' ? record : { ...record, stop: record.stop ?? stopAsked(event) }
    case 'restart':
      if (record.status === 'exited') return reopened(record)
      return record.status === 'running' ? { ...without(record, 'stop', 'restartOnceIdle'), status: 'restarting' } : without(record, 'stop')
    case 'exit':
      return record.status === 'exited' ? record : exited(record, event)
  }
}
