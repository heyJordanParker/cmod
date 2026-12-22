import type { AgentDefinition } from '../agent.js'
import { isObject } from '../records.js'
import type { Catalog } from './agents.js'
import type { Implementation } from './interfaces.js'
import { RpcError, rpcCodes } from './rpc.js'

const isNamed = (value: unknown): boolean => value === null || (isObject(value) && typeof value['name'] === 'string' && value['name'] !== '')

const isPlaced = (value: unknown): boolean => isObject(value) && typeof value['path'] === 'string' && value['path'].startsWith('/')

const definitionFields: Readonly<Record<keyof AgentDefinition, { readonly isValid: (value: unknown) => boolean; readonly takes: string }>> = {
  name: { isValid: (value) => typeof value === 'string' && /^\S+$/.test(value), takes: 'a name with no spaces' },
  description: { isValid: (value) => typeof value === 'string', takes: 'a string' },
  roles: { isValid: (value) => Array.isArray(value) && value.every((role) => isObject(role) && typeof role['name'] === 'string'), takes: 'a list of the roles roles.list() answers' },
  instructions: { isValid: (value) => typeof value === 'string' || (Array.isArray(value) && value.every(isPlaced)), takes: 'the text, or a list of files, each { path } as a whole path' },
  model: { isValid: isNamed, takes: '{ name } or null' },
  effort: { isValid: isNamed, takes: '{ name } or null' },
  color: { isValid: isNamed, takes: '{ name } or null' },
  tools: { isValid: (value) => value === null || (Array.isArray(value) && value.every((tool) => isObject(tool) && typeof tool['name'] === 'string' && (tool['pattern'] === null || typeof tool['pattern'] === 'string'))), takes: 'a list of { name, pattern }, or null for every tool' },
  project: { isValid: (value) => value === null || isPlaced(value), takes: '{ path } as a whole path, or null for every project' },
  settings: { isValid: isObject, takes: 'an object' },
}

export function definitionOf(given: unknown): AgentDefinition {
  if (!isObject(given)) throw new RpcError(rpcCodes.invalidParams, 'An agent is defined by an object, such as { name, description, instructions }.')
  const named = typeof given['name'] === 'string' ? `The agent ${given['name']}` : 'An agent'
  for (const [field, { isValid, takes }] of Object.entries(definitionFields)) if (!isValid(given[field])) throw new RpcError(rpcCodes.invalidParams, `${named} has ${field} ${field in given ? JSON.stringify(given[field]) : 'left out'}, and ${field} takes ${takes}.`)
  return Object.fromEntries(Object.keys(definitionFields).map((field) => [field, given[field]])) as AgentDefinition
}

export function serveAgents({ catalog, keep, changed }: { readonly catalog: (project: string) => Catalog | Promise<Catalog>; readonly keep: (mod: string, agents: readonly AgentDefinition[]) => void; readonly changed: () => void }): Implementation {
  return {
    async list(project: string) {
      const { agents, roles, errors } = await catalog(project)
      return { agents, roles, errors }
    },
    register(mod: string, agents: unknown) {
      if (!Array.isArray(agents)) throw new RpcError(rpcCodes.invalidParams, 'register takes every agent the mod adds, as one list.')
      const definitions = agents.map(definitionOf)
      const places = definitions.map(({ name, project }) => `${name} in ${project?.path ?? 'every project'}`)
      const twice = places.find((place, at) => places.indexOf(place) !== at)
      if (twice !== undefined) throw new RpcError(rpcCodes.invalidParams, `register names the agent ${twice} twice. Name each once.`)
      keep(mod, definitions)
      changed()
      return null
    },
  }
}
