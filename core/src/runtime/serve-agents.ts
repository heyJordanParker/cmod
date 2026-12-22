import type { AgentDefinition, Hook, Project, SkillDefinition } from '../agent.js'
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

const projectField: Field = { isValid: (value) => value === null || isPlaced(value), takes: '{ path } as a whole path, or null for every project' }

const definitionFields: Readonly<Record<keyof AgentDefinition, Field>> = {
  name: { isValid: (value) => typeof value === 'string' && /^\S+$/.test(value), takes: 'a name with no spaces' },
  description: { isValid: (value) => typeof value === 'string', takes: 'a string' },
  roles: { isValid: (value) => Array.isArray(value) && value.every((role) => isObject(role) && typeof role['name'] === 'string'), takes: 'a list of the roles roles.list() answers' },
  instructions: { isValid: (value) => typeof value === 'string' || (Array.isArray(value) && value.every(isPlaced)), takes: 'the text, or a list of files, each { path } as a whole path' },
  model: { isValid: isNamed, takes: '{ name } or null' },
  effort: { isValid: isNamed, takes: '{ name } or null' },
  color: { isValid: isNamed, takes: '{ name } or null' },
  tools: toolsField,
  project: projectField,
  settings: { isValid: isObject, takes: 'an object' },
}

const skillFields: Readonly<Record<keyof SkillDefinition, Field>> = {
  name: { isValid: (value) => typeof value === 'string' && /^\S+$/.test(value), takes: 'a name with no spaces' },
  description: { isValid: (value) => typeof value === 'string', takes: 'a string' },
  folder: { isValid: isPlaced, takes: '{ path } as a whole path' },
  project: projectField,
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
  project: projectField,
}

function checked<Item>(noun: string, fields: Readonly<Record<keyof Item & string, Field>>, given: unknown): Item {
  if (!isObject(given)) throw new RpcError(rpcCodes.invalidParams, `${noun[0]?.toUpperCase()}${noun.slice(1)} is defined by an object, { ${Object.keys(fields).join(', ')} }.`)
  const named = typeof given['name'] === 'string' ? `The ${noun.replace(/^an? /, '')} ${given['name']}` : `${noun[0]?.toUpperCase()}${noun.slice(1)}`
  for (const [field, { isValid, takes }] of Object.entries<Field>(fields)) if (!isValid(given[field])) throw new RpcError(rpcCodes.invalidParams, `${named} has ${field} ${field in given ? JSON.stringify(given[field]) : 'left out'}, and ${field} takes ${takes}.`)
  return Object.fromEntries(Object.keys(fields).map((field) => [field, given[field]])) as Item
}

export const definitionOf = (given: unknown): AgentDefinition => checked<AgentDefinition>('an agent', definitionFields, given)

function listed(value: unknown, noun: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new RpcError(rpcCodes.invalidParams, `register takes every ${noun} the mod adds, as one list.`)
  return value
}

function namedOnce(noun: string, items: readonly { readonly name: string; readonly project: Project | null }[]) {
  const places = items.map(({ name, project }) => `${name} in ${project?.path ?? 'every project'}`)
  const twice = places.find((place, at) => places.indexOf(place) !== at)
  if (twice !== undefined) throw new RpcError(rpcCodes.invalidParams, `register names the ${noun} ${twice} twice. Name each once.`)
}

export function serveAgents({ catalog, keep, changed }: { readonly catalog: (project: string) => Catalog | Promise<Catalog>; readonly keep: (registered: Registered) => void; readonly changed: () => void }): Implementation {
  const register = (registered: Registered) => {
    keep(registered)
    changed()
    return null
  }
  return {
    async list(project: string) {
      const { declared: _declared, ...read } = await catalog(project)
      return read
    },
    register(mod: string, agents: unknown) {
      const definitions = listed(agents, 'agent').map(definitionOf)
      namedOnce('agent', definitions)
      return register({ mod, kind: 'agents', items: definitions })
    },
    registerSkills(mod: string, skills: unknown) {
      const checkedSkills = listed(skills, 'Skill').map((skill) => checked<SkillDefinition>('a Skill', skillFields, skill))
      namedOnce('Skill', checkedSkills)
      return register({ mod, kind: 'skills', items: checkedSkills })
    },
    registerHooks: (mod: string, hooks: unknown) => register({ mod, kind: 'hooks', items: listed(hooks, 'hook').map((hook) => checked<Hook>('a hook', hookFields, hook)) }),
    registerInstructions(mod: string, project: unknown, files: unknown) {
      if (!projectField.isValid(project)) throw new RpcError(rpcCodes.invalidParams, `register takes ${projectField.takes}, and then the files.`)
      const paths = listed(files, 'instruction file').map((file) => {
        if (!isPlaced(file)) throw new RpcError(rpcCodes.invalidParams, `register got the file ${JSON.stringify(file)}, and a file is { path } as a whole path.`)
        return { path: (file as { readonly path: string }).path }
      })
      return register({ mod, kind: 'instructions', project: project as Project | null, items: paths })
    },
  }
}
