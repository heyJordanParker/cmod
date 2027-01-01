import type { BoardEvent, BoardLook, BoardMessage, BoardReference } from '@cmodjs/core/src/mod.js'
import { artifactsIn, type ArtifactType } from '@cmodjs/core/src/artifacts.js'
import { cutTitle, fallbackOf, references, titleOf, type FoundReference } from '@cmodjs/core/src/references.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { canonicalId } from './aliases.js'
import { keyOf, viewOf } from './blockers.js'
import { person } from './identity.js'
import type { Answered, BoardEntry, Log, Message } from './record.js'

export type PlacedArtifact = { readonly id: string; readonly title: string; readonly type: ArtifactType; readonly version: number }

export type AuthorOf = ((actor: string) => Author) & { readonly agentOfShort?: ((short: string) => string | undefined) | undefined; readonly artifactOf?: ((id: string) => PlacedArtifact | undefined) | undefined }

export type Author = { readonly kind: string; readonly handle: string; readonly name: string; readonly avatar: BoardLook | null }

export type Cursor = Readonly<Record<string, number>>

export function refuse(code: string, status: number, message: string): never {
  throw new RpcError(status >= 500 ? rpcCodes.internal : rpcCodes.invalidParams, message, { code, status })
}

export function cursorText(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url')
}

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(Buffer.from(text, 'base64url').toString())
  } catch (error) {
    if (error instanceof SyntaxError) return undefined
    throw error
  }
}

export function isCursor(text: string): boolean {
  const parsed = parsedJson(text)
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) && Object.values(parsed).every((seq) => Number.isSafeInteger(seq))
}

export function parseCursor(text: string | undefined): Cursor {
  if (text === undefined || text === '') return {}
  if (isCursor(text)) return parsedJson(text) as Cursor
  return refuse('invalid_cursor', 400, `${text} isn't a cursor on this board`)
}

export type Titles = (id: string) => string | undefined

export function titlesIn(logs: () => Iterable<Log>): Titles {
  return (id) => {
    for (const log of logs()) {
      const found = log.messages.get(id)
      if (found !== undefined) {
        const root = log.messages.get(found.re ?? found.id)
        return root?.title
      }
    }
    const aliased = /^(th_[a-z2-7]{12})(?:-[0-9a-z]+)?$/.exec(id)?.[1]
    if (aliased === undefined) return undefined
    for (const log of logs()) {
      const root = log.aliases.get(aliased)
      if (root !== undefined) return log.messages.get(root)?.title
    }
    return undefined
  }
}

const bareShortId = /(?<![\w@./-])@([0-9a-f]{8})(?![\w-])/g

/** A short session id written after `@` and never stored as a tag, as an agent, where the Board finds the session. Text in code stays text. */
function shortIdsIn(text: string, agentOfShort: ((short: string) => string | undefined) | undefined): FoundReference[] {
  if (agentOfShort === undefined) return []
  let offset = 0
  return text.split(/(```[\s\S]*?```|`[^`]*`)/).flatMap((part, index) => {
    const start = offset
    offset += part.length
    if (index % 2 === 1) return []
    return [...part.matchAll(bareShortId)].flatMap((match): FoundReference[] => {
      const agent = agentOfShort(match[1] as string)
      return agent === undefined ? [] : [{ kind: 'agent', id: agent, start: start + match.index, end: start + match.index + match[0].length }]
    })
  })
}

function referencesOf(text: string, authorOf: AuthorOf, titles: Titles): BoardReference[] {
  return [...references(text), ...shortIdsIn(text, authorOf.agentOfShort)].sort((left, right) => left.start - right.start).map((found) => {
    const known = found.kind === 'agent' ? authorOf(`person+${found.id}`).name : found.kind === 'person' ? authorOf(person).name : found.kind === 'thread' ? cutTitle(titles(found.id) ?? '') : found.id
    return { ...found, label: known === '' ? fallbackOf(found) : known }
  })
}

function placedArtifacts(text: string, authorOf: AuthorOf): { readonly artifacts?: PlacedArtifact[] } {
  const found = artifactsIn(text).flatMap((id) => authorOf.artifactOf?.(id) ?? [])
  return found.length === 0 ? {} : { artifacts: found }
}

export const answerView = (answered: Omit<Answered, 'seq'>, authorOf: AuthorOf) => ({ id: answered.id, artifact: answered.artifact, version: answered.version, text: answered.text, on: { ...answered.on }, by: authorOf(answered.by.actor), createdAt: answered.createdAt })

export function messageView(message: Message, text: string, authorOf: AuthorOf, titles: Titles): BoardMessage {
  return {
    id: message.id,
    channel: message.channel,
    text,
    re: message.re,
    replyTo: message.replyTo,
    thread: message.re ?? message.id,
    labels: { ...message.labels },
    reactions: Object.fromEntries(Object.entries(message.reactions).map(([emoji, actors]) => [emoji, [...actors]])),
    by: { ...message.by },
    noSync: message.noSync,
    createdAt: message.createdAt,
    editedAt: message.editedAt,
    deleted: message.deleted,
    attachments: message.attachments.map((file) => ({ ...file })),
    links: [],
    version: message.version,
    revision: message.revision,
    author: authorOf(message.by.actor),
    references: referencesOf(text, authorOf, titles),
    title: titles(message.re ?? message.id) ?? titleOf(text),
    ...placedArtifacts(text, authorOf),
    ...(message.answersTo === undefined ? {} : { answersTo: [...message.answersTo] }),
    ...(message.answers === undefined ? {} : { answers: message.answers.map((answered) => answerView(answered, authorOf)) }),
    ...(message.schedule === undefined ? {} : { schedule: { ...message.schedule } }),
    ...(message.closed === undefined || message.deleted ? {} : { closed: { ...message.closed } }),
    ...(message.task === undefined || message.deleted ? {} : { task: { ...message.task, blockedBy: message.task.blockedBy.map((blocker) => viewOf(blocker, authorOf)), needs: message.task.blockedBy.flatMap((blocker) => (blocker.kind === 'thread' ? [blocker.thread] : [])), claim: message.task.claim === null ? null : { actor: message.task.claim.actor, until: message.task.claim.until }, closed: message.task.closed ?? null, blocked: message.task.blocked === null ? null : { ...message.task.blocked } } }),
  }
}

export function eventView(entry: BoardEntry, cursor: string, message: BoardMessage | undefined, authorOf: (actor: string) => Author): BoardEvent {
  const payload = Object.fromEntries(Object.entries(entry.payload).filter(([key]) => key !== 'token' && !(entry.type === 'artifact.published' && (key === 'text' || key === 'file' || key === 'on'))))
  const by = 'by' in entry.payload ? entry.payload.by : undefined
  const answered = entry.type === 'artifact.answered' ? { answer: answerView({ ...entry.payload.answer, on: 'session' in entry.payload ? { session: entry.payload.session } : { post: entry.payload.id }, by: entry.payload.by, createdAt: entry.at }, authorOf) } : {}
  return {
    cursor,
    type: entry.type,
    createdAt: entry.at,
    payload: { ...payload, ...answered },
    ...(message === undefined ? {} : { message }),
    actor: by === undefined ? boardActor : { id: by.actor, ...authorOf(by.actor) },
  }
}

export const boardActor: BoardEvent['actor'] = { id: 'board', kind: 'system', handle: 'board', name: 'Board', avatar: null }

export type LabelFilter = { readonly key: string; readonly values: readonly string[] | null; readonly isNegated: boolean }

export type Filters = {
  readonly channel?: string
  readonly re?: string
  readonly by?: string
  readonly mentions?: string
  readonly label?: readonly LabelFilter[]
  readonly text?: string
}

const labelFilterShape = /^(?:!(?<lacking>[a-z0-9][a-z0-9_.-]*)|(?<key>[a-z0-9][a-z0-9_.-]*)(?:(?<not>!?)=(?<values>.*))?)$/

const labelFilterError = 'label filters look like key, key=value, key=a|b, !key, or key!=a|b'

export const taskFields: readonly string[] = Object.keys({
  id: true,
  channel: true,
  text: true,
  re: true,
  replyTo: true,
  thread: true,
  labels: true,
  reactions: true,
  by: true,
  noSync: true,
  createdAt: true,
  editedAt: true,
  deleted: true,
  attachments: true,
  links: true,
  version: true,
  revision: true,
  author: true,
  references: true,
  title: true,
  artifacts: true,
  answersTo: true,
  answers: true,
  schedule: true,
  task: true,
  closed: true,
} satisfies Record<keyof BoardMessage | 'schedule', true>)

export const inboxFields: readonly string[] = ['id', 'thread', 'message', 'reader', 'first', 'last', 'unread', 'mentions', 'unreadFrom', 'unreadTask', 'reasons', 'snoozed', 'saved', 'cleared', 'at', 'version', 'why', 'post', 'isUnread', 'isAnswered', 'question']

function only(value: unknown, paths: readonly (readonly string[])[]): unknown {
  if (paths.some((path) => path.length === 0)) return value
  if (Array.isArray(value)) return value.map((each) => only(each, paths))
  if (typeof value !== 'object' || value === null) return undefined
  const names = [...new Set(paths.map((path) => path[0] as string))].filter((name) => Object.hasOwn(value, name))
  return Object.fromEntries(
    names.flatMap((name) => {
      const found = only(
        (value as Readonly<Record<string, unknown>>)[name],
        paths.filter((path) => path[0] === name).map((path) => path.slice(1)),
      )
      return found === undefined ? [] : [[name, found]]
    }),
  )
}

export function pickerOf(fields: unknown, names: readonly string[]): <Held extends object>(records: readonly Held[]) => Held[] {
  if (fields === undefined) return (records) => [...records]
  const given: readonly unknown[] = Array.isArray(fields) ? fields : [fields]
  const unknown = given.find((each) => typeof each !== 'string' || !names.includes(each.split('.')[0] as string))
  if (given.length === 0 || unknown !== undefined) return refuse('invalid_request', 400, `fields: ${given.length === 0 ? 'name at least one' : `${String(unknown)} is no field`} of these: ${names.join(', ')}`)
  const paths = (given as readonly string[]).map((each) => each.split('.'))
  return <Held extends object>(records: readonly Held[]) => records.map((record) => only(record, paths) as Held)
}

export function labelFiltersOf(label: unknown): LabelFilter[] {
  if (label === undefined) return []
  const written = Array.isArray(label) ? label : typeof label === 'string' ? [label] : typeof label === 'object' && label !== null ? Object.entries(label).map(([key, value]) => `${key}=${String(value)}`) : refuse('invalid_request', 400, labelFilterError)
  return written.map((each) => {
    const parts = typeof each === 'string' ? labelFilterShape.exec(each)?.groups : undefined
    if (parts === undefined) return refuse('invalid_request', 400, labelFilterError)
    if (parts['lacking'] !== undefined) return { key: parts['lacking'], values: null, isNegated: true }
    return { key: parts['key'] as string, values: parts['values'] === undefined ? null : parts['values'].split('|'), isNegated: parts['not'] === '!' }
  })
}

export function filtersOf(query: Readonly<Record<string, unknown>> | undefined): Filters {
  const given = query ?? {}
  const text = (key: string) => (typeof given[key] === 'string' && given[key] !== '' ? { [key]: given[key] } : {})
  const label = labelFiltersOf(given['label'])
  return { ...text('channel'), ...text('re'), ...text('by'), ...text('mentions'), ...text('text'), ...(label.length === 0 ? {} : { label }) }
}

export const hasCriteria = (filters: Filters): boolean => Object.keys(filters).length > 0

export const inChannel = (channel: string, wanted: string): boolean => (wanted.endsWith('/') ? channel === wanted.slice(0, -1) || channel.startsWith(wanted) : channel === wanted)

type Words = Readonly<Record<string, string | readonly string[]>>

const labelHolds = (words: Words, { key, values }: LabelFilter) => {
  const held = words[key]
  if (held === undefined || values === null) return held !== undefined
  const wanted = values.map(canonicalId)
  return (typeof held === 'string' ? [held] : held).some((each) => wanted.includes(canonicalId(each)))
}

export const wordsOf = (message: Message): Words => {
  const { task } = message
  if (task === undefined || message.deleted) return message.labels
  return {
    ...message.labels,
    'task.state': task.state,
    'task.owner': task.owner,
    ...(task.for === null ? {} : { 'task.for': task.for }),
    ...(task.blockedBy.length === 0 ? {} : { 'task.blocked-by': task.blockedBy.map((blocker) => (blocker.kind === 'person' ? blocker.person : keyOf(blocker))) }),
    ...(task.blocked?.kind == null ? {} : { 'task.blocked': task.blocked.kind }),
  }
}

export const labelsHold = (filters: readonly LabelFilter[], message: Message, root: Message, rooted: Words = filters.length === 0 ? {} : wordsOf(root)): boolean => {
  if (filters.length === 0) return true
  const own = wordsOf(message)
  return filters.every((filter) => (labelHolds(own, filter) || labelHolds(rooted, filter)) !== filter.isNegated)
}

export const outsideCode = (text: string): string => text.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '')

export function mentionsOf(text: string): Set<string> {
  const outside = outsideCode(text)
  const found = new Set<string>()
  for (const match of outside.matchAll(/@\[([^\]\s]+)\]/g)) found.add(match[1] as string)
  for (const match of outside.matchAll(/(?<![\w@.-])@([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?(?:\/[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)*)/gi)) found.add((match[1] as string).toLowerCase())
  return found
}

export function matches(message: Message, root: Message, filters: Filters, caller: { readonly actor: string; readonly handle: string }, authorOf: AuthorOf, rooted?: Words, holdsText?: (message: Message) => boolean): boolean {
  if (filters.channel !== undefined && !inChannel(root.channel, filters.channel)) return false
  if (filters.re !== undefined && root.id !== filters.re && message.id !== filters.re) return false
  if (filters.by !== undefined) {
    const wanted = filters.by === 'me' ? caller.actor : filters.by.toLowerCase()
    const author = authorOf(message.by.actor)
    const under = wanted.endsWith('/') ? wanted : undefined
    if (!(message.by.actor === wanted || author.handle.toLowerCase() === wanted || author.name.toLowerCase() === wanted || message.by.principal === wanted || (under !== undefined && (message.by.actor.startsWith(under.slice(0, -1)) || author.handle.toLowerCase().startsWith(under))))) return false
  }
  if (filters.mentions !== undefined) {
    const wanted = filters.mentions === 'me' ? [caller.actor, caller.handle.toLowerCase()] : [filters.mentions.replace(/^@/, '').toLowerCase()]
    if (!wanted.some((each) => message.mentions.includes(each))) return false
  }
  if (filters.text !== undefined && holdsText?.(message) !== true) return false
  return labelsHold(filters.label ?? [], message, root, rooted)
}
