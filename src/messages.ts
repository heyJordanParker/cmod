import { Prompt, fs, sessions, type Mod, type Session } from '../node_modules/@cmodjs/core/mod.js'
import { cmodPluginName } from '../node_modules/@cmodjs/core/runtime/dependencies.js'
import { Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import { ifMissing } from '../node_modules/@cmodjs/core/utils/paths.js'
import { configRootOf, readJson } from './settings.js'

type Sender = { readonly agent: string; readonly color: string }

export type MessagesState = { readonly memory: { senders: Readonly<Record<string, Sender | null>> } }

export const messagesMemory: MessagesState['memory'] = { senders: {} }

const agentColors: ReadonlySet<string> = new Set(['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'])

const uncolored = 'inactive'

const builtInAgent = 'general-purpose'

const peerKinds: ReadonlySet<string> = new Set(['peer', 'peer-send-message'])

const mailLine = /^Message (\d+)(?: from (?:(.+?) \([0-9a-f]{8}\)|([0-9a-f]{8})))?(?:: (.*))?$/

const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/

function scalarOf(head: string, key: string): string | undefined {
  return new RegExp(`^${key}:[ \\t]*["']?([^"'\\r\\n#]*?)["']?[ \\t]*(?:#.*)?$`, 'm').exec(head)?.[1]
}

async function markdownFiles(folder: string): Promise<string[]> {
  const entries = await fs.list(folder).catch(ifMissing([]))
  const nested = await Promise.all(entries.map((entry) => (entry.isFolder ? markdownFiles(`${folder}/${entry.name}`) : Promise.resolve(entry.name.endsWith('.md') ? [`${folder}/${entry.name}`] : []))))
  return nested.flat()
}

async function definedColor(folders: readonly string[], name: string): Promise<string | undefined> {
  for (const folder of folders) {
    for (const path of await markdownFiles(folder)) {
      const head = frontmatter.exec(await fs.read(path))?.[1] ?? ''
      if ((scalarOf(head, 'name') ?? path.slice(path.lastIndexOf('/') + 1, -'.md'.length)) === name) return scalarOf(head, 'color')
    }
  }
  return undefined
}

type InstalledPlugins = { readonly plugins?: Readonly<Record<string, readonly { readonly installPath: string }[]>> }

async function agentFolders(configRoot: string | undefined, agent: string, project: string): Promise<{ readonly folders: string[]; readonly name: string }> {
  const colon = agent.indexOf(':')
  if (colon === -1) return { folders: [`${project}/.claude/agents`, ...(configRoot === undefined ? [] : [`${configRoot}/agents`])], name: agent }
  const plugin = agent.slice(0, colon)
  const installed = (configRoot === undefined ? undefined : await readJson(`${configRoot}/plugins/installed_plugins.json`)) as InstalledPlugins | undefined
  const copy = Object.entries(installed?.plugins ?? {}).find(([id]) => id.replace(/@[^@]*$/, '') === plugin)?.[1][0]
  return { folders: copy === undefined ? [] : [`${copy.installPath}/agents`], name: agent.slice(colon + 1) }
}

export async function senderColor(configRoot: string | undefined, session: Pick<Session, 'agentType' | 'color' | 'project'>): Promise<string> {
  const { agentType } = session
  if (agentType === undefined || agentType === builtInAgent) return uncolored
  const { folders, name } = await agentFolders(configRoot, agentType, session.project)
  const color = session.color ?? (await definedColor(folders, name))
  return color !== undefined && agentColors.has(color) ? `${color}_FOR_SUBAGENTS_ONLY` : uncolored
}

function snippetOf(body: string): string {
  const line = body.split('\n').find((each) => each.trim() !== '') ?? ''
  return line.replace(/^\s*(#+|[-*+]|\d+\.)\s+/, '').replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim()
}

export function messageRows<State extends MessagesState>(mod: Mod<State>): void {
  let reading: Promise<void> | undefined
  const readSenders = (missing: string) => {
    reading ??= sessions
      .list({ running: true, everyProject: true })
      .then(async (listed) => {
        const configRoot = await configRootOf(mod)
        const senders: Record<string, Sender | null> = { ...mod.state.memory.senders, [missing]: null }
        for (const session of listed) if (session.title !== '') senders[session.title] = session.agentType === undefined ? null : { agent: session.agentType, color: await senderColor(configRoot, session) }
        mod.state.memory.senders = senders
      })
      .catch((error: unknown) => mod.log(`cmod read no sender of a message, so its row has no badge: ${String(error)}`))
      .finally(() => (reading = undefined))
  }
  const senderOf = (title: string): Sender | null => {
    const known = mod.state.memory.senders[title]
    if (known === undefined) readSenders(title)
    return known ?? null
  }

  const row = (name: string, snippet: string) => {
    const sender = senderOf(name)
    const badge = sender === null ? [] : [Text({ backgroundColor: sender.color, color: 'inverseText', bold: true, children: ` ${sender.agent} ` }), Text({ children: ' ' })]
    return Text({ wrap: 'truncate-end', children: [...badge, Text({ bold: true, children: name }), ...(snippet === '' ? [] : [Text({ dimColor: true, children: ` · ${snippet}` })])] })
  }

  mod.styles.add({
    kind: Prompt,
    render: (_current, { text, origin, from, isExpanded, Default }) => {
      if (isExpanded) return Default({})
      const mail = origin.kind === 'plugin' && origin.name === cmodPluginName ? mailLine.exec(text) : null
      if (mail !== null) return row(mail[2] ?? mail[3] ?? `Message ${mail[1] ?? ''}`, mail[4] ?? '')
      if (from === undefined || !peerKinds.has(origin.kind)) return Default({})
      return row(from.name, snippetOf(text))
    },
  })
}
