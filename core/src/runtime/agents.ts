import { AgentFile, AgentFolder, type AgentDefinition, type AgentName, type AgentRecord, type File, type Hook, type Listed, type Project, type SkillDefinition, type Tool } from '../agent.js'
import type { AgentSettings, FileMatch, Metadata, Role, RolePermissions } from '../mod.js'
import { agentKeys, cmodPluginName, type AgentSettingsDeclared } from '../records.js'
import type { JsonValue } from '../session/session.js'

export const defaultRole = 'default'

export type DeclaredSettings = { readonly mod: string; readonly settings: AgentSettingsDeclared }

export type Registered = { readonly mod: string; readonly project: Project | null } & (
  | { readonly kind: 'agents'; readonly items: readonly AgentDefinition[] }
  | { readonly kind: 'defaultAgent'; readonly items: readonly AgentName[] }
  | { readonly kind: 'skills'; readonly items: readonly SkillDefinition[] }
  | { readonly kind: 'hooks'; readonly items: readonly Hook[] }
  | { readonly kind: 'instructions'; readonly items: readonly File[] }
)

export type Catalog = { readonly agents: readonly AgentRecord[]; readonly roles: readonly Role[]; readonly skills: readonly Listed<SkillDefinition>[]; readonly hooks: readonly Listed<Hook>[]; readonly instructions: readonly File[]; readonly declared: readonly DeclaredSettings[]; readonly errors: readonly string[] }

export type Resolved = { readonly agent: AgentDefinition | null; readonly roles: readonly Role[]; readonly settings: Readonly<Record<string, Metadata>> }

export type CatalogFile = Pick<FileMatch, 'path' | 'description' | 'body' | 'data' | 'error'>

export type CatalogSources = {
  readonly found: readonly CatalogFile[]
  readonly home?: string
  readonly root?: string
  readonly registered?: readonly Registered[]
  readonly declared?: readonly DeclaredSettings[]
}

type AgentParts = { file?: CatalogFile; agent?: CatalogFile; older?: CatalogFile; instructions: CatalogFile[] }

type Typed = ReadonlyMap<string, { readonly mod: string; readonly setting: AgentSettingsDeclared[string] }>

const inheritedModel = 'inherit'

const typeNames = { string: 'text', number: 'a number', boolean: 'true or false', array: 'a list', object: 'a map' } as const

const oneValueTypes: ReadonlySet<string> = new Set(['string', 'number', 'boolean'])

export function catalogPatterns(home: string | undefined, root: string | undefined): string[] {
  return [...agentsFilesOf(home, root), ...basesOf(home, root).flatMap((base) => [`${base}/.agents/roles/*.md`, ...['*.md', '*/AGENT.md', '*/INSTRUCTIONS.md', '*/instructions/*.md'].map((pattern) => `${base}/.agents/agents/${pattern}`)])]
}

export function agentsFilesOf(home: string | undefined, root: string | undefined): string[] {
  const folders: string[] = []
  for (let at = root ?? ''; at !== ''; at = at.slice(0, at.lastIndexOf('/'))) folders.unshift(at)
  return [...(home === undefined || home === '' ? [] : [`${home}/.agents/AGENTS.md`]), ...folders.map((folder) => `${folder}/AGENTS.md`)]
}

const basesOf = (home: string | undefined, root: string | undefined): string[] => [...new Set([root, home].filter((base): base is string => base !== undefined && base !== ''))]

const isObject = (value: unknown): value is Readonly<Record<string, JsonValue>> => typeof value === 'object' && value !== null && !Array.isArray(value)

const textOf = (value: JsonValue | undefined): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined)

const listOf = (value: JsonValue | undefined): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : [])

const namedOf = (value: JsonValue | undefined): { readonly name: string } | null => {
  const name = textOf(value)
  return name === undefined ? null : { name }
}

function permissionsOf(value: JsonValue | undefined): RolePermissions {
  const given = isObject(value) ? value : {}
  return { deny: listOf(given['deny']), ask: listOf(given['ask']) }
}

export function toolsOf(value: JsonValue | undefined): Tool[] | null {
  const written = typeof value === 'string' ? (value.match(/[^,(]+(?:\([^)]*\))?/g) ?? []) : Array.isArray(value) ? listOf(value) : null
  if (written === null) return null
  return written.flatMap((each) => {
    const [, name, pattern] = /^\s*([^\s(]+)(?:\((.*)\))?\s*$/.exec(each) ?? []
    return name === undefined ? [] : [{ name, pattern: pattern ?? null }]
  })
}

const wrongValue = (path: string, key: string, value: JsonValue, mod: string, takes: string) => `${path} sets ${key} to ${typeof value === 'string' ? value : JSON.stringify(value)}, and ${mod} takes ${takes}.`

function checkFields(data: CatalogFile['data'], path: string, errors: string[]): void {
  for (const key of ['model', 'effort', 'color', 'tools']) {
    const value = data[key]
    if (value === undefined || value === null) continue
    const isList = key === 'tools'
    if (isList ? toolsOf(value) === null : typeof value !== 'string') errors.push(wrongValue(path, key, value, cmodPluginName, typeNames[isList ? 'array' : 'string']))
  }
}

function settingsOf(data: CatalogFile['data'], path: string, typed: Typed, errors: string[]): Record<string, JsonValue> {
  const settings = Object.entries(data).filter(([key]) => !agentKeys.has(key))
  return Object.fromEntries(settings.map(([key, written]) => {
    const declared = typed.get(key)
    if (declared === undefined) return [key, written]
    const { type, enum: allowed } = declared.setting
    const value = type === 'array' && !Array.isArray(written) && written !== null ? [written] : written
    const isTyped = type === 'array' ? Array.isArray(value) : type === 'object' ? isObject(value) : typeof value === type
    const isAllowed = allowed === undefined || [value].flat().every((each) => allowed.includes(each as string))
    if (!isTyped || !isAllowed) errors.push(wrongValue(path, key, written, declared.mod, allowed === undefined ? typeNames[type] : `one of ${allowed.join(', ')}`))
    return [key, value]
  }))
}

function typedSettings(declared: readonly DeclaredSettings[], errors: string[]): Typed {
  const typed = new Map<string, { readonly mod: string; readonly setting: AgentSettingsDeclared[string] }>()
  for (const { mod, settings } of declared) {
    for (const [key, setting] of Object.entries(settings)) {
      const owner = typed.get(key)?.mod
      if (owner === undefined) typed.set(key, { mod, setting })
      else if (owner !== mod) errors.push(`${owner} and ${mod} both declare the agent setting ${key}, so only ${owner} reads it. Rename it in one of their package.json files, under cmod.agentSettings.`)
    }
  }
  return typed
}

const metadataError = (path: string) => `${path} keeps settings under metadata, which no mod reads. Write each one at the top level, such as history: linear.`

function roleOf(name: string, file: CatalogFile, typed: Typed, errors: string[]): Role {
  const { permissions, ...data } = file.data
  checkFields(data, file.path, errors)
  const model = namedOf(data['model'])
  return {
    name,
    description: file.description ?? '',
    color: textOf(data['color']) ?? '',
    instructions: (file.body ?? '').trim(),
    permissions: permissionsOf(permissions),
    model: model?.name === inheritedModel ? null : model,
    effort: namedOf(data['effort']),
    tools: toolsOf(data['tools']),
    settings: settingsOf(data, file.path, typed, errors),
  }
}

export function catalogOf({ found, home, root, registered = [], declared = [] }: CatalogSources): Catalog {
  const errors: string[] = []
  const typed = typedSettings(declared, errors)
  const roles = new Map<string, Role>()
  const agents = new Map<string, AgentRecord>()
  const bases = basesOf(home, root)
  const here = registered.filter(({ project }) => project === null || project.path === root).toSorted((one, other) => Number(one.project === null) - Number(other.project === null))

  for (const base of bases) {
    for (const file of found) {
      const name = nameUnder(`${base}/.agents/roles/`, file.path, /^([^/]+)\.md$/)
      if (name === undefined || roles.has(name)) continue
      if (file.error !== undefined) errors.push(file.error)
      else {
        if (isObject(file.data['metadata'])) errors.push(metadataError(file.path))
        roles.set(name, roleOf(name, file, typed, errors))
      }
    }
  }

  const defaultAgent = here.flatMap((each) => (each.kind === 'defaultAgent' ? each.items : []))[0]?.name
  const add = (agent: Omit<AgentRecord, 'isDefault'>) => {
    if (!agents.has(agent.name)) agents.set(agent.name, { ...joinedWithRoles(agent, roles.get(defaultRole), typed, errors), isDefault: agent.name === defaultAgent })
  }
  for (const base of bases) {
    for (const [name, parts] of agentsUnder(base, found)) {
      const agent = agentOf(base, name, parts, roles, typed, errors)
      if (agent !== undefined) add(agent)
    }
    for (const { mod, project, kind, items } of here) {
      if (kind !== 'agents' || (project?.path ?? home) !== base) continue
      for (const definition of items) add({ ...definition, project, definedBy: { type: 'mod', name: mod } })
    }
  }

  const skills = new Map<string, Listed<SkillDefinition>>()
  for (const each of here) {
    if (each.kind !== 'skills') continue
    for (const skill of each.items) if (!skills.has(skill.name)) skills.set(skill.name, { ...skill, project: each.project })
  }
  const hooks = here.flatMap((each) => (each.kind === 'hooks' ? each.items.map((hook) => ({ ...hook, project: each.project })) : []))
  const written = new Set(found.map((file) => file.path))
  const instructions = new Set([...agentsFilesOf(home, root).filter((path) => written.has(path)), ...here.toReversed().flatMap((each) => (each.kind === 'instructions' ? each.items.map(({ path }) => path) : []))])
  return { agents: [...agents.values()].sort(byName), roles: [...roles.values()].sort(byName), skills: [...skills.values()].sort(byName), hooks, instructions: [...instructions].map((path) => ({ path })), declared, errors }
}

function nameUnder(folder: string, path: string, pattern: RegExp): string | undefined {
  return path.startsWith(folder) ? pattern.exec(path.slice(folder.length))?.[1] : undefined
}

function agentsUnder(base: string, found: readonly CatalogFile[]): Map<string, AgentParts> {
  const agents = new Map<string, AgentParts>()
  const folder = `${base}/.agents/agents/`
  for (const file of found) {
    if (!file.path.startsWith(folder)) continue
    const [, one, name = one, within] = /^(?:([^/]+)\.md|([^/]+)\/(.+))$/.exec(file.path.slice(folder.length)) ?? []
    if (name === undefined) continue
    const parts = agents.get(name) ?? { instructions: [] }
    if (one !== undefined) parts.file = file
    else if (within === 'AGENT.md') parts.agent = file
    else if (within === 'INSTRUCTIONS.md') parts.older = file
    else parts.instructions.push(file)
    agents.set(name, parts)
  }
  return agents
}

function agentOf(base: string, name: string, parts: AgentParts, roles: ReadonlyMap<string, Role>, typed: Typed, errors: string[]): Omit<AgentRecord, 'isDefault'> | undefined {
  const main = parts.agent ?? parts.file
  if (main === undefined) return undefined
  if (parts.agent !== undefined && parts.file !== undefined) errors.push(`${parts.file.path} and ${parts.agent.path} both define the agent ${name}, so only the folder does. Delete one.`)
  const files = parts.agent === undefined ? [main] : [main, ...(parts.older === undefined ? [] : [parts.older]), ...parts.instructions.toSorted((one, other) => one.path.localeCompare(other.path))]
  const broken = files.flatMap((file) => (file.error === undefined ? [] : [file.error]))
  if (broken.length > 0) {
    errors.push(...broken)
    return undefined
  }
  const { data } = main
  const listed = data['roles']
  if (listed !== undefined && !Array.isArray(listed)) errors.push(`${main.path} lists roles as ${JSON.stringify(listed)}, and roles takes a list, such as [orchestrator].`)
  if (isObject(data['metadata'])) errors.push(metadataError(main.path))
  checkFields(data, main.path, errors)
  return {
    name,
    description: main.description ?? '',
    roles: listOf(listed).flatMap((roleName) => {
      const role = roles.get(roleName)
      if (role === undefined) errors.push(`${main.path} lists the role ${roleName}, and no .agents/roles/${roleName}.md holds it.`)
      return role === undefined ? [] : [role]
    }),
    instructions: files.filter((file) => (file.body ?? '').trim() !== '').map(({ path }): File => ({ path })),
    model: namedOf(data['model']),
    effort: namedOf(data['effort']),
    color: namedOf(data['color']),
    tools: toolsOf(data['tools']),
    project: null,
    settings: settingsOf(data, main.path, typed, errors),
    definedBy: parts.agent === undefined ? { type: AgentFile, file: { path: main.path } } : { type: AgentFolder, folder: { path: `${base}/.agents/agents/${name}` } },
  }
}

const byName = (one: { readonly name: string }, other: { readonly name: string }) => one.name.localeCompare(other.name)

function merged(base: JsonValue | undefined, over: JsonValue): JsonValue {
  if (!isObject(base) || !isObject(over)) return over
  const result: Record<string, JsonValue> = { ...base }
  for (const [key, value] of Object.entries(over)) result[key] = merged(base[key], value)
  return result
}

const unique = <Value>(values: readonly Value[]): Value[] => [...new Map(values.map((value) => [JSON.stringify(value), value])).values()]

function joinedValue(values: readonly JsonValue[]): JsonValue {
  const distinct = unique(values)
  if (distinct.length === 1) return distinct[0] as JsonValue
  return distinct.every(isObject) ? joinedMaps(distinct) : unique(distinct.flat())
}

function joinedMaps(maps: readonly Readonly<Record<string, JsonValue>>[]): Record<string, JsonValue> {
  const keys = unique(maps.flatMap((map) => Object.keys(map)))
  return Object.fromEntries(keys.map((key) => [key, joinedValue(maps.flatMap((map) => (map[key] === undefined ? [] : [map[key]])))]))
}

type RoleValues = readonly (readonly [role: string, value: JsonValue])[]

function laterValue(agent: string, key: string, set: RoleValues, errors: string[]): JsonValue | undefined {
  const [winner, value] = set.at(-1) ?? []
  const other = set.findLast(([, each]) => JSON.stringify(each) !== JSON.stringify(value))
  if (other !== undefined) errors.push(`The roles ${other[0]} and ${winner} both set ${key}, so the agent ${agent} runs with ${winner}'s. Set ${key} in its own file.`)
  return value
}

function joinedWithRoles<Definition extends Omit<AgentDefinition, 'instructions'>>(agent: Definition, fallback: Role | undefined, typed: Typed, errors: string[]): Definition {
  const layers = [...(fallback === undefined || agent.roles.some((role) => role.name === fallback.name) ? [] : [fallback]), ...agent.roles]
  const setBy = (valueOf: (role: Role) => JsonValue | undefined): RoleValues => layers.flatMap((role) => {
    const value = valueOf(role)
    return value === undefined ? [] : [[role.name, value] as const]
  })
  const named = (key: 'model' | 'effort') => agent[key] ?? namedOf(laterValue(agent.name, key, setBy((role) => role[key]?.name), errors))
  const own = agent.settings as Metadata
  const keys = unique([...layers.flatMap((role) => Object.keys(role.settings)), ...Object.keys(own)])
  const settings = keys.map((key) => {
    const mine = own[key]
    const set = setBy((role) => (role.settings as Metadata)[key])
    if (oneValueTypes.has(typed.get(key)?.setting.type ?? '')) return [key, mine === undefined ? laterValue(agent.name, key, set, errors) : mine]
    const theirs = set.length === 0 ? undefined : joinedValue(set.map(([, value]) => value))
    return [key, mine === undefined ? theirs : merged(theirs, mine)]
  })
  const model = named('model')
  const tools = layers.flatMap((role) => role.tools ?? [])
  return {
    ...agent,
    description: agent.description || (layers.findLast((role) => role.description !== '')?.description ?? ''),
    color: agent.color ?? namedOf(layers.findLast((role) => role.color !== '')?.color),
    model: model?.name === inheritedModel ? null : model,
    effort: named('effort'),
    tools: agent.tools ?? (layers.some((role) => role.tools) ? unique(tools) : null),
    settings: Object.fromEntries(settings),
  }
}

function settingsByMod(written: AgentSettings, declared: readonly DeclaredSettings[]): Record<string, Metadata> {
  const settings: Record<string, Record<string, JsonValue>> = {}
  const given = written as Metadata
  for (const [key, { mod }] of typedSettings(declared, [])) {
    if (given[key] !== undefined) settings[mod] = { ...settings[mod], [key]: given[key] }
  }
  return settings
}

export function resolve(catalog: Catalog, agentName: string | undefined, defined?: AgentDefinition): Resolved {
  const fallback = catalog.roles.find((role) => role.name === defaultRole)
  const agent = defined === undefined ? (catalog.agents.find((each) => each.name === agentName) ?? null) : joinedWithRoles(defined, fallback, typedSettings(catalog.declared, []), [])
  const roles = agent?.roles ?? (fallback === undefined ? [] : [fallback])
  return { agent, roles, settings: settingsByMod(agent?.settings ?? fallback?.settings ?? {}, catalog.declared) }
}

export function instructionsOf(roles: readonly Role[], own: string): string {
  return [...roles.map((role) => role.instructions), own.trim()].filter((text) => text !== '').join('\n\n')
}

export function permissionsOfRoles(roles: readonly Role[]): RolePermissions {
  return { deny: [...new Set(roles.flatMap((role) => role.permissions.deny))], ask: [...new Set(roles.flatMap((role) => role.permissions.ask))] }
}
