import { parsePluginsOff, pluginsOffPath, storeFolder, type PluginsOff } from '@cmodjs/core/src/records.js'
import type { ModRow, Plugin } from '@cmodjs/core/src/plugins.js'
import { listRows } from './mods.js'
import { readJson, writeAtomically } from './files.js'
import { readLinks, type LinksChange } from './store.js'

const nameOf = (id: string) => id.replace(/@[^@]*$/, '')

export async function keepPluginsCurrent(update: (name: string) => Promise<void>, plugins: () => Promise<readonly Plugin[]>): Promise<boolean> {
  const path = pluginsOffPath(storeFolder(process.env))
  const kept = parsePluginsOff(await readJson(path))
  const needing = (rows: readonly ModRow[]) => rows.filter((row) => row.unsatisfied.some((id) => nameOf(id) === 'cmod'))
  const everywhere = async () => (await listRows(await plugins())).filter((row) => row.projectPath === undefined)
  const before = await everywhere()
  const versionsOf = (name: string) => [...new Set(before.filter((row) => nameOf(row.name) === name).map((row) => row.version))].toSorted()
  const hasDifferingCopies = (name: string) => versionsOf(name).length > 1
  let off = needing(before)
  const pinned = ((await readLinks()) as Partial<LinksChange>).releases ?? {}
  const others = [...new Set(before.map((row) => nameOf(row.name)))].filter((name) => name !== 'cmod' && !(name in pinned) && hasDifferingCopies(name)).toSorted()
  const outdated = [...(off.length > 0 || hasDifferingCopies('cmod') ? ['cmod'] : []), ...others]
  const reason = outdated.length > 0 ? JSON.stringify([off.map((row) => row.name).toSorted(), outdated.map((name) => [name, versionsOf(name)])]) : ''
  if (reason !== '' && reason !== kept.reason) {
    for (const name of outdated) await update(name)
    off = needing(await everywhere())
  }
  const current: PluginsOff = { reason, off: off.map(({ name, state }) => ({ name, state })) }
  if (JSON.stringify(current) === JSON.stringify(kept)) return false
  await writeAtomically(path, `${JSON.stringify(current)}\n`)
  return true
}
