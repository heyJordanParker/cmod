import { Prompt, sessions, type Mod, type StyleProps } from '../node_modules/@cmodjs/core/mod.js'
import { Box, Markdown, Text } from '../node_modules/@cmodjs/core/ui/elements.js'

export type MessagesState = { readonly memory: { senders: Readonly<Record<string, string | null>> } }

export const messagesMemory: MessagesState['memory'] = { senders: {} }

const badgeColors = ['claude', 'suggestion', 'success', 'warning', 'merged', 'permission', 'planMode', 'autoAccept', 'ide'] as const

const envelope = /^<cmod-message from="([^"]*)"(?: title="([^"]*)")?[^>]*>\n([\s\S]*)\n<\/cmod-message>$/

const peerKinds: ReadonlySet<string> = new Set(['peer', 'peer-send-message'])

type Sent = { readonly sender: string; readonly title: string; readonly body: string; readonly isPeer: boolean }

function unescaped(value: string): string {
  return value.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
}

function sentOf({ text, origin, from }: StyleProps<typeof Prompt>): Sent | undefined {
  if (from !== undefined && peerKinds.has(origin.kind)) return { sender: from.name, title: from.name, body: text, isPeer: true }
  if (origin.kind !== 'plugin' || origin.name !== 'cmod') return undefined
  const [, id, title, body] = envelope.exec(text) ?? []
  if (id === undefined || body === undefined) return undefined
  return { sender: unescaped(id), title: title === undefined ? unescaped(id).slice(0, 8) : unescaped(title), body, isPeer: false }
}

function snippetOf(body: string): string {
  const line = body.split('\n').find((each) => each.trim() !== '') ?? ''
  return line.replace(/^\s*(#+|[-*+]|\d+\.)\s+/, '').replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim()
}

export function badgeColor(agent: string): (typeof badgeColors)[number] {
  const sum = [...agent].reduce((total, character) => total + (character.codePointAt(0) ?? 0), 0)
  return badgeColors[sum % badgeColors.length] ?? 'claude'
}

export function messageRows<State extends MessagesState>(mod: Mod<State>): void {
  let reading: Promise<void> | undefined
  const readSenders = (missing: string) => {
    reading ??= sessions
      .list({ running: true, everyProject: true })
      .then((listed) => {
        const senders: Record<string, string | null> = { ...mod.state.memory.senders, [missing]: null }
        for (const session of listed) for (const key of [session.id, session.title]) if (key !== '') senders[key] = session.agentType ?? null
        mod.state.memory.senders = senders
      })
      .catch((error: unknown) => mod.log(`cmod read no sender of a message, so its row has no badge: ${String(error)}`))
      .finally(() => (reading = undefined))
  }
  const agentOf = (sender: string): string | null => {
    const known = mod.state.memory.senders[sender]
    if (known === undefined) readSenders(sender)
    return known ?? null
  }

  mod.styles.add({
    kind: Prompt,
    render: (_current, props) => {
      const sent = sentOf(props)
      if (sent === undefined || (props.isExpanded && sent.isPeer)) return props.Default({})
      const agent = agentOf(sent.sender)
      const badge = agent === null ? [] : [Text({ backgroundColor: badgeColor(agent), color: 'inverseText', bold: true, children: ` ${agent} ` }), Text({ children: ' ' })]
      const head = Text({ wrap: 'truncate-end', children: [...badge, Text({ bold: true, children: sent.title }), ...(props.isExpanded ? [] : [Text({ dimColor: true, children: ` · ${snippetOf(sent.body)}` })])] })
      if (!props.isExpanded) return head
      return Box({ flexDirection: 'column', children: [head, Markdown({ text: sent.body })] })
    },
  })
}
