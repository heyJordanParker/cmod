import { SQLiteError } from 'bun:sqlite'
import { workerData } from 'node:worker_threads'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { checkoutsOf, listWords, moveWeeks, repositories, metadataParents, forgetStale, getSession, indexSessions, isIndexed, isMoving, listSessions, openHistory, readContexts, readGoal, readMessages, readOpenings, readReplies, readTasks, readUsage, readTurns, refreshSession, removeSession, titlesOf, repositoryAt, forgetRepository, placeOf, unrootedSessions, searchMessages, seedRepositories, setRepository, StaleIndex, sweepSessions, type History, type IndexAnswer, type IndexCall } from './history.js'
import { bridgedSource, type Bridge } from './source.js'

declare const self: Worker

const reads = { listSessions, getSession, titlesOf, isIndexed, isMoving, searchMessages, readMessages, readTurns, readOpenings, readReplies, readContexts, readTasks, readGoal, readUsage, repositoryAt, placeOf, unrootedSessions, checkoutsOf, repositories }

const writes = { listWords, moveWeeks, indexSessions, sweepSessions, refreshSession, forgetStale, removeSession, setRepository, forgetRepository, seedRepositories, metadataParents }

export type IndexReads = typeof reads

export type IndexWrites = typeof writes

let history: History | undefined

self.onmessage = ({ data: { id, method, args } }: MessageEvent<IndexCall>) => {
  const startedAt = performance.now()
  const ran = () => performance.now() - startedAt
  const answer = (answered: Omit<IndexAnswer, 'startedAt' | 'endedAt'>) => postMessage({ ...answered, startedAt: performance.timeOrigin + startedAt, endedAt: performance.timeOrigin + performance.now() } satisfies IndexAnswer)
  try {
    const isRead = Object.hasOwn(reads, method)
    if (!isRead && !Object.hasOwn(writes, method)) throw new Error(`The conversation index has no ${method}.`)
    const run = (isRead ? reads[method as keyof IndexReads] : writes[method as keyof IndexWrites]) as unknown as (history: History, ...args: readonly unknown[]) => unknown
    const opened = (history ??= openHistory({ isReadOnly: isRead, ...(workerData === null || workerData === undefined ? {} : { source: bridgedSource(workerData as Bridge) }) }))
    // A week the move ended while this read ran changed under it, so the read runs again on the moved week.
    const value = (() => {
      try {
        return run(opened, ...args)
      } catch (error) {
        if (isRead && opened.shards.settle()) return run(opened, ...args)
        throw error
      }
    })()
    answer({ id, value, ms: ran() })
  } catch (error) {
    if (error instanceof StaleIndex) answer({ id, stale: error.stale, ms: ran() })
    else answer({ id, error: error instanceof SQLiteError && error.code !== undefined ? `${messageOf(error)} (${error.code})` : messageOf(error), ms: ran() })
  }
}
