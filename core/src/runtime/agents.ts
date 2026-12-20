import type { AgentType, FileMatch, Metadata, Role, RolePermissions } from '../mod.js'
import type { JsonValue } from '../session/session.js'

export const defaultRole = 'default'

export type Catalog = { readonly agentTypes: readonly AgentType[]; readonly roles: readonly Role[]; readonly errors: readonly string[] }

export type Resolved = { readonly agentType: AgentType | null; readonly roles: readonly Role[]; readonly settings: Readonly<Record<string, Metadata>> }

export function catalogPatterns(home: string | undefined, root: string | undefined): string[] {
  return basesOf(home, root).flatMap((base) => [`${base}/.agents/roles/*.md`, `${base}/.agents/agents/*/AGENT.md`, `${base}/.agents/agents/*/INSTRUCTIONS.md`])
}

const basesOf = (home: string | undefined, root: string | undefined): string[] => [...new Set([home, root].filter((base): base is string => base !== undefined && base !== ''))]

const isObject = (value: unknown): value is Readonly<Record<string, JsonValue>> => typeof value === 'object' && value !== null && !Array.isArray(value)

const textOf = (value: JsonValue | undefined): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined)

const listOf = (value: JsonValue | undefined): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : [])

function permissionsOf(value: JsonValue | undefined): RolePermissions {
  const given = isObject(value) ? value : {}
  return { deny: listOf(given['deny']), ask: listOf(given['ask']) }
}

export type CatalogFile = Pick<FileMatch, 'path' | 'description' | 'body' | 'data' | 'error'>

const metadataOf = (file: CatalogFile): Metadata => (isObject(file.data['metadata']) ? file.data['metadata'] : {})

export function catalogOf(found: readonly CatalogFile[], home: string | undefined, root: string | undefined): Catalog {
  const errors: string[] = []
  const roleFiles = new Map<string, CatalogFile>()
  const agentFiles = new Map<string, { agent?: CatalogFile; instructions?: CatalogFile }>()
  for (const base of basesOf(home, root)) {
    const here = new Map<string, { agent?: CatalogFile; instructions?: CatalogFile }>()
    for (const match of found) {
      const roleName = new RegExp(`^${escaped(base)}/\\.agents/roles/([^/]+)\\.md$`).exec(match.path)?.[1]
      if (roleName !== undefined) roleFiles.set(roleName, match)
      const agentFile = new RegExp(`^${escaped(base)}/\\.agents/agents/([^/]+)/(AGENT|INSTRUCTIONS)\\.md$`).exec(match.path)
      if (agentFile === null) continue
      const [, name = '', kind] = agentFile
      here.set(name, { ...here.get(name), [kind === 'AGENT' ? 'agent' : 'instructions']: match })
    }
    for (const [name, files] of here) agentFiles.set(name, files)
  }
  const roles = [...roleFiles].flatMap(([name, match]): Role[] => {
    if (match.error !== undefined) {
      errors.push(match.error)
      return []
    }
    return [{ name, description: match.description ?? '', color: textOf(match.data['color']) ?? '', instructions: (match.body ?? '').trim(), permissions: permissionsOf(match.data['permissions']), metadata: metadataOf(match) }]
  })
  const roleNamed = new Map(roles.map((role) => [role.name, role]))
  const agentTypes = [...agentFiles].flatMap(([name, { agent, instructions }]): AgentType[] => {
    if (agent === undefined) return []
    if (agent.error !== undefined) {
      errors.push(agent.error)
      return []
    }
    const listed = agent.data['roles']
    if (listed !== undefined && !Array.isArray(listed)) errors.push(`${agent.path} lists roles as ${JSON.stringify(listed)}, and roles takes a list, such as [orchestrator].`)
    const agentRoles = listOf(listed).flatMap((roleName) => {
      const role = roleNamed.get(roleName)
      if (role === undefined) errors.push(`${agent.path} lists the role ${roleName}, and no .agents/roles/${roleName}.md holds it.`)
      return role === undefined ? [] : [role]
    })
    const model = textOf(agent.data['model'])
    const effort = textOf(agent.data['effort'])
    const color = textOf(agent.data['color'])
    return [{ name, description: agent.description ?? '', roles: agentRoles, instructions: (instructions?.body ?? '').trim(), ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }), ...(color === undefined ? {} : { color }), metadata: metadataOf(agent) }]
  })
  return { agentTypes: agentTypes.sort(byName), roles: roles.sort(byName), errors }
}

const byName = (one: { readonly name: string }, other: { readonly name: string }) => one.name.localeCompare(other.name)

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function merged(base: JsonValue | undefined, over: JsonValue): JsonValue {
  if (!isObject(base) || !isObject(over)) return over
  const result: Record<string, JsonValue> = { ...base }
  for (const [key, value] of Object.entries(over)) result[key] = merged(base[key], value)
  return result
}

export function resolve(catalog: Catalog, agentTypeName: string | undefined): Resolved {
  const agentType = agentTypeName === undefined ? null : (catalog.agentTypes.find((each) => each.name === agentTypeName) ?? null)
  const fallback = catalog.roles.find((role) => role.name === defaultRole)
  const roles = agentType === null ? (fallback === undefined ? [] : [fallback]) : agentType.roles
  const layers = [...(fallback === undefined || roles.includes(fallback) ? [] : [fallback.metadata]), ...roles.map((role) => role.metadata), ...(agentType === null ? [] : [agentType.metadata])]
  const settings: Record<string, JsonValue> = {}
  for (const layer of layers) for (const [system, value] of Object.entries(layer)) settings[system] = merged(settings[system], value)
  return { agentType, roles, settings: Object.fromEntries(Object.entries(settings).map(([system, value]) => [system, isObject(value) ? value : {}])) }
}

export function instructionsOf({ agentType, roles }: Pick<Resolved, 'agentType' | 'roles'>): string {
  return [...roles.map((role) => role.instructions), agentType?.instructions ?? ''].filter((text) => text !== '').join('\n\n')
}

export function permissionsOfRoles(roles: readonly Role[]): RolePermissions {
  return { deny: [...new Set(roles.flatMap((role) => role.permissions.deny))], ask: [...new Set(roles.flatMap((role) => role.permissions.ask))] }
}
