import type { Change } from '@cmodjs/core/src/store.js'
import type { Database } from '../database.js'

export type Streamed<Entry> = { readonly id: string; readonly device: string; readonly sequence: number; readonly entry: Entry }

export type Stream = {
  readonly device: string
  next(): number
  append<Entry extends { readonly at: string }>(stream: string, entries: readonly Entry[]): Streamed<Entry>[]
  has(prefix: string): boolean
  read<Entry>(prefix: string, since?: number, limit?: number): Streamed<Entry>[]
  each<Entry>(prefix: string, options?: { readonly descending?: boolean }): Iterable<Streamed<Entry>>
  get<Entry>(sequences: readonly number[]): Streamed<Entry>[]
  isOwn(id: string): boolean
  observe(ids: readonly string[]): void
}

export const boardDatabase = 'board'

const counter = 'board-counter'
const clock = 'board-clock'

export const streamOf = (id: string): string => id.slice(0, id.indexOf('/'))

export function entryKey(stream: string, at: string, device: string, number: number): string {
  return `${stream}/${at}/${device}/${number.toString(36).padStart(8, '0')}`
}

export const deviceOfKey = (id: string): string => id.split('/').at(-2) ?? ''

export const numberOfKey = (id: string): number => parseInt(id.slice(id.lastIndexOf('/') + 1), 36)

export const timeOfKey = (id: string): number => Date.parse(id.split('/')[1] ?? '')

export function createStream(database: Database, device: string): Stream {
  let last = Number(database.getLocal(counter) ?? 0)
  let latest = Number(database.getLocal(clock) ?? 0)
  const streamed = <Entry>({ sequence, document }: Change): Streamed<Entry> => ({ id: document.id, device: deviceOfKey(document.id), sequence, entry: document.body as Entry })
  const stamp = (at: string) => {
    latest = Math.max(Date.parse(at), latest + 1)
    return new Date(latest).toISOString()
  }
  const byId = (one: { readonly id: string }, other: { readonly id: string }) => (one.id < other.id ? -1 : one.id > other.id ? 1 : 0)
  return {
    device,
    next() {
      last += 1
      database.putLocal(counter, last)
      return last
    },
    append<Entry extends { readonly at: string }>(stream: string, entries: readonly Entry[]) {
      const written: Change[] = []
      const stop = database.onChange((change) => void written.push(change))
      try {
        database.putAll(entries.map((entry) => ({ id: entryKey(stream, stamp(entry.at), device, (last += 1)), body: entry, base: null })))
      } finally {
        stop()
      }
      database.putLocal(counter, last)
      database.putLocal(clock, latest)
      return written.map(({ sequence, document }): Streamed<Entry> => ({ id: document.id, device, sequence, entry: document.body as unknown as Entry }))
    },
    has: (prefix) => database.changes({ prefix, limit: 1 }).length > 0,
    read: <Entry>(prefix: string, since = 0, limit?: number) =>
      database
        .changes({ prefix, since, ...(limit === undefined ? {} : { limit }) })
        .filter(({ document }) => !document.isDeleted)
        .map((change) => streamed<Entry>(change))
        .sort(byId),
    *each<Entry>(prefix: string, { descending = false }: { readonly descending?: boolean } = {}) {
      for (const change of database.allDocs({ prefix, descending })) yield streamed<Entry>(change)
    },
    get: <Entry>(sequences: readonly number[]) => Array.from(database.allDocs({ sequences }), (change) => streamed<Entry>(change)).sort(byId),
    isOwn: (id) => deviceOfKey(id) === device,
    observe(ids) {
      const seen = ids.reduce((most, id) => Math.max(most, timeOfKey(id) || 0), latest)
      if (seen === latest) return
      latest = seen
      database.putLocal(clock, latest)
    },
  }
}
