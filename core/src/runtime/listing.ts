import type { AgentInfo, FileMatch, Imports, SkillInfo, ToolInfo } from '../mod.js'
import type { JsonValue } from '../session/session.js'
import { developmentPath } from '../records.js'
import { ifMissing } from '../utils/paths.js'
import type { Subscription } from '../utils/subscription.js'
import type { ModSession } from '../harness.js'
import type { ModFiles, Places } from './metadata.js'
import { cmodStore } from './programs.js'
import type { Failure } from './toaster.js'
import type { Watches } from './watches.js'

type Kind = 'tools' | 'agents' | 'skills'

type Folder = { readonly source: string; readonly plugin?: string; readonly folder: string }

type Listener = () => unknown

export type Listing = Pick<Imports, 'tools' | 'agents' | 'skills'> & { changed(): void }

type InstalledPlugins = { readonly plugins?: Readonly<Record<string, readonly { readonly installPath: string }[]>> }

const fileKinds = ['agents', 'skills'] as const

const watchedKinds = ['agents'] as const

const globOf = { agents: '**/*.md', skills: '*/SKILL.md' } as const

const nameOf = (kind: (typeof fileKinds)[number], { path, name }: FileMatch): string => {
  if (name !== undefined) return name
  const parts = path.split('/')
  return kind === 'agents' ? (parts.at(-1) ?? '').replace(/\.md$/, '') : (parts.at(-2) ?? '')
}

export function createListing({
  claude,
  files,
  places,
  watches,
  run,
  report,
}: {
  readonly claude: ModSession
  readonly files: ModFiles
  readonly places: Places
  readonly watches: Watches
  readonly run: (listener: Listener) => unknown
  readonly report: (failure: Failure) => void
}): Listing {
  const listeners: Record<Kind, Set<Listener>> = { tools: new Set(), agents: new Set(), skills: new Set() }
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
      return scope === undefined ? undefined : found.find((match) => match.path.startsWith(`${scope.folder}/`) && nameOf(kind, match) === name)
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
        const folders = await foldersOf(kind)
        if (listeners[kind].size > 0) watching[kind] = watches.add(folders.map(({ folder }) => `${folder}/${globOf[kind]}`), () => notify(kind))
      })
      .catch((error: unknown) => report({ id: `${kind}:onChange`, message: `Could not watch the ${kind} files`, error }))
  }

  const subscribe = (kind: Kind, listener: Listener): Subscription => {
    listeners[kind].add(listener)
    if (kind === 'agents' && listeners[kind].size === 1) watchFolders(kind)
    return {
      remove() {
        listeners[kind].delete(listener)
        if (kind === 'agents' && listeners[kind].size === 0) watchFolders(kind)
      },
    }
  }

  return {
    tools: {
      list: async () => (await claude.tool.list()).map(({ name, description, inputSchema }): ToolInfo => ({ name, description, ...(inputSchema === undefined ? {} : { inputSchema: inputSchema as JsonValue }) })),
      onChange: (listener) => subscribe('tools', listener),
    },
    agents: {
      async list() {
        const [breakdown, find] = await Promise.all([usage(), defined('agents')])
        return (breakdown?.agents ?? []).map(({ agentType, source }): AgentInfo => {
          const colon = source === 'plugin' ? agentType.indexOf(':') : -1
          const match = find(source, colon === -1 ? undefined : agentType.slice(0, colon), colon === -1 ? agentType : agentType.slice(colon + 1))
          return {
            name: agentType,
            description: match?.description ?? '',
            ...(match === undefined ? {} : { path: match.path }),
            metadata: match?.metadata ?? {},
            ...(match?.error === undefined ? {} : { error: match.error }),
          }
        })
      },
      onChange: (listener) => subscribe('agents', listener),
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
