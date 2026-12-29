import { join } from 'node:path'
import type { BoardInboxItem, BoardInboxPage } from '@cmodjs/core/src/mod.js'
import { listLineFiles, readLines } from './files.js'
import { isTag, questionsOf } from './asks.js'
import { isAnswer } from './blockers.js'
import { directMembers } from './direct.js'
import { personItemOf, type Period, type PersonItem } from './person.js'
import { deviceOfKey, numberOfKey, type Stream, type Streamed } from './stream.js'
import { isActor, person } from './identity.js'
import { isChannelEntry, isThreadEntry, rootOf, textsOf, threadOf, type BoardEntry, type Log, type Message, type TextOf, type ThreadEntry } from './record.js'
import { inChannel, labelFiltersOf, matches, mentionsOf, messageView, refuse, titlesIn, type Author } from './views.js'

type Reason = 'mention' | 'review' | 'answer' | 'task' | 'thread' | 'channel' | 'reaction'

export type Arrival = { readonly actor: string; readonly entry: ThreadEntry; readonly reasons: readonly Reason[]; readonly isAsked: boolean; readonly snoozed?: { readonly thread: string; readonly until: string } }

const reasonOrder: readonly Reason[] = ['mention', 'review', 'answer', 'task', 'thread', 'channel', 'reaction']

const callsReader: ReadonlySet<Reason> = new Set(['mention', 'answer'])

export type ReaderEntry =
  | { readonly type: 'channel.followed'; readonly channel: string; readonly at: string }
  | { readonly type: 'channel.level'; readonly channel: string; readonly level: 'all' | 'mentions' | 'mute'; readonly at: string }
  | { readonly type: 'inbox.paused'; readonly until: string | null; readonly at: string }
  | { readonly type: 'catchup.shown'; readonly thread: string; readonly at: string }
  | { readonly type: 'catchup.ended'; readonly at: string }
  | { readonly type: 'thread.followed'; readonly thread: string; readonly by: 'asked' | 'posted' | 'mentioned' | 'assigned'; readonly at: string }
  | { readonly type: 'thread.unfollowed'; readonly thread: string; readonly at: string }
  | { readonly type: 'thread.silenced'; readonly thread: string; readonly at: string }
  | { readonly type: 'inbox.manual'; readonly at: string }
  | { readonly type: 'item.arrived'; readonly thread: string; readonly message: string | null; readonly reasons: readonly Reason[]; readonly task?: 'assigned' | 'ready' | 'review'; readonly at: string }
  | { readonly type: 'item.settled'; readonly thread: string; readonly at: string }
  | { readonly type: 'item.read'; readonly thread: string; readonly through: string; readonly at: string }
  | { readonly type: 'item.unread'; readonly thread: string; readonly unread: readonly string[]; readonly at: string }
  | { readonly type: 'item.snoozed'; readonly thread: string; readonly until: string | null; readonly at: string }
  | { readonly type: 'item.woke'; readonly thread: string; readonly at: string }
  | { readonly type: 'item.done'; readonly thread: string; readonly at: string }
  | { readonly type: 'thread.saved'; readonly thread: string; readonly at: string }
  | { readonly type: 'thread.unsaved'; readonly thread: string; readonly at: string }
  | { readonly type: 'posts.read' | 'posts.unread'; readonly posts: readonly string[]; readonly at: string }
  | { readonly type: 'reading.began'; readonly upTo: Readonly<Record<string, number>>; readonly unread: readonly string[]; readonly at: string }

type Item = { thread: string; reasons: Reason[]; unread: string[]; mentions: string[]; task: 'assigned' | 'ready' | 'review' | null; snoozed: string | null; at: string; order: number; version: number }

type Cached = PersonItem & { readonly version: number; readonly key: string }

export type InboxChange = 'arrived' | 'read' | 'unread' | 'done' | 'snoozed' | 'saved'

type Reader = {
  readonly actor: string
  readonly lines: Extract<ReaderEntry, { readonly type: 'item.arrived' }>[]
  readonly channels: Map<string, string>
  readonly muted: Map<string, string>
  pause: { readonly until: string } | null
  catchUp: { current: string | null; seen: string[] }
  readonly threads: Map<string, { readonly by: string; readonly at: string }>
  readonly items: Map<string, Item>
  readonly cleared: Map<string, { readonly item: Item; readonly at: string; readonly order: number }>
  readonly saved: Map<string, { readonly at: string; readonly order: number }>
  readonly levels: Map<string, 'all' | 'mentions' | 'mute'>
  readonly silenced: Map<string, string>
  manual: string | undefined
  readonly follows: Map<string, Period[]>
  readonly quiet: Map<string, Period[]>
  readonly done: Map<string, string>
  readonly putBack: Map<string, string>
  readonly snoozes: Map<string, { readonly until: string; readonly at: string; readonly isOwn: boolean }>
  order: number
  readonly marks: Map<string, { readonly isRead: boolean; readonly at: string }>
  began: { readonly upTo: Readonly<Record<string, number>>; readonly unread: ReadonlySet<string> } | null
}

export type Inbox = ReturnType<typeof createInbox>

type Row = { readonly posts: readonly Message[]; readonly view: (texts: TextOf) => BoardInboxItem }

export function createInbox({ stream, store, now, logs, postKeys, authorOf, canon = (actor) => actor, report = (error: unknown) => { throw error }, changed = () => undefined }: { readonly stream: Stream; readonly store: string; readonly now: () => number; readonly logs: () => readonly Log[]; readonly postKeys: () => ReadonlyMap<string, string>; readonly authorOf: (actor: string) => Author; readonly canon?: (actor: string) => string; readonly report?: (error: unknown) => void; readonly changed?: (reader: string, thread: string, change: InboxChange) => void }) {
  const folder = join(store, 'inbox')
  const removedFollows = join(store, 'removed-follows.jsonl')
  const readers = new Map<string, Reader>()

  type Taking = { readonly stamp: number; readonly handle: string; readonly isKept: boolean }

  const takingHeld = new Map<string, Map<string, Taking>>()

  const forgetTaking = (actor: string, root: string) => void takingHeld.get(actor)?.delete(root)

  const blank = (actor: string): Reader => ({ actor, lines: [], channels: new Map(), muted: new Map(), pause: null, catchUp: { current: null, seen: [] }, threads: new Map(), items: new Map(), cleared: new Map(), saved: new Map(), levels: new Map(), silenced: new Map(), manual: undefined, follows: new Map(), quiet: new Map(), done: new Map(), putBack: new Map(), snoozes: new Map(), order: 0, marks: new Map(), began: null })

  const personItems = new Map<string, Cached>()

  const endPeriod = (periods: Map<string, Period[]>, key: string, at: string) => {
    const held = periods.get(key)
    const open = held?.at(-1)
    if (held !== undefined && open?.until === null) held[held.length - 1] = { from: open.from, until: at }
  }

  const beginPeriod = (periods: Map<string, Period[]>, key: string, at: string) => {
    const held = periods.get(key) ?? []
    if (held.at(-1)?.until !== null) periods.set(key, [...held, { from: at, until: null }])
  }

  const fold = (reader: Reader, entry: ReaderEntry, isOwn: boolean) => {
    if (reader.pause !== null && entry.type === 'item.arrived') reader.lines.push(entry)
    reader.order += 1
    const item = 'thread' in entry && entry.type !== 'thread.followed' && entry.type !== 'thread.unfollowed' ? reader.items.get(entry.thread) : undefined
    switch (entry.type) {
      case 'channel.followed':
        reader.channels.set(entry.channel, entry.at)
        reader.levels.set(entry.channel, 'all')
        endPeriod(reader.quiet, entry.channel, entry.at)
        reader.muted.delete(entry.channel)
        return
      case 'channel.level':
        reader.levels.set(entry.channel, entry.level)
        ;(entry.level === 'all' ? endPeriod : beginPeriod)(reader.quiet, entry.channel, entry.at)
        if (entry.level === 'all') reader.channels.set(entry.channel, entry.at)
        else reader.channels.delete(entry.channel)
        if (entry.level === 'mute') reader.muted.set(entry.channel, entry.at)
        else reader.muted.delete(entry.channel)
        return
      case 'catchup.shown':
        reader.catchUp = { current: entry.thread, seen: [...reader.catchUp.seen, entry.thread] }
        return
      case 'catchup.ended':
        reader.catchUp = { current: null, seen: [] }
        return
      case 'inbox.paused':
        reader.pause = entry.until === null ? null : { until: entry.until }
        if (entry.until === null) reader.lines.length = 0
        return
      case 'thread.followed':
        if (entry.by === 'posted' && reader.actor !== person) return
        forgetTaking(reader.actor, entry.thread)
        if (!reader.threads.has(entry.thread) || (reader.actor === person && entry.by === 'asked')) reader.threads.set(entry.thread, { by: entry.by, at: entry.at })
        if (reader.actor === person && entry.by === 'asked') {
          if (entry.at >= (reader.silenced.get(entry.thread) ?? '')) reader.silenced.delete(entry.thread)
          beginPeriod(reader.follows, entry.thread, entry.at)
        }
        return
      case 'thread.unfollowed':
        forgetTaking(reader.actor, entry.thread)
        reader.threads.delete(entry.thread)
        if (entry.at >= (reader.silenced.get(entry.thread) ?? '')) reader.silenced.delete(entry.thread)
        endPeriod(reader.follows, entry.thread, entry.at)
        return
      case 'inbox.manual':
        if (reader.manual === undefined || entry.at < reader.manual) reader.manual = entry.at
        return
      case 'thread.silenced':
        forgetTaking(reader.actor, entry.thread)
        if (entry.at >= (reader.silenced.get(entry.thread) ?? '')) reader.silenced.set(entry.thread, entry.at)
        if (entry.at >= (reader.threads.get(entry.thread)?.at ?? '')) reader.threads.delete(entry.thread)
        endPeriod(reader.follows, entry.thread, entry.at)
        reader.items.delete(entry.thread)
        return
      case 'item.arrived': {
        const found = item ?? { thread: entry.thread, reasons: [], unread: [], mentions: [], task: null, snoozed: null, at: entry.at, order: reader.order, version: reader.order }
        found.reasons = reasonOrder.filter((reason) => found.reasons.includes(reason) || entry.reasons.includes(reason))
        if (entry.message !== null && !found.unread.includes(entry.message)) found.unread = [...found.unread, entry.message].slice(-1000)
        if (entry.message !== null && entry.reasons.some((reason) => callsReader.has(reason)) && !found.mentions.includes(entry.message)) found.mentions = [...found.mentions, entry.message].slice(-1000)
        if (entry.task !== undefined) found.task = entry.task
        if (entry.reasons.some((reason) => reason !== 'reaction')) found.snoozed = null
        found.at = entry.at
        found.order = reader.order
        found.version = reader.order
        reader.items.set(entry.thread, found)
        reader.cleared.delete(entry.thread)
        return
      }
      case 'item.read':
        if (item === undefined) return
        item.unread = entry.through === entry.thread ? [] : item.unread.filter((id) => !isAtOrBefore(entry.thread, id, entry.through))
        if (entry.through === entry.thread || item.unread.length === 0) item.task = null
        item.version = reader.order
        return
      case 'item.settled':
        if (item?.task !== 'review') return
        item.task = null
        item.version = reader.order
        return
      case 'item.unread':
        reader.putBack.set(entry.thread, entry.at)
        if (item === undefined) return
        item.unread = [...entry.unread]
        item.version = reader.order
        return
      case 'item.snoozed':
        if (entry.until === null) reader.snoozes.delete(entry.thread)
        else reader.snoozes.set(entry.thread, { until: entry.until, at: entry.at, isOwn })
        if (item !== undefined) {
          item.snoozed = entry.until
          item.version = reader.order
        } else if (entry.until !== null && reader.actor !== person) {
          reader.items.set(entry.thread, { thread: entry.thread, reasons: [], unread: [], mentions: [], task: null, snoozed: entry.until, at: entry.at, order: reader.order, version: reader.order })
          reader.cleared.delete(entry.thread)
        }
        return
      case 'item.done':
        reader.done.set(entry.thread, entry.at)
        reader.putBack.delete(entry.thread)
        reader.snoozes.delete(entry.thread)
        if (item !== undefined) reader.cleared.set(entry.thread, { item, at: entry.at, order: reader.order })
        reader.items.delete(entry.thread)
        return
      case 'thread.saved':
        reader.saved.set(entry.thread, { at: entry.at, order: reader.order })
        return
      case 'thread.unsaved':
        reader.saved.delete(entry.thread)
        return
      case 'posts.read':
      case 'posts.unread':
        for (const post of entry.posts) {
          if ((reader.marks.get(post)?.at ?? '') > entry.at) continue
          reader.marks.set(post, { isRead: entry.type === 'posts.read', at: entry.at })
          const found = located(post)
          if (found !== undefined) forgetTaking(reader.actor, found.root.id)
        }
        return
      case 'reading.began': {
        takingHeld.delete(reader.actor)
        const held = reader.began
        const upTo = { ...held?.upTo }
        for (const [device, number] of Object.entries(entry.upTo)) upTo[device] = Math.min(number, upTo[device] ?? number)
        reader.began = { upTo, unread: new Set([...(held?.unread ?? []), ...entry.unread]) }
        return
      }
      case 'item.woke':
        reader.snoozes.delete(entry.thread)
        if (item === undefined) return
        item.snoozed = null
        item.at = entry.at
        item.order = reader.order
        item.version = reader.order
        return
    }
  }

  const isAtOrBefore = (thread: string, id: string, through: string) => {
    if (id === thread) return true
    for (const log of logs()) {
      const ids = log.threads.get(thread)
      if (ids === undefined) continue
      const at = ids.indexOf(id)
      const bound = ids.indexOf(through)
      return at !== -1 && bound !== -1 && at <= bound
    }
    return false
  }

  const changeOf: Partial<Record<ReaderEntry['type'], InboxChange>> = { 'item.arrived': 'arrived', 'item.read': 'read', 'item.unread': 'unread', 'item.done': 'done', 'item.snoozed': 'snoozed', 'thread.saved': 'saved', 'thread.unsaved': 'saved' }

  const told = (reader: Reader, entry: ReaderEntry) => {
    if (!('thread' in entry)) return
    if (reader.actor === person) {
      refresh(entry.thread, true, entry.type === 'thread.saved' || entry.type === 'thread.unsaved' ? 'saved' : undefined)
      return
    }
    const change = changeOf[entry.type]
    if (change !== undefined) changed(reader.actor, entry.thread, change)
  }

  const append = async (reader: Reader, entries: readonly ReaderEntry[]) => {
    for (const entry of entries) fold(reader, entry, true)
    stream.append('r', entries.map((entry) => ({ ...entry, actor: reader.actor })))
    for (const entry of entries) told(reader, entry)
  }

  const loaded = (documents: readonly Streamed<ReaderEntry & { readonly actor: string }>[], isTelling = false) => {
    const manual = readerOf(person).manual
    for (const { id, entry } of documents) {
      const { actor, ...line } = entry
      const reader = readerOf(actor)
      fold(reader, line, stream.isOwn(id))
      if (isTelling) told(reader, line)
    }
    if (isTelling && readerOf(person).manual !== manual) for (const log of logs()) for (const message of log.messages.values()) if (message.re === null) refresh(message.id, true)
  }

  const readerOf = (named: string) => {
    const actor = canon(named)
    const found = readers.get(actor)
    if (found !== undefined) return found
    const fresh = blank(actor)
    readers.set(actor, fresh)
    return fresh
  }

  const located = (id: string): { readonly log: Log; readonly message: Message; readonly root: Message } | undefined => {
    for (const log of logs()) {
      const message = log.messages.get(id)
      if (message !== undefined) return { log, message, root: rootOf(log, id) as Message }
    }
    return undefined
  }

  const isListed = (item: PersonItem | undefined): boolean => item !== undefined && item.isReached && item.clearedAt === null

  const snoozedUntil = (item: PersonItem): string | null => (item.snooze !== null && Date.parse(item.snooze.until) > now() ? item.snooze.until : null)

  function refresh(thread: string, isTelling: boolean, change?: InboxChange): void {
    const reader = readerOf(person)
    const found = located(thread)
    const id = found?.root.id ?? thread
    const item = found === undefined ? undefined : personItemOf(found.log, found.root, { follows: reader.follows.get(id) ?? [], quiet: reader.quiet.get(found.root.channel) ?? [], silencedAt: reader.silenced.get(id), doneAt: reader.done.get(id), unreadAt: reader.putBack.get(id), snooze: reader.snoozes.get(id), isSaved: reader.saved.has(id), manualAt: reader.manual ?? iso() })
    const before = personItems.get(id)
    const key = item === undefined ? '' : JSON.stringify(item)
    if (key === (before?.key ?? '')) {
      if (isTelling && change !== undefined) changed(person, id, change)
      return
    }
    if (item === undefined) personItems.delete(id)
    else {
      reader.order += 1
      personItems.set(id, { ...item, key, version: reader.order })
    }
    if (!isTelling) return
    if (change !== undefined) changed(person, id, change)
    const isNew = isListed(item) && item?.isUnread === true && (!isListed(before) || item.at > (before?.at ?? ''))
    if (isNew) changed(person, id, 'arrived')
    else if (isListed(before) && item?.clearedAt != null) changed(person, id, 'done')
    else if (before !== undefined && item !== undefined && before.isUnread !== item.isUnread) changed(person, id, item.isUnread ? 'unread' : 'read')
    if (item?.snooze != null && item.snooze.until !== before?.snooze?.until) changed(person, id, 'snoozed')
  }

  const unreadOrder = (left: PersonItem, right: PersonItem) => {
    if ((left.question === null) !== (right.question === null)) return left.question === null ? 1 : -1
    return left.question !== null && right.question !== null ? left.question.since.localeCompare(right.question.since) : right.at.localeCompare(left.at)
  }

  const isBlockedOnPerson = (root: Message) => root.task?.blockedBy.some((blocker) => blocker.kind === 'person' && blocker.isAsked !== true) === true

  const unreadReached = (reader: Reader, item: PersonItem): Message[] => postsOf(item.thread).filter((post) => item.reached.includes(post.id) && !isRead(reader, post))

  const rows = (made: readonly Row[]): BoardInboxItem[] => {
    const texts = textsOf(stream, made.flatMap((row) => row.posts))
    return made.map((row) => row.view(texts))
  }

  const rowOf = (row: Row | undefined): BoardInboxItem | undefined => (row === undefined ? undefined : rows([row])[0])

  const personRow = (reader: Reader, item: PersonItem & { readonly version: number }): Row | undefined => {
    const found = located(item.thread)
    if (found === undefined) return undefined
    const posts = postsOf(found.root.id)
    const unread = unreadReached(reader, item)
    const post = found.log.messages.get(item.post) ?? found.root
    const titles = titlesIn(logs)
    const asked = found.root.task?.blocked
    const last = posts.at(-1) ?? found.root
    const view = (texts: TextOf): BoardInboxItem => ({
      id: item.thread,
      thread: item.thread,
      message: found.root.task?.state === 'blocked' && asked?.kind === 'jordan' ? asked.message : null,
      reader: reader.actor,
      first: messageView(found.root, texts(found.root), authorOf, titles),
      last: messageView(last, texts(last), authorOf, titles),
      unread: unread.length,
      mentions: unread.filter(isTag).length,
      unreadFrom: unread[0]?.id ?? null,
      unreadTask: item.isUnread && isBlockedOnPerson(found.root) ? 'review' : null,
      reasons: [...(posts.some(isTag) ? ['mention'] : []), ...(isBlockedOnPerson(found.root) ? ['review'] : []), ...(reader.threads.get(item.thread)?.by === 'asked' ? ['thread'] : [])],
      snoozed: snoozedUntil(item),
      saved: reader.saved.get(item.thread)?.at ?? null,
      cleared: item.clearedAt,
      at: item.at,
      version: item.version,
      why: item.why,
      post: messageView(post, texts(post), authorOf, titles),
      isUnread: item.isUnread,
      isAnswered: item.isAnswered,
      question: item.question === null ? null : { label: item.question.label, since: item.question.since },
    })
    return { posts: [found.root, last, post], view }
  }

  const personPage = (reader: Reader, query: Readonly<Record<string, unknown>>, limit: number, offset: number, labels: ReturnType<typeof labelFiltersOf>): BoardInboxPage => {
    const all = [...personItems.values()].filter((item) => located(item.thread) !== undefined)
    const isSnoozed = (item: PersonItem) => snoozedUntil(item) !== null
    const source =
      query['cleared'] === true
        ? all.filter((item) => item.clearedAt !== null && item.isReached).sort((left, right) => (right.clearedAt as string).localeCompare(left.clearedAt as string))
        : query['saved'] === true
          ? [...reader.saved].sort(([, left], [, right]) => right.order - left.order).flatMap(([thread]) => personItems.get(thread) ?? [])
          : all.filter((item) => isListed(item) && (query['snoozed'] === true) === isSnoozed(item)).sort(query['unread'] === true ? unreadOrder : (left, right) => right.at.localeCompare(left.at))
    const matched = source.filter((item) => {
      if (query['unread'] === true && !item.isUnread) return false
      if (query['read'] === true && item.isUnread) return false
      const root = located(item.thread)?.root
      return root !== undefined && (labels.length === 0 || matches(root, root, { label: labels }, { actor: reader.actor, handle: '' }, authorOf))
    })
    const counted = all.filter((item) => isListed(item) && !isSnoozed(item) && item.isUnread)
    return {
      items: rows(matched.slice(offset, offset + limit).flatMap((item) => personRow(reader, item) ?? [])),
      cursor: String(reader.order),
      older: offset + limit < matched.length ? String(offset + limit) : null,
      questions: counted.filter((item) => item.why === 'question').length,
      mentions: counted.filter((item) => item.why !== 'follow').length,
      unread: counted.filter((item) => item.why === 'follow').length,
    }
  }

  const listedOf = (id: string) => {
    const { root } = located(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)
    const item = personItems.get(root.id)
    return item !== undefined && isListed(item) ? item : refuse('not_in_inbox', 404, `#${id} isn't in your inbox`)
  }

  const viewFor = (reader: Reader, thread: string): BoardInboxItem | null => {
    const item = personItems.get(thread)
    return item === undefined ? null : (rowOf(personRow(reader, item)) ?? null)
  }

  const follows = (reader: Reader, root: Message) => reader.threads.has(root.id)

  const followsChannel = (reader: Reader, channel: string) => [...reader.channels.keys()].some((followed) => inChannel(channel, followed))

  const mutes = (reader: Reader, channel: string) => [...reader.muted.keys()].some((muted) => inChannel(channel, muted))

  const iso = () => new Date(now()).toISOString()

  const postsOf = (thread: string): readonly Message[] => {
    const found = located(thread)
    return found === undefined ? [] : [found.root, ...threadOf(found.log, found.root).replies]
  }

  const isRead = (reader: Reader, message: Message) => {
    if (message.deleted || canon(message.by.actor) === reader.actor) return true
    const mark = reader.marks.get(message.id)
    if (mark !== undefined) return mark.isRead
    const key = postKeys().get(message.id)
    if (reader.began === null || key === undefined || reader.began.unread.has(message.id)) return false
    return numberOfKey(key) <= (reader.began.upTo[deviceOfKey(key)] ?? 0)
  }

  const unreadOf = (actor: string, thread: string): string[] => {
    const reader = readerOf(actor)
    return postsOf(thread).filter((message) => !isRead(reader, message)).map((message) => message.id)
  }

  const takesPart = (actor: string, thread: string): boolean => {
    const reader = readerOf(actor)
    if (reader.threads.has(thread)) return true
    if (directMembers(located(thread)?.root.channel ?? '')?.includes(reader.actor) === true) return true
    const handle = authorOf(reader.actor).handle.toLowerCase()
    return postsOf(thread).some((message) => canon(message.by.actor) === reader.actor || message.mentions.some((named) => named === handle || (named.startsWith(person) && canon(named) === reader.actor)))
  }

  const read = async (reader: Reader, posts: readonly string[]) => {
    const unread = posts.filter((post) => {
      const found = located(post)
      return found === undefined || !isRead(reader, found.message)
    })
    if (unread.length > 0) await append(reader, [{ type: 'posts.read', posts: unread, at: iso() }])
  }

  const begin = () => {
    const upTo: Record<string, number> = {}
    for (const key of postKeys().values()) upTo[deviceOfKey(key)] = Math.max(upTo[deviceOfKey(key)] ?? 0, numberOfKey(key))
    for (const log of logs()) for (const message of log.messages.values()) readerOf(message.by.actor)
    readerOf(person)
    const at = iso()
    const lines = [...readers.values()].map((reader) => {
      const line: ReaderEntry = { type: 'reading.began', upTo, unread: [...reader.items.values()].flatMap((item) => item.unread), at }
      fold(reader, line, true)
      return { ...line, actor: reader.actor }
    })
    stream.append('r', lines)
  }

  const arrivalsFor = (log: Log, entry: BoardEntry): Map<string, ReaderEntry[]> => {
    const at = iso()
    const out = new Map<string, ReaderEntry[]>()
    const add = (named: string, each: ReaderEntry) => {
      const actor = canon(named)
      if (actor === person && (each.type === 'item.arrived' || each.type === 'item.read' || each.type === 'item.settled')) return
      out.set(actor, [...(out.get(actor) ?? []), each])
    }
    if (entry.type === 'message.posted') {
      const { payload } = entry
      const root = rootOf(log, payload.id) as Message
      const writer = canon(payload.by.actor)
      if (root.id === payload.id && writer === person) add(writer, { type: 'thread.followed', thread: root.id, by: 'posted', at })
      if (readerOf(writer).items.has(root.id)) add(writer, { type: 'item.read', thread: root.id, through: payload.id, at })
      const known = new Set([...readers.keys(), root.by.actor, ...threadOf(log, root).replies.map((reply) => reply.by.actor)])
      const handled = (named: string) =>
        [...known].filter((actor) => {
          try {
            return authorOf(actor).handle.toLowerCase() === named
          } catch (error) {
            report(error)
            return false
          }
        })
      const mentioned = new Set([...mentionsOf(payload.text)].flatMap((named) => (named.startsWith(person) ? [canon(named)] : handled(named))).filter(isActor))
      // A member of a direct message hears every post of the other, as if tagged, and no mute or cleared inbox ends that.
      const members = directMembers(root.channel)
      if (members?.includes(writer) === true) for (const other of members) mentioned.add(other)
      const thread = [root, ...threadOf(log, root).replies]
      const waiting = new Set(writer === person ? questionsOf(log, root).map((question) => question.post) : [])
      const answered = new Set([...(payload.schedule === undefined ? thread.filter((asked) => !waiting.has(asked.id) && isAnswer(log, asked, { id: payload.id, root: root.id, actor: payload.by.actor, replyTo: payload.replyTo }, canon, handled)).map((asked) => canon(asked.by.actor)) : []), ...(log.messages.get(payload.id)?.answered ?? []).map(canon)])
      for (const actor of new Set([...readers.keys(), ...mentioned, ...answered])) {
        if (actor === writer && (payload.schedule === undefined || !mentioned.has(actor))) continue
        const reader = readerOf(actor)
        const reasons: Reason[] = [...(mentioned.has(actor) ? (['mention'] as const) : []), ...(answered.has(actor) ? (['answer'] as const) : []), ...(follows(reader, root) && !mutes(reader, root.channel) ? (['thread'] as const) : []), ...(root.id === payload.id && followsChannel(reader, root.channel) && !mutes(reader, root.channel) ? (['channel'] as const) : [])]
        if (reasons.length === 0) continue
        add(actor, { type: 'item.arrived', thread: root.id, message: payload.id, reasons, at })
      }
      return out
    }
    if (entry.type === 'reaction.added') {
      const reacted = log.messages.get(entry.payload.id)
      if (reacted === undefined) return out
      const owner = canon(reacted.by.actor)
      const root = rootOf(log, reacted.id) as Message
      const reactor = canon(entry.payload.by.actor)
      if (readerOf(reactor).items.has(root.id)) add(reactor, { type: 'item.read', thread: root.id, through: threadOf(log, root).replies.at(-1)?.id ?? root.id, at })
      if (isActor(owner) && owner !== reactor && !mutes(readerOf(owner), root.channel)) add(owner, { type: 'item.arrived', thread: root.id, message: reacted.id, reasons: ['reaction'], at })
      return out
    }
    if (entry.type === 'task.created' || entry.type === 'task.assigned') {
      const target = entry.payload.for
      if (target !== null) add(target, { type: 'thread.followed', thread: entry.payload.id, by: 'assigned', at })
      if (target !== null && canon(target) !== canon(entry.payload.by.actor)) add(target, { type: 'item.arrived', thread: entry.payload.id, message: null, reasons: ['task'], task: 'assigned', at })
      return out
    }
    if (entry.type === 'task.blockedByAdded') {
      for (const cause of entry.payload.added) {
        const asked = cause.kind === 'person' ? person : cause.kind === 'agent' ? cause.agent : undefined
        if (asked !== undefined && canon(asked) !== canon(entry.payload.by.actor)) add(asked, { type: 'item.arrived', thread: entry.payload.id, message: null, reasons: ['review'], task: 'review', at })
      }
      return out
    }
    if (entry.type === 'task.blockedByRemoved') {
      for (const key of entry.payload.removed) if (isActor(key) && readerOf(key).items.get(entry.payload.id)?.task === 'review') add(key, { type: 'item.settled', thread: entry.payload.id, at })
      return out
    }
    if (entry.type === 'task.ready' || entry.type === 'task.unblocked') {
      const root = log.messages.get(entry.payload.id)
      if (root?.task === undefined || (entry.type === 'task.unblocked' && root.task.blockedBy.length > 0)) return out
      const target = root.task.for ?? (entry.type === 'task.ready' ? entry.payload.for : null)
      for (const actor of new Set([...readers.keys(), ...(target === null ? [] : [target])])) {
        const reader = readerOf(actor)
        const reasons: Reason[] = [...(target !== null && canon(target) === actor ? (['task'] as const) : []), ...(follows(reader, root) && !mutes(reader, root.channel) ? (['thread'] as const) : [])]
        if (reasons.length > 0) add(actor, { type: 'item.arrived', thread: root.id, message: null, reasons, task: 'ready', at })
      }
    }
    return out
  }

  const itemRow = (reader: Reader, item: Item): Row | undefined => {
    const found = located(item.thread)
    if (found === undefined) return undefined
    const { replies } = threadOf(found.log, found.root)
    const last = replies.at(-1) ?? found.root
    const view = (texts: TextOf): BoardInboxItem => ({
      id: item.thread,
      thread: item.thread,
      message: found.root.task?.state === 'blocked' && found.root.task.blocked?.kind === 'jordan' ? found.root.task.blocked.message : null,
      reader: reader.actor,
      first: messageView(found.root, texts(found.root), authorOf, titlesIn(logs)),
      last: messageView(last, texts(last), authorOf, titlesIn(logs)),
      unread: item.unread.length,
      mentions: mentionsIn(item),
      unreadFrom: item.unread[0] ?? null,
      unreadTask: item.task,
      reasons: [...item.reasons],
      snoozed: item.snoozed,
      saved: reader.saved.get(item.thread)?.at ?? null,
      cleared: reader.cleared.get(item.thread)?.at ?? null,
      at: item.at,
      version: item.version,
    })
    return { posts: [found.root, last], view }
  }

  const itemOf = (reader: Reader, id: string) => {
    const found = located(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)
    const item = reader.items.get(found.root.id) ?? refuse('not_in_inbox', 404, `#${id} isn't in your inbox`)
    return { found, item }
  }

  const mentionsIn = (item: Item) => item.unread.filter((id) => item.mentions.includes(id)).length

  const callsYou = (item: Item) => mentionsIn(item) > 0 || item.task === 'review'

  const isUnread = (item: Item) => item.unread.length > 0 || item.task !== null

  return {
    orderOf: (actor: string, thread: string, list: 'items' | 'cleared' | 'saved' = 'items'): number => {
      const reader = readerOf(actor)
      return (list === 'cleared' ? reader.cleared.get(thread)?.order : list === 'saved' ? reader.saved.get(thread)?.order : reader.items.get(thread)?.order) ?? 0
    },

    async open(): Promise<void> {
      if (!stream.has('r/')) {
        for (const file of await listLineFiles(folder)) {
          const actor = file.slice(0, -'.jsonl'.length)
          if (!isActor(actor)) continue
          stream.append('r', ((await readLines(join(folder, file))) as ReaderEntry[]).map((entry) => ({ ...entry, actor })))
        }
      }
      let hasBegun = false
      for (const each of stream.each<ReaderEntry & { readonly actor: string }>('r/')) {
        loaded([each])
        hasBegun ||= each.entry.type === 'reading.began' && stream.isOwn(each.id)
      }
      if (readerOf(person).manual === undefined) {
        const line: ReaderEntry = { type: 'inbox.manual', at: iso() }
        fold(readerOf(person), line, true)
        stream.append('r', [{ ...line, actor: person }])
      }
      if (!hasBegun) begin()
      for (const log of logs()) for (const message of log.messages.values()) if (message.re === null) refresh(message.id, false)
    },

    noticed(log: Log, entries: readonly BoardEntry[]): void {
      const threads = entries.some(isChannelEntry) ? [...log.messages.values()].flatMap((message) => (message.re === null ? [message.id] : [])) : entries.flatMap((entry) => (isThreadEntry(entry) ? [entry.payload.id, ...('answers' in entry.payload ? (entry.payload.answers ?? []) : [])].map((id) => rootOf(log, id)?.id ?? id) : []))
      for (const thread of new Set(threads)) refresh(thread, true)
    },

    unreadOf: (actor: string, thread: string): string[] => unreadOf(actor, thread),

    keepsUnread(actor: string): (thread: string) => boolean {
      const reader = readerOf(actor)
      const handle = authorOf(reader.actor).handle.toLowerCase()
      const held = takingHeld.get(reader.actor) ?? new Map<string, Taking>()
      takingHeld.set(reader.actor, held)
      return (thread) => {
        const found = located(thread)
        if (found === undefined) return false
        const stamp = found.log.touched.get(found.root.id) ?? 0
        const known = held.get(found.root.id)
        if (known !== undefined && known.stamp === stamp && known.handle === handle) return known.isKept
        const isKept = unreadOf(actor, thread).length > 0 && takesPart(actor, thread)
        held.set(found.root.id, { stamp, handle, isKept })
        return isKept
      }
    },

    takesPart: (actor: string, thread: string): boolean => takesPart(actor, thread),

    async read(actor: string, posts: readonly string[]): Promise<null> {
      await read(readerOf(actor), posts)
      return null
    },

    arrived: (documents: readonly Streamed<ReaderEntry & { readonly actor: string }>[]) => loaded(documents, true),

    async restoreFollows(): Promise<{ readonly restored: number }> {
      const lines = (await readLines(removedFollows)) as { readonly actor: string; readonly thread: string; readonly by: 'posted' | 'mentioned' }[]
      let restored = 0
      for (const { actor, thread, by } of lines) {
        const reader = readerOf(actor)
        if (reader.threads.has(thread) || (by === 'posted' && reader.actor !== person)) continue
        await append(reader, [{ type: 'thread.followed', thread, by, at: iso() }])
        restored += 1
      }
      return { restored }
    },

    arrivals(log: Log, entries: readonly BoardEntry[]): readonly Arrival[] {
      const arrived: Arrival[] = []
      for (const entry of entries.filter(isThreadEntry))
        for (const [actor, each] of arrivalsFor(log, entry)) {
          const reader = readerOf(actor)
          for (const one of each) {
            if (one.type !== 'item.arrived' || !one.reasons.some((reason) => reason !== 'reaction')) continue
            const until = reader.items.get(one.thread)?.snoozed
            arrived.push({ actor, entry, reasons: one.reasons, ...(until ? { snoozed: { thread: one.thread, until } } : {}), isAsked: one.reasons.includes('channel') || (one.reasons.includes('thread') && reader.threads.get(one.thread)?.by === 'asked') })
          }
        }
      return arrived
    },

    async heard(log: Log, entries: readonly BoardEntry[]): Promise<readonly Arrival[]> {
      const arrived: Arrival[] = []
      for (const entry of entries.filter(isThreadEntry))
        for (const [actor, each] of arrivalsFor(log, entry)) {
          const reader = readerOf(actor)
          const arriving = each.flatMap((one) => (one.type === 'item.arrived' ? [{ one, until: reader.items.get(one.thread)?.snoozed }] : []))
          await append(reader, each)
          for (const { one, until } of arriving) if (one.reasons.some((reason) => reason !== 'reaction')) arrived.push({ actor, entry, reasons: one.reasons, ...(until ? { snoozed: { thread: one.thread, until } } : {}), isAsked: one.reasons.includes('channel') || (one.reasons.includes('thread') && reader.threads.get(one.thread)?.by === 'asked') })
        }
      return arrived
    },

    async items(actor: string, query: Readonly<Record<string, unknown>> = {}): Promise<BoardInboxPage> {
      const reader = readerOf(actor)
      if (query['unread'] === true && query['read'] === true) return refuse('invalid_request', 400, 'read: `unread` and `read` contradict each other: pass one')
      if (query['cleared'] === true && query['saved'] === true) return refuse('invalid_request', 400, 'saved: `cleared` and `saved` list different items: pass one')
      const list = query['cleared'] === true ? 'cleared' : query['saved'] === true ? 'saved' : 'items'
      if (reader.actor === person) {
        const size = query['limit'] === undefined ? 50 : typeof query['limit'] === 'number' && Number.isInteger(query['limit']) && query['limit'] >= 1 && query['limit'] <= 500 ? query['limit'] : refuse('invalid_request', 400, 'limit: a page is 1 to 500 items')
        const offset = query['before'] === undefined ? 0 : Number(query['before'])
        if (!Number.isSafeInteger(offset) || offset < 0) return refuse('invalid_cursor', 400, `${String(query['before'])} isn't a page of this inbox`)
        return personPage(reader, query, size, offset, labelFiltersOf(query['label']))
      }
      const limit = query['limit'] === undefined ? 50 : typeof query['limit'] === 'number' && Number.isInteger(query['limit']) && query['limit'] >= 1 && query['limit'] <= 500 ? query['limit'] : refuse('invalid_request', 400, 'limit: a page is 1 to 500 items')
      const before = query['before'] === undefined ? undefined : Number(query['before'])
      if (before !== undefined && !Number.isSafeInteger(before)) return refuse('invalid_cursor', 400, `${String(query['before'])} isn't a page of this inbox`)
      const labels = labelFiltersOf(query['label'])
      const source: Item[] = list === 'cleared' ? [...reader.cleared.values()].map(({ item, order }) => ({ ...item, order })) : list === 'saved' ? [...reader.saved].map(([thread, { at, order }]) => ({ ...(reader.items.get(thread) ?? { thread, reasons: [], unread: [], mentions: [], task: null, snoozed: null, at, version: order }), order })) : [...reader.items.values()]
      const ordered = source.sort((left, right) => right.order - left.order).filter((item) => before === undefined || item.order < before)
      const shown: Row[] = []
      let looked = 0
      let lastLooked: Item | undefined
      for (const item of ordered) {
        if (shown.length >= limit || looked >= 500) break
        looked += 1
        lastLooked = item
        if (list === 'items' && (query['snoozed'] === true) !== (item.snoozed !== null)) continue
        if (query['unread'] === true && !isUnread(item)) continue
        if (query['read'] === true && isUnread(item)) continue
        const found = located(item.thread)
        if (found === undefined) continue
        if (labels.length > 0 && !matches(found.root, found.root, { label: labels }, { actor, handle: '' }, authorOf)) continue
        const shownItem = itemRow(reader, item)
        if (shownItem !== undefined) shown.push(shownItem)
      }
      const counted = [...reader.items.values()].filter((item) => item.snoozed === null && isUnread(item) && located(item.thread) !== undefined)
      const hasMore = lastLooked !== undefined && ordered.indexOf(lastLooked) < ordered.length - 1
      return {
        items: rows(shown),
        cursor: String(reader.order),
        older: hasMore && lastLooked !== undefined ? String(lastLooked.order) : null,
        mentions: counted.filter(callsYou).length,
        unread: counted.filter((item) => !callsYou(item)).length,
      }
    },

    async mark(actor: string, id: string, options: { readonly unread?: boolean } = {}): Promise<BoardInboxItem | null> {
      const reader = readerOf(actor)
      const { log, message, root } = located(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)
      const item = reader.actor === person ? undefined : reader.items.get(root.id)
      const ids = postsOf(root.id).map((each) => each.id)
      if (options.unread === true) {
        const from = ids.slice(ids.indexOf(message.id)).filter((each) => log.messages.get(each)?.by.actor !== actor)
        const posts = from.length === 0 ? [message.id] : from
        const at = iso()
        const listed = reader.actor === person ? (personItems.get(root.id)?.isReached === true ? root.id : undefined) : item?.thread
        await append(reader, [{ type: 'posts.unread', posts, at }, ...(listed === undefined ? [] : [{ type: 'item.unread' as const, thread: listed, unread: posts.slice(-1000), at }])])
      } else {
        await read(reader, message.id === root.id ? ids : [message.id])
        if (message.id === root.id && item !== undefined && isUnread(item)) await append(reader, [{ type: 'item.read', thread: item.thread, through: root.id, at: iso() }])
      }
      if (reader.actor === person) return viewFor(reader, root.id)
      return item === undefined ? null : (rowOf(itemRow(reader, item)) as BoardInboxItem)
    },

    async markAll(actor: string): Promise<{ readonly marked: number }> {
      const reader = readerOf(actor)
      if (reader.actor === person) {
        const posts = [...personItems.values()].filter(isListed).map((item) => postsOf(item.thread))
        const marked = posts.filter((thread) => thread.some((post) => !isRead(reader, post))).length
        await read(reader, posts.flatMap((thread) => thread.map((post) => post.id)))
        return { marked }
      }
      const items = [...reader.items.values()].filter((item) => located(item.thread) !== undefined)
      const unread = items.filter(isUnread)
      await read(reader, items.flatMap((item) => postsOf(item.thread).map((each) => each.id)))
      const at = iso()
      await append(reader, unread.map((item) => ({ type: 'item.read' as const, thread: item.thread, through: item.thread, at })))
      return { marked: unread.length }
    },

    async catchUp(actor: string, options: { readonly keep?: boolean } = {}): Promise<{ readonly item: BoardInboxItem | null; readonly left: number }> {
      const reader = readerOf(actor)
      const { current, seen } = reader.catchUp
      if (reader.actor === person) {
        if (current !== null && options.keep !== true) await read(reader, postsOf(current).map((each) => each.id))
        const waiting = [...personItems.values()].filter((item) => isListed(item) && item.isUnread && snoozedUntil(item) === null && !seen.includes(item.thread) && unreadReached(reader, item).length > 0).sort((left, right) => (left.question === null && right.question === null ? left.at.localeCompare(right.at) : unreadOrder(left, right)))
        const [next] = waiting
        if (next === undefined) {
          if (current !== null) await append(reader, [{ type: 'catchup.ended', at: iso() }])
          return { item: null, left: 0 }
        }
        await append(reader, [{ type: 'catchup.shown', thread: next.thread, at: iso() }])
        return { item: viewFor(reader, next.thread), left: waiting.length - 1 }
      }
      const shown = current === null ? undefined : reader.items.get(current)
      if (shown !== undefined && options.keep !== true) {
        await read(reader, postsOf(shown.thread).map((each) => each.id))
        if (isUnread(shown)) await append(reader, [{ type: 'item.read', thread: shown.thread, through: shown.thread, at: iso() }])
      }
      const waiting = [...reader.items.values()].filter((item) => item.snoozed === null && isUnread(item) && !seen.includes(item.thread) && located(item.thread) !== undefined).sort((left, right) => left.order - right.order)
      const [next] = waiting
      if (next === undefined) {
        if (current !== null) await append(reader, [{ type: 'catchup.ended', at: iso() }])
        return { item: null, left: 0 }
      }
      await append(reader, [{ type: 'catchup.shown', thread: next.thread, at: iso() }])
      return { item: rowOf(itemRow(reader, next)) as BoardInboxItem, left: waiting.length - 1 }
    },

    async pause(actor: string, until: string): Promise<{ readonly until: string }> {
      if (!(Date.parse(until) > now())) return refuse('invalid_request', 400, 'until: a pause ends later than now')
      await append(readerOf(actor), [{ type: 'inbox.paused', until, at: iso() }])
      return { until }
    },

    isPaused: (actor: string): boolean => {
      const paused = readerOf(actor).pause
      return paused !== null && Date.parse(paused.until) > now()
    },

    pauseOf: (actor: string): string | null => readerOf(actor).pause?.until ?? null,

    pauses: (): { readonly actor: string; readonly until: string }[] => [...readers.values()].flatMap((reader) => (reader.pause === null ? [] : [{ actor: reader.actor, until: reader.pause.until }])),

    async endPause(actor: string): Promise<readonly { readonly thread: string; readonly message: string | null; readonly reasons: readonly Reason[]; readonly text: string }[]> {
      const reader = readerOf(actor)
      if (reader.pause === null) return []
      const arrived = [...reader.lines]
      await append(reader, [{ type: 'inbox.paused', until: null, at: iso() }])
      const handed = arrived.flatMap((line) => {
        const found = located(line.message ?? line.thread)
        return found === undefined ? [] : [{ line, post: found.message }]
      })
      const texts = textsOf(stream, handed.map(({ post }) => post))
      return handed.map(({ line, post }) => ({ thread: line.thread, message: line.message, reasons: line.reasons, text: texts(post) }))
    },

    async level(actor: string, target: string, level: string): Promise<{ readonly channel: string; readonly level: string } | { readonly thread: string; readonly level: string }> {
      const found = located(target)
      if (found !== undefined) {
        const reader = readerOf(actor)
        if (level !== 'all' && level !== 'mentions' && level !== 'nothing') return refuse('invalid_request', 400, 'level: a thread takes all, mentions, or nothing')
        if (level === 'nothing' && reader.actor !== person) return refuse('invalid_request', 400, 'level: nothing is for a person, because a post of a person must reach an agent')
        const at = iso()
        await append(reader, [level === 'all' ? { type: 'thread.followed', thread: found.root.id, by: 'asked', at } : level === 'mentions' ? { type: 'thread.unfollowed', thread: found.root.id, at } : { type: 'thread.silenced', thread: found.root.id, at }])
        return { thread: found.root.id, level }
      }
      const channel = target
      if (!/^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*\/?$/.test(channel)) return refuse('invalid_request', 400, 'channel: a channel, or a subtree such as work/')
      if (level !== 'all' && level !== 'mentions' && level !== 'mute') return refuse('invalid_request', 400, 'level: a channel takes all, mentions, or mute')
      await append(readerOf(actor), [{ type: 'channel.level', channel, level, at: iso() }])
      return { channel, level }
    },

    snoozes: (): { readonly actor: string; readonly thread: string; readonly until: string }[] => [...readers.values()].flatMap((reader) => (reader.actor === person ? [...reader.snoozes].map(([thread, { until }]) => ({ actor: person, thread, until })) : [...reader.items.values()].flatMap((item) => (item.snoozed === null || !reader.snoozes.get(item.thread)?.isOwn ? [] : [{ actor: reader.actor, thread: item.thread, until: item.snoozed }])))),

    async wake(actor: string, thread: string, until: string): Promise<boolean> {
      const reader = readerOf(actor)
      if ((reader.actor === person ? reader.snoozes.get(thread)?.until : reader.items.get(thread)?.snoozed) !== until) return false
      await append(reader, [{ type: 'item.woke', thread, at: iso() }])
      return true
    },

    async snooze(actor: string, id: string, until: string | null): Promise<BoardInboxItem> {
      const reader = readerOf(actor)
      if (until !== null && !(Date.parse(until) > now())) return refuse('invalid_request', 400, 'until: a snooze ends later than now')
      const thread = reader.actor === person ? listedOf(id).thread : until === null ? itemOf(reader, id).item.thread : (located(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)).root.id
      await append(reader, [{ type: 'item.snoozed', thread, until, at: iso() }])
      return (reader.actor === person ? viewFor(reader, thread) : rowOf(itemRow(reader, reader.items.get(thread) as Item))) as BoardInboxItem
    },

    async save(actor: string, id: string): Promise<BoardInboxItem> {
      const reader = readerOf(actor)
      const { root } = located(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)
      if (!reader.saved.has(root.id)) await append(reader, [{ type: 'thread.saved', thread: root.id, at: iso() }])
      if (reader.actor === person) return viewFor(reader, root.id) as BoardInboxItem
      const saved = reader.saved.get(root.id) as { readonly at: string }
      return rowOf(itemRow(reader, reader.items.get(root.id) ?? { thread: root.id, reasons: [], unread: [], mentions: [], task: null, snoozed: null, at: saved.at, order: 0, version: reader.order })) as BoardInboxItem
    },

    async unsave(actor: string, id: string): Promise<{ ok: true }> {
      const reader = readerOf(actor)
      const { root } = located(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)
      if (reader.saved.has(root.id)) await append(reader, [{ type: 'thread.unsaved', thread: root.id, at: iso() }])
      return { ok: true }
    },

    settings(actor: string): { readonly paused: string | null; readonly levels: Readonly<Record<string, 'all' | 'mentions' | 'mute'>>; readonly threads: Readonly<Record<string, 'all' | 'nothing'>> } {
      const reader = readerOf(actor)
      const threads = [...reader.threads].flatMap(([thread, { by }]) => (by === 'asked' ? [[thread, 'all'] as const] : []))
      return { paused: reader.pause !== null && Date.parse(reader.pause.until) > now() ? reader.pause.until : null, levels: Object.fromEntries(reader.levels), threads: Object.fromEntries([...threads, ...[...reader.silenced.keys()].map((thread) => [thread, 'nothing'] as const)]) }
    },

    doneAt: (actor: string, thread: string): string | undefined => readerOf(actor).done.get(thread),

    async done(actor: string, id: string): Promise<{ ok: true }> {
      const reader = readerOf(actor)
      const item = reader.actor === person ? listedOf(id) : itemOf(reader, id).item
      await append(reader, [{ type: 'item.done', thread: item.thread, at: iso() }])
      return { ok: true }
    },

    async unfollow(actor: string, id: string): Promise<{ ok: true }> {
      const reader = readerOf(actor)
      const found = located(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)
      if (reader.threads.has(found.root.id) || reader.silenced.has(found.root.id)) await append(reader, [{ type: 'thread.unfollowed', thread: found.root.id, at: iso() }])
      return { ok: true }
    },

    async follow(actor: string, target: string | { readonly channel?: string; readonly id?: string }): Promise<{ follow: Record<string, string> }> {
      const reader = readerOf(actor)
      const channel = typeof target === 'string' ? (located(target) === undefined ? target : undefined) : target.channel
      if (channel !== undefined) {
        if (!/^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*\/?$/.test(channel)) return refuse('invalid_request', 400, 'channel: follow a channel, or a subtree such as work/')
        const at = reader.channels.get(channel)
        if (at !== undefined) return { follow: { channel, by: 'asked', at } }
        const followedAt = iso()
        await append(reader, [{ type: 'channel.followed', channel, at: followedAt }])
        return { follow: { channel, by: 'asked', at: followedAt } }
      }
      const id = typeof target === 'string' ? target : (target.id ?? refuse('invalid_request', 400, 'follow a channel, or a thread by the id of any of its messages'))
      const found = located(id) ?? refuse('message_not_found', 404, `message not found: #${id}`)
      const followed = reader.threads.get(found.root.id)
      if (followed !== undefined && (reader.actor !== person || followed.by === 'asked')) return { follow: { thread: found.root.id, by: followed.by, at: followed.at } }
      const at = iso()
      await append(reader, [{ type: 'thread.followed', thread: found.root.id, by: 'asked', at }])
      return { follow: { thread: found.root.id, by: 'asked', at } }
    },
  }
}
