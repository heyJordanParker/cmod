import type { By } from './record.js'
import { refuse } from './views.js'

export const person = 'person'

const profileShape = /^[a-z0-9][a-z0-9_-]{0,63}$/

export function byOf(as: string | null): By {
  if (as !== null && !profileShape.test(as)) return refuse('invalid_request', 400, `as: a session is named by its id, in lowercase letters, numbers, - and _, got: ${as}`)
  return as === null ? { actor: person, principal: person, profile: null } : { actor: `${person}+${as}`, principal: person, profile: as }
}

export function actorIdOf(named: string): string {
  return named === person || named.startsWith(`${person}+`) ? named : `${person}+${named}`
}

export function sessionOfActor(actor: string): string | undefined {
  return actor.startsWith(`${person}+`) ? actor.slice(person.length + 1) : undefined
}
