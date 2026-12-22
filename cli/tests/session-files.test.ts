import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { forgetEndedSessionFiles } from '../src/session-files.js'

const day = 86_400_000

test("cmod serve forgets the file of a session whose transcript is gone and that changed a day ago, and keeps one that changed today or whose transcript lives", async () => {
  const store = await mkdtemp(join(tmpdir(), 'cmod-session-files-'))
  try {
    const folder = join(store, 'data', 'demo', 'sessions')
    await mkdir(folder, { recursive: true })
    const live = join(store, 'live.jsonl')
    await writeFile(live, '')
    const now = Date.now()
    const put = async (name: string, text: string, ageMs: number) => {
      await writeFile(join(folder, name), text)
      await utimes(join(folder, name), new Date(now - ageMs), new Date(now - ageMs))
    }
    await put('gone-old.json', JSON.stringify({ transcript: join(store, 'gone.jsonl'), values: { draft: 'x' } }), 2 * day)
    await put('gone-today.json', JSON.stringify({ transcript: join(store, 'gone.jsonl'), values: { draft: 'x' } }), 1000)
    await put('live-old.json', JSON.stringify({ transcript: live, values: { draft: 'x' } }), 2 * day)
    await put('half.json.abc.tmp', '{', 2 * day)

    const forgotten = await forgetEndedSessionFiles(store, now)

    expect([forgotten, existsSync(join(folder, 'gone-old.json')), existsSync(join(folder, 'gone-today.json')), existsSync(join(folder, 'live-old.json')), existsSync(join(folder, 'half.json.abc.tmp'))]).toEqual([2, false, true, true, false])
  } finally {
    await rm(store, { recursive: true, force: true })
  }
})
