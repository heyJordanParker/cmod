import { Prompt, sessions, type Mod } from '../node_modules/@cmodjs/core/mod.js'
import { Text } from '../node_modules/@cmodjs/core/ui/elements.js'

export type MessagesState = { readonly memory: { senders: Readonly<Record<string, string | null>> } }

export const messagesMemory: MessagesState['memory'] = { senders: {} }

const badgeColors = ['claude', 'suggestion', 'success', 'warning', 'merged', 'permission', 'planMode', 'autoAccept', 'ide'] as const

const peerKinds: ReadonlySet<string> = new Set(['peer', 'peer-send-message'])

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
        for (const session of listed) if (session.title !== '') senders[session.title] = session.agentType ?? null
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
    render: (_current, { text, origin, from, isExpanded, Default }) => {
      if (from === undefined || !peerKinds.has(origin.kind) || isExpanded) return Default({})
      const agent = agentOf(from.name)
      const badge = agent === null ? [] : [Text({ backgroundColor: badgeColor(agent), color: 'inverseText', bold: true, children: ` ${agent} ` }), Text({ children: ' ' })]
      return Text({ wrap: 'truncate-end', children: [...badge, Text({ bold: true, children: from.name }), Text({ dimColor: true, children: ` · ${snippetOf(text)}` })] })
    },
  })
}
