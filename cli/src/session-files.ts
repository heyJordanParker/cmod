import { existsSync } from 'node:fs'
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isObject } from '@cmodjs/core/src/records.js'
import { parsedJson } from '@cmodjs/core/src/utils/text.js'
import { ifMissing } from './files.js'

const unchangedMs = 86_400_000
const unfinishedWrite = /\.json\.[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}\.tmp$/

export async function forgetEndedSessionFiles(store: string, now: number): Promise<number> {
  let forgotten = 0
  for (const mod of await readdir(join(store, 'data')).catch(ifMissing([]))) {
    const folder = join(store, 'data', mod, 'sessions')
    for (const name of await readdir(folder).catch(ifMissing([]))) {
      const path = join(folder, name)
      const info = await stat(path).catch(ifMissing(undefined))
      if (info === undefined || now - info.mtimeMs < unchangedMs) continue
      if (!unfinishedWrite.test(name)) {
        if (!name.endsWith('.json')) continue
        const record = parsedJson(await readFile(path, 'utf8').catch(ifMissing('')))
        if (!isSessionRecord(record)) continue
        const { transcript } = record
        if (typeof transcript === 'string' && existsSync(transcript)) continue
      }
      await rm(path, { force: true })
      forgotten += 1
    }
  }
  return forgotten
}

function isSessionRecord(record: unknown): record is Record<string, unknown> {
  return isObject(record) && isObject(record['values']) && Object.keys(record).every((key) => key === 'values' || key === 'transcript')
}
