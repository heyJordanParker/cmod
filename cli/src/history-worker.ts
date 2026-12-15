import { SQLiteError } from 'bun:sqlite'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { checkoutsOf, forgetStale, getSession, indexSessions, isIndexed, listSessions, openHistory, readContexts, readGoal, readMessages, readState, readTasks, readTurns, refreshSession, removeSession, repositoryAt, forgetRepository, placeOf, unrootedSessions, searchMessages, seedRepositories, setRepository, StaleIndex, sweepSessions, type History, type IndexAnswer, type IndexCall } from './history.js'

declare const self: Worker

const reads = { listSessions, getSession, isIndexed, searchMessages, readMessages, readTurns, readContexts, readTasks, readGoal, readState, repositoryAt, placeOf, unrootedSessions, checkoutsOf }

const writes = { indexSessions, sweepSessions, refreshSession, forgetStale, removeSession, setRepository, forgetRepository, seedRepositories }

export type IndexReads = typeof reads

export type IndexWrites = typeof writes

let history: History | undefined

const answer = (answered: IndexAnswer) => postMessage(answered)

self.onmessage = ({ data: { id, method, args } }: MessageEvent<IndexCall>) => {
  const startedAt = performance.now()
  const ran = () => performance.now() - startedAt
  try {
    const isRead = Object.hasOwn(reads, method)
    if (!isRead && !Object.hasOwn(writes, method)) throw new Error(`The conversation index has no ${method}.`)
    const run = (isRead ? reads[method as keyof IndexReads] : writes[method as keyof IndexWrites]) as unknown as (history: History, ...args: readonly unknown[]) => unknown
    const value = run((history ??= openHistory({ isReadOnly: isRead })), ...args)
    answer({ id, value, ms: ran() })
  } catch (error) {
    if (error instanceof StaleIndex) answer({ id, stale: error.stale, ms: ran() })
    else answer({ id, error: error instanceof SQLiteError && error.code !== undefined ? `${messageOf(error)} (${error.code})` : messageOf(error), ms: ran() })
  }
}
