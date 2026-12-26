import type { InterfaceProvider } from '@cmodjs/core/src/mod.js'
import { hotkeyCommand, storeFolder } from '@cmodjs/core/src/records.js'
import { readDevice } from '@cmodjs/core/src/runtime/device.js'
import type { BoundKey, ModRow, Plugin, PluginChange } from '@cmodjs/core/src/plugins.js'
import { readdir, readFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { isAdapterInstalled } from './adapters.js'
import { recordNames } from './store.js'
import { ifMissing, sameFolder } from './files.js'
import { capture, cmodArgv, isAlive } from './process.js'
import { isSameProject } from './repository.js'
import { reachServe, waitForServe, withScript } from './script.js'

export class NoHarness extends Error {}

export const noHarness = `No harness is set up here. Install its cmod adapter with the harness's own plugin command.`

export type HarnessClient = InterfaceProvider<'cmod/Harness'>

const serveStartMs = 15_000
const adapterStartMs = 15_000
const serveRestarts = 3
const serveEndMs = 8000

// A command that finds no cmod serve starts one that outlives it, as docker starts dockerd, and returns once serve listens.
export async function startedServe(name: string): Promise<void> {
  if ((await waitForServe(100, () => undefined, 0)) === undefined) return
  // Every program a cmod serve runs inherits CMOD_SERVE, its process and its store. Such a program that finds no answer there asks a serve that is up and does not answer, so a second serve would only end up beside it.
  const [pid = '', ...place] = (process.env['CMOD_SERVE'] ?? '').split(':')
  if (place.join(':') === storeFolder(process.env) && isAlive(Number(pid))) throw new Error(`cmod serve ${pid} serves ${place.join(':')} and does not answer, so no second one starts.`)
  // cmod serve ends when the process that started it ends, so a shell that waits on it starts it, and the command may end.
  const started = Bun.spawn(['/bin/sh', '-c', '"$@" & wait', 'cmod', ...cmodArgv(), 'serve'], { env: process.env, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', detached: true })
  started.unref()
  const outcome = await Promise.race([waitForServe(100, () => undefined, serveStartMs).then(() => 'listening' as const), started.exited.then(() => 'ended' as const)])
  // A cmod serve ends as it starts when another serve holds the store, which listens soon, or when a newer cmod is held, and then nothing does.
  if (outcome === 'ended') {
    const holders = await readdir(join(storeFolder(process.env), 'serve.lock')).catch(ifMissing([] as string[]))
    if (holders.length === 0) throw new Error('cmod serve ended before it listened, and no other cmod serve holds this store.')
    await waitForServe(100, () => undefined, serveStartMs)
  }
  await reachServe(name)
}

// A command asks cmod serve, which holds each adapter, as docker asks dockerd and dockerd asks its runtime. With
// several adapters, `harness` names the one to ask, by the harness it answers for.
export function withHarness<Answer>(name: string, use: (harness: HarnessClient) => Promise<Answer>, harness?: string): Promise<Answer> {
  return asking((asked) => askedOnce(name, (adapter) => (asked(), use(adapter)), harness))
}

export function readHarness<Answer>(name: string, use: (harness: HarnessClient) => Promise<Answer>): Promise<Answer> {
  return asking((asked) => askedOnce(name, (adapter) => (asked(), use(adapter)), undefined), true)
}

const isCut = (error: unknown) => error instanceof Error && error.message.startsWith('The connection closed: ')

async function asking<Answer>(ask: (asked: () => void) => Promise<Answer>, onlyReads = false): Promise<Answer> {
  for (let attempt = 1; ; attempt += 1) {
    const state = { isAsking: false }
    try {
      return await ask(() => void (state.isAsking = true))
    } catch (error) {
      // A cmod serve that restarts, as it does when the cmod plugin updates, drops its connections, so the command asks the next serve what it had not asked, and again what only reads.
      if (attempt >= serveRestarts || (state.isAsking && !(onlyReads && isCut(error)))) throw error
    }
  }
}

async function askedOnce<Answer>(name: string, use: (harness: HarnessClient) => Promise<Answer>, harness: string | undefined): Promise<Answer> {
  await startedServe(name)
  const until = performance.now() + adapterStartMs
  return withScript(name, process.cwd(), async (script) => {
    for (;;) {
      const adapters = await ofThisComputer(await script.providers('cmod/Harness'))
      const named = await Promise.all(adapters.map(async (adapter) => ({ adapter, harness: (await adapter.capabilities()).harness })))
      const found = harness === undefined ? named[0] : named.find((each) => each.harness === harness)
      if (found !== undefined) return use(found.adapter)
      // An adapter installed here is still starting, and waiting brings it. With none installed, no wait does.
      if (!isAdapterInstalled() || performance.now() >= until) {
        if (named.length === 0) throw new NoHarness(noHarness)
        throw new Error(`No adapter on this computer runs the harness ${harness}. It runs ${named.map((each) => each.harness).join(', ')}.`)
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  })
}

async function ofThisComputer(adapters: readonly HarnessClient[]): Promise<readonly HarnessClient[]> {
  const devices = adapters.map((adapter) => (adapter as { readonly device?: { readonly id: string } }).device?.id)
  if (devices.every((device) => device === undefined)) return adapters
  const own = await readDevice({ process: { run: (command) => capture([...command]) }, fs: { read: (path) => readFile(path, 'utf8') } }, storeFolder(process.env))
  return adapters.filter((_adapter, at) => devices[at] === undefined || devices[at] === own.id)
}

export function modList(folder: string): Promise<readonly ModRow[]> {
  return asking(async (asked) => {
    await startedServe('cmod list')
    return withScript('cmod list', folder, async (script) => {
      const [mods] = await script.providers('cmod/Mods')
      if (mods === undefined) throw new Error('cmod serve lists no mods, because it runs an older cmod. cmod update cmod updates it.')
      asked()
      return mods.list(folder)
    })
  }, true)
}

// Ends the cmod serve of a store, which a command started there, and returns once it has gone.
export async function endServe(store: string): Promise<void> {
  const lock = join(store, 'serve.lock')
  const holders = await readdir(lock).catch(ifMissing([] as string[]))
  for (const holder of holders) {
    try {
      process.kill(Number(holder), 'SIGTERM')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
    }
  }
  const until = performance.now() + serveEndMs
  while (holders.some((holder) => isAlive(Number(holder))) && performance.now() < until) await new Promise((resolve) => setTimeout(resolve, 50))
}

// Changes the plugins Claude Code holds, and answers the plugin the change left.
export async function changedPlugin(change: PluginChange): Promise<InstalledPlugin> {
  const plugin = await withHarness('cmod', (harness) => harness.changePlugin(change))
  if (plugin === null) throw new Error(`The adapter answered no plugin for a ${change.type}.`)
  return installedFrom(plugin)
}

export async function loadedCopy<Copy extends Pick<InstalledPlugin, 'id' | 'projectPath'>>(listed: readonly Copy[], id: string, folder: string): Promise<Copy | undefined> {
  for (const copy of listed.filter((each) => each.id === id)) if (copy.projectPath === undefined || (await isSameProject(copy.projectPath, folder))) return copy
  return undefined
}

// Why Claude Code refuses to load a checkout as cmod link loads it, or undefined when it loads it.
export async function loadRefusal(root: string): Promise<string | undefined> {
  return (await readHarness('cmod', (harness) => harness.validate({ path: root }, 'link')))?.refuse
}

// Why Claude Code's strict validation refuses a release folder, or undefined when it passes.
export async function releaseRefusal(root: string): Promise<string | undefined> {
  return (await readHarness('cmod', (harness) => harness.validate({ path: root }, 'release')))?.refuse
}

// Claude Code stops a validation at its own time or memory limit, which a loaded computer reaches, and the adapter says it did not finish.
export const isValidatorUnfinished = (error: unknown): error is Error => error instanceof Error && error.message.includes('claude plugin validate did not finish in')

export type InstalledPlugin = { id: string; name: string; version: string; origin: Plugin['origin']; projectPath?: string; enabled: boolean; isLinked: boolean; installPath: string; errors: string[]; unsatisfied: string[]; options: Record<string, unknown> }

export const installedFrom = (plugin: Plugin): InstalledPlugin => ({
  id: plugin.id,
  name: plugin.name,
  version: plugin.version,
  origin: plugin.origin,
  ...(plugin.project === null ? {} : { projectPath: plugin.project.path }),
  enabled: plugin.isEnabled,
  isLinked: plugin.origin === 'linked' || plugin.origin === 'session',
  installPath: plugin.folder?.path ?? '',
  errors: [...plugin.errors],
  unsatisfied: [...plugin.unsatisfied],
  options: { ...plugin.options },
})

// A computer with no adapter has no harness, so no plugin is held and none is linked there.
const noneWithoutAdapter = (error: unknown): never[] => {
  if (error instanceof NoHarness) return []
  throw error
}

// The plugins Claude Code holds, built in ones left out, as the adapter lists them for the folder.
export const installedPlugins = (folder?: string): Promise<InstalledPlugin[]> =>
  readHarness('cmod', async (harness) => (await harness.plugins(folder === undefined ? undefined : { path: folder })).filter((plugin) => plugin.origin !== 'builtIn').map(installedFrom)).catch(noneWithoutAdapter)

// Sets options of a plugin Claude Code holds, or of one a session loads from a folder, which no list shows.
export function configurePlugin(id: string, installPath: string, values: Readonly<Record<string, string | null>>): Promise<void> {
  return withHarness('cmod', async (harness) => {
    const held = (await harness.plugins()).find((plugin) => plugin.id === id && plugin.origin !== 'builtIn')
    const plugin: Plugin = held ?? { id, name: id.slice(0, id.lastIndexOf('@')), version: '', origin: id.endsWith('@inline') ? 'session' : 'installed', source: id.endsWith('@inline') ? { type: 'folder', folder: { path: installPath } } : null, folder: { path: installPath }, project: null, isEnabled: true, isAutoUpdated: false, errors: [], unsatisfied: [], options: {} }
    await harness.configurePlugin(plugin, values)
  })
}

// The folders of the checkouts the harness holds as linked, which cmod link put there.
export async function linkedFolders(): Promise<string[]> {
  return readHarness('cmod', async (harness) => (await harness.plugins()).flatMap((plugin) => (plugin.origin === 'linked' && plugin.folder !== null ? [plugin.folder.path] : []))).catch(noneWithoutAdapter)
}

export async function isLinked(folder: string): Promise<boolean> {
  return (await linkedFolders()).some((entry) => sameFolder(entry, folder))
}

// The folder the harness keeps its own settings in.
export function configRoot(): Promise<string> {
  return readHarness('cmod', async (harness) => (await harness.configRoot()).path)
}

export type SyncedRules = { readonly linked: readonly { readonly mod: string; readonly folder: string; readonly source: string; readonly rules: readonly { readonly name: string; readonly isGlobal: boolean; readonly text: string }[] }[]; readonly placed: readonly string[]; readonly removed: readonly string[]; readonly watched: readonly string[] }

// Links each installed mod's rules into the harness's rules folders, and the rules of each of `folders`, a mod loaded from its folder.
export async function syncRules(project: string, folders: readonly { readonly mod: string; readonly root: string }[] = []): Promise<SyncedRules> {
  const names = (await recordNames()).filter((name) => !folders.some(({ mod }) => mod === name))
  const mods = [...names.map((name) => ({ name })), ...folders.map(({ mod, root }) => ({ name: mod, folder: { path: root } }))]
  const synced = await withHarness('cmod rules', (harness) => harness.linkRules({ path: project }, mods))
  const linked = await Promise.all(synced.linked.map(async ({ mod, folder, rules }) => ({ mod, folder: folder.path, source: await realpath(folder.path).catch(ifMissing(folder.path)), rules })))
  return { linked, placed: synced.placed, removed: synced.removed, watched: synced.watched.map(({ path }) => path) }
}

// The combos the harness binds to the hotkeys of a mod now. Binding the mod's hotkeys again replaces them all.
export async function modHotkeys(harness: HarnessClient, mod: string): Promise<BoundKey[]> {
  return (await harness.hotkeys()).filter(({ command }) => command.startsWith(hotkeyCommand(mod, '')))
}

// Turns on automatic updates for an installed plugin of a marketplace that the harness updates by hand, and answers whether it did.
export function turnOnUpdates(name: string, marketplace: string): Promise<boolean> {
  return withHarness('cmod', async (harness) => {
    const held = (await harness.plugins()).find((plugin) => plugin.id === `${name}@${marketplace}` && plugin.origin === 'installed')
    if (held === undefined || held.isAutoUpdated) return false
    return (await harness.changePlugin({ type: 'autoUpdate', plugin: held }))?.isAutoUpdated === true
  })
}
