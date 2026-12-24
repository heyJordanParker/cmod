import type { Plugin, PluginChange } from '@cmodjs/core/src/plugins.js'
import { changePlugin as change, readPluginList, type InstalledPlugin } from '../../src/claude.js'

// The plugin methods of the test adapter, which run the fake `claude` program as cmod-claude-code runs the real one.

const planOf = (installed: InstalledPlugin): Plugin => ({
  id: installed.id,
  name: installed.name,
  version: installed.version,
  origin: installed.isLinked ? 'linked' : 'installed',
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

const sameInstall = (installed: InstalledPlugin, plugin: Plugin) => installed.id === plugin.id && installed.projectPath === plugin.project?.path

export async function changePlugin(given: PluginChange): Promise<Plugin | null> {
  if (given.type === 'autoUpdate') throw new Error('The test adapter turns no automatic update on or off.')
  if (given.type === 'install') {
    if (!('name' in given)) throw new Error('The test adapter installs a plugin by its id only.')
    await change('install', given.name)
    return (await plugins()).find((each) => each.id === given.name) ?? null
  }
  const installed = given.type === 'update' ? (await readPluginList(given.plugin.project?.path)).installed.find((each) => sameInstall(each, given.plugin)) : undefined
  const where: Parameters<typeof change>[2] =
    given.type !== 'update' || installed === undefined
      ? undefined
      : installed.scope === 'user'
        ? 'user'
        : installed.projectPath !== undefined && (installed.scope === 'project' || installed.scope === 'local')
          ? { folder: installed.projectPath, scope: installed.scope === 'project' ? 'project' : 'local' }
          : undefined
  await change(given.type === 'remove' ? 'uninstall' : given.type, given.plugin.id, where)
  return given.type === 'remove' ? null : ((await plugins(given.plugin.project ?? undefined)).find((each) => each.id === given.plugin.id && each.project?.path === given.plugin.project?.path) ?? null)
}
