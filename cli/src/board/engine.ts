import type { ThreadStatus } from './status.js'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { BoardAttachment, BoardLabelChange, BoardChannel, BoardChannels, BoardClaim, BoardMessage, BoardThread, BoardThreads, BoardEvents, BoardTasks, BoardVersion } from '@cmodjs/core/src/mod.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { listLineFiles, readLines } from './files.js'
import { createPictures, madeOf, type BoardRepository, type PictureDocument } from './pictures.js'
import { ifMissing } from '../files.js'
import type { Database } from '../database.js'
import { createStream, timeOfKey, type Streamed } from './stream.js'
import { artifactStoreLimit, artifactText, artifactsIn, type ArtifactType } from '@cmodjs/core/src/artifacts.js'
import { references } from '@cmodjs/core/src/references.js'
import { deviceKeyOf, deviceTagOf, formatId, holderKey, isThreadId, newArtifactId, newThreadId, replyIdOf, threadIdOf, type Holder } from './ids.js'
import { emptyLog, foldEntry, isThreadEntry, rootOf, textOfEntry, textsIn, textsOf, threadOf, threadOfEntry, type TextOf, type ArtifactState, type Answered, type AnsweredOn, type Blocker, type BoardEntry, type By, type Cause, type ChannelRule, type Labels, type Log, type Look, type Message, type PostedEntry, type Task } from './record.js'
import { canonicalEmoji } from './emoji.js'
import { directMembers, isListedFor } from './direct.js'
import { answeringOf, hashtagChanges, isSettled, postsIn, questionsOf } from './asks.js'
import { causesOf, isAnswer, isClosed, isFinished as finished, keyOf, nameOf, type Post } from './blockers.js'
import { actorIdOf as namedActor, byOf, namedAccountOf, person, sessionOfActor } from './identity.js'
import { answerView, cursorText, eventView, filtersOf, hasCriteria, inChannel, labelFiltersOf, labelsHold, matches, messageView, parseCursor, titlesIn, wordsOf, refuse, type Author, type Cursor, type Filters } from './views.js'

export type Acting = { readonly by: By; readonly author: Author }

export type BoardOptions = {
  readonly store: string
  readonly database: Database
  readonly works?: (session: string) => Promise<boolean>
  readonly device: string
  readonly now: () => number
  readonly after: (ms: number, run: () => unknown) => void
  readonly authorOf: (actor: string) => Author
  readonly canon?: (actor: string) => string
  readonly resolve?: (word: string) => string | undefined
  readonly ready?: (text: string) => Promise<void>
  readonly statusesOf?: (thread: string) => ThreadStatus[]
  readonly onWrite: (holder: Holder, entries: readonly BoardEntry[], isOwn: boolean) => Promise<void>
  readonly report?: (error: unknown) => void
  readonly repository?: BoardRepository
  readonly fetchFull?: (device: string, id: string) => Promise<Buffer | undefined>
  readonly deviceName?: string
  readonly compact?: () => void
  readonly sources?: () => Promise<readonly BoardSource[]>
}

export type BoardSource = {
  info(): Promise<{ readonly sequence: number }>
  changes(options: { readonly since: number; readonly prefix: string }): Promise<readonly { readonly document: { readonly id: string } }[]>
}

type Held = { readonly holder: Holder; log: Log }

type Holding = (posts: readonly Message[]) => (message: Message) => boolean

type Written = Omit<BoardEntry, 'seq' | 'at'> & { readonly at?: string }

type Proof = { readonly epoch: number; readonly token: string }

export const textMax = 120_000
export const textTooLong = `a message is at most ${textMax.toLocaleString('en-US')} characters; send the rest with --attach`
const pageSize = 200

type Polled = { readonly at: string; readonly seq: number; readonly key: string; readonly view: () => ReturnType<typeof eventView> }

const noteMax = 1000
const leaseDefault = 900
const leaseRange = [30, 3600] as const
const channelShape = /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*$/
const channelOrSubtree = /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*\/?$/
const labelKeyShape = /^[a-z0-9][a-z0-9_.-]{0,63}$/
const holdKindShape = /^[a-z0-9][a-z0-9_.-]{0,63}$/
const emojiShape = /^[a-z0-9_+-]{1,64}$/
const pageBytesMax = 4 * 1024 * 1024
const artifactWaitMs = 3000
const fileWaitMs = 30_000
const filesStartMs = 10_000
export const attachmentShape = /^[0-9a-z]+-f[0-9a-f]{32}$/
const invisible = /[\p{Cf}\u2028\u2029]/u
const mediaShape = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/
const typesByExtension: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.md': 'text/markdown',
  '.mmd': 'text/vnd.mermaid',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.html': 'text/html',
  '.zip': 'application/zip',
}

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')
const sameHash = (token: string, hash: string) => timingSafeEqual(Buffer.from(hashOf(token)), Buffer.from(hash))

function channelOf(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048 || !channelShape.test(value)) return refuse('invalid_request', 400, 'channel: invalid channel path')
  return value
}

function listedPathOf(value: unknown): string {
  return typeof value === 'string' && value !== '' ? value : refuse('invalid_request', 400, 'channel: name a channel by the path cmod board channels lists')
}

function textOf(value: unknown, field = 'text'): string {
  if (typeof value !== 'string' || value.trim() === '') return refuse('invalid_request', 400, `${field}: message text is empty`)
  if (value.length > textMax) return refuse('text_too_long', 400, `${field}: ${textTooLong}`)
  return value
}

function noteOf(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > noteMax) return refuse('invalid_request', 400, `${field}: a task's ${field} is at most 1,000 characters, and not empty`)
  return value
}

function fileNameOf(value: unknown): string {
  const base = (typeof value === 'string' ? value : '').split(/[\\/]/).pop()?.replace(/\p{Cc}/gu, '').trim().slice(0, 255) ?? ''
  if (base === '') return 'file'
  if (base.startsWith('.')) return refuse('invalid_request', 400, `name: attachment names can't start with a dot: ${JSON.stringify(base)}`)
  if (invisible.test(base)) return refuse('invalid_request', 400, `name: attachment names can't hold invisible formatting characters: ${JSON.stringify(base)}`)
  return base
}

function mediaTypeOf(given: unknown, name: string): string {
  const value = typeof given === 'string' ? (given.split(';')[0] ?? '').trim().toLowerCase() : ''
  if (mediaShape.test(value) && value.length <= 255) return value
  const dot = name.lastIndexOf('.')
  return (dot > 0 ? typesByExtension[name.slice(dot).toLowerCase()] : undefined) ?? 'application/octet-stream'
}

export function attachmentsOf(value: unknown): BoardAttachment[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) return refuse('invalid_request', 400, 'attachments: each is a file cmod board upload stored')
  return value.map((each: unknown) => {
    const file = each as Partial<BoardAttachment> | null
    if (typeof file !== 'object' || file === null || typeof file.id !== 'string' || !attachmentShape.test(file.id) || typeof file.name !== 'string' || typeof file.type !== 'string' || typeof file.size !== 'number')
      return refuse('invalid_request', 400, 'attachments: each is a file cmod board upload stored')
    return { id: file.id, name: file.name, type: file.type, size: file.size }
  })
}

function labelKeyOf(key: string): string {
  if (!labelKeyShape.test(key) || key in Object.prototype) return refuse('invalid_request', 400, `labels: ${key} isn't a label key`)
  if (key.startsWith('board.')) return refuse('reserved_label', 400, `${key} is the board's own label: only its task writes set labels under board.`)
  return key
}

function labelsOf(value: unknown): Labels {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return refuse('invalid_request', 400, 'labels: labels are an object of text values')
  return Object.fromEntries(
    Object.entries(value).map(([key, label]) => {
      if (typeof label !== 'string' || label.length > 256 || /\p{Cc}/u.test(label)) return refuse('invalid_request', 400, `labels: ${key} is at most 256 characters of text`)
      return [labelKeyOf(key), label]
    }),
  )
}

function leaseOf(value: unknown): number {
  if (value === undefined) return leaseDefault
  if (typeof value !== 'number' || value < leaseRange[0] || value > leaseRange[1]) return refuse('invalid_request', 400, 'lease: a lease is 30 to 3600 seconds')
  return value
}

const ruleKeys = new Set(['channels', 'labels'])

function rulesOf(value: unknown): ChannelRule[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > 20) return refuse('invalid_request', 400, 'rules: a query channel has a list of at most 20 rules')
  return value.map((each: unknown) => {
    const rule = typeof each === 'object' && each !== null && !Array.isArray(each) ? (each as Record<string, unknown>) : refuse('invalid_request', 400, 'rules: a rule is { channels?, labels? }')
    for (const key of Object.keys(rule)) if (!ruleKeys.has(key)) return refuse('invalid_request', 400, `rules: a rule has no ${key}: it is { channels?, labels? }`)
    const channels = rule['channels'] ?? []
    const labels = rule['labels'] ?? []
    if (!Array.isArray(channels) || !channels.every((channel) => typeof channel === 'string' && channelOrSubtree.test(channel))) return refuse('invalid_request', 400, 'rules: channels is a list of channels, or subtrees such as work/')
    if (!Array.isArray(labels) || !labels.every((label) => typeof label === 'string')) return refuse('invalid_request', 400, 'rules: labels is a list of label words, such as task.blocked=jordan')
    labelFiltersOf(labels)
    return { channels: [...channels], labels: [...labels] }
  })
}

const notHeld = (id: string): never => {
  throw new RpcError(rpcCodes.notHeld, `this cmod serve holds no thread ${id}.`)
}

export type PostInput = { readonly text: string; readonly labels: Labels; readonly noSync: boolean; readonly key: string | null; readonly attachments: readonly BoardAttachment[]; readonly after?: string; readonly answers?: readonly string[] }

function answersOf(given: unknown): readonly string[] | undefined {
  if (given === undefined) return undefined
  if (!Array.isArray(given) || !given.every((id) => typeof id === 'string')) return refuse('invalid_request', 400, 'answers: the ids of the questions this message answers, as a list')
  return [...new Set(given)]
}

function idempotencyKeyOf(id: unknown): string | undefined {
  if (id !== undefined && (typeof id !== 'string' || id.length === 0 || id.length > 200)) return refuse('invalid_request', 400, 'id: an id is 1 to 200 characters')
  return id
}

function postInputOf(input: unknown, isReply: boolean): PostInput {
  const given = typeof input === 'string' ? { text: input } : typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : refuse('invalid_request', 400, 'a post is its text, or { text, labels?, noSync?, id? }')
  if (!isReply && given['after'] !== undefined) return refuse('invalid_request', 400, 'after: `after` is for replies: a new thread has nothing before it')
  const key = idempotencyKeyOf(given['id'])
  const answers = answersOf(given['answers'])
  return { text: textOf(given['text']), labels: labelsOf(given['labels']), noSync: given['noSync'] === true, key: key ?? null, attachments: attachmentsOf(given['attachments']), ...(typeof given['after'] === 'string' ? { after: given['after'] } : {}), ...(answers === undefined ? {} : { answers }) }
}

export type LocalBoard = ReturnType<typeof createLocalBoard>

type Page = { readonly limit: number; readonly bound: readonly [number, string] | undefined }

export function createLocalBoard(options: BoardOptions) {
  const { store, now, after, authorOf, onWrite } = options
  const actorOf = (as: string | null): Acting => {
    const by = byOf(as)
    return { by, author: authorOf(by.actor) }
  }
  const device: Holder = { kind: 'device', device: deviceKeyOf(options.device) }
  const { database } = options
  const stream = createStream(database, device.device)
  const index = database.index((body) => textOfEntry(body as unknown as BoardEntry))
  const deviceTag = deviceTagOf(device.device)
  const place: Held = { holder: device, log: emptyLog(options.canon) }
  const held = new Map<string, Held>([[device.device, place]])
  let lastKey = ''

  const heldOf = (holder: Holder): Held => (holder.kind === 'provider' ? notHeld(holderKey(holder)) : place)

  const holderOfMessage = (id: string): Held | undefined => (place.log.messages.has(id) ? place : undefined)

  const homeOf = (id: string): Holder | undefined => holderOfMessage(id)?.holder

  const heldFor = (id: string): Held => holderOfMessage(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)

  const messageIn = (log: Log, id: string): Message => log.messages.get(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)

  const isoNow = () => new Date(now()).toISOString()

  const claimGraceMs = 5 * 60_000
  const claimRecheckMs = 30_000
  const ownClaims = new Set<string>()
  const lapsedElsewhere = new Set<() => unknown>()

  const newestOfAnother = async (source: BoardSource): Promise<string | undefined> => {
    const { sequence } = await source.info()
    for (let back = 100; ; back *= 10) {
      const since = Math.max(0, sequence - back)
      const found = (await source.changes({ since, prefix: 'e/' })).findLast(({ document }) => !stream.isOwn(document.id))
      if (found !== undefined || since === 0) return found?.document.id
    }
  }

  const isWhole = async (): Promise<boolean> => {
    if (options.sources === undefined) return true
    const answers = await Promise.allSettled((await options.sources()).map(newestOfAnother))
    for (const each of answers) if (each.status === 'rejected') options.report?.(new Error("did not read another computer's Board, so its lapsed claims wait", { cause: each.reason }))
    const heard = answers.flatMap((each) => (each.status === 'fulfilled' ? [each.value] : []))
    return heard.length > 0 && heard.every((id) => id === undefined || database.get(id) !== null)
  }

  const freeLapsed = async () => {
    const due = [...lapsedElsewhere]
    try {
      if (!(await isWhole())) return
      for (const free of due) {
        lapsedElsewhere.delete(free)
        await free()
      }
    } finally {
      if (lapsedElsewhere.size > 0) after(claimRecheckMs, freeLapsed)
    }
  }

  const freeOnceWhole = (free: () => unknown) => {
    lapsedElsewhere.add(free)
    if (lapsedElsewhere.size === 1) after(0, freeLapsed)
  }

  const timeClaims = (entries: readonly BoardEntry[]) => {
    for (const entry of entries) if (entry.type === 'task.claimed' || entry.type === 'task.renewed') expireAt(place, entry.payload.id, entry.payload.epoch, entry.payload.until, Math.max(Date.parse(entry.payload.until) - now(), leaseRange[0] * 1000))
  }

  const byKey = (one: { readonly id: string }, other: { readonly id: string }) => (one.id < other.id ? -1 : one.id > other.id ? 1 : 0)

  const postKeys = new Map<string, string>()
  const notePosts = (entries: readonly Streamed<BoardEntry>[]) => {
    for (const { id, entry } of entries) {
      if (entry.type === 'message.posted') postKeys.set(entry.payload.id, id)
      if ((entry.type === 'task.claimed' || entry.type === 'task.renewed') && stream.isOwn(id)) ownClaims.add(`${entry.payload.id}/${entry.payload.epoch}`)
    }
  }

  const refold = () => {
    const canon = options.canon
    const known = new Map<string, string>()
    const log = emptyLog(canon === undefined ? undefined : (actor) => known.get(actor) ?? (known.set(actor, canon(actor)).get(actor) as string))
    let newest = ''
    for (const each of stream.each<BoardEntry>('e/')) {
      foldEntry(log, { ...each.entry, seq: each.sequence })
      notePosts([each])
      newest = each.id
    }
    place.log = canon === undefined ? log : { ...log, canon }
    lastKey = newest
    stream.observe([lastKey])
  }

  const taken = <Key, Value>(into: Map<Key, Value>, from: Map<Key, Value>) => {
    for (const [key, value] of from) into.set(key, value)
  }

  // An entry that arrives late changes its own thread, so only that thread is folded again, with the entries of no thread. An entry of no thread, or an answer from another thread, reaches further.
  const refoldThreads = (late: readonly Streamed<BoardEntry>[]): boolean => {
    const { log } = place
    const threads = new Set<string>()
    for (const { entry } of late) {
      const thread = threadOfEntry(entry)
      if (thread === undefined) return false
      threads.add(thread)
    }
    const scratch = emptyLog(options.canon)
    const held = ['', ...threads].flatMap((thread) => log.threadSequences.get(thread) ?? [])
    for (const each of stream.get<BoardEntry>([...held, ...late.map(({ sequence }) => sequence)])) foldEntry(scratch, { ...each.entry, seq: each.sequence })
    const answeredOutside = [...scratch.settled.keys()].some((id) => !scratch.messages.has(id)) || [...scratch.messages.keys()].some((id) => (log.settled.get(id)?.length ?? 0) > (scratch.settled.get(id)?.length ?? 0))
    if (answeredOutside) return false
    taken(log.settled, scratch.settled)
    taken(log.messages, scratch.messages)
    taken(log.threads, scratch.threads)
    taken(log.edits, scratch.edits)
    taken(log.labelChanges, scratch.labelChanges)
    taken(log.adopted, scratch.adopted)
    taken(log.touched, scratch.touched)
    taken(log.answers, scratch.answers)
    for (const thread of threads) log.threadSequences.set(thread, scratch.threadSequences.get(thread) ?? [])
    for (const [alias, id] of scratch.aliases) if (!log.aliases.has(alias)) log.aliases.set(alias, id)
    for (const message of scratch.messages.values()) {
      if (message.task?.claim) log.claimed.add(message.id)
      else log.claimed.delete(message.id)
    }
    log.seq = Math.max(log.seq, scratch.seq)
    return true
  }

  const foldIn = (arrived: readonly Streamed<BoardEntry>[]): BoardEntry[] => {
    const sorted = [...arrived].sort(byKey)
    const entries = sorted.map(({ sequence, entry }) => ({ ...entry, seq: sequence }))
    const first = sorted[0]
    if (first === undefined) return entries
    if (first.id > lastKey) for (const entry of entries) foldEntry(place.log, entry)
    else if (!refoldThreads(sorted)) {
      refold()
      return entries
    }
    notePosts(sorted)
    const newest = sorted.at(-1)?.id ?? lastKey
    if (newest > lastKey) lastKey = newest
    return entries
  }

  const write = async (target: Held, written: readonly Written[], quiet = false): Promise<BoardEntry[]> => {
    const at = isoNow()
    const entries = foldIn(stream.append('e', written.map((each) => ({ ...each, at: each.at ?? at }) as BoardEntry)))
    timeClaims(entries)
    if (!quiet) await onWrite(target.holder, entries, true)
    return entries
  }

  const titleOf = titlesIn(() => [place.log])
  const shownText: TextOf = (post) => textsOf(stream, [post])(post)
  const views = (messages: readonly Message[]) => {
    const texts = textsOf(stream, messages)
    return messages.map((message) => messageView(message, texts(message), authorOf, titleOf))
  }
  const view = (message: Message) => views([message])[0]!

  const searching = (needle: string) => {
    const wanted = needle.toLowerCase()
    const placing = new Set([...place.log.artifacts.values()].filter((held) => held.text.toLowerCase().includes(wanted)).map((held) => held.id))
    return { terms: [wanted, ...placing], holds: (text: string) => text.toLowerCase().includes(wanted) || (placing.size > 0 && artifactsIn(text).some((id) => placing.has(id))) }
  }

  const postsHolding = (wanted: readonly (readonly string[])[]): Holding => {
    const groups = wanted.map((alternatives) => alternatives.map(searching))
    const candidates = groups.map((group) => {
      const found = group.flatMap(({ terms }) => terms).map((term) => index.search(term))
      return found.every((each) => each !== undefined) ? new Set(found.flat()) : undefined
    })
    return (posts) => {
      const asked = posts.filter((message) => message.textAt !== 0 && candidates.every((each) => each?.has(message.textAt) ?? true))
      const texts = textsOf(stream, asked)
      const holding = new Set(asked.filter((message) => groups.every((group) => group.some(({ holds }) => holds(texts(message))))))
      return (message) => holding.has(message)
    }
  }

  const termsOf = (text: string) =>
    (text.toLowerCase().match(/"[^"]*"?|[^\s"]+/g) ?? []).flatMap((piece) => {
      const isQuoted = piece.startsWith('"')
      const isBeginning = !isQuoted && piece.length > 1 && piece.endsWith('*')
      const word = isQuoted ? piece.replaceAll('"', '') : isBeginning ? piece.slice(0, -1) : piece
      return word === '' ? [] : [{ word, isQuoted, isBeginning }]
    })

  const searchSteps = (text: string): (() => { readonly holding: Holding; readonly near: readonly string[] } | undefined)[] => {
    const terms = termsOf(text)
    return [
      () => ({ holding: postsHolding([[text]]), near: [] }),
      () => (terms.length === 1 && terms[0]!.word === text.toLowerCase() ? undefined : { holding: postsHolding(terms.map(({ word }) => [word])), near: [] }),
      () => {
        const nearby = terms.map(({ word, isQuoted, isBeginning }) => (isQuoted ? [] : index.near(word, isBeginning)))
        return nearby.every((each) => each.length === 0) ? undefined : { holding: postsHolding(terms.map(({ word }, at) => [word, ...nearby[at]!])), near: nearby.flat() }
      },
    ]
  }

  const sessionMention = /@\[person\+person\]\+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})|(?<![\w@.-])@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![\w-])/gi

  /** `#th_…`, `#channel:…`, `#project:…`, and `#time:…` become their `@` forms, because a `#` only starts a hashtag. */
  const atted = (part: string): string => references(part).reduceRight((text, { start }) => (text[start] === '#' ? `${text.slice(0, start)}@${text.slice(start + 1)}` : text), part)

  const bracketMention = /@\[person\+([^\]\s/]+)(\/[^\]\s]+)?\]/g

  const settled = (log: Log, text: string, refusesNobody = true): string => {
    const known = new Map<string, string[]>()
    for (const message of log.messages.values()) {
      if (namedAccountOf(message.by.actor) !== undefined) continue
      const handle = authorOf(message.by.actor).handle.toLowerCase()
      const ids = known.get(handle) ?? []
      if (!ids.includes(message.by.actor)) known.set(handle, [...ids, message.by.actor])
    }
    const posters = new Set([...known.values()].flat())
    const bracketed = (whole: string, name: string, behind = ''): string => {
      if (agentIdShape.test(name) || posters.has(`${person}+${name}`)) return whole
      const ids = known.get(name.toLowerCase())
      const target = ids?.length === 1 ? ids[0] : options.resolve?.(name)
      return target !== undefined ? `@[${target}${behind}]` : refusesNobody ? nobody(whole) : whole
    }
    const parts = text.split(/(```[\s\S]*?```|`[^`]*`)/)
    const out = parts.map((part, index) =>
      index % 2 === 1
        ? part
        : atted(part.replace(sessionMention, (_whole, typed: string | undefined, bare: string | undefined) => `@[person+${(typed ?? bare) as string}]`).replace(bracketMention, bracketed).replace(/(?<![\w@.-])@([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?(?:\/[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)*)(?![a-z0-9_/-]|\.[a-z0-9]|:\S)/gi, (whole, handle: string) => {
            const ids = known.get(handle.toLowerCase())
            if (ids !== undefined) return ids.length === 1 ? `@[${ids[0] as string}]` : whole
            const target = handle.includes('/') ? undefined : options.resolve?.(handle)
            return target === undefined ? whole : `@[${target}]`
          })),
    )
    const result = out.join('')
    return result.length > textMax ? text : result
  }

  const caller = (as: string | null) => {
    const acting = actorOf(as)
    return { acting, filterCaller: { actor: acting.by.actor, handle: acting.author.handle, viewer: canonOf(acting.by.actor) } }
  }

  const replayed = (log: Log, input: PostInput, place: { readonly channel: string; readonly re: string | null; readonly replyTo: string | null }, by: By): Message | undefined => {
    if (input.key === null) return undefined
    const found = [...log.messages.values()].find((message) => message.key === input.key)
    if (found === undefined) return undefined
    if (found.channel !== place.channel || found.re !== place.re || found.replyTo !== place.replyTo || found.by.actor !== by.actor) return refuse('duplicate_id', 409, 'that id was already used for a different write')
    return found
  }

  const posted = (place: Held, acting: Acting, payload: { readonly channel: string; readonly re: string | null; readonly replyTo: string | null; readonly input: PostInput; readonly schedule?: { readonly id: string; readonly n: number } }): Written & Pick<PostedEntry, 'payload'> => ({
    type: 'message.posted',
    payload: {
      id: payload.re === null ? newThreadId() : isThreadId(payload.re) ? replyIdOf(threadIdOf(payload.re), stream.next(), deviceTag) : formatId(place.holder, stream.next()),
      key: payload.input.key,
      channel: payload.channel,
      text: payload.schedule === undefined ? settled(place.log, payload.input.text) : payload.input.text,
      re: payload.re,
      replyTo: payload.replyTo,
      labels: { ...hashtagChanges(payload.input.text, payload.input.labels).set, ...payload.input.labels },
      noSync: payload.input.noSync,
      ...(payload.input.attachments.length === 0 ? {} : { attachments: payload.input.attachments }),
      by: acting.by,
      ...(payload.schedule === undefined ? {} : { schedule: payload.schedule }),
      ...(acting.by.actor === person ? answeringOf(place.log, payload.re === null ? undefined : place.log.messages.get(payload.re), payload.replyTo, payload.input.answers) : {}),
    },
  })

  const refuseAnswersElsewhere = (log: Log, answers: readonly string[] = [], isThere: (asked: Message) => boolean, where: string): void => {
    for (const id of answers) if (!isThere(messageIn(log, id))) refuse('invalid_request', 400, `answers: #${id} is in another ${where}`)
  }

  // A post lists a closed direct message again.
  const reopened = async (channel: string, acting: Acting) => {
    if (directMembers(channel) !== undefined && channelStates().get(channel)?.archived === true) await channelWrite({ type: 'channel.unarchived', payload: { channel, by: acting.by } })
  }

  const send = async (acting: Acting, target: { readonly channel: string } | { readonly re: string }, input: PostInput, schedule?: { readonly id: string; readonly n: number }): Promise<Message> => {
    await options.ready?.(input.text)
    if ('channel' in target) {
      postable(target.channel)
      const place = heldOf(device)
      const again = replayed(place.log, input, { channel: target.channel, re: null, replyTo: null }, acting.by)
      if (again !== undefined) return again
      await reopened(target.channel, acting)
      refuseAnswersElsewhere(place.log, input.answers, (asked) => asked.channel === target.channel, 'channel')
      const post = posted(place, acting, { channel: target.channel, re: null, replyTo: null, input, ...(schedule === undefined ? {} : { schedule }) })
      const { id, answers } = post.payload
      const [entry] = await write(place, [post, ...(schedule === undefined && answers !== undefined ? answeredBlockers(acting, { id, root: id, actor: acting.by.actor, replyTo: null }, new Set(answers)) : [])])
      for (const answered of answers ?? []) await unblockedByAnswer(answered, acting)
      return messageIn(place.log, (entry as PostedEntry).payload.id)
    }
    const place = heldFor(target.re)
    const named = messageIn(place.log, target.re)
    const root = rootOf(place.log, named.id) as Message
    const where = { channel: root.channel, re: root.id, replyTo: named.id === root.id ? null : named.id }
    const again = replayed(place.log, input, where, acting.by)
    if (again !== undefined) return again
    await reopened(root.channel, acting)
    if (input.after !== undefined) {
      const ids = [root.id, ...(place.log.threads.get(root.id) ?? [])]
      if (!ids.includes(input.after)) return refuse('invalid_after', 400, `after names no message in #${root.id}'s thread`)
      const newer = ids.slice(ids.indexOf(input.after) + 1)[0]
      if (newer !== undefined) return refuse('newer_message', 409, `#${newer} came after #${input.after}`)
    }
    refuseAnswersElsewhere(place.log, input.answers, (asked) => (asked.re ?? asked.id) === root.id, 'thread')
    const reply = posted(place, acting, { ...where, input, ...(schedule === undefined ? {} : { schedule }) })
    const ended = acting.by.actor === person ? new Set(reply.payload.answers) : pendingOf(acting, root)
    const [entry] = await write(place, [reply, ...(schedule === undefined ? answeredBlockers(acting, { id: reply.payload.id, root: root.id, actor: acting.by.actor, replyTo: where.replyTo }, ended) : [])])
    return messageIn(place.log, (entry as PostedEntry).payload.id)
  }

  const ownTask = (log: Log, id: string): Message & { task: Task } => {
    const message = messageIn(log, id)
    if (message.task === undefined) return refuse('not_a_task', 404, `#${id} isn't a task`)
    return message as Message & { task: Task }
  }

  // A thread to close or reopen: a task, or a plain post. A reply and a deleted thread are neither.
  const closable = (log: Log, id: string): Message => {
    const message = messageIn(log, id)
    if (message.re !== null) return refuse('not_a_thread', 400, `#${id} is a reply, and only a thread closes`)
    if (message.deleted) return refuse('message_not_found', 404, `message not found: #${id}`)
    return message
  }

  const lapsed = (task: Task) => task.state === 'claimed' && task.claim !== null && Date.parse(task.claim.until) <= now()
  const claimantOf = (task: Task) => (task.claim === null ? '' : `${authorOf(task.claim.actor).name} (${task.claim.actor.slice(task.claim.actor.indexOf('+') + 1)})`)
  const stateNow = (task: Task) => (lapsed(task) ? 'ready' : task.state)

  const labelChangesOf = (log: Log, id: string): BoardLabelChange[] => (log.labelChanges.get(id) ?? []).map((change) => ({ ...change, by: { ...change.by } }))

  const renewAheadMs = 10_000

  const expireAt = (target: Held, id: string, epoch: number, until: string, leaseMs: number) => {
    const isOwn = ownClaims.has(`${id}/${epoch}`)
    const graceMs = isOwn ? 0 : claimGraceMs
    const current = () => {
      const task = target.log.messages.get(id)?.task
      return task === undefined || task.state !== 'claimed' || task.epoch !== epoch || task.claim === null ? undefined : task.claim
    }
    const expire = () => {
      const claim = current()
      if (claim === undefined || Date.parse(claim.until) + graceMs - now() > 1000) return
      const assignee = target.log.messages.get(id)?.task?.for ?? claim.actor
      return write(target, [{ type: 'task.expired', payload: { id, thread: id, epoch } }, { type: 'task.ready', payload: { id, thread: id, for: assignee } }])
    }
    after(Math.max(Date.parse(until) - now() - renewAheadMs, 0), async () => {
      const claim = current()
      if (claim === undefined || Date.parse(claim.until) !== Date.parse(until)) return undefined
      after(Math.max(Date.parse(until) + graceMs - now(), 0), isOwn ? expire : () => freeOnceWhole(expire))
      const profile = claim.actor.startsWith(`${person}+`) ? claim.actor.slice(person.length + 1) : undefined
      if (profile !== undefined && (await options.works?.(profile)) === true) {
        await write(target, [{ type: 'task.renewed', payload: { id, thread: id, epoch, until: new Date(now() + leaseMs).toISOString(), by: byOf(profile) } }])
      }
      return undefined
    })
  }

  const fenced = (task: Task, id: string, proof: Proof) => {
    if (task.state !== 'claimed' || task.epoch !== proof.epoch || task.claim === null || Date.parse(task.claim.until) <= now() || !sameHash(proof.token, task.claim.token)) return refuse('claim_lost', 409, `this claim on #${id} is over: claim it again`)
  }

  const endOf = (thread: string): string | undefined => {
    const root = place.log.messages.get(thread)
    if (root?.deleted === true) return 'was deleted'
    if (root?.closed !== undefined) return root.closed.as === 'completed' ? 'is completed' : 'was canceled'
    if (root?.task === undefined || !finished(root.task.state)) return undefined
    return root.task.state === 'completed' ? 'is completed' : `${root.task.state === 'failed' ? 'failed' : 'was canceled'}${root.task.reason === null ? '' : `: ${root.task.reason}`}`
  }

  const unblockedBy = (acting: Acting, ends: (blocker: Blocker, task: Message & { task: Task }) => boolean, because?: string, isFree: (task: Message) => boolean = () => true): Written[] =>
    [...place.log.messages.values()].flatMap((message): Written[] => {
      if (message.task === undefined || message.deleted || finished(message.task.state)) return []
      const task = message as Message & { task: Task }
      const removed = task.task.blockedBy.filter((blocker) => ends(blocker, task)).map(keyOf)
      if (removed.length === 0) return []
      const named = { id: task.id, thread: task.id }
      const why = because === undefined ? {} : { because }
      const isReady = task.task.state === 'waiting' && removed.length === task.task.blockedBy.length && isFree(task)
      return [{ type: 'task.blockedByRemoved', payload: { ...named, removed, by: acting.by, ...why } }, ...(isReady ? [{ type: 'task.ready', payload: { ...named, for: task.task.for, ...why } } as Written] : [])]
    })

  const endedBlockers = (acting: Acting, thread: string, because?: string): Written[] =>
    unblockedBy(acting, (blocker) => (blocker.kind === 'thread' && blocker.thread === thread) || (blocker.kind === 'reply' && rootOf(place.log, blocker.reply)?.id === thread), because)

  const pendingOf = (acting: Acting, root: Message): ReadonlySet<string> =>
    new Set(questionsOf(place.log, root).filter((each) => canonOf(each.by) === canonOf(acting.by.actor) && place.log.settled.get(each.post)?.some(({ at, isPending }) => isPending === true && at >= each.since) === true).map((each) => each.post))

  const answeredBlockers = (acting: Acting, post: Post, ended: ReadonlySet<string>): Written[] =>
    unblockedBy(
      acting,
      (blocker, task) => {
        if (blocker.kind === 'person') {
          const waited = questionsOf(place.log, task).filter((each) => blocker.isAsked === true || each.isBlock === true)
          return waited.length > 0 && waited.every((each) => ended.has(each.post))
        }
        if (blocker.kind === 'agent') return task.id === post.root && canonOf(post.actor) === canonOf(blocker.agent)
        const asked = blocker.kind === 'reply' ? place.log.messages.get(blocker.reply) : undefined
        return asked !== undefined && isAnswer(place.log, asked, post, canonOf)
      },
      undefined,
      (task) => questionsOf(place.log, task).every((each) => ended.has(each.post)),
    )

  const claimEntries = (task: Message & { task: Task }, acting: Acting, lease: number, token: string): { readonly entries: Written[]; readonly until: string; readonly epoch: number } => {
    const until = new Date(now() + Math.min(lease, leaseRange[1]) * 1000).toISOString()
    const epoch = task.task.epoch + 1
    const expired: Written[] = task.task.state === 'claimed' ? [{ type: 'task.expired', payload: { id: task.id, thread: task.id, epoch: task.task.epoch } }] : []
    return { entries: [...expired, { type: 'task.claimed', payload: { id: task.id, thread: task.id, epoch, until, token: hashOf(token), by: acting.by } }], until, epoch }
  }

  const claimed = (place: Held, id: string, epoch: number, token: string, until: string): BoardClaim => ({ task: view(messageIn(place.log, id)), epoch, token, until })

  const canonOf = options.canon ?? ((actor: string) => actor)

  const assignedTo = (task: Task, by: By) => task.for !== null && (canonOf(by.actor) === canonOf(task.for) || canonOf(by.actor).startsWith(`${canonOf(task.for)}/`))

  const agentIdShape = /^(?:ag_[a-z0-9]+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/.+)?$/

  const nobody = (typed: string) => refuse('invalid_request', 400, `${typed}: no agent of that id, short id, or name has posted on the Board. Name its id, such as person+ag_...`)

  // What a caller typed to name an agent: its whole id, even before its first post, or its short id or its name, in any case, as the agents that posted here hold it. A poster that is no agent, such as the cmod program, answers to its id after that.
  const agentNamed = (typed: string): string => {
    const wanted = (typed.startsWith(`${person}+`) ? typed.slice(person.length + 1) : typed).trim().toLowerCase()
    if (wanted === person) return person
    const posters = [...new Set([...[...place.log.messages.values()].map((message) => message.by.actor), ...place.log.agents.keys()])].filter((actor) => actor !== person)
    const agents = posters.filter((actor) => agentIdShape.test(actor.slice(person.length + 1)))
    if (agents.includes(`${person}+${wanted}`)) return `${person}+${wanted}`
    const found = agents.filter((actor) => [authorOf(actor).handle, authorOf(actor).name].some((word) => word.toLowerCase() === wanted))
    if (found.length === 1) return found[0] as string
    if (found.length === 0 && posters.includes(`${person}+${wanted}`)) return `${person}+${wanted}`
    if (found.length === 0 && agentIdShape.test(wanted)) return namedActor(wanted)
    if (found.length === 0) return nobody(typed)
    return refuse('invalid_request', 400, `${typed}: ${found.length} agents have that name. Name one by its id: ${found.join(', ')}`)
  }

  const actorIdOf = (value: string | null): string | null => (value === null ? null : agentNamed(value))

  const causesFor = (value: unknown, self: string | null): Cause[] => causesOf(value, self, { log: place.log, device: device.device, authorOf, actorOf: agentNamed, endOf })

  const blockerKeysOf = (value: unknown): string[] =>
    (Array.isArray(value) ? value : [value]).map((each) => {
      if (typeof each === 'object' && each !== null && typeof (each as Record<string, unknown>)['check'] === 'string') return `check:${(each as { readonly check: string }).check}`
      if (typeof each !== 'string' || each.trim() === '') return refuse('invalid_request', 400, 'by: name a person, an agent, a thread, a reply, or a check')
      const named = each.trim().replace(/^[#@]/, '')
      if (named === person || named.toLowerCase() === authorOf(person).handle.toLowerCase()) return person
      return place.log.messages.has(named) || named.startsWith('th_') ? named : canonOf(agentNamed(named))
    })

  const checkedViews = new WeakMap<readonly ChannelRule[], WeakMap<Message, { readonly touched: number | undefined; readonly isMatch: boolean }>>()

  const allThreads = (filters: readonly Filters[], filterCaller: { readonly actor: string; readonly handle: string; readonly viewer: string }, keeps: (root: string) => boolean = () => true, view?: readonly ChannelRule[], page?: Page, step?: { readonly holding: Holding; readonly except: readonly Holding[] }) => {
    const checked = view === undefined ? undefined : (checkedViews.get(view) ?? new WeakMap<Message, { readonly touched: number | undefined; readonly isMatch: boolean }>())
    if (view !== undefined && checked !== undefined) checkedViews.set(view, checked)
    const asksLabels = filters.some((each) => each.label !== undefined)
    const searched = filters.find((each) => each.text !== undefined)?.text
    const holdingIn = searched === undefined ? undefined : (step?.holding ?? postsHolding([[searched]]))
    let wanted = page === undefined || holdingIn === undefined ? Number.POSITIVE_INFINITY : page.limit + 1
    const placeOf = (log: Log, root: string) => ({ at: Date.parse((log.messages.get(log.threads.get(root)?.at(-1) ?? root) as Message).createdAt), id: root })
    const isOnPage = (log: Log, root: string) => page?.bound === undefined || byPlace(placeOf(log, root), { at: page.bound[0], id: page.bound[1] }) < 0
    const rootsOf = (log: Log) => (holdingIn === undefined ? [...log.threads.keys()] : [...log.threads.keys()].map((root) => placeOf(log, root)).sort((left, right) => byPlace(right, left)).map(({ id }) => id))
    return [...held.values()].flatMap((place) =>
      rootsOf(place.log).flatMap((rootId) => {
        if (wanted === 0 || !keeps(rootId) || !isOnPage(place.log, rootId)) return []
        const root = place.log.messages.get(rootId) as Message
        if (searched === undefined && !isListedFor(root.channel, filterCaller.viewer)) return []
        const touched = place.log.touched.get(rootId)
        const known = checked?.get(root)
        const isKnown = known !== undefined && known.touched === touched
        if (isKnown && !known.isMatch) return []
        const thread = threadOf(place.log, root)
        if (!isKnown) {
          const rooted = asksLabels ? wordsOf(root) : undefined
          const posts = [root, ...thread.replies]
          const isFound = (holding?: Holding) => {
            const holdsText = holding?.(posts)
            return posts.some((message) => filters.some((each) => matches(message, root, each, filterCaller, authorOf, rooted, holdsText)))
          }
          const isMatch = !root.deleted && isFound(holdingIn) && !step?.except.some(isFound)
          checked?.set(root, { touched, isMatch })
          if (!isMatch) return []
        }
        wanted -= 1
        const last = thread.replies.at(-1)
        return [{ thread, at: Date.parse((last ?? root).createdAt), last }]
      }),
    )
  }

  const headCursor = (): Cursor => Object.fromEntries([...held.entries()].map(([key, place]) => [key, place.log.seq]))

  const pageKey = (at: number, id: string) => `${at}.${id}`
  const stepsOfPages = new WeakMap<BoardThreads, readonly number[]>()

  const parsePage = (text: string): readonly [number, string] => {
    const dot = text.indexOf('.')
    const at = Number(text.slice(0, dot))
    if (dot <= 0 || !Number.isSafeInteger(at)) return refuse('invalid_cursor', 400, `${text} isn't a page of threads on this board`)
    return [at, text.slice(dot + 1)]
  }

  const byPlace = (left: { readonly at: number; readonly id: string }, right: { readonly at: number; readonly id: string }) => left.at - right.at || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)

  const claimedTasksOf = () =>
    [...held.values()].flatMap((place) => [...place.log.claimed].flatMap((id) => {
      const message = place.log.messages.get(id)
      return message?.task !== undefined && !message.deleted ? [{ place, message: message as Message & { task: Task } }] : []
    }))

  const tasksOf = () => [...held.values()].flatMap((place) => [...place.log.messages.values()].filter((message): message is Message & { task: Task } => message.task !== undefined && !message.deleted).map((message) => ({ place, message })))

  const assignedToBlocker = (task: Message & { task: Task }, acting: Acting): Written[] => (task.task.for === null && acting.by.profile !== null ? [{ type: 'task.assigned', payload: { id: task.id, thread: task.id, for: acting.by.actor, by: acting.by } }] : [])

  const blockedBy = (place: Held, task: Message & { task: Task }, acting: Acting, reason: string, kind: string | null, message: string | null) => write(place, [{ type: 'task.blocked', payload: { id: task.id, thread: task.id, kind, reason, message, by: acting.by } }, ...assignedToBlocker(task, acting)])

  const unblocked = (place: Held, task: Message & { task: Task }, acting: Acting) => {
    return write(place, [{ type: 'task.unblocked', payload: { id: task.id, thread: task.id, by: acting.by } }])
  }

  const unblockedByAnswer = async (id: string, acting: Acting) => {
    const place = heldFor(id)
    const root = rootOf(place.log, id) as Message
    const kind = root.task?.state === 'blocked' ? root.task.blocked?.kind : undefined
    const held = questionsOf(place.log, root).find((each) => each.isBlock === true)
    if (root.task !== undefined && kind !== undefined && kind !== null && kind !== 'edited' && (kind === 'jordan' ? held !== undefined && isSettled(place.log, postsIn(place.log, root), held) : acting.by.profile === kind)) await unblocked(place, root as Message & { task: Task }, acting)
  }

  const channelStates = () => heldOf(device).log.channels

  const isMessageId = (path: string) => [...held.values()].some((place) => place.log.messages.has(path))

  const postable = (channel: string) => {
    if (channelStates().get(channel)?.rules != null) return refuse('channel_is_query', 400, `${channel} shows threads from other channels; post to one of them`)
    if (isMessageId(channel)) return refuse('channel_is_message', 400, `${channel} is a message; reply to it with cmod board reply ${channel}`)
  }

  const ruleFilters = (base: Filters, rules: readonly ChannelRule[]): Filters[] => {
    const rest = Object.fromEntries(Object.entries(base).filter(([key]) => key !== 'channel')) as Filters
    return rules.flatMap((rule) => (rule.channels.length === 0 ? [undefined] : rule.channels).map((channel) => ({ ...rest, ...(channel === undefined ? {} : { channel }), label: [...(base.label ?? []), ...labelFiltersOf(rule.labels)] })))
  }

  const filtersFor = (base: Filters): Filters[] => {
    const rules = base.channel === undefined ? undefined : channelStates().get(base.channel)?.rules
    return rules == null ? [base] : ruleFilters(base, rules)
  }

  const anyone = { actor: '', handle: '', viewer: person }

  const channelRows = (): { readonly row: BoardChannel; readonly isArchived: boolean }[] => {
    const states = channelStates()
    const posted = new Map<string, { messages: number; threads: number; last: number }>()
    for (const place of held.values())
      for (const message of place.log.messages.values()) {
        if (message.deleted) continue
        const row = posted.get(message.channel) ?? { messages: 0, threads: 0, last: 0 }
        row.messages += 1
        if (message.re === null) row.threads += 1
        row.last = Math.max(row.last, Date.parse(message.createdAt))
        posted.set(message.channel, row)
      }
    return [...new Set([...posted.keys(), ...states.keys()])]
      .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
      .map((path) => {
        const state = states.get(path)
        const isArchived = state?.archived === true
        if (state?.rules != null) {
          const newest = Math.max(0, ...allThreads(ruleFilters({}, state.rules), anyone, undefined, state.rules).map((each) => each.at))
          return { row: { path, rules: state.rules.map((rule) => ({ channels: [...rule.channels], labels: [...rule.labels] })), ...(newest === 0 ? {} : { lastIndex: newest }) }, isArchived }
        }
        const counted = posted.get(path)
        const members = directMembers(path)
        return { row: { path, ...(members === undefined ? {} : { members: [...members] }), ...(counted === undefined ? { messages: 0, threads: 0 } : { lastIndex: counted.last, messages: counted.messages, threads: counted.threads }) }, isArchived }
      })
  }

  const channelOn = (path: string) => channelRows().find((each) => each.row.path === path) ?? refuse('channel_not_found', 404, `channel not found: ${path}`)

  const channelWrite = (entry: Written) => write(heldOf(device), [entry])

  const importFiles = async () => {
    const linesIn = async (folder: string, files: readonly string[]) => ((await Promise.all(files.map((file) => readLines(join(folder, file))))).flat() as BoardEntry[]).sort((one, other) => one.seq - other.seq)
    const boardFolder = join(store, 'board')
    const holders = [await linesIn(boardFolder, (await listLineFiles(boardFolder)).filter((file) => file.includes('/') || file === 'channels.jsonl'))]
    const bySession = new Map<string, string[]>()
    for (const file of (await listLineFiles(join(store, 'sessions'))).filter((each) => each.split('/')[1] === 'threads')) bySession.set(file.split('/')[0] ?? '', [...(bySession.get(file.split('/')[0] ?? '') ?? []), file])
    for (const files of bySession.values()) holders.push(await linesIn(join(store, 'sessions'), files))
    const merged: BoardEntry[] = []
    const at = holders.map(() => 0)
    for (;;) {
      let pick = -1
      holders.forEach((lines, index) => {
        const head = lines[at[index] ?? 0]
        if (head !== undefined && (pick === -1 || head.at < (holders[pick]?.[at[pick] ?? 0]?.at ?? ''))) pick = index
      })
      if (pick === -1) break
      merged.push(holders[pick]?.[at[pick] ?? 0] as BoardEntry)
      at[pick] = (at[pick] ?? 0) + 1
    }
    stream.append('e', merged.map(({ seq: _seq, ...entry }) => entry))
    const folder = join(store, 'attachments')
    for (const name of (await readdir(folder).catch(ifMissing([] as string[]))).filter((each) => each.endsWith('.json'))) {
      const attachment = JSON.parse(await readFile(join(folder, name), 'utf8')) as BoardAttachment
      if (database.get(attachmentKey(attachment.id)) !== null) continue
      database.put({ id: attachmentKey(attachment.id), body: { attachment, data: (await readFile(join(folder, attachment.id))).toString('base64') }, base: null })
    }
  }

  const attachmentKey = (id: string) => `a/${id}`
  type Stored = { readonly attachment: BoardAttachment; readonly data?: string; readonly at?: string; readonly on?: string }
  const storedOf = (id: string): Stored => {
    const found = attachmentShape.test(id) ? database.get<Stored>(attachmentKey(id)) : null
    return found === null ? refuse('attachment_not_found', 404, `attachment not found: ${id}`) : found.body
  }
  const lookOf = (value: unknown): Look | null => {
    if (value === null) return null
    if (typeof value !== 'object' || Array.isArray(value)) return refuse('invalid_request', 400, 'look: { color, icon, picture }, or null')
    const given = value as Record<string, unknown>
    for (const key of Object.keys(given)) if (key !== 'color' && key !== 'icon' && key !== 'picture') return refuse('invalid_request', 400, `${key}: a look is { color, icon, picture }`)
    const part = (key: 'color' | 'icon' | 'picture'): Look => {
      const text = given[key] ?? null
      if (text === null) return {}
      return typeof text === 'string' && text.length >= 1 && text.length <= 64 ? { [key]: text } : refuse('invalid_request', 400, `${key}: 1 to 64 characters`)
    }
    const picture = part('picture')
    if (picture.picture !== undefined) storedOf(picture.picture)
    const look = { ...part('color'), ...part('icon'), ...picture }
    return Object.keys(look).length === 0 ? null : look
  }
  const picturesCursor = 'board-pictures-released'
  const pictures = createPictures({
    store,
    device: options.device,
    now,
    after,
    report: options.report ?? (() => undefined),
    ...(options.repository === undefined ? {} : { repository: options.repository }),
    ...(options.fetchFull === undefined ? {} : { fetchFull: options.fetchFull }),
    documentOf: (id) => database.get<Stored>(attachmentKey(id))?.body,
    legacy: (since, limit) => database.changes({ since, limit, prefix: 'a/' }).flatMap(({ sequence, document }) => (document.isDeleted ? [] : [{ sequence, id: document.id.slice('a/'.length), revision: document.revision, document: document.body as PictureDocument }])),
    drop: (id, revision, attachment) => void database.put({ id: attachmentKey(id), body: { attachment: attachment as BoardAttachment }, base: revision }),
    ...(options.compact === undefined ? {} : { compact: options.compact }),
    postedAt: (id) => {
      for (const message of place.log.messages.values()) if (message.attachments.some((file) => file.id === id)) return Date.parse(message.createdAt)
      return undefined
    },
    cursor: { get: () => Number(database.getLocal(picturesCursor) ?? 0), set: (sequence) => database.putLocal(picturesCursor, sequence) },
  })

  const upload = async (as: string | null, file: unknown): Promise<BoardAttachment> => {
    actorOf(as)
    const given = typeof file === 'object' && file !== null ? (file as Record<string, unknown>) : refuse('invalid_request', 400, 'an upload is { data, name, type? }, with data in base64')
    if (typeof given['data'] !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(given['data'])) return refuse('invalid_request', 400, 'data: a file is its bytes in base64')
    const bytes = Buffer.from(given['data'], 'base64')
    const name = fileNameOf(given['name'])
    const id = `${device.device}-f${randomBytes(16).toString('hex')}`
    const type = mediaTypeOf(given['type'], name)
    const made = pictures.isPicture(type) ? await madeOf(bytes) : undefined
    if (made !== undefined) {
      const picture: BoardAttachment = { id, name, type: 'image/webp', size: made.full.length }
      await pictures.keep(id, made)
      database.put({ id: attachmentKey(id), body: { attachment: picture, at: isoNow() }, base: null })
      return picture
    }
    const stored: BoardAttachment = { id, name, type, size: bytes.length }
    await keepFile(stored, bytes)
    database.put({ id: attachmentKey(stored.id), body: { attachment: stored, on: options.deviceName ?? 'this computer' }, base: null })
    return stored
  }

  const filesFolder = join(store, 'files')
  const filePathOf = (file: { readonly id: string; readonly name: string }) => join(filesFolder, file.id, file.name)
  const isOwnFile = (id: string) => id.startsWith(`${device.device}-`)
  const keepFile = async (file: { readonly id: string; readonly name: string }, bytes: Uint8Array) => {
    await mkdir(join(filesFolder, file.id), { recursive: true })
    await writeFile(filePathOf(file), bytes)
  }
  const filesCursor = 'board-files-released'
  const releaseFiles = async () => {
    let since = Number(database.getLocal(filesCursor) ?? 0)
    for (;;) {
      const found = database.changes({ since, limit: 10, prefix: 'a/' })
      if (found.length === 0) return
      for (const { sequence, document } of found) {
        const body = document.body as Stored
        if (!document.isDeleted && body.data !== undefined && !pictures.isPicture(body.attachment.type) && isOwnFile(body.attachment.id)) {
          await keepFile(body.attachment, Buffer.from(body.data, 'base64'))
          database.put({ id: document.id, body: { attachment: body.attachment, on: options.deviceName ?? 'this computer' }, base: document.revision })
        }
        since = sequence
        database.putLocal(filesCursor, sequence)
      }
    }
  }
  const startFiles = () => after(filesStartMs, () => releaseFiles().catch((error: unknown) => options.report?.(new Error('the files an older cmod kept in the database were not written to files', { cause: error }))))

  // The bytes of a file: from its own folder, else from the computer that stored it, which the file then stays on here.
  const bytesOfFile = async (id: string): Promise<{ readonly attachment: BoardAttachment; readonly bytes: Buffer }> => {
    const { attachment, data, on } = storedOf(id)
    if (data !== undefined) return { attachment, bytes: Buffer.from(data, 'base64') }
    if (on === undefined) {
      const opened = await pictures.open(id)
      return opened === undefined ? refuse('attachment_not_found', 404, `picture ${id} is on no computer that answers, and R2 holds no small copy of it`) : { attachment, bytes: opened }
    }
    const here = await readFile(filePathOf(attachment)).catch(ifMissing(undefined))
    if (here !== undefined) return { attachment, bytes: here }
    const owner = on
    const fetched =
      isOwnFile(id) || options.fetchFull === undefined
        ? undefined
        : await Promise.race([options.fetchFull(id.slice(0, id.indexOf('-')), id).catch((error: unknown) => (options.report?.(new Error(`file ${attachment.name} was not fetched from ${owner}`, { cause: error })), undefined)), new Promise<undefined>((done) => after(fileWaitMs, () => done(undefined)))])
    if (fetched === undefined) return refuse('attachment_unreachable', 503, `${owner} is off, and it holds ${attachment.name}. Read it again once ${owner} is on.`)
    await keepFile(attachment, fetched)
    return { attachment, bytes: fetched }
  }

  const artifactsFolder = join(store, 'artifacts')
  const artifactFileShape = /^[0-9a-z]+-a[0-9a-f]{32}$/
  const artifactBytes = async (id: string, version: number, found: { readonly file: string; readonly on: string }): Promise<Buffer> => {
    const here = await readFile(join(artifactsFolder, found.file)).catch(ifMissing(undefined))
    if (here !== undefined) return here
    const key = found.file.slice(0, found.file.indexOf('-'))
    const answered = options.fetchFull === undefined ? undefined : await Promise.race([options.fetchFull(key, found.file).catch((error: unknown) => (options.report?.(new Error(`version ${version} of ${id} was not fetched from ${found.on}`, { cause: error })), undefined)), new Promise<undefined>((done) => after(artifactWaitMs, () => done(undefined)))])
    return answered ?? refuse('artifact_unreachable', 503, `${found.on} is off, and it holds version ${version} of ${id}. Read it again once ${found.on} is on.`)
  }
  const artifactMediaOf = (name: string): ArtifactType => (/\.html?$/i.test(name) ? 'text/html' : /\.(?:md|markdown)$/i.test(name) ? 'text/markdown' : /\.json$/i.test(name) ? 'application/json' : refuse('invalid_request', 400, `name: an artifact is an .html, .md, or .json file, not ${JSON.stringify(name)}`))
  const searchTextOf = (kind: ArtifactType, source: string): string => {
    try {
      return artifactText(kind, source)
    } catch (error) {
      return refuse('invalid_request', 400, (error as Error).message)
    }
  }
  const answeredOn = (on: unknown): AnsweredOn => {
    const { post, session } = typeof on === 'object' && on !== null ? (on as Record<string, unknown>) : {}
    if (typeof post === 'string') return { post: messageIn(heldFor(post).log, post).id }
    if (typeof session === 'string' && byOf(session).profile !== null) return { session }
    return refuse('invalid_request', 400, 'on: an answer is given on { post } or { session }')
  }
  const itemsOf = (items: unknown): Record<string, string> => {
    if (typeof items !== 'object' || items === null || Array.isArray(items) || Object.values(items).some((each) => typeof each !== 'string')) return refuse('invalid_request', 400, 'items: what was picked and written, each value a string')
    if (JSON.stringify(items).length > artifactStoreLimit) return refuse('text_too_long', 400, `items: an answer holds at most ${artifactStoreLimit.toLocaleString('en-US')} characters`)
    return items as Record<string, string>
  }
  const answersWith = (answered: readonly Answered[]) => {
    const items = new Map(stream.get<BoardEntry>(answered.map((each) => each.seq)).map(({ sequence, entry }) => [sequence, entry.type === 'artifact.answered' ? entry.payload.answer.items : {}]))
    return answered.map((each) => ({ ...answerView(each, authorOf), items: items.get(each.seq) ?? {} }))
  }
  const artifactHeld = (id: unknown): ArtifactState => {
    const found = typeof id === 'string' ? place.log.artifacts.get(id) : undefined
    return found === undefined || found.isDeleted ? refuse('artifact_not_found', 404, `artifact not found: ${String(id)}`) : found
  }
  const artifactNewest = (held: ArtifactState) => Math.max(...held.versions.keys())
  const artifactRow = (held: ArtifactState) => ({ id: held.id, title: held.title, type: held.kind, version: artifactNewest(held), by: authorOf(held.by.actor), createdAt: held.createdAt, updatedAt: held.updatedAt })

  return {
    deviceKey: device.device,
    stream,
    titleOf,
    upload,
    textOf: shownText,
    indexPage: () => index.step(),
    isIndexed: () => index.isBuilt(),
    artifactPlaced: (id: string) => {
      const held = place.log.artifacts.get(id)
      return held === undefined || held.isDeleted ? undefined : { id, title: held.title, type: held.kind, version: artifactNewest(held) }
    },
    async artifactPublish(as: string | null, input: unknown) {
      const { acting } = caller(as)
      const given = typeof input === 'object' && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : refuse('invalid_request', 400, 'an artifact is published with { data, name, title?, to?, from? }')
      const name = fileNameOf(given['name'])
      const kind = artifactMediaOf(name)
      const title = given['title'] === undefined ? undefined : typeof given['title'] === 'string' && given['title'].trim() !== '' && given['title'].length <= 200 && !given['title'].includes('\n') ? given['title'].trim() : refuse('invalid_request', 400, 'title: 1 to 200 characters on one line')
      const held = given['to'] === undefined ? undefined : artifactHeld(given['to'])
      const from = given['from']
      if (from !== undefined && (held === undefined || typeof from !== 'number' || !Number.isInteger(from))) return refuse('invalid_request', 400, 'from: the version a publish builds on, and it needs to')
      if (held !== undefined && from !== undefined && from !== artifactNewest(held)) return refuse('artifact_stale', 409, `${held.id} is at version ${artifactNewest(held)}, so a publish built on version ${String(from)} is refused. Read version ${artifactNewest(held)} and publish again from it.`)
      if (typeof given['data'] !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(given['data'])) return refuse('invalid_request', 400, 'data: a file is its bytes in base64')
      const bytes = Buffer.from(given['data'], 'base64')
      if (bytes.length > pageBytesMax) return refuse('file_too_large', 413, `data: a page is at most ${pageBytesMax / 1024 / 1024} MB`)
      const text = searchTextOf(kind, bytes.toString('utf8'))
      const file = `${device.device}-a${randomBytes(16).toString('hex')}`
      await mkdir(artifactsFolder, { recursive: true })
      await writeFile(join(artifactsFolder, file), bytes)
      const id = held?.id ?? newArtifactId()
      const version = held === undefined ? 1 : artifactNewest(held) + 1
      await channelWrite({ type: 'artifact.published', payload: { id, version, title: title ?? held?.title ?? name.replace(/\.[^.]+$/, ''), type: kind, file, on: options.deviceName ?? 'this computer', text, by: acting.by } })
      return artifactRow(artifactHeld(id))
    },
    async artifactRead(as: string | null, id: string, options?: unknown) {
      actorOf(as)
      const held = artifactHeld(id)
      const asked = typeof options === 'object' && options !== null ? (options as Record<string, unknown>)['version'] : undefined
      if (asked !== undefined && (typeof asked !== 'number' || !Number.isInteger(asked) || asked < 1)) return refuse('invalid_request', 400, 'version: a whole number from 1')
      const version = asked === undefined ? artifactNewest(held) : asked
      const found = held.versions.get(version) ?? refuse('artifact_not_found', 404, `${id} has no version ${version}`)
      const row = artifactRow(held)
      return { id, title: row.title, type: held.kind, version, text: (await artifactBytes(id, version, found)).toString('utf8') }
    },
    async artifactVersions(as: string | null, id: string) {
      actorOf(as)
      return [...artifactHeld(id).versions].sort(([one], [other]) => one - other).map(([version, each]) => ({ version, by: authorOf(each.by.actor), createdAt: each.at }))
    },
    async artifacts(as: string | null) {
      actorOf(as)
      return [...place.log.artifacts.values()].filter((held) => !held.isDeleted).sort((one, other) => other.updatedAt.localeCompare(one.updatedAt)).map(artifactRow)
    },
    async artifactDelete(as: string | null, id: string) {
      const { acting } = caller(as)
      const held = artifactHeld(id)
      if (acting.by.actor !== acting.by.principal && acting.by.actor !== held.by.actor) return refuse('forbidden', 403, "only the artifact's author or the person deletes it")
      await channelWrite({ type: 'artifact.deleted', payload: { id, by: acting.by } })
      for (const { file } of held.versions.values()) if (file.startsWith(`${device.device}-`)) await rm(join(artifactsFolder, file), { force: true })
      return { ok: true as const }
    },
    async artifactAnswer(as: string | null, id: string, input: unknown) {
      const acting = actorOf(as)
      if (namedAccountOf(acting.by.actor) !== undefined) return refuse('forbidden', 403, 'only a person or an agent answers')
      artifactHeld(id)
      const given = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : refuse('invalid_request', 400, 'an answer is { id, version, text, items, on }')
      const key = idempotencyKeyOf(given['id']) ?? refuse('invalid_request', 400, 'id: an answer has an id, so a second send of it repeats it')
      const place = heldOf(device)
      const on = answeredOn(given['on'])
      const again = place.log.answers.get(key)
      if (again !== undefined) {
        if (again.artifact !== id || again.by.actor !== acting.by.actor || JSON.stringify(again.on) !== JSON.stringify(on)) return refuse('duplicate_id', 409, 'that id was already used for a different write')
        return answersWith([again])[0]!
      }
      const version = given['version']
      if (typeof version !== 'number' || !artifactHeld(id).versions.has(version)) return refuse('artifact_not_found', 404, `${id} has no version ${String(version)}`)
      const answer = { id: key, artifact: id, version, text: textOf(given['text']), items: itemsOf(given['items']) }
      if ('session' in on) await write(place, [{ type: 'artifact.answered', payload: { session: on.session, answer, by: acting.by } }])
      else {
        const root = rootOf(place.log, on.post) as Message
        const answering = acting.by.actor === person ? answeringOf(place.log, root, on.post, undefined) : {}
        await write(place, [{ type: 'artifact.answered', payload: { id: on.post, thread: root.id, answer, by: acting.by, ...answering } }, ...answeredBlockers(acting, { id: key, root: root.id, actor: acting.by.actor, replyTo: on.post }, new Set(answering.answers))])
        await unblockedByAnswer(on.post, acting)
      }
      return answersWith([place.log.answers.get(key)!])[0]!
    },
    async artifactAnswers(as: string | null, id: string) {
      actorOf(as)
      artifactHeld(id)
      return answersWith([...heldOf(device).log.answers.values()].filter((each) => each.artifact === id))
    },
    async attachment(as: string | null, id: string): Promise<BoardAttachment> {
      actorOf(as)
      return storedOf(id).attachment
    },
    async download(as: string | null, id: string): Promise<BoardAttachment & { data: string }> {
      actorOf(as)
      if (artifactFileShape.test(id)) {
        const bytes = await readFile(join(artifactsFolder, id)).catch(ifMissing(undefined))
        return bytes === undefined ? refuse('attachment_not_found', 404, `attachment not found: ${id}`) : { id, name: id, type: 'application/octet-stream', size: bytes.length, data: bytes.toString('base64') }
      }
      const { attachment, bytes } = await bytesOfFile(id)
      return { ...attachment, size: bytes.length, data: bytes.toString('base64') }
    },

    holders: () => [place.holder],

    settle: async (_holder: Holder, text: string, refusesNobody?: boolean) => {
      await options.ready?.(text)
      return settled(place.log, text, refusesNobody)
    },

    cursor: headCursor,

    startPictures: () => {
      pictures.start()
      startFiles()
    },
    async fileOf(file: { readonly id: string }): Promise<string> {
      const { attachment } = storedOf(file.id)
      if (existsSync(filePathOf(attachment))) return filePathOf(attachment)
      if (pictures.isPicture(attachment.type) && existsSync(join(store, 'attachments', file.id))) return join(store, 'attachments', file.id)
      await bytesOfFile(file.id).then(async ({ bytes }) => (existsSync(filePathOf(attachment)) ? undefined : keepFile(attachment, bytes)))
      return filePathOf(attachment)
    },

    async open(): Promise<void> {
      if (!stream.has('e/')) await importFiles()
      refold()
      for (const message of place.log.messages.values()) if (message.task?.state === 'claimed' && message.task.claim !== null) expireAt(place, message.id, message.task.epoch, message.task.claim.until, leaseDefault * 1000)
    },

    async arrived(arrived: readonly Streamed<BoardEntry>[]): Promise<void> {
      if (arrived.length === 0) return
      const entries = foldIn(arrived)
      timeClaims(entries)
      return onWrite(place.holder, entries, false)
    },

    postKeys: (): ReadonlyMap<string, string> => postKeys,

    logOf: (holder: Holder): Log | undefined => (holder.kind === 'provider' ? undefined : place.log),

    homeOf,

    logFor: (id: string): Log | undefined => (holderOfMessage(id) === undefined ? undefined : place.log),

    activeOf(id: string): number {
      const place = heldFor(id)
      const message = messageIn(place.log, id)
      return Date.parse((threadOf(place.log, message).replies.at(-1) ?? message).createdAt)
    },

    send: async (acting: Acting, target: { readonly channel: string } | { readonly re: string }, input: PostInput, schedule?: { readonly id: string; readonly n: number }) => view(await send(acting, target, input, schedule)),

    async post(as: string | null, channel: string, input: unknown): Promise<BoardMessage> {
      return view(await send(actorOf(as), { channel: channelOf(channel) }, postInputOf(input, false)))
    },

    async reply(as: string | null, id: string, input: unknown): Promise<BoardMessage> {
      const acting = actorOf(as)
      const replied = await send(acting, { re: id }, postInputOf(input, true))
      await unblockedByAnswer(id, acting)
      return view(replied)
    },

    async edit(as: string | null, id: string, text: string, editing?: { readonly revision?: number }) {
      await options.ready?.(text)
      const { acting } = caller(as)
      const place = heldFor(id)
      const message = messageIn(place.log, id)
      const given = textOf(text)
      const isOwner = message.by.principal === acting.by.principal && (acting.by.actor === acting.by.principal || acting.by.actor === message.by.actor)
      if (!isOwner && !(message.task !== undefined && assignedTo(message.task, acting.by))) return refuse('forbidden', 403, "only the author, or the thread's assignee for its opening post, can edit a message")
      if (editing?.revision !== undefined && editing.revision !== message.revision) return refuse('revision_conflict', 409, `#${id} was edited since revision ${editing.revision}: it's at ${message.revision}`)
      const root = rootOf(place.log, id) as Message
      const edited: Written = { type: 'message.edited', payload: { id, thread: root.id, text: settled(place.log, given), by: acting.by } }
      const { set, unset } = hashtagChanges(given, message.labels)
      const relabeled: Written[] = Object.keys(set).length === 0 && unset.length === 0 ? [] : [{ type: 'labels.changed', payload: { id, thread: root.id, set, unset, by: acting.by } }]
      await write(place, [edited, ...relabeled])
      return { ok: true as const }
    },

    versions(id: string): BoardVersion[] {
      const { log } = heldFor(id)
      const message = messageIn(log, id)
      if (message.deleted) return []
      const versions = log.edits.get(message.id) ?? [{ textAt: message.textAt, at: message.createdAt, actor: message.by.actor }]
      const texts = textsOf(stream, versions)
      return versions.map((version) => ({ text: texts(version), at: version.at, author: authorOf(canonOf(version.actor)) }))
    },

    async move(as: string | null, id: string, channel: string): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const root = rootOf(place.log, messageIn(place.log, id).id) as Message
      const to = channelOf(channel)
      if (root.deleted) return refuse('message_not_found', 404, `message not found: #${id}`)
      postable(to)
      if (root.channel === to) return view(root)
      const from = root.channel
      await write(place, [{ type: 'thread.moved', payload: { id: root.id, thread: root.id, from, to, by: acting.by } }])
      return view(root)
    },

    async delete(as: string | null, id: string) {
      const { acting } = caller(as)
      const place = heldFor(id)
      const message = messageIn(place.log, id)
      const isOwner = message.by.principal === acting.by.principal && (acting.by.actor === acting.by.principal || acting.by.actor === message.by.actor)
      if (!isOwner) return refuse('forbidden', 403, 'only the author can delete a message')
      if (message.deleted) return { ok: true as const }
      const root = rootOf(place.log, id) as Message
      const because = `#${root.id} was deleted`
      await write(place, [{ type: 'message.deleted', payload: { id, thread: root.id, by: acting.by } }, ...(root.id === message.id ? endedBlockers(acting, root.id, because) : unblockedBy(acting, (blocker) => blocker.kind === 'reply' && blocker.reply === message.id, `#${message.id} was deleted`))])
      return { ok: true as const }
    },

    async label(as: string | null, id: string, change: { readonly set?: unknown; readonly unset?: unknown; readonly if?: unknown }) {
      const { acting } = caller(as)
      if (change.set === undefined && change.unset === undefined) return refuse('invalid_request', 400, 'nothing to change: pass `set` or `unset`')
      const place = heldFor(id)
      const message = messageIn(place.log, id)
      const set = labelsOf(change.set)
      const unset = Array.isArray(change.unset) ? change.unset.map((key) => labelKeyOf(String(key))) : change.unset === undefined ? [] : refuse('invalid_request', 400, 'unset: unset is a list of label keys')
      if (change.if !== undefined) {
        const conditions = Object.entries(change.if as Record<string, string | null>)
        if (conditions.length > 16) return refuse('invalid_request', 400, 'if: at most 16 labels')
        for (const [key, wanted] of conditions.sort(([left], [right]) => (left < right ? -1 : 1))) {
          const current = message.labels[key]
          if (wanted === null && current !== undefined) return refuse('label_conflict', 409, `${key} is set`)
          if (wanted !== null && current === undefined) return refuse('label_conflict', 409, `${key} isn't set`)
          if (wanted !== null && current !== wanted) return refuse('label_conflict', 409, `${key} isn't ${wanted}`)
        }
      }
      const root = rootOf(place.log, id) as Message
      await write(place, [{ type: 'labels.changed', payload: { id, thread: root.id, set, unset, by: acting.by } }])
      return { ok: true as const }
    },

    async react(as: string | null, id: string, emoji: string, options?: { readonly remove?: boolean }) {
      const { acting } = caller(as)
      if (!emojiShape.test(emoji)) return refuse('invalid_request', 400, 'emoji: an emoji is its short name, such as eyes or thumbs_up')
      const place = heldFor(id)
      messageIn(place.log, id)
      const root = rootOf(place.log, id) as Message
      await write(place, [{ type: options?.remove === true ? 'reaction.removed' : 'reaction.added', payload: { id, thread: root.id, emoji: canonicalEmoji(emoji), by: acting.by } }])
      return { ok: true as const }
    },

    thread(as: string | null, id: string, range?: { readonly after?: string; readonly limit?: number }): BoardThread {
      actorOf(as)
      const place = heldFor(id)
      const root = rootOf(place.log, messageIn(place.log, id).id) as Message
      const { replies } = threadOf(place.log, root)
      const limit = range?.limit
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 500)) return refuse('invalid_request', 400, 'limit: a page is 1 to 500 messages')
      const start = range?.after === undefined ? undefined : range.after === root.id ? 0 : replies.findIndex((reply) => reply.id === range.after) + 1
      if (start === 0 && range?.after !== undefined && range.after !== root.id) return refuse('invalid_request', 400, `after: ${range.after} isn't a message of this thread`)
      const shown = start === undefined ? (limit === undefined ? replies : replies.slice(-limit)) : replies.slice(start, limit === undefined ? undefined : start + limit)
      const [message, ...viewed] = views([root, ...shown])
      return { message: message!, replies: viewed, labelChanges: labelChangesOf(place.log, root.id), statuses: options.statusesOf?.(root.id) ?? [], cursor: cursorText(headCursor()) }
    },

    threads(as: string | null, query?: Readonly<Record<string, unknown>>, keeps: (root: string) => boolean = () => true): BoardThreads {
      const { filterCaller } = caller(as)
      const { limit: limitGiven, before } = query ?? {}
      const limit = limitGiven === undefined ? 50 : typeof limitGiven === 'number' && Number.isInteger(limitGiven) && limitGiven >= 1 && limitGiven <= 500 ? limitGiven : refuse('invalid_request', 400, 'limit: a page is 1 to 500 threads')
      const stepped = typeof before === 'string' ? /^(?:([23]):)?(.*)$/s.exec(before)! : undefined
      const boundStep = Number(stepped?.[1] ?? 1)
      const bound = stepped === undefined ? undefined : parsePage(stepped[2]!)
      const filters = filtersOf(query)
      const isWholeView = filters.channel !== undefined && Object.keys(filters).length === 1
      const view = isWholeView ? (channelStates().get(filters.channel)?.rules ?? undefined) : undefined
      const newestFirst = (threads: ReturnType<typeof allThreads>) => threads.sort((left, right) => byPlace({ at: right.at, id: right.thread.root.id }, { at: left.at, id: left.thread.root.id }))
      const found: (ReturnType<typeof allThreads>[number] & { readonly step: number })[] = []
      const nearWanted: string[] = []
      if (filters.text === undefined) found.push(...newestFirst(allThreads(filtersFor(filters), filterCaller, keeps, view, { limit, bound })).map((each) => ({ ...each, step: 1 })))
      else {
        const earlier: Holding[] = []
        for (const [index, next] of searchSteps(filters.text).entries()) {
          if (found.length > limit) break
          const searched = next()
          if (searched === undefined) continue
          const step = index + 1
          if (step >= boundStep) {
            const more = allThreads(filtersFor(filters), filterCaller, keeps, view, { limit: limit - found.length, bound: step === boundStep ? bound : undefined }, { holding: searched.holding, except: earlier })
            found.push(...newestFirst(more).map((each) => ({ ...each, step })))
            nearWanted.push(...searched.near)
          }
          earlier.push(searched.holding)
        }
      }
      const taken = found.slice(0, limit)
      const last = taken.at(-1)
      const page = taken.sort((left, right) => left.step - right.step || byPlace({ at: left.at, id: left.thread.root.id }, { at: right.at, id: right.thread.root.id }))
      const texts = page.filter(({ step }) => step === 3).flatMap(({ thread }) => {
        const posts = [thread.root, ...thread.replies]
        const textIn = textsOf(stream, posts)
        return posts.map((message) => textIn(message).toLowerCase())
      })
      const near = [...new Set(nearWanted)].filter((word) => texts.some((text) => text.includes(word)))
      const viewed = new Map(views(page.flatMap((each) => [each.thread.root, ...(each.last === undefined ? [] : [each.last])])).map((each) => [each.id, each]))
      const answer: BoardThreads = {
        threads: page.map((each) => ({ message: viewed.get(each.thread.root.id)!, replies: each.thread.replies.length, last: each.last === undefined ? null : viewed.get(each.last.id)!, statuses: options.statusesOf?.(each.thread.root.id) ?? [] })),
        cursor: cursorText(headCursor()),
        older: found.length > page.length && last !== undefined ? `${last.step === 1 ? '' : `${last.step}:`}${pageKey(last.at, last.thread.root.id)}` : null,
        ...(near.length === 0 ? {} : { near }),
      }
      stepsOfPages.set(answer, page.map(({ step }) => step))
      return answer
    },

    stepsOf: (page: BoardThreads): readonly number[] | undefined => stepsOfPages.get(page),

    channels(as: string | null, query?: Readonly<Record<string, unknown>>): BoardChannels {
      const { filterCaller } = caller(as)
      const given = query ?? {}
      const prefix = given['prefix'] === undefined ? '' : typeof given['prefix'] === 'string' ? given['prefix'] : refuse('invalid_request', 400, 'prefix: a prefix is the start of a channel path')
      const limit = given['limit'] === undefined ? 100 : typeof given['limit'] === 'number' && Number.isInteger(given['limit']) && given['limit'] >= 1 && given['limit'] <= 500 ? given['limit'] : refuse('invalid_request', 400, 'limit: a page is 1 to 500 channels')
      const after = typeof given['after'] === 'string' ? given['after'] : undefined
      const rows = channelRows()
        .filter(({ row, isArchived }) => !isArchived && row.path.startsWith(prefix) && (after === undefined || row.path > after) && isListedFor(row.path, filterCaller.viewer))
        .map(({ row }) => row)
      const page = rows.slice(0, limit)
      return { channels: page, cursor: rows.length > page.length ? ((page.at(-1) as BoardChannel).path) : null }
    },

    async createChannel(as: string | null, path: string, options?: unknown): Promise<{ channel: BoardChannel; created: boolean }> {
      const { acting } = caller(as)
      const given = options === undefined ? {} : typeof options === 'object' && options !== null && !Array.isArray(options) ? (options as Record<string, unknown>) : refuse('invalid_request', 400, 'a channel is made with { rules? }')
      for (const key of Object.keys(given)) if (key !== 'rules') return refuse('invalid_request', 400, `${key}: a channel is made with { rules? }`)
      const rules = rulesOf(given['rules'])
      const made = channelOf(path)
      if (isMessageId(made)) return refuse('channel_is_message', 400, `${made} is a message; reply to it with cmod board reply ${made}`)
      const found = channelRows().find((each) => each.row.path === made)
      if (found !== undefined) {
        if (rules !== undefined) return refuse('channel_exists', 409, `${made} is taken: a query channel needs a path no channel uses`)
        return { channel: found.row, created: false }
      }
      await channelWrite({ type: 'channel.created', payload: { channel: made, ...(rules === undefined ? {} : { rules }), by: acting.by } })
      return { channel: channelOn(made).row, created: true }
    },

    async profile(as: string | null, change: unknown): Promise<{ name: string | null; look?: Look | null }> {
      const { acting } = caller(as)
      const given = typeof change === 'object' && change !== null && !Array.isArray(change) ? (change as Record<string, unknown>) : refuse('invalid_request', 400, 'a profile is changed with { name, look }')
      for (const key of Object.keys(given)) if (key !== 'name' && key !== 'external' && key !== 'look') return refuse('invalid_request', 400, `${key}: a profile is changed with { name, look?, external? }`)
      if (given['external'] !== undefined && typeof given['external'] !== 'boolean') return refuse('invalid_request', 400, 'external: must be true or false')
      const external = given['external'] === true
      if (external && as === null) return refuse('invalid_request', 400, 'external: only an agent can be registered as external')
      const held = as === null ? undefined : place.log.agents.get(acting.by.actor)
      if (given['look'] !== undefined && (external || held !== undefined)) return refuse('invalid_request', 400, "look: an agent's look stands in its own file")
      const look = given['look'] === undefined ? undefined : lookOf(given['look'])
      if (given['name'] === undefined && look === undefined) return refuse('invalid_request', 400, 'a profile is changed with { name, look }')
      const name = given['name'] === undefined ? undefined : typeof given['name'] === 'string' ? given['name'].trim() : ''
      if (name !== undefined && (name === '' || name.length > 64 || /[\n@[\]]/.test(name))) return refuse('invalid_request', 400, 'name: 1 to 64 characters, with no new line, @, [, or ]')
      if (external || held !== undefined) {
        if (name === undefined) return refuse('invalid_request', 400, 'name: an agent is named')
        if (held === undefined || held.name !== name || (external && !held.isExternal)) await channelWrite({ type: 'agent.named', payload: { name, ...(external ? { isExternal: true as const } : {}), by: acting.by } })
        return { name }
      }
      const changed = (name !== undefined && place.log.person !== name) || (look !== undefined && JSON.stringify(place.log.look) !== JSON.stringify(look))
      if (changed) await channelWrite({ type: 'person.named', payload: { ...(name === undefined ? {} : { name }), ...(look === undefined ? {} : { look }), by: acting.by } })
      return { name: name ?? place.log.person, ...(look === undefined ? {} : { look }) }
    },

    personName: (): string | null => place.log.person,

    personLook: (): Look | null => place.log.look,

    agentProfile: (actor: string) => place.log.agents.get(actor),

    agentProfiles: () => place.log.agents,

    isExternal: (session: string): boolean => place.log.agents.get(`${person}+${session}`)?.isExternal === true,

    async renameChannel(as: string | null, path: string, to: string): Promise<BoardChannel> {
      const { acting } = caller(as)
      const from = listedPathOf(path)
      const target = channelOf(to)
      channelOn(from)
      if (from === target) return channelOn(from).row
      if (isMessageId(target)) return refuse('channel_is_message', 400, `${target} is a message; reply to it with cmod board reply ${target}`)
      if (channelRows().some((each) => each.row.path === target)) return refuse('channel_exists', 409, `${target} is taken`)
      await channelWrite({ type: 'channel.renamed', payload: { channel: from, to: target, by: acting.by } })
      return channelOn(target).row
    },

    async archiveChannel(as: string | null, path: string): Promise<BoardChannel> {
      const { acting } = caller(as)
      const found = channelOn(listedPathOf(path))
      if (!found.isArchived) await channelWrite({ type: 'channel.archived', payload: { channel: found.row.path, by: acting.by } })
      return found.row
    },

    async unarchiveChannel(as: string | null, path: string): Promise<BoardChannel> {
      const { acting } = caller(as)
      const found = channelOn(listedPathOf(path))
      if (found.isArchived) await channelWrite({ type: 'channel.unarchived', payload: { channel: found.row.path, by: acting.by } })
      return found.row
    },

    async openDirect(as: string | null, input: unknown): Promise<BoardChannel> {
      const { acting, filterCaller } = caller(as)
      const named = typeof input === 'object' && input !== null ? (input as Record<string, unknown>)['agent'] : undefined
      const id = typeof named === 'string' ? sessionOfActor(canonOf(agentNamed(named))) : undefined
      const path = `dm/${id}`
      if (id === undefined || directMembers(path) === undefined) return refuse('invalid_request', 400, 'agent: name an agent by its id, such as ag_abcdefghijkl')
      if (!isListedFor(path, filterCaller.viewer)) return refuse('forbidden', 403, `${path} is a direct message of two others`)
      const found = channelRows().find((each) => each.row.path === path)
      if (found === undefined) await channelWrite({ type: 'channel.created', payload: { channel: path, by: acting.by } })
      else if (found.isArchived) await channelWrite({ type: 'channel.unarchived', payload: { channel: path, by: acting.by } })
      return channelOn(path).row
    },

    async deleteChannel(as: string | null, path: string): Promise<{ ok: true }> {
      const { acting } = caller(as)
      const found = channelOn(listedPathOf(path))
      await channelWrite({ type: 'channel.deleted', payload: { channel: found.row.path, by: acting.by } })
      return { ok: true as const }
    },

    poll(as: string | null, query?: Readonly<Record<string, unknown>>): BoardEvents {
      const { filterCaller } = caller(as)
      const { after: afterGiven, all, last } = query ?? {}
      const filters = filtersOf(query)
      const narrows = hasCriteria(filters)
      const isAll = all === true
      const start = typeof afterGiven === 'string' ? parseCursor(afterGiven) : headCursor()
      const position: Record<string, number> = { ...start }
      for (const [key, place] of held) position[key] = place.log.seq
      const fromOf = (key: string, place: Held) => (last !== undefined ? 0 : typeof afterGiven === 'string' ? (start[key] ?? 0) : place.log.seq)
      if (last === undefined && [...held].every(([key, place]) => fromOf(key, place) >= place.log.seq)) return { events: [], cursor: cursorText(position) }
      const wanted = typeof last === 'number' ? Math.max(last, 1) : pageSize
      const holds = filters.text === undefined ? undefined : searching(filters.text).holds
      const read = (key: string, place: Held, candidates: readonly Streamed<BoardEntry>[]): Polled[] => {
        const isCandidate = new Set(candidates.map(({ sequence }) => sequence))
        const threads = new Set(candidates.flatMap(({ entry }) => threadOfEntry(entry) ?? []))
        const newest = candidates.reduce((id, each) => (each.id > id ? each.id : id), '')
        const sequences = candidates.length === 0 ? [] : ['', ...threads].flatMap((thread) => place.log.threadSequences.get(thread) ?? [])
        const polled: Polled[] = []
        const scratch = emptyLog()
        const read = stream.get<BoardEntry>(sequences)
        const texts = textsIn(read)
        const holdsText = (message: Message) => holds?.(texts(message)) === true
        for (const each of read) {
          if (each.id > newest) break
          const entry = { ...each.entry, seq: each.sequence }
          const entryId = isThreadEntry(entry) ? entry.payload.id : undefined
          const before = entryId === undefined ? undefined : scratch.messages.get(entryId)
          const beforeRoot = before === undefined ? undefined : rootOf(scratch, before.id)
          const matchedBefore = before !== undefined && beforeRoot !== undefined && matches(before, beforeRoot, filters, filterCaller, authorOf, undefined, holdsText)
          foldEntry(scratch, entry)
          if (!isCandidate.has(each.sequence)) continue
          const changed = entryId === undefined ? undefined : scratch.messages.get(entryId)
          const root = changed === undefined ? undefined : rootOf(scratch, changed.id)
          const visible = !narrows || matchedBefore || (changed !== undefined && root !== undefined && matches(changed, root, filters, filterCaller, authorOf, undefined, holdsText))
          const channel = root?.channel ?? ('channel' in entry.payload && typeof entry.payload.channel === 'string' ? entry.payload.channel : undefined)
          if (!visible || (channel !== undefined && filters.text === undefined && !isListedFor(channel, filterCaller.viewer))) continue
          const snapshot = changed === undefined ? undefined : messageView(changed, texts(changed), authorOf, titleOf)
          polled.push({ at: entry.at, seq: entry.seq, key, view: () => eventView(entry, cursorText({ ...position, [key]: entry.seq }), snapshot, authorOf) })
        }
        return polled
      }
      const isShown = ({ entry }: Streamed<BoardEntry>) => isAll || entry.type !== 'task.renewed'
      const isEarlier = (left: Polled, right: Polled) => (left.at < right.at ? -1 : left.at > right.at ? 1 : left.seq - right.seq)
      if (typeof last === 'number') {
        const polled: Polled[] = []
        for (const [key, place] of held) {
          for (let size = wanted + 16; ; size *= 4) {
            const tail: Streamed<BoardEntry>[] = []
            let older: Streamed<BoardEntry> | undefined
            for (const each of stream.each<BoardEntry>('e/', { descending: true })) {
              if (!isShown(each)) continue
              if (tail.length === size) {
                older = each
                break
              }
              tail.push(each)
            }
            const found = read(key, place, tail).sort(isEarlier)
            const cutoff = found.length < wanted ? undefined : found.at(-wanted)
            if (older === undefined || (cutoff !== undefined && timeOfKey(older.id) < Date.parse(cutoff.at))) {
              polled.push(...found)
              break
            }
          }
        }
        return { events: polled.sort(isEarlier).slice(-wanted).map((each) => each.view()), cursor: cursorText(position) }
      }
      for (let size = pageSize; ; size *= 4) {
        const lists: { readonly key: string; readonly found: Polled[]; readonly more: boolean }[] = []
        for (const [key, place] of held) {
          const rows = stream.read<BoardEntry>('e/', fromOf(key, place), size + 1)
          const more = rows.length > size
          const beyond = more ? Math.max(...rows.map((each) => each.sequence)) : Number.POSITIVE_INFINITY
          const taken = rows.filter((each) => each.sequence < beyond && isShown(each))
          lists.push({ key, found: read(key, place, taken).sort((left, right) => left.seq - right.seq), more })
        }
        const fronts = lists.map((list) => ({ ...list, used: 0 }))
        const shown: Polled[] = []
        let isShort = false
        while (shown.length < pageSize) {
          let first: (typeof fronts)[number] | undefined
          for (const front of fronts) {
            const head = front.found[front.used]
            if (head === undefined) isShort ||= front.more
            else if (first === undefined || isEarlier(head, first.found[first.used] as Polled) < 0) first = front
          }
          if (isShort || first === undefined) break
          shown.push(first.found[first.used] as Polled)
          first.used += 1
        }
        if (isShort && shown.length < pageSize) continue
        const isEnd = fronts.every((front) => !front.more && front.used === front.found.length)
        const cursor = isEnd ? position : { ...start }
        if (!isEnd) for (const each of shown) cursor[each.key] = each.seq
        return { events: shown.map((each) => each.view()), cursor: cursorText(cursor) }
      }
    },

    async tasksCreate(as: string | null, target: string | { readonly re: string }, input?: unknown): Promise<{ task: BoardMessage; claim?: BoardClaim }> {
      const { acting } = caller(as)
      const given = typeof input === 'string' ? { text: input } : ((input ?? {}) as Record<string, unknown>)
      const forActor = actorIdOf(typeof given['for'] === 'string' ? given['for'] : null)
      const wantsClaim = given['claim'] === true
      if (!wantsClaim && (given['lease'] !== undefined || given['token'] !== undefined)) return refuse('invalid_request', 400, 'lease: `lease` and `token` come with `claim: true`')
      const lease = leaseOf(given['lease'])
      const token = typeof given['token'] === 'string' ? given['token'] : randomBytes(16).toString('base64url')
      if (wantsClaim && forActor !== null && forActor !== acting.by.actor) return refuse('task_assigned', 409, `the task would be assigned to ${forActor}: nothing was made`)
      const taskEntries = (id: string, causes: readonly Cause[], noun: string, key?: string): { readonly entries: Written[]; readonly claim?: { readonly epoch: number; readonly until: string } } => {
        if (wantsClaim && causes.length > 0) return refuse('task_waiting', 409, `${noun} would be blocked by ${causes.map((cause) => nameOf(cause, authorOf)).join(', ')}: ${noun === 'the task' ? 'nothing was made' : "it wasn't made a task"}`)
        const created: Written = { type: 'task.created', payload: { id, thread: id, needs: [], for: forActor, by: acting.by, ...(key === undefined ? {} : { key }) } }
        if (!wantsClaim) return { entries: [created, ...(causes.length === 0 ? [] : [{ type: 'task.blockedByAdded', payload: { id, thread: id, added: causes, by: acting.by } } as Written])] }
        const until = new Date(now() + lease * 1000).toISOString()
        return { entries: [created, { type: 'task.claimed', payload: { id, thread: id, epoch: 1, until, token: hashOf(token), by: acting.by } }], claim: { epoch: 1, until } }
      }
      const blockersGiven = [...(Array.isArray(given['needs']) ? given['needs'] : given['needs'] === undefined ? [] : [given['needs']]), ...(Array.isArray(given['blockedBy']) ? given['blockedBy'] : given['blockedBy'] === undefined ? [] : [given['blockedBy']])]
      if (typeof target !== 'string') {
        for (const key of ['text', 'labels', 'noSync', 'attachments']) if (given[key] !== undefined) return refuse('invalid_request', 400, `${key}: a task made of a thread keeps the thread as it is`)
        const key = idempotencyKeyOf(given['id'])
        const place = heldFor(target.re)
        const message = messageIn(place.log, target.re)
        if (message.re !== null) return refuse('invalid_request', 400, `#${message.id} is a reply: a task is a thread, so name its root, #${message.re}`)
        if (message.task !== undefined) return key !== undefined && message.taskKey === key ? { task: view(message) } : refuse('already_a_task', 409, `#${message.id} is a task already`)
        const made = taskEntries(message.id, causesFor(blockersGiven, message.id), `#${message.id}`, key)
        await write(place, made.entries)
        return { task: view(message), ...(made.claim === undefined ? {} : { claim: claimed(place, message.id, made.claim.epoch, token, made.claim.until) }) }
      }
      const post = postInputOf({ text: given['text'], labels: given['labels'], noSync: given['noSync'], id: given['id'], attachments: given['attachments'] }, false)
      const place = heldOf(device)
      const channel = channelOf(target)
      postable(channel)
      const again = replayed(place.log, post, { channel, re: null, replyTo: null }, acting.by)
      if (again !== undefined) return again.task === undefined ? refuse('duplicate_id', 409, 'that id was already used for a different write') : { task: view(again) }
      const root = posted(place, acting, { channel, re: null, replyTo: null, input: post })
      const id = root.payload.id
      const made = taskEntries(id, causesFor(blockersGiven, null), 'the task')
      await write(place, [root, ...made.entries])
      return { task: view(messageIn(place.log, id)), ...(made.claim === undefined ? {} : { claim: claimed(place, id, made.claim.epoch, token, made.claim.until) }) }
    },

    tasksList(as: string | null, query?: Readonly<Record<string, unknown>>): BoardTasks {
      const { filterCaller } = caller(as)
      const given = query ?? {}
      const limit = given['limit'] === undefined ? 50 : typeof given['limit'] === 'number' && Number.isInteger(given['limit']) && given['limit'] >= 1 && given['limit'] <= 500 ? given['limit'] : refuse('invalid_request', 400, 'limit: a page is 1 to 500 tasks')
      if (given['latest'] === true && given['cursor'] !== undefined) return refuse('invalid_request', 400, 'latest: `latest` reads every task to find the last active: it takes no `after`')
      const state = typeof given['state'] === 'string' ? given['state'] : 'open'
      const labels = labelFiltersOf(given['label'])
      const channel = typeof given['channel'] === 'string' ? given['channel'] : undefined
      const owner = typeof given['owner'] === 'string' ? given['owner'] : undefined
      const forGiven = typeof given['for'] === 'string' ? canonOf(actorIdOf(given['for']) as string) : undefined
      const need = typeof given['needs'] === 'string' ? given['needs'] : undefined
      const mine = given['mine'] === true ? canonOf(filterCaller.actor) : undefined
      const blockers = given['blockedBy'] === undefined ? undefined : blockerKeysOf(given['blockedBy'])
      const bound = typeof given['cursor'] === 'string' ? parsePage(given['cursor']) : undefined
      const inState = (task: Task) => (state === 'open' ? !finished(task.state) : state === 'all' ? true : state === 'ready' ? stateNow(task) === 'ready' : state === 'claimed' ? task.state === 'claimed' && !lapsed(task) : task.state === state)
      const rows = (state === 'claimed' ? claimedTasksOf() : tasksOf())
        .filter(({ message }) => inState(message.task) && (channel === undefined || inChannel(message.channel, channel)) && (owner === undefined || message.task.owner === owner) && (forGiven === undefined || (message.task.for !== null && canonOf(message.task.for) === forGiven) || (message.task.state === 'claimed' && !lapsed(message.task) && message.task.claim !== null && canonOf(message.task.claim.actor) === forGiven)) && (mine === undefined || canonOf(message.task.for ?? message.by.actor) === mine) && (need === undefined || message.task.blockedBy.some((blocker) => blocker.kind === 'thread' && blocker.thread === need)) && (blockers === undefined || message.task.blockedBy.some((blocker) => blockers.includes(keyOf(blocker)))))
        .filter(({ message }) => matches(message, message, labels.length === 0 ? {} : { label: labels }, filterCaller, authorOf))
        .map(({ place, message }) => ({ message, at: Date.parse(message.createdAt), active: given['latest'] === true ? Date.parse((threadOf(place.log, message).replies.at(-1) ?? message).createdAt) : 0 }))
      const ordered = given['latest'] === true ? rows.sort((left, right) => left.active - right.active).slice(-limit) : rows.sort((left, right) => byPlace({ at: left.at, id: left.message.id }, { at: right.at, id: right.message.id })).filter((row) => bound === undefined || byPlace({ at: row.at, id: row.message.id }, { at: bound[0], id: bound[1] }) > 0).slice(0, limit)
      const lastRow = ordered.at(-1)
      return { tasks: views(ordered.map((row) => row.message)), cursor: lastRow === undefined ? (bound === undefined ? null : pageKey(bound[0], bound[1])) : pageKey(lastRow.at, lastRow.message.id) }
    },

    async tasksClaim(as: string | null, target: unknown, options?: { readonly lease?: number; readonly token?: string }): Promise<BoardClaim | null> {
      const { acting } = caller(as)
      if (typeof target === 'string') {
        const place = heldFor(target)
        const task = ownTask(place.log, target)
        const lease = leaseOf(options?.lease)
        const current = task.task
        if (options?.token !== undefined && current.state === 'claimed' && !lapsed(current) && current.claim !== null && sameHash(options.token, current.claim.token)) return claimed(place, task.id, current.epoch, options.token, current.claim.until)
        if (current.state === 'waiting' || current.blockedBy.some((blocker) => blocker.isAsked === true)) return refuse('task_waiting', 409, `#${task.id} is blocked by ${current.blockedBy.map((blocker) => nameOf(blocker, authorOf)).join(', ')}`)
        if (current.state === 'blocked') return refuse('task_blocked', 409, `#${task.id} is held for a person: ${current.blocked?.reason ?? ''}`)
        if (finished(current.state)) return refuse('task_finished', 409, `#${task.id} is ${current.state}`)
        if (current.for !== null && !assignedTo(current, acting.by) && !(current.state === 'claimed' && !lapsed(current) && current.claim?.actor === acting.by.actor)) return refuse('task_assigned', 409, `#${task.id} is assigned to ${current.for}`)
        if (current.state === 'claimed' && !lapsed(current) && current.claim?.actor !== acting.by.actor) return refuse('task_claimed', 409, `#${task.id} is claimed by ${claimantOf(current)} until ${current.claim?.until ?? ''}`)
        const token = options?.token ?? randomBytes(16).toString('base64url')
        const made = claimEntries(task, acting, lease, token)
        await write(place, made.entries)
        return claimed(place, task.id, made.epoch, token, made.until)
      }
      const given = (target ?? {}) as Record<string, unknown>
      const channel = typeof given['channel'] === 'string' && channelOrSubtree.test(given['channel']) ? given['channel'] : refuse('invalid_request', 400, 'channel: a claim names a channel, or a subtree such as work/')
      const labels = labelFiltersOf(given['label'])
      const from = Array.isArray(given['from']) ? (given['from'] as string[]) : []
      if (from.length > 32) return refuse('invalid_request', 400, 'from: at most 32 owners')
      const owners = new Set([acting.by.principal, ...from])
      const lease = leaseOf(given['lease'] ?? options?.lease)
      const candidates = tasksOf()
        .filter(({ message }) => stateNow(message.task) === 'ready' && inChannel(message.channel, channel) && labelsHold(labels, message, message))
        .sort((left, right) => byPlace({ at: Date.parse(left.message.createdAt), id: left.message.id }, { at: Date.parse(right.message.createdAt), id: right.message.id }))
      const pick = candidates.find(({ message }) => message.task.for !== null && canonOf(message.task.for) === canonOf(acting.by.actor) && message.task.owner === acting.by.principal) ?? candidates.find(({ message }) => message.task.for === null && owners.has(message.task.owner))
      if (pick === undefined) return null
      const token = typeof given['token'] === 'string' ? given['token'] : (options?.token ?? randomBytes(16).toString('base64url'))
      const made = claimEntries(pick.message, acting, lease, token)
      await write(pick.place, made.entries)
      return claimed(pick.place, pick.message.id, made.epoch, token, made.until)
    },

    async tasksRenew(as: string | null, id: string, proof: Proof, lease?: number): Promise<BoardClaim> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      fenced(task.task, id, proof)
      const until = new Date(now() + leaseOf(lease) * 1000).toISOString()
      await write(place, [{ type: 'task.renewed', payload: { id, thread: id, epoch: proof.epoch, until, by: acting.by } }])
      return claimed(place, id, proof.epoch, proof.token, until)
    },

    async tasksRelease(as: string | null, id: string, proof: Proof): Promise<BoardMessage> {
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      caller(as)
      fenced(task.task, id, proof)
      await write(place, [{ type: 'task.expired', payload: { id, thread: id, epoch: proof.epoch } }])
      return view(task)
    },

    async tasksComplete(as: string | null, id: string, proof?: Proof, result?: string): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const message = closable(place.log, id)
      const note = result === undefined ? null : noteOf(result, 'result')
      if (message.task === undefined) {
        if (proof !== undefined) return refuse('not_a_task', 404, `#${id} isn't a task`)
        if (note !== null) return refuse('invalid_request', 400, `result: a post has no result. Reply to #${id}, then close it`)
        if (message.closed !== undefined) return refuse('task_finished', 409, `#${id} is closed as ${message.closed.as}`)
        await write(place, [{ type: 'task.completed', payload: { id, thread: id, epoch: null, result: null, by: acting.by } }, ...endedBlockers(acting, id)])
        return view(message)
      }
      const task = message as Message & { task: Task }
      if (proof !== undefined) fenced(task.task, id, proof)
      else if (finished(task.task.state)) return refuse('task_finished', 409, `#${id} is ${task.task.state}`)
      await write(place, [{ type: 'task.completed', payload: { id, thread: id, epoch: proof?.epoch ?? null, result: note, by: acting.by } }, ...endedBlockers(acting, id)])
      return view(task)
    },

    async tasksFail(as: string | null, id: string, proof: Proof, reason: string): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      fenced(task.task, id, proof)
      const note = noteOf(reason, 'reason')
      await write(place, [{ type: 'task.failed', payload: { id, thread: id, epoch: proof.epoch, reason: note, by: acting.by } }, ...endedBlockers(acting, id, `#${id} failed: ${note}`)])
      return view(task)
    },

    async tasksBlockedBy(as: string | null, id: string, options: { readonly by?: unknown; readonly proof?: Proof }): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      const state = stateNow(task.task)
      if (finished(state)) return refuse('task_finished', 409, `#${id} is ${state}`)
      if (state === 'claimed') {
        if (options.proof === undefined) return refuse('task_claimed', 409, `#${id} is claimed until ${task.task.claim?.until ?? ''}: only its claim blocks it`)
        fenced(task.task, id, options.proof)
      }
      const causes = causesFor(options.by, id)
      if (causes.length === 0) return refuse('invalid_request', 400, 'by: name a person, an agent, a thread, a reply, or a check')
      const held = new Set(task.task.blockedBy.filter((blocker) => blocker.isAsked !== true).map(keyOf))
      const added = causes.filter((cause) => !held.has(keyOf(cause)))
      if (added.length > 0) await write(place, [{ type: 'task.blockedByAdded', payload: { id, thread: id, added, by: acting.by } }, ...assignedToBlocker(task, acting)])
      return view(task)
    },

    async tasksChecked(id: string, command: string, exit: number): Promise<void> {
      const acting = actorOf(null)
      const named = { id, thread: id }
      if (exit !== 0) return void (await write(place, [{ type: 'task.checked', payload: { ...named, command, exit } }]))
      await write(place, unblockedBy(acting, (blocker, task) => task.id === id && blocker.kind === 'check' && blocker.command === command, `\`${command}\` exited 0`))
    },

    blockers: () => tasksOf().flatMap(({ message }) => (finished(message.task.state) || message.task.blockedBy.length === 0 ? [] : [{ id: message.id, blockers: message.task.blockedBy }])),

    async tasksBlock(as: string | null, id: string, reason: string, options?: { readonly kind?: string; readonly message?: string; readonly proof?: Proof }): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      const kind = options?.kind ?? null
      if (kind === 'edited') return refuse('invalid_request', 400, "kind: `edited` is the board's own kind, for an edit by someone who does not own the task")
      if (kind !== null && !holdKindShape.test(kind)) return refuse('invalid_request', 400, `kind: ${kind} isn't a hold kind`)
      const note = noteOf(reason, 'reason')
      const state = stateNow(task.task)
      if (state === 'claimed') {
        if (options?.proof === undefined) return refuse('task_claimed', 409, `#${id} is claimed until ${task.task.claim?.until ?? ''}: only its claim holds it`)
        fenced(task.task, id, options.proof)
      } else {
        if (state === 'blocked') return refuse('task_blocked', 409, `#${id} is held already: ${task.task.blocked?.reason ?? ''}`)
        if (finished(state)) return refuse('task_finished', 409, `#${id} is ${state}`)
      }
      const named = options?.message === undefined ? undefined : place.log.messages.get(options.message)
      if (options?.message !== undefined && (named === undefined || named.deleted || rootOf(place.log, named.id)?.id !== id)) return refuse('message_not_found', 404, `${options.message} is no post in #${id}`)
      const latest = threadOf(place.log, task).replies.findLast((reply) => !reply.deleted && reply.by.actor === acting.by.actor)
      const asked = kind === 'jordan' && acting.by.profile !== null ? await send(acting, { re: id }, postInputOf(`@[person] ${note}`, true)) : undefined
      await blockedBy(place, task, acting, note, kind, named?.id ?? asked?.id ?? latest?.id ?? null)
      return view(task)
    },

    async tasksUnblock(as: string | null, id: string, options?: { readonly by?: unknown }): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      if (finished(task.task.state)) return refuse('task_finished', 409, `#${id} is ${task.task.state}`)
      if (options?.by !== undefined || task.task.blockedBy.length > 0) {
        const keys = options?.by === undefined ? task.task.blockedBy.map(keyOf) : blockerKeysOf(options.by)
        const missing = keys.find((key) => !task.task.blockedBy.some((blocker) => keyOf(blocker) === key))
        if (missing !== undefined) return refuse('not_blocked', 404, `#${id} is not blocked by ${missing}`)
        await write(place, unblockedBy(acting, (blocker, each) => each.id === id && keys.includes(keyOf(blocker))))
      }
      if (task.task.state !== 'blocked') return view(task)
      await unblocked(place, task, acting)
      return view(task)
    },

    async tasksCancel(as: string | null, id: string, reason?: string): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const message = closable(place.log, id)
      const note = reason === undefined ? null : noteOf(reason, 'reason')
      if (message.task === undefined && note !== null) return refuse('invalid_request', 400, `reason: a post has no reason. Reply to #${id}, then close it`)
      if (message.task === undefined && message.closed !== undefined) return refuse('task_finished', 409, `#${id} is closed as ${message.closed.as}`)
      if (message.task?.state === 'completed' || message.task?.state === 'canceled') return refuse('task_finished', 409, `#${id} is ${message.task.state}`)
      await write(place, [{ type: 'task.canceled', payload: { id, thread: id, reason: note, by: acting.by } }, ...endedBlockers(acting, id, `#${id} was canceled${note === null ? '' : `: ${note}`}`)])
      return view(message)
    },

    async tasksReopen(as: string | null, id: string, reason?: string): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const message = closable(place.log, id)
      if (!isClosed(message)) return refuse('task_open', 409, `#${id} is ${message.task === undefined ? 'open' : stateNow(message.task)}`)
      const note = reason === undefined ? null : noteOf(reason, 'reason')
      await write(place, [{ type: 'task.reopened', payload: { id, thread: id, reason: note, by: acting.by } }])
      if (note !== null) await send(acting, { re: id }, postInputOf(`Reopened: ${note}`, true))
      return view(message)
    },

    async tasksAssign(as: string | null, id: string, actor: string | null): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      if (finished(task.task.state)) return refuse('task_finished', 409, `#${id} is ${task.task.state}`)
      const forActor = actorIdOf(actor)
      if (task.task.for === forActor) return view(task)
      await write(place, [{ type: 'task.assigned', payload: { id, thread: id, for: forActor, by: acting.by } }])
      return view(task)
    },

  }
}
