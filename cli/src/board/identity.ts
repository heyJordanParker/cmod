import { isObject } from '@cmodjs/core/src/records.js'
import type { By } from './record.js'
import { refuse } from './views.js'

export const person = 'person'

const profileShape = /^[a-z0-9][a-z0-9_-]{0,63}$/

const namedAccountShape = /^(app|test)\+([a-z0-9][a-z0-9_-]{0,63})$/

export function namedAccountOf(actor: string): { readonly kind: string; readonly name: string } | undefined {
  const [, kind, name] = namedAccountShape.exec(actor) ?? []
  return kind === undefined || name === undefined ? undefined : { kind, name }
}

export function byOf(as: string | null): By {
  if (as === null) return { actor: person, principal: person, profile: null }
  if (namedAccountOf(as) !== undefined) return { actor: as, principal: person, profile: as }
  if (!profileShape.test(as)) return refuse('invalid_request', 400, `as: a session is named by its id, in lowercase letters, numbers, - and _, got: ${as}`)
  return { actor: `${person}+${as}`, principal: person, profile: as }
}

const reads: readonly string[] = ['thread', 'threads', 'channels', 'poll', 'tasksList', 'inboxItems', 'inboxSettings', 'labels', 'schedules', 'attachment', 'download', 'artifacts', 'artifactRead', 'artifactVersions', 'artifactAnswers', 'pendingWakes']

export const unsaid = () => refuse('unsaid_caller', 400, 'Say who does this: name the account, and for a person the act, as {"account":"person","by":"press"}')

const onlyMarksRead = (method: string, given: readonly unknown[]) => method === 'inboxMarkPosts' || (method === 'inboxMark' && !(isObject(given[1]) && given[1]['unread'] === true))

export function callerOf(method: string, named: unknown, given: readonly unknown[]): unknown {
  if (named === null || named === undefined || named === person) return unsaid()
  const as = typeof named === 'string' && namedAccountOf(named) !== undefined ? { account: named } : named
  if (!isObject(as) || as['isDeciding'] === true) return as
  const { account, by } = as
  if (typeof account !== 'string' || account === '') return unsaid()
  const isRead = reads.includes(method)
  if (account === person) return isRead || by === 'press' || by === 'type' || (by === 'view' && onlyMarksRead(method, given)) ? null : unsaid()
  if (account.startsWith(`${person}+`)) return sessionOfActor(account)
  if (namedAccountOf(account)?.kind !== 'app') return account
  if (isRead) return null
  return method.startsWith('inbox') ? refuse('forbidden', 403, `${account} changes nothing of a person's: only that person's press or typing does`) : account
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
