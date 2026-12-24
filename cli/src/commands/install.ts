import { parseArgs } from 'node:util'
import { isObject } from '@cmodjs/core/src/records.js'
import { cmodPluginName } from '@cmodjs/core/src/runtime/dependencies.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { changedPlugin, configurePlugin, installedPlugins, turnOnUpdates, withHarness, type InstalledPlugin } from '../harness-client.js'
import { readJson, tilde } from '../files.js'
import { holdCmod } from '../hold.js'
import { readDeclared, readPlugin, sourceOf, usesCmod } from '../plugin.js'
import { startProgress, type Progress } from '../progress.js'
import { noteNextStep, setupInTerminal } from './setup.js'

function optionValues(given: readonly string[] | undefined, userConfig: Readonly<Record<string, unknown>>, plugin: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const pair of given ?? []) {
    const split = pair.indexOf('=')
    const key = pair.slice(0, split)
    if (split <= 0) throw new Error(`--option ${pair} is not key=value. Write it as --option ${pair || 'key'}=value.`)
    if (!Object.hasOwn(userConfig, key)) throw new Error(`${plugin} has no option ${key}. Its options are: ${Object.keys(userConfig).join(', ') || 'none'}.`)
    values[key] = pair.slice(split + 1)
  }
  return values
}

export const summary = "Install any plugin through Claude Code, and run a mod's install step."

export const help = `Usage: cmod install <owner/repo | path> [name]
       cmod install <name | name@marketplace>
       cmod install <name>@<version>

${summary}

Adds the plugin's marketplace to Claude Code and installs the plugin through
Claude Code. A mod, a plugin whose package.json "cmod" key names an install,
uninstall, or program step, also gets the cmod plugin when Claude Code lacks
it, and its install step runs. Any other plugin installs through Claude Code
alone, and cmod keeps no record of it. When the marketplace lists several
plugins, name the one to install after it. Given name@marketplace of a
marketplace Claude Code has added, installs that plugin. Given the name of a
plugin Claude Code already holds, such as four-step or four-step@market, runs
a mod's install step again, and installs any other plugin through Claude Code
again. A linked plugin that is not a mod is skipped, because saving its files
updates it. A path holds a "/", such as ./my-mod. A folder's marketplace is
declared in that folder's .claude/settings.local.json, so the settings.json you
share between computers holds no path of this one, and the folder's
.git/info/exclude lists that file. An owner/repo marketplace is declared in
settings.json. Given <name>@<version>, such as modes@1.3.1, installs that
release of an installed mod from its git tag <name>--v<version> for every
project, and turns its other copies off until cmod update <name>.

cmod install cmod@<version> holds this computer's cmod program on that version,
and downloads it first, until cmod update cmod. The cmod plugin stays on its own
version.

Options:
  --option key=value    Set one of the plugin's options, as /config does. Repeat it for each option`

const versionPattern = /^\d+(\.\d+)*(-[\w.-]+)?$/

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { option: { type: 'string', multiple: true } } })
  const [argument, chosen] = positionals
  if (argument === undefined || positionals.length > 2) throw new Error(`cmod install takes one source, and a mod name after a marketplace.\n\n${help}`)
  const options = values.option ?? []
  const progress = startProgress()
  if (!argument.includes('/')) {
    if (chosen !== undefined) throw new Error(`${argument} names a plugin, so cmod install takes nothing after it. Run cmod install ${argument}.`)
    const at = argument.lastIndexOf('@')
    if (at > 0 && versionPattern.test(argument.slice(at + 1))) return installRelease(argument.slice(0, at), argument.slice(at + 1), options, progress)
    return installByName(argument, options, progress)
  }
  const source = sourceOf(argument)

  progress.step(`Installing ${tilde(source.text)} into Claude Code`)
  const installed = await changedPlugin({ type: 'install', source: source.type === 'path' ? { type: 'folder', folder: { path: source.text } } : { type: 'github', repository: source.text }, ...(chosen === undefined ? {} : { name: chosen }) })
  return installedPlugin(installed, options, progress)
}

async function installByName(argument: string, options: readonly string[], progress: Progress): Promise<number> {
  const installed = (await installedPlugins()).find((plugin) => plugin.name === argument || plugin.id === argument)
  if (installed !== undefined) {
    if (await usesCmod(installed.installPath, installed.name)) return installMod(installed, options, progress, await installCmodPlugin(progress))
    if (!installed.isLinked) return installPlugin(installed.id, options, progress)
    await setOptions(installed, options, progress)
    progress.skip(`${installed.id} is linked from ${installed.installPath}, so saving its files updates it.`)
    return 0
  }
  return installPlugin(argument, options, progress)
}

async function installRelease(mod: string, version: string, options: readonly string[], progress: Progress): Promise<number> {
  if (mod === cmodPluginName) {
    if (options.length > 0) throw new Error(`cmod install cmod@${version} holds the cmod program, so it takes no --option.`)
    return holdCmod(version, progress)
  }
  progress.step(`Installing ${mod} ${version} into Claude Code`)
  return installedPlugin(await changedPlugin({ type: 'install', name: mod, version }), options, progress)
}

async function installPlugin(name: string, options: readonly string[], progress: Progress): Promise<number> {
  progress.step(`Installing ${name} into Claude Code`)
  return installedPlugin(await changedPlugin({ type: 'install', name }), options, progress)
}

async function installedPlugin(installed: InstalledPlugin, options: readonly string[], progress: Progress): Promise<number> {
  progress.succeed(`Installed ${installed.id} into Claude Code`)
  if (!(await usesCmod(installed.installPath, installed.name))) {
    await setOptions(installed, options, progress)
    return 0
  }
  return installMod(installed, options, progress, await installCmodPlugin(progress))
}

export async function installMod(installed: InstalledPlugin, options: readonly string[], progress: Progress, isCmodNew = false): Promise<number> {
  const plugin = await readPlugin(installed.installPath)
  await setOptions(installed, options, progress)
  const code = await setupInTerminal(plugin, progress)
  if (code === 0) noteNextStep(plugin, progress, isCmodNew)
  return code
}

export async function setOptions(installed: Pick<InstalledPlugin, 'id' | 'installPath'>, given: readonly string[], progress: Progress): Promise<void> {
  if (given.length === 0) return
  const { id, installPath } = installed
  const declared = await readDeclared(installPath)
  const values = optionValues(given, declared.type === 'declared' ? declared.userConfig : await manifestOptions(installPath), id)
  progress.step(`Setting the options of ${id}`)
  await configurePlugin(id, installPath, values)
  progress.succeed(`Set ${Object.keys(values).join(', ')} for ${id}`)
}

export async function manifestOptions(root: string): Promise<Record<string, unknown>> {
  const manifest = await readJson(`${root}/.claude-plugin/plugin.json`)
  return isObject(manifest) && isObject(manifest['userConfig']) ? manifest['userConfig'] : {}
}

export async function installCmodPlugin(progress: Progress): Promise<boolean> {
  const cmods = (await installedPlugins()).filter((plugin) => plugin.name === 'cmod')
  if (cmods.some((plugin) => plugin.isLinked)) return false
  const [cmod] = cmods
  if (cmod !== undefined) {
    await changedPlugin({ type: 'install', name: cmod.id })
    if (!cmod.enabled) {
      progress.step('Turning the cmod plugin on')
      await withHarness('cmod', async (harness) => {
        const held = (await harness.plugins()).find((plugin) => plugin.id === cmod.id && plugin.project?.path === cmod.projectPath)
        if (held === undefined) throw new Error(`Claude Code lists no ${cmod.id} to turn on.`)
        await harness.changePlugin({ type: 'enable', plugin: held })
      })
      progress.succeed(`Turned ${cmod.id} on in Claude Code`)
    }
    await followUpdates(progress)
    return false
  }
  progress.step('Installing the cmod plugin into Claude Code')
  await changedPlugin({ type: 'install', source: { type: 'github', repository: 'heyJordanParker/cmod' }, name: 'cmod' }).catch((error: unknown) => {
    throw new Error(`${messageOf(error)}\nLink the cmod checkout first: cmod link <checkout>`)
  })
  progress.succeed('Installed cmod@cmod into Claude Code')
  await followUpdates(progress)
  return true
}

// The cmod plugin follows the releases of its marketplace, as the Claude Code adapter turns on for any plugin.
export async function followUpdates(progress: Progress): Promise<void> {
  if (await turnOnUpdates('cmod', 'cmod')) progress.succeed('cmod now updates automatically from the cmod marketplace. Turn it off in /plugin, Marketplaces.')
}
