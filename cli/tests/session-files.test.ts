import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { forgetEndedSessionFiles } from '../src/session-files.js'

const day = 86_400_000
const unfinished = '.json.0b6a4c1e-8f2d-4a7b-9c31-5d0e2f6a8b14.tmp'

async function sessionsFolder() {
  const store = await mkdtemp(join(tmpdir(), 'cmod-session-files-'))
  const folder = join(store, 'data', 'demo', 'sessions')
  await mkdir(folder, { recursive: true })
  const now = Date.now()
  return {
    store,
    now,
    async put(name: string, text: string, ageMs = 2 * day) {
      await writeFile(join(folder, name), text)
      await utimes(join(folder, name), new Date(now - ageMs), new Date(now - ageMs))
    },
    left: (names: readonly string[]) => names.filter((name) => existsSync(join(folder, name))),
    [Symbol.asyncDispose]: () => rm(store, { recursive: true, force: true }),
  }
}

test("cmod serve forgets the file of a session whose transcript is gone and that changed a day ago, and keeps one that changed today or whose transcript lives", async () => {
  await using sessions = await sessionsFolder()
  const { store, now, put, left } = sessions
  const live = join(store, 'live.jsonl')
  await writeFile(live, '')
  await put('gone-old.json', JSON.stringify({ transcript: join(store, 'gone.jsonl'), values: { draft: 'x' } }))
  await put('gone-today.json', JSON.stringify({ transcript: join(store, 'gone.jsonl'), values: { draft: 'x' } }), 1000)
  await put('live-old.json', JSON.stringify({ transcript: live, values: { draft: 'x' } }))
  await put(`half${unfinished}`, '{')

  const forgotten = await forgetEndedSessionFiles(store, now)

  expect([forgotten, left(['gone-old.json', 'gone-today.json', 'live-old.json', `half${unfinished}`])]).toEqual([2, ['gone-today.json', 'live-old.json']])
})

test("cmod serve keeps each file a mod wrote in its data folder's sessions, and still forgets cmod's own files beside them", async () => {
  await using sessions = await sessionsFolder()
  const { store, now, put, left } = sessions
  const ofTheMod = ['a-notes.json', 'counted.json', 'list.json', 'record.json', 'transcript-only.json', 'proxy.tmp', 'record.json.backup.tmp']
  await put('a-notes.json', 'not JSON')
  await put('counted.json', JSON.stringify({ values: { tokens: 1 }, project: 'cmod' }))
  await put('list.json', '[]')
  await put('record.json', JSON.stringify({ project: 'cmod', tokens: 1 }))
  await put('transcript-only.json', JSON.stringify({ transcript: join(store, 'gone.jsonl') }))
  await put('proxy.tmp', 'half')
  await put('record.json.backup.tmp', '{')
  await put('z-gone.json', JSON.stringify({ transcript: join(store, 'gone.jsonl'), values: {} }))
  await put('z-new.json', JSON.stringify({ values: { draft: 'x' } }))
  await put(`z-new${unfinished}`, JSON.stringify({ values: {} }))

  const forgotten = await forgetEndedSessionFiles(store, now)

  expect([forgotten, left([...ofTheMod, 'z-gone.json', 'z-new.json', `z-new${unfinished}`])]).toEqual([3, ofTheMod])
})
