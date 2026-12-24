import { existsSync, realpathSync } from 'node:fs'
import { readdir, rm, stat } from 'node:fs/promises'
import { developmentPath, readRecord, storeFolder } from '@cmodjs/core/src/records.js'
import { installedPlugins } from './harness-client.js'
import { ifMissing, readJson, readText } from './files.js'
import { capture, cmodArgv } from './process.js'
import { linkedFolders } from './settings.js'
import { developmentFolder } from './program.js'
import { recordNames } from './store.js'

const startingSessionMs = 10 * 60_000

const realOf = (folder: string): string => (existsSync(folder) ? realpathSync(folder) : folder)

async function pluginDirsOf(session: string): Promise<readonly string[] | undefined> {
  const read = (await readJson(developmentPath(storeFolder(process.env), session)).catch(ifMissing(undefined))) as { readonly pluginDirs?: readonly string[] } | undefined
  return read?.pluginDirs?.map(realOf)
}

async function removeEndedProgram(store: string, session: string): Promise<void> {
  const written = await stat(developmentPath(store, session)).catch(ifMissing(undefined))
  if (written !== undefined && Date.now() - written.mtimeMs > startingSessionMs) await rm(developmentFolder(session), { recursive: true, force: true })
}

export async function tearDownEndedDevelopmentMods(isRunning: (session: string) => boolean): Promise<readonly string[]> {
  const store = storeFolder(process.env)
  const running: string[][] = []
  for (const file of await readdir(`${store}/development`).catch(ifMissing([]))) {
    const session = file.endsWith('.json') ? file.slice(0, -'.json'.length) : undefined
    if (session === undefined) continue
    if (isRunning(session)) running.push([...((await pluginDirsOf(session)) ?? [])])
    else await removeEndedProgram(store, session)
  }
  const removed: string[] = []
  let guard: { readonly kept: readonly string[]; readonly linked: readonly string[] } | undefined
  for (const name of await recordNames()) {
    const record = await readRecord(readText, store, name)
    const session = record?.installedBy?.session
    if (record === undefined || session === null || session === undefined) continue
    const dirs = await pluginDirsOf(session)
    const root = realOf(record.root)
    if (dirs === undefined || !dirs.includes(root) || isRunning(session) || running.some((each) => each.includes(root))) continue
    guard ??= { kept: (await installedPlugins()).filter((copy) => copy.origin !== 'session').map((copy) => copy.name), linked: (await linkedFolders()).map(realOf) }
    if (guard.kept.includes(name) || guard.linked.includes(root)) continue
    const { exitCode } = await capture([...cmodArgv(), 'teardown', name])
    if (exitCode === 0) removed.push(name)
  }
  return removed
}
