import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { claudeCodeHarness, parseRecord, recordsFolder, storeFolder } from '@cmodjs/core/src/records.js'
import { programsFolder } from './program.js'

export type RegisteredAdapter = { readonly harness: string; readonly mod: string; readonly program: string }

// Whether cmod serve starts an adapter on this computer: a registered one, else cmod's own claude-code adapter when its program is there.
export function isAdapterInstalled(): boolean {
  if (registeredAdapters(storeFolder(process.env), () => undefined).length > 0) return true
  return existsSync(join(programsFolder(), `cmod-${claudeCodeHarness}`)) || Bun.which(`cmod-${claudeCodeHarness}`) !== null
}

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
