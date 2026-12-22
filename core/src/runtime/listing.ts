import type { Agent, AgentRecord } from '../agent.js'
import type { Imports, InterfaceProvider, ToolInfo } from '../mod.js'
import { catalogPatterns } from './agents.js'
import type { agentsInterface } from './interfaces.js'
import type { JsonValue } from '../session/session.js'
import type { Subscription } from '../utils/subscription.js'
import type { ModSession } from '../harness.js'
import type { ModFiles, Places } from './metadata.js'
import type { Failure } from './toaster.js'
import type { Watches } from './watches.js'

type Kind = 'tools' | (typeof catalogKinds)[number]

type Listener = () => unknown

type AgentsServed = InterfaceProvider<typeof agentsInterface>

export type Listing = Pick<Imports, 'tools' | (typeof catalogKinds)[number]> & { changed(): void }

const catalogKinds = ['agents', 'roles', 'skills', 'hooks', 'instructions'] as const

export function createListing({
  claude,
  agents,
  files,
  places,
  watches,
  run,
  report,
}: {
  readonly claude: ModSession
  readonly agents: () => AgentsServed
  readonly files: ModFiles
  readonly places: Places
  readonly watches: Watches
  readonly run: (listener: Listener) => unknown
  readonly report: (failure: Failure) => void
}): Listing {
  const listeners: Record<Kind, Set<Listener>> = { tools: new Set(), agents: new Set(), roles: new Set(), skills: new Set(), hooks: new Set(), instructions: new Set() }
  const watching: Partial<Record<Kind, Subscription | undefined>> = {}
  const watchQueue: Partial<Record<Kind, Promise<void>>> = {}
  const pending = new Set<Kind>()

  const catalog = async (project = places.projectRoot()) => {
    const read = await agents().list(project)
    for (const error of read.errors) report({ id: `agents:${error}`, message: 'An agent or role file was skipped', error: new Error(error) })
    return read
  }

  const agentOf = ({ instructions, ...record }: AgentRecord): Agent => {
    const written = typeof instructions === 'string' ? [] : instructions
    const paths = written.map(({ path }) => path)
    return {
      ...record,
      instructions: {
        files: written,
        async read() {
          if (typeof instructions === 'string') return instructions.trim()
          const found = await files.find(paths)
          return paths.map((path) => (found.find((file) => file.path === path)?.body ?? '').trim()).filter((text) => text !== '').join('\n\n')
        },
        onChange: (listener) => (paths.length === 0 ? subscribe('agents', listener) : watches.add(paths, () => run(listener))),
      },
    }
  }

  const notify = (kind: Kind) => {
    if (pending.has(kind)) return
    pending.add(kind)
    claude.clock.after(0, () => {
      pending.delete(kind)
      for (const listener of listeners[kind]) {
        void Promise.resolve()
          .then(() => run(listener))
          .catch((error: unknown) => report({ id: `${kind}:onChange`, message: `The ${kind}.onChange listener failed`, error }))
      }
    })
  }

  const watchFolders = (kind: (typeof catalogKinds)[number]) => {
    watchQueue[kind] = (watchQueue[kind] ?? Promise.resolve())
      .then(async () => {
        watching[kind]?.remove()
        watching[kind] = undefined
        if (listeners[kind].size === 0) return
        const root = places.projectRoot()
        const files = watches.add(catalogPatterns(places.home, root), () => notify(kind))
        const registered = agents().onChange(() => notify(kind))
        watching[kind] = {
          remove() {
            files.remove()
            registered.remove()
          },
        }
      })
      .catch((error: unknown) => report({ id: `${kind}:onChange`, message: `Could not watch the ${kind} files`, error }))
  }

  const isWatched = (kind: Kind): kind is (typeof catalogKinds)[number] => (catalogKinds as readonly Kind[]).includes(kind)

  const subscribe = (kind: Kind, listener: Listener): Subscription => {
    listeners[kind].add(listener)
    if (isWatched(kind) && listeners[kind].size === 1) watchFolders(kind)
    return {
      remove() {
        listeners[kind].delete(listener)
        if (isWatched(kind) && listeners[kind].size === 0) watchFolders(kind)
      },
    }
  }

  return {
    tools: {
      list: async () => (await claude.tool.list()).map(({ name, description, inputSchema }): ToolInfo => ({ name, description, ...(inputSchema === undefined ? {} : { inputSchema: inputSchema as JsonValue }) })),
      onChange: (listener) => subscribe('tools', listener),
    },
    agents: {
      list: async () => (await catalog()).agents.map(agentOf),
      async get(name, project) {
        const found = (await catalog(project?.path ?? '')).agents.find((agent) => agent.name === name)
        return found === undefined ? null : agentOf(found)
      },
      async register(definitions) {
        await agents().register(claude.plugin.name, [...definitions])
      },
      onChange: (listener) => subscribe('agents', listener),
    },
    roles: {
      list: async () => (await catalog()).roles,
      onChange: (listener) => subscribe('roles', listener),
    },
    skills: {
      list: async () => (await catalog()).skills,
      async register(skills) {
        await agents().registerSkills(claude.plugin.name, [...skills])
      },
      onChange: (listener) => subscribe('skills', listener),
    },
    hooks: {
      list: async () => (await catalog()).hooks,
      async register(hooks) {
        await agents().registerHooks(claude.plugin.name, [...hooks])
      },
      onChange: (listener) => subscribe('hooks', listener),
    },
    instructions: {
      list: async () => (await catalog()).instructions,
      async register(project, written) {
        await agents().registerInstructions(claude.plugin.name, project, [...written])
      },
      onChange: (listener) => subscribe('instructions', listener),
    },
    changed() {
      for (const kind of catalogKinds) if (listeners[kind].size > 0) watchFolders(kind)
      for (const kind of Object.keys(listeners) as Kind[]) if (listeners[kind].size > 0) notify(kind)
    },
  }
}
