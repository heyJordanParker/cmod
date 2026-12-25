import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { adapterMods } from '../adapters.js'
import { installedFrom, withHarness, type InstalledPlugin } from '../harness-client.js'
import { cmodPluginName } from '@cmodjs/core/src/runtime/dependencies.js'
import { version as ownVersion } from '../../package.json'
import { usesCmod } from '../plugin.js'
import { keepVersions } from '../program.js'
import { capture, runAttached } from '../process.js'
import { startProgress, type Progress } from '../progress.js'
import { modLock, storePath, takeLock } from '../store.js'
import { followUpdates, installCmodPlugin, installMod } from './install.js'
import { installedCopyOf } from './setup.js'
import { releaseHeldCmod } from '../hold.js'

const releasesMarketplace = 'cmod-releases'

export const summary = 'Update any plugin through Claude Code, and rerun changed install steps.'

export const help = `Usage: cmod update [name]

${summary}

cmod update cmod also updates the mod that connects cmod to your harness, and
ends the hold cmod install cmod@<version> put on the cmod program, so the newest
version on this computer runs again.

Updates the named plugin, or every plugin Claude Code has installed, through
Claude Code, then runs the install step of each mod whose version or scripts
changed. Given a mod installed as name@version, it removes that release and turns
the copies cmod install turned off back on, then updates them. After it downloads a newer cmod program, the program it just installed runs the update again, so one run moves every copy. A linked plugin is skipped, because saving its files updates it, and the install step of its mod runs from the copy cmod setup picks. When
Claude Code fails to update a plugin, cmod update names it, updates the rest,
and exits 1. An updated cmod plugin also downloads its cmod program, as a
session start does, and cmod serve starts again on it. Every running session
loads the new version.`

export async function run(argv: string[]): Promise<number> {
  const { positionals } = parseArgs({ args: argv, allowPositionals: true, options: {} })
  if (positionals.length > 1) throw new Error(`cmod update takes at most one name.\n\n${help}`)
  const name = positionals[0]
  const isCmod = name === cmodPluginName || name === `${cmodPluginName}@cmod`
  if (isCmod) await releaseHeldCmod()
  const connecting = isCmod ? adapterMods() : []
  const progress = startProgress()
  const harnessed = await withHarness('cmod update', async (harness) => {
    const held = async () => (await harness.plugins()).filter((plugin) => plugin.origin !== 'builtIn')
    let current = await held()
    const pinned = name === undefined ? undefined : current.find((plugin) => plugin.id.endsWith(`@${releasesMarketplace}`) && (plugin.name === name || plugin.id === name))
    if (pinned !== undefined) {
      progress.step(`Returning ${pinned.name} to its newest release`)
      await harness.changePlugin({ type: 'update', plugin: pinned })
      progress.succeed(`Removed the pinned ${pinned.name} ${pinned.version}`)
      current = await held()
    }
    const plugins = current.filter((plugin) => name === undefined || plugin.name === name || plugin.id === name || connecting.includes(plugin.name))
    if (plugins.length === 0) throw new Error(name === undefined ? 'Claude Code has no plugins installed.' : `No installed plugin is named ${name}. cmod list shows the installed plugins.`)

    let failed = 0
    const done: InstalledPlugin[] = []
    for (const install of plugins) {
      const { id, name: pluginName, folder, project } = install
      if (install.origin === 'linked' || install.origin === 'session') {
        progress.skip(`${id} is linked from ${folder?.path}, so saving its files updates it.`)
        continue
      }
      if (project !== null && !existsSync(project.path)) {
        progress.skip(`${id} is installed for ${project.path}, a folder this computer no longer has, so Claude Code cannot update it from there.`)
        continue
      }
      progress.step(`Updating ${id}${project === null ? '' : ` for ${project.path}`}`)
      try {
        const lock = existsSync(storePath()) ? await takeLock(modLock(pluginName)) : undefined
        await harness.changePlugin({ type: 'update', plugin: install }).finally(() => lock?.[Symbol.asyncDispose]())
        progress.succeed(`Updated ${id} through Claude Code`)
        done.push(installedFrom(install))
      } catch (error) {
        progress.fail(messageOf(error))
        failed = 1
      }
    }
    return { exitCode: failed, updated: done, listed: done.length === 0 ? [] : (await held()).map(installedFrom) }
  })
  let exitCode = harnessed.exitCode
  const updated = harnessed.updated
  if (updated.length === 0) return exitCode
  if (updated.some(({ id }) => id === 'cmod@cmod')) await followUpdates(progress)

  const listed = harnessed.listed
  const mods: InstalledPlugin[] = []
  const cmodCopies = new Set<string>()
  for (const { id, projectPath } of updated) {
    const plugin = listed.find((entry) => entry.id === id && entry.projectPath === projectPath)
    if (plugin === undefined) throw new Error(`Claude Code updated ${id} but claude plugin list no longer shows it.`)
    if (isBehind(plugin, listed)) {
      progress.skip(`${id} ${plugin.version} for ${plugin.projectPath ?? 'every project'} stays on its version, because Claude Code reads the newest one from its repository, so it runs no install step.`)
      continue
    }
    if (plugin.name === 'cmod') cmodCopies.add(plugin.installPath)
    if (await usesCmod(plugin.installPath, plugin.name)) mods.push(plugin)
  }
  for (const root of cmodCopies) exitCode = Math.max(exitCode, await fetchCmodProgram(root, progress))
  const launcher = [...cmodCopies].map((root) => join(root, 'cli', 'bin', 'cmod')).find((path) => existsSync(path))
  if (launcher !== undefined && process.env['CMOD_UPDATE_HANDED'] === undefined) return Math.max(exitCode, await runAttached([launcher, 'update', ...(name === undefined ? [] : [name])], { env: { ...process.env, CMOD_UPDATE_HANDED: '1' } }))
  const isCmodNew = mods.length > 0 && (await installCmodPlugin(progress))
  for (const plugin of mods) {
    const installPath = (await installedCopyOf(plugin.name)) ?? plugin.installPath
    exitCode = Math.max(exitCode, await installMod({ ...plugin, installPath }, [], progress, isCmodNew))
  }
  return exitCode
}

// A copy Claude Code leaves on an old version, such as one in a worktree whose repository holds the newest, still loads the newest, and its old files must run no step.
const isBehind = (plugin: InstalledPlugin, listed: readonly InstalledPlugin[]) => listed.some((other) => other.id === plugin.id && !other.isLinked && other.version.localeCompare(plugin.version, undefined, { numeric: true }) > 0)

async function fetchCmodProgram(root: string, progress: Progress): Promise<number> {
  const bootstrap = join(root, 'setup', 'bootstrap.sh')
  progress.step('Downloading the cmod program')
  const { exitCode, stdout, stderr } = await capture(['sh', bootstrap])
  if (exitCode !== 0) {
    progress.fail(stderr.trim() || `${bootstrap} exited ${exitCode}`)
    return 1
  }
  progress.succeed(stdout.trim().split('\n').at(-1)?.replace(/^progress \d+ \d+ /, '') ?? `Ran ${bootstrap}`)
  const folder = storePath('bin', cmodPluginName)
  await keepVersions(cmodPluginName, [join(folder, ownVersion, 'cmod')])
  return 0
}
