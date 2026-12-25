import { agentIdPattern } from '@cmodjs/core/src/ids.js'
import { person } from './identity.js'

const directShape = new RegExp(`^dm/(${agentIdPattern.source.slice(1, -1)})$`)

/** A direct message is the channel `dm/<agent id>`, and its path is the one record of its two members: the person and that agent. */
export function directMembers(channel: string): readonly [string, string] | undefined {
  const [, agent] = directShape.exec(channel) ?? []
  return agent === undefined ? undefined : [person, `${person}+${agent}`]
}

/** Whether `viewer`, an actor in its canonical form, may list a channel: every channel but a direct message of others. */
export const isListedFor = (channel: string, viewer: string): boolean => directMembers(channel)?.includes(viewer) !== false
