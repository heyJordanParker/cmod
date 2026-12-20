import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import type { LaunchIntent } from '@cmodjs/core/src/session/session.js'
import { catalogOf, instructionsOf, permissionsOfRoles, resolve, type Catalog, type CatalogFile } from '@cmodjs/core/src/runtime/agents.js'
import { bunYaml } from '@cmodjs/core/src/runtime/bun.js'
import { formatOf, readMetadata } from '@cmodjs/core/src/utils/metadata.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { isMissing } from '@cmodjs/core/src/utils/paths.js'

const read = new Map<string, { readonly signature: string; readonly file: CatalogFile }>()

const homeOf = (): string => process.env['HOME'] ?? homedir()

function fileAt(path: string): CatalogFile | undefined {
  const stat = statSync(path, { throwIfNoEntry: false })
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
  const agents = entriesOf(join(base, '.agents/agents'))
    .filter((name) => statSync(join(base, '.agents/agents', name), { throwIfNoEntry: false })?.isDirectory() === true)
    .flatMap((name) => ['AGENT.md', 'INSTRUCTIONS.md'].map((file) => join(base, '.agents/agents', name, file)))
  return [...roles, ...agents].flatMap((path) => fileAt(path) ?? [])
}

export function projectRootOf(folder: string): string {
  for (let at = folder; ; at = dirname(at)) {
    if (existsSync(join(at, '.git')) || existsSync(join(at, '.agents'))) return at
    if (dirname(at) === at) return folder
  }
}

export function catalogFor(folder: string | undefined): Catalog {
  const home = homeOf()
  const root = folder === undefined || folder === '' ? undefined : projectRootOf(folder)
  return catalogOf([home, root].flatMap((base) => (base === undefined ? [] : filesUnder(base))), home, root)
}

export function withRoles<Data extends Pick<SessionData, 'agentType' | 'project' | 'cwd'>>(sessions: readonly Data[]): (Data & Pick<SessionData, 'roles' | 'roleSettings'>)[] {
  const catalogs = new Map<string, Catalog>()
  return sessions.map((session) => {
    const folder = session.project || session.cwd
    const catalog = catalogs.get(folder) ?? catalogFor(folder)
    catalogs.set(folder, catalog)
    const { roles, settings } = resolve(catalog, session.agentType)
    return { ...session, roles, roleSettings: settings }
  })
}

export function withAgentType(intent: LaunchIntent): LaunchIntent {
  const resolved = resolve(catalogFor(intent.cwd), intent.agentType)
  const instructions = instructionsOf(resolved)
  const permissions = permissionsOfRoles(resolved.roles)
  const { model, effort } = resolved.agentType ?? {}
  return {
    ...intent,
    ...(intent.model === undefined && model !== undefined ? { model } : {}),
    ...(intent.effort === undefined && effort !== undefined ? { effort } : {}),
    ...(instructions === '' ? {} : { instructions }),
    ...(permissions.deny.length === 0 && permissions.ask.length === 0 ? {} : { permissions }),
  }
}
