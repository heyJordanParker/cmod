import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { parseRecord, recordPath, recordsFolder, storeFolder } from '@cmodjs/core/src/records.js'

export type RegisteredAdapter = { readonly harness: string; readonly mod: string; readonly program: string }

// Whether cmod serve starts an adapter on this computer: one a mod's record registers.
export function isAdapterInstalled(): boolean {
  return registeredAdapters(storeFolder(process.env), () => undefined).length > 0
}

export function adapterMods(): string[] {
  return registeredAdapters(storeFolder(process.env), () => undefined).map(({ mod }) => mod)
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

// What names an adapter that is older than this cmod reads, and the command that updates it.
export function adapterUpdate(harness: string): string {
  const mod = registeredAdapters(storeFolder(process.env), () => undefined).find((adapter) => adapter.harness === harness)?.mod
  return mod === undefined ? `Install the ${harness} adapter again` : `Run cmod update ${mod}`
}

// A trial home runs the adapters of the home cmod try started from, as `docker context` reaches the engine it names: each adapter's record and its program, in the new store.
export async function shareAdapters(from: string, to: string): Promise<void> {
  for (const { mod, program } of registeredAdapters(from, () => undefined)) {
    await mkdir(recordsFolder(to), { recursive: true })
    await mkdir(join(to, 'programs'), { recursive: true })
    await copyFile(recordPath(from, mod), recordPath(to, mod))
    await symlink(join(from, 'programs', program), join(to, 'programs', program)).catch((error: unknown) => (error instanceof Error && 'code' in error && error.code === 'EEXIST' ? undefined : Promise.reject(error)))
  }
}
