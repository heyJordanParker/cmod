import type { AgentDefinition, AgentName, File, Hook, Project, SkillDefinition } from '../agent.js'
import { isObject } from '../records.js'
import { beforeEvents, processEvents, sessionEvents } from '../session/session.js'
import type { Catalog, Registered } from './agents.js'
import type { Implementation } from './interfaces.js'
import { RpcError, rpcCodes } from './rpc.js'

const isNamed = (value: unknown): boolean => value === null || (isObject(value) && typeof value['name'] === 'string' && value['name'] !== '')

const isPlaced = (value: unknown): boolean => isObject(value) && typeof value['path'] === 'string' && value['path'].startsWith('/')

type Field = { readonly isValid: (value: unknown) => boolean; readonly takes: string }

const isToolList = (value: unknown): boolean => value === null || (Array.isArray(value) && value.every((tool) => isObject(tool) && typeof tool['name'] === 'string' && (tool['pattern'] === null || typeof tool['pattern'] === 'string')))

const toolsField: Field = { isValid: isToolList, takes: 'a list of { name, pattern }, or null for every tool' }

const definitionFields: Readonly<Record<keyof AgentDefinition, Field>> = {
  name: { isValid: (value) => typeof value === 'string' && /^\S+$/.test(value), takes: 'a name with no spaces' },
  description: { isValid: (value) => typeof value === 'string', takes: 'a string' },
  roles: { isValid: (value) => Array.isArray(value) && value.every((role) => isObject(role) && typeof role['name'] === 'string'), takes: 'a list of the roles roles.list() answers' },
  instructions: { isValid: (value) => typeof value === 'string' || (Array.isArray(value) && value.every(isPlaced)), takes: 'the text, or a list of files, each { path } as a whole path' },
  model: { isValid: isNamed, takes: '{ name } or null' },
  effort: { isValid: isNamed, takes: '{ name } or null' },
  color: { isValid: isNamed, takes: '{ name } or null' },
  tools: toolsField,
  settings: { isValid: isObject, takes: 'an object' },
}

const skillFields: Readonly<Record<keyof Required<SkillDefinition>, Field>> = {
  name: { isValid: (value) => typeof value === 'string' && /^\S+$/.test(value), takes: 'a name with no spaces' },
  description: { isValid: (value) => typeof value === 'string', takes: 'a string' },
  folder: { isValid: (value) => value === null || isPlaced(value), takes: '{ path } as a whole path, or null for a Skill the harness holds in no folder' },
  isUserInvocable: { isValid: (value) => value === undefined || typeof value === 'boolean', takes: 'true or false' },
  isAgentInvocable: { isValid: (value) => value === undefined || typeof value === 'boolean', takes: 'true or false' },
}

const hookEvents: ReadonlySet<unknown> = new Set([
  ...Object.keys(sessionEvents).map((name) => `on${name}`),
  ...beforeEvents.map((name) => `before${name}`),
  ...Object.entries(processEvents).flatMap(([name, event]) => [`on${name}`, ...('before' in event ? [`before${name}`] : [])]),
])

const hookFields: Readonly<Record<keyof Hook, Field>> = {
  event: { isValid: (value) => hookEvents.has(value), takes: "a method of sessions.current that hears an event, such as 'beforeToolCall'" },
  tools: toolsField,
  run: { isValid: (value) => isObject(value) && typeof value['line'] === 'string' && value['line'] !== '', takes: '{ line } with the command it runs' },
  definedIn: { isValid: isPlaced, takes: '{ path } as a whole path' },
}

function checked<Item>(noun: string, fields: Readonly<Record<keyof Item & string, Field>>, given: unknown): Item {
  if (!isObject(given)) throw new RpcError(rpcCodes.invalidParams, `${noun[0]?.toUpperCase()}${noun.slice(1)} is defined by an object, { ${Object.keys(fields).join(', ')} }.`)
  const named = typeof given['name'] === 'string' ? `The ${noun.replace(/^an? /, '')} ${given['name']}` : `${noun[0]?.toUpperCase()}${noun.slice(1)}`
  if ('project' in given) throw new RpcError(rpcCodes.invalidParams, `${named} names a project, and it takes none. Register what every project has, and answer beforeList of cmod/Agents with what one project has.`)
  for (const [field, { isValid, takes }] of Object.entries<Field>(fields)) if (!isValid(given[field])) throw new RpcError(rpcCodes.invalidParams, `${named} has ${field} ${field in given ? JSON.stringify(given[field]) : 'left out'}, and ${field} takes ${takes}.`)
  return Object.fromEntries(Object.keys(fields).flatMap((field) => (given[field] === undefined ? [] : [[field, given[field]]]))) as Item
}

export const definitionOf = (given: unknown): AgentDefinition => checked<AgentDefinition>('an agent', definitionFields, given)

function listed(value: unknown, noun: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RpcError(rpcCodes.invalidParams, `register takes every ${noun} the mod adds, as one list.`)
  return value
}

function namedOnce(noun: string, items: readonly { readonly name: string }[]) {
  const names = items.map(({ name }) => name)
  const twice = names.find((name, at) => names.indexOf(name) !== at)
  if (twice !== undefined) throw new RpcError(rpcCodes.invalidParams, `register names the ${noun} ${twice} twice. Name each once.`)
}

const agentsOf = (agents: unknown): readonly AgentDefinition[] => {
  const definitions = listed(agents, 'agent').map(definitionOf)
  namedOnce('agent', definitions)
  return definitions
}

const defaultAgentOf = (agent: unknown): readonly AgentName[] => {
  if (!isNamed(agent)) throw new RpcError(rpcCodes.invalidParams, `defaultAgent takes { name } or null, and one mod answered ${JSON.stringify(agent)}.`)
  return agent === null ? [] : [{ name: (agent as AgentName).name }]
}

const skillsOf = (skills: unknown): readonly SkillDefinition[] => {
  const definitions = listed(skills, 'Skill').map((skill) => checked<SkillDefinition>('a Skill', skillFields, skill))
  namedOnce('Skill', definitions)
  return definitions
}

const hooksOf = (hooks: unknown): readonly Hook[] => listed(hooks, 'hook').map((hook) => checked<Hook>('a hook', hookFields, hook))

const instructionsOf = (files: unknown): readonly File[] =>
  listed(files, 'instruction file').map((file) => {
    if (!isPlaced(file)) throw new RpcError(rpcCodes.invalidParams, `register got the file ${JSON.stringify(file)}, and a file is { path } as a whole path.`)
    return { path: (file as File).path }
  })

function answeredOf(answer: unknown, project: Project): Registered[] {
  if (!isObject(answer) || typeof answer['mod'] !== 'string' || answer['mod'] === '') throw new Error(`A beforeList listener of cmod/Agents answers { mod, agents, defaultAgent, skills, hooks, instructions } with its own mod's name, and one answered ${JSON.stringify(answer)}.`)
  const { mod, agents = [], defaultAgent = null, skills = [], hooks = [], instructions = [] } = answer
  return [
    { mod, project, kind: 'agents', items: agentsOf(agents) },
    { mod, project, kind: 'defaultAgent', items: defaultAgentOf(defaultAgent) },
    { mod, project, kind: 'skills', items: skillsOf(skills) },
    { mod, project, kind: 'hooks', items: hooksOf(hooks) },
    { mod, project, kind: 'instructions', items: instructionsOf(instructions) },
  ]
}

const askAgainMs = 30_000

export const keptAs = (project: string, profile: string | undefined): string => (profile === undefined ? project : `${profile}\n${project}`)

export function registeredOn(registered: readonly Registered[], kept: string, root: string | undefined): readonly Registered[] {
  const answered = new Set(registered.flatMap(({ mod, project }) => (project?.path === kept ? [mod] : [])))
  return registered.flatMap((each) => {
    if (each.project?.path === kept) return [{ ...each, project: root === undefined ? null : { path: root } }]
    return each.project === null && !answered.has(each.mod) ? [each] : []
  })
}

export type AgentsSources = {
  readonly catalog: (project: string, profile?: string) => Catalog | Promise<Catalog>
  readonly keep: (registered: Registered) => boolean
  readonly ask: (project: Project, profile?: string) => Promise<readonly unknown[]>
  readonly changed: () => void
  readonly now: () => number
  readonly report: (error: unknown) => void
}

export function serveAgents({ catalog, keep, ask, changed, now, report }: AgentsSources): { readonly implementation: Implementation; askFor(project: string, profile?: string): Promise<void> } {
  const asking = new Map<string, Promise<void>>()
  let askedAt = new Map<string, number>()
  const askOnce = async (project: string, profile: string | undefined) => {
    const kept = { path: keptAs(project, profile) }
    let isChanged = false
    for (const answer of await ask({ path: project }, profile)) {
      try {
        for (const each of answeredOf(answer, kept)) isChanged = keep(each) || isChanged
      } catch (error) {
        report(error)
      }
    }
    if (isChanged) changed()
  }
  const askFor = (project: string, profile?: string): Promise<void> => {
    if (project === '') return Promise.resolve()
    const asks = askedAt
    const key = keptAs(project, profile)
    const lastAt = asks.get(key)
    if (lastAt !== undefined && now() - lastAt < askAgainMs) return Promise.resolve()
    const asked =
      asking.get(key) ??
      askOnce(project, profile).finally(() => {
        asking.delete(key)
        asks.set(key, now())
      })
    asking.set(key, asked)
    if (lastAt === undefined) return asked
    void asked.catch(report)
    return Promise.resolve()
  }
  const register = (registered: Registered) => {
    askedAt = new Map()
    if (keep(registered)) changed()
    return null
  }
  const implementation: Implementation = {
    async list(project: string, profile?: string) {
      await askFor(project, profile)
      const { declared: _declared, ...read } = await catalog(project, profile)
      return read
    },
    register: (mod: string, agents: unknown) => register({ mod, project: null, kind: 'agents', items: agentsOf(agents) }),
    registerSkills: (mod: string, skills: unknown) => register({ mod, project: null, kind: 'skills', items: skillsOf(skills) }),
    registerHooks: (mod: string, hooks: unknown) => register({ mod, project: null, kind: 'hooks', items: hooksOf(hooks) }),
    registerInstructions: (mod: string, files: unknown) => register({ mod, project: null, kind: 'instructions', items: instructionsOf(files) }),
    changed() {
      askedAt = new Map()
      changed()
      return null
    },
  }
  return { implementation, askFor }
}
