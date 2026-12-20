import type { ThreadStatus } from './status.js'
import { ifMissing } from '../files.js'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { BoardAttachment, BoardLabelChange, BoardChannel, BoardChannels, BoardClaim, BoardMessage, BoardThread, BoardThreads, BoardEvents, BoardTasks } from '@cmodjs/core/src/mod.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { appendLines, listLineFiles, readLines } from './files.js'
import { deviceKeyOf, formatId, holderKey, holderOf, isThreadId, newThreadId, replyIdOf, threadIdOf, type Holder } from './ids.js'
import { emptyLog, foldChannel, foldEntry, isChannelEntry, rootOf, threadOf, type BoardEntry, type By, type ChannelRule, type Labels, type Log, type Message, type PostedEntry, type Task } from './record.js'
import { canonicalEmoji } from './emoji.js'
import { actorIdOf as namedActor, byOf, person } from './identity.js'
import { cursorText, eventView, filtersOf, hasCriteria, inChannel, labelFiltersOf, labelsHold, matches, messageView, parseCursor, titlesIn, refuse, type Author, type Cursor, type Filters } from './views.js'

export type Acting = { readonly by: By; readonly author: Author }

export type BoardOptions = {
  readonly store: string
  readonly runs?: (session: string) => Promise<boolean>
  readonly device: string
  readonly now: () => number
  readonly after: (ms: number, run: () => unknown) => void
  readonly authorOf: (actor: string) => Author
  readonly canon?: (actor: string) => string
  readonly statusesOf?: (thread: string) => ThreadStatus[]
  readonly foreignLogs?: () => Iterable<Log>
  readonly onWrite: (holder: Holder, entries: readonly BoardEntry[]) => Promise<void>
}

type Held = { readonly holder: Holder; readonly log: Log; readonly folder: string }

type Written = Omit<BoardEntry, 'seq' | 'at'> & { readonly at?: string }

type Proof = { readonly epoch: number; readonly token: string }

const textMax = 10_000
const noteMax = 1000
const leaseDefault = 900
const leaseRange = [30, 3600] as const
const channelShape = /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*$/
const channelOrSubtree = /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*\/?$/
const labelKeyShape = /^[a-z0-9][a-z0-9_.-]{0,63}$/
const holdKindShape = /^[a-z0-9][a-z0-9_.-]{0,63}$/
const emojiShape = /^[a-z0-9_+-]{1,64}$/
const attachmentBytesMax = 4 * 1024 * 1024
const attachmentsPerMessageMax = 10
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

const finished = (state: Task['state']) => state === 'completed' || state === 'failed' || state === 'canceled'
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
  if (value.length > textMax) return refuse('text_too_long', 400, `${field}: a message is at most 10,000 characters`)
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
  if (!Array.isArray(value) || value.length > attachmentsPerMessageMax) return refuse('invalid_request', 400, `attachments: a message carries at most ${attachmentsPerMessageMax} files`)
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

export type PostInput = { readonly text: string; readonly labels: Labels; readonly noSync: boolean; readonly key: string | null; readonly attachments: readonly BoardAttachment[]; readonly after?: string }

function postInputOf(input: unknown, isReply: boolean): PostInput {
  const given = typeof input === 'string' ? { text: input } : typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : refuse('invalid_request', 400, 'a post is its text, or { text, labels?, noSync?, id? }')
  if (!isReply && given['after'] !== undefined) return refuse('invalid_request', 400, 'after: `after` is for replies: a new thread has nothing before it')
  const key = given['id']
  if (key !== undefined && (typeof key !== 'string' || key.length === 0 || key.length > 200)) return refuse('invalid_request', 400, 'id: an id is 1 to 200 characters')
  return { text: textOf(given['text']), labels: labelsOf(given['labels']), noSync: given['noSync'] === true, key: key ?? null, attachments: attachmentsOf(given['attachments']), ...(typeof given['after'] === 'string' ? { after: given['after'] } : {}) }
}

export type LocalBoard = ReturnType<typeof createLocalBoard>

export function createLocalBoard(options: BoardOptions) {
  const { store, now, after, authorOf, onWrite } = options
  const actorOf = (as: string | null): Acting => {
    const by = byOf(as)
    return { by, author: authorOf(by.actor) }
  }
  const device: Holder = { kind: 'device', device: deviceKeyOf(options.device) }
  const held = new Map<string, Held>()

  const folderOf = (holder: Holder) => (holder.kind === 'session' ? join(store, 'sessions', holder.session, 'threads') : join(store, 'board'))

  const heldOf = (holder: Holder): Held => {
    const key = holderKey(holder)
    const found = held.get(key)
    if (found !== undefined) return found
    if (holder.kind === 'provider' || (holder.kind === 'device' && holder.device !== device.device)) return notHeld(key)
    const fresh = { holder, log: emptyLog(options.canon), folder: folderOf(holder) }
    held.set(key, fresh)
    return fresh
  }

  const holderOfMessage = (id: string): Held | undefined => [...held.values()].find((place) => place.log.messages.has(id))

  const homeOf = (id: string): Holder | undefined => holderOfMessage(id)?.holder ?? (isThreadId(id) ? undefined : holderOf(id))

  const heldFor = (id: string): Held => {
    const holder = homeOf(id)
    const found = holder === undefined ? undefined : held.get(holderKey(holder))
    return found ?? notHeld(id)
  }

  const messageIn = (log: Log, id: string): Message => log.messages.get(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)

  const fileOf = (place: Held, root: Message) => (place.holder.kind === 'session' ? join(place.folder, `${root.id}.jsonl`) : join(place.folder, ...root.channel.split('/'), `${root.id}.jsonl`))

  const isoNow = () => new Date(now()).toISOString()

  const write = async (place: Held, written: readonly Written[], quiet = false): Promise<BoardEntry[]> => {
    const at = isoNow()
    const entries = written.map((each, index) => ({ ...each, seq: place.log.seq + 1 + index, at: each.at ?? at }) as BoardEntry)
    const lines = new Map<string, BoardEntry[]>()
    for (const entry of entries) {
      foldEntry(place.log, entry)
      if (isChannelEntry(entry)) for (const other of held.values()) if (other !== place) foldChannel(other.log, entry)
      const file = isChannelEntry(entry) ? join(place.folder, 'channels.jsonl') : fileOf(place, rootOf(place.log, entry.payload.id) as Message)
      lines.set(file, [...(lines.get(file) ?? []), entry])
    }
    for (const [file, each] of lines) await appendLines(file, each)
    for (const entry of entries) if (entry.type === 'task.claimed' || entry.type === 'task.renewed') expireAt(place, entry.payload.id, entry.payload.epoch, entry.payload.until, Math.max(Date.parse(entry.payload.until) - now(), leaseRange[0] * 1000))
    if (!quiet) await onWrite(place.holder, entries)
    return entries
  }

  const titleOf = titlesIn(() => [...[...held.values()].map((place) => place.log), ...(options.foreignLogs?.() ?? [])])
  const view = (message: Message) => messageView(message, authorOf, titleOf)

  const sessionMention = /@\[person\+person\]\+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})|(?<![\w@.-])@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![\w-])/gi

  const settled = (log: Log, text: string): string => {
    const known = new Map<string, string[]>()
    for (const message of log.messages.values()) {
      const handle = authorOf(message.by.actor).handle.toLowerCase()
      const ids = known.get(handle) ?? []
      if (!ids.includes(message.by.actor)) known.set(handle, [...ids, message.by.actor])
    }
    const parts = text.split(/(```[\s\S]*?```|`[^`]*`)/)
    const out = parts.map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(sessionMention, (_whole, typed: string | undefined, bare: string | undefined) => `@[person+${(typed ?? bare) as string}]`).replace(/(?<![\w@.-])@([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?(?:\/[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)*)(?![a-z0-9_/-]|\.[a-z0-9]|:\S)/gi, (whole, handle: string) => {
            const ids = known.get(handle.toLowerCase())
            return ids?.length === 1 ? `@[${ids[0] as string}]` : whole
          }),
    )
    const result = out.join('')
    return result.length > textMax ? text : result
  }

  const caller = (as: string | null) => {
    const acting = actorOf(as)
    return { acting, filterCaller: { actor: acting.by.actor, handle: acting.author.handle } }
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
      id: payload.re === null ? newThreadId() : isThreadId(payload.re) ? replyIdOf(threadIdOf(payload.re), place.log.seq + 1) : formatId(place.holder, place.log.seq + 1),
      key: payload.input.key,
      channel: payload.channel,
      text: payload.schedule === undefined ? settled(place.log, payload.input.text) : payload.input.text,
      re: payload.re,
      replyTo: payload.replyTo,
      labels: payload.input.labels,
      noSync: payload.input.noSync,
      ...(payload.input.attachments.length === 0 ? {} : { attachments: payload.input.attachments }),
      by: acting.by,
      ...(payload.schedule === undefined ? {} : { schedule: payload.schedule }),
    },
  })

  const send = async (acting: Acting, target: { readonly channel: string } | { readonly re: string }, input: PostInput, schedule?: { readonly id: string; readonly n: number }): Promise<Message> => {
    if ('channel' in target) {
      postable(target.channel)
      const place = heldOf(device)
      const again = replayed(place.log, input, { channel: target.channel, re: null, replyTo: null }, acting.by)
      if (again !== undefined) return again
      const [entry] = await write(place, [posted(place, acting, { channel: target.channel, re: null, replyTo: null, input, ...(schedule === undefined ? {} : { schedule }) })])
      return messageIn(place.log, (entry as PostedEntry).payload.id)
    }
    const place = heldFor(target.re)
    const named = messageIn(place.log, target.re)
    const root = rootOf(place.log, named.id) as Message
    const where = { channel: root.channel, re: root.id, replyTo: named.id === root.id ? null : named.id }
    const again = replayed(place.log, input, where, acting.by)
    if (again !== undefined) return again
    if (input.after !== undefined) {
      const ids = [root.id, ...(place.log.threads.get(root.id) ?? [])]
      if (!ids.includes(input.after)) return refuse('invalid_after', 400, `after names no message in #${root.id}'s thread`)
      const newer = ids.slice(ids.indexOf(input.after) + 1)[0]
      if (newer !== undefined) return refuse('newer_message', 409, `#${newer} came after #${input.after}`)
    }
    const [entry] = await write(place, [posted(place, acting, { ...where, input, ...(schedule === undefined ? {} : { schedule }) })])
    return messageIn(place.log, (entry as PostedEntry).payload.id)
  }

  const ownTask = (log: Log, id: string): Message & { task: Task } => {
    const message = messageIn(log, id)
    if (message.task === undefined) return refuse('not_a_task', 404, `#${id} isn't a task`)
    return message as Message & { task: Task }
  }

  const lapsed = (task: Task) => task.state === 'claimed' && task.claim !== null && Date.parse(task.claim.until) <= now()
  const claimantOf = (task: Task) => (task.claim === null ? '' : `${authorOf(task.claim.actor).name} (${task.claim.actor.slice(task.claim.actor.indexOf('+') + 1)})`)
  const stateNow = (task: Task) => (lapsed(task) ? 'ready' : task.state)

  const labelChangesOf = (log: Log, id: string): BoardLabelChange[] =>
    log.entries.flatMap((entry) => {
      if (entry.type === 'message.posted' && entry.payload.id === id) return Object.entries(entry.payload.labels).map(([label, value]) => ({ label, value, by: { ...entry.payload.by }, at: entry.at }))
      if (entry.type === 'labels.changed' && entry.payload.id === id) return [...Object.entries(entry.payload.set).map(([label, value]) => ({ label, value, by: { ...entry.payload.by }, at: entry.at })), ...entry.payload.unset.map((label) => ({ label, value: null, by: { ...entry.payload.by }, at: entry.at }))]
      return []
    })

  const renewAheadMs = 10_000

  const expireAt = (place: Held, id: string, epoch: number, until: string, leaseMs: number) => {
    const current = () => {
      const task = held.get(holderKey(place.holder)) === place ? place.log.messages.get(id)?.task : undefined
      return task === undefined || task.state !== 'claimed' || task.epoch !== epoch || task.claim === null ? undefined : task.claim
    }
    const expire = () => {
      const claim = current()
      if (claim === undefined || Date.parse(claim.until) - now() > 1000) return
      return write(place, [{ type: 'task.expired', payload: { id, thread: id, epoch } }])
    }
    after(Math.max(Date.parse(until) - now() - renewAheadMs, 0), async () => {
      const claim = current()
      if (claim === undefined || Date.parse(claim.until) !== Date.parse(until)) return undefined
      after(Math.max(Date.parse(until) - now(), 0), expire)
      const profile = claim.actor.startsWith(`${person}+`) ? claim.actor.slice(person.length + 1) : undefined
      if (profile !== undefined && (await options.runs?.(profile)) === true) {
        await write(place, [{ type: 'task.renewed', payload: { id, thread: id, epoch, until: new Date(now() + leaseMs).toISOString(), by: byOf(profile) } }])
      }
      return undefined
    })
  }

  const fenced = (task: Task, id: string, proof: Proof) => {
    if (task.state !== 'claimed' || task.epoch !== proof.epoch || task.claim === null || Date.parse(task.claim.until) <= now() || !sameHash(proof.token, task.claim.token)) return refuse('claim_lost', 409, `this claim on #${id} is over: claim it again`)
  }

  const readyAfter = (log: Log, completed: string): Written[] =>
    [...log.messages.values()]
      .filter((message) => message.task?.state === 'waiting' && message.task.needs.includes(completed) && message.task.needs.every((need) => need === completed || log.messages.get(need)?.task?.state === 'completed'))
      .map((message) => ({ type: 'task.ready', payload: { id: message.id, thread: message.id, for: (message.task as Task).for } }))

  const claimEntries = (task: Message & { task: Task }, acting: Acting, lease: number, token: string): { readonly entries: Written[]; readonly until: string; readonly epoch: number } => {
    const until = new Date(now() + Math.min(lease, leaseRange[1]) * 1000).toISOString()
    const epoch = task.task.epoch + 1
    const expired: Written[] = task.task.state === 'claimed' ? [{ type: 'task.expired', payload: { id: task.id, thread: task.id, epoch: task.task.epoch } }] : []
    return { entries: [...expired, { type: 'task.claimed', payload: { id: task.id, thread: task.id, epoch, until, token: hashOf(token), by: acting.by } }], until, epoch }
  }

  const claimed = (place: Held, id: string, epoch: number, token: string, until: string): BoardClaim => ({ task: view(messageIn(place.log, id)), epoch, token, until })

  const assignedTo = (task: Task, by: By) => task.for !== null && (by.actor === task.for || by.actor.startsWith(`${task.for}/`))

  const actorIdOf = (value: string | null): string | null => (value === null ? null : namedActor(value))

  const needsOf = (log: Log, value: unknown, self: string | null): string[] => {
    if (value === undefined) return []
    if (!Array.isArray(value) || value.some((need) => typeof need !== 'string')) return refuse('invalid_request', 400, 'needs: needs is a list of task ids')
    const needs = [...new Set(value as string[])]
    if (needs.length > 20) return refuse('invalid_request', 400, 'needs: a task waits for at most 20 tasks')
    for (const need of needs) {
      if (need === self) return refuse('invalid_needs', 400, `needs: #${need} is the task itself: it can't wait for itself`)
      const task = log.messages.get(need)?.task
      if (task === undefined) return refuse('invalid_needs', 400, `needs: #${need} isn't a task`)
      if (task.state === 'canceled') return refuse('invalid_needs', 400, `needs: #${need} was canceled: it can never complete`)
    }
    return needs
  }

  const allThreads = (filters: readonly Filters[], filterCaller: { readonly actor: string; readonly handle: string }) =>
    [...held.values()].flatMap((place) =>
      [...place.log.threads.keys()].flatMap((rootId) => {
        const thread = threadOf(place.log, place.log.messages.get(rootId) as Message)
        if (thread.root.deleted) return []
        const all = [thread.root, ...thread.replies]
        if (!all.some((message) => filters.some((each) => matches(message, thread.root, each, filterCaller, authorOf)))) return []
        const last = thread.replies.at(-1)
        return [{ thread, at: Date.parse((last ?? thread.root).createdAt), last }]
      }),
    )

  const headCursor = (): Cursor => Object.fromEntries([...held.entries()].map(([key, place]) => [key, place.log.seq]))

  const pageKey = (at: number, id: string) => `${at}.${id}`

  const parsePage = (text: string): readonly [number, string] => {
    const dot = text.indexOf('.')
    const at = Number(text.slice(0, dot))
    if (dot <= 0 || !Number.isSafeInteger(at)) return refuse('invalid_cursor', 400, `${text} isn't a page of threads on this board`)
    return [at, text.slice(dot + 1)]
  }

  const byPlace = (left: { readonly at: number; readonly id: string }, right: { readonly at: number; readonly id: string }) => left.at - right.at || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)

  const tasksOf = () => [...held.values()].flatMap((place) => [...place.log.messages.values()].filter((message): message is Message & { task: Task } => message.task !== undefined && !message.deleted).map((message) => ({ place, message })))

  const blockedBy = (place: Held, task: Message & { task: Task }, acting: Acting, reason: string, kind: string | null, message: string | null) => write(place, [{ type: 'task.blocked', payload: { id: task.id, thread: task.id, kind, reason, message, by: acting.by } }])

  const unblocked = (place: Held, task: Message & { task: Task }, acting: Acting) => {
    const satisfied = task.task.needs.length > 0 && task.task.needs.every((need) => place.log.messages.get(need)?.task?.state === 'completed')
    return write(place, [{ type: 'task.unblocked', payload: { id: task.id, thread: task.id, by: acting.by } }, ...(satisfied ? [{ type: 'task.ready', payload: { id: task.id, thread: task.id, for: task.task.for } } as Written] : [])])
  }

  const replayChannels = (log: Log) => {
    for (const entry of heldOf(device).log.entries) if (isChannelEntry(entry)) foldChannel(log, entry, Date.parse(entry.at))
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

  const anyone = { actor: '', handle: '' }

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
          const newest = Math.max(0, ...allThreads(ruleFilters({}, state.rules), anyone).map((each) => each.at))
          return { row: { path, rules: state.rules.map((rule) => ({ channels: [...rule.channels], labels: [...rule.labels] })), ...(newest === 0 ? {} : { lastIndex: newest }) }, isArchived }
        }
        const counted = posted.get(path)
        return { row: { path, ...(counted === undefined ? { messages: 0, threads: 0 } : { lastIndex: counted.last, messages: counted.messages, threads: counted.threads }) }, isArchived }
      })
  }

  const channelOn = (path: string) => channelRows().find((each) => each.row.path === path) ?? refuse('channel_not_found', 404, `channel not found: ${path}`)

  const channelWrite = (entry: Written) => write(heldOf(device), [entry])

  const filesFolder = join(store, 'attachments')
  const storedOf = async (id: string): Promise<BoardAttachment> => {
    const text = attachmentShape.test(id) ? await readFile(join(filesFolder, `${id}.json`), 'utf8').catch(ifMissing(undefined)) : undefined
    return text === undefined ? refuse('attachment_not_found', 404, `attachment not found: ${id}`) : (JSON.parse(text) as BoardAttachment)
  }

  return {
    deviceKey: device.device,
    titleOf,
    async upload(as: string | null, file: unknown): Promise<BoardAttachment> {
      actorOf(as)
      const given = typeof file === 'object' && file !== null ? (file as Record<string, unknown>) : refuse('invalid_request', 400, 'an upload is { data, name, type? }, with data in base64')
      if (typeof given['data'] !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(given['data'])) return refuse('invalid_request', 400, 'data: a file is its bytes in base64')
      const bytes = Buffer.from(given['data'], 'base64')
      if (bytes.length > attachmentBytesMax) return refuse('file_too_large', 413, `data: a file is at most ${attachmentBytesMax / 1024 / 1024} MB`)
      const name = fileNameOf(given['name'])
      const stored: BoardAttachment = { id: `${device.device}-f${randomBytes(16).toString('hex')}`, name, type: mediaTypeOf(given['type'], name), size: bytes.length }
      await mkdir(filesFolder, { recursive: true })
      await writeFile(join(filesFolder, stored.id), bytes, { flag: 'wx' })
      await writeFile(join(filesFolder, `${stored.id}.json`), `${JSON.stringify(stored)}\n`, { flag: 'wx' })
      return stored
    },
    async attachment(as: string | null, id: string): Promise<BoardAttachment> {
      actorOf(as)
      return storedOf(id)
    },
    async download(as: string | null, id: string): Promise<BoardAttachment & { data: string }> {
      actorOf(as)
      const stored = await storedOf(id)
      return { ...stored, data: (await readFile(join(filesFolder, id))).toString('base64') }
    },

    holders: () => [...held.values()].map((place) => place.holder),

    settle: (holder: Holder, text: string) => settled((held.get(holderKey(holder)) ?? heldOf(device)).log, text),

    cursor: headCursor,

    async open(): Promise<void> {
      const fold = async (holder: Holder, files: readonly string[], folder: string) => {
        const place = heldOf(holder)
        const lines = (await Promise.all(files.map((file) => readLines(join(folder, file))))).flat() as BoardEntry[]
        const channelLines = holder.kind === 'device' ? ((await readLines(join(folder, 'channels.jsonl'))) as BoardEntry[]) : []
        for (const entry of [...lines, ...channelLines].sort((left, right) => left.seq - right.seq)) foldEntry(place.log, entry)
        if (holder.kind === 'session') replayChannels(place.log)
        for (const message of place.log.messages.values()) if (message.task?.state === 'claimed' && message.task.claim !== null) expireAt(place, message.id, message.task.epoch, message.task.claim.until, leaseDefault * 1000)
      }
      await fold(device, (await listLineFiles(join(store, 'board'))).filter((file) => file.includes('/')), join(store, 'board'))
      const sessionFiles = await listLineFiles(join(store, 'sessions'))
      const bySession = new Map<string, string[]>()
      for (const file of sessionFiles) {
        const [session, folder, name] = file.split('/')
        if (session !== undefined && folder === 'threads' && name !== undefined) bySession.set(session, [...(bySession.get(session) ?? []), name])
      }
      for (const [session, files] of bySession) await fold({ kind: 'session', session }, files, join(store, 'sessions', session, 'threads'))
    },

    async openSession(session: string): Promise<void> {
      const holder: Holder = { kind: 'session', session }
      if (held.has(holderKey(holder))) return
      const folder = folderOf(holder)
      const files = await listLineFiles(folder)
      if (files.length === 0) return
      const place = heldOf(holder)
      const lines = (await Promise.all(files.map((file) => readLines(join(folder, file))))).flat() as BoardEntry[]
      for (const entry of lines.sort((left, right) => left.seq - right.seq)) foldEntry(place.log, entry)
      replayChannels(place.log)
    },

    closeSession(session: string): void {
      held.delete(holderKey({ kind: 'session', session }))
    },

    logOf: (holder: Holder): Log | undefined => held.get(holderKey(holder))?.log,

    homeOf,

    epochOf: (id: string): number => {
      const place = holderOfMessage(id)
      const root = place === undefined ? undefined : rootOf(place.log, id)
      return place === undefined || root === undefined ? -1 : (place.log.adopted.get(root.id) ?? 0)
    },

    adopt: async (id: string, from: Log, epoch: number, source: string): Promise<void> => {
      const root = rootOf(from, id)
      if (root === undefined) return notHeld(id)
      const place = heldOf(device)
      const replayed = from.entries.filter((entry): entry is Exclude<BoardEntry, { readonly type: `channel.${string}` }> => !isChannelEntry(entry) && rootOf(from, entry.payload.id)?.id === root.id && entry.type !== 'thread.adopted')
      await write(place, replayed.map(({ type, payload, at }) => ({ type, payload, at })), true)
      await write(place, [{ type: 'thread.adopted', payload: { id: root.id, thread: root.id, epoch, from: source } }])
    },

    logFor: (id: string): Log | undefined => {
      const holder = homeOf(id)
      return holder === undefined ? undefined : held.get(holderKey(holder))?.log
    },

    stored(after: Cursor): { readonly entries: Readonly<Record<string, readonly BoardEntry[]>>; readonly cursor: Cursor } {
      const entries: Record<string, readonly BoardEntry[]> = {}
      for (const [key, place] of held) {
        const from = after[key] ?? 0
        if (from > place.log.seq) return refuse('cursor_gone', 410, `this board holds ${key} only to ${place.log.seq}, before the cursor's ${from}: read it again from its start`)
        const newer = place.log.entries.filter((entry) => entry.seq > from)
        if (newer.length > 0) entries[key] = newer
      }
      return { entries, cursor: headCursor() }
    },

    take(key: string, entries: readonly BoardEntry[]): void {
      const holder = holderOf(`${key}-0`)
      const isNew = !held.has(key)
      const place = heldOf(holder)
      if (isNew && holder.kind === 'session') replayChannels(place.log)
      for (const entry of entries) {
        foldEntry(place.log, entry)
        if (isChannelEntry(entry)) for (const other of held.values()) if (other !== place) foldChannel(other.log, entry)
      }
    },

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
      const place = heldFor(id)
      const root = rootOf(place.log, id) as Message
      const kind = root.task?.state === 'blocked' ? root.task.blocked?.kind : undefined
      if (root.task !== undefined && kind !== undefined && kind !== null && kind !== 'edited' && (kind === 'jordan' ? acting.by.profile === null : acting.by.profile === kind)) await unblocked(place, root as Message & { task: Task }, acting)
      return view(replied)
    },

    async edit(as: string | null, id: string, text: string, options?: { readonly revision?: number }) {
      const { acting } = caller(as)
      const place = heldFor(id)
      const message = messageIn(place.log, id)
      const given = textOf(text)
      const isOwner = message.by.principal === acting.by.principal && (acting.by.actor === acting.by.principal || acting.by.actor === message.by.actor)
      if (!isOwner) return refuse('forbidden', 403, 'only the author can edit a message')
      if (options?.revision !== undefined && options.revision !== message.revision) return refuse('revision_conflict', 409, `#${id} was edited since revision ${options.revision}: it's at ${message.revision}`)
      const root = rootOf(place.log, id) as Message
      const edited: Written = { type: 'message.edited', payload: { id, thread: root.id, text: settled(place.log, given), by: acting.by } }
      const hold: Written[] = message.task !== undefined && message.task.owner !== acting.by.principal && ['waiting', 'ready', 'claimed'].includes(message.task.state) ? [{ type: 'task.blocked', payload: { id, thread: id, kind: 'edited', reason: 'its text was edited by someone who does not own the task', by: acting.by } }] : []
      await write(place, [edited, ...hold])
      return { ok: true as const }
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
      const old = fileOf(place, root)
      const moved = place.holder.kind === 'session' ? old : join(place.folder, ...to.split('/'), `${root.id}.jsonl`)
      if (moved !== old) {
        await mkdir(dirname(moved), { recursive: true })
        await rename(old, moved)
      }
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
      await write(place, [{ type: 'message.deleted', payload: { id, thread: root.id, by: acting.by } }])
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
      return { message: view(root), replies: shown.map(view), labelChanges: labelChangesOf(place.log, root.id), statuses: options.statusesOf?.(root.id) ?? [], cursor: cursorText(headCursor()) }
    },

    threads(as: string | null, query?: Readonly<Record<string, unknown>>): BoardThreads {
      const { filterCaller } = caller(as)
      const { limit: limitGiven, before } = query ?? {}
      const limit = limitGiven === undefined ? 50 : typeof limitGiven === 'number' && Number.isInteger(limitGiven) && limitGiven >= 1 && limitGiven <= 500 ? limitGiven : refuse('invalid_request', 400, 'limit: a page is 1 to 500 threads')
      const bound = typeof before === 'string' ? parsePage(before) : undefined
      const found = allThreads(filtersFor(filtersOf(query)), filterCaller)
        .filter((each) => bound === undefined || byPlace({ at: each.at, id: each.thread.root.id }, { at: bound[0], id: bound[1] }) < 0)
        .sort((left, right) => byPlace({ at: left.at, id: left.thread.root.id }, { at: right.at, id: right.thread.root.id }))
      const page = found.slice(-limit)
      const oldest = page[0]
      return {
        threads: page.map((each) => ({ message: view(each.thread.root), replies: each.thread.replies.length, last: each.last === undefined ? null : view(each.last), statuses: options.statusesOf?.(each.thread.root.id) ?? [] })),
        cursor: cursorText(headCursor()),
        older: found.length > page.length && oldest !== undefined ? pageKey(oldest.at, oldest.thread.root.id) : null,
      }
    },

    channels(as: string | null, query?: Readonly<Record<string, unknown>>): BoardChannels {
      actorOf(as)
      const given = query ?? {}
      const prefix = given['prefix'] === undefined ? '' : typeof given['prefix'] === 'string' ? given['prefix'] : refuse('invalid_request', 400, 'prefix: a prefix is the start of a channel path')
      const limit = given['limit'] === undefined ? 100 : typeof given['limit'] === 'number' && Number.isInteger(given['limit']) && given['limit'] >= 1 && given['limit'] <= 500 ? given['limit'] : refuse('invalid_request', 400, 'limit: a page is 1 to 500 channels')
      const after = typeof given['after'] === 'string' ? given['after'] : undefined
      const rows = channelRows()
        .filter(({ row, isArchived }) => !isArchived && row.path.startsWith(prefix) && (after === undefined || row.path > after))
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
      const events: { readonly at: string; readonly seq: number; readonly key: string; readonly view: () => ReturnType<typeof eventView> }[] = []
      const position: Record<string, number> = { ...start }
      for (const [key, place] of held) {
        const from = last !== undefined ? 0 : typeof afterGiven === 'string' ? (start[key] ?? 0) : place.log.seq
        const scratch = emptyLog()
        for (const entry of place.log.entries) {
          const entryId = isChannelEntry(entry) ? undefined : entry.payload.id
          const before = entryId === undefined ? undefined : scratch.messages.get(entryId)
          const beforeRoot = before === undefined ? undefined : rootOf(scratch, before.id)
          const matchedBefore = before !== undefined && beforeRoot !== undefined && matches(before, beforeRoot, filters, filterCaller, authorOf)
          foldEntry(scratch, entry)
          if (entry.seq <= from) continue
          if (entry.type === 'task.renewed' && !isAll) continue
          const changed = entryId === undefined ? undefined : scratch.messages.get(entryId)
          const root = changed === undefined ? undefined : rootOf(scratch, changed.id)
          const visible = !narrows || matchedBefore || (changed !== undefined && root !== undefined && matches(changed, root, filters, filterCaller, authorOf))
          if (!visible) continue
          const snapshot = changed === undefined ? undefined : view(changed)
          events.push({ at: entry.at, seq: entry.seq, key, view: () => eventView(entry, cursorText({ ...position, [key]: entry.seq }), snapshot, authorOf) })
        }
        position[key] = place.log.seq
      }
      const ordered = events.sort((left, right) => (left.at < right.at ? -1 : left.at > right.at ? 1 : left.seq - right.seq))
      const shown = typeof last === 'number' ? ordered.slice(-Math.max(last, 1)) : ordered.slice(0, 200)
      const head = typeof last === 'number' || shown.length === ordered.length ? position : { ...start, ...Object.fromEntries(shown.map((each) => [each.key, each.seq])) }
      return { events: shown.map((each) => each.view()), cursor: cursorText(head) }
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
      const taskEntries = (place: Held, id: string, needs: readonly string[], noun: string): { readonly entries: Written[]; readonly claim?: { readonly epoch: number; readonly until: string } } => {
        const waits = needs.filter((need) => place.log.messages.get(need)?.task?.state !== 'completed')
        if (wantsClaim && waits.length > 0) return refuse('task_waiting', 409, `${noun} would wait for ${waits.map((need) => `#${need}`).join(', ')}: ${noun === 'the task' ? 'nothing was made' : "it wasn't made a task"}`)
        const created: Written = { type: 'task.created', payload: { id, thread: id, needs, for: forActor, by: acting.by } }
        const ready: Written[] = needs.length > 0 && waits.length === 0 ? [{ type: 'task.ready', payload: { id, thread: id, for: forActor } }] : []
        if (!wantsClaim) return { entries: [created, ...ready] }
        const until = new Date(now() + lease * 1000).toISOString()
        return { entries: [created, ...ready, { type: 'task.claimed', payload: { id, thread: id, epoch: 1, until, token: hashOf(token), by: acting.by } }], claim: { epoch: 1, until } }
      }
      if (typeof target !== 'string') {
        for (const key of ['text', 'labels', 'noSync', 'attachments', 'id']) if (given[key] !== undefined) return refuse('invalid_request', 400, `${key}: a task made of a thread keeps the thread as it is`)
        const place = heldFor(target.re)
        const message = messageIn(place.log, target.re)
        if (message.re !== null) return refuse('invalid_request', 400, `#${message.id} is a reply: a task is a thread, so name its root, #${message.re}`)
        if (message.task !== undefined) return refuse('already_a_task', 409, `#${message.id} is a task already`)
        const made = taskEntries(place, message.id, needsOf(place.log, given['needs'], message.id), `#${message.id}`)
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
      const made = taskEntries(place, id, needsOf(place.log, given['needs'], null), 'the task')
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
      const forGiven = typeof given['for'] === 'string' ? (options.canon ?? ((actor: string) => actor))(actorIdOf(given['for']) as string) : undefined
      const canonical = options.canon ?? ((actor: string) => actor)
      const need = typeof given['needs'] === 'string' ? given['needs'] : undefined
      const bound = typeof given['cursor'] === 'string' ? parsePage(given['cursor']) : undefined
      const inState = (task: Task) => (state === 'open' ? !finished(task.state) : state === 'all' ? true : state === 'ready' ? stateNow(task) === 'ready' : state === 'claimed' ? task.state === 'claimed' && !lapsed(task) : task.state === state)
      const rows = tasksOf()
        .filter(({ message }) => inState(message.task) && (channel === undefined || inChannel(message.channel, channel)) && (owner === undefined || message.task.owner === owner) && (forGiven === undefined || (message.task.for !== null && canonical(message.task.for) === forGiven) || (message.task.state === 'claimed' && !lapsed(message.task) && message.task.claim !== null && canonical(message.task.claim.actor) === forGiven)) && (need === undefined || message.task.needs.includes(need)))
        .filter(({ message }) => matches(message, message, labels.length === 0 ? {} : { label: labels }, filterCaller, authorOf))
        .map(({ place, message }) => {
          const { replies } = threadOf(place.log, message)
          const last = replies.at(-1)
          return { message, replies: replies.length, last, at: Date.parse(message.createdAt), active: Date.parse((last ?? message).createdAt) }
        })
      const ordered = given['latest'] === true ? rows.sort((left, right) => left.active - right.active).slice(-limit) : rows.sort((left, right) => byPlace({ at: left.at, id: left.message.id }, { at: right.at, id: right.message.id })).filter((row) => bound === undefined || byPlace({ at: row.at, id: row.message.id }, { at: bound[0], id: bound[1] }) > 0).slice(0, limit)
      const lastRow = ordered.at(-1)
      return { tasks: ordered.map((row) => view(row.message)), cursor: lastRow === undefined ? (bound === undefined ? null : pageKey(bound[0], bound[1])) : pageKey(lastRow.at, lastRow.message.id) }
    },

    async tasksClaim(as: string | null, target: unknown, options?: { readonly lease?: number; readonly token?: string }): Promise<BoardClaim | null> {
      const { acting } = caller(as)
      if (typeof target === 'string') {
        const place = heldFor(target)
        const task = ownTask(place.log, target)
        const lease = leaseOf(options?.lease)
        const current = task.task
        if (options?.token !== undefined && current.state === 'claimed' && !lapsed(current) && current.claim !== null && sameHash(options.token, current.claim.token)) return claimed(place, task.id, current.epoch, options.token, current.claim.until)
        const waits = current.needs.filter((need) => place.log.messages.get(need)?.task?.state !== 'completed')
        if (current.state === 'waiting') return refuse('task_waiting', 409, `#${task.id} waits for ${waits.map((need) => `#${need}`).join(', ')}`)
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
      const pick = candidates.find(({ message }) => message.task.for === acting.by.actor && message.task.owner === acting.by.principal) ?? candidates.find(({ message }) => message.task.for === null && owners.has(message.task.owner))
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

    async tasksComplete(as: string | null, id: string, proof: Proof, result?: string): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      fenced(task.task, id, proof)
      const note = result === undefined ? null : noteOf(result, 'result')
      await write(place, [{ type: 'task.completed', payload: { id, thread: id, epoch: proof.epoch, result: note, by: acting.by } }, ...readyAfter(place.log, id)])
      return view(task)
    },

    async tasksFail(as: string | null, id: string, proof: Proof, reason: string): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      fenced(task.task, id, proof)
      await write(place, [{ type: 'task.failed', payload: { id, thread: id, epoch: proof.epoch, reason: noteOf(reason, 'reason'), by: acting.by } }])
      return view(task)
    },

    async tasksBlock(as: string | null, id: string, reason: string, options?: { readonly kind?: string; readonly message?: string; readonly proof?: Proof }): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      const kind = options?.kind ?? null
      if (kind === 'edited') return refuse('invalid_request', 400, "kind: `edited` is the board's own kind, for an edit by someone who does not own the task")
      if (kind !== null && !holdKindShape.test(kind)) return refuse('invalid_request', 400, `kind: ${kind} isn't a hold kind`)
      const note = noteOf(reason, 'reason')
      if (options?.proof !== undefined) fenced(task.task, id, options.proof)
      else {
        const state = stateNow(task.task)
        if (state === 'claimed') return refuse('task_claimed', 409, `#${id} is claimed until ${task.task.claim?.until ?? ''}: only its claim holds it`)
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

    async tasksUnblock(as: string | null, id: string): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      if (finished(task.task.state)) return refuse('task_finished', 409, `#${id} is ${task.task.state}`)
      if (task.task.state !== 'blocked') return view(task)
      await unblocked(place, task, acting)
      return view(task)
    },

    async tasksCancel(as: string | null, id: string, reason: string): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      if (task.task.state === 'completed' || task.task.state === 'canceled') return refuse('task_finished', 409, `#${id} is ${task.task.state}`)
      await write(place, [{ type: 'task.canceled', payload: { id, thread: id, reason: noteOf(reason, 'reason'), by: acting.by } }])
      return view(task)
    },

    async tasksReopen(as: string | null, id: string, reason: string): Promise<BoardMessage> {
      const { acting } = caller(as)
      const place = heldFor(id)
      const task = ownTask(place.log, id)
      if (!finished(task.task.state)) return refuse('task_open', 409, `#${id} is ${stateNow(task.task)}`)
      const note = noteOf(reason, 'reason')
      await write(place, [{ type: 'task.reopened', payload: { id, thread: id, reason: note, by: acting.by } }])
      await send(acting, { re: id }, postInputOf(`Reopened: ${note}`, true))
      return view(task)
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
