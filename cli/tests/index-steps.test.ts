import { Database } from 'bun:sqlite'
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { indexSteps, indexVersion, type Steps } from '../src/history.js'
import { deleteTemporaryHomes, spawningTestLimitMs, temporaryHome } from './cmod.js'
import { withHistory } from './history-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const addNote: Steps = { ...indexSteps, [indexVersion + 1]: (db) => db.exec('alter table sessions add column note text') }

const versionOf = (home: string) => {
  const db = new Database(join(home, '.local/share/cmod/history.sqlite'), { readonly: true })
  try {
    return db.query<{ user_version: number }, []>('pragma user_version').get()?.user_version
  } finally {
    db.close()
  }
}

// An index of this cmod's version, holding one session read to its position and one of its messages.
const leaveIndex = async (home: string) => {
  await withHistory(
    home,
    (history) => {
      history.catalog.query("insert into sessions (id, cursor, built, title) values ('s5', 'c5', 1, 'Read so far')").run()
      history.shards.shard('2026-W40').query("insert into names (name) values ('s5')").run()
    },
    { isInMemory: false },
  )
}

test('an index of the last version opens at a version one higher, and every session keeps its position and its rows', async () => {
  const home = await temporaryHome()
  await leaveIndex(home)

  await withHistory(
    home,
    (history) => {
      expect(history.catalog.query("select cursor, title, note from sessions where id = 's5'").get()).toEqual({ cursor: 'c5', title: 'Read so far', note: null })
      expect(history.shards.shard('2026-W40').query("select name from names where name = 's5'").all()).toEqual([{ name: 's5' }])
    },
    { isInMemory: false, steps: addNote },
  )

  expect(versionOf(home)).toBe(indexVersion + 1)
})

test('a step that stops halfway changes nothing, and the next start runs it whole', async () => {
  const home = await temporaryHome()
  await leaveIndex(home)
  const stopping: Steps = {
    ...indexSteps,
    [indexVersion + 1]: (db) => {
      db.exec('alter table sessions add column note text')
      throw new Error('The step stopped.')
    },
  }

  expect(withHistory(home, () => undefined, { isInMemory: false, steps: stopping })).rejects.toThrow('The step stopped.')
  expect(versionOf(home)).toBe(indexVersion)

  await withHistory(
    home,
    (history) => expect(history.catalog.query("select cursor, note from sessions where id = 's5'").get()).toEqual({ cursor: 'c5', note: null }),
    { isInMemory: false, steps: addNote },
  )
  expect(versionOf(home)).toBe(indexVersion + 1)
})

test('an index several versions behind runs one step for each number, in order', async () => {
  const home = await temporaryHome()
  await leaveIndex(home)
  const two: Steps = {
    ...addNote,
    [indexVersion + 2]: (db) => db.exec("update sessions set note = coalesce(note, '') || 'second'"),
  }

  await withHistory(home, (history) => expect(history.catalog.query("select note from sessions where id = 's5'").get()).toEqual({ note: 'second' }), { isInMemory: false, steps: two })
  expect(versionOf(home)).toBe(indexVersion + 2)
})
