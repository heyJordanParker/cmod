import { rm } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import type { BoardChannel, BoardChannels, BoardClaim, BoardEvent, BoardEvents, BoardTasks, BoardUnreached, BoardThreads, BoardWrite, InterfaceProvider } from '@cmodjs/core/src/mod.js'
import { boardInterface, type Implementation } from '@cmodjs/core/src/runtime/interfaces.js'
import { isConnectionGone, RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { listed } from '@cmodjs/core/src/utils/text.js'
import { authorsIn, heldBoard, newestOf, readsOf, type BoardReads, type StoredPage } from './copies.js'
import { attachmentShape, createLocalBoard, type LocalBoard } from './engine.js'
import { byOf, sessionOfActor } from './identity.js'
import { createInbox, type Inbox } from './inbox.js'
import { holderKey, holderOf, isId, isModChannel, isThreadId, type Holder } from './ids.js'
import { changesOf, labelsOf, type LabelChange } from './labels.js'
import { isChannelEntry, rootOf, type BoardEntry, type ThreadEntry } from './record.js'
import { createScheduler, runInShell, type Ran, type Scheduler } from './schedules.js'
import { createAliases } from './aliases.js'
import { canonicalActorOf } from './canon.js'
import { boardActor, cursorText, eventView, isCursor, messageView, parseCursor, refuse, type Author } from './views.js'
import { createStatuses } from './status.js'
import { wakesOf, type Wake } from './wake.js'
import { deviceRestMs, deviceWaitMs } from '@cmodjs/core/src/runtime/deadline.js'

const waitMaxMs = 25_000

export type BoardSessions = {
  readonly titleOf: (session: string) => string | undefined
  readonly folderOf: (session: string) => Promise<string | undefined>
  readonly wake: (wake: Wake) => Promise<unknown>
  readonly holds: (session: string) => Promise<boolean | 'unknown'>
  readonly forbids: (session: string, last: string) => Promise<string | null>
  readonly agentOf?: (session: string) => string
  readonly knownAgentOf?: (session: string) => string | undefined
  readonly handleOf?: (agent: string) => string | undefined
  readonly agentRecords?: (sinceMs: number) => readonly (readonly [session: string, agent: string, atMs: number])[]
  readonly actingAs?: (session: string) => string
  readonly runs?: (session: string) => Promise<boolean>
  readonly projects?: () => Promise<readonly string[]>
}

export type BoardOptions = {
  readonly store: string
  readonly device: Promise<string>
  readonly now: () => number
  readonly after: (ms: number, run: () => unknown) => void
  readonly sessions: BoardSessions
  readonly report: (error: unknown) => void
  readonly run?: (command: string, folder: string, limitMs: number, session?: string) => Promise<Ran>
  readonly peers?: () => Promise<readonly BoardPeer[]>
  readonly changed?: (change: BoardChange) => void
  readonly told?: (event: BoardEvent) => void
  readonly ask?: (write: BoardWrite) => Promise<readonly unknown[]>
}

export type BoardPeer = { readonly key: string; readonly name: string; readonly isDevice: boolean; readonly call: (method: string, args: readonly unknown[], signal?: AbortSignal) => Promise<unknown> }

export type BoardChange = { readonly holder: string; readonly seq: number }

export type ServedBoard = { readonly implementation: Implementation; readonly opened: Promise<void>; readonly openSession: (session: string) => Promise<void>; readonly titled: (session: string) => void; readonly heard: (device?: string) => void; readonly relinked: (device: string) => void; readonly intake: (session: string, post: string) => void; readonly turnEnded: (session: string) => void; readonly refreshed: (session: string) => void; readonly close: () => Promise<void> }

type Methods = Readonly<Record<string, (...args: readonly unknown[]) => unknown>>

type Proof = { readonly epoch: number; readonly token: string }

const olderBoardFiles = ['local.db', 'local.db-wal', 'local.db-shm']

export { deviceRestMs, deviceWaitMs }

const readMethods = new Set(['thread', 'threads', 'tasksList', 'schedules', 'inboxItems', 'poll'])

const waitOf = (value: unknown) => (typeof value === 'number' && value > 0 ? Math.min(value * 1000, waitMaxMs) : 0)

const authorFreshMs = 30_000

const authorsOf = (titleOf: (session: string) => string | undefined, handleOf: ((agent: string) => string | undefined) | undefined, now: () => number) => {
  const owner = userInfo().username
  const known = new Map<string, { readonly author: Author; readonly at: number }>()
  const author = (actor: string): Author => {
    const session = sessionOfActor(actor)
    if (session === undefined) return { kind: 'person', handle: owner, name: owner, avatar: null }
    const held = known.get(actor)
    if (held !== undefined && now() - held.at < authorFreshMs) return held.author
    const handle = handleOf?.(session) ?? session.slice(0, 8)
    const title = titleOf(session)
    const named: Author = { kind: 'agent', handle, name: title ?? handle, avatar: null }
    if (title !== undefined) known.set(actor, { author: named, at: now() })
    return named
  }
  return Object.assign(author, { forget: (actor: string) => known.delete(actor) })
}

export type ReadBoard = Pick<InterfaceProvider<typeof boardInterface>, 'thread' | 'threads' | 'tasksList' | 'inboxItems' | 'schedules'>

export async function readBoard(options: { readonly store: string; readonly device: string; readonly now?: () => number }): Promise<ReadBoard> {
  const board = heldBoard({ store: options.store, device: options.device, now: options.now ?? Date.now, authorOf: authorsOf(() => undefined, undefined, options.now ?? Date.now) })
  await board.engine.open()
  await board.inbox.open()
  await board.scheduler.open()
  const reads = readsOf(board)
  return {
    thread: async (as, id, range) => reads.thread(as, id, range),
    threads: async (as, query) => reads.threads(as, query),
    tasksList: async (as, query) => board.engine.tasksList(as, query),
    inboxItems: async (as, query) => {
      const page = await reads.inboxItems(as, query)
      return { items: page.items, older: page.older, mentions: page['mentions'] ?? 0, unread: page['unread'] ?? 0 }
    },
    schedules: async (as, query) => reads.schedules(as, query),
  }
}

export function openBoard(options: BoardOptions): ServedBoard {
  const { store, now, after, sessions, report } = options
  const authorOf = authorsOf(sessions.titleOf, sessions.handleOf, now)
  const canon = canonicalActorOf((session) => sessions.knownAgentOf?.(session) ?? [...copies.values()].flatMap((copy) => copy.board?.agentOf(session) ?? [])[0])
  const statuses = createStatuses({
    now,
    after,
    told: (thread, actor, status) => options.told?.(aliases.out({ cursor: cursorText({}), type: 'thread.status', createdAt: new Date(now()).toISOString(), payload: { thread, actor, status }, actor: { id: actor, ...authorOf(actor) } })),
  })
  const waiters = new Set<() => void>()
  const sessionsOpened = new Map<string, Promise<void>>()
  const openSession = (session: string): Promise<void> => {
    const known = sessionsOpened.get(session)
    if (known !== undefined) return known
    const opening = opened.then(() => engine.openSession(session)).then(() => scheduler.openSession(session))
    sessionsOpened.set(session, opening)
    opening.catch(() => sessionsOpened.delete(session))
    return opening
  }
  const holdsHere = async (session: string): Promise<boolean | 'unknown'> => {
    const held = await sessions.holds(session)
    if (held === false) {
      sessionsOpened.delete(session)
      engine.closeSession(session)
      scheduler.closeSession(session)
    }
    return held
  }
  const isSessionHere = async (session: string): Promise<boolean> => {
    if ((await holdsHere(session)) !== true) return false
    await openSession(session)
    return true
  }
  const labelsSent = new Map<string, string | null>()
  const labelChanged = (change: LabelChange) => {
    if (change.kind === 'channel' || change.kind === 'agent') {
      const key = `${change.kind}:${change.id}`
      if (labelsSent.get(key) === change.label) return
      labelsSent.set(key, change.label)
    }
    options.told?.({ cursor: cursorText({}), type: 'label.changed', createdAt: new Date(now()).toISOString(), payload: { ...change }, actor: boardActor })
    const stored = change.kind === 'thread' ? aliases.in(change.id) : change.id
    if (stored !== change.id) labelChanged({ ...change, id: stored })
  }
  const told = (event: BoardEvent) => {
    options.told?.(event)
    for (const change of changesOf(event)) labelChanged(change)
  }
  const titled = (session: string) => {
    for (const named of new Set([session, sessions.knownAgentOf?.(session)])) {
      if (named === undefined) continue
      authorOf.forget(`person+${named}`)
      labelChanged({ kind: 'agent', id: named, label: authorOf(`person+${named}`).name })
    }
  }
  const heard = async (holder: Holder, entries: readonly BoardEntry[]) => {
    const log = engine.logOf(holder)
    if (log === undefined) return
    const key = holderKey(holder)
    const arrivals = (await inbox.heard(log, entries).catch((error: unknown) => (report(error), []))).filter(({ actor }) => !inbox.isPaused(actor))
    const followers = [...new Set(arrivals.flatMap(({ actor }) => sessionOfActor(actor) ?? []))]
    const running = new Set((await Promise.all(followers.map(async (session) => ((await (sessions.runs?.(session) ?? false)) ? [session] : [])))).flat())
    for (const wake of wakesOf(log, entries.filter((entry): entry is ThreadEntry => !isChannelEntry(entry)), arrivals, (session) => running.has(session), { authorOf, cursorOf: (entry) => cursorText({ [key]: entry.seq }), agentOf: sessions.agentOf ?? ((session) => session), titleOf: engine.titleOf }))void sessions.wake({ ...wake, ...(wake.post === undefined ? {} : { post: aliases.out(wake.post) }) }).catch(report)
    for (const entry of entries) {
      if (entry.type === 'message.posted') {
        const root = rootOf(log, entry.payload.id)
        if (root !== undefined) statuses.clearReply(root.id, entry.payload.by.actor)
      }
      if (entry.type === 'task.renewed') continue
      const message = isChannelEntry(entry) ? undefined : log.messages.get(entry.payload.id)
      told(aliases.out(eventView(entry, cursorText({ [key]: entry.seq }), message === undefined ? undefined : messageView(message, authorOf, engine.titleOf), authorOf)))
    }
    options.changed?.({ holder: key, seq: log.seq })
    wakeWaiters()
  }
  const settlePause = async (actor: string, until: string) => {
    if (inbox.pauseOf(actor) !== until) return
    const session = sessionOfActor(actor)
    const arrived = await inbox.endPause(actor)
    if (session === undefined || arrived.length === 0) return
    const isRunning = (await (sessions.runs?.(session) ?? false)) === true
    if (!isRunning && !arrived.some(({ reasons }) => reasons.some((reason) => reason === 'mention' || reason === 'task'))) return
    void sessions.wake({ session, text: `<board-event>${JSON.stringify({ type: 'inbox.resumed', items: arrived })}</board-event>` }).catch(report)
  }
  const wakeSnooze = async (actor: string, thread: string, until: string) => {
    if (!(await inbox.wake(actor, thread, until))) return
    options.told?.(aliases.out({ cursor: cursorText({}), type: 'item.woke', createdAt: new Date(now()).toISOString(), payload: { thread, reader: actor }, actor: boardActor }))
    wakeWaiters()
  }
  const holdSnooze = (actor: string, thread: string, until: string) => after(Math.max(0, Date.parse(until) - now()), () => wakeSnooze(actor, thread, until).catch(report))
  const holdPause = (actor: string, until: string) => after(Math.max(0, Date.parse(until) - now()), () => settlePause(actor, until).catch(report))
  const pause = async (as: unknown, until: unknown): Promise<{ readonly until: string | null }> => {
    const reader = actor(as as string | null)
    if (until === null) {
      const current = inbox.pauseOf(reader)
      if (current !== null) await settlePause(reader, current)
      return { until: null }
    }
    await inbox.pause(reader, until as string)
    holdPause(reader, until as string)
    return { until: until as string }
  }
  let changes = 0
  const wakeWaiters = () => {
    changes += 1
    for (const waiter of waiters) waiter()
  }
  let engine: LocalBoard
  let inbox: Inbox
  let scheduler: Scheduler
  let own: BoardReads
  let hasScheduler = false
  const closing = new AbortController()
  const opened = (async () => {
    engine = createLocalBoard({ store, device: await options.device, now, after, authorOf, canon, statusesOf: statuses.of, foreignLogs: () => copyLogs(), onWrite: heard, ...(sessions.runs === undefined ? {} : { runs: sessions.runs }) })
    inbox = createInbox({ store, now, logs: () => engine.holders().flatMap((holder) => engine.logOf(holder) ?? []), authorOf, canon, report })
    scheduler = createScheduler({ store, board: engine, now, after, authorOf, holds: holdsHere, forbids: sessions.forbids, run: options.run ?? runInShell, onFail: (schedule, error) => report(new Error(`schedule ${schedule} failed to fire`, { cause: error })) })
    hasScheduler = true
    own = readsOf({ engine, inbox, scheduler })
    for (const left of olderBoardFiles) await rm(join(store, 'board', left), { force: true })
    await engine.open()
    await inbox.open()
    for (const { actor, until } of inbox.pauses()) holdPause(actor, until)
    for (const { actor, thread, until } of inbox.snoozes()) holdSnooze(actor, thread, until)
    if (closing.signal.aborted) return
    await scheduler.open()
  })()



  const waited = async <Answer>(ms: number, read: () => Promise<Answer>, isEmpty: (answer: Answer) => boolean): Promise<Answer> => {
    const until = now() + ms
    for (;;) {
      const seen = changes
      const answer = await read()
      if (!isEmpty(answer) || now() >= until) return answer
      if (changes !== seen) continue
      await new Promise<void>((resolve) => {
        const done = () => {
          waiters.delete(done)
          resolve()
        }
        waiters.add(done)
        after(until - now(), done)
      })
    }
  }

  const actor = (as: string | null) => byOf(as).actor
  const wakeOf = (input: unknown) => {
    const labels = typeof input === 'object' && input !== null ? (input as { readonly labels?: unknown }).labels : undefined
    const wake = typeof labels === 'object' && labels !== null ? (labels as Record<string, unknown>)['wake'] : undefined
    return typeof wake === 'string' ? wake : undefined
  }
  const heldHere = async (session: string | undefined) => {
    if (session === undefined || (await sessions.holds(session)) === true) return
    throw new RpcError(rpcCodes.notHeld, `this cmod serve holds no session ${session}.`)
  }
  const local = {
    upload: (as, file) => engine.upload(as as string | null, file),
    attachment: (as, id) => engine.attachment(as as string | null, id as string),
    download: (as, id) => engine.download(as as string | null, id as string),
    post: async (as, channel, input) => (await heldHere(wakeOf(input)), engine.post(as as string | null, channel as string, input)),
    reply: (as, id, input) => engine.reply(as as string | null, id as string, input),
    delete: (as, id) => engine.delete(as as string | null, id as string),
    move: (as, id, channel) => engine.move(as as string | null, id as string, channel as string),
    edit: (as, id, text, given) => engine.edit(as as string | null, id as string, text as string, given as { readonly revision?: number }),
    label: (as, id, change) => engine.label(as as string | null, id as string, change as { readonly set?: unknown; readonly unset?: unknown; readonly if?: unknown }),
    react: (as, id, emoji, given) => engine.react(as as string | null, id as string, emoji as string, given as { readonly remove?: boolean }),
    schedule: (as, target, input) => scheduler.schedule(as as string | null, target as string | { readonly re: string }, input as Readonly<Record<string, unknown>>, typeof (input as Record<string, unknown>)['folder'] === 'string' ? ((input as Record<string, unknown>)['folder'] as string) : null),
    schedules: (as, query) => own.schedules(as as string | null, query as Readonly<Record<string, unknown>> | undefined),
    cancelSchedule: (as, id) => scheduler.cancelSchedule(as as string | null, id as string),
    pauseSchedule: (as, id) => scheduler.pauseSchedule(as as string | null, id as string),
    resumeSchedule: (as, id) => scheduler.resumeSchedule(as as string | null, id as string),
    editSchedule: (as, id, input) => scheduler.editSchedule(as as string | null, id as string, input as Readonly<Record<string, unknown>>),
    thread: (as, id, range) => own.thread(as as string | null, id as string, range as { readonly after?: string; readonly limit?: number }),
    threads: (as, query) => own.threads(as as string | null, query as Readonly<Record<string, unknown>>),
    typing: (as, thread) => {
      const id = thread as string
      const log = engine.logFor(id)
      const root = log === undefined ? undefined : rootOf(log, id)
      if (root === undefined) return refuse('not_found', 404, `no thread ${id} on this device`)
      const actor = byOf(as as string | null).actor
      options.told?.(aliases.out({ cursor: cursorText({}), type: 'user.typing', createdAt: new Date(now()).toISOString(), payload: { thread: root.id, actor }, actor: { id: actor, ...authorOf(actor) } }))
      return { ok: true }
    },
    channels: (as, query) => own.channels(as as string | null, query as Readonly<Record<string, unknown>>),
    createChannel: (as, path, options) => engine.createChannel(as as string | null, path as string, options),
    renameChannel: (as, path, to) => engine.renameChannel(as as string | null, path as string, to as string),
    archiveChannel: (as, path) => engine.archiveChannel(as as string | null, path as string),
    unarchiveChannel: (as, path) => engine.unarchiveChannel(as as string | null, path as string),
    deleteChannel: (as, path) => engine.deleteChannel(as as string | null, path as string),
    tasksCreate: async (as, target, input) => (await heldHere(typeof target === 'string' ? wakeOf(input) : undefined), engine.tasksCreate(as as string | null, target as string | { readonly re: string }, input)),
    tasksList: (as, query) => own.tasksList(as as string | null, query as Readonly<Record<string, unknown>>),
    tasksClaim: (as, target, given) => engine.tasksClaim(as as string | null, target, given as { readonly lease?: number; readonly token?: string }),
    tasksRenew: (as, id, proof, lease) => engine.tasksRenew(as as string | null, id as string, proof as Proof, lease as number | undefined),
    tasksRelease: (as, id, proof) => engine.tasksRelease(as as string | null, id as string, proof as Proof),
    tasksComplete: (as, id, proof, result) => engine.tasksComplete(as as string | null, id as string, proof as Proof, result as string | undefined),
    tasksFail: (as, id, proof, reason) => engine.tasksFail(as as string | null, id as string, proof as Proof, reason as string),
    tasksBlock: (as, id, reason, given) => engine.tasksBlock(as as string | null, id as string, reason as string, given as { readonly kind?: string; readonly message?: string; readonly proof?: Proof }),
    tasksUnblock: (as, id) => engine.tasksUnblock(as as string | null, id as string),
    tasksCancel: (as, id, reason) => engine.tasksCancel(as as string | null, id as string, reason as string),
    tasksReopen: (as, id, reason) => engine.tasksReopen(as as string | null, id as string, reason as string),
    tasksAssign: (as, id, to) => engine.tasksAssign(as as string | null, id as string, to as string | null),
    poll: (as, query) => {
      const given = query as Readonly<Record<string, unknown>> | undefined
      return given?.['entries'] === true ? storedAfter(given['after']) : own.poll(as as string | null, given)
    },
    inboxItems: (as, query) => own.inboxItems(as as string | null, query as Readonly<Record<string, unknown>>),
    labels: () => labelsNow(false),
    inboxMark: (as, id, given) => inbox.mark(actor(as as string | null), id as string, given as { readonly unread?: boolean }),
    inboxSnooze: async (as, id, until) => {
      const reader = actor(as as string | null)
      const item = await inbox.snooze(reader, id as string, until as string | null)
      if (until !== null) holdSnooze(reader, String(item['thread']), until as string)
      return item
    },
    inboxDone: (as, id) => inbox.done(actor(as as string | null), id as string),
    inboxSave: (as, id) => inbox.save(actor(as as string | null), id as string),
    inboxUnsave: (as, id) => inbox.unsave(actor(as as string | null), id as string),
    inboxSettings: (as) => inbox.settings(actor(as as string | null)),
    inboxMarkAll: (as) => inbox.markAll(actor(as as string | null)),
    inboxPause: pause,
    inboxCatchUp: (as, options) => inbox.catchUp(actor(as as string | null), options as { readonly keep?: boolean } | undefined),
    inboxLevel: (as, channel, level) => inbox.level(actor(as as string | null), channel as string, level as string),
    inboxUnfollow: (as, id) => inbox.unfollow(actor(as as string | null), id as string),
    inboxRestoreFollows: () => inbox.restoreFollows(),
    inboxFollow: (as, target) => inbox.follow(actor(as as string | null), target as string | { readonly channel?: string; readonly id?: string }),
  } satisfies Methods
  const ownMethod = (method: string) => (local as Methods)[method]

  const aliases = createAliases(
    (id) => engine.logFor(id)?.messages.get(id) ?? [...copies.values()].flatMap((copy) => copy.board?.engine.logOf(holderOf(id))?.messages.get(id) ?? [])[0],
    function* () {
      for (const holder of engine.holders()) for (const message of engine.logOf(holder)?.messages.values() ?? []) if (message.re === null && !isThreadId(message.id)) yield message.id
    },
  )

  const inboxKey = 'inbox/'
  const schedulesKey = 'schedules/'
  const agentsKey = 'agents/'
  const storedAfter = (after: unknown): StoredPage => {
    const start = parseCursor(typeof after === 'string' ? after : undefined)
    const under = (prefix: string) => Object.fromEntries(Object.entries(start).flatMap(([key, count]) => (key.startsWith(prefix) ? [[key.slice(prefix.length), count]] : [])))
    const prefixed = (prefix: string, counts: Readonly<Record<string, number>>) => Object.fromEntries(Object.entries(counts).map(([key, count]) => [`${prefix}${key}`, count]))
    const board = engine.stored(start)
    const readers = inbox.stored(under(inboxKey))
    const schedules = scheduler.stored(under(schedulesKey))
    const sinceMs = start[agentsKey] ?? 0
    const agents = sessions.agentRecords?.(sinceMs) ?? []
    const agentsMs = agents.reduce((newest, [, , at]) => Math.max(newest, at), sinceMs)
    return { entries: board.entries, readers: readers.lines, schedules: schedules.lines, authors: authorsIn(board.entries, authorOf), ...(agents.length === 0 ? {} : { agents }), cursor: cursorText({ ...board.cursor, ...prefixed(inboxKey, readers.counts), ...prefixed(schedulesKey, schedules.counts), ...(agentsMs === 0 ? {} : { [agentsKey]: agentsMs }) }) }
  }

  const notHeldId = (id: string): never => {
    throw new RpcError(rpcCodes.notHeld, `No device holds thread ${id}.`)
  }
  const isNotHeld = (error: unknown) => error instanceof RpcError && error.code === rpcCodes.notHeld
  const isUnreached = (error: unknown) => isConnectionGone(error) || (error instanceof RpcError && error.code === rpcCodes.notProvided)
  const isUnanswered = (error: unknown) => isUnreached(error) || (error instanceof RpcError && error.code === rpcCodes.methodNotFound)
  const peersNow = async () => (await options.peers?.()) ?? []
  const callOn = (peer: BoardPeer, method: string, args: readonly unknown[], signal?: AbortSignal) => (peer.isDevice ? peer.call('local', [method, args], signal) : peer.call(method, args, signal))

  const leaseMs = 60_000
  const lostAt = new Map<string, number>()

  const homeOfId = (id: string): Holder | undefined => {
    let best: { readonly holder: Holder; readonly epoch: number } | undefined
    for (const each of [engine, ...[...copies.values()].flatMap((copy) => copy.board?.engine ?? [])]) {
      const epoch = each.epochOf(id)
      const holder = epoch > (best?.epoch ?? 0) ? each.homeOf(id) : undefined
      if (holder !== undefined) best = { holder, epoch }
    }
    if (best !== undefined) return best.holder
    return isThreadId(id) ? (engine.homeOf(id) ?? [...copies.values()].flatMap((copy) => copy.board?.engine.homeOf(id) ?? [])[0]) : holderOf(id)
  }

  const tookOver = async (id: string, holder: Holder | undefined): Promise<boolean> => {
    const key = holder === undefined ? id : holderKey(holder)
    const since = lostAt.get(key) ?? now()
    lostAt.set(key, since)
    if (now() - since < leaseMs) return false
    const sources = [...copies.values()].flatMap((copy) => (copy.board?.engine.epochOf(id) ?? -1) >= 0 ? [copy.board as NonNullable<Copy['board']>] : [])
    const source = sources.sort((left, right) => right.engine.epochOf(id) - left.engine.epochOf(id))[0]
    const log = source?.engine.logFor(id)
    if (source === undefined || log === undefined) return false
    await engine.adopt(id, log, source.engine.epochOf(id) + 1, holder === undefined ? 'unknown' : holderKey(holder))
    lostAt.delete(key)
    return true
  }

  const onHolder = async (id: string, method: string, args: readonly unknown[]): Promise<unknown> => {
    const holder = homeOfId(id)
    const isHere = holder === undefined ? false : holder.kind === 'device' ? holder.device === engine.deviceKey : holder.kind === 'session' && (await isSessionHere(holder.session))
    if (isHere) return ownMethod(method)?.(...args)
    const peers = await peersNow()
    const asked = peers.filter((peer) => (holder === undefined || holder.kind === 'session' ? peer.isDevice : peer.key === holderKey(holder)))
    const offline: string[] = holder?.kind === 'device' && asked.length === 0 ? [`device ${holder.device}`] : []
    for (const peer of asked) {
      try {
        const answered = await callOn(peer, method, args)
        lostAt.delete(holder === undefined ? id : holderKey(holder))
        return answered
      } catch (error) {
        if (isUnreached(error)) offline.push(peer.name)
        else if (!isNotHeld(error)) throw error
      }
    }
    if (offline.length > 0 && !readMethods.has(method) && (await tookOver(id, holder))) return ownMethod(method)?.(...args)
    if (offline.length > 0 && readMethods.has(method))
      for (const mirror of peers.filter((peer) => !peer.isDevice)) {
        try {
          return await mirror.call(method, args)
        } catch (error) {
          if (!isNotHeld(error) && !isUnanswered(error)) throw error
        }
      }
    if (offline.length > 0) throw new RpcError(rpcCodes.notProvided, `${listed(offline)} ${offline.length === 1 ? 'is' : 'are'} offline, so ${id} takes no ${method} until it returns.`)
    if (holder === undefined) return notHeldId(id)
    if (holder.kind === 'session') return ownMethod(method)?.(...args)
    throw new RpcError(rpcCodes.notHeld, `No mod named ${holderKey(holder).slice(0, -1)} provides ${boardInterface}, so nothing holds ${id}.`)
  }

  const onSessionHolder = async (session: string, method: string, args: readonly unknown[], here: () => unknown): Promise<unknown> => {
    if (await isSessionHere(session)) return here()
    for (const peer of (await peersNow()).filter((each) => each.isDevice)) {
      try {
        return await callOn(peer, method, args)
      } catch (error) {
        if (!isNotHeld(error) && !isUnreached(error)) throw error
      }
    }
    return here()
  }

  const logsOf = (held: Pick<LocalBoard, 'holders' | 'logOf'>) => held.holders().flatMap((holder) => held.logOf(holder) ?? [])
  const ownLogs = () => logsOf(engine)
  const copyLogs = (except?: string) => [...copies.values()].flatMap((copy) => (copy.key === except || copy.board === undefined ? [] : logsOf(copy.board.engine)))
  type Copy = { readonly key: string; name: string; board: ReturnType<typeof heldBoard> | undefined; reads: BoardReads | undefined; cursor: string | undefined; asOf: string | null; isCurrent: boolean; restUntil: number; work: Promise<void>; filling: Promise<void> | undefined }
  const copies = new Map<string, Copy>()
  const copyFor = (peer: BoardPeer): Copy => {
    const known = copies.get(peer.key)
    if (known !== undefined) return ((known.name = peer.name), known)
    const made: Copy = { key: peer.key, name: peer.name, board: undefined, reads: undefined, cursor: undefined, asOf: null, isCurrent: false, restUntil: 0, work: Promise.resolve(), filling: undefined }
    copies.set(peer.key, made)
    return made
  }
  const isCursorGone = (error: unknown) => error instanceof RpcError && (error.data as { readonly code?: string } | undefined)?.code === 'cursor_gone'
  const storedOf = async (copy: Copy, cursor: string | undefined): Promise<StoredPage> => {
    const peer = (await peersNow()).find((each) => each.isDevice && each.key === copy.key)
    if (peer === undefined) throw new RpcError(rpcCodes.notProvided, `cmod serve reaches no device ${copy.name}.`)
    const waited = new AbortController()
    after(deviceWaitMs, () => waited.abort())
    return (await callOn(peer, 'poll', [null, { entries: true, ...(cursor === undefined ? {} : { after: cursor }) }], waited.signal)) as StoredPage
  }
  const missed = (copy: Copy, error: unknown) => {
    copy.isCurrent = false
    copy.restUntil = now() + deviceRestMs
    const bytes = error instanceof RpcError ? (error.data as { readonly bytes?: unknown } | undefined)?.bytes : undefined
    if (typeof bytes === 'number') report(new Error(`${copy.name}'s Board is ${(bytes / 1_048_576).toFixed(1)} MB, over the relay's limit a message`))
  }
  const filled = async (copy: Copy) => {
    try {
      const page = await storedOf(copy, undefined)
      const board = heldBoard({ store, device: copy.key, now, authorOf, canon, foreignLogs: () => [...ownLogs(), ...copyLogs(copy.key)] })
      board.take(page)
      copy.board = board
      copy.reads = readsOf(board)
      copy.cursor = page.cursor
      copy.asOf = newestOf(page) ?? null
      copy.isCurrent = true
      wakeWaiters()
    } catch (error) {
      missed(copy, error)
    }
  }
  const fill = (copy: Copy): Promise<void> => {
    const filling = copy.work.then(() => filled(copy))
    copy.work = filling
    copy.filling = filling
    void filling.then(() => copy.filling === filling && (copy.filling = undefined))
    return filling
  }
  const caughtUp = (copy: Copy) => {
    copy.work = copy.work.then(async () => {
      const { board, cursor } = copy
      if (board === undefined || cursor === undefined) return filled(copy)
      try {
        const page = await storedOf(copy, cursor)
        const events = board.take(page)
        copy.cursor = page.cursor
        copy.asOf = newestOf(page) ?? copy.asOf
        copy.isCurrent = true
        for (const event of events) told(aliases.out(event))
        wakeWaiters()
      } catch (error) {
        if (isCursorGone(error)) return filled(copy)
        missed(copy, error)
      }
    })
  }
  const copiesRead = async () => {
    const devices = (await peersNow()).filter((peer) => peer.isDevice)
    for (const copy of devices.map(copyFor)) if (copy.board === undefined && copy.filling === undefined && now() >= copy.restUntil) void fill(copy)
    await Promise.all([...copies.values()].flatMap((copy) => (copy.board === undefined && copy.filling !== undefined ? [copy.filling] : [])))
    const linked = new Set(devices.map((peer) => peer.key))
    return {
      held: [...copies.values()].flatMap((copy) => (copy.reads === undefined ? [] : [{ key: copy.key, reads: copy.reads }])),
      unreached: [...copies.values()].filter((copy) => !copy.isCurrent || !linked.has(copy.key)).map((copy): BoardUnreached => ({ device: copy.name, asOf: copy.asOf })),
    }
  }
  const copiedThread = (id: string) => {
    if (engine.epochOf(id) > 0) return undefined
    if (isThreadId(id)) return engine.homeOf(id) !== undefined ? undefined : [...copies.values()].find((copy) => copy.board?.engine.logFor(id)?.messages.has(id) === true)?.reads
    const holder = holderOf(id)
    if (holder.kind === 'provider' || (holder.kind === 'device' && holder.device === engine.deviceKey) || engine.logOf(holder) !== undefined) return undefined
    return [...copies.values()].find((copy) => copy.board?.engine.logOf(holder)?.messages.has(id) === true)?.reads
  }

  const restingUntil = new Map<string, number>()
  const modsGathered = async <Page>(method: string, args: readonly unknown[]): Promise<{ readonly pages: readonly Page[]; readonly unreached: readonly BoardUnreached[] }> => {
    const answers = await Promise.all(
      (await peersNow())
        .filter((peer) => !peer.isDevice)
        .map(async (peer) => {
          if ((restingUntil.get(peer.key) ?? 0) > now()) return { unreached: peer.name }
          const waited = new AbortController()
          after(deviceWaitMs, () => waited.abort())
          try {
            const page = (await callOn(peer, method, args, waited.signal)) as Page
            restingUntil.delete(peer.key)
            return { page }
          } catch (error) {
            if (waited.signal.aborted) {
              restingUntil.set(peer.key, now() + deviceRestMs)
              return { unreached: peer.name }
            }
            if (!isUnanswered(error)) report(new Error(`${peer.name} answered no ${boardInterface}.${method}`, { cause: error }))
            return { skipped: peer.name }
          }
        }),
    )
    return { pages: answers.flatMap((answer) => ('page' in answer ? [answer.page] : [])), unreached: answers.flatMap((answer) => ('unreached' in answer ? [{ device: answer.unreached, asOf: null }] : [])) }
  }
  const gathered = async <Page>(method: Exclude<keyof BoardReads, 'thread' | 'inboxItems'>, args: readonly [unknown, unknown], here: () => Page | Promise<Page>, withMods = false): Promise<{ readonly pages: readonly Page[]; readonly unreached: readonly BoardUnreached[] }> => {
    const [copied, mods] = await Promise.all([copiesRead(), withMods ? modsGathered<Page>(method, args) : { pages: [], unreached: [] }])
    const [as, query] = args as readonly [string | null, Readonly<Record<string, unknown>> | undefined]
    const fromCopies = copied.held.map(({ reads }) => (reads[method] as (as: string | null, query: Readonly<Record<string, unknown>> | undefined) => Page)(as, query))
    return { pages: [await here(), ...fromCopies, ...mods.pages], unreached: [...copied.unreached, ...mods.unreached] }
  }
  const withUnreached = <Page extends object>(page: Page, unreached: readonly BoardUnreached[]) => (unreached.length === 0 ? page : { ...page, unreached: [...unreached] })
  const mergedCursor = (cursors: readonly string[]) => {
    const merged: Record<string, number> = {}
    for (const each of cursors) for (const [key, seq] of Object.entries(parseCursor(each))) merged[key] = Math.max(merged[key] ?? 0, seq)
    return cursorText(merged)
  }
  const deviceCursors = (pages: readonly { readonly cursor: string }[]) => pages.flatMap((page) => (isCursor(page.cursor) ? [page.cursor] : []))
  const placeOf = (at: number, id: string) => `${at}.${id}`
  const byPlace = (left: { readonly at: number; readonly id: string }, right: { readonly at: number; readonly id: string }) => left.at - right.at || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)

  const threadsMerged = async (as: unknown, query: unknown) => {
    const given = (query ?? {}) as Readonly<Record<string, unknown>>
    const limit = typeof given['limit'] === 'number' ? given['limit'] : 50
    const { pages, unreached } = await gathered<BoardThreads>('threads', [as, query], () => local.threads(as, query), true)
    const found = pages
      .flatMap((page) => page.threads)
      .map((each) => ({ each, at: Date.parse((each.last ?? each.message).createdAt), id: each.message.id }))
      .sort(byPlace)
    const page = found.slice(-limit)
    const oldest = page[0]
    const hasOlder = found.length > page.length || pages.some((each) => each.older !== null)
    return withUnreached({ threads: page.map(({ each }) => each), cursor: mergedCursor(deviceCursors(pages)), older: hasOlder && oldest !== undefined ? placeOf(oldest.at, oldest.id) : null }, unreached)
  }

  const joined = (left: BoardChannel, right: BoardChannel): BoardChannel => {
    const sum = (first?: number, second?: number) => (first === undefined && second === undefined ? undefined : (first ?? 0) + (second ?? 0))
    const lastIndex = Math.max(left.lastIndex ?? 0, right.lastIndex ?? 0)
    const messages = sum(left.messages, right.messages)
    const threads = sum(left.threads, right.threads)
    const rules = left.rules ?? right.rules
    return { path: left.path, ...(rules === undefined ? {} : { rules }), ...(lastIndex === 0 ? {} : { lastIndex }), ...(messages === undefined ? {} : { messages }), ...(threads === undefined ? {} : { threads }) }
  }

  const channelsMerged = async (as: unknown, query: unknown) => {
    const given = (query ?? {}) as Readonly<Record<string, unknown>>
    const limit = typeof given['limit'] === 'number' ? given['limit'] : 100
    const { pages, unreached } = await gathered<BoardChannels>('channels', [as, query], () => local.channels(as, query), true)
    const rows = new Map<string, BoardChannel>()
    for (const row of pages.flatMap((page) => page.channels)) rows.set(row.path, joined(rows.get(row.path) ?? { path: row.path }, row))
    const found = [...rows.values()].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
    const page = found.slice(0, limit)
    const hasMore = found.length > page.length || pages.some((each) => each.cursor !== null)
    return withUnreached({ channels: page, cursor: hasMore && page.length > 0 ? (page.at(-1) as BoardChannel).path : null }, unreached)
  }

  const isChannelMissing = (error: unknown) => error instanceof RpcError && (error.data as { readonly code?: string } | undefined)?.code === 'channel_not_found'

  const channelChange = async (method: string, as: unknown, args: readonly unknown[]) => {
    const peers = (await peersNow()).filter((peer) => peer.isDevice)
    const settle = (run: () => unknown) => Promise.resolve().then(run).then((value) => ({ value }), (error: unknown) => ({ error }))
    const answers = await Promise.all([settle(() => ownMethod(method)?.(as, ...args)), ...peers.map((peer) => settle(() => callOn(peer, method, [as, ...args])))])
    const failed = answers.flatMap((answer) => ('error' in answer ? [answer.error] : []))
    const refused = failed.find((error) => !isUnreached(error) && !isChannelMissing(error))
    if (refused !== undefined) throw refused
    const first = answers.find((answer) => 'value' in answer)
    if (first === undefined) throw failed.find(isChannelMissing) ?? failed[0]
    return first.value
  }

  const tasksMerged = async (as: unknown, query: unknown) => {
    const given = (query ?? {}) as Readonly<Record<string, unknown>>
    const limit = typeof given['limit'] === 'number' ? given['limit'] : 50
    const isLatest = given['latest'] === true
    const { pages, unreached } = await gathered<BoardTasks & { readonly active?: readonly number[] }>('tasksList', [as, query], () => local.tasksList(as, query), true)
    const rows = pages.flatMap((page) => page.tasks.map((task, index) => ({ task, id: task.id, at: Date.parse(task.createdAt), active: page.active?.[index] ?? Date.parse(task.createdAt) })))
    const ordered = isLatest ? rows.sort((left, right) => left.active - right.active).slice(-limit) : rows.sort(byPlace).slice(0, limit)
    const last = ordered.at(-1)
    const bound = typeof given['cursor'] === 'string' ? given['cursor'] : null
    return withUnreached({ tasks: ordered.map((row) => row.task), cursor: last === undefined ? bound : placeOf(last.at, last.id) }, unreached)
  }

  const inboxMerged = async (as: unknown, query: unknown) => {
    const given = (query ?? {}) as Readonly<Record<string, unknown>>
    const limit = typeof given['limit'] === 'number' ? given['limit'] : 50
    const before = typeof given['before'] === 'string' ? parseCursor(given['before']) : undefined
    const asked = (key: string) => (before === undefined ? given : { ...given, before: String(before[key]) })
    const listed = given['cleared'] === true ? 'cleared' : given['saved'] === true ? 'saved' : 'at'
    const { held, unreached } = await copiesRead()
    const holders = [{ key: engine.deviceKey, reads: own }, ...held].filter((each) => before === undefined || before[each.key] !== undefined)
    const pages = await Promise.all(holders.map(async ({ key, reads }) => ({ key, page: await reads.inboxItems(as as string | null, asked(key)) })))
    const items = pages.flatMap(({ key, page }) => page.items.map((item, index) => ({ key, item, order: page.orders[index] ?? 0 }))).sort((left, right) => (String(left.item[listed]) < String(right.item[listed]) ? 1 : -1))
    const shown = items.slice(0, limit)
    const older: Record<string, number> = {}
    for (const { key, page } of pages) {
      const cut = items.slice(limit).some((each) => each.key === key)
      const lastShown = shown.filter((each) => each.key === key).at(-1)
      if (cut) older[key] = lastShown?.order ?? (before?.[key] ?? Number.MAX_SAFE_INTEGER)
      else if (page.older !== null) older[key] = Number(page.older)
    }
    return withUnreached({ items: shown.map((each) => each.item), older: Object.keys(older).length > 0 ? cursorText(older) : null, mentions: pages.reduce((sum, { page }) => sum + (typeof page['mentions'] === 'number' ? page['mentions'] : 0), 0), unread: pages.reduce((sum, { page }) => sum + (typeof page['unread'] === 'number' ? page['unread'] : 0), 0) }, unreached)
  }

  const pollMerged = async (as: unknown, query: unknown) => {
    const given = (query ?? {}) as Readonly<Record<string, unknown>>
    const ask = (from: Readonly<Record<string, unknown>>) => gathered<BoardEvents>('poll', [as, from], () => local.poll(as, from) as BoardEvents)
    const start = given['after'] === undefined && given['last'] === undefined ? { ...given, after: mergedCursor(deviceCursors((await ask({ ...given, wait: 0 })).pages)) } : given
    const read = async () => {
      const { pages, unreached } = await ask({ ...start, wait: 0 })
      const events = pages.flatMap((page) => page.events).sort((left, right) => (left.createdAt < right.createdAt ? -1 : left.createdAt > right.createdAt ? 1 : 0))
      const shown = typeof given['last'] === 'number' ? events.slice(-Math.max(given['last'], 1)) : events
      return withUnreached({ events: shown, cursor: mergedCursor([...(typeof start['after'] === 'string' ? [start['after']] : []), ...deviceCursors(pages)]) }, unreached)
    }
    return waited(waitOf(given['wait']), read, (answer) => answer.events.length === 0)
  }

  const labelsNow = async (isMerged: boolean) => {
    if (isMerged) await copiesRead()
    const copied = isMerged ? [...copies.values()].flatMap((copy) => (copy.board === undefined ? [] : [{ logs: logsOf(copy.board.engine), authorOf: copy.board.authorOf }])) : []
    return labelsOf(
      [{ logs: ownLogs(), authorOf }, ...copied].flatMap(({ logs, authorOf: of }) => logs.map((log) => ({ log, authorOf: of }))),
      (id) => aliases.out(id),
      (sessions.agentRecords?.(0) ?? []).map(([session, agent]) => [session, agent] as const),
      (await sessions.projects?.()) ?? [],
    )
  }

  const peerCursors = new Map<string, string>()
  let hearingPeers = Promise.resolve()
  const heardDevice = (device: string) => {
    const copy = copies.get(device)
    if (copy !== undefined) return caughtUp(copy)
    hearingPeers = hearingPeers
      .then(async () => {
        const peer = (await peersNow()).find((each) => each.isDevice && each.key === device)
        if (peer === undefined) return
        const after = peerCursors.get(device)
        const page = (await callOn(peer, 'poll', [null, after === undefined ? {} : { after }])) as BoardEvents
        peerCursors.set(device, page.cursor)
        if (after !== undefined) for (const event of page.events) told(aliases.out(event))
      })
      .catch((error: unknown) => {
        if (!isUnreached(error)) report(error)
      })
  }

  const written = async (as: unknown, action: BoardWrite['action'], target: string, text: string, labels: Record<string, string> | undefined) => {
    if (typeof as !== 'string' || options.ask === undefined) return { text, labels }
    let kept = { text, labels }
    for (const answer of await options.ask({ session: as, action, target, text, ...(labels === undefined ? {} : { labels }) })) {
      if (typeof answer !== 'object' || answer === null) continue
      const given = answer as { readonly text?: unknown; readonly labels?: unknown; readonly refuse?: unknown }
      if (typeof given.refuse === 'string') return refuse('refused', 403, `A beforePost listener refused the ${action}: ${given.refuse}`)
      kept = { text: typeof given.text === 'string' ? given.text : kept.text, labels: typeof given.labels === 'object' && given.labels !== null ? { ...kept.labels, ...(given.labels as Record<string, string>) } : kept.labels }
    }
    return kept
  }
  const filed = async (as: unknown, input: unknown): Promise<unknown> => {
    const given = typeof input === 'object' && input !== null ? (input as Readonly<Record<string, unknown>>) : undefined
    const files = given?.['attachments']
    if (!Array.isArray(files)) return input
    const ids = files.map((file: unknown) => (typeof file === 'string' ? file : typeof file === 'object' && file !== null ? (file as { readonly id?: unknown }).id : undefined))
    if (ids.some((id) => typeof id !== 'string')) return refuse('invalid_request', 400, 'attachments: each is the id of a file cmod board upload stored, or the file it answered')
    for (const id of ids as string[]) if (!attachmentShape.test(id)) return refuse('attachment_not_found', 404, `attachment not found: ${id}`)
    return { ...given, attachments: await Promise.all((ids as string[]).map((id) => onHolder(id, 'attachment', [as, id]))) }
  }
  const writtenInput = async (as: unknown, action: 'post' | 'reply', target: string, given: unknown) => {
    const input = await filed(as, given)
    const fields = typeof input === 'string' ? { text: input } : ((input ?? {}) as { readonly text?: unknown; readonly labels?: Record<string, string> })
    const text = typeof fields.text === 'string' ? fields.text : ''
    const kept = await written(as, action, target, text, fields.labels)
    if (kept.text === text && kept.labels === fields.labels) return input
    return { ...fields, text: kept.text, ...(kept.labels === undefined ? {} : { labels: kept.labels }) }
  }

  const claimAnywhere = async (as: unknown, target: unknown, given: unknown) => {
    if (typeof target === 'string') return onHolder(target, 'tasksClaim', [as, target, given])
    const here = await local.tasksClaim(as, target, given)
    if (here !== null) return here
    for (const peer of (await peersNow()).filter((each) => each.isDevice)) {
      try {
        const claim = await callOn(peer, 'tasksClaim', [as, target, given])
        if (claim !== null) return claim
      } catch (error) {
        if (!isUnreached(error)) throw error
      }
    }
    return null
  }

  const methods: Methods = {
    upload: (as, file) => local.upload(as, file),
    download: (as, id) => onHolder(id as string, 'download', [as, id]),
    post: async (as, channel, given) => {
      const input = await writtenInput(as, 'post', channel as string, given)
      if (isModChannel(channel as string)) return onHolder(channel as string, 'post', [as, channel, input])
      const wake = wakeOf(input)
      return wake === undefined ? local.post(as, channel, input) : onSessionHolder(wake, 'post', [as, channel, input], () => engine.post(as as string | null, channel as string, input))
    },
    reply: async (as, id, given) => onHolder(id as string, 'reply', [as, id, await writtenInput(as, 'reply', id as string, given)]),
    delete: (as, id) => onHolder(id as string, 'delete', [as, id]),
    move: (as, id, channel) => onHolder(id as string, 'move', [as, id, channel]),
    edit: async (as, id, text, given) => onHolder(id as string, 'edit', [as, id, (await written(as, 'edit', id as string, text as string, undefined)).text, given]),
    label: (as, id, change) => onHolder(id as string, 'label', [as, id, change]),
    react: (as, id, emoji, given) => onHolder(id as string, 'react', [as, id, emoji, given]),
    schedule: async (as, target, input) => {
      const given = (await filed(as, input)) as Readonly<Record<string, unknown>>
      const folder = typeof given['folder'] === 'string' ? given['folder'] : as === null ? undefined : await sessions.folderOf(as as string)
      const sent = folder === undefined ? given : { ...given, folder }
      return typeof target === 'object' && target !== null ? onHolder((target as { readonly re: string }).re, 'schedule', [as, target, sent]) : local.schedule(as, target, sent)
    },
    schedules: async (as, query) => (await gathered<readonly unknown[]>('schedules', [as, query], () => local.schedules(as, query))).pages.flat(),
    cancelSchedule: (as, id) => onHolder(id as string, 'cancelSchedule', [as, id]),
    pauseSchedule: (as, id) => onHolder(id as string, 'pauseSchedule', [as, id]),
    resumeSchedule: (as, id) => onHolder(id as string, 'resumeSchedule', [as, id]),
    editSchedule: (as, id, input) => onHolder(id as string, 'editSchedule', [as, id, input]),
    thread: (as, id, range) => copiedThread(id as string)?.thread(as as string | null, id as string, range as { readonly after?: string; readonly limit?: number }) ?? onHolder(id as string, 'thread', [as, id, range]),
    threads: threadsMerged,
    typing: (as, thread) => onHolder(thread as string, 'typing', [as, thread]),
    channels: channelsMerged,
    createChannel: (as, path, options) => channelChange('createChannel', as, [path, options]),
    renameChannel: (as, path, to) => channelChange('renameChannel', as, [path, to]),
    archiveChannel: (as, path) => channelChange('archiveChannel', as, [path]),
    unarchiveChannel: (as, path) => channelChange('unarchiveChannel', as, [path]),
    deleteChannel: (as, path) => channelChange('deleteChannel', as, [path]),
    tasksCreate: async (as, target, given) => {
      const input = await filed(as, given)
      if (typeof target === 'object' && target !== null) return onHolder((target as { readonly re: string }).re, 'tasksCreate', [as, target, input])
      if (isModChannel(target as string)) return onHolder(target as string, 'tasksCreate', [as, target, input])
      const wake = wakeOf(input)
      const made = (await (wake === undefined ? local.tasksCreate(as, target, input) : onSessionHolder(wake, 'tasksCreate', [as, target, input], () => engine.tasksCreate(as as string | null, target as string, input)))) as { readonly claim?: BoardClaim }
      return made
    },
    tasksList: tasksMerged,
    tasksClaim: async (as, target, given) => {
      const wait = typeof target === 'object' && target !== null ? waitOf((target as Record<string, unknown>)['wait']) : 0
      const claim = await (wait === 0 ? claimAnywhere(as, target, given) : claimWithin(as, target, given, now() + wait))
      return claim
    },
    tasksRenew: (as, id, proof, lease) => onHolder(id as string, 'tasksRenew', [as, id, proof, lease]),
    tasksRelease: (as, id, proof) => onHolder(id as string, 'tasksRelease', [as, id, proof]),
    tasksComplete: (as, id, proof, result) => onHolder(id as string, 'tasksComplete', [as, id, proof, result]),
    tasksFail: (as, id, proof, reason) => onHolder(id as string, 'tasksFail', [as, id, proof, reason]),
    tasksBlock: (as, id, reason, given) => onHolder(id as string, 'tasksBlock', [as, id, reason, given]),
    tasksUnblock: (as, id) => onHolder(id as string, 'tasksUnblock', [as, id]),
    tasksCancel: (as, id, reason) => onHolder(id as string, 'tasksCancel', [as, id, reason]),
    tasksReopen: (as, id, reason) => onHolder(id as string, 'tasksReopen', [as, id, reason]),
    tasksAssign: (as, id, to) => onHolder(id as string, 'tasksAssign', [as, id, to]),
    labels: () => labelsNow(true),
    poll: pollMerged,
    inboxItems: inboxMerged,
    inboxMark: (as, id, given) => onHolder(id as string, 'inboxMark', [as, id, given]),
    inboxSnooze: (as, id, until) => onHolder(id as string, 'inboxSnooze', [as, id, until]),
    inboxDone: (as, id) => onHolder(id as string, 'inboxDone', [as, id]),
    inboxSave: (as, id) => onHolder(id as string, 'inboxSave', [as, id]),
    inboxUnsave: (as, id) => onHolder(id as string, 'inboxUnsave', [as, id]),
    inboxSettings: (as) => inbox.settings(actor(as as string | null)),
    inboxUnfollow: (as, id) => onHolder(id as string, 'inboxUnfollow', [as, id]),
    inboxRestoreFollows: () => inbox.restoreFollows(),
    inboxLevel: async (as, channel, level) => {
      const own = await inbox.level(actor(as as string | null), channel as string, level as string)
      await Promise.all((await peersNow()).map((peer) => callOn(peer, 'inboxLevel', [as, channel, level]).catch((error: unknown) => {
        if (!isUnanswered(error)) report(new Error(`${peer.name} keeps no level for ${String(channel)}`, { cause: error }))
      })))
      return own
    },
    inboxCatchUp: (as, options) => inbox.catchUp(actor(as as string | null), options as { readonly keep?: boolean } | undefined),
    inboxPause: async (as, until) => {
      const own = await pause(as, until)
      await Promise.all((await peersNow()).map((peer) => callOn(peer, 'inboxPause', [as, until]).catch((error: unknown) => {
        if (!isUnanswered(error)) report(new Error(`${peer.name} keeps no pause for ${String(as)}`, { cause: error }))
      })))
      return own
    },
    inboxMarkAll: async (as) => {
      const own = await inbox.markAll(actor(as as string | null))
      const others = await Promise.all(
        (await peersNow()).map((peer) =>
          callOn(peer, 'inboxMarkAll', [as]).then(
            (answered) => (answered as { readonly marked: number }).marked,
            (error: unknown) => {
              if (!isUnanswered(error)) report(new Error(`${peer.name} marks nothing read for ${String(as)}`, { cause: error }))
              return 0
            },
          ),
        ),
      )
      return { marked: own.marked + others.reduce((sum, each) => sum + each, 0) }
    },
    inboxFollow: async (as, target) => {
      const id = typeof target === 'string' ? (isId(target) ? target : undefined) : (target as { readonly id?: string }).id
      if (id !== undefined) return onHolder(id, 'inboxFollow', [as, target])
      await Promise.all(
        (await peersNow()).map((peer) =>
          callOn(peer, 'inboxFollow', [as, target]).catch((error: unknown) => {
            if (!isUnanswered(error)) report(new Error(`${peer.name} follows nothing for ${String(as)}`, { cause: error }))
          }),
        ),
      )
      return local.inboxFollow(as, target)
    },
    local: (method, args) => {
      const run = typeof method === 'string' ? ownMethod(method) : undefined
      if (run === undefined || !Array.isArray(args)) throw new RpcError(rpcCodes.invalidParams, `${boardInterface}.local takes a ${boardInterface} method and its arguments.`)
      return run(...(args as unknown[]))
    },
  }

  async function claimWithin(as: unknown, target: unknown, given: unknown, until: number): Promise<unknown> {
    for (;;) {
      const seen = changes
      const claim = await claimAnywhere(as, target, given)
      if (claim !== null || now() >= until) return claim
      if (changes !== seen) continue
      await new Promise<void>((resolve) => {
        const done = () => {
          waiters.delete(done)
          resolve()
        }
        waiters.add(done)
        after(until - now(), done)
      })
    }
  }

  const implementation: Implementation = Object.fromEntries(
    Object.entries(methods).map(([name, method]) => [
      name,
      async (as: unknown, ...rest: unknown[]) => {
        await opened
        if (name === 'local') return method(as, ...rest)
        const [actor, ...given] = aliases.in([as, ...rest])
        return aliases.out(await method(typeof actor === 'string' && sessions.actingAs !== undefined ? sessions.actingAs(actor) : actor, ...given))
      },
    ]),
  )

  return {
    implementation,
    opened,
    heard: (device) => {
      if (device !== undefined) heardDevice(device)
      wakeWaiters()
    },
    relinked: (device) => {
      const copy = copies.get(device)
      if (copy !== undefined) copy.work = copy.work.then(() => filled(copy))
    },
    openSession,
    titled,
    intake: (session, post) => {
      const id = aliases.in(post)
      const log = engine.logFor(id)
      const root = log === undefined ? undefined : rootOf(log, id)
      if (root !== undefined) statuses.set(root.id, `person+${sessions.actingAs?.(session) ?? session}`, session)
    },
    turnEnded: (session) => statuses.clearSession(session),
    refreshed: (session) => statuses.refresh(session),
    close: async () => {
      closing.abort()
      if (hasScheduler) await scheduler.close()
    },
  }
}

