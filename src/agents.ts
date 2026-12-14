import { AbovePrompt, BelowPrompt, fs, sessions, type Mod, type Session } from '../node_modules/@cmodjs/core/mod.js'
import { dirname, join } from '../node_modules/@cmodjs/core/path.js'
import { engineOf } from '../node_modules/@cmodjs/core/runtime/engine.js'
import { Badge } from '../node_modules/@cmodjs/core/ui/components.js'
import { Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import { ifMissing } from '../node_modules/@cmodjs/core/utils/paths.js'
import { iconNamed } from './icons.js'
import { configRootOf, readJson, readPreferences } from './settings.js'

const forkType = 'fork'

const builtInType = 'general-purpose'

const agentColors: ReadonlySet<string> = new Set(['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'])

const uncolored = 'inactive'

const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/

const iconName = /^[a-z0-9-]+$/

export type AgentLook = { readonly name: string; readonly color: string; readonly icon?: string }

export type AgentState = { readonly memory: { agent: AgentLook | null } }

export const agentMemory: AgentState['memory'] = { agent: null }

type Defined = { readonly color?: string; readonly icon?: string }

type InstalledPlugins = { readonly plugins?: Readonly<Record<string, readonly { readonly installPath: string }[]>> }

function scalarOf(head: string, key: string): string | undefined {
  return new RegExp(`^${key}:[ \\t]*["']?([^"'\\r\\n#]*?)["']?[ \\t]*(?:#.*)?$`, 'm').exec(head)?.[1]
}

async function markdownFiles(folder: string): Promise<string[]> {
  const entries = await fs.list(folder).catch(ifMissing([]))
  const nested = await Promise.all(entries.map((entry) => (entry.isFolder ? markdownFiles(`${folder}/${entry.name}`) : Promise.resolve(entry.name.endsWith('.md') ? [`${folder}/${entry.name}`] : []))))
  return nested.flat()
}

async function definitionOf(folders: readonly string[], name: string): Promise<Defined> {
  for (const folder of folders) {
    for (const path of await markdownFiles(folder)) {
      const head = frontmatter.exec(await fs.read(path))?.[1] ?? ''
      if ((scalarOf(head, 'name') ?? path.slice(path.lastIndexOf('/') + 1, -'.md'.length)) !== name) continue
      const color = scalarOf(head, 'color')
      const icon = scalarOf(head, 'icon')
      return { ...(color === undefined ? {} : { color }), ...(icon === undefined || icon === '' ? {} : { icon }) }
    }
  }
  return {}
}

async function agentFolders(configRoot: string | undefined, agent: string, project: string): Promise<{ readonly folders: string[]; readonly name: string }> {
  const colon = agent.indexOf(':')
  if (colon === -1) return { folders: [`${project}/.claude/agents`, ...(configRoot === undefined ? [] : [`${configRoot}/agents`])], name: agent }
  const plugin = agent.slice(0, colon)
  const installed = (configRoot === undefined ? undefined : await readJson(`${configRoot}/plugins/installed_plugins.json`)) as InstalledPlugins | undefined
  const copy = Object.entries(installed?.plugins ?? {}).find(([id]) => id.replace(/@[^@]*$/, '') === plugin)?.[1][0]
  return { folders: copy === undefined ? [] : [`${copy.installPath}/agents`], name: agent.slice(colon + 1) }
}

export async function agentLook(configRoot: string | undefined, session: Pick<Session, 'agentType' | 'color' | 'project'>): Promise<AgentLook | undefined> {
  const { agentType } = session
  if (agentType === undefined) return undefined
  if (agentType === builtInType) return { name: agentType, color: uncolored }
  const { folders, name } = await agentFolders(configRoot, agentType, session.project)
  const defined = await definitionOf(folders, name)
  const color = session.color ?? defined.color
  return { name: agentType, color: color !== undefined && agentColors.has(color) ? `${color}_FOR_SUBAGENTS_ONLY` : uncolored, ...(defined.icon === undefined ? {} : { icon: defined.icon }) }
}

function glyphOf(icon: string | undefined): string | undefined {
  if (icon === undefined) return undefined
  return iconName.test(icon) ? iconNamed(icon) : icon
}

export function agentBadge(look: AgentLook | null, name: string = look?.name ?? ''): JSX.Element {
  if (look === null) return Badge({ children: name })
  const glyph = glyphOf(look.icon)
  return Badge({ color: look.color, children: glyph === undefined ? name : `${glyph} ${name}` })
}

export function agentWidget<State extends AgentState>(mod: Mod<State>): void {
  let reading: Promise<void> | undefined
  const readAgent = () => {
    reading ??= (async () => {
      const { agentType } = await engineOf(mod).claude.session.info()
      if (agentType === mod.state.memory.agent?.name) return
      const look = agentType === undefined ? undefined : await agentLook(await configRootOf(mod), { agentType, project: await engineOf(mod).claude.session.root() })
      mod.state.memory.agent = look ?? null
    })()
      .catch((error: unknown) => mod.log(`cmod read no agent of this session, so its agent widget is empty: ${String(error)}`))
      .finally(() => (reading = undefined))
  }
  mod.widgets.add({
    id: 'agent',
    title: 'Agent',
    areas: [BelowPrompt, AbovePrompt],
    render: () => {
      const { agent } = mod.state.memory
      return agent === null ? undefined : Text({ wrap: 'truncate-end', children: [Text({ dimColor: true, children: 'agent ' }), agentBadge(agent)] })
    },
  })
  sessions.current.onSessionStart(readAgent)
  sessions.current.onPrompt(readAgent)
  readAgent()
}

export function routeAgents(mod: Mod<object>): void {
  sessions.current.beforeToolCall({ name: 'Agent' }, async (call) => {
    const { input } = call
    const { isHeadless } = sessions.current
    const { transcriptPath } = await engineOf(mod).claude.session.info()
    if (isHeadless || input['run_in_background'] === false || input['name'] !== undefined || input['isolation'] !== undefined) return undefined
    if (!(await readPreferences(mod)).runsAgentsAsSessions) return undefined
    const title = typeof input['description'] === 'string' && input['description'].trim() !== '' ? input['description'].trim() : 'Agent'
    const prompt = typeof input['prompt'] === 'string' ? input['prompt'] : ''
    const type = typeof input['subagent_type'] === 'string' ? input['subagent_type'] : undefined
    const model = typeof input['model'] === 'string' ? { model: input['model'] } : {}
    const parent = sessions.current.id
    const started = await sessions.start(type === forkType ? { title, prompt, parent, fork: { source: parent } } : { title, prompt, parent, ...(type === undefined || type === builtInType ? {} : { agentType: type }), ...model })
    const short = started.id.slice(0, 8)
    return {
      result: { status: 'async_launched', agentId: started.id, description: title, prompt, outputFile: join(dirname(transcriptPath), `${started.id}.jsonl`), canReadOutputFile: false, canContinueAgent: false },
      note: [
        `"${title}" runs as the background Claude Code session ${started.id}, which keeps running after this session ends. Its answer arrives as a message from that session, so go on with other work until it does.`,
        `Message it with \`cmod sessions send ${short} <text>\`, read it with \`cmod sessions read messages ${short}\`, and stop it with \`cmod sessions end ${short}\`.`,
      ].join('\n\n'),
    }
  })
}
