import { existsSync } from 'node:fs'
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isObject } from '@cmodjs/core/src/records.js'
import { ifMissing } from './files.js'

const unchangedMs = 86_400_000

export async function forgetEndedSessionFiles(store: string, now: number): Promise<number> {
  let forgotten = 0
  for (const mod of await readdir(join(store, 'data')).catch(ifMissing([]))) {
    const folder = join(store, 'data', mod, 'sessions')
    for (const name of await readdir(folder).catch(ifMissing([]))) {
      const path = join(folder, name)
      const info = await stat(path).catch(ifMissing(undefined))
      if (info === undefined || now - info.mtimeMs < unchangedMs) continue
      const isTemporary = name.endsWith('.tmp')
      if (!isTemporary && !name.endsWith('.json')) continue
      if (!isTemporary) {
        const record = JSON.parse(await readFile(path, 'utf8').catch(ifMissing('{}')).then((text) => text || '{}')) as unknown
        const transcript = isObject(record) ? record['transcript'] : undefined
        if (typeof transcript === 'string' && existsSync(transcript)) continue
      }
      await rm(path, { force: true })
      forgotten += 1
    }
  }
  return forgotten
}
