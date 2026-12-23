import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseRecord, recordsFolder } from '@cmodjs/core/src/records.js'

export type RegisteredAdapter = { readonly harness: string; readonly mod: string; readonly program: string }

export function registeredAdapters(store: string, report: (path: string, error: unknown) => void): RegisteredAdapter[] {
  const folder = recordsFolder(store)
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .toSorted()
    .flatMap((name) => {
      const path = join(folder, name)
      try {
        const record = parseRecord(readFileSync(path, 'utf8'), path)
        return record.harness === null || record.program === null ? [] : [{ harness: record.harness, mod: record.name, program: record.program }]
      } catch (error) {
        report(path, error)
        return []
      }
    })
}
