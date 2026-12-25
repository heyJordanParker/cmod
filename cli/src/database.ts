import { Database as Sqlite } from 'bun:sqlite'
import { addWords, countWords, nearWords, wordsTable } from './near-words.js'
import { createHash } from 'node:crypto'
import type { JsonValue } from '@cmodjs/core/src/records.js'
import { databaseInterface, type Implementation } from '@cmodjs/core/src/runtime/interfaces.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import type { Device } from '@cmodjs/core/src/session/context/turn/device.js'
import { lockWaitMs } from './shards.js'
import { ConflictError, isSameRevision, revisionText, winsOver, type Change, type ChangesOptions, type DatabaseInfo, type Document, type DocumentWrite, type Filter, type Revision, type RevisionsMissing, type RevisionsOffered } from '@cmodjs/core/src/store.js'

const defaultRevisionLimit = 1000

const compactFreeBytes = 16_777_216

const pageRows = 500

const searchParts = 64

const schema = `
create table if not exists databases (name text primary key, isReplicated integer not null, revisionLimit integer not null, sequence integer not null);
create table if not exists revisions (database text not null, id text not null, edits integer not null, hash text not null, parent text, isDeleted integer not null, body text, isLeaf integer not null, primary key (database, id, edits, hash));
create index if not exists revisions_leaves on revisions (database, id, isLeaf);
create table if not exists documents (database text not null, id text not null, edits integer not null, hash text not null, isDeleted integer not null, sequence integer not null, primary key (database, id));
create index if not exists documents_by_sequence on documents (database, sequence);
create table if not exists locals (database text not null, name text not null, body text not null, primary key (database, name));
`

type RevisionRow = { edits: number; hash: string; parent: string | null; isDeleted: number; body: string | null; isLeaf: number }

type DocumentRow = { id: string; edits: number; hash: string; isDeleted: number; sequence: number }

type JoinedRow = DocumentRow & { body: string | null; parent: string | null }

type DatabaseRow = { name: string; isReplicated: number; revisionLimit: number; sequence: number }

export type Store = {
  databases(): DatabaseInfo[]
  create(options: { readonly name: string; readonly isReplicated: boolean; readonly filter?: Filter }): Database
  open(name: string): Database
  onChange(listener: (database: string, change: Change) => void): () => void
  compact(): void
  close(): void
}

export type Database = {
  readonly name: string
  readonly path: string
  info(): DatabaseInfo
  get<Body extends JsonValue = JsonValue>(id: string): Document<Body> | null
  all<Body extends JsonValue = JsonValue>(options?: { readonly prefix?: string }): Document<Body>[]
  put<Body extends JsonValue = JsonValue>(write: DocumentWrite<Body>): Document<Body>
  putAll<Body extends JsonValue = JsonValue>(writes: readonly DocumentWrite<Body>[]): Document<Body>[]
  allDocs(options: { readonly prefix: string; readonly descending?: boolean; readonly limit?: number } | { readonly sequences: readonly number[] }): Iterable<Change>
  changes(options?: ChangesOptions): Change[]
  onChange(listener: (change: Change) => void): () => void
  revsDiff(offered: readonly RevisionsOffered[]): RevisionsMissing[]
  bulkGet(wanted: readonly { readonly id: string; readonly revision: Revision }[]): Document[]
  bulkDocs(documents: readonly Document[]): void
  conflicts(id: string): Document[]
  getLocal(name: string): JsonValue | null
  putLocal(name: string, body: JsonValue): void
  setRevisionLimit(limit: number): void
  index(textOf: (body: JsonValue) => string | undefined): TextIndex
}

export type TextIndex = {
  step(): boolean
  isBuilt(): boolean
  search(text: string): number[] | undefined
  near(word: string, isBeginning: boolean): string[]
}

const parsed = (text: string): Revision => {
  const dash = text.indexOf('-')
  return { edits: Number(text.slice(0, dash)), hash: text.slice(dash + 1) }
}

const hashOf = (parent: Revision | null, isDeleted: boolean, body: JsonValue): string => createHash('sha256').update(JSON.stringify([parent === null ? null : revisionText(parent), isDeleted, body])).digest('hex').slice(0, 32)

export const textIndexPath = (path: string): string => (path === ':memory:' ? path : path.replace(/(\.sqlite)?$/, '-text.sqlite'))

export function openStore(path: string): Store {
  const sqlite = new Sqlite(path, { create: true })
  sqlite.exec(`pragma busy_timeout = ${lockWaitMs}`)
  sqlite.exec('pragma journal_mode = wal')
  sqlite.exec('pragma synchronous = normal')
  sqlite.exec(schema)
  const filters = new Map<string, Filter>()
  const listeners = new Set<(database: string, change: Change) => void>()
  const opened = new Map<string, Database>()
  const indexers = new Map<string, (sequence: number, body: JsonValue | null) => void>()
  let textFile: Sqlite | undefined
  const texts = () => {
    if (textFile !== undefined) return textFile
    textFile = new Sqlite(textIndexPath(path), { create: true })
    textFile.exec(`pragma busy_timeout = ${lockWaitMs}`)
    textFile.exec('pragma journal_mode = wal')
    textFile.exec('pragma synchronous = normal')
    textFile.exec('create table if not exists cursors (name text primary key, sequence integer not null)')
    return textFile
  }

  const rowOf = (name: string): DatabaseRow => {
    const row = sqlite.query<DatabaseRow, [string]>('select * from databases where name = ?').get(name)
    if (row === null) throw new Error(`cmod holds no database ${name}. Create it first.`)
    return row
  }

  const infoOf = (row: DatabaseRow): DatabaseInfo => ({
    name: row.name,
    isReplicated: row.isReplicated === 1,
    documents: sqlite.query<{ count: number }, [string]>('select count(*) as count from documents where database = ? and isDeleted = 0').get(row.name)?.count ?? 0,
    sequence: row.sequence,
  })

  const databaseOf = (name: string): Database => {
    const known = opened.get(name)
    if (known !== undefined) return known
    rowOf(name)
    const own = new Set<(change: Change) => void>()
    const revisionRow = (id: string, revision: Revision) => sqlite.query<RevisionRow, [string, string, number, string]>('select edits, hash, parent, isDeleted, body, isLeaf from revisions where database = ? and id = ? and edits = ? and hash = ?').get(name, id, revision.edits, revision.hash)
    const historyOf = (id: string, parent: string | null): Revision[] => {
      const history: Revision[] = []
      const limit = rowOf(name).revisionLimit - 1
      for (let at = parent; at !== null && history.length < limit; ) {
        const revision = parsed(at)
        const row = revisionRow(id, revision)
        if (row === null) break
        history.push(revision)
        at = row.parent
      }
      return history
    }
    const withHistory = <Body extends JsonValue>(document: Omit<Document<Body>, 'history'>, parent: string | null): Document<Body> => {
      let history: Revision[] | undefined
      const { id, revision, isDeleted, body } = document
      return {
        id,
        revision,
        isDeleted,
        body,
        get history() {
          return (history ??= historyOf(id, parent))
        },
      }
    }
    const joinedOf = <Body extends JsonValue>(row: JoinedRow): Document<Body> | null =>
      row.body === null ? null : withHistory({ id: row.id, revision: { edits: row.edits, hash: row.hash }, isDeleted: row.isDeleted === 1, body: JSON.parse(row.body) as Body }, row.parent)
    const joined = 'select d.id, d.edits, d.hash, d.isDeleted, d.sequence, r.body, r.parent from documents d join revisions r on r.database = d.database and r.id = d.id and r.edits = d.edits and r.hash = d.hash'
    const documentOf = <Body extends JsonValue>(id: string, revision: Revision): Document<Body> | null => {
      const row = revisionRow(id, revision)
      if (row === null || row.body === null) return null
      return withHistory({ id, revision, isDeleted: row.isDeleted === 1, body: JSON.parse(row.body) as Body }, row.parent)
    }
    const leavesOf = (id: string): (Pick<Document, 'revision' | 'isDeleted'>)[] => sqlite.query<RevisionRow, [string, string]>('select edits, hash, parent, isDeleted, body, isLeaf from revisions where database = ? and id = ? and isLeaf = 1').all(name, id).map((row) => ({ revision: { edits: row.edits, hash: row.hash }, isDeleted: row.isDeleted === 1 }))
    const winnerOf = (id: string) => leavesOf(id).reduce<Pick<Document, 'revision' | 'isDeleted'> | undefined>((best, leaf) => (best === undefined || winsOver(leaf, best) ? leaf : best), undefined)
    const changed = (id: string): Change => {
      const winner = winnerOf(id)
      if (winner === undefined) throw new Error(`${name} holds no revision of ${id}.`)
      const sequence = rowOf(name).sequence + 1
      sqlite.query('update databases set sequence = ? where name = ?').run(sequence, name)
      sqlite.query('insert into documents (database, id, edits, hash, isDeleted, sequence) values (?1, ?2, ?3, ?4, ?5, ?6) on conflict (database, id) do update set edits = ?3, hash = ?4, isDeleted = ?5, sequence = ?6').run(name, id, winner.revision.edits, winner.revision.hash, winner.isDeleted ? 1 : 0, sequence)
      const document = documentOf(id, winner.revision)
      if (document === null) throw new Error(`${name} holds no body for the winning revision of ${id}.`)
      return { sequence, document }
    }
    const told = (change: Change) => {
      indexers.get(name)?.(change.sequence, change.document.isDeleted ? null : change.document.body)
      for (const listener of own) listener(change)
      for (const listener of listeners) listener(name, change)
    }
    const insert = (id: string, revision: Revision, parent: Revision | null, isDeleted: boolean, body: JsonValue | null) => {
      sqlite.query('insert or ignore into revisions (database, id, edits, hash, parent, isDeleted, body, isLeaf) values (?, ?, ?, ?, ?, ?, ?, ?)').run(name, id, revision.edits, revision.hash, parent === null ? null : revisionText(parent), isDeleted ? 1 : 0, body === null ? null : JSON.stringify(body), body === null ? 0 : 1)
      if (parent !== null) sqlite.query('update revisions set isLeaf = 0, body = null where database = ? and id = ? and edits = ? and hash = ?').run(name, id, parent.edits, parent.hash)
    }
    const database: Database = {
      name,
      path,
      info: () => infoOf(rowOf(name)),
      get: <Body extends JsonValue>(id: string) => {
        const row = sqlite.query<DocumentRow, [string, string]>('select id, edits, hash, isDeleted, sequence from documents where database = ? and id = ?').get(name, id)
        return row === null || row.isDeleted === 1 ? null : documentOf<Body>(id, { edits: row.edits, hash: row.hash })
      },
      all: <Body extends JsonValue>({ prefix = '' }: { readonly prefix?: string } = {}) =>
        sqlite
          .query<JoinedRow, [string, string, string]>(`${joined} where d.database = ? and d.isDeleted = 0 and d.id >= ? and d.id < ? order by d.id`)
          .all(name, prefix, `${prefix}\uffff`)
          .flatMap((row) => joinedOf<Body>(row) ?? []),
      put: <Body extends JsonValue>(write: DocumentWrite<Body>) => database.putAll([write])[0] as Document<Body>,
      putAll: <Body extends JsonValue>(writes: readonly DocumentWrite<Body>[]) => {
        const changes = sqlite.transaction(() =>
          writes.map(({ id, body, base, isDeleted = false }) => {
            const winner = winnerOf(id)
            const isOnTop = winner === undefined ? base === null : base === null ? winner.isDeleted : isSameRevision(base, winner.revision)
            if (!isOnTop) throw new ConflictError(id)
            const parent = winner?.revision ?? null
            const revision = { edits: (parent?.edits ?? 0) + 1, hash: hashOf(parent, isDeleted, body) }
            insert(id, revision, parent, isDeleted, body)
            return changed(id)
          }),
        )()
        for (const change of changes) told(change)
        return changes.map((change) => change.document as Document<Body>)
      },
      *allDocs(options) {
        if ('sequences' in options) {
          for (const row of sqlite.query<JoinedRow, [string, string]>(`${joined} where d.database = ? and d.isDeleted = 0 and d.sequence in (select value from json_each(?))`).all(name, JSON.stringify(options.sequences))) {
            const document = joinedOf(row)
            if (document !== null) yield { sequence: row.sequence, document }
          }
          return
        }
        const { prefix, descending = false, limit = Number.POSITIVE_INFINITY } = options
        let [after, before] = [prefix, `${prefix}\uffff`]
        const page = sqlite.query<JoinedRow, [string, string, string, number]>(`${joined} where d.database = ? and d.isDeleted = 0 and d.id > ? and d.id < ? order by d.id ${descending ? 'desc' : ''} limit ?`)
        for (let left = limit; left > 0; ) {
          const wanted = Math.min(left, pageRows)
          const rows = page.all(name, after, before, wanted)
          for (const row of rows) {
            const document = joinedOf(row)
            if (document !== null) yield { sequence: row.sequence, document }
          }
          const last = rows.at(-1)
          if (last === undefined || rows.length < wanted) return
          if (descending) before = last.id
          else after = last.id
          left -= rows.length
        }
      },
      changes: ({ since = 0, limit, to, prefix = '', style = 'main_only' }: ChangesOptions = {}) => {
        const filter = to === undefined ? undefined : filters.get(name)
        return sqlite
          .query<JoinedRow, [string, number, string, string, number]>(`${joined} where d.database = ? and d.sequence > ? and d.id >= ? and d.id < ? order by d.sequence limit ?`)
          .all(name, since, prefix, `${prefix}\uffff`, limit ?? -1)
          .flatMap((row): Change[] => {
            const document = joinedOf(row)
            if (document === null || (filter !== undefined && to !== undefined && !filter(document, to))) return []
            return [{ sequence: row.sequence, document, ...(style === 'all_docs' ? { leaves: leavesOf(document.id).map((leaf) => leaf.revision) } : {}) }]
          })
      },
      onChange: (listener) => {
        own.add(listener)
        return () => void own.delete(listener)
      },
      revsDiff: (offered) =>
        offered.flatMap(({ id, revisions }) => {
          const missing = revisions.filter((revision) => revisionRow(id, revision) === null)
          return missing.length === 0 ? [] : [{ id, missing }]
        }),
      bulkGet: (wanted) => wanted.flatMap(({ id, revision }) => documentOf(id, revision) ?? []),
      bulkDocs: (documents) => {
        const changes = sqlite.transaction(() =>
          documents.flatMap((document): Change[] => {
            if (revisionRow(document.id, document.revision) !== null) return []
            const ancestors = [...document.history].reverse()
            ancestors.forEach((ancestor, index) => {
              if (revisionRow(document.id, ancestor) === null) insert(document.id, ancestor, ancestors[index - 1] ?? null, false, null)
            })
            insert(document.id, document.revision, document.history[0] ?? null, document.isDeleted, document.body)
            return [changed(document.id)]
          }),
        )()
        for (const change of changes) told(change)
      },
      conflicts: (id) => {
        const winner = winnerOf(id)
        return leavesOf(id)
          .filter((leaf) => !leaf.isDeleted && (winner === undefined || !isSameRevision(leaf.revision, winner.revision)))
          .flatMap((leaf) => documentOf(id, leaf.revision) ?? [])
      },
      getLocal: (local) => {
        const row = sqlite.query<{ body: string }, [string, string]>('select body from locals where database = ? and name = ?').get(name, local)
        return row === null ? null : (JSON.parse(row.body) as JsonValue)
      },
      putLocal: (local, body) => void sqlite.query('insert into locals (database, name, body) values (?1, ?2, ?3) on conflict (database, name) do update set body = ?3').run(name, local, JSON.stringify(body)),
      setRevisionLimit: (limit) => {
        if (!Number.isInteger(limit) || limit < 1) throw new Error(`A revision limit is a whole number of 1 or more, not ${limit}.`)
        sqlite.query('update databases set revisionLimit = ? where name = ?').run(limit, name)
      },
      index: (textOf) => {
        const table = `"${name}_text"`
        const text = texts()
        text.exec(`create virtual table if not exists ${table} using fts5(text, content='', contentless_delete=1, detail=none, tokenize='trigram case_sensitive 1')`)
        const words = `"${name}_words"`
        text.transaction(() => {
          if (text.query('select 1 from sqlite_schema where name = ?').get(`${name}_words`) !== null) return
          text.exec(wordsTable(words))
          text.query('delete from cursors where name = ?').run(name)
        }).immediate()
        const indexed = () => text.query<{ sequence: number }, [string]>('select sequence from cursors where name = ?').get(name)?.sequence ?? 0
        const setIndexed = (sequence: number) => void text.query('insert into cursors (name, sequence) values (?1, ?2) on conflict (name) do update set sequence = ?2').run(name, sequence)
        const add = (sequence: number, body: JsonValue | null, counted: Map<string, number>) => {
          const found = body === null ? undefined : textOf(body)
          if (found === undefined) return
          text.query(`insert or replace into ${table} (rowid, text) values (?, ?)`).run(sequence, found.toLowerCase())
          countWords(counted, found)
        }
        indexers.set(name, (sequence, body) => {
          if (indexed() !== sequence - 1) return
          text.transaction(() => {
            const counted = new Map<string, number>()
            add(sequence, body, counted)
            addWords(text, words, counted)
            setIndexed(sequence)
          }).immediate()
        })
        const unindexed = sqlite.transaction(() => {
          const rows = sqlite.query<JoinedRow, [string, number, number]>(`${joined} where d.database = ? and d.sequence > ? order by d.sequence limit ?`).all(name, indexed(), pageRows)
          return { rows, end: rows.length < pageRows ? rowOf(name).sequence : undefined }
        })
        const isBuilt = () => indexed() === rowOf(name).sequence
        return {
          step: () => {
            const { rows, end } = unindexed()
            text.transaction(() => {
              const counted = new Map<string, number>()
              for (const row of rows) add(row.sequence, row.isDeleted === 1 ? null : (joinedOf(row)?.body ?? null), counted)
              addWords(text, words, counted)
              setIndexed(end ?? (rows.at(-1) as JoinedRow).sequence)
            }).immediate()
            return end !== undefined
          },
          isBuilt,
          near: (word, isBeginning) => nearWords(text, words, word, isBeginning),
          search: (wanted) => {
            const points = [...wanted.toLowerCase()]
            if (points.length < 3 || !isBuilt()) return undefined
            const parts = [...new Set(points.slice(2).map((_, at) => points.slice(at, at + 3).join('')))].slice(0, searchParts)
            return text
              .query<{ rowid: number }, [string]>(`select rowid from ${table} where ${table} match ?`)
              .all(parts.map((part) => `"${part.replaceAll('"', '""')}"`).join(' AND '))
              .map(({ rowid }) => rowid)
          },
        }
      },
    }
    opened.set(name, database)
    return database
  }

  return {
    databases: () => sqlite.query<DatabaseRow, []>('select * from databases order by name').all().map(infoOf),
    create: ({ name, isReplicated, filter }) => {
      if (!/^[a-z][a-z0-9_:.-]*$/.test(name)) throw new Error(`A database name starts with a lowercase letter and holds lowercase letters, digits, and _ : . -, not ${JSON.stringify(name)}.`)
      sqlite.query('insert into databases (name, isReplicated, revisionLimit, sequence) values (?1, ?2, ?3, 0) on conflict (name) do update set isReplicated = ?2').run(name, isReplicated ? 1 : 0, defaultRevisionLimit)
      if (filter !== undefined) filters.set(name, filter)
      return databaseOf(name)
    },
    open: databaseOf,
    onChange: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    compact: () => {
      const pragma = (name: string) => Object.values(sqlite.query<Record<string, number>, []>(`pragma ${name}`).get() ?? { 0: 0 })[0] ?? 0
      if (pragma('freelist_count') * pragma('page_size') < compactFreeBytes) return
      sqlite.exec('vacuum')
      sqlite.exec('pragma wal_checkpoint(truncate)')
    },
    close: () => {
      textFile?.close()
      sqlite.close()
    },
  }
}

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null && !Array.isArray(value)

const asRevision = (value: unknown): Revision => {
  if (!isObject(value) || typeof value['edits'] !== 'number' || typeof value['hash'] !== 'string') throw new RpcError(rpcCodes.invalidParams, `A revision is { edits, hash }, not ${JSON.stringify(value)}.`)
  return { edits: value['edits'], hash: value['hash'] }
}

const asDocument = (value: unknown): Document => {
  if (!isObject(value) || typeof value['id'] !== 'string' || !Array.isArray(value['history']) || typeof value['isDeleted'] !== 'boolean' || !('body' in value)) throw new RpcError(rpcCodes.invalidParams, 'A document is { id, revision, history, isDeleted, body }.')
  return { id: value['id'], revision: asRevision(value['revision']), history: value['history'].map(asRevision), isDeleted: value['isDeleted'], body: value['body'] as JsonValue }
}

const asText = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || value === '') throw new RpcError(rpcCodes.invalidParams, `${databaseInterface} takes ${what} as text.`)
  return value
}

export function serveDatabase(store: Store): Implementation {
  const named = (database: unknown) => store.open(asText(database, 'a database name'))
  const conflictsAsRpc = <Value>(run: () => Value): Value => {
    try {
      return run()
    } catch (error) {
      if (error instanceof ConflictError) throw new RpcError(rpcCodes.conflict, error.message)
      throw error
    }
  }
  return {
    databases: () => store.databases(),
    create: (options: unknown) => {
      if (!isObject(options) || typeof options['isReplicated'] !== 'boolean') throw new RpcError(rpcCodes.invalidParams, `${databaseInterface}.create takes { name, isReplicated }.`)
      return store.create({ name: asText(options['name'], 'a database name'), isReplicated: options['isReplicated'] }).info()
    },
    info: (database: unknown) => named(database).info(),
    get: (database: unknown, id: unknown) => named(database).get(asText(id, 'a document id')),
    all: (database: unknown, options: unknown) => named(database).all(isObject(options) && typeof options['prefix'] === 'string' ? { prefix: options['prefix'] } : {}),
    put: (database: unknown, write: unknown) => {
      if (!isObject(write) || !('body' in write)) throw new RpcError(rpcCodes.invalidParams, `${databaseInterface}.put takes { id, body, base, isDeleted? }.`)
      const base = write['base'] === null || write['base'] === undefined ? null : asRevision(write['base'])
      return conflictsAsRpc(() => named(database).put({ id: asText(write['id'], 'a document id'), body: write['body'] as JsonValue, base, ...(write['isDeleted'] === true ? { isDeleted: true } : {}) }))
    },
    changes: (database: unknown, options: unknown) => {
      const given = isObject(options) ? options : {}
      const to = isObject(given['to']) && typeof given['to']['id'] === 'string' ? (given['to'] as unknown as Device) : undefined
      return named(database).changes({ ...(typeof given['since'] === 'number' ? { since: given['since'] } : {}), ...(typeof given['limit'] === 'number' ? { limit: given['limit'] } : {}), ...(to === undefined ? {} : { to }), ...(typeof given['prefix'] === 'string' ? { prefix: given['prefix'] } : {}), ...(given['style'] === 'all_docs' ? { style: 'all_docs' as const } : {}) })
    },
    revsDiff: (database: unknown, offered: unknown) => {
      if (!Array.isArray(offered)) throw new RpcError(rpcCodes.invalidParams, `${databaseInterface}.revsDiff takes [{ id, revisions }].`)
      return named(database).revsDiff(offered.map((each: unknown) => (isObject(each) && Array.isArray(each['revisions']) ? { id: asText(each['id'], 'a document id'), revisions: each['revisions'].map(asRevision) } : { id: asText(undefined, 'a document id'), revisions: [] })))
    },
    bulkGet: (database: unknown, wanted: unknown) => {
      if (!Array.isArray(wanted)) throw new RpcError(rpcCodes.invalidParams, `${databaseInterface}.bulkGet takes [{ id, revision }].`)
      return named(database).bulkGet(wanted.map((each: unknown) => ({ id: asText(isObject(each) ? each['id'] : undefined, 'a document id'), revision: asRevision(isObject(each) ? each['revision'] : undefined) })))
    },
    bulkDocs: (database: unknown, documents: unknown) => {
      if (!Array.isArray(documents)) throw new RpcError(rpcCodes.invalidParams, `${databaseInterface}.bulkDocs takes a list of documents.`)
      named(database).bulkDocs(documents.map(asDocument))
      return null
    },
    conflicts: (database: unknown, id: unknown) => named(database).conflicts(asText(id, 'a document id')),
    getLocal: (database: unknown, name: unknown) => named(database).getLocal(asText(name, 'a checkpoint name')),
    putLocal: (database: unknown, name: unknown, body: unknown) => {
      named(database).putLocal(asText(name, 'a checkpoint name'), body as JsonValue)
      return null
    },
    setRevisionLimit: (database: unknown, limit: unknown) => {
      named(database).setRevisionLimit(Number(limit))
      return null
    },
  }
}
