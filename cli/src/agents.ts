import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve as resolvePath } from 'node:path'
import { AgentFile, AgentFolder, type AgentDefinition, type AgentRecord } from '@cmodjs/core/src/agent.js'
import type { SessionId } from '@cmodjs/core/src/ids.js'
import { keptAs, registeredOn } from '@cmodjs/core/src/runtime/serve-agents.js'
import { cmodPluginName, readSteps, recordsFolder, storeFolder, type AgentSettingsDeclared } from '@cmodjs/core/src/records.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import type { LaunchIntent } from '@cmodjs/core/src/session/session.js'
import { agentsFilesOf, catalogOf, instructionsOf, permissionsOfRoles, resolve, type Catalog, type CatalogFile, type DeclaredSettings, type Registered } from '@cmodjs/core/src/runtime/agents.js'
import { bunYaml } from '@cmodjs/core/src/runtime/bun.js'
import { formatOf, readMetadata } from '@cmodjs/core/src/utils/metadata.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { isMissing } from '@cmodjs/core/src/utils/paths.js'
import { cmod as ownManifest } from '../../package.json'

const read = new Map<string, { readonly signature: string; readonly file: CatalogFile }>()

const homeOf = (): string => process.env['HOME'] ?? homedir()

export const profileFolder = (profile: string): string => resolvePath(homeOf(), profile)

// A file in place of a folder is as missing as a folder that is gone, as isMissing counts it.
function statOf(path: string): ReturnType<typeof statSync> | undefined {
  try {
    return statSync(path, { throwIfNoEntry: false })
  } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
}

function fileAt(path: string): CatalogFile | undefined {
  const stat = statOf(path)
  if (stat === undefined || !stat.isFile()) return undefined
  const signature = `${stat.mtimeMs}:${stat.size}`
  const cached = read.get(path)
  if (cached?.signature === signature) return cached.file
  let file: CatalogFile
  try {
    const parsed = readMetadata(readFileSync(path, 'utf8'), formatOf(path, undefined), bunYaml)
    file = { path, data: parsed.data, ...(parsed.description === undefined ? {} : { description: parsed.description }), ...(parsed.body === undefined ? {} : { body: parsed.body }) }
  } catch (error) {
    file = { path, data: {}, error: `${path} ${messageOf(error)}` }
  }
  read.set(path, { signature, file })
  return file
}

const entriesOf = (folder: string): string[] => {
  try {
    return readdirSync(folder)
  } catch (error) {
    if (isMissing(error) || (error as NodeJS.ErrnoException).code === 'ENOTDIR') return []
    throw error
  }
}

function filesUnder(base: string): CatalogFile[] {
  const roles = entriesOf(join(base, '.agents/roles')).filter((name) => name.endsWith('.md')).map((name) => join(base, '.agents/roles', name))
  const agents = entriesOf(join(base, '.agents/agents')).flatMap((name) => {
    const path = join(base, '.agents/agents', name)
    if (statSync(path, { throwIfNoEntry: false })?.isDirectory() !== true) return name.endsWith('.md') ? [path] : []
    const instructions = entriesOf(join(path, 'instructions')).filter((file) => file.endsWith('.md'))
    return [join(path, 'AGENT.md'), join(path, 'INSTRUCTIONS.md'), ...instructions.map((file) => join(path, 'instructions', file))]
  })
  return [...roles, ...agents].flatMap((path) => fileAt(path) ?? [])
}

export function projectRootOf(folder: string): string {
  for (let at = folder; ; at = dirname(at)) {
    if (existsSync(join(at, '.git')) || existsSync(join(at, '.agents'))) return at
    if (dirname(at) === at) return folder
  }
}

const declaredIn = new Map<string, { readonly signature: string; readonly settings: AgentSettingsDeclared }>()

const ownSettings: DeclaredSettings = { mod: cmodPluginName, settings: ownManifest.agentSettings as AgentSettingsDeclared }

function declaredSettings(): DeclaredSettings[] {
  const store = storeFolder(process.env)
  const installed = entriesOf(recordsFolder(store))
    .filter((name) => name.endsWith('.json') && name !== `${cmodPluginName}.json`)
    .toSorted()
    .flatMap((name) => {
      const mod = name.slice(0, -'.json'.length)
      const { root } = JSON.parse(readFileSync(join(recordsFolder(store), name), 'utf8')) as { readonly root: string }
      const path = join(root, 'package.json')
      const stat = statSync(path, { throwIfNoEntry: false })
      if (stat === undefined) return []
      const signature = `${stat.mtimeMs}:${stat.size}`
      const cached = declaredIn.get(path)
      const settings = cached?.signature === signature ? cached.settings : (readSteps(JSON.parse(readFileSync(path, 'utf8')))?.agentSettings ?? {})
      declaredIn.set(path, { signature, settings })
      return Object.keys(settings).length === 0 ? [] : [{ mod, settings }]
    })
  return [ownSettings, ...installed]
}

export type WithAgent = (intent: LaunchIntent, session: SessionId) => Promise<LaunchIntent>

export type AgentCatalogs = {
  catalogFor(folder: string | undefined, profile?: string): Catalog
  withRoles<Data extends Pick<SessionData, 'id' | 'agentType' | 'project' | 'cwd' | 'profile'>>(sessions: readonly Data[]): (Data & Pick<SessionData, 'roles' | 'roleSettings'>)[]
  withAgent(intent: LaunchIntent, session: SessionId): LaunchIntent
}

const instructionsText = ({ instructions }: AgentDefinition): string => (typeof instructions === 'string' ? instructions : instructions.map(({ path }) => (fileAt(path)?.body ?? '').trim()).filter((text) => text !== '').join('\n\n'))

function listedRoles({ definedBy }: AgentRecord): readonly string[] {
  const path = definedBy.type === AgentFile ? definedBy.file.path : definedBy.type === AgentFolder ? join(definedBy.folder.path, 'AGENT.md') : undefined
  const listed = path === undefined ? undefined : fileAt(path)?.data['roles']
  return Array.isArray(listed) ? listed.map(String) : []
}

export function agentCatalogs({ registered, definedFor, isElsewhere = () => false }: { readonly registered: () => readonly Registered[]; readonly definedFor: (session: SessionId) => AgentDefinition | undefined; readonly isElsewhere?: (session: SessionId) => boolean }): AgentCatalogs {
  const definitionOf = (session: SessionId, agentType: string | undefined) => {
    if (agentType === undefined) return undefined
    const defined = definedFor(session)
    return defined?.name === agentType ? defined : undefined
  }
  // One list reads each base folder, each AGENTS.md, the registered roles, and the mods' settings once, so its folders of one project, and the home folder every one of them reads, share a read. The next list reads again, so an edit shows at once.
  const readOnce = () => {
    const bases = new Map<string, CatalogFile[]>()
    const files = new Map<string, CatalogFile | undefined>()
    let once: { readonly registered: readonly Registered[]; readonly declared: DeclaredSettings[] } | undefined
    return {
      base: (base: string) => bases.get(base) ?? (bases.set(base, filesUnder(base)), bases.get(base) ?? []),
      file: (path: string) => (files.has(path) ? files.get(path) : (files.set(path, fileAt(path)), files.get(path))),
      sources: () => (once ??= { registered: registered(), declared: declaredSettings() }),
    }
  }
  const catalogIn = (folder: string | undefined, profile: string | undefined, read: ReturnType<typeof readOnce>): Catalog => {
    const home = profile === undefined ? homeOf() : profileFolder(profile)
    const project = folder === undefined || folder === '' ? undefined : projectRootOf(folder)
    const root = profile !== undefined && project === homeOf() ? undefined : project
    const { registered, declared } = read.sources()
    return catalogOf({ found: [...new Set([home, root])].flatMap((base) => (base === undefined ? [] : read.base(base))).concat(agentsFilesOf(home, root).flatMap((path) => read.file(path) ?? [])), home, ...(root === undefined ? {} : { root }), registered: profile === undefined ? registered : registeredOn(registered, keptAs(project ?? '', profile), root), declared })
  }
  const catalogFor = (folder: string | undefined, profile?: string): Catalog => catalogIn(folder, profile, readOnce())
  const refuseLacked = (profile: string, cwd: string, agentType: string | undefined, catalog: Catalog) => {
    if (!existsSync(profileFolder(profile))) throw new Error(`This computer has no profile ${profile}: ${profileFolder(profile)} is gone.`)
    const agent = catalog.agents.find((each) => each.name === agentType)
    if (agent === undefined) {
      if (catalogFor(cwd).agents.some((each) => each.name === agentType)) throw new Error(`The profile ${profile} has no agent ${agentType}. Add it to ${profileFolder(profile)}/.agents/agents.`)
      return
    }
    const lacked = listedRoles(agent).find((name) => !catalog.roles.some((role) => role.name === name))
    if (lacked !== undefined) throw new Error(`The profile ${profile} has no role ${lacked}, which the agent ${agent.name} lists. Add it to ${profileFolder(profile)}/.agents/roles.`)
  }
  return {
    catalogFor,
    withRoles(sessions) {
      const catalogs = new Map<string, Catalog>()
      const read = readOnce()
      return sessions.map((session) => {
        // Another computer's folder is no path here, and macOS takes up to 100 ms to say so under /home.
        const folder = isElsewhere(session.id) ? '' : session.cwd || session.project
        const key = `${session.profile ?? ''}\n${folder}`
        const catalog = catalogs.get(key) ?? catalogIn(folder, session.profile, read)
        catalogs.set(key, catalog)
        const { roles, settings } = resolve(catalog, session.agentType, definitionOf(session.id, session.agentType))
        return { ...session, roles, roleSettings: settings }
      })
    },
    withAgent(intent, session) {
      const defined = definitionOf(session, intent.agentType)
      const catalog = catalogFor(intent.cwd, intent.profile)
      if (intent.profile !== undefined && defined === undefined) refuseLacked(intent.profile, intent.cwd, intent.agentType, catalog)
      const resolved = resolve(catalog, intent.agentType, defined)
      const { agent } = resolved
      const instructions = instructionsOf(resolved.roles, agent === null ? '' : instructionsText(agent))
      const permissions = permissionsOfRoles(resolved.roles)
      return {
        ...intent,
        ...(agent === null ? {} : { agent: { name: agent.name, description: agent.description, color: agent.color, tools: agent.tools, settings: agent.settings } }),
        ...(intent.model === undefined && agent?.model != null ? { model: agent.model.name } : {}),
        ...(intent.effort === undefined && agent?.effort != null ? { effort: agent.effort.name } : {}),
        ...(instructions === '' ? {} : { instructions }),
        ...(permissions.deny.length === 0 && permissions.ask.length === 0 ? {} : { permissions }),
      }
    },
  }
}
