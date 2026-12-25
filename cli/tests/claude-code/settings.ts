import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { userInfo } from 'node:os'
import { isDeepStrictEqual } from 'node:util'
import { isObject, linkedCheckoutsOf, settingPaths, updatesToTurnOn } from '@cmodjs/core/src/records.js'
import { applyEdits, modify, parse, type FormattingOptions } from 'jsonc-parser'
import { home, readJson, readText, tilde, writeAtomically } from '../../src/files.js'
import { readLinks, storePath, takeLock } from '../../src/store.js'

const pluginFoldersVariable = 'CLAUDE_CODE_PLUGIN_DIRS'

const pluginFolderWatch = 'CLAUDE_CODE_PLUGIN_DIR_WATCH'

const chat = 'Chat'

type KeyBlock = { readonly index: number; readonly bindings: Readonly<Record<string, unknown>> }

export function settingsPath(): string {
  return join(configRoot(), 'settings.json')
}

export function keybindingsPath(): string {
  return join(configRoot(), 'keybindings.json')
}

function realOf(path: string): string {
  if (existsSync(path)) return realpathSync(path)
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true) return realOf(resolve(dirname(path), readlinkSync(path)))
  const folder = dirname(path)
  return folder === path ? path : join(realOf(folder), basename(path))
}

export function isAccountsOwn(path: string): boolean {
  return realOf(path) === realOf(join(userInfo().homedir, '.claude', basename(path)))
}

export function configRoot(): string {
  return process.env['CLAUDE_CONFIG_DIR'] || join(home(), '.claude')
}

export function knownMarketplacesPath(): string {
  return join(process.env['CLAUDE_CODE_PLUGIN_CACHE_DIR'] || join(configRoot(), 'plugins'), 'known_marketplaces.json')
}

export async function updatesToTurnOnFor(marketplace: string | undefined): Promise<string | undefined> {
  const known = await readConfig(knownMarketplacesPath())
  return updatesToTurnOn(marketplace, settingsObject((await readSettings()).text), configObject(known.text, known.path))
}

export async function turnOnUpdates(marketplace: string): Promise<void> {
  const { path, text } = await readSettings()
  const known = await readConfig(knownMarketplacesPath())
  const declared = settingsObject(text)['extraKnownMarketplaces']
  const entry = isObject(declared) ? declared[marketplace] : undefined
  const fetched = configObject(known.text, known.path)[marketplace]
  const source = isObject(entry) && isObject(entry['source']) ? entry['source'] : isObject(fetched) ? fetched['source'] : undefined
  const base = text.trim() === '' ? '{}\n' : text
  const formattingOptions = indentation(base)
  const value = isObject(entry) ? true : { source, autoUpdate: true }
  const key = isObject(entry) ? ['extraKnownMarketplaces', marketplace, 'autoUpdate'] : ['extraKnownMarketplaces', marketplace]
  await writeAtomically(path, applyEdits(base, modify(base, key, value, { formattingOptions })))
}

function statePath(): string {
  return process.env['CLAUDE_CONFIG_DIR'] ? join(configRoot(), '.claude.json') : join(home(), '.claude.json')
}

const keptKeys = ['env', 'apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'gcpAuthRefresh', 'otelHeadersHelper', 'proxyAuthHelper', 'forceLoginMethod', 'forceLoginOrgUUID', 'forceLoginGatewayUrl', 'gatewayInternalNetworks', 'sandbox']

const keptState = ['oauthAccount', 'customApiKeyResponses']

export type KeptSettings = { readonly settings: Record<string, unknown>; readonly state: Record<string, unknown> }

export async function keptSettings(): Promise<KeptSettings> {
  const own = settingsObject((await readSettings()).text)
  const settings: Record<string, unknown> = {}
  for (const key of keptKeys) {
    const value = own[key]
    if (value !== undefined) settings[key] = typeof value === 'string' ? expand(value) : value
  }
  const permissions = own['permissions']
  if (isObject(permissions) && Array.isArray(permissions['deny'])) settings['permissions'] = { deny: permissions['deny'] }
  const { path, text } = await readConfig(statePath())
  const ownState = configObject(text, path)
  return { settings, state: Object.fromEntries(keptState.flatMap((key) => (ownState[key] === undefined ? [] : [[key, ownState[key]]]))) }
}

export async function keepSettings(kept: KeptSettings): Promise<void> {
  if (Object.keys(kept.settings).length > 0) await writeValues(settingsPath(), '{}\n', kept.settings)
  await writeValues(statePath(), `${JSON.stringify({ hasCompletedOnboarding: true }, null, 2)}\n`, kept.state)
}

async function writeValues(link: string, fresh: string, values: Record<string, unknown>): Promise<void> {
  const { path, text } = await readConfig(link)
  if (text.trim() !== '' && Object.keys(values).length === 0) return
  const base = text.trim() === '' ? fresh : text
  const formattingOptions = indentation(base)
  let next = base
  for (const [key, value] of Object.entries(values)) next = applyEdits(next, modify(next, [key], value, { formattingOptions }))
  await writeAtomically(path, next)
}

export type SettingsSource = 'user' | 'project' | 'local'

export type SettingChange = { readonly file: string; readonly key: string; readonly value: unknown }

type ModSettings = Record<string, Record<string, unknown>>

export function settingsFileOf(source: SettingsSource, project: string, key: string): string {
  if (source === 'user') return settingsPath()
  if (source === 'local') return join(project, '.claude', 'settings.local.json')
  return key === 'mcpServers' ? join(project, '.mcp.json') : join(project, '.claude', 'settings.json')
}

export async function changeSettings(mod: string, changes: readonly SettingChange[]): Promise<void> {
  await withSettingsLock(async () => {
    const recordFile = storePath('settings', `${mod}.json`)
    const set = await readModSettings(recordFile)
    const recorded = JSON.stringify(set)
    for (const file of new Set(changes.map((change) => change.file))) {
      const { path, text } = await readConfig(file)
      const current = configObject(text, path)
      const base = text.trim() === '' ? '{}\n' : text
      const formattingOptions = indentation(base)
      let ours: unknown = set[path] ?? {}
      let next = base
      for (const { key, value } of changes.filter((change) => change.file === file)) {
        for (const [at, written] of editsOf(valueAt(current, [key]), [key], value)) {
          next = applyEdits(next, modify(next, at, written, { formattingOptions }))
          ours = withValueAt(ours, at, written)
        }
      }
      if (isObject(ours) && Object.keys(ours).length > 0) set[path] = ours
      else delete set[path]
      if (next !== text) await writeAtomically(path, next)
    }
    if (JSON.stringify(set) === recorded) return
    if (Object.keys(set).length > 0) await writeAtomically(recordFile, `${JSON.stringify(set, null, 2)}\n`)
    else await rm(recordFile, { force: true })
  })
}

export async function restoreSettings(mod: string): Promise<void> {
  await withSettingsLock(async () => {
    const recordFile = storePath('settings', `${mod}.json`)
    for (const [file, values] of Object.entries(await readModSettings(recordFile))) {
      const { path, text } = await readConfig(file)
      if (text.trim() === '') continue
      const formattingOptions = indentation(text)
      let next = text
      for (const at of settingPaths(values)) {
        if (isDeepStrictEqual(valueAt(configObject(next, path), at), valueAt(values, at))) next = withoutValue(next, at, formattingOptions)
      }
      if (next !== text) await writeAtomically(path, next)
    }
    await rm(recordFile, { force: true })
  })
}

function editsOf(current: unknown, path: string[], value: unknown): [string[], unknown][] {
  if (value === null) return current === undefined ? [] : [[path, undefined]]
  if (isObject(value) && isObject(current)) return Object.entries(value).flatMap(([key, each]) => editsOf(valueAt(current, [key]), [...path, key], each))
  return [[path, isObject(value) ? withoutNulls(value) : value]]
}

function withoutNulls(values: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).flatMap(([key, value]) => (value === null ? [] : [[key, isObject(value) ? withoutNulls(value) : value]])))
}

function valueAt(value: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>((each, key) => (isObject(each) && Object.hasOwn(each, key) ? each[key] : undefined), value)
}

function withValueAt(values: unknown, path: readonly string[], value: unknown): unknown {
  const [key, ...rest] = path
  if (key === undefined) return value
  const { [key]: current, ...others } = isObject(values) ? values : {}
  const next = withValueAt(current, rest, value)
  return next === undefined || (rest.length > 0 && isObject(next) && Object.keys(next).length === 0) ? others : { ...others, [key]: next }
}

function withoutValue(text: string, path: string[], formattingOptions: FormattingOptions): string {
  const next = applyEdits(text, modify(text, path, undefined, { formattingOptions }))
  const parent = path.slice(0, -1)
  const left = valueAt(parse(next), parent)
  return parent.length > 0 && isObject(left) && Object.keys(left).length === 0 ? withoutValue(next, parent, formattingOptions) : next
}

async function withSettingsLock(change: () => Promise<void>): Promise<void> {
  const lock = await takeLock(storePath('settings.lock'))
  try {
    await change()
  } finally {
    await lock[Symbol.asyncDispose]()
  }
}

async function readModSettings(path: string): Promise<ModSettings> {
  const value = await readJson(path)
  if (value === undefined) return {}
  if (!isObject(value) || !Object.values(value).every(isObject)) throw new Error(`${path} is not a map of settings files to the values a mod set. Delete it, and cmod stops taking those values out at removal.`)
  return value as ModSettings
}

export async function bindKeys(keys: Readonly<Record<string, string>>): Promise<{ bound: Record<string, string>; kept: string[] }> {
  const bound: Record<string, string> = {}
  const kept: string[] = []
  if (Object.keys(keys).length === 0) return { bound, kept }
  const { path, text } = await readConfig(keybindingsPath())
  const blocks = chatBlocks(text, path)
  const added: Record<string, string> = {}
  for (const [key, command] of Object.entries(keys)) {
    const action = `command:${command}`
    const current = blocks.map((block) => block.bindings[key]).find((value) => value !== undefined)
    if (current !== undefined && current !== action) {
      kept.push(`${tilde(path)} binds ${key} to ${JSON.stringify(current)}, so it stays, and the ${command.replace('--', ' hotkey ')} has no combo. Pick one for it in Settings.`)
      continue
    }
    bound[key] = command
    if (current === undefined) added[key] = action
  }
  if (Object.keys(added).length === 0) return { bound, kept }
  const base = text.trim() === '' ? '{}\n' : text
  const formattingOptions = indentation(base)
  const [first] = blocks
  let next = base
  if (first !== undefined) {
    for (const [key, action] of Object.entries(added)) next = applyEdits(next, modify(next, ['bindings', first.index, 'bindings', key], action, { formattingOptions }))
  } else {
    const existing = configObject(base, path)['bindings']
    const block = { context: chat, bindings: added }
    next = applyEdits(next, Array.isArray(existing) ? modify(next, ['bindings', existing.length], block, { formattingOptions, isArrayInsertion: true }) : modify(next, ['bindings'], [block], { formattingOptions }))
  }
  await writeAtomically(path, next)
  return { bound, kept }
}

export async function modBindings(mod: string, recorded: Readonly<Record<string, string>>): Promise<Record<string, string>> {
  const { path, text } = await readConfig(keybindingsPath())
  const actions = chatBlocks(text, path).flatMap((block) => Object.entries(block.bindings))
  return Object.fromEntries(actions.flatMap(([key, action]) => (typeof action === 'string' && action.startsWith('command:') && (action.startsWith(`command:${mod}--`) || recorded[key] === action.slice('command:'.length)) ? [[key, action.slice('command:'.length)]] : [])))
}

export async function unbindKeys(keys: Readonly<Record<string, string>>): Promise<void> {
  if (Object.keys(keys).length === 0) return
  const { path, text } = await readConfig(keybindingsPath())
  if (text.trim() === '') return
  const formattingOptions = indentation(text)
  let next = text
  for (const block of chatBlocks(text, path).reverse()) {
    const ours = Object.entries(keys).filter(([key, command]) => block.bindings[key] === `command:${command}`).map(([key]) => key)
    if (ours.length === 0) continue
    if (ours.length === Object.keys(block.bindings).length) {
      next = applyEdits(next, modify(next, ['bindings', block.index], undefined, { formattingOptions }))
      continue
    }
    for (const key of ours) next = applyEdits(next, modify(next, ['bindings', block.index, 'bindings', key], undefined, { formattingOptions }))
  }
  if (next !== text) await writeAtomically(path, next)
}

function chatBlocks(text: string, path: string): KeyBlock[] {
  if (text.trim() === '') return []
  const blocks = configObject(text, path)['bindings']
  if (blocks === undefined) return []
  if (!Array.isArray(blocks)) throw new Error(`${path} has "bindings" that are not a list. Fix it, then run the command again.`)
  return blocks.flatMap((block: unknown, index) => (isObject(block) && block['context'] === chat && isObject(block['bindings']) ? [{ index, bindings: block['bindings'] }] : []))
}

export type LinkedEntry = { readonly name: string; readonly source: string; readonly description: string }

export type LinkedPlugin = { readonly id: string; readonly folder: string }

export function linkedMarketplaceFile(folder: string): string {
  return join(folder, '.claude-plugin', 'marketplace.json')
}

export async function linkedEntries(folder: string): Promise<LinkedEntry[]> {
  const manifest = await readJson(linkedMarketplaceFile(folder))
  const plugins: unknown[] = isObject(manifest) && Array.isArray(manifest['plugins']) ? manifest['plugins'] : []
  return plugins.filter((plugin): plugin is LinkedEntry => isObject(plugin) && typeof plugin['name'] === 'string' && typeof plugin['source'] === 'string')
}

export async function linkedPlugins(): Promise<LinkedPlugin[]> {
  const known = await readConfig(knownMarketplacesPath())
  const checkouts = await linkedCheckoutsOf(readText, configObject(known.text, known.path), await readLinks())
  return checkouts.map(({ name, marketplace, folder }) => ({ id: `${name}@${marketplace}`, folder }))
}

export async function linkedFolders(): Promise<string[]> {
  return (await linkedPlugins()).map((plugin) => plugin.folder)
}

export async function isLinked(folder: string): Promise<boolean> {
  return (await linkedFolders()).some((entry) => sameFolder(entry, folder))
}

export async function pluginFolders(): Promise<string[]> {
  const { text } = await readSettings()
  return entriesOf(text).map(expand)
}

export async function removePluginFolder(folder: string): Promise<void> {
  const { path, text } = await readSettings()
  const entries = entriesOf(text)
  const kept = entries.filter((entry) => !sameFolder(expand(entry), folder))
  if (kept.length === entries.length) return
  const formattingOptions = indentation(text)
  const at = ['env', pluginFoldersVariable]
  const next = kept.length > 0 ? applyEdits(text, modify(text, at, kept.join(':'), { formattingOptions })) : withoutValue(withoutValue(text, ['env', pluginFolderWatch], formattingOptions), at, formattingOptions)
  await writeAtomically(path, next)
}

export async function excludeRules(file: string, pattern: string): Promise<boolean> {
  let isAdded = false
  await withSettingsLock(async () => {
    const { path, text } = await readConfig(file)
    const excluded = excludesOf(text, path)
    if (excluded.includes(pattern)) return
    await writeExcludes(path, text, [...excluded, pattern])
    isAdded = true
  })
  return isAdded
}

export async function includeRules(file: string, pattern: string): Promise<void> {
  await withSettingsLock(async () => {
    const { path, text } = await readConfig(file)
    const excluded = excludesOf(text, path)
    if (excluded.includes(pattern)) await writeExcludes(path, text, excluded.filter((each) => each !== pattern))
  })
}

function excludesOf(text: string, path: string): string[] {
  const value = configObject(text, path)['claudeMdExcludes']
  return Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []
}

async function writeExcludes(path: string, text: string, excluded: readonly string[]): Promise<void> {
  const base = text.trim() === '' ? '{}\n' : text
  await mkdir(dirname(path), { recursive: true })
  await writeAtomically(path, applyEdits(base, modify(base, ['claudeMdExcludes'], excluded.length > 0 ? excluded : undefined, { formattingOptions: indentation(base) })))
}

async function readSettings(): Promise<{ path: string; text: string }> {
  return readConfig(settingsPath())
}

async function readConfig(link: string): Promise<{ path: string; text: string }> {
  const path = existsSync(link) ? realpathSync(link) : link
  return { path, text: (await readText(path)) ?? '' }
}

function entriesOf(text: string): string[] {
  const env = settingsObject(text)['env']
  const value = isObject(env) ? env[pluginFoldersVariable] : undefined
  return typeof value === 'string' ? value.split(':').filter((folder) => folder !== '') : []
}

function settingsObject(text: string): Record<string, unknown> {
  return configObject(text, settingsPath())
}

function configObject(text: string, path: string): Record<string, unknown> {
  const value: unknown = text.trim() === '' ? {} : parse(text)
  if (!isObject(value)) throw new Error(`${path} is not a JSON object. Fix it, then run the command again.`)
  return value
}

export function indentation(text: string): { insertSpaces: boolean; tabSize: number; eol: string } {
  const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? '  '
  return { insertSpaces: !indent.startsWith('\t'), tabSize: indent.startsWith('\t') ? 1 : indent.length, eol: text.includes('\r\n') ? '\r\n' : '\n' }
}

function expand(entry: string): string {
  return entry === '~' || entry.startsWith('~/') ? join(home(), entry.slice(1)) : entry
}

function sameFolder(left: string, right: string): boolean {
  const real = (folder: string) => (existsSync(folder) ? realpathSync(folder) : resolve(folder))
  return real(left) === real(right)
}
