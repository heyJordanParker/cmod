import { Database, SQLiteError } from 'bun:sqlite'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export const shardVersion = 1

const shardSchema = `
create table names (id integer primary key, name text not null unique);
insert into names (id, name) values (0, '');
create table messages (row integer primary key, id text not null, session integer not null, task integer not null, type integer not null, context integer not null, turn integer, agent_type integer, at integer not null, file integer not null, offset integer not null, length integer not null, part integer not null, built integer not null, source blob not null, unique (session, task, offset, part));
create index messages_by_id on messages (id);
create index messages_by_turn on messages (turn, type);
create virtual table message_text using fts5 (said, note, call, other, tokenize = 'unicode61 remove_diacritics 2', content = '', contentless_delete = 1);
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
  close(): void
}

export function openShards(folder: string | undefined, isReadOnly = false): Shards {
  const open = new Map<string, Database>()
  const pathOf = (week: string) => (folder === undefined ? ':memory:' : join(folder, `${week}.sqlite`))
  const opened = (week: string) => {
    const found = open.get(week)
    if (found !== undefined) return found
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
    const built = () => {
      const version = db.query<{ user_version: number }, []>('pragma user_version').get()?.user_version ?? 0
      if (version > shardVersion) throw new Error(`A newer cmod wrote ${path} at version ${version}, and this cmod reads version ${shardVersion}. Run cmod update cmod.`)
      return version === shardVersion
    }
    if (isReadOnly && !built()) {
      db.close()
      return undefined
    }
    if (isReadOnly) db.exec('pragma query_only = 1')
    else if (!built())
      db.transaction(() => {
        if (built()) return
        db.exec(shardSchema)
        db.exec(`pragma user_version = ${shardVersion}`)
      }).immediate()
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function switchToWal(db: Database): void {
  if (db.filename === ':memory:' || db.filename === '') return
  const giveUpAt = Date.now() + busyTimeoutMs
  for (;;) {
    try {
      db.exec('pragma journal_mode = wal')
      return
    } catch (error) {
      if (!(error instanceof SQLiteError && error.code === 'SQLITE_BUSY') || Date.now() > giveUpAt) throw error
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
