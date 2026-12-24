import { existsSync, realpathSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { applyEdits, modify } from 'jsonc-parser'
import { configFolders, isObject } from '@cmodjs/core/src/records.js'
import { optionsOf, projectOptionsOf, type Options } from '@cmodjs/core/src/options.js'
import { ifMissing } from '@cmodjs/core/src/utils/paths.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { configurePlugin, installedPlugins, type InstalledPlugin } from '../harness-client.js'
import { indexedProjects, openHistory } from '../history.js'
import { isGuarded } from '../repository.js'
import { capture } from '../process.js'
import { indentation, settingsPath } from '../settings.js'
import { manifestOptions } from './install.js'

export const summary = "Print a mod's option values at each level, or set one of yours."

export const help = `Usage: cmod options get <mod> [--project <folder>]... [--json]
       cmod options set <mod> <key> <value>
       cmod options unset <mod> <key>

${summary}

get prints the values of a mod's options in two levels: person, the values you
set in /config, and projects, the values each project's committed
.claude/cmods/<mod>/options.json sets, keyed by the project's git root as
git rev-parse --show-toplevel prints it. A project outside git keeps its own
folder as its key. With no --project, it reads every project cmod's
conversation index holds a session of, except one inside ~/Desktop,
~/Documents, ~/Downloads, ~/Library/Mobile Documents, or /Volumes, which macOS
asks before cmod reads, and lists only the projects whose options.json exists.
Each skipped folder prints on stderr and lands in unread. --project reads the
folders it names, protected or not. A mod's session uses a project's value over
yours, and a value your organization locks over both. --json prints
{ person, projects, unread }.

set sets the option <key> of an installed plugin through Claude Code, as
/config does, such as cmod options set my-mod branch main. A list option takes
its items separated by commas. Settings and the option questions a mod asks at
its first start run it, and the mod reads the new value at its next start.

unset takes your value of the option <key> off, so the mod reads the default its
declaration gives, or a project's or your organization's value, at its next
start, and keeps your other values. A secret option stays where Claude Code
keeps it.`

const actions: readonly string[] = ['get', 'set', 'unset']

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { project: { type: 'string', multiple: true }, json: { type: 'boolean', default: false } } })
  const [action = '', ...rest] = positionals
  if (action === 'get' && rest.length === 1) return printOptions(rest[0] as string, values)
  if (action === 'set' && rest.length === 3 && values.project === undefined && !values.json) return setOption(...(rest as [string, string, string]))
  if (action === 'unset' && rest.length === 2 && values.project === undefined && !values.json) return unsetOption(...(rest as [string, string]))
  if (positionals.length === 1 && !actions.includes(action)) return printOptions(action, values)
  throw new Error(`cmod options takes get <mod>, set <mod> <key> <value>, or unset <mod> <key>.\n\n${help}`)
}

export async function installedPlugin(name: string): Promise<InstalledPlugin> {
  const copies = (await installedPlugins()).filter((plugin) => plugin.name === name || plugin.id === name)
  const installed = copies.find((plugin) => plugin.enabled) ?? copies[0]
  if (installed === undefined) throw new Error(`No installed plugin is named ${name}. cmod list shows the installed plugins.`)
  return installed
}

async function setOption(name: string, key: string, value: string): Promise<number> {
  const installed = await installedPlugin(name)
  const declared = await manifestOptions(installed.installPath)
  if (!Object.hasOwn(declared, key)) throw new Error(`${installed.name} has no option ${key}. Its options are: ${Object.keys(declared).join(', ') || 'none'}.`)
  await configurePlugin(installed.id, installed.installPath, { [key]: value })
  process.stdout.write(`Set ${key} for ${installed.name}.\n`)
  return 0
}

async function unsetOption(name: string, key: string): Promise<number> {
  const installed = await installedPlugin(name)
  const declared = await manifestOptions(installed.installPath)
  if (!Object.hasOwn(declared, key)) throw new Error(`${installed.name} has no option ${key}. Its options are: ${Object.keys(declared).join(', ') || 'none'}.`)
  if (optionsOf(declared)[key]?.type === 'secret') throw new Error(`${key} is a secret option, which Claude Code keeps in the system keychain, so cmod options unset leaves it.`)
  const text = await readFile(settingsPath(), 'utf8').catch(ifMissing(undefined))
  const configured = text === undefined ? undefined : readJsonText(text)
  const given = isObject(configured) && isObject(configured['pluginConfigs']) ? configured['pluginConfigs'][installed.id] : undefined
  if (text !== undefined && isObject(given) && isObject(given['options']) && Object.hasOwn(given['options'], key)) {
    await writeFile(settingsPath(), applyEdits(text, modify(text, ['pluginConfigs', installed.id, 'options', key], undefined, { formattingOptions: indentation(text) })))
  }
  process.stdout.write(`Unset ${key} for ${installed.name}.\n`)
  return 0
}

function readJsonText(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${settingsPath()} is not JSON (${messageOf(error)}). Fix it, then run cmod options again.`)
  }
}

async function personOptionsOf(installed: InstalledPlugin, declared: Options): Promise<Record<string, unknown>> {
  const settings = await readJson(settingsPath())
  const configs = isObject(settings) && isObject(settings['pluginConfigs']) ? settings['pluginConfigs'][installed.id] : undefined
  const given = isObject(configs) ? configs['options'] : undefined
  return isObject(given) ? Object.fromEntries(Object.entries(given).filter(([key]) => declared[key] !== undefined && declared[key].type !== 'secret')) : {}
}

export async function personOptions(installed: InstalledPlugin): Promise<Record<string, unknown>> {
  return personOptionsOf(installed, optionsOf(await manifestOptions(installed.installPath)))
}

async function printOptions(name: string, values: { readonly project?: readonly string[]; readonly json: boolean }): Promise<number> {
  const installed = await installedPlugin(name)
  const declared = optionsOf(await manifestOptions(installed.installPath))
  const person = await personOptionsOf(installed, declared)
  const named = values.project?.map((folder) => resolve(folder))
  const indexed = named === undefined ? indexedProjects(openHistory()) : []
  const roots = named ?? indexed.filter((root) => !isGuarded(root))
  const unread = indexed.filter(isGuarded).map((folder) => ({ folder, reason: protectedReason }))
  for (const { folder, reason } of unread) process.stderr.write(`cmod options get: skipped ${folder}: ${reason}\n`)
  const projects: Record<string, Record<string, unknown>> = {}
  for (const root of roots) {
    if (!existsSync(root) || !hasOptionsAbove(installed.name, realpathSync(root))) continue
    const key = await gitRootOf(root)
    if (Object.hasOwn(projects, key)) continue
    const path = optionsPath(installed.name, key)
    if (path === undefined || !existsSync(path)) continue
    const read = projectOptionsOf(installed.name, declared, await readFile(path, 'utf8'))
    for (const reason of read.ignored) process.stderr.write(`cmod options: ignores part of ${path}: ${path} ${reason}\n`)
    projects[key] = read.values
  }
  process.stdout.write(values.json ? `${JSON.stringify({ person, projects, unread })}\n` : levelLines(person, projects))
  return 0
}

const protectedReason = 'macOS asks before cmod reads this folder. Pass --project <folder> to read it.'

function optionsPath(name: string, root: string): string | undefined {
  const folder = configFolders(process.env, name, root).find(({ tier }) => tier === 'project')?.folder
  return folder === undefined ? undefined : join(folder, 'options.json')
}

function hasOptionsAbove(name: string, folder: string): boolean {
  const path = optionsPath(name, folder)
  if (path !== undefined && existsSync(path)) return true
  return dirname(folder) !== folder && hasOptionsAbove(name, dirname(folder))
}

async function gitRootOf(folder: string): Promise<string> {
  const { exitCode, stdout } = await capture(['git', '-C', folder, 'rev-parse', '--show-toplevel'])
  return exitCode === 0 && stdout.trim() !== '' ? stdout.trim() : folder
}

async function readJson(path: string): Promise<unknown> {
  const text = await readFile(path, 'utf8').catch(ifMissing(undefined))
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${path} is not JSON (${messageOf(error)}). Fix it, then run cmod options again.`)
  }
}

function levelLines(person: Readonly<Record<string, unknown>>, projects: Readonly<Record<string, Readonly<Record<string, unknown>>>>): string {
  const lines = (level: string, given: Readonly<Record<string, unknown>>) => Object.entries(given).map(([key, value]) => `${level}  ${key} = ${JSON.stringify(value)}\n`)
  return [...lines('person', person), ...Object.entries(projects).flatMap(([root, given]) => lines(root, given))].join('')
}
