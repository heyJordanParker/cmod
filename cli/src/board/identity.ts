import type { By } from './record.js'
import { refuse } from './views.js'

export const person = 'person'

const profileShape = /^[a-z0-9][a-z0-9_-]{0,63}$/

export function byOf(as: string | null): By {
  if (as !== null && !profileShape.test(as)) return refuse('invalid_request', 400, `as: a session is named by its id, in lowercase letters, numbers, - and _, got: ${as}`)
  return as === null ? { actor: person, principal: person, profile: null } : { actor: `${person}+${as}`, principal: person, profile: as }
}

const namedShape = /^[a-z0-9][a-z0-9_-]{0,63}(?:\/[a-z0-9][a-z0-9_-]{0,63})*$/

export function actorIdOf(named: string): string {
  if (named === person) return named
  const profile = named.startsWith(`${person}+`) ? named.slice(person.length + 1) : named
  if (!namedShape.test(profile)) return refuse('invalid_request', 400, `for: a session is named by its id, in lowercase letters, numbers, - and _, got: ${named}`)
  return `${person}+${profile}`
}

export function sessionOfActor(actor: string): string | undefined {
  return actor.startsWith(`${person}+`) ? actor.slice(person.length + 1) : undefined
}

export function isActor(actor: string): boolean {
  return actor === person || (actor.startsWith(`${person}+`) && namedShape.test(actor.slice(person.length + 1)))
}
