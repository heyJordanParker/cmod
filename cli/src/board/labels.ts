import { cutTitle, threadLabel } from '@cmodjs/core/src/references.js'
import type { BoardEvent, BoardLabels } from '@cmodjs/core/src/mod.js'
import type { Directory } from './directory.js'
import { person, sessionOfActor } from './identity.js'
import type { Log } from './record.js'
import type { Author } from './views.js'

export type LabelChange = { readonly kind: 'thread' | 'message' | 'channel' | 'agent' | 'name'; readonly id: string; readonly label: string | null }

export type LabelSource = { readonly log: Log; readonly authorOf: (actor: string) => Author }

export const agentKeyOf = (actor: string): string => sessionOfActor(actor) ?? actor

export function labelsOf(sources: readonly LabelSource[], alias: (id: string) => string, sessions: readonly (readonly [session: string, agent: string])[], projects: readonly string[], directory: Directory): BoardLabels {
  const labels: BoardLabels = {
    threads: {},
    messages: {},
    agents: {},
    channels: {},
    projects: Object.fromEntries(projects.map((id) => [id, id])),
    people: { ...directory.people },
    names: { ...directory.names },
    looks: {},
  }
  const agents = new Map<string, string>()
  for (const { log, authorOf } of sources) {
    const look = authorOf(person).avatar
    if (look !== null) labels.looks[person] = look
    for (const path of log.channels.keys()) labels.channels[path] = path
    for (const message of log.messages.values()) {
      const actor = message.by.actor
      if (!agents.has(actor)) agents.set(actor, authorOf(actor).name)
      if (message.deleted) continue
      labels.channels[message.channel] = message.channel
      const id = alias(message.id)
      if (message.re === null) {
        labels.threads[id] = cutTitle(message.title)
        labels.threads[message.id] = labels.threads[id]
      } else if (!message.id.startsWith(message.re)) labels.messages[message.id] = alias(message.re)
    }
  }
  Object.assign(labels.agents, directory.agents)
  for (const [actor, name] of agents) if (agentKeyOf(actor) !== person) labels.agents[agentKeyOf(actor)] = name
  for (const [session, agent] of sessions) {
    const name = labels.agents[agent]
    if (name !== undefined) labels.agents[session] = name
  }
  return labels
}

export function changesOf(event: BoardEvent): LabelChange[] {
  const message = event.message
  const payload = event.payload
  switch (event.type) {
    case 'message.posted':
    case 'message.edited':
    case 'message.deleted': {
      if (message === undefined) return []
      const key = agentKeyOf(message.by.actor)
      const agent = key === person ? [] : [{ kind: 'agent' as const, id: key, label: message.author.name }]
      if (message.re === null) return [{ kind: 'thread', id: message.id, label: message.deleted ? null : threadLabel(message.text) }, { kind: 'channel', id: message.channel, label: message.channel }, ...agent]
      return [...(!message.id.startsWith(message.re) && event.type !== 'message.edited' ? [{ kind: 'message' as const, id: message.id, label: message.deleted ? null : message.re }] : []), ...agent]
    }
    case 'channel.created':
      return typeof payload['channel'] === 'string' ? [{ kind: 'channel', id: payload['channel'], label: payload['channel'] }] : []
    case 'channel.renamed':
      return typeof payload['channel'] === 'string' && typeof payload['to'] === 'string' ? [{ kind: 'channel', id: payload['channel'], label: null }, { kind: 'channel', id: payload['to'], label: payload['to'] }] : []
    case 'channel.deleted':
      return typeof payload['channel'] === 'string' ? [{ kind: 'channel', id: payload['channel'], label: null }] : []
    default:
      return []
  }
}
