import { existsSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import type { Folder, Project } from '@cmodjs/core/src/agent.js'
import type { Plugin, PluginChange, PluginSource } from '@cmodjs/core/src/plugins.js'
import { isObject } from '@cmodjs/core/src/records.js'
import { addMarketplace, changePlugin as change, cmodPluginEntry, configurePlugin as configure, installRelease, linkPlugin, listMarketplaces, readPluginList, releasesMarketplace, removeRelease, unlinkPlugin, type InstalledPlugin } from '../../src/claude.js'
import { readJson } from '../../src/files.js'
import { readPlugin } from '../../src/plugin.js'
import { knownMarketplacesPath } from '../../src/settings.js'

// The plugin methods of the test adapter, which run the fake `claude` program as cmod-claude-code runs the real one.

const marketplaceOf = (id: string) => id.slice(id.lastIndexOf('@') + 1)

const planOf = (installed: InstalledPlugin): Plugin => ({
  id: installed.id,
  name: installed.name,
  version: installed.version,
  origin: installed.scope === 'session' ? 'session' : installed.isLinked ? 'linked' : 'installed',
  source: null,
  folder: { path: installed.installPath },
  project: installed.projectPath === undefined ? null : { path: installed.projectPath },
  isEnabled: installed.enabled,
  isAutoUpdated: false,
  errors: installed.errors,
  unsatisfied: installed.unsatisfied,
  options: {},
})

export async function plugins(folder?: { readonly path: string }): Promise<Plugin[]> {
  const { installed, builtIn } = await readPluginList(folder?.path)
  return [
    ...builtIn.map((each): Plugin => ({ id: each.id, name: each.name, version: '', origin: 'builtIn', source: null, folder: null, project: null, isEnabled: each.enabled, isAutoUpdated: false, errors: [], unsatisfied: [], options: {} })),
    ...installed.map(planOf),
  ]
}

async function shown(id: string, project: Project | null = null): Promise<Plugin> {
  const copies = (await plugins(project ?? undefined)).filter((plugin) => plugin.id === id)
  const found = copies.find((plugin) => plugin.project?.path === project?.path) ?? copies[0]
  if (found === undefined) throw new Error(`Claude Code changed ${id}, but claude plugin list does not show it.`)
  return found
}

async function ownInstall({ id, project }: Plugin): Promise<Parameters<typeof change>[2]> {
  const { installed } = await readPluginList(project?.path)
  const scope = installed.find((each) => each.id === id && each.projectPath === project?.path)?.scope
  if (project === null) return scope === 'user' ? 'user' : undefined
  return { folder: project.path, scope: scope === 'project' ? 'project' : 'local' }
}

async function update(plugin: Plugin): Promise<Plugin> {
  if (marketplaceOf(plugin.id) !== releasesMarketplace) {
    await change('update', plugin.id, await ownInstall(plugin))
    return shown(plugin.id, plugin.project)
  }
  await removeRelease(plugin.name)
  const copies = (await plugins()).filter((each) => each.name === plugin.name && each.origin === 'installed' && each.project === null)
  for (const copy of copies) await change('update', copy.id)
  const copy = copies.find((each) => each.isEnabled) ?? copies[0]
  if (copy === undefined) throw new Error(`Claude Code holds no copy of ${plugin.name} beside the release it was held at. Install it again from its repository.`)
  return shown(copy.id)
}

async function installKnown(name: string): Promise<string> {
  const known = (await plugins()).find((plugin) => plugin.origin !== 'builtIn' && (plugin.name === name || plugin.id === name))
  const id = known?.id ?? name
  const marketplaces = await readJson(knownMarketplacesPath())
  if (known === undefined && !(isObject(marketplaces) && Object.hasOwn(marketplaces, marketplaceOf(name)))) throw new Error(`Claude Code holds no plugin named ${name}, and has added no marketplace that could list it.`)
  if (known?.origin !== 'linked') await change('install', id)
  return id
}

async function installFrom(source: PluginSource, chosen: string | undefined): Promise<string> {
  const from = source.type === 'github' ? source.repository : realpathSync(source.folder.path)
  await addMarketplace(from)
  const marketplace = (await listMarketplaces()).find((each) => (source.type === 'github' ? each.repo === from : each.path !== undefined && existsSync(each.path) && realpathSync(each.path) === from))
  if (marketplace?.installLocation === undefined) throw new Error(`Claude Code added ${from} but claude plugin marketplace list does not show where it saved it.`)
  const manifest = await readJson(join(marketplace.installLocation, '.claude-plugin', 'marketplace.json'))
  const names = isObject(manifest) && Array.isArray(manifest['plugins']) ? manifest['plugins'].filter(isObject).map((plugin) => String(plugin['name'])) : []
  const own = names.filter((name) => name !== cmodPluginEntry.name)
  const candidates = chosen === undefined ? (own.length > 0 ? own : names) : names.filter((name) => name === chosen)
  const [name] = candidates
  if (name === undefined) throw new Error(chosen === undefined ? `${from} lists no plugin, so there is nothing to install.` : `${from} lists no plugin named ${chosen}. It lists ${names.join(', ') || 'none'}.`)
  if (candidates.length > 1) throw new Error(`${from} lists several plugins: ${candidates.slice(0, 10).join(', ')}. Name the one to install.`)
  const id = `${name}@${marketplace.name}`
  await change('install', id)
  return id
}

export async function changePlugin(given: PluginChange): Promise<Plugin | null> {
  if (given.type === 'install') {
    const id = 'source' in given ? await installFrom(given.source, given.name) : given.version === undefined ? await installKnown(given.name) : await installRelease(given.name, given.version)
    return shown(id)
  }
  if (given.type === 'autoUpdate') throw new Error('The test adapter turns no automatic update on or off.')
  const { plugin } = given
  const where = plugin.project === null ? undefined : { folder: plugin.project.path }
  if (plugin.origin === 'linked' && given.type !== 'remove') throw new Error(`${plugin.id} is linked from ${plugin.folder?.path}, so Claude Code loads it in the sessions that work in its folder. cmod unlink stops loading it.`)
  if (where !== undefined && !existsSync(where.folder)) throw new Error(`${plugin.id} is installed for ${where.folder}, a folder this computer no longer has, so Claude Code cannot change it from there.`)
  if (given.type === 'remove') {
    await change('uninstall', plugin.id, where)
    return null
  }
  if (given.type === 'update') return update(plugin)
  await change(given.type, plugin.id, where)
  return shown(plugin.id, plugin.project)
}

export async function configurePlugin(plugin: Plugin, options: Readonly<Record<string, string | null>>): Promise<null> {
  await configure(plugin.id, Object.fromEntries(Object.entries(options).filter((entry): entry is [string, string] => entry[1] !== null)), plugin.origin === 'session' && plugin.source?.type === 'folder' ? [plugin.source.folder.path] : [])
  return null
}

export async function link(checkout: Folder): Promise<Plugin> {
  const plugin = await readPlugin(checkout.path)
  const { id, isEverywhere } = await linkPlugin(plugin)
  return { id, name: plugin.name, version: plugin.version, origin: 'linked', source: { type: 'folder', folder: { path: plugin.root } }, folder: { path: plugin.root }, project: isEverywhere ? null : { path: plugin.root }, isEnabled: true, isAutoUpdated: false, errors: [], unsatisfied: [], options: {} }
}

export async function unlink(checkout: Folder): Promise<boolean> {
  return unlinkPlugin(await readPlugin(checkout.path))
}
