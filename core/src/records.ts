import type { JsonValue } from './harness.js'
import { HarnessId, SessionId } from './ids.js'
import { checkHotkeys, type HotkeyInit, type Hotkeys } from './hotkeys.js'
import { listed, messageOf } from './utils/text.js'

export type InstallRecord = {
  name: string
  version: string
  root: string
  installedAt: string
  scriptsSha256: string
  uninstall: string | null
  program: string | null
  harness: string | null
  keys: Readonly<Record<string, string>>
  permissions: readonly string[] | null
  grantedOnUpdate: readonly string[]
  installedBy: InstalledBy | null
  uninstallError?: string
}

export type InstalledBy = { readonly session: SessionId | null; readonly pid: number }

export type Steps = {
  install?: string
  uninstall?: string
  program?: string
  harness?: string
  hotkeys?: Hotkeys
  approve?: true
  permissions?: readonly string[]
  agentSettings?: AgentSettingsDeclared
}

export type AgentSettingsDeclared = Readonly<Record<string, { readonly type: (typeof settingTypes)[number]; readonly enum?: readonly string[]; readonly description?: string }>>

const settingTypes = ['string', 'number', 'boolean', 'array', 'object'] as const

const listPermissions = ['network', 'run', 'files', 'config'] as const
const flagPermissions = ['conversation', 'prompt', 'model', 'tasks', 'tools', 'approve'] as const
type ListPermission = (typeof listPermissions)[number]
const permissionNames: readonly string[] = [...listPermissions, ...flagPermissions]
const hostName = /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$/
const programName = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/
const releaseVersion = /^\d+\.\d+\.\d+$/
const settingPath = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9_@-]+)*$/
const listItemHint: Readonly<Record<ListPermission, string>> = {
  network: 'a host alone, such as "api.github.com", or a socket path, such as "/var/run/docker.sock"',
  run: 'a program\'s command, such as "gh"',
  files: 'a path that starts with ~/ or /, such as "~/.zshrc"',
  config: 'a Claude Code setting\'s name, or a key path inside one, such as "cleanupPeriodDays" or "env.ANTHROPIC_BASE_URL"',
}

export type ReadFile = (path: string) => Promise<string | undefined>

export type RunnerEvent =
  | { type: 'progress'; done: number; total: number; label: string }
  | { type: 'log'; text: string }
  | { type: 'needs-consent'; sha256: string; install: string; uninstall: string; hotkeys: string; permissions: readonly string[] }
  | { type: 'done'; name: string; version?: string }
  | { type: 'missing'; name: string }
  | { type: 'retries'; when: 'changed' | 'later' }
  | { type: 'failed'; code: number; message: string }

export const pluginName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

function xdgFolder(env: Record<string, string | undefined>, variable: 'XDG_DATA_HOME' | 'XDG_CACHE_HOME', underHome: string): string {
  const base = env[variable]
  const home = env['HOME']
  if (base) return `${base}/cmod`
  if (!home) throw new Error(`Neither ${variable} nor HOME is set, so cmod has no folder there. Set HOME.`)
  return `${home}/${underHome}/cmod`
}

export function storeFolder(env: Record<string, string | undefined>): string {
  return xdgFolder(env, 'XDG_DATA_HOME', '.local/share')
}

export const agentKeys: ReadonlySet<string> = new Set(['name', 'description', 'roles', 'model', 'effort', 'color', 'tools', 'metadata'])

export const recordsFolder = (store: string): string => `${store}/records`

export function recordPath(store: string, name: string): string {
  return `${store}/records/${checkedName(name)}.json`
}

export function programPath(store: string, program: string, version: string): string {
  return `${store}/bin/${checkedName(program)}/${version}/${program}`
}

export function linkedProgramPath(store: string, program: string, version: string): string {
  return `${programPath(store, program, version)}.linked`
}

export async function programModifiedMs(modifiedMs: (path: string) => Promise<number | undefined>, store: string, record: InstallRecord): Promise<number | undefined> {
  if (record.program === null) return undefined
  const times = await Promise.all([programPath(store, record.program, record.version), linkedProgramPath(store, record.program, record.version)].map(modifiedMs))
  const found = times.filter((time): time is number => time !== undefined)
  return found.length === 0 ? undefined : Math.max(...found)
}

export function isProgramNewer(record: InstallRecord, programModifiedMs: number | undefined): boolean {
  return record.program !== null && (programModifiedMs === undefined || programModifiedMs > Date.parse(record.installedAt))
}

export function heldCmodPath(store: string): string {
  return `${store}/bin/cmod/held`
}

export async function readHeldCmodVersion(read: ReadFile, store: string): Promise<string | undefined> {
  const held = (await read(heldCmodPath(store)))?.split('\n')[0] ?? ''
  return releaseVersion.test(held) ? held : undefined
}

export async function readCmodVersion(files: { read: ReadFile; list: (folder: string) => Promise<readonly string[]>; exists: (path: string) => Promise<boolean> }, store: string): Promise<string | undefined> {
  if (!(await files.exists(`${store}/programs/cmod`))) return undefined
  const held = await readHeldCmodVersion(files.read, store)
  if (held !== undefined && (await files.exists(programPath(store, 'cmod', held)))) return held
  const newestFirst = (await files.list(`${store}/bin/cmod`)).filter((name) => releaseVersion.test(name)).toSorted((one, other) => (isAtLeast(one, other) ? -1 : 1))
  for (const version of newestFirst) if ((await files.exists(programPath(store, 'cmod', version))) || (await files.exists(linkedProgramPath(store, 'cmod', version)))) return version
  return undefined
}

export function dataFolder(store: string, name: string): string {
  return `${store}/data/${checkedName(name)}`
}

export function sessionStatePath(data: string, session: string): string {
  return `${data}/sessions/${session}.json`
}

export function cacheFolder(env: Record<string, string | undefined>, name: string): string {
  return `${xdgFolder(env, 'XDG_CACHE_HOME', '.cache')}/${checkedName(name)}`
}

export function configFolder(env: Record<string, string | undefined>, name: string): string {
  const configRoot = env['CLAUDE_CONFIG_DIR']
  const home = env['HOME']
  if (configRoot) return `${configRoot}/cmods/${checkedName(name)}`
  if (!home) throw new Error(`Neither CLAUDE_CONFIG_DIR nor HOME is set, so ${name} has no config folder. Set HOME.`)
  return `${home}/.claude/cmods/${checkedName(name)}`
}

export function configFolders(env: Record<string, string | undefined>, name: string, root: string): { readonly tier: 'system' | 'project'; readonly folder: string }[] {
  return [
    { tier: 'system', folder: configFolder(env, name) },
    { tier: 'project', folder: projectConfigFolder(root, name) },
  ]
}

export function projectConfigFolder(root: string, name: string): string {
  return `${root}/.claude/cmods/${checkedName(name)}`
}

function checkedName(name: string): string {
  if (!pluginName.test(name) || name.includes('..')) {
    throw new Error(`"${name}" is not a plugin name: use letters, digits, ".", "_", and "-", starting with a letter or digit.`)
  }
  return name
}

export async function readRecord(read: ReadFile, store: string, name: string): Promise<InstallRecord | undefined> {
  const path = recordPath(store, name)
  const text = await read(path)
  if (text === undefined) return undefined
  return parseRecord(text, path)
}

export async function writeRecord(write: (path: string, text: string) => Promise<void>, store: string, record: InstallRecord): Promise<void> {
  await write(recordPath(store, record.name), `${JSON.stringify(record, null, 2)}\n`)
}

export function parseRecord(text: string, path: string): InstallRecord {
  const fix = `Delete ${path} and run cmod setup on the plugin again.`
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new Error(`${path} is not JSON (${messageOf(error)}). ${fix}`)
  }
  if (!isObject(value)) throw new Error(`${path} is not a cmod install record. ${fix}`)
  for (const key of ['name', 'version', 'root', 'installedAt', 'scriptsSha256'] as const) {
    if (typeof value[key] !== 'string') throw new Error(`${path} has no "${key}" text. ${fix}`)
  }
  const uninstall = value['uninstall']
  if (uninstall !== null && typeof uninstall !== 'string') throw new Error(`${path} has an "uninstall" that is neither a path nor null. ${fix}`)
  const program = value['program']
  if (program !== null && typeof program !== 'string') throw new Error(`${path} has a "program" that is neither a command name nor null. ${fix}`)
  const harness = value['harness'] ?? null
  if (harness !== null && typeof harness !== 'string') throw new Error(`${path} has a "harness" that is neither a harness's name nor null. ${fix}`)
  const keys = value['keys'] ?? {}
  if (!isObject(keys) || Object.values(keys).some((command) => typeof command !== 'string')) throw new Error(`${path} has "keys" that are not key bindings. ${fix}`)
  const permissions = value['permissions'] ?? null
  if (permissions !== null && !isTextList(permissions)) throw new Error(`${path} has "permissions" that are not a list of permissions. ${fix}`)
  const grantedOnUpdate = value['grantedOnUpdate'] ?? []
  if (!isTextList(grantedOnUpdate)) throw new Error(`${path} has a "grantedOnUpdate" that is not a list of permissions. ${fix}`)
  const installedBy = value['installedBy'] ?? null
  if (installedBy !== null && !(isObject(installedBy) && (installedBy['session'] === null || typeof installedBy['session'] === 'string') && typeof installedBy['pid'] === 'number')) throw new Error(`${path} has an "installedBy" that names no session and process. ${fix}`)
  const uninstallError = value['uninstallError']
  if (uninstallError !== undefined && typeof uninstallError !== 'string') throw new Error(`${path} has an "uninstallError" that is not text. ${fix}`)
  return {
    ...(uninstallError === undefined ? {} : { uninstallError }),
    name: value['name'] as string,
    version: value['version'] as string,
    root: value['root'] as string,
    installedAt: value['installedAt'] as string,
    scriptsSha256: value['scriptsSha256'] as string,
    uninstall,
    program,
    harness,
    keys: keys as Record<string, string>,
    permissions,
    grantedOnUpdate,
    installedBy: installedBy as InstalledBy | null,
  }
}

export function readSteps(pkg: unknown): Steps | undefined {
  if (pkg === undefined) return undefined
  if (!isObject(pkg)) throw new Error('package.json is not a JSON object.')
  const steps = pkg['cmod']
  if (steps === undefined) return undefined
  if (!isObject(steps)) throw new Error('package.json has a "cmod" key that is not an object. Write "cmod": { "install": "./setup/install.sh", "uninstall": "./setup/uninstall.sh" }.')
  const program = steps['program']
  if (program !== undefined && (typeof program !== 'string' || !pluginName.test(program))) throw new Error('package.json "cmod.program" must be the program\'s command, such as "hello".')
  const harness = steps['harness']
  if (harness !== undefined && (typeof harness !== 'string' || !pluginName.test(harness))) throw new Error('package.json "cmod.harness" must be the name of the harness the mod\'s program adapts, such as "claude-code".')
  if (harness !== undefined && program === undefined) throw new Error('package.json "cmod.harness" names the harness the mod\'s program adapts, so it goes with "cmod.program".')
  const approve = steps['approve']
  if (approve !== undefined && approve !== true) throw new Error(`package.json "cmod.approve" is ${JSON.stringify(approve)}. Write "approve": true, or leave it out.`)
  const permissions = readPermissions(steps)
  return {
    ...readCommand(steps, 'install'),
    ...readCommand(steps, 'uninstall'),
    ...(program === undefined ? {} : { program }),
    ...(harness === undefined ? {} : { harness }),
    ...readHotkeys(steps['hotkeys']),
    ...readAgentSettings(steps['agentSettings']),
    ...(approve === true || permissions.includes('approve') ? { approve: true as const } : {}),
    ...(permissions.length === 0 ? {} : { permissions }),
  }
}

function readPermissions(steps: Record<string, unknown>): string[] {
  const declared = steps['permissions']
  if (declared === undefined) return []
  const at = 'package.json "cmod.permissions"'
  if (!isObject(declared)) throw new Error(`${at} must be an object, such as { "network": ["api.github.com"], "prompt": true }.`)
  const items: string[] = []
  for (const [name, value] of Object.entries(declared)) {
    if (!permissionNames.includes(name)) throw new Error(`${at} names "${name}", which is not a permission. Use ${listed(permissionNames.map((each) => `"${each}"`))}.`)
    if ((flagPermissions as readonly string[]).includes(name)) {
      if (value !== true) throw new Error(`${at} sets "${name}" to ${JSON.stringify(value)}. Write "${name}": true, or leave it out.`)
      items.push(name)
      continue
    }
    if (name === 'run' && value === '*') {
      items.push('run:*')
      continue
    }
    const example = { network: '["api.github.com"]', run: '["gh"], or "*" for any program', files: '["~/.zshrc"]', config: '["cleanupPeriodDays"]' }[name]
    if (!Array.isArray(value) || value.length === 0 || !value.every((each) => typeof each === 'string')) throw new Error(`${at} sets "${name}" to ${JSON.stringify(value)}. Write a list, such as "${name}": ${example}.`)
    for (const each of value) {
      const isPath = /^(~\/|\/)/.test(each) && !each.split('/').includes('..')
      const isValid = { network: hostName.test(each) || isPath, run: programName.test(each), files: isPath, config: settingPath.test(each) }[name]
      if (isValid !== true) throw new Error(`${at} lists "${each}" under "${name}". Write ${listItemHint[name as ListPermission]}.`)
      items.push(`${name}:${each}`)
    }
  }
  return items
}

export const installFix = 'Install it in Plugins.'

export const secretFix = 'Set it in /config, where Claude Code keeps it in your keychain.'

export function settingPaths(values: Readonly<Record<string, unknown>>): string[][] {
  return Object.entries(values).flatMap(([key, value]) => (isObject(value) && Object.keys(value).length > 0 ? settingPaths(value).map((path) => [key, ...path]) : [[key]]))
}

export const pendingStepsMethod = 'cmod:pendingSteps'

export const hookTimesMethod = 'cmod:hookTimes'

export const finishStepsMethod = 'cmod:finishSteps'

export function marketplaceOf(root: string, name: string): string | undefined {
  const installed = /\/cache\/([^/]+)\/([^/]+)\/[^/]+\/?$/.exec(root)
  return installed?.[2] === name ? installed[1] : undefined
}

export function updatesToTurnOn(marketplace: string | undefined, settings: unknown, known: unknown): string | undefined {
  if (marketplace === undefined) return undefined
  const declared = isObject(settings) && isObject(settings['extraKnownMarketplaces']) ? settings['extraKnownMarketplaces'][marketplace] : undefined
  const fetched = isObject(known) ? known[marketplace] : undefined
  const isDecided = [declared, fetched].some((entry) => isObject(entry) && typeof entry['autoUpdate'] === 'boolean')
  const sources = [declared, fetched].flatMap((entry) => (isObject(entry) && isObject(entry['source']) ? [entry['source']] : []))
  const isFolder = sources.some((source) => source['source'] === 'directory')
  return isDecided || isFolder || sources.length === 0 ? undefined : marketplace
}

export function consentPath(store: string): string {
  return `${store}/consent.json`
}

export function pluginsChangedPath(store: string): string {
  return `${store}/plugins-changed`
}

export type PluginsChanged = { readonly command: string; readonly linked: ReadonlyMap<string, number> }

export function parsePluginsChanged(text: string): PluginsChanged {
  const [command = '', ...lines] = text.split('\n')
  const linked = new Map<string, number>()
  for (const line of lines) {
    const mark = /^(\d+) (.+)$/.exec(line)
    if (mark?.[1] !== undefined && mark[2] !== undefined) linked.set(mark[2], Number(mark[1]))
  }
  return { command, linked }
}

export function pluginsChangedText({ command, linked }: PluginsChanged): string {
  return `${[command, ...[...linked].map(([mod, at]) => `${at} ${mod}`)].join('\n')}\n`
}

export function storeChangedPath(store: string): string {
  return `${store}/store-changed`
}

export function buildFailuresPath(store: string): string {
  return `${store}/build-failures.json`
}

export type PluginsOff = { readonly reason: string; readonly off: readonly { readonly name: string; readonly state: string }[] }

export function pluginsOffPath(store: string): string {
  return `${store}/plugins-off.json`
}

export function parsePluginsOff(value: unknown): PluginsOff {
  const off = isObject(value) && Array.isArray(value['off']) ? value['off'].filter((row): row is { readonly name: string; readonly state: string } => isObject(row) && typeof row['name'] === 'string' && typeof row['state'] === 'string') : []
  return { reason: isObject(value) && typeof value['reason'] === 'string' ? value['reason'] : '', off }
}

export function linksPath(store: string): string {
  return `${store}/links.json`
}

export function instanceFolder(store: string, mod: string): string {
  return `${store}/instances/${checkedName(mod)}`
}

export function instancePath(store: string, mod: string, executable: string, session?: string): string {
  return `${instanceFolder(store, mod)}/${executable}${session === undefined ? '' : `@${checkedName(session)}`}.json`
}

export function developmentPath(store: string, session: string): string {
  return `${store}/development/${checkedName(session)}.json`
}

export function developmentProgramPath(store: string, session: string, program: string): string {
  return `${store}/development/${checkedName(session)}/programs/${checkedName(program)}`
}

export function serveSocketPath(store: string): string {
  return `${store}/serve.sock`
}

export function serveAppsPath(store: string): string {
  return `${store}/serve.json`
}

export type ServeApps = { readonly url: string; readonly token: string; readonly api?: string }

export function parseServeApps(value: unknown, path: string): ServeApps | undefined {
  if (value === undefined) return undefined
  if (!isObject(value) || typeof value['url'] !== 'string' || typeof value['token'] !== 'string' || (value['api'] !== undefined && typeof value['api'] !== 'string')) throw new Error(`${path} is not the address and token cmod serve gives its clients. cmod serve writes it again at its start.`)
  return { url: value['url'], token: value['token'], ...(typeof value['api'] === 'string' ? { api: value['api'] } : {}) }
}

export type ProgramInstance = { readonly pid: number; readonly started: string; readonly address?: string; readonly tailnetUrl?: string; readonly provides?: readonly string[] }

export const processTypes = ['Interactive', 'Background'] as const

export type ProcessType = (typeof processTypes)[number]

export const interfaceName = /^[a-z0-9][\w.-]*\/[A-Z]\w*$/

export function serviceFolder(store: string, mod: string): string {
  return `${store}/services/${checkedName(mod)}`
}

export function servicePath(store: string, mod: string, executable: string): string {
  return `${serviceFolder(store, mod)}/${checkedName(executable)}.json`
}

export function serviceLogPath(store: string, mod: string, executable: string): string {
  return `${serviceFolder(store, mod)}/${checkedName(executable)}.log`
}

export type Links = { readonly marketplaces: Readonly<Record<string, string>>; readonly turnedOff: Readonly<Record<string, readonly string[]>> }

export function parseLinks(value: unknown, path: string): Links {
  if (value === undefined) return { marketplaces: {}, turnedOff: {} }
  const isLinks = isObject(value) && isObject(value['marketplaces']) && isObject(value['turnedOff']) && Object.values(value['marketplaces']).every((folder) => typeof folder === 'string') && Object.values(value['turnedOff']).every((ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string'))
  if (!isLinks) throw new Error(`${path} is not a map of the marketplaces cmod link added and the plugins it turned off. Delete it, then run cmod link again for each linked checkout.`)
  return value as Links
}

export function linkedMarketplacesOf(knownMarketplaces: unknown, links: Links): [name: string, folder: string][] {
  return Object.entries(links.marketplaces).filter(([name, folder]) => {
    const known = isObject(knownMarketplaces) ? knownMarketplaces[name] : undefined
    return isObject(known) && isObject(known['source']) && known['source']['source'] === 'directory' && known['source']['path'] === folder
  })
}

export type LinkedCheckout = { readonly name: string; readonly marketplace: string; readonly folder: string }

export async function linkedCheckoutsOf(read: ReadFile, knownMarketplaces: unknown, links: Links): Promise<LinkedCheckout[]> {
  const checkouts: LinkedCheckout[] = []
  for (const [marketplace, folder] of linkedMarketplacesOf(knownMarketplaces, links)) {
    const path = `${folder}/.claude-plugin/marketplace.json`
    const text = await read(path)
    const manifest: unknown = text === undefined ? undefined : parsedJson(text, path)
    const plugins: unknown[] = isObject(manifest) && Array.isArray(manifest['plugins']) ? manifest['plugins'] : []
    for (const plugin of plugins) if (isObject(plugin) && typeof plugin['name'] === 'string' && typeof plugin['source'] === 'string') checkouts.push({ name: plugin['name'], marketplace, folder: `${folder}/${plugin['source'].replace(/^\.\//, '')}` })
  }
  return checkouts
}

function parsedJson(text: string, path: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${messageOf(error)}`)
  }
}

export function hasLinkedMods(knownMarketplaces: unknown, links: Links): boolean {
  return linkedMarketplacesOf(knownMarketplaces, links).length > 0
}

export function widgetsPath(store: string): string {
  return `${store}/widgets.json`
}

export function preferencesPath(store: string): string {
  return `${store}/preferences.json`
}

export function eventsPath(store: string): string {
  return `${store}/events.json`
}

export function devicePath(store: string): string {
  return `${store}/device.json`
}

export type Preferences = { readonly showsInstalledModErrors: boolean; readonly servesTailnet: boolean; readonly servesApi: boolean; readonly roundsBarEnds: boolean; readonly profileServeUntil?: string }

const preferenceKeys = ['showsInstalledModErrors', 'servesTailnet', 'servesApi', 'roundsBarEnds'] as const satisfies readonly (keyof Preferences)[]

export function parsePreferences(value: unknown, path: string): Preferences {
  if (value !== undefined && (!isObject(value) || preferenceKeys.some((key) => value[key] !== undefined && typeof value[key] !== 'boolean'))) throw new Error(`${path} is not a map of cmod's preferences to true or false. Delete it, and cmod uses its defaults.`)
  const saved = isObject(value) ? value : {}
  const until = saved['profileServeUntil']
  return { showsInstalledModErrors: saved['showsInstalledModErrors'] === true, servesTailnet: saved['servesTailnet'] !== false, servesApi: saved['servesApi'] === true, roundsBarEnds: saved['roundsBarEnds'] === true, ...(typeof until === 'string' && !Number.isNaN(Date.parse(until)) ? { profileServeUntil: until } : {}) }
}

export function tailnetFolder(store: string, mod: string): string {
  return `${store}/tailnet/${checkedName(mod)}`
}

export function tailnetPath(store: string, mod: string, executable: string): string {
  return `${tailnetFolder(store, mod)}/${checkedName(executable)}.json`
}

export type TailnetRecord = { readonly port: number | null; readonly url: string | null; readonly reason: string | null }

export function parseTailnetRecord(value: unknown, path: string): TailnetRecord | undefined {
  if (value === undefined) return undefined
  const isRecord = isObject(value) && (value['port'] === null || Number.isInteger(value['port'])) && (value['url'] === null || typeof value['url'] === 'string') && (value['reason'] === null || typeof value['reason'] === 'string')
  if (!isRecord) throw new Error(`${path} is not the tailnet address cmod keeps for a web app. Delete it, and the web app's next start writes it again.`)
  return { port: value['port'] as number | null, url: value['url'] as string | null, reason: value['reason'] as string | null }
}

export type BrowserEnv = { readonly os: string; readonly browser?: string | undefined; readonly sshConnection?: string | undefined; readonly display?: string | undefined; readonly waylandDisplay?: string | undefined }

export type TerminalVariables = { readonly program?: string | undefined; readonly ghostty?: string | undefined; readonly wezterm?: string | undefined; readonly kitty?: string | undefined }

const nerdFontTerminals: readonly string[] = ['herdr', 'ghostty', 'WezTerm']

export function isNerdFontTerminal({ program, ...set }: TerminalVariables): boolean {
  return nerdFontTerminals.includes(program ?? '') || Object.values(set).some((value) => (value ?? '') !== '')
}

export function browserCommand(env: BrowserEnv, href: string): readonly string[] | undefined {
  if (env.browser === 'true') return undefined
  if (env.browser) return ['sh', '-c', '"$0" "$1" >/dev/null 2>&1 &', env.browser, href]
  if (env.sshConnection) return undefined
  if (env.os === 'darwin') return ['open', href]
  return env.display || env.waylandDisplay ? ['xdg-open', href] : undefined
}

export type Contact = { readonly kind: 'github'; readonly repository: string } | { readonly kind: 'email'; readonly address: string }

export type LogLevel = 'error' | 'warning'

export type LogVersions = { readonly mod?: string; readonly core?: string; readonly cmod: string; readonly program?: string; readonly claudeCode?: string }

export type LogEntry = {
  readonly mod: string
  readonly id: string
  readonly level?: LogLevel
  readonly message: string
  readonly details: string
  readonly at: string
  readonly firstAt?: string
  readonly count?: number
  readonly session?: SessionId
  readonly versions?: LogVersions
  readonly contact?: Contact
}

export const loggedFailures = 100

export const logSettleMs = 60_000

export function isLogMidWrite(modifiedAt: number, now: number): boolean {
  return now - modifiedAt < logSettleMs
}

export function logFolder(store: string): string {
  return `${dataFolder(store, 'cmod')}/log`
}

export function isLogEntry(value: unknown): value is LogEntry {
  return isObject(value) && ['mod', 'id', 'message', 'details', 'at'].every((key) => typeof value[key] === 'string')
}

export function parseLog(value: unknown, path: string): LogEntry[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every(isLogEntry)) throw new Error(`${path} is not a list of mod failures. cmod serve sets it aside at its next start.`)
  return value
}

export function logEntriesOf(text: string | undefined): LogEntry[] {
  if (text === undefined) return []
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) return []
    throw error
  }
  return Array.isArray(value) && value.every(isLogEntry) ? value : []
}

export function newestLog(entries: readonly LogEntry[]): LogEntry[] {
  const newest = new Map<string, LogEntry>()
  for (const entry of entries) {
    const key = `${entry.mod}\n${entry.id}`
    if ((newest.get(key)?.at ?? '') < entry.at) newest.set(key, entry)
  }
  return [...newest.values()].toSorted((left, right) => right.at.localeCompare(left.at)).slice(0, loggedFailures)
}

export function countedLog(earlier: readonly LogEntry[], entry: Omit<LogEntry, 'count' | 'firstAt'>): LogEntry[] {
  const isSame = (each: LogEntry) => each.mod === entry.mod && each.id === entry.id
  const same = earlier.find(isSame)
  return [{ ...entry, count: (same?.count ?? 0) + 1, firstAt: same?.firstAt ?? same?.at ?? entry.at }, ...earlier.filter((each) => !isSame(each))].slice(0, loggedFailures)
}

// A program adds an entry again until cmod serve answers, so the same failure comes more than once. A time inside the entry's first and newest times is one it counted.
export function addedLog(earlier: readonly LogEntry[], entry: Omit<LogEntry, 'count' | 'firstAt'>): LogEntry[] {
  const same = earlier.find((each) => each.mod === entry.mod && each.id === entry.id)
  if (same !== undefined && (same.firstAt ?? same.at) <= entry.at && entry.at <= same.at) return [...earlier]
  const [counted, ...rest] = countedLog(earlier, entry)
  if (same === undefined || counted === undefined) return [counted as LogEntry, ...rest]
  const firstAt = [same.firstAt ?? same.at, entry.at].toSorted()[0] as string
  return [same.at > entry.at ? { ...same, count: counted.count ?? 1, firstAt } : { ...counted, firstAt }, ...rest]
}

export function versionsLine({ mod, core, cmod, program, claudeCode }: LogVersions): string {
  return [mod === undefined ? undefined : `mod ${mod}`, core === undefined ? undefined : `@cmodjs/core ${core}`, `cmod ${cmod}`, program === undefined ? undefined : `cmod program ${program}`, claudeCode === undefined ? undefined : `Claude Code ${claudeCode}`].filter((part) => part !== undefined).join(' · ')
}

export function logReport(entry: LogEntry): string {
  const seen = (entry.count ?? 1) > 1 ? `${entry.count} times${entry.session === undefined ? '' : ` in session ${entry.session}`}, first at ${entry.firstAt ?? entry.at}` : undefined
  const footer = [entry.versions === undefined ? undefined : versionsLine(entry.versions), seen].filter((line) => line !== undefined).join('\n')
  return footer === '' ? entry.details : `${entry.details}\n\n${footer}`
}

export function parseConsent(value: unknown, path: string): Record<string, string[]> {
  if (value === undefined) return Object.create(null)
  if (!isObject(value) || !Object.values(value).every(isTextList)) {
    throw new Error(`${path} is not a map of plugin names to what each was approved for. Delete it, and cmod writes it again at each mod's next setup.`)
  }
  return Object.assign(Object.create(null), value) as Record<string, string[]>
}

function readHotkeys(hotkeys: unknown): Steps {
  if (hotkeys === undefined) return {}
  const fix = 'cmod check writes it from the hotkeys defineMod declares, so run cmod check.'
  if (!isObject(hotkeys) || !Object.values(hotkeys).every((each) => isObject(each) && typeof each['title'] === 'string' && (each['default'] === undefined || typeof each['default'] === 'string'))) throw new Error(`package.json "cmod.hotkeys" is not a map of hotkeys to their title and optional default combo. ${fix}`)
  return { hotkeys: checkHotkeys('package.json "cmod"', hotkeys as Record<string, HotkeyInit>) }
}

function readAgentSettings(declared: unknown): Steps {
  if (declared === undefined) return {}
  const example = 'such as "agentSettings": { "history": { "type": "string", "enum": ["linear", "branched"] } }'
  if (!isObject(declared)) throw new Error(`package.json "cmod.agentSettings" must be an object of settings, ${example}.`)
  for (const [key, setting] of Object.entries(declared)) {
    if (agentKeys.has(key)) throw new Error(`package.json "cmod.agentSettings" declares ${key}, which every agent already has. Rename it.`)
    if (!isObject(setting) || !(settingTypes as readonly unknown[]).includes(setting['type'])) throw new Error(`package.json "cmod.agentSettings.${key}" needs a type, one of ${settingTypes.join(', ')}, ${example}.`)
  }
  return { agentSettings: declared as AgentSettingsDeclared }
}

export const coreVersion = '35.3.0'

export const oldestCmodVersion = '20.13.0'

export function hotkeyCommand(mod: string, hotkey: string): string {
  return `${mod}--${hotkey}`
}

export function hotkeyBindings(mod: string, hotkeys: Hotkeys | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(hotkeys ?? {}).flatMap(([name, { default: combo }]) => (combo === undefined ? [] : [[combo, hotkeyCommand(mod, name)]])))
}

export function boundCombos(keybindings: unknown): Map<string, string> {
  const blocks = isObject(keybindings) && Array.isArray(keybindings['bindings']) ? keybindings['bindings'] : []
  const combos = new Map<string, string>()
  for (const block of blocks) {
    if (!isObject(block) || block['context'] !== 'Chat' || !isObject(block['bindings'])) continue
    for (const [combo, action] of Object.entries(block['bindings'])) if (typeof action === 'string' && action.startsWith('command:')) combos.set(action.slice('command:'.length), combo)
  }
  return combos
}

function readCommand(steps: Record<string, unknown>, key: 'install' | 'uninstall'): Steps {
  const command = steps[key]
  if (command === undefined) return {}
  if (typeof command !== 'string' || command.trim() === '') throw new Error(`package.json "cmod.${key}" must be a command, such as "./setup/${key}.sh".`)
  if (/[\n\t]/.test(command)) throw new Error(`package.json "cmod.${key}" holds a line break or a tab. Write one command, such as "./setup/${key}.sh".`)
  const atRoot = scriptPaths(command).find((path) => folderOf(path) === '.')
  if (atRoot !== undefined) throw new Error(`package.json "cmod.${key}" names ${atRoot}, a script at the plugin root. Move it into a folder, such as ./setup/${key}.sh: cmod runs the steps again whenever anything in a script's folder changes.`)
  return { [key]: command }
}

export function bundleOptions(steps: Steps) {
  return {
    format: 'esm' as const,
    target: 'browser' as const,
    external: ['claude-code'],
    define: steps.approve === true ? {} : { 'globalThis.cmodWithoutApprove': 'true' },
    minify: false,
  }
}

export function scriptPaths(command: string): string[] {
  const words = command
    .split(/[\s;&|()<>]+/)
    .map((word) => word.replace(/^['"]|['"]$/g, ''))
    .filter((word) => word.includes('/') && !word.startsWith('-') && !word.startsWith('/') && !word.startsWith('~') && !word.startsWith('$') && !word.includes('=') && !word.split('/').includes('..'))
  return [...new Set(words)]
}

function folderOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'))
}

export async function scriptsSha256(steps: Steps, files: { read: ReadFile; list: (folder: string) => Promise<string[]> }): Promise<string> {
  const folders = new Set<string>()
  for (const key of ['install', 'uninstall'] as const) {
    const command = steps[key]
    if (command === undefined) continue
    const scriptFolders: string[] = []
    for (const path of scriptPaths(command)) {
      if ((await files.read(path)) !== undefined) scriptFolders.push(folderOf(path))
    }
    if (scriptFolders.length === 0) throw new Error(`package.json "cmod.${key}" runs "${command}", which names no script file in the mod, so cmod cannot tell when what it runs changes. Put the commands in a script, such as ./setup/${key}.sh.`)
    for (const folder of scriptFolders) folders.add(folder)
  }
  let text = [
    steps.install ?? '',
    steps.uninstall ?? '',
    steps.program ?? '',
    ...(steps.hotkeys === undefined ? [] : [JSON.stringify(Object.entries(steps.hotkeys).sort())]),
    ...(steps.permissions === undefined ? [] : [JSON.stringify([...steps.permissions].sort())]),
  ].join('\0')
  for (const folder of [...folders].sort()) {
    for (const name of (await files.list(folder)).sort()) {
      const path = `${folder}/${name}`
      const content = await files.read(path)
      if (content === undefined) throw new Error(`${path} links to a folder or to nothing, so cmod cannot tell when it changes. Point the link at a file, or delete it.`)
      text += `\0${path}\0${content}`
    }
  }
  const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(new TextEncoder().encode(text)))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function formatEvent(event: RunnerEvent): string {
  switch (event.type) {
    case 'progress':
      return `progress ${event.done} ${event.total}${event.label === '' ? '' : ` ${event.label}`}`
    case 'log':
      return `log ${event.text}`
    case 'needs-consent':
      return `needs-consent ${[event.sha256, event.install, event.uninstall, event.hotkeys, ...event.permissions].join('\t')}`
    case 'done':
      return event.version === undefined ? `done ${event.name}` : `done ${event.name} ${event.version}`
    case 'missing':
      return `missing ${event.name}`
    case 'failed':
      return `failed ${event.code}\t${event.message.replace(/\s*\n\s*/g, ' ')}`
    case 'retries':
      return `retries ${event.when}`
  }
}

export function parseEvent(line: string): RunnerEvent {
  const progress = /^progress (\d+) (\d+)(?: (.*))?$/.exec(line)
  if (progress !== null) return { type: 'progress', done: Number(progress[1]), total: Number(progress[2]), label: progress[3] ?? '' }
  const consent = /^needs-consent (\S+)\t([^\t]*)\t([^\t]*)(?:\t(.*))?$/.exec(line)
  if (consent !== null) {
    const [hotkeys = '', ...permissions] = (consent[4] ?? '').split('\t')
    return { type: 'needs-consent', sha256: consent[1] as string, install: consent[2] as string, uninstall: consent[3] as string, hotkeys, permissions: permissions.filter((item) => item !== '') }
  }
  const done = /^done (\S+)(?: (\S+))?$/.exec(line)
  if (done !== null) return { type: 'done', name: done[1] as string, ...(done[2] === undefined ? {} : { version: done[2] }) }
  const missing = /^missing (\S+)$/.exec(line)
  if (missing !== null) return { type: 'missing', name: missing[1] as string }
  const failed = /^failed (-?\d+)(?:\t(.*))?$/.exec(line)
  if (failed !== null) return { type: 'failed', code: Number(failed[1]), message: failed[2] ?? '' }
  const retries = /^retries (changed|later)$/.exec(line)
  if (retries !== null) return { type: 'retries', when: retries[1] as 'changed' | 'later' }
  return { type: 'log', text: line.replace(/^log /, '') }
}

export function isAtLeast(version: string, minimum: string): boolean {
  const parts = version.split('.').map(Number)
  const least = minimum.split('.').map(Number)
  for (let index = 0; index < Math.max(parts.length, least.length); index += 1) {
    const difference = (parts[index] ?? 0) - (least[index] ?? 0)
    if (difference !== 0) return difference > 0
  }
  return true
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const claudeCodeHarness = HarnessId.parse('claude-code') as HarnessId & 'claude-code'

export type { JsonValue }

export type Metadata = Readonly<Record<string, JsonValue>>

export type SessionMetadata = {
  readonly harness: HarnessId
  readonly parent?: SessionId
  readonly forkedFrom?: SessionId
  readonly isHeadless: boolean
  readonly metadata: Metadata
  readonly settings?: Metadata
}

const durationUnits: Readonly<Record<string, number>> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }

export function parseDuration(text: string): number {
  const found = /^(\d+)(ms|s|m|h|d)$/.exec(text.trim())
  if (found === null) throw new Error(`${JSON.stringify(text)} is no duration: write a whole number and a unit, such as 30s, 5m, or 24h.`)
  return Number(found[1]) * (durationUnits[found[2] as string] as number)
}

const metadataTag = 'cmod_session_metadata'

export const modNamePattern = /^[a-z][a-z0-9-]*$/

export const metadataLimit = 262_144

export const mailTag = 'cmod-message'

export const mailLinePattern = /^Message \d+(?:(?: from |: ).+)?$/m

export type SessionUpdate = { readonly title?: string; readonly color?: string; readonly model?: string; readonly effort?: string; readonly agentType?: string; readonly metadata?: JsonValue | null; readonly pinned?: boolean; readonly resting?: boolean; readonly repositoryUrl?: string | null; readonly parent?: null; readonly profile?: string }

export type ChosenSettings = Pick<SessionUpdate, 'title' | 'model' | 'effort' | 'agentType'>

export const settingCommands = { color: 'color' } as const

export const chosenSettings = ['title', 'model', 'effort', 'agentType'] as const

export const runningSettings = ['color'] as const

const textSettings = [...chosenSettings, ...Object.keys(settingCommands), 'profile']

export function updateOf(input: unknown): SessionUpdate {
  if (!isObject(input)) throw new Error('update takes { title, color, model, effort, agentType, metadata, pinned, resting, repositoryUrl }.')
  const named = [...textSettings, 'metadata', 'pinned', 'resting', 'repositoryUrl', 'parent']
  const unknown = Object.keys(input).filter((key) => !named.includes(key))
  if (unknown.length > 0) throw new Error(`update takes title, color, model, effort, agentType, metadata, pinned, resting, repositoryUrl, and parent, not ${unknown.join(', ')}.`)
  if (input['parent'] !== undefined && input['parent'] !== null) throw new Error('update takes parent as null, to clear it: a session cannot get a new parent.')
  for (const mark of ['pinned', 'resting']) if (input[mark] !== undefined && typeof input[mark] !== 'boolean') throw new Error(`update takes ${mark} as true or false.`)
  if (input['repositoryUrl'] !== undefined && input['repositoryUrl'] !== null && (typeof input['repositoryUrl'] !== 'string' || input['repositoryUrl'].trim() === '')) throw new Error('update takes repositoryUrl as text, or null to clear a key the folder no longer names.')
  for (const key of textSettings) {
    const value = input[key]
    if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) throw new Error(`update takes ${key} as text.`)
  }
  if (Object.values(input).every((value) => value === undefined)) throw new Error('update needs a change: title, color, model, effort, agentType, metadata, pinned, resting, repositoryUrl, or parent.')
  return input
}

export function chosenOf(update: SessionUpdate): ChosenSettings {
  return Object.fromEntries(chosenSettings.flatMap((key) => (update[key] === undefined ? [] : [[key, update[key]]])))
}

export const settingsRow = 'cmod-settings'

export const cmodPluginName = 'cmod'

export function withMetadataEntry(metadata: Metadata, name: string, value: unknown): Metadata {
  if (!modNamePattern.test(name)) throw new Error(`"${name}" is not a mod name: use lowercase letters, digits, and "-", starting with a letter.`)
  if (value === undefined) throw new Error(`the metadata of ${name} takes a JSON value, or null to remove it.`)
  const others = Object.fromEntries(Object.entries(metadata).filter(([key]) => key !== name))
  const changed: Metadata = value === null ? others : { ...others, [name]: JSON.parse(JSON.stringify(value)) as JsonValue }
  const bytes = new TextEncoder().encode(JSON.stringify(changed)).length
  if (bytes > metadataLimit) throw new Error(`a session's metadata holds at most ${metadataLimit} bytes of JSON, and this change makes it ${bytes} bytes.`)
  return changed
}

export function holdsMetadata(metadata: Metadata, wanted: Metadata): boolean {
  return Object.entries(wanted).every(([name, given]) => {
    const entry = metadata[name]
    if (!isObject(given)) return JSON.stringify(entry) === JSON.stringify(given)
    return isObject(entry) && Object.entries(given).every(([key, value]) => JSON.stringify(entry[key]) === JSON.stringify(value))
  })
}

export function sessionMetadataText(metadata: SessionMetadata): string {
  return `<${metadataTag}>${JSON.stringify(metadata)}</${metadataTag}>`
}

export function sessionMetadataOf(text: string): SessionMetadata | undefined {
  const found = new RegExp(`<${metadataTag}>([\\s\\S]*)</${metadataTag}>`).exec(text)?.[1]
  if (found === undefined) return undefined
  try {
    return sessionMetadataFrom(JSON.parse(found))
  } catch (error) {
    if (error instanceof SyntaxError) return undefined
    throw error
  }
}

export function sessionMetadataFrom(value: unknown): SessionMetadata | undefined {
  if (!isObject(value) || !HarnessId.is(value['harness']) || typeof value['isHeadless'] !== 'boolean') return undefined
  const metadata = isObject(value['metadata']) ? (value['metadata'] as Metadata) : {}
  return { harness: value['harness'], ...(SessionId.is(value['parent']) ? { parent: value['parent'] } : {}), ...(SessionId.is(value['forkedFrom']) ? { forkedFrom: value['forkedFrom'] } : {}), isHeadless: value['isHeadless'], metadata, ...(isObject(value['settings']) ? { settings: value['settings'] as Metadata } : {}) }
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

export const mailIdsIn = (text: string): number[] => [...text.matchAll(new RegExp(`<${mailTag} [^>]*?(?:(?<= )id="|--reply-to )(\\d+)"`, 'g'))].map((match) => Number(match[1]))

export function mailLineOf(text: string): string | undefined {
  const opening = new RegExp(`^<${mailTag} ([^>]*)>`).exec(text)?.[1]
  if (opening === undefined) return undefined
  const attribute = (name: string) => {
    const value = new RegExp(`(?:^| )${name}="([^"]*)"`).exec(opening)?.[1]
    return value?.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
  }
  const from = attribute('from')
  const id = attribute('id') ?? /--reply-to (\d+)$/.exec(attribute('reply') ?? '')?.[1]
  if (id === undefined) return undefined
  const body = text.slice(text.indexOf('>') + 1).replace(new RegExp(`</${mailTag}>\\s*$`), '')
  const posted = boardPostOf(body)
  const subject = subjectOf(posted?.text ?? body)
  const title = attribute('title')
  const sender = posted !== undefined ? `${posted.sender === undefined ? '' : ` from ${posted.sender}`}${posted.channel === undefined ? '' : ` in #${posted.channel}`}` : from === undefined ? '' : ` from ${title === undefined ? from.slice(0, 8) : `${title} (${from.slice(0, 8)})`}`
  return `Message ${id}${sender}${subject === '' ? '' : `: ${subject}`}`
}

function boardEventOf(body: string): unknown {
  const opening = /^\s*<board-event>/.exec(body)?.[0]
  const end = body.lastIndexOf('</board-event>')
  if (opening === undefined || end < opening.length) return undefined
  return JSON.parse(body.slice(opening.length, end))
}

export function boardThreadsOf(body: string): readonly string[] | undefined {
  const event = boardEventOf(body)
  if (!isObject(event)) return undefined
  const items: readonly unknown[] = Array.isArray(event['items']) ? event['items'] : [event['message']]
  return items.flatMap((item) => (isObject(item) && typeof item['thread'] === 'string' ? [item['thread']] : []))
}

export type BoardPost = { readonly sender?: string; readonly channel?: string; readonly text: string }

const personNamed = (person: unknown): string | undefined => {
  if (!isObject(person) || typeof person['name'] !== 'string' || person['id'] === 'board') return undefined
  const handle = person['kind'] === 'agent' && typeof person['handle'] === 'string' ? ` (${person['handle']})` : ''
  return `${person['name']}${handle}`
}

const wordsOf = (type: string) => type.replace(/\./g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()

const labelsText = (payload: Record<string, unknown>): string => {
  const set = isObject(payload['set']) ? Object.entries(payload['set']).map(([key, value]) => `${key}=${String(value)}`) : []
  const unset = isTextList(payload['unset']) ? payload['unset'] : []
  return [set.length === 0 ? '' : `now has ${set.join(', ')}`, unset.length === 0 ? '' : `no longer has ${unset.join(', ')}`].filter((part) => part !== '').join(' and ')
}

export function boardPostOf(body: string): BoardPost | undefined {
  const event = boardEventOf(body)
  if (!isObject(event) || typeof event['type'] !== 'string') return undefined
  const message = isObject(event['message']) ? event['message'] : undefined
  const channel = typeof message?.['channel'] === 'string' ? { channel: message['channel'] } : {}
  const text = typeof message?.['text'] === 'string' ? message['text'] : undefined
  const sender = personNamed(event['type'] === 'message.posted' ? (message?.['author'] ?? event['actor']) : event['actor'])
  const from = sender === undefined ? {} : { sender }
  if (event['type'] === 'message.posted' && text !== undefined) return { ...from, ...channel, text }
  const payload = isObject(event['payload']) ? event['payload'] : {}
  const clause = event['type'] === 'task.ready' ? ' is ready for you' : event['type'] === 'task.assigned' ? ' is assigned to you' : event['type'] === 'labels.changed' && labelsText(payload) !== '' ? ` ${labelsText(payload)}` : undefined
  if (text === undefined) return { ...from, ...channel, text: wordsOf(event['type']) }
  if (clause !== undefined) return { ...from, ...channel, text: `${subjectOf(text, mailSubjectMax - clause.length)}${clause}` }
  return { ...from, ...channel, text: `${wordsOf(event['type'])}: ${subjectOf(text)}` }
}

const mailSubjectMax = 120

export function subjectOf(body: string, max = mailSubjectMax): string {
  const first = body.split('\n').find((line) => line.trim() !== '')?.replace(/^\s*(#+|[-*+>]|\d+\.)\s+/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim() ?? ''
  if (first.length <= max) return first
  const head = first.slice(0, max - 1)
  const space = head.lastIndexOf(' ')
  return `${(first[max - 1] === ' ' || space < 1 ? head : head.slice(0, space)).trimEnd()}…`
}
