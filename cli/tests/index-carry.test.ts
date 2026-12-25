import { Database } from 'bun:sqlite'
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { cp, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { indexSessions, listSessions, openHistory, readSession, searchMessages } from '../src/history.js'
import { changes } from './claude-code/reads.js'
import { deleteTemporaryHomes, spawningTestLimitMs, temporaryHome } from './cmod.js'
import { adapterSource, ids, inHome, s1, withHistory, withIndex } from './history-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const fixture = join(import.meta.dir, 'fixtures/index-32')

const anywhere = { project: '', everyProject: true, since: undefined, held: [], harnessRunning: [] }

// The index the 35.4.0 cmod built of three sessions, with the transcripts it read, put in a home as that cmod left them.
async function leave35_4(home: string): Promise<string> {
  const store = join(home, '.local/share/cmod')
  await cp(join(fixture, 'store'), store, { recursive: true })
  await cp(join(fixture, 'projects'), join(home, '.claude/projects'), { recursive: true })
  const catalog = new Database(join(store, 'history.sqlite'))
  catalog.query("update files set path = replace(path, '/tmp/index-32/home', ?)").run(home)
  catalog.close()
  return store
}

const weekVersions = async (store: string) => {
  const folder = join(store, 'history/local')
  const weeks = (await readdir(folder)).filter((name) => name.endsWith('.sqlite')).toSorted()
  return weeks.map((week) => {
    const db = new Database(join(folder, week), { readonly: true })
    try {
      return [week, db.query<{ user_version: number }, []>('pragma user_version').get()?.user_version]
    } finally {
      db.close()
    }
  })
}

// What a database holds, as its tables, indexes and their text.
const shapeOf = (db: Database) =>
  db
    .query<{ type: string; name: string; sql: string | null }, []>("select type, name, sql from sqlite_schema where name not like 'sqlite_%' order by name")
    .all()
    .map(({ type, name, sql }) => [type, name, sql?.replace(/\s+/g, ' ').trim()])

const shapesOf = (store: string) =>
  ['history.sqlite', 'history/local/2026-W40.sqlite', 'history/local/2026-W41.sqlite'].map((file) => {
    const db = new Database(join(store, file), { readonly: true })
    try {
      return shapeOf(db)
    } finally {
      db.close()
    }
  })

const rowsOf = (store: string) =>
  ['2026-W40', '2026-W41'].flatMap((week) => {
    const db = new Database(join(store, `history/local/${week}.sqlite`), { readonly: true })
    try {
      return db.query<{ id: string; seq: number; place: string }, []>('select id, seq, place from messages order by id').all()
    } finally {
      db.close()
    }
  })

test('an index of version 32 lists, opens and searches every session after the move, with no read of the adapter', async () => {
  const home = await temporaryHome()
  await leave35_4(home)
  let reads = 0

  await withIndex(
    home,
    async (index) => {
      const listed = await index.listSessions(anywhere)
      expect(listed.map((session) => [session.id, session.title]).toSorted()).toEqual([['s0', 'Add the tree pane'], ['s1', 'Tree pane rename'], ['s9', '']])
      expect(ids(await index.readMessages({ session: s1 }))).toEqual(['u1', 'a1:0', 'a1:1', 'r1', 'p1'])
      expect(ids(await index.searchMessages('tree', anywhere)).toSorted()).toEqual(['o1', 'u1'])
      await index.indexSessions(undefined)
    },
    {
      waitMs: 0,
      watching: (source) => ({
        ...source,
        changes: (native, after) => {
          reads += 1
          return source.changes(native, after)
        },
      }),
    },
  )

  expect(reads).toBe(0)
  const fresh = await temporaryHome()
  const freshStore = join(fresh, '.local/share/cmod')
  await withHistory(fresh, (history) => void [history.shards.shard('2026-W40'), history.shards.shard('2026-W41')], { isInMemory: false })
  const [catalog, ...weeks] = shapesOf(join(home, '.local/share/cmod'))
  const [freshCatalog, ...freshWeeks] = shapesOf(freshStore)
  expect(catalog).toEqual(freshCatalog)
  expect(weeks).toEqual(freshWeeks)
})

test("a carried tool result names its call's offset, as the adapter's own place does", async () => {
  const home = await temporaryHome()
  const store = await leave35_4(home)
  await withHistory(home, (history) => {
    for (const week of history.shards.weeks()) history.shards.shard(week)
  }, { isInMemory: false })

  const carried = new Map(rowsOf(store).map((row) => [row.id, row.place]))
  const adapter = new Map(
    await inHome(home, () => ['s0', 's1', 's9'].flatMap((session) => changes(session, { after: null }, join(home, 'reads')).changes.flatMap(({ change, place }) => (place !== null && 'message' in change ? [[change.message.id, place] as const] : [])))),
  )

  expect([...carried].toSorted()).toEqual([...adapter].toSorted())
  expect(carried.get('r1')).toMatch(/:188$/)
})

test('a stop after the first week file leaves the other week to the next start, and both end with the same rows', async () => {
  const stopped = await temporaryHome()
  const straight = await temporaryHome()
  const storeStopped = await leave35_4(stopped)
  const storeStraight = await leave35_4(straight)
  await withHistory(stopped, (history) => void history.shards.shard('2026-W41'), { isInMemory: false })
  const half = await weekVersions(storeStopped)
  await withHistory(stopped, (history) => void indexSessions(history), { isInMemory: false })
  await withHistory(straight, (history) => void indexSessions(history), { isInMemory: false })

  expect(half).toEqual([['2026-W40.sqlite', 1], ['2026-W41.sqlite', 2]])
  expect((await weekVersions(storeStopped)).map(([, version]) => version)).toEqual([2, 2])
  expect(rowsOf(storeStopped)).toEqual(rowsOf(storeStraight))
})

test('a carried session read again from its start keeps its rows listed and searchable between two pages, with none twice', async () => {
  const home = await temporaryHome()
  const store = await leave35_4(home)
  const small = (native: string, after: string | null) => changes(native, { after }, join(home, 'reads'), 300)

  await inHome(home, async () => {
    const history = openHistory({ isInMemory: false, source: { ...adapterSource(home), changes: small } })
    try {
      for (const week of history.shards.weeks()) history.shards.shard(week)
      expect(readSession(history, s1, 0).isDone).toBe(false)
      const between = history.catalog.query<{ built: number; is_rebuilding: number }, []>("select built, is_rebuilding from sessions where id = 's1'").get()
      expect(between).toEqual({ built: 1, is_rebuilding: 1 })
      expect(rowsOf(store).filter((row) => row.id !== 'w1' && row.id !== 'o1').map((row) => row.id).toSorted()).toEqual(['a1:0', 'a1:1', 'p1', 'r1', 'u1', 'x1'])
      expect(listSessions(history, anywhere).map((session) => String(session.id)).toSorted()).toEqual(['s0', 's1', 's9'])
      expect(ids(searchMessages(history, 'tree', anywhere)).map(String).toSorted()).toEqual(['o1', 'u1'])
      expect(readSession(history, s1).isDone).toBe(true)
    } finally {
      history.close()
    }
  })

  expect(rowsOf(store).map((row) => row.id).toSorted()).toEqual(['a1:0', 'a1:1', 'o1', 'p1', 'r1', 'u1', 'w1', 'x1'])
})

test('an index older than version 32 is read again from the adapter', async () => {
  const home = await temporaryHome()
  const store = await leave35_4(home)
  const old = new Database(join(store, 'history.sqlite'))
  old.exec('pragma user_version = 31')
  old.close()

  await withHistory(home, (history) => {
    expect(history.catalog.query<{ n: number }, []>('select count(*) as n from sessions').get()?.n).toBe(0)
    expect(history.shards.weeks()).toEqual([])
  }, { isInMemory: false })

})
