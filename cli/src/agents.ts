import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { AgentDefinition } from '@cmodjs/core/src/agent.js'
import type { SessionId } from '@cmodjs/core/src/ids.js'
import { readSteps, recordsFolder, storeFolder } from '@cmodjs/core/src/records.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import type { LaunchIntent } from '@cmodjs/core/src/session/session.js'
import { agentsFilesOf, catalogOf, instructionsOf, permissionsOfRoles, resolve, type Catalog, type CatalogFile, type DeclaredSettings, type Registered } from '@cmodjs/core/src/runtime/agents.js'
import { bunYaml } from '@cmodjs/core/src/runtime/bun.js'
import { formatOf, readMetadata } from '@cmodjs/core/src/utils/metadata.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { isMissing } from '@cmodjs/core/src/utils/paths.js'

const read = new Map<string, { readonly signature: string; readonly file: CatalogFile }>()

const homeOf = (): string => process.env['HOME'] ?? homedir()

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

const declaredIn = new Map<string, { readonly signature: string; readonly keys: readonly string[] }>()

function declaredSettings(): DeclaredSettings[] {
  const store = storeFolder(process.env)
  return entriesOf(recordsFolder(store))
    .filter((name) => name.endsWith('.json'))
    .toSorted()
    .flatMap((name) => {
      const mod = name.slice(0, -'.json'.length)
      const { root } = JSON.parse(readFileSync(join(recordsFolder(store), name), 'utf8')) as { readonly root: string }
      const path = join(root, 'package.json')
      const stat = statSync(path, { throwIfNoEntry: false })
      if (stat === undefined) return []
      const signature = `${stat.mtimeMs}:${stat.size}`
      const cached = declaredIn.get(path)
      const keys = cached?.signature === signature ? cached.keys : Object.keys(readSteps(JSON.parse(readFileSync(path, 'utf8')))?.agentSettings ?? {})
      declaredIn.set(path, { signature, keys })
      return keys.length === 0 ? [] : [{ mod, keys }]
    })
}

export type WithAgent = (intent: LaunchIntent, session: SessionId) => Promise<LaunchIntent>

export type AgentCatalogs = {
  catalogFor(folder: string | undefined): Catalog
  withRoles<Data extends Pick<SessionData, 'id' | 'agentType' | 'project' | 'cwd'>>(sessions: readonly Data[]): (Data & Pick<SessionData, 'roles' | 'roleSettings'>)[]
  withAgent(intent: LaunchIntent, session: SessionId): LaunchIntent
}

const instructionsText = ({ instructions }: AgentDefinition): string => (typeof instructions === 'string' ? instructions : instructions.map(({ path }) => (fileAt(path)?.body ?? '').trim()).filter((text) => text !== '').join('\n\n'))

export function agentCatalogs({ registered, definedFor }: { readonly registered: () => readonly Registered[]; readonly definedFor: (session: SessionId) => AgentDefinition | undefined }): AgentCatalogs {
  const definitionOf = (session: SessionId, agentType: string | undefined) => {
    const defined = definedFor(session)
    return defined?.name === agentType ? defined : undefined
  }
  const catalogFor = (folder: string | undefined): Catalog => {
    const home = homeOf()
    const root = folder === undefined || folder === '' ? undefined : projectRootOf(folder)
    return catalogOf({ found: [...new Set([home, root])].flatMap((base) => (base === undefined ? [] : filesUnder(base))).concat(agentsFilesOf(home, root).flatMap((path) => fileAt(path) ?? [])), home, ...(root === undefined ? {} : { root }), registered: registered(), declared: declaredSettings() })
  }
  return {
    catalogFor,
    withRoles(sessions) {
      const catalogs = new Map<string, Catalog>()
      return sessions.map((session) => {
        const folder = session.cwd || session.project
        const catalog = catalogs.get(folder) ?? catalogFor(folder)
        catalogs.set(folder, catalog)
        const { roles, settings } = resolve(catalog, session.agentType, definitionOf(session.id, session.agentType))
        return { ...session, roles, roleSettings: settings }
      })
    },
    withAgent(intent, session) {
      const defined = definitionOf(session, intent.agentType)
      const resolved = resolve(catalogFor(intent.cwd), intent.agentType, defined)
      const agent = defined ?? resolved.agent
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
