import { existsSync, realpathSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { version as cmodVersion } from '../package.json'
import { buildFailuresPath, dataFolder, hotkeyCommand, isAtLeast, parsePluginsChanged, parsePluginsOff, parseTailnetRecord, pluginsChangedPath, pluginsChangedText, pluginsOffPath, readRecord, storeFolder, tailnetFolder, type InstallRecord } from '@cmodjs/core/src/records.js'
import type { BoundKey, ModRow, Plugin as HarnessPlugin } from '@cmodjs/core/src/plugins.js'
import type { StorePart } from '@cmodjs/core/src/runtime/interfaces.js'
import { ifMissing, readJson, readText } from './files.js'
import { isIn } from './running.js'
import { sharedPass } from './passes.js'
import type { Harness } from './launch.js'
import { readPlugin, usesCmod, type Plugin } from './plugin.js'
import { serviceNames, stoppedServices } from './service.js'
import { recordNames } from './store.js'

export async function listRows(held: readonly HarnessPlugin[], bound: readonly BoundKey[] = []): Promise<ModRow[]> {
  const store = storeFolder(process.env)
  const combos = new Map(bound.map(({ command, combo }) => [command, combo]))
  const [marks, failures, off] = await Promise.all([readMarks(), readJson(buildFailuresPath(store)), readJson(pluginsOffPath(store))])
  const buildErrors = (failures ?? {}) as Readonly<Record<string, string>>
  const needingCmod = new Map(parsePluginsOff(off).off.map(({ name, state }) => [name, state]))
  const factsOf = async (id: string, name: string, record: InstallRecord | undefined) => {
    const changedAt = marks.linked.get(name)
    return {
      webApps: await webAppsOf(store, name),
      changedAt: changedAt === undefined ? null : new Date(changedAt).toISOString(),
      buildError: buildErrors[name] ?? null,
      needsCmod: needingCmod.get(id) ?? null,
      uninstallError: record?.uninstallError ?? null,
    }
  }
  const rows: ModRow[] = []
  const shown = new Set<string>()

  const builtIn = held.filter((plugin) => plugin.origin === 'builtIn')
  const plugins = held.filter((plugin) => plugin.origin !== 'builtIn').map((plugin) => ({ id: plugin.id, name: plugin.name, version: plugin.version, installPath: plugin.folder?.path ?? '', ...(plugin.project === null ? {} : { projectPath: plugin.project.path }), isLinked: plugin.origin === 'linked', enabled: plugin.isEnabled, errors: plugin.errors, unsatisfied: plugin.unsatisfied }))
  for (const plugin of builtIn) rows.push({ name: plugin.id, version: '', state: plugin.isEnabled ? 'built into Claude Code' : 'built into Claude Code, disabled', unsatisfied: [], isEnabled: plugin.isEnabled, isLinked: false, isRemoved: false, hotkeys: [], webApps: [], changedAt: null, buildError: null, needsCmod: null, uninstallError: null })
  for (const installed of plugins) {
    const project = installed.projectPath === undefined ? {} : { projectPath: installed.projectPath }
    if (!existsSync(installed.installPath)) {
      rows.push({ name: installed.id, version: installed.version, state: `${installed.installPath} is missing: run claude plugin update ${installed.id}`, unsatisfied: installed.unsatisfied, ...project, ...(installed.isLinked ? { folder: installed.installPath } : {}), isEnabled: false, isLinked: installed.isLinked, isRemoved: false, hotkeys: [], ...(await factsOf(installed.id, installed.name, undefined)) })
      continue
    }
    const root = realpathSync(installed.installPath)
    const isCmodPlugin = installed.name === 'cmod' && existsSync(`${root}/.claude-plugin/plugin.json`)
    const mod = isCmodPlugin || (await usesCmod(root, installed.name)) ? await readPlugin(root) : undefined
    if (mod !== undefined) shown.add(mod.name)
    const record = mod === undefined ? undefined : await readRecord(readText, store, mod.name)
    const origin = installed.isLinked ? `linked from ${root}, ` : ''
    const errors = installed.errors.join('; ')
    const state = !installed.enabled ? `disabled${errors === '' ? '' : `: ${errors}`}` : errors !== '' ? `Claude Code turned it off: ${errors}` : mod === undefined ? 'enabled' : setupState(mod, record)
    const services = mod === undefined ? [] : await serviceNames(mod.name)
    const serving = services.length === 0 ? '' : `, runs ${services.join(' and ')} as a service of this computer`
    const stopped = mod === undefined ? [] : await stoppedServices(mod.name)
    const stopping = stopped.map(({ program, reason }) => `, stopped ${program}: ${reason}`).join('')
    const hotkeys = Object.entries(mod?.steps.hotkeys ?? {}).map(([hotkey, { title, default: given }]) => ({ name: hotkey, title, combo: combos.get(hotkeyCommand(mod?.name ?? '', hotkey)) ?? null, default: given ?? null }))
    rows.push({ name: installed.id, version: mod?.version ?? installed.version, state: `${origin}${state}${serving}${stopping}`, unsatisfied: installed.unsatisfied, ...project, folder: root, ...(mod === undefined ? {} : { dataFolder: dataFolder(store, mod.name) }), ...(services.length === 0 ? {} : { services }), ...(stopped.length === 0 ? {} : { stopped }), isEnabled: installed.enabled && errors === '', isLinked: installed.isLinked, isRemoved: false, hotkeys, ...(await factsOf(installed.id, mod?.name ?? installed.name, record)) })
  }
  for (const name of await recordNames()) {
    if (shown.has(name)) continue
    const record = await readRecord(readText, store, name)
    rows.push({ name, version: record?.version ?? '', state: `removed: run cmod teardown ${name}`, unsatisfied: [], dataFolder: dataFolder(store, name), isEnabled: false, isLinked: false, isRemoved: true, hotkeys: [], ...(await factsOf(name, name, record)) })
  }
  return rows
}

function setupState(plugin: Plugin, record: InstallRecord | undefined): string {
  if (plugin.name === 'cmod') return isAtLeast(cmodVersion, plugin.version) ? 'ready' : `the cmod program is ${cmodVersion}: start a Claude Code session to fetch ${plugin.version}`
  if (record === undefined) return `not set up: run cmod setup ${plugin.root}`
  if (record.version !== plugin.version) return `set up at ${record.version}: run cmod setup ${plugin.root}`
  return 'ready'
}

async function webAppsOf(store: string, name: string): Promise<ModRow['webApps']> {
  const folder = tailnetFolder(store, name)
  const files: readonly string[] = await readdir(folder).catch(ifMissing([]))
  const read = await Promise.all(files.filter((file) => file.endsWith('.json')).toSorted().map(async (file) => ({ program: file.slice(0, -'.json'.length), record: parseTailnetRecord(await readJson(join(folder, file)), join(folder, file)) })))
  return read.flatMap(({ program, record }) => (record === undefined ? [] : [{ program, url: record.url, reason: record.reason }]))
}

const readMarks = async () => parsePluginsChanged((await readText(pluginsChangedPath(storeFolder(process.env)))) ?? '')

export type ModList = {
  list(folder: string): Promise<readonly ModRow[]>
  plugins(): Promise<readonly HarnessPlugin[]>
  changed(part: StorePart): Promise<void>
}

type Held = { plugins: readonly HarnessPlugin[] | undefined; manifests: string; isStale: boolean; rows: readonly ModRow[] | undefined; filling: Promise<void> | undefined; readonly pass: () => Promise<void> }

const everywhere = ''

const real = (folder: string) => (existsSync(folder) ? realpathSync(folder) : folder)

export function serveModList({ harness, running, onChange, report }: { readonly harness: () => Promise<Pick<Harness, 'plugins' | 'hotkeys'>>; readonly running: () => readonly { readonly cwd: string }[]; readonly onChange: (folder: string) => void; readonly report: (error: unknown) => void }): ModList {
  const folders = new Map<string, Held>()
  const manifestsOf = async (plugins: readonly HarnessPlugin[] | undefined) =>
    (await Promise.all((plugins ?? []).map(async ({ origin, folder }) => (origin === 'linked' && folder !== null ? await readText(join(folder.path, '.claude-plugin/plugin.json')) : '')))).join('\n')
  const held = (folder: string): Held => {
    const found = folders.get(folder)
    if (found !== undefined) return found
    const made: Held = {
      plugins: undefined,
      manifests: '',
      isStale: false,
      rows: undefined,
      filling: undefined,
      pass: sharedPass(async () => {
        const asked = await harness()
        if (made.plugins === undefined || made.isStale || (await manifestsOf(made.plugins)) !== made.manifests) {
          made.isStale = false
          made.plugins = await asked.plugins(folder === everywhere ? undefined : { path: folder }).catch((error: unknown) => {
            made.isStale = true
            throw error
          })
          made.manifests = await manifestsOf(made.plugins)
        }
        const rows = await listRows(made.plugins, await asked.hotkeys())
        if (JSON.stringify(rows) === JSON.stringify(made.rows)) return
        const isChange = made.rows !== undefined
        made.rows = rows
        if (isChange) onChange(folder)
      }),
    }
    folders.set(folder, made)
    return made
  }
  const anyFolder = () => [...folders].find(([, entry]) => entry.plugins !== undefined)?.[0] ?? everywhere
  const filled = async (folder: string): Promise<Held> => {
    if (folder === everywhere) await changing
    const entry = held(folder === everywhere ? anyFolder() : folder)
    if (entry.rows === undefined) await (entry.filling ??= entry.pass().finally(() => void (entry.filling = undefined)))
    return entry
  }
  let marks = readMarks()
  const isCheckoutSave = async () => {
    const before = marks
    marks = readMarks()
    const [then, now] = await Promise.all([before, marks])
    return then.command === now.command && pluginsChangedText(then) !== pluginsChangedText(now)
  }
  const refresh = async (part: StorePart) => {
    const isAsked = part === 'links' || (part === 'plugins' && !(await isCheckoutSave()))
    const sessions = running()
    for (const folder of folders.keys()) if (folder !== everywhere && !sessions.some(({ cwd }) => isIn({ cwd: real(cwd) }, real(folder)))) folders.delete(folder)
    if (folders.size > 1) folders.delete(everywhere)
    await Promise.all(
      [...folders.values()].map(async (entry) => {
        if (isAsked) entry.isStale = true
        await entry.pass().catch(report)
      }),
    )
  }
  let changing = Promise.resolve()
  return {
    list: async (folder) => (await filled(folder)).rows ?? [],
    plugins: async () => (await filled(everywhere)).plugins ?? [],
    changed: (part) => (changing = refresh(part)),
  }
}
