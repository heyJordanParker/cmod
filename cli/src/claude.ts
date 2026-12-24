import { applyEdits, modify } from 'jsonc-parser'
import { cmodTypes } from './cmod-types.js'
import { existsSync, readlinkSync } from 'node:fs'
import { copyFile, cp, lstat, mkdtemp, readdir, realpath, rm, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { isObject, withMetadataEntry, type JsonValue, type Metadata } from '@cmodjs/core/src/records.js'
import { ifMissing } from '@cmodjs/core/src/utils/paths.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { version as cmodVersion } from '../package.json'
import { home, readJson, readText, tilde, writeAtomically } from './files.js'
import { readPlugin, type Plugin } from './plugin.js'
import { capture, run, runAttached, spawn, type Captured } from './process.js'
import { configRoot, indentation, linkedEntries, linkedMarketplaceFile, linkedPlugins, pluginFolders, removePluginFolder, type LinkedEntry } from './settings.js'
import { changeLinks, storePath, type LinksChange } from './store.js'

export type InstalledPlugin = { id: string; name: string; version: string; scope: string; projectPath?: string; enabled: boolean; isLinked: boolean; installPath: string; errors: string[]; unsatisfied: string[] }

export function loadsIn(plugin: Pick<InstalledPlugin, 'projectPath'>, folder: string): boolean {
  return plugin.projectPath === undefined || folder === plugin.projectPath || folder.startsWith(`${plugin.projectPath}/`)
}

export type BuiltInPlugin = { id: string; name: string; enabled: boolean }

export type Marketplace = { name: string; source: string; repo?: string; path?: string; installLocation?: string }

export const cmodPluginEntry = {
  name: 'cmod',
  description: 'Claude Mod Manager: runs the uninstall step of each mod Claude Code removes',
  source: { source: 'url', url: 'https://github.com/heyJordanParker/cmod.git', ref: 'release' },
}

const claudeApiMs = 600_000

const unfinished = /couldn't finish within the time or memory limit/

const validateTries = 10

let startedBy: string | undefined

export const claudeCode = (): string => (startedBy ??= present(process.env['CLAUDE_CODE_EXECPATH']) ?? parentClaudeCode() ?? 'claude')

const present = (path: string | undefined) => (path !== undefined && path !== '' && existsSync(path) ? path : undefined)

export function claudeCodeLauncher(): string | undefined {
  const launcher = join(home(), '.local', 'bin', 'claude')
  if (existsSync(launcher)) return launcher
  return claudeCode() === 'claude' ? (Bun.which('claude') ?? undefined) : claudeCode()
}

function parentClaudeCode(): string | undefined {
  const parent = process.platform === 'linux' ? readlinkOf(`/proc/${process.ppid}/exe`) : Bun.spawnSync(['/bin/ps', '-o', 'comm=', '-p', String(process.ppid)]).stdout.toString().trim()
  return parent !== undefined && /(?:^|\/)claude$|\/claude\/versions\/[^/]+$/.test(parent) ? present(parent) : undefined
}

function readlinkOf(path: string): string | undefined {
  try {
    return readlinkSync(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EACCES') return undefined
    return ifMissing(undefined)(error)
  }
}

export async function listPlugins(folder?: string): Promise<InstalledPlugin[]> {
  return (await readPluginList(folder)).installed
}

export async function installedCopyFromFiles(name: string): Promise<string | undefined> {
  const checkout = (await linkedPlugins()).find((plugin) => nameOf(plugin.id) === name)
  if (checkout !== undefined) return checkout.folder
  const installed = await readJson(join(configRoot(), 'plugins', 'installed_plugins.json'))
  const settings = await readJson(join(configRoot(), 'settings.json'))
  const plugins = isObject(installed) && isObject(installed['plugins']) ? installed['plugins'] : {}
  const enabled = isObject(settings) && isObject(settings['enabledPlugins']) ? settings['enabledPlugins'] : {}
  const copies = Object.entries(plugins)
    .filter(([id]) => nameOf(id) === name)
    .flatMap(([id, entries]) => (Array.isArray(entries) ? entries.filter(isObject).flatMap((entry) => (typeof entry['installPath'] === 'string' ? [{ id, installPath: entry['installPath'] }] : [])) : []))
  return (copies.find((copy) => enabled[copy.id] === true) ?? copies[0])?.installPath
}

export async function readPluginList(folder?: string): Promise<{ installed: InstalledPlugin[]; builtIn: BuiltInPlugin[] }> {
  const entries = parse(await run([claudeCode(), 'plugin', 'list', '--json'], folder === undefined ? {} : { cwd: folder }), 'claude plugin list --json')
  if (!Array.isArray(entries)) throw new Error('claude plugin list --json printed no list. Update Claude Code to 2.1.289 or later.')
  const linked = new Map((await linkedPlugins()).map((plugin) => [plugin.id, plugin.folder]))
  const isBuiltIn = (entry: Record<string, unknown>) => typeof entry['installPath'] !== 'string' && !linked.has(String(entry['id']))
  const objects = entries.filter(isObject)
  const builtIn = objects.filter(isBuiltIn).map((entry) => ({ id: String(entry['id']), name: nameOf(String(entry['id'])), enabled: entry['enabled'] === true }))
  const installed = await Promise.all(
    objects.filter((entry) => !isBuiltIn(entry)).map(async (entry) => {
      const id = String(entry['id'])
      const scope = String(entry['scope'])
      const checkout = linked.get(id)
      const installPath = checkout ?? String(entry['installPath'])
      const manifest = await readJson(join(installPath, '.claude-plugin/plugin.json'))
      const errors = Array.isArray(entry['errors']) ? entry['errors'].map(String) : []
      const details = Array.isArray(entry['errorDetails']) ? entry['errorDetails'].filter(isObject) : []
      const unsatisfied = details.filter((detail) => detail['type'] === 'dependency-version-unsatisfied' && typeof detail['dependency'] === 'string').map((detail) => String(detail['dependency']))
      const version = isObject(manifest) && typeof manifest['version'] === 'string' ? manifest['version'] : String(entry['version'])
      return { id, name: nameOf(id), version, scope, ...(typeof entry['projectPath'] === 'string' ? { projectPath: entry['projectPath'] } : {}), enabled: entry['enabled'] === true, isLinked: scope === 'session' || checkout !== undefined, installPath, errors, unsatisfied }
    }),
  )
  return { installed, builtIn }
}

function nameOf(id: string): string {
  return id.slice(0, id.lastIndexOf('@'))
}

export async function listMarketplaces(): Promise<Marketplace[]> {
  const entries = parse(await run([claudeCode(), 'plugin', 'marketplace', 'list', '--json']), 'claude plugin marketplace list --json')
  if (!Array.isArray(entries)) throw new Error('claude plugin marketplace list --json printed no list. Update Claude Code to 2.1.289 or later.')
  return entries.filter(isObject) as Marketplace[]
}

export async function addMarketplace(source: string): Promise<void> {
  if (!isAbsolute(source)) {
    await run([claudeCode(), 'plugin', 'marketplace', 'add', source])
    return
  }
  await run([claudeCode(), 'plugin', 'marketplace', 'add', source, '--scope', 'local'], { cwd: source })
  await excludeFromGit(source, ['.claude/settings.local.json'], true)
}

async function dependencyNames(folder: string): Promise<string[]> {
  const manifest = await readJson(join(folder, '.claude-plugin', 'plugin.json'))
  const dependencies: unknown[] = isObject(manifest) && Array.isArray(manifest['dependencies']) ? manifest['dependencies'] : []
  return dependencies.flatMap((each) => (typeof each === 'string' ? [each] : isObject(each) && typeof each['name'] === 'string' ? [each['name']] : []))
}

async function linkedDependents(plugin: Plugin): Promise<Plugin[]> {
  const parent = dirname(plugin.root)
  const found: Plugin[] = []
  for (const entry of await linkedEntries(parent)) {
    const folder = resolve(parent, entry.source)
    if (entry.name !== plugin.name && (await dependencyNames(folder)).includes(plugin.name)) found.push(await readPlugin(folder))
  }
  return found
}

async function hasPublishedRelease(plugin: Plugin, linkedId: string): Promise<boolean> {
  if ((await listPlugins()).some((each) => each.name === plugin.name && each.id !== linkedId)) return true
  const repository = githubOf(plugin.repository)
  return repository !== undefined && (await capture(['git', 'ls-remote', '--exit-code', `https://github.com/${repository}.git`, 'refs/heads/release'])).exitCode === 0
}

export async function linkPlugin(plugin: Plugin): Promise<{ readonly id: string; readonly isEverywhere: boolean }> {
  return changeLinks(async (links) => {
    const marketplace = Object.keys(links.marketplaces).find((name) => links.marketplaces[name] === dirname(plugin.root))
    const dependents = await linkedDependents(plugin)
    const everywhere = new Set(dependents.length === 0 ? [] : (await listPlugins()).filter((each) => each.scope !== 'local').map((each) => each.id))
    for (const dependent of dependents) {
      const id = `${dependent.name}@${marketplace}`
      if (everywhere.has(id) && !(await hasPublishedRelease(dependent, id))) throw new Error(`${dependent.name} depends on ${plugin.name} and every Claude Code session loads it from ${tilde(dependent.root)}, and ${dependent.name} publishes no release for them to run instead. Linking ${plugin.name} would leave them without ${plugin.name} for ${dependent.name}. Publish ${dependent.name}, or run cmod unlink ${tilde(dependent.root)}.`)
    }
    const linked = await linkIn(links, plugin)
    for (const dependent of dependents) await linkIn(links, dependent)
    return linked
  })
}

async function linkIn(links: LinksChange, plugin: Plugin): Promise<{ readonly id: string; readonly isEverywhere: boolean }> {
  const parent = dirname(plugin.root)
  const file = linkedMarketplaceFile(parent)
  const owned = Object.keys(links.marketplaces).find((name) => links.marketplaces[name] === parent)
  if (owned === undefined && existsSync(file)) throw new Error(`${tilde(file)} is a marketplace cmod did not write, so cmod cannot list ${plugin.name} beside it. Move ${tilde(plugin.root)} into a folder with no .claude-plugin/marketplace.json, then run cmod link again.`)
  const marketplaces = await listMarketplaces()
  const name = owned ?? freeName(`${basename(parent).replace(/[^\w.-]+/g, '-')}-linked`, [...Object.keys(links.marketplaces), ...marketplaces.map((marketplace) => marketplace.name)])
  const entry = { name: plugin.name, source: `./${basename(plugin.root)}`, description: plugin.description ?? plugin.name }
  await writeLinkedMarketplace(parent, name, [...(await linkedEntries(parent)).filter((each) => each.name !== plugin.name), entry])
  links.marketplaces[name] = parent
  if (owned === undefined) await excludeFromGit(parent, ['.claude-plugin/marketplace.json'], true)
  if (marketplaces.some((marketplace) => marketplace.name === name)) await run([claudeCode(), 'plugin', 'marketplace', 'update', name])
  else await addMarketplace(parent)
  const id = `${plugin.name}@${name}`
  const everywhere = (await listPlugins(plugin.root)).filter((each) => each.id === id && each.scope !== 'local')
  await changePlugin('install', id, { folder: plugin.root })
  if (everywhere.length > 0) {
    await changePlugin('uninstall', id, 'user')
    for (const turnedOff of links.turnedOff[plugin.name] ?? []) await changePlugin('enable', turnedOff)
  }
  const copiesOf = async () => (await listPlugins(plugin.root)).filter((each) => each.name === plugin.name && each.id !== id)
  let copies = await copiesOf()
  if (copies.length === 0 && (await installPublishedRelease(plugin))) copies = await copiesOf()
  const hasRelease = copies.length > 0
  if (!hasRelease && everywhere.length === 0) await changePlugin('install', id, 'user')
  const published = copies.filter((each) => each.enabled)
  for (const each of published) await changePlugin('disable', each.id, { folder: plugin.root })
  links.turnedOff[plugin.name] = [...new Set([...(links.turnedOff[plugin.name] ?? []), ...published.map((each) => each.id)])]
  const linkedNames = new Set((await linkedEntries(parent)).map((entry) => entry.name))
  for (const provider of (await dependencyNames(plugin.root)).filter((each) => linkedNames.has(each))) await changePlugin('install', `${provider}@${name}`, { folder: plugin.root })
  return { id, isEverywhere: !hasRelease }
}

async function installPublishedRelease(plugin: Plugin): Promise<boolean> {
  const repository = githubOf(plugin.repository)
  if (repository === undefined || (await capture(['git', 'ls-remote', '--exit-code', `https://github.com/${repository}.git`, 'refs/heads/release'])).exitCode !== 0) return false
  await addMarketplace(repository)
  const marketplace = (await listMarketplaces()).find((each) => each.repo === repository)
  if (marketplace === undefined) throw new Error(`Claude Code added ${repository} but claude plugin marketplace list does not show it.`)
  await changePlugin('install', `${plugin.name}@${marketplace.name}`)
  return true
}

export async function unlinkPlugin(plugin: Plugin): Promise<boolean> {
  return changeLinks(async (links) => {
    let isUnlinked = false
    for (const dependent of await linkedDependents(plugin)) isUnlinked = (await unlinkIn(links, dependent)) || isUnlinked
    return (await unlinkIn(links, plugin)) || isUnlinked
  })
}

async function unlinkIn(links: LinksChange, plugin: Plugin): Promise<boolean> {
  const parent = dirname(plugin.root)
  const name = Object.keys(links.marketplaces).find((each) => links.marketplaces[each] === parent)
  const entries = name === undefined ? [] : await linkedEntries(parent)
  const kept = entries.filter((entry) => join(parent, entry.source) !== plugin.root)
  if (name === undefined || kept.length === entries.length) return false
  const linkedId = `${plugin.name}@${name}`
  for (const provider of (await dependencyNames(plugin.root)).filter((each) => entries.some((entry) => entry.name === each))) {
    const id = `${provider}@${name}`
    if ((await listPlugins(plugin.root)).some((each) => each.id === id && each.scope === 'local' && loadsIn(each, plugin.root))) await changePlugin('uninstall', id, { folder: plugin.root })
  }
  const isEverywhere = (await listPlugins(plugin.root)).some((each) => each.id === linkedId && each.scope !== 'local')
  await changePlugin('uninstall', linkedId, isEverywhere ? 'user' : { folder: plugin.root })
  if (kept.length > 0) {
    await writeLinkedMarketplace(parent, name, kept)
    await run([claudeCode(), 'plugin', 'marketplace', 'update', name])
  } else {
    const dependency = `${cmodPluginEntry.name}@${name}`
    if ((await listPlugins()).some((each) => each.id === dependency)) await changePlugin('uninstall', dependency)
    await run([claudeCode(), 'plugin', 'marketplace', 'remove', name], { cwd: parent })
    const file = linkedMarketplaceFile(parent)
    await rm(file, { force: true })
    if ((await readdir(dirname(file))).length === 0) await rmdir(dirname(file))
    await excludeFromGit(parent, ['.claude-plugin/marketplace.json', '.claude/settings.local.json'], false)
    delete links.marketplaces[name]
  }
  const turnedOff = links.turnedOff[plugin.name] ?? []
  await dropLocalOverrides(plugin.root, turnedOff)
  for (const each of await listPlugins(plugin.root)) if (turnedOff.includes(each.id) && !each.enabled) await changePlugin('enable', each.id)
  delete links.turnedOff[plugin.name]
  return true
}

export const releasesMarketplace = 'cmod-releases'

type ReleaseEntry = { readonly name: string; readonly description: string; readonly source: { readonly source: 'url'; readonly url: string; readonly ref: string } }

export async function installRelease(mod: string, version: string): Promise<string> {
  const id = `${mod}@${releasesMarketplace}`
  const { url, description } = await releaseOf(mod)
  const tag = `${mod}--v${version}`
  await requireTag(url, mod, tag)
  const folder = storePath('releases')
  return changeLinks(async (links) => {
    const entries = (await releaseEntries(folder)).filter((entry) => entry.name !== mod)
    await writeReleases(folder, [...entries, { name: mod, description, source: { source: 'url', url, ref: tag } }])
    const isPinned = (await listPlugins()).some((each) => each.id === id)
    if ((await listMarketplaces()).some((marketplace) => marketplace.name === releasesMarketplace)) await run([claudeCode(), 'plugin', 'marketplace', 'update', releasesMarketplace])
    else await addMarketplace(folder)
    await changePlugin(isPinned ? 'update' : 'install', id)
    const others = (await listPlugins()).filter((each) => each.name === mod && each.id !== id && each.enabled)
    for (const each of others) await changePlugin('disable', each.id)
    links.releases[mod] = [...new Set([...(links.releases[mod] ?? []), ...others.map((each) => each.id)])]
    return id
  })
}

export async function removeRelease(mod: string): Promise<void> {
  const folder = storePath('releases')
  await changeLinks(async (links) => {
    const kept = (await releaseEntries(folder)).filter((entry) => entry.name !== mod)
    await changePlugin('uninstall', `${mod}@${releasesMarketplace}`)
    if (kept.length > 0) {
      await writeReleases(folder, kept)
      await run([claudeCode(), 'plugin', 'marketplace', 'update', releasesMarketplace])
    } else {
      const dependency = `${cmodPluginEntry.name}@${releasesMarketplace}`
      if ((await listPlugins()).some((each) => each.id === dependency)) await changePlugin('uninstall', dependency)
      await run([claudeCode(), 'plugin', 'marketplace', 'remove', releasesMarketplace], { cwd: folder })
      await rm(folder, { recursive: true, force: true })
    }
    const installed = new Set((await listPlugins()).map((each) => each.id))
    for (const id of links.releases[mod] ?? []) if (installed.has(id)) await changePlugin('enable', id)
    delete links.releases[mod]
  })
}

const githubPattern = /^(?:github:|(?:git\+)?https?:\/\/github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/

function githubOf(text: string | undefined): string | undefined {
  const match = text === undefined ? null : githubPattern.exec(text)
  return match === null ? undefined : `${match[1]}/${match[2]}`
}

async function releaseOf(mod: string): Promise<{ url: string; description: string }> {
  const copies = (await listPlugins()).filter((each) => each.name === mod)
  const copy = copies.find((each) => each.id !== `${mod}@${releasesMarketplace}`) ?? copies[0]
  if (copy === undefined) throw new Error(`Claude Code holds no plugin named ${mod}, so cmod cannot tell where its releases live. Install it first, then run cmod install ${mod}@<version>.`)
  const manifest = await readJson(join(copy.installPath, '.claude-plugin', 'plugin.json'))
  const repository = isObject(manifest) ? manifest['repository'] : undefined
  const text = isObject(repository) ? repository['url'] : repository
  const match = typeof text === 'string' ? githubPattern.exec(text) : null
  if (match === null) throw new Error(`${mod} names no GitHub repository in its .claude-plugin/plugin.json, so cmod cannot find its release tags. Add "repository": "https://github.com/<owner>/<repo>" to it, publish, then run cmod install ${mod}@<version> again.`)
  return { url: `https://github.com/${match[1]}/${match[2]}.git`, description: isObject(manifest) && typeof manifest['description'] === 'string' ? manifest['description'] : mod }
}

async function requireTag(url: string, mod: string, tag: string): Promise<void> {
  const found = await tagsOf(url, tag)
  if (found.length > 0) return
  const versions = (await tagsOf(url, `${mod}--v*`)).map((each) => each.slice(`${mod}--v`.length)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  throw new Error(`${url} has no tag ${tag}. ${versions.length === 0 ? `It has no ${mod}--v<version> tag.` : `It has the versions ${versions.join(', ')}.`}`)
}

async function tagsOf(url: string, pattern: string): Promise<string[]> {
  const listed = await capture(['git', 'ls-remote', '--tags', url, `refs/tags/${pattern}`])
  if (listed.exitCode !== 0) throw new Error(`git ls-remote --tags ${url} failed: ${listed.stderr.trim() || `exit ${listed.exitCode}`}`)
  return [...new Set(listed.stdout.split('\n').flatMap((line) => (line.includes('refs/tags/') ? [line.slice(line.indexOf('refs/tags/') + 'refs/tags/'.length).replace(/\^\{\}$/, '')] : [])))]
}

async function releaseEntries(folder: string): Promise<ReleaseEntry[]> {
  const manifest = await readJson(linkedMarketplaceFile(folder))
  const plugins: unknown[] = isObject(manifest) && Array.isArray(manifest['plugins']) ? manifest['plugins'] : []
  return plugins.filter((plugin): plugin is ReleaseEntry => isObject(plugin) && typeof plugin['name'] === 'string' && plugin['name'] !== cmodPluginEntry.name)
}

async function writeReleases(folder: string, entries: readonly ReleaseEntry[]): Promise<void> {
  await writeAtomically(linkedMarketplaceFile(folder), `${JSON.stringify({ name: releasesMarketplace, owner: { name: 'cmod install' }, plugins: [...entries, cmodPluginEntry] }, null, 2)}\n`)
}

export async function relinkPluginFolders(): Promise<void> {
  for (const folder of await pluginFolders()) {
    try {
      await linkPlugin(await readPlugin(folder))
      await removePluginFolder(folder)
    } catch (error) {
      process.stderr.write(`cmod kept ${tilde(folder)} in CLAUDE_CODE_PLUGIN_DIRS, because linking it as a marketplace failed: ${messageOf(error)}\n`)
    }
  }
}

function freeName(wanted: string, taken: readonly string[]): string {
  let name = wanted
  for (let suffix = 2; taken.includes(name); suffix += 1) name = `${wanted}-${suffix}`
  return name
}

async function writeLinkedMarketplace(folder: string, name: string, checkouts: readonly LinkedEntry[]): Promise<void> {
  const plugins = checkouts.some((checkout) => checkout.name === cmodPluginEntry.name) ? checkouts : [...checkouts, cmodPluginEntry]
  await writeAtomically(linkedMarketplaceFile(folder), `${JSON.stringify({ name, owner: { name: 'cmod link' }, plugins }, null, 2)}\n`)
}

async function excludeFromGit(folder: string, files: readonly string[], isExcluded: boolean): Promise<void> {
  const git = await capture(['git', '-C', folder, 'rev-parse', '--git-path', 'info/exclude', '--show-prefix'])
  if (git.exitCode !== 0) return
  const [excludes = '', prefix = ''] = git.stdout.split('\n')
  const path = resolve(folder, excludes)
  const lineOf = (file: string) => `/${prefix}${file}`
  const text = (await readText(path)) ?? ''
  const lines = text.split('\n')
  const missing = files.map(lineOf).filter((line) => !lines.includes(line))
  const gone = files.filter((file) => !existsSync(join(folder, file))).map(lineOf)
  if (isExcluded && missing.length > 0) await writeAtomically(path, `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${missing.join('\n')}\n`)
  if (!isExcluded && gone.some((line) => lines.includes(line))) await writeAtomically(path, lines.filter((each) => !gone.includes(each)).join('\n'))
}

export class MissingDependency extends Error {
  readonly fix: string
  constructor(plugin: string, dependency: string) {
    super(`${plugin} depends on ${dependency}, which this computer does not have`)
    this.fix = `Install ${dependency} with cmod install <owner/repo>, then run cmod check again.`
  }
}

async function addStandIn(folder: string, plugin: Plugin, dependency: string): Promise<string> {
  const copy = await installedCopyFromFiles(dependency)
  if (copy === undefined) throw new MissingDependency(plugin.name, dependency)
  const manifest = await readJson(join(copy, '.claude-plugin', 'plugin.json'))
  const { version, types } = isObject(manifest) ? manifest : {}
  if (typeof types === 'string') await cp(join(copy, dirname(types)), join(folder, dirname(types)), { recursive: true, dereference: true })
  await writeAtomically(join(folder, '.claude-plugin', 'plugin.json'), `${JSON.stringify({ name: dependency, version, types })}\n`)
  return folder
}

export async function addClaudeApi(plugin: Plugin): Promise<void> {
  const folder = join(plugin.root, '.claude-plugin', 'types')
  const types = join(folder, 'tsconfig.json')
  if (existsSync(types) && (await readdir(folder, { recursive: true })).every((entry) => existsSync(join(folder, entry)))) return
  await rm(folder, { recursive: true, force: true })
  const scratch = await mkdtemp(join(tmpdir(), 'cmod-claude-'))
  try {
    const cmodPlugin = join(scratch, 'cmod')
    await writeAtomically(join(cmodPlugin, '.claude-plugin', 'plugin.json'), `${JSON.stringify({ name: 'cmod', version: cmodVersion, types: './types/index.d.ts' })}\n`)
    await writeAtomically(join(cmodPlugin, 'types', 'index.d.ts'), cmodTypes)
    const others = (await dependencyNames(plugin.root)).filter((each) => each !== 'cmod')
    const standIns: string[] = []
    for (const each of others) standIns.push(await addStandIn(join(scratch, 'plugins', each), plugin, each))
    const pluginDirs = [...(plugin.name === 'cmod' ? [] : [cmodPlugin]), ...standIns, plugin.root]
    const env = { ...process.env, CLAUDE_CONFIG_DIR: join(scratch, 'config'), CLAUDE_CODE_PLUGIN_DIR_WATCH: '1', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', ANTHROPIC_API_KEY: undefined, ANTHROPIC_AUTH_TOKEN: undefined, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
    const claude = spawn([claudeCode(), ...pluginDirArguments(pluginDirs), '-p', 'ok'], { cwd: plugin.root, env, stdout: 'ignore', stderr: 'ignore' })
    const timeout = setTimeout(() => claude.kill(), claudeApiMs)
    await claude.exited
    clearTimeout(timeout)
    await copyLinkedFiles(folder, scratch)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
  if (!existsSync(types)) throw new Error(`Claude Code wrote no .claude-plugin/types/ when cmod loaded ${plugin.name} with claude --plugin-dir. Run cmod link, start claude once, then run cmod check again.`)
}

async function copyLinkedFiles(folder: string, from: string): Promise<void> {
  if (!existsSync(folder)) return
  const source = await realpath(from)
  for (const entry of await readdir(folder, { recursive: true })) {
    const path = join(folder, entry)
    if (!(await lstat(path)).isSymbolicLink() || !existsSync(path)) continue
    const target = await realpath(path)
    if (!target.startsWith(`${source}/`)) continue
    await rm(path)
    await copyFile(target, path)
  }
}

export async function changePlugin(action: 'install' | 'uninstall' | 'update' | 'enable' | 'disable', id: string, where?: { readonly folder: string; readonly scope?: 'project' | 'local' } | 'user'): Promise<void> {
  const result = await capture([claudeCode(), 'plugin', action, id, ...(where === undefined ? [] : ['--scope', where === 'user' ? 'user' : (where.scope ?? 'local')]), '--json'], where === undefined || where === 'user' ? {} : { cwd: where.folder })
  const lastLine = result.stdout.trim().split('\n').at(-1) ?? ''
  const outcome = lastLine.startsWith('{') ? parse(lastLine, `claude plugin ${action} --json`) : undefined
  if (result.exitCode !== 0 || !isObject(outcome) || outcome['outcome'] !== 'ok') {
    const message = isObject(outcome) && typeof outcome['message'] === 'string' ? outcome['message'] : (result.stderr.trim() || result.stdout.trim())
    throw new Error(`claude plugin ${action} ${id} failed: ${message}`)
  }
}

export async function configurePlugin(id: string, values: Readonly<Record<string, string>>, pluginDirs: readonly string[] = []): Promise<void> {
  if (Object.keys(values).length === 0) return
  const result = await capture([claudeCode(), ...pluginDirArguments(pluginDirs), 'plugin', 'configure', id, '--values-stdin', '--json'], { stdin: { text: JSON.stringify(values) } })
  if (result.exitCode !== 0) throw new Error(`claude plugin configure ${id} failed: ${(result.stderr.trim() || result.stdout.trim()).split('\n').slice(-3).join('\n')}`)
}

const namePath = /^(plugins\[\d+\]\.)?name$/

const anthropicNameWarning = /^Plugin name ".*" reads as one of Anthropic's own\./

async function failsOnlyForItsName(manifest: string): Promise<boolean> {
  const { exitCode, stdout } = await capture([claudeCode(), 'plugin', 'validate', manifest, '--json'])
  const report: unknown = exitCode === 0 ? JSON.parse(stdout) : undefined
  if (!isObject(report)) return false
  const files = [report['manifest'], ...(Array.isArray(report['contents']) ? report['contents'] : [])].filter(isObject)
  const findings = files.flatMap((file) => [...(Array.isArray(file['errors']) ? file['errors'] : []), ...(Array.isArray(file['warnings']) ? file['warnings'] : [])] as unknown[])
  return findings.length > 0 && findings.every((finding) => isObject(finding) && typeof finding['path'] === 'string' && namePath.test(finding['path']) && typeof finding['message'] === 'string' && anthropicNameWarning.test(finding['message']))
}

export class ValidatorUnfinished extends Error {}

// Claude Code stops a validate at its own time or memory limit, which a loaded computer reaches, and answers that it did not finish, not that it refuses the mod.
async function validated(argv: string[]): Promise<Captured> {
  for (let tried = 1; ; tried += 1) {
    const result = await capture(argv)
    if (result.exitCode === 0 || !unfinished.test(result.stdout + result.stderr)) return result
    if (tried === validateTries) throw new ValidatorUnfinished(`claude plugin validate did not finish in ${tried} tries, because Claude Code stops it at its own time or memory limit, which a loaded computer reaches.`)
  }
}

export async function validatePlugin(root: string): Promise<string | undefined> {
  const marketplace = join(root, '.claude-plugin', 'marketplace.json')
  const failures: string[] = []
  for (const manifest of [join(root, '.claude-plugin', 'plugin.json'), ...(existsSync(marketplace) ? [marketplace] : [])]) {
    const { exitCode, stdout, stderr } = await validated([claudeCode(), 'plugin', 'validate', manifest, '--strict'])
    if (exitCode !== 0 && !(await failsOnlyForItsName(manifest))) failures.push(`claude plugin validate ${manifest} --strict exited ${exitCode}:\n${[stdout.trimEnd(), stderr.trimEnd()].filter((text) => text !== '').join('\n')}`)
  }
  return failures.length === 0 ? undefined : failures.join('\n\n')
}

export async function loadRefusal(root: string): Promise<string | undefined> {
  const { exitCode, stdout, stderr } = await validated([claudeCode(), 'plugin', 'validate', root])
  if (exitCode === 0) return undefined
  const lines = stdout.split('\n')
  const block = lines.slice(lines.findIndex((line) => /^✘ Found \d+ errors?:/.test(line)) + 2)
  const end = block.findIndex((line) => line.trim() === '')
  const reasons = (end === -1 ? block : block.slice(0, end)).map((line) => line.trim()).filter((line) => line.startsWith('❯ '))
  return reasons.map((line) => line.slice(2)).join('\n') || stderr.trim() || stdout.trim()
}

export function testPlugin(root: string): Promise<Captured> {
  return capture([claudeCode(), 'plugin', 'test', root])
}

export function startSession(args: readonly string[], pluginDirs: readonly string[] = []): Promise<number> {
  return runAttached([claudeCode(), ...pluginDirArguments(pluginDirs), ...args])
}

export function jsonOf(given: string): JsonValue {
  try {
    return JSON.parse(given) as JsonValue
  } catch (error) {
    if (error instanceof SyntaxError) return given
    throw error
  }
}

export function pairOf(given: string, command: string, flag: string, shape: string): readonly [string, string] {
  const split = given.indexOf('=')
  if (split < 1) throw new Error(`${command} takes ${flag} ${shape}, not ${given}.`)
  return [given.slice(0, split), given.slice(split + 1)]
}

export function givenMetadataOf(given: readonly string[] | undefined, command: string): Metadata | undefined {
  if (given === undefined || given.length === 0) return undefined
  return given.reduce<Metadata>((metadata, each) => {
    const [name, value] = pairOf(each, command, '--metadata', '<name>=<json>')
    return withMetadataEntry(metadata, name, jsonOf(value))
  }, {})
}

export function metadataFilterOf(given: readonly string[] | undefined, command: string): Metadata | undefined {
  if (given === undefined || given.length === 0) return undefined
  return given.reduce<Record<string, JsonValue>>((wanted, each) => {
    const [path, value] = pairOf(each, command, '--metadata', '<name>.<key>=<json>')
    const dot = path.indexOf('.')
    if (dot < 0) return { ...wanted, [path]: jsonOf(value) }
    const name = path.slice(0, dot)
    const entry = wanted[name]
    return { ...wanted, [name]: { ...(isObject(entry) ? entry : {}), [path.slice(dot + 1)]: jsonOf(value) } }
  }, {})
}

async function listAgents(...flags: string[]): Promise<Record<string, unknown>[]> {
  const command = ['agents', '--json', ...flags]
  const { exitCode, stdout, stderr } = await capture([claudeCode(), ...command])
  if (exitCode !== 0 && stderr.includes("'disableAgentView' setting")) return []
  if (exitCode !== 0) throw new Error(`claude ${command.join(' ')} exited ${exitCode}:\n${(stderr.trim() || stdout.trim()).split('\n').slice(-5).join('\n')}`)
  const entries = parse(stdout, `claude ${command.join(' ')}`)
  if (!Array.isArray(entries)) throw new Error(`claude ${command.join(' ')} printed no list. Update Claude Code to 2.1.308 or later.`)
  return entries.filter(isObject)
}

export async function backgroundAgents(): Promise<{ readonly id: string; readonly sessionId: string; readonly status: string }[]> {
  return (await listAgents('--all')).flatMap((entry) => (typeof entry['sessionId'] === 'string' ? [{ id: String(entry['id']), sessionId: entry['sessionId'], status: String(entry['status']) }] : []))
}

export function pluginDirArguments(pluginDirs: readonly string[]): string[] {
  return pluginDirs.flatMap((dir) => ['--plugin-dir', dir])
}

export function optionValues(given: readonly string[] | undefined, userConfig: Readonly<Record<string, unknown>>, plugin: string): Record<string, string> {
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

function parse(text: string, command: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${command} printed text that is not JSON:\n${text.trim().split('\n').slice(0, 5).join('\n')}`, { cause: error })
  }
}

async function dropLocalOverrides(folder: string, ids: readonly string[]): Promise<void> {
  const path = join(folder, '.claude', 'settings.local.json')
  const text = await readText(path)
  if (text === undefined) return
  const edited = ids.reduce((current, id) => applyEdits(current, modify(current, ['enabledPlugins', id], undefined, { formattingOptions: indentation(current) })), text)
  if (edited !== text) await writeAtomically(path, edited)
}
