import type { Agent, AgentRecord } from '../agent.js'
import type { FileMatch, Imports, InterfaceProvider, SkillInfo, ToolInfo } from '../mod.js'
import { catalogPatterns } from './agents.js'
import type { agentsInterface } from './interfaces.js'
import type { JsonValue } from '../session/session.js'
import { developmentPath } from '../records.js'
import { ifMissing } from '../utils/paths.js'
import type { Subscription } from '../utils/subscription.js'
import type { ModSession } from '../harness.js'
import type { ModFiles, Places } from './metadata.js'
import { cmodStore } from './programs.js'
import type { Failure } from './toaster.js'
import type { Watches } from './watches.js'

type Kind = 'tools' | 'agents' | 'roles' | 'skills'

type Folder = { readonly source: string; readonly plugin?: string; readonly folder: string }

type Listener = () => unknown

type AgentsServed = InterfaceProvider<typeof agentsInterface>

export type Listing = Pick<Imports, 'tools' | 'agents' | 'roles' | 'skills'> & { changed(): void }

type InstalledPlugins = { readonly plugins?: Readonly<Record<string, readonly { readonly installPath: string }[]>> }

const fileKinds = ['skills'] as const

const watchedKinds = ['agents', 'roles'] as const

const globOf = { skills: '*/SKILL.md' } as const

const nameOf = ({ path, name }: FileMatch): string => name ?? path.split('/').at(-2) ?? ''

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
  const listeners: Record<Kind, Set<Listener>> = { tools: new Set(), agents: new Set(), roles: new Set(), skills: new Set() }
  const watching: Partial<Record<Kind, Subscription | undefined>> = {}
  const watchQueue: Partial<Record<Kind, Promise<void>>> = {}
  const pending = new Set<Kind>()

  const developedRoots = async (): Promise<[string, string][]> => {
    const listed = await claude.fs.read(developmentPath(await cmodStore(claude), await claude.session.id())).catch(ifMissing(undefined))
    const { pluginDirs } = (listed === undefined ? {} : JSON.parse(listed)) as { readonly pluginDirs?: unknown }
    const folders = Array.isArray(pluginDirs) ? pluginDirs.filter((folder): folder is string => typeof folder === 'string') : []
    return Promise.all(folders.map(async (folder): Promise<[string, string]> => [(JSON.parse(await claude.fs.read(`${folder}/.claude-plugin/plugin.json`)) as { readonly name: string }).name, folder]))
  }

  const pluginRoots = async (): Promise<ReadonlyMap<string, string>> => {
    const roots = new Map<string, string>([[claude.plugin.name, claude.plugin.root], ...(await developedRoots())])
    if (places.configRoot === undefined) return roots
    const text = await claude.fs.read(`${places.configRoot}/plugins/installed_plugins.json`).catch(ifMissing(''))
    const installed = (text === '' ? {} : JSON.parse(text)) as InstalledPlugins
    for (const [id, copies] of Object.entries(installed.plugins ?? {})) {
      const name = id.replace(/@[^@]*$/, '')
      const copy = copies[0]
      if (!roots.has(name) && copy !== undefined) roots.set(name, copy.installPath)
    }
    return roots
  }

  const foldersOf = async (kind: (typeof fileKinds)[number]): Promise<Folder[]> => [
    ...(places.configRoot === undefined ? [] : [{ source: 'userSettings', folder: `${places.configRoot}/${kind}` }]),
    { source: 'projectSettings', folder: `${places.projectRoot()}/.claude/${kind}` },
    ...[...(await pluginRoots())].map(([plugin, root]) => ({ source: 'plugin', plugin, folder: `${root}/${kind}` })),
  ]

  const defined = async (kind: (typeof fileKinds)[number]) => {
    const folders = await foldersOf(kind)
    const found = await files.find(folders.map(({ folder }) => `${folder}/${globOf[kind]}`))
    return (source: string, plugin: string | undefined, name: string): FileMatch | undefined => {
      const scope = folders.find((each) => each.source === source && each.plugin === plugin)
      return scope === undefined ? undefined : found.find((match) => match.path.startsWith(`${scope.folder}/`) && nameOf(match) === name)
    }
  }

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

  const usage = async () => (await claude.session.usage({ breakdown: 'summary' })).context.breakdown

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

  const watchFolders = (kind: (typeof watchedKinds)[number]) => {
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

  const isWatched = (kind: Kind): kind is (typeof watchedKinds)[number] => (watchedKinds as readonly Kind[]).includes(kind)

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
      async list() {
        const [breakdown, find] = await Promise.all([usage(), defined('skills')])
        return (breakdown?.skills?.skillFrontmatter ?? []).flatMap(({ name, source, pluginName }): SkillInfo[] => {
          const match = find(source, pluginName, pluginName !== undefined && name.startsWith(`${pluginName}:`) ? name.slice(pluginName.length + 1) : name)
          if (match === undefined) return []
          return [{ name, description: match.description ?? '', path: match.path, metadata: match.metadata, ...(match.error === undefined ? {} : { error: match.error }) }]
        })
      },
      onChange: (listener) => subscribe('skills', listener),
    },
    changed() {
      for (const kind of watchedKinds) if (listeners[kind].size > 0) watchFolders(kind)
      for (const kind of Object.keys(listeners) as Kind[]) if (listeners[kind].size > 0) notify(kind)
    },
  }
}
