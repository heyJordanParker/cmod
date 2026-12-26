import { Database, SQLiteError } from 'bun:sqlite'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export const shardVersion = 2

const messagesTable = 'create table messages (row integer primary key, id text not null, session integer not null, task integer not null, type integer not null, context integer not null, turn integer, agent_type integer, at integer not null, seq integer not null, place text not null, built integer not null, unique (session, task, seq));\n'

const messageIndexes = `create index messages_by_id on messages (id);
create index messages_by_turn on messages (turn, type);
`

const shardSchema = `
create table names (id integer primary key, name text not null unique);
insert into names (id, name) values (0, '');
${messagesTable}${messageIndexes}create virtual table message_text using fts5 (said, note, call, other, tokenize = 'unicode61 remove_diacritics 2', content = '', contentless_delete = 1);
`

const weekFile = /^(\d{4}-W\d{2})\.sqlite$/

const dayMs = 86_400_000

export const busyTimeoutMs = 120_000
export const lockWaitMs = 5_000

export const walLimitBytes = 16_777_216

const walLimitFrames = 4_096

const checkpointWaitMs = 1_000

export type Shards = {
  weeks(): string[]
  shard(week: string): Database
  existing(week: string): Database | undefined
  // A reader's week of version 1 reads through a view until its move ends. Returns whether a move ended since the last call.
  settle(): boolean
  // Whether any of these weeks is a file of version 1, which a write into it waits to move.
  hasUnmoved(weeks: readonly string[]): boolean
  // Whether a reader's week reads through the view, whose messages come in the order of their `offset` and `part`.
  isViewed(week: string): boolean
  close(): void
}

// A week file of version 1 read as version 2 is: seq and place come from the line's offset, as moveShard gives them, and a tool result's place has no call offset until its week has moved.
const unmovedView = `create temp view messages as select row, id, session, task, type, context, turn, agent_type, at, offset, part, offset * 1024 + part as seq, (select name from names where id = m.task) || ':' || m.offset || ':' || m.length || ':' || m.part as place, built, source from main.messages m`

const unmoved = new WeakSet<Database>()

// The words of a week, from its own index. A reader makes it before query_only refuses it.
const listedWords = 'create virtual table temp.listed using fts5vocab(main, message_text, row)'

// SQLite names each cause of a busy file with a code of its own, such as SQLITE_BUSY_RECOVERY after a crash.
const isBusy = (error: unknown) => error instanceof SQLiteError && error.code?.startsWith('SQLITE_BUSY') === true

function settled(db: Database): boolean {
  if (!unmoved.has(db) || db.query<{ user_version: number }, []>('pragma user_version').get()?.user_version !== shardVersion) return false
  db.exec('pragma query_only = 0; drop view temp.messages; pragma query_only = 1')
  unmoved.delete(db)
  return true
}

export function openShards(folder: string | undefined, isReadOnly = false): Shards {
  const open = new Map<string, Database>()
  const moved = new Set<string>()
  const probed = new Map<string, number>()
  const pathOf = (week: string) => (folder === undefined ? ':memory:' : join(folder, `${week}.sqlite`))
  const opened = (week: string) => {
    const found = open.get(week)
    if (found !== undefined) {
      settled(found)
      return found
    }
    if (folder !== undefined) mkdirSync(folder, { recursive: true })
    const db = openShard(pathOf(week), isReadOnly)
    if (db !== undefined) open.set(week, db)
    return db
  }
  return {
    weeks() {
      const onDisk = folder === undefined || !existsSync(folder) ? [] : readdirSync(folder).flatMap((name) => weekFile.exec(name)?.[1] ?? [])
      return [...new Set([...onDisk, ...open.keys()])].toSorted()
    },
    shard(week) {
      const db = opened(week)
      if (db === undefined) throw new Error(`The conversation index opened ${pathOf(week)} to read, and only its writer adds a week.`)
      return db
    },
    existing(week) {
      return open.has(week) || (folder !== undefined && existsSync(pathOf(week))) ? opened(week) : undefined
    },
    isViewed(week) {
      const found = open.get(week)
      return found !== undefined && unmoved.has(found)
    },
    hasUnmoved(weeks) {
      return weeks.some((week) => {
        const held = open.get(week)
        if (folder === undefined || moved.has(week) || (held !== undefined && !unmoved.has(held)) || !existsSync(pathOf(week))) return false
        if (held !== undefined) return !settled(held)
        if (Date.now() - (probed.get(week) ?? 0) < 1000) return true
        const probe = new Database(pathOf(week), { readonly: true })
        try {
          const isUnmoved = probe.query<{ user_version: number }, []>('pragma user_version').get()?.user_version === shardVersion - 1
          if (isUnmoved) probed.set(week, Date.now())
          else moved.add(week)
          return isUnmoved
        } catch (error) {
          if (isBusy(error)) return true
          throw error
        } finally {
          probe.close()
        }
      })
    },
    settle() {
      return [...open.values()].map(settled).includes(true)
    },
    close() {
      for (const db of open.values()) db.close()
      open.clear()
    },
  }
}

function openShard(path: string, isReadOnly: boolean): Database | undefined {
  const db = new Database(path)
  try {
    db.exec(`pragma busy_timeout = ${busyTimeoutMs}`)
    switchToWal(db)
    db.exec('pragma synchronous = normal')
    db.exec(`pragma journal_size_limit = ${walLimitBytes}`)
    const versionOf = () => db.query<{ user_version: number }, []>('pragma user_version').get()?.user_version ?? 0
    if (isReadOnly && versionOf() === shardVersion - 1) {
      db.exec(unmovedView)
      db.exec(listedWords)
      db.exec('pragma query_only = 1')
      unmoved.add(db)
      return db
    }
    if (versionOf() === shardVersion - 1) db.transaction(() => (versionOf() === shardVersion - 1 ? moveShard(db) : undefined)).immediate()
    const built = () => {
      const version = versionOf()
      if (version > shardVersion) throw new Error(`A newer cmod wrote ${path} at version ${version}, and this cmod reads version ${shardVersion}. Run cmod update cmod.`)
      return version === shardVersion
    }
    if (isReadOnly && !built()) {
      db.close()
      return undefined
    }
    if (isReadOnly) db.exec(`${listedWords}; pragma query_only = 1`)
    else if (!built())
      db.transaction(() => {
        if (built()) return
        db.exec(shardSchema)
        db.exec(`pragma user_version = ${shardVersion}`)
      }).immediate()
    if (!isReadOnly) db.exec(listedWords)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

// A week file of version 1 names each message by its line in a file of the conversation and keeps the message's text beside it. Version 2 names it by the adapter's place, which that line gives again, and takes the text from the adapter. A tool result's place ends in the offset of its call.
function moveShard(db: Database): void {
  db.exec('alter table messages rename to moved; drop index messages_by_id; drop index messages_by_turn;')
  db.exec(messagesTable)
  db.exec(`insert into messages (row, id, session, task, type, context, turn, agent_type, at, seq, place, built)
    select row, id, session, task, type, context, turn, agent_type, at, offset * 1024 + part, (select name from names where id = moved.task) || ':' || offset || ':' || length || ':' || part, built from moved`)
  const typed = (name: string) => db.query<{ id: number }, [string]>('select id from names where name = ?').get(name)?.id ?? -1
  const callId = (source: Uint8Array) => /"callId":"([^"]*)"/.exec(Buffer.from(Bun.zstdDecompressSync(source).subarray(0, 512)).toString())?.[1]
  const callKey = (row: { session: number; task: number; source: Uint8Array }) => {
    const call = callId(row.source)
    return call === undefined ? undefined : `${row.session}:${row.task}:${call}`
  }
  const calls = new Map<string, number>()
  for (const row of db.query<{ session: number; task: number; offset: number; source: Uint8Array }, [number]>('select session, task, offset, source from moved where type = ?').iterate(typed('toolCall'))) {
    const key = callKey(row)
    if (key !== undefined) calls.set(key, row.offset)
  }
  const named = db.query('update messages set place = place || \':\' || ? where row = ?')
  for (const row of db.query<{ row: number; session: number; task: number; source: Uint8Array }, [number]>('select row, session, task, source from moved where type = ?').iterate(typed('toolResult'))) {
    const key = callKey(row)
    const offset = key === undefined ? undefined : calls.get(key)
    if (offset !== undefined) named.run(offset, row.row)
  }
  db.exec(`drop table moved; ${messageIndexes} pragma user_version = ${shardVersion};`)
}

export function switchToWal(db: Database): void {
  if (db.filename === ':memory:' || db.filename === '') return
  const giveUpAt = Date.now() + busyTimeoutMs
  for (;;) {
    try {
      db.exec('pragma journal_mode = wal')
      return
    } catch (error) {
      if (!isBusy(error) || Date.now() > giveUpAt) throw error
      Bun.sleepSync(10)
    }
  }
}

export function boundWal(db: Database): void {
  const { log } = db.query<{ log: number }, []>('pragma wal_checkpoint(passive)').get() ?? { log: 0 }
  if (log <= walLimitFrames) return
  db.exec(`pragma busy_timeout = ${checkpointWaitMs}`)
  try {
    db.exec('pragma wal_checkpoint(truncate)')
  } finally {
    db.exec(`pragma busy_timeout = ${busyTimeoutMs}`)
  }
}

const interned = new WeakMap<Database, Map<string, number>>()

export function nameId(db: Database, name: string): number {
  const known = interned.get(db) ?? new Map<string, number>()
  interned.set(db, known)
  const found = known.get(name)
  if (found !== undefined) return found
  const id = db.query<{ id: number }, [string]>('insert into names (name) values (?) on conflict (name) do update set name = name returning id').get(name)?.id ?? 0
  known.set(name, id)
  return id
}

export function forgetNames(db: Database): void {
  interned.delete(db)
}

export function weekOf(at: string): string {
  const ms = Date.parse(at)
  const day = new Date(Number.isFinite(ms) ? ms : 0)
  const thursday = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()))
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7))
  const year = thursday.getUTCFullYear()
  const week = Math.ceil(((thursday.getTime() - Date.UTC(year, 0, 1)) / dayMs + 1) / 7)
  return `${year}-W${String(week).padStart(2, '0')}`
}

export function weekEndMs(week: string): number {
  const [year = 0, number = 0] = week.split('-W').map(Number)
  const fourth = new Date(Date.UTC(year, 0, 4))
  const monday = Date.UTC(year, 0, 4) - ((fourth.getUTCDay() || 7) - 1) * dayMs
  return monday + number * 7 * dayMs
}
