import { Database } from 'bun:sqlite'
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { cp } from 'node:fs/promises'
import { join } from 'node:path'
import { listSessions, listWords, moveWeeks, openHistory, readSession, searchMessages } from '../src/history.js'
import { openShards } from '../src/shards.js'
import { SessionId } from '@cmodjs/core/src/ids.js'
import { changes } from './claude-code/reads.js'
import { deleteTemporaryHomes, spawningTestLimitMs, temporaryHome } from './cmod.js'
import { adapterSource, at, ids, inHome, lines, s1, withHistory, withIndex } from './history-kit.js'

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

// Only the weeks of the version 32 index. A new week's file can be locked for a moment after the index closes, while its stopped worker's connection closes.
const weekVersions = (store: string) =>
  ['2026-W40', '2026-W41'].map((week) => {
    const db = new Database(join(store, `history/local/${week}.sqlite`), { readonly: true })
    try {
      return db.query<{ user_version: number }, []>('pragma user_version').get()?.user_version
    } finally {
      db.close()
    }
  })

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
  await withHistory(home, moveWeeks, { isInMemory: false })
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
  const half = weekVersions(storeStopped)
  await withHistory(stopped, moveWeeks, { isInMemory: false })
  await withHistory(straight, moveWeeks, { isInMemory: false })

  expect(half).toEqual([1, 2])
  expect(weekVersions(storeStopped)).toEqual([2, 2])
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

// Another connection holds the write lock of each week file of version 1, as a move of it does.
async function holdingWeeks(home: string, run: (store: string) => Promise<void>): Promise<void> {
  const store = await leave35_4(home)
  const holders = ['2026-W40', '2026-W41'].map((week) => new Database(join(store, `history/local/${week}.sqlite`)))
  for (const holder of holders) holder.exec('pragma journal_mode = wal; begin immediate')
  try {
    await run(store)
  } finally {
    for (const holder of holders) holder.close()
  }
}

test('an index of the version before gets its words without a session being read again', async () => {
  const home = await temporaryHome()
  await leave35_4(home)

  await withHistory(
    home,
    (history) => {
      moveWeeks(history)
      while (listWords(history) > 0) continue
      expect(ids(searchMessages(history, 'trea', anywhere)).map(String)).toEqual(expect.arrayContaining(['o1', 'u1']))
    },
    { isInMemory: false },
  )
})

test('while another connection holds the write lock of the week files of version 1, their sessions open, search, and list', async () => {
  const home = await temporaryHome()
  await holdingWeeks(home, async (store) => {
    const started = performance.now()
    await withIndex(
      home,
      async (index) => {
        expect((await index.listSessions(anywhere)).map((session) => String(session.id)).toSorted()).toEqual(['s0', 's1', 's9'])
        expect(ids(await index.readMessages({ session: s1 }))).toEqual(['u1', 'a1:0', 'a1:1', 'r1', 'p1'])
        expect(ids(await index.searchMessages('tree', anywhere)).toSorted()).toEqual(['o1', 'u1'])
      },
      { waitMs: 0 },
    )
    expect(performance.now() - started).toBeLessThan(10_000)
    expect(weekVersions(store)).toEqual([1, 1])
  })
})

test('a reader that opened a week of version 1 before its move reads the same messages after it, and moved nothing itself', async () => {
  const home = await temporaryHome()
  const store = await leave35_4(home)
  const folder = join(store, 'history/local')
  const reader = openShards(folder, true)
  const writer = openShards(folder)
  try {
    const read = () => reader.shard('2026-W41').query<{ id: string; seq: number; place: string }, []>('select id, seq, place from messages order by seq').all()
    const before = read()
    expect(before.length).toBeGreaterThan(0)
    expect(weekVersions(store)).toEqual([1, 1])
    writer.shard('2026-W41')
    expect(weekVersions(store)).toEqual([1, 2])
    const after = read()
    expect(after.map((row) => [row.id, row.seq])).toEqual(before.map((row) => [row.id, row.seq]))
    expect(after.map((row) => row.place.replace(/:188$/, ''))).toEqual(before.map((row) => row.place))
  } finally {
    reader.close()
    writer.close()
  }
})

test('a session whose file was rewritten opens with its old rows while its weeks have not moved, and with the new ones after', async () => {
  const home = await temporaryHome()
  await holdingWeeks(home, async (store) => {
    const file = join(home, '.claude/projects/-tmp-index-32-home-work-app/s1.jsonl')
    await Bun.write(file, lines([{ type: 'user', uuid: 'z1', timestamp: at(0, 40), cwd: join(home, 'work/app'), origin: { kind: 'human' }, message: { role: 'user', content: 'Rewritten' } }]))
    const startedAt = Date.now()
    await withIndex(
      home,
      async (index) => {
        expect(ids(await index.readMessages({ session: SessionId.parse('s1') }))).toEqual(['u1', 'a1:0', 'a1:1', 'r1', 'p1'])
      },
      { waitMs: 0 },
    )
    expect(Date.now() - startedAt).toBeLessThan(10_000)
    expect(weekVersions(store)).toEqual([1, 1])
  })
  await withHistory(home, moveWeeks, { isInMemory: false })
  await withIndex(
    home,
    async (index) => {
      await index.indexSessions(undefined)
      expect(ids(await index.readMessages({ session: SessionId.parse('s1') }))).toEqual(['z1'])
    },
    { waitMs: 0 },
  )
})

test('a session of a week that has not moved is read again once that week has moved, and no sweep waits for it', async () => {
  const home = await temporaryHome()
  await holdingWeeks(home, async (store) => {
    const file = join(home, '.claude/projects/-tmp-index-32-home-work-app/s1.jsonl')
    await Bun.write(file, (await Bun.file(file).text()) + lines([{ type: 'user', uuid: 'g1', timestamp: at(0, 30), cwd: join(home, 'work/app'), origin: { kind: 'human' }, message: { role: 'user', content: 'It grew' } }]))
    await withIndex(
      home,
      async (index) => {
        await index.indexSessions(undefined)
        expect(ids(await index.readMessages({ session: SessionId.parse('s1') })).includes('g1')).toBe(false)
      },
      { waitMs: 0 },
    )
    expect(weekVersions(store)).toEqual([1, 1])
  })
  await withHistory(home, moveWeeks, { isInMemory: false })
  await withIndex(
    home,
    async (index) => {
      await index.indexSessions(undefined)
      expect(ids(await index.readMessages({ session: SessionId.parse('s1') })).includes('g1')).toBe(true)
    },
    { waitMs: 0 },
  )
})

test('a session that starts while an old week moves is indexed before that move ends', async () => {
  const home = await temporaryHome()
  await holdingWeeks(home, async (store) => {
    const project = join(home, 'work/app')
    await Bun.write(join(home, '.claude/projects/-tmp-index-32-home-work-app/s2.jsonl'), lines([{ type: 'user', uuid: 'n1', timestamp: at(0, 20), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Start the new session' } }]))
    await withIndex(
      home,
      async (index) => {
        await index.indexSessions(undefined)
        expect((await index.listSessions(anywhere)).map((session) => String(session.id)).toSorted()).toEqual(['s0', 's1', 's2', 's9'])
        expect(ids(await index.readMessages({ session: SessionId.parse('s2') }))).toEqual(['n1'])
      },
      { waitMs: 0 },
    )
    expect(weekVersions(store)).toEqual([1, 1])
  })
})
