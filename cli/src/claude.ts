import { randomUUID } from 'node:crypto'
import { existsSync, readlinkSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { isObject, withMetadataEntry, type JsonValue, type Metadata } from '@cmodjs/core/src/records.js'
import type { TaskData } from '@cmodjs/core/src/session/conversation.js'
import type { TaskStatus } from '@cmodjs/core/src/session/goal/task.js'
import { ifMissing } from '@cmodjs/core/src/utils/paths.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { version as cmodVersion } from '../package.json'
import { home, readJson, readText, tilde, writeAtomically } from './files.js'
import { hasHerdrCore, runInTerminal, stopTerminal, terminalRunning } from './herdr.js'
import { runningEntries, sessionTranscripts } from './history.js'
import { readPlugin, type Plugin } from './plugin.js'
import { capture, run, runAttached, spawn, type Captured } from './process.js'
import { linkedEntries, linkedMarketplaceFile, linkedPlugins, pluginFolders, removePluginFolder, type LinkedEntry } from './settings.js'
import { changeLinks } from './store.js'

export type InstalledPlugin = { id: string; name: string; version: string; scope: string; enabled: boolean; isLinked: boolean; installPath: string; errors: string[]; unsatisfied: string[] }

export type Marketplace = { name: string; source: string; repo?: string; path?: string; installLocation?: string }

export const cmodPluginEntry = {
  name: 'cmod',
  description: 'Claude Mod Manager: runs the uninstall step of each mod Claude Code removes',
  source: { source: 'url', url: 'https://github.com/heyJordanParker/cmod.git', ref: 'release' },
}

const claudeApiMs = 60_000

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

export async function listPlugins(): Promise<InstalledPlugin[]> {
  const entries = parse(await run([claudeCode(), 'plugin', 'list', '--json']), 'claude plugin list --json')
  if (!Array.isArray(entries)) throw new Error('claude plugin list --json printed no list. Update Claude Code to 2.1.289 or later.')
  const linked = new Map((await linkedPlugins()).map((plugin) => [plugin.id, plugin.folder]))
  return Promise.all(
    entries.filter(isObject).map(async (entry) => {
      const id = String(entry['id'])
      const scope = String(entry['scope'])
      const checkout = linked.get(id)
      const installPath = checkout ?? String(entry['installPath'])
      const manifest = await readJson(join(installPath, '.claude-plugin/plugin.json'))
      const errors = Array.isArray(entry['errors']) ? entry['errors'].map(String) : []
      const details = Array.isArray(entry['errorDetails']) ? entry['errorDetails'].filter(isObject) : []
      const unsatisfied = details.filter((detail) => detail['type'] === 'dependency-version-unsatisfied' && typeof detail['dependency'] === 'string').map((detail) => String(detail['dependency']))
      const version = isObject(manifest) && typeof manifest['version'] === 'string' ? manifest['version'] : String(entry['version'])
      return { id, name: id.slice(0, id.lastIndexOf('@')), version, scope, enabled: entry['enabled'] === true, isLinked: scope === 'session' || checkout !== undefined, installPath, errors, unsatisfied }
    }),
  )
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

export async function linkPlugin(plugin: Plugin): Promise<string> {
  const parent = dirname(plugin.root)
  const file = linkedMarketplaceFile(parent)
  return changeLinks(async (links) => {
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
    await changePlugin('install', id)
    const published = (await listPlugins()).filter((each) => each.name === plugin.name && each.id !== id && each.enabled)
    for (const each of published) await changePlugin('disable', each.id)
    links.turnedOff[plugin.name] = [...new Set([...(links.turnedOff[plugin.name] ?? []), ...published.map((each) => each.id)])]
    return id
  })
}

export async function unlinkPlugin(plugin: Plugin): Promise<boolean> {
  const parent = dirname(plugin.root)
  return changeLinks(async (links) => {
    const name = Object.keys(links.marketplaces).find((each) => links.marketplaces[each] === parent)
    const entries = name === undefined ? [] : await linkedEntries(parent)
    const kept = entries.filter((entry) => join(parent, entry.source) !== plugin.root)
    if (name === undefined || kept.length === entries.length) return false
    await changePlugin('uninstall', `${plugin.name}@${name}`)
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
    const installed = new Set((await listPlugins()).map((each) => each.id))
    for (const id of links.turnedOff[plugin.name] ?? []) if (installed.has(id)) await changePlugin('enable', id)
    delete links.turnedOff[plugin.name]
    return true
  })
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

export async function addClaudeApi(plugin: Plugin): Promise<void> {
  const folder = join(plugin.root, '.claude-plugin', 'types')
  const types = join(folder, 'tsconfig.json')
  if (existsSync(types) && (await readdir(folder, { recursive: true })).every((entry) => existsSync(join(folder, entry)))) return
  await rm(folder, { recursive: true, force: true })
  const scratch = await mkdtemp(join(tmpdir(), 'cmod-claude-'))
  try {
    const cmodPlugin = join(scratch, 'cmod')
    await writeAtomically(join(cmodPlugin, '.claude-plugin', 'plugin.json'), `${JSON.stringify({ name: 'cmod', version: cmodVersion })}\n`)
    const pluginDirs = plugin.name === 'cmod' ? [plugin.root] : [cmodPlugin, plugin.root]
    const env = { ...process.env, CLAUDE_CONFIG_DIR: join(scratch, 'config'), CLAUDE_CODE_PLUGIN_DIR_WATCH: '1', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', ANTHROPIC_API_KEY: undefined, ANTHROPIC_AUTH_TOKEN: undefined, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
    const claude = spawn([claudeCode(), ...pluginDirArguments(pluginDirs), '-p', 'ok'], { cwd: plugin.root, env, stdout: 'ignore', stderr: 'ignore' })
    const timeout = setTimeout(() => claude.kill(), claudeApiMs)
    await claude.exited
    clearTimeout(timeout)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
  if (!existsSync(types)) throw new Error(`Claude Code wrote no .claude-plugin/types/ when cmod loaded ${plugin.name} with claude --plugin-dir. Run cmod link, start claude once, then run cmod check again.`)
}

export async function changePlugin(action: 'install' | 'uninstall' | 'update' | 'enable' | 'disable', id: string): Promise<void> {
  const result = await capture([claudeCode(), 'plugin', action, id, '--json'])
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

export async function validatePlugin(root: string): Promise<string | undefined> {
  const marketplace = join(root, '.claude-plugin', 'marketplace.json')
  const failures: string[] = []
  for (const manifest of [join(root, '.claude-plugin', 'plugin.json'), ...(existsSync(marketplace) ? [marketplace] : [])]) {
    const { exitCode, stdout, stderr } = await capture([claudeCode(), 'plugin', 'validate', manifest, '--strict'])
    if (exitCode !== 0) failures.push(`claude plugin validate ${manifest} --strict exited ${exitCode}:\n${[stdout.trimEnd(), stderr.trimEnd()].filter((text) => text !== '').join('\n')}`)
  }
  return failures.length === 0 ? undefined : failures.join('\n\n')
}

export function testPlugin(root: string): Promise<Captured> {
  return capture([claudeCode(), 'plugin', 'test', root])
}

export function startSession(args: readonly string[], pluginDirs: readonly string[] = []): Promise<number> {
  return runAttached([claudeCode(), ...pluginDirArguments(pluginDirs), ...args])
}

export async function startBackground(args: readonly string[], cwd: string): Promise<string> {
  const { exitCode, stdout, stderr } = await capture([claudeCode(), '--bg', ...args], { cwd, env: { ...process.env, CLAUDE_CODE_SESSION_ID: undefined } })
  const printed = `${stdout}${stderr}`.trim()
  if (exitCode !== 0) throw new Error(`claude --bg exited ${exitCode}${printed === '' ? '' : `:\n${printed.split('\n').slice(-5).join('\n')}`}`)
  const short = /backgrounded · (\S+)/.exec(printed)?.[1]
  if (short === undefined) throw new Error(`claude --bg printed no session id:\n${printed}`)
  const found = (await backgroundAgents()).find((agent) => agent.id === short || agent.sessionId.startsWith(short))
  if (found === undefined) throw new Error(`claude agents --json --all lists no background session ${short}.`)
  return found.sessionId
}

export const claudeCodeFields = ['effort', 'compactAt', 'agentType', 'model'] as const

export type ClaudeCodeControls = { readonly [Field in (typeof claudeCodeFields)[number]]?: string }

export function claudeCodeControlsOf(fields: Readonly<Record<string, string>>, command: string): ClaudeCodeControls {
  const refused = Object.keys(fields).find((field) => !(claudeCodeFields as readonly string[]).includes(field))
  if (refused !== undefined) throw new Error(`${command} runs Claude Code, which takes no field ${refused}. It takes ${claudeCodeFields.slice(0, -1).join(', ')}, and ${claudeCodeFields.at(-1)}.`)
  const compactAt = fields['compactAt']
  if (compactAt !== undefined && !/^[1-9]\d*$/.test(compactAt)) throw new Error(`${command} takes --compact-at <tokens>, a whole number of tokens, not ${compactAt}.`)
  return fields
}

export function harnessFieldsOf(argv: readonly string[], known: Readonly<Record<string, unknown>>, command: string): { readonly known: string[]; readonly fields: Readonly<Record<string, string>> } {
  if (argv.find((arg) => !arg.startsWith('-')) !== 'start') return { known: [...argv], fields: {} }
  const kept: string[] = []
  const fields: Record<string, string> = {}
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at] as string
    if (arg === '--') {
      kept.push(...argv.slice(at))
      break
    }
    const [, name, inline] = /^--([a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?:=([\s\S]*))?$/.exec(arg) ?? []
    if (name === undefined || name in known) {
      kept.push(arg)
      continue
    }
    const value = inline ?? argv[at + 1]
    if (value === undefined) throw new Error(`${command} takes --${name} <value>, a field it hands to the harness.`)
    if (inline === undefined) at += 1
    fields[name.replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase())] = value
  }
  return { known: kept, fields }
}

export async function startTask(session: string, { title, prompt, cwd, agentType, model, effort, compactAt, metadata, color, fork }: ClaudeCodeControls & { readonly title: string; readonly prompt: string; readonly cwd: string; readonly metadata?: Metadata; readonly color?: string; readonly fork?: { readonly session: string; readonly from: string } }): Promise<TaskData> {
  const task = { title, ...(fork === undefined ? {} : { forkedFrom: fork.from }), ...(agentType === undefined ? {} : { agentType }), ...(model === undefined ? {} : { model }), openedBy: '', openedAt: new Date().toISOString(), isBackground: true as const }
  const owned = [...(agentType === undefined ? [] : ['--agent', agentType]), ...(model === undefined ? [] : ['--model', model]), ...(effort === undefined ? [] : ['--effort', effort]), '--name', title, '--settings', taskSettings(session, task, metadata, compactAt, color), '--', prompt]
  const parent = await terminalRunning(session)
  if (parent !== undefined || hasHerdrCore()) {
    const id = fork?.session ?? randomUUID()
    await runInTerminal([claudeCode(), ...(fork === undefined ? ['--session-id', id] : ['--resume', fork.session]), ...owned], cwd, parent)
    return { id, ...task }
  }
  const id = await startBackground([...(fork === undefined ? [] : ['--resume', fork.session]), ...owned], cwd)
  return { id, ...task }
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

function taskSettings(parent: string, task: Omit<TaskData, 'id'>, metadata: Metadata | undefined, compactAt?: string, color?: string): string {
  return JSON.stringify({ env: { CMOD_TASK: JSON.stringify({ session: parent, ...task, ...(metadata === undefined ? {} : { metadata }), ...(color === undefined ? {} : { color }) }), ...(compactAt === undefined ? {} : { CLAUDE_CODE_AUTO_COMPACT_WINDOW: compactAt }) } })
}

export async function startFork(source: string, { title, prompt, cwd, at, agentType, model, effort, compactAt, metadata, color }: ClaudeCodeControls & { readonly title: string; readonly prompt: string; readonly cwd: string; readonly at?: string; readonly metadata?: Metadata; readonly color?: string }): Promise<{ readonly id: string; readonly title: string; readonly forkedFrom: string }> {
  const fork = await writeFork(source, cwd, at)
  const task = { title, forkedFrom: source, ...(agentType === undefined ? {} : { agentType }), ...(model === undefined ? {} : { model }), openedBy: '', openedAt: new Date().toISOString(), isBackground: true as const }
  const args = ['--resume', fork, ...(agentType === undefined ? [] : ['--agent', agentType]), ...(model === undefined ? [] : ['--model', model]), ...(effort === undefined ? [] : ['--effort', effort]), '--name', title, ...(metadata === undefined && compactAt === undefined && color === undefined ? [] : ['--settings', taskSettings('', task, metadata, compactAt, color)]), '--', prompt]
  if (!hasHerdrCore()) return { id: await startBackground(args, cwd), title, forkedFrom: source }
  await runInTerminal([claudeCode(), ...args], cwd, undefined)
  return { id: fork, title, forkedFrom: source }
}

export async function stopSession(session: string): Promise<boolean> {
  const record = runningEntries().find((entry) => entry.session === session)
  if (record?.kind !== 'bg') return stopTerminal(session)
  if (record.jobId === undefined) throw new Error(`Claude Code's record of background session ${session} names no jobId, so cmod cannot run claude stop for it.`)
  const { exitCode, stdout, stderr } = await capture([claudeCode(), 'stop', record.jobId])
  if (exitCode !== 0) throw new Error(`claude stop ${record.jobId} exited ${exitCode}: ${`${stdout}${stderr}`.trim()}`)
  return true
}

export async function backgroundAgents(): Promise<{ readonly id: string; readonly sessionId: string; readonly status: string }[]> {
  const entries = parse(await run([claudeCode(), 'agents', '--json', '--all']), 'claude agents --json --all')
  if (!Array.isArray(entries)) throw new Error('claude agents --json --all printed no list. Update Claude Code to 2.1.308 or later.')
  return entries.filter(isObject).flatMap((entry) => (typeof entry['sessionId'] === 'string' ? [{ id: String(entry['id']), sessionId: entry['sessionId'], status: String(entry['status']) }] : []))
}

export async function activeSessions(): Promise<ReadonlySet<string>> {
  const entries = parse(await run([claudeCode(), 'agents', '--json']), 'claude agents --json')
  if (!Array.isArray(entries)) throw new Error('claude agents --json printed no list. Update Claude Code to 2.1.308 or later.')
  return new Set(entries.filter(isObject).flatMap((entry) => (typeof entry['sessionId'] === 'string' ? [entry['sessionId']] : [])))
}

const taskStatuses: ReadonlySet<string> = new Set(['pending', 'running', 'waiting', 'idle', 'completed', 'failed', 'killed'] satisfies TaskStatus[])

export async function withBackgroundStatus(tasks: readonly TaskData[], report: (error: unknown) => void): Promise<TaskData[]> {
  if (!tasks.some((task) => task.isBackground === true)) return [...tasks]
  const agents = await backgroundAgents().catch((error: unknown) => {
    report(error)
    return []
  })
  const statuses = new Map(agents.filter((agent) => taskStatuses.has(agent.status)).map((agent) => [agent.sessionId, agent.status as TaskStatus]))
  return tasks.map((task) => {
    const status = task.isBackground === true ? statuses.get(task.id) : undefined
    return status === undefined ? task : { ...task, status }
  })
}

function pluginDirArguments(pluginDirs: readonly string[]): string[] {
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

type Row = Readonly<Record<string, unknown>> & { readonly type?: unknown; readonly uuid?: unknown; readonly parentUuid?: unknown; readonly isSidechain?: unknown }

const messageTypes = new Set(['user', 'assistant', 'attachment', 'system', 'progress'])

const carriedTypes = new Set(['content-replacement', 'memory-mode', 'relocated'])

export async function writeFork(source: string, project: string, at: string | undefined): Promise<string> {
  const [main] = sessionTranscripts(source, project)
  if (main === undefined) throw new Error(`session ${source} has no transcript yet, so it has nothing to fork.`)
  const rows = (await readFile(main.path, 'utf8')).split('\n').flatMap((line): Row[] => {
    try {
      const row = JSON.parse(line) as unknown
      return typeof row === 'object' && row !== null && !Array.isArray(row) ? [row as Row] : []
    } catch (error) {
      if (error instanceof SyntaxError) return []
      throw error
    }
  })
  const messages = new Map(rows.flatMap((row) => (typeof row.uuid === 'string' && messageTypes.has(String(row.type)) && row.isSidechain !== true ? [[row.uuid, row] as const] : [])))
  const last = at ?? rows.findLast((row) => (row.type === 'user' || row.type === 'assistant') && typeof row.uuid === 'string' && messages.has(row.uuid))?.uuid
  if (typeof last !== 'string' || !messages.has(last)) throw new Error(at === undefined ? `session ${source} holds no message to fork.` : `session ${source} holds no message ${at} to fork from. Its read lists each message's id.`)
  const chain: Row[] = []
  for (let uuid: unknown = last; typeof uuid === 'string' && !chain.some((row) => row.uuid === uuid); uuid = messages.get(uuid)?.parentUuid) {
    const row = messages.get(uuid)
    if (row === undefined) break
    chain.unshift(row)
  }
  const fork = randomUUID()
  let parentUuid: unknown = null
  const lines: unknown[] = []
  for (const row of chain) {
    lines.push({ ...row, sessionId: fork, parentUuid, isSidechain: false, forkedFrom: { sessionId: source, messageUuid: row.uuid } })
    if (row.type !== 'progress') parentUuid = row.uuid
  }
  for (const row of rows) if (carriedTypes.has(String(row.type)) && row['sessionId'] === source) lines.push({ ...row, sessionId: fork })
  await writeFile(join(main.folder, `${fork}.jsonl`), lines.map((line) => `${JSON.stringify(line)}\n`).join(''), { flag: 'wx' })
  return fork
}
