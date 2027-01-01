import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { ifMissing } from '../files.js'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import type { BoardChannel, BoardChannels, BoardClaim, BoardEvent, BoardEvents, BoardTasks, BoardUnreached, BoardThreads, BoardWrite, InterfaceProvider } from '@cmodjs/core/src/mod.js'
import { boardInterface, type Implementation } from '@cmodjs/core/src/runtime/interfaces.js'
import { isConnectionGone, RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { readsOf, type BoardReads } from './reads.js'
import { indexInWorker } from '../text-index.js'
import { openStore, type Database } from '../database.js'
import { boardDatabase, deviceOfKey, type Streamed } from './stream.js'
import { attachmentShape, createLocalBoard, type BoardSource, type LocalBoard } from './engine.js'
export type { BoardRepository } from './pictures.js'
import type { BoardRepository } from './pictures.js'
import { byOf, callerOf, isActor, namedAccountOf, person, sessionOfActor } from './identity.js'
import { createTestUser, deleteTestUser, recordAccount, recordedAccounts, testUserNamed, testUsers, type Account } from './accounts.js'
import { startTestBoard, type TestBoard } from '../test-user.js'
import { createInbox, type Inbox, type Arrival } from './inbox.js'
import { isModChannel, isThreadId, type Holder } from './ids.js'
import { directoryOf, type Directory, type KnownAgent } from './directory.js'
import { changesOf, labelsOf, type LabelChange } from './labels.js'
import { isThreadEntry, hasReplied, rootOf, type BoardEntry, type Message, type Log, type Look, type ThreadEntry } from './record.js'
import { createChecks } from './blockers.js'
import { createScheduler, runInShell, type Ran, type Scheduler, type Stored } from './schedules.js'
import { createAliases } from './aliases.js'
import { canonicalActorOf } from './canon.js'
import { boardActor, cursorText, eventView, isCursor, inboxFields, messageView, parseCursor, pickerOf, refuse, taskFields, type Author, type PlacedArtifact } from './views.js'
import { titleOf as wholeTitle } from '@cmodjs/core/src/references.js'
import { createStatuses } from './status.js'
import { waitingOf } from './waiting.js'
import { wakeOf, wakesOf, type Wake } from './wake.js'
import { deviceRestMs, deviceWaitMs } from '@cmodjs/core/src/runtime/deadline.js'
import type { ReaderEntry } from './inbox.js'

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
  readonly agentsNewest?: () => readonly KnownAgent[]
  readonly loadTitles?: (agents: readonly string[]) => Promise<void>
  readonly agentOfShort?: (short: string) => string | undefined
  // The id of the agent of this type in this folder, which starts with no prompt when it does not run, as `sessions.start` does.
  readonly agentOfType?: (agentType: string, cwd: string) => Promise<string>
  readonly isRunning?: (session: string) => boolean
  // Whether the session runs on another computer, whose paths a file here has none of.
  readonly isAway?: (session: string) => boolean
  readonly agentRecords?: (sinceMs: number) => readonly (readonly [session: string, agent: string, atMs: number])[]
  readonly actingAs?: (session: string) => string
  readonly runs?: (session: string) => Promise<boolean>
  readonly works?: (session: string) => Promise<boolean>
  readonly projects?: () => Promise<readonly string[]>
  readonly mailsOf?: (post: string) => readonly { readonly id: number; readonly session: string; readonly state: string; readonly at: string }[]
  readonly reword?: (session: string, id: number, rewrite: (text: string) => string) => Promise<boolean>
  readonly turnOf?: (session: string) => { readonly isOpen: boolean; readonly endedAt: number | undefined } | undefined
  readonly heldPostsOf?: (session: string) => readonly string[]
  readonly hasMailWaiting?: (session: string) => boolean
}

export type BoardOptions = {
  readonly store: string
  readonly database: Database
  readonly device: Promise<string>
  readonly now: () => number
  readonly after: (ms: number, run: () => unknown) => void
  readonly sessions: BoardSessions
  readonly report: (error: unknown) => void
  readonly run?: (command: string, folder: string, limitMs: number, session?: string) => Promise<Ran>
  readonly peers?: () => Promise<readonly BoardPeer[]>
  readonly changed?: (change: BoardChange) => void
  readonly told?: (event: BoardEvent) => void
  readonly woke?: (wake: Wake) => void
  readonly ask?: (write: BoardWrite) => Promise<readonly unknown[]>
  readonly repository?: BoardRepository
  readonly fetchFull?: (device: string, id: string) => Promise<Buffer | undefined>
  readonly deviceName?: string
  readonly compact?: () => void
  readonly sources?: () => Promise<readonly BoardSource[]>
}

export type BoardPeer = { readonly key: string; readonly name: string; readonly call: (method: string, args: readonly unknown[], signal?: AbortSignal) => Promise<unknown> }

export type BoardChange = { readonly holder: string; readonly seq: number }

export type ServedBoard = { readonly implementation: Implementation; readonly opened: Promise<void>; readonly indexed: Promise<void>; readonly sessionHere: (session: string) => unknown; readonly titled: (session: string) => void; readonly intake: (session: string, post: string, text: string) => void; readonly answering: (session: string, unsent: readonly string[]) => void; readonly turnEnded: (session: string) => void; readonly mailChanged: (post: string) => void; readonly turnChanged: (session: string) => void; readonly refreshed: (session: string) => void; readonly testUsersOpen: () => readonly string[]; readonly close: () => Promise<void> }

type Methods = Readonly<Record<string, (...args: readonly unknown[]) => unknown>>

type Proof = { readonly epoch: number; readonly token: string }


export { deviceRestMs, deviceWaitMs }


const waitOf = (value: unknown) => (typeof value === 'number' && value > 0 ? Math.min(value * 1000, waitMaxMs) : 0)

const authorFreshMs = 30_000

const directoryFreshMs = 2000

const testIdleMs = 30_000

const queuedSeq = 'board-queued'

const externalWakesKey = 'board-external-wakes'

const maxExternalWakes = 500

const queueRetryMs = 1000

const authorsOf = (titleOf: (session: string) => string | undefined, handleOf: ((agent: string) => string | undefined) | undefined, now: () => number, personName: () => string | null = () => null, personLook: () => Look | null = () => null, agentOfShort?: (short: string) => string | undefined, artifactOf?: (id: string) => PlacedArtifact | undefined, agentName?: (actor: string) => string | undefined) => {
  const owner = userInfo().username
  const known = new Map<string, { readonly author: Author; readonly at: number }>()
  const author = (actor: string): Author => {
    const account = namedAccountOf(actor)
    if (account !== undefined) return { kind: account.kind, handle: account.name, name: account.name, avatar: null }
    const session = sessionOfActor(actor)
    if (session === undefined) return { kind: 'person', handle: owner, name: personName() ?? owner, avatar: personLook() }
    const held = known.get(actor)
    if (held !== undefined && now() - held.at < authorFreshMs) return held.author
    const handle = handleOf?.(session) ?? session.slice(0, 8)
    const title = titleOf(session) ?? agentName?.(actor)
    const named: Author = { kind: 'agent', handle, name: title ?? handle, avatar: null }
    known.set(actor, { author: named, at: now() })
    return named
  }
  return Object.assign(author, { forget: (actor: string) => known.delete(actor), agentOfShort, artifactOf })
}

export type ReadBoard = Pick<InterfaceProvider<typeof boardInterface>, 'thread' | 'threads' | 'tasksList' | 'inboxItems' | 'schedules'> & { close(): Promise<void> }

export async function readBoard(options: { readonly store: string; readonly device: string; readonly now?: () => number }): Promise<ReadBoard> {
  const now = options.now ?? Date.now
  const copy = await mkdtemp(join(tmpdir(), 'cmod-board-read-'))
  for (const file of ['cmod.sqlite', 'cmod.sqlite-wal']) await cp(join(options.store, file), join(copy, file)).catch(ifMissing(undefined))
  const opened = openStore(join(copy, 'cmod.sqlite'))
  const database = opened.create({ name: boardDatabase, isReplicated: true })
  const authorOf = authorsOf(() => undefined, undefined, now)
  const engine = createLocalBoard({ store: options.store, database, device: options.device, now, after: () => undefined, authorOf, onWrite: async () => undefined })
  const inbox = createInbox({ stream: engine.stream, store: options.store, now, logs: () => engine.holders().flatMap((holder) => engine.logOf(holder) ?? []), postKeys: engine.postKeys, authorOf })
  const scheduler = createScheduler({ store: options.store, board: engine, now, after: () => undefined, authorOf, holds: async () => false, forbids: async () => null, run: runInShell, onFail: (_schedule, error) => { throw error } })
  await engine.open()
  await inbox.open()
  await scheduler.open()
  const reads = readsOf({ engine, inbox, scheduler })
  const reader = (as: unknown) => callerOf('thread', as, []) as string | null
  return {
    close: async () => {
      opened.close()
      await rm(copy, { recursive: true, force: true })
    },
    thread: async (as, id, range) => reads.thread(reader(as), id, range),
    threads: async (as, query) => reads.threads(reader(as), query),
    tasksList: async (as, query) => {
      const pick = pickerOf(query?.['fields'], taskFields)
      const page = engine.tasksList(reader(as), query)
      return { ...page, tasks: pick(page.tasks) }
    },
    inboxItems: async (as, query) => {
      const pick = pickerOf(query?.['fields'], inboxFields)
      const page = await reads.inboxItems(reader(as), query)
      return { items: pick(page.items), older: page.older, mentions: page['mentions'] ?? 0, unread: page['unread'] ?? 0, questions: page['questions'] ?? 0 }
    },
    schedules: async (as, query) => reads.schedules(reader(as), query),
  }
}

export function openBoard(options: BoardOptions): ServedBoard {
  const { store, now, after, sessions, report } = options
  const authorOf = authorsOf(sessions.titleOf, sessions.handleOf, now, () => engine.personName(), () => engine.personLook(), sessions.agentOfShort, (id) => engine.artifactPlaced(id), (actor) => engine.agentProfile(actor)?.name)
  const canon = canonicalActorOf((session) => sessions.knownAgentOf?.(session))
  const taken = new Map<string, readonly { readonly post: string; readonly text: string }[]>()
  const mentionedIn = (message: Message, known: readonly string[]) =>
    new Set(
      message.mentions
        .flatMap((named) =>
          named.startsWith(person)
            ? [canon(named)]
            : known.filter((actor) => {
                try {
                  return authorOf(actor).handle.toLowerCase() === named
                } catch (error) {
                  report(error)
                  return false
                }
              }),
        )
        .filter(isActor),
    )
  // The last time each session came to rest: a turn of it ended while no mail waited for it. A session that did not since this cmod serve started has not rested as far as it knows, so a post taken before a restart keeps its mark while the session works.
  const rested = new Map<string, number>()
  const isMailWaiting = (session: string) => sessions.hasMailWaiting?.(session) ?? false
  const turnSince = (session: string) => {
    const turn = sessions.turnOf?.(session)
    return turn === undefined ? undefined : { isOpen: turn.isOpen, hasMail: isMailWaiting(session), restedAt: rested.get(session) ?? 0 }
  }
  const statuses = createStatuses({
    now,
    after,
    waiting: (thread) => {
      const log = engineLog(thread)
      const root = log === undefined ? undefined : rootOf(log, thread)
      if (log === undefined || root === undefined || sessions.mailsOf === undefined || sessions.turnOf === undefined) return []
      const { mailsOf } = sessions
      return waitingOf(log, root, { mailsOf: (post) => mailsOf(aliases.out(post)), turnOf: turnSince, actorOf, mentioned: mentionedIn, doneAt: (actor, id) => inbox.doneAt(actor, id), canon })
    },
    told: (thread, actor, status) => options.told?.(aliases.out({ cursor: cursorText({}), type: 'thread.status', createdAt: new Date(now()).toISOString(), payload: { thread, actor, status }, actor: { id: actor, ...authorOf(actor) } })),
  })
  const waiters = new Set<() => void>()
  const engineLog = (id: string): Log | undefined => (isEngineSet ? engine.logFor(id) : undefined)
  const threadOf = (post: string): string | undefined => {
    const id = aliases.in(post)
    const log = engineLog(id)
    return log === undefined ? undefined : rootOf(log, id)?.id
  }
  const settlePost = (post: string) => {
    const thread = threadOf(post)
    if (thread !== undefined) statuses.settle(thread)
  }
  let held: { readonly directory: Directory; readonly at: number } | undefined
  const directoryNow = (isFresh = false): Directory => {
    if (!isFresh && held !== undefined && now() - held.at < directoryFreshMs) return held.directory
    const known = sessions.agentsNewest?.() ?? []
    const seen = new Set(known.map((each) => each.agent))
    const registered: KnownAgent[] = isEngineSet
      ? [...engine.agentProfiles()].flatMap(([actor, profile]) => {
          const id = sessionOfActor(actor)
          return id === undefined || seen.has(id) ? [] : [{ agent: id, session: id, at: Date.parse(profile.at) || 0 }]
        })
      : []
    const directory = directoryOf({
      agents: [...known, ...registered],
      nameOf: (agent) => authorOf(`person+${agent}`).name,
      isRunning: (session) => sessions.isRunning?.(session) ?? false,
      person: { name: authorOf(person).name, login: userInfo().username },
    })
    held = { directory, at: now() }
    return directory
  }
  let titlesLoaded: Promise<void> | undefined
  const hasName = /(?<![\w@./-])@\[?[a-z0-9]/i
  const titlesReady = (): Promise<void> => {
    titlesLoaded ??= (sessions.loadTitles?.((sessions.agentsNewest?.() ?? []).map((known) => known.agent)) ?? Promise.resolve()).then(() => {
      held = undefined
    }, (error: unknown) => {
      titlesLoaded = undefined
      options.report(error)
    })
    return titlesLoaded
  }
  const ready = (text: string): Promise<void> => (hasName.test(text) ? titlesReady() : Promise.resolve())
  const resolved = (word: string): string | undefined => {
    const key = word.toLowerCase()
    if (/^[0-9a-f]{8}$/.test(key)) {
      const agent = sessions.agentOfShort?.(key)
      return agent === undefined ? undefined : `person+${agent}`
    }
    const target = directoryNow().names[key]
    return target === undefined || target === person ? target : `person+${target}`
  }
  const labelsSent = new Map<string, string | null>()
  const labelChanged = (change: LabelChange) => {
    if (change.kind === 'channel' || change.kind === 'agent' || change.kind === 'name') {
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
  let namesSent: Readonly<Record<string, string>> | undefined
  const namesChanged = () => {
    const current = directoryNow(true).names
    const before = namesSent
    namesSent = current
    if (before === undefined) return
    for (const key of new Set([...Object.keys(before), ...Object.keys(current)])) if (before[key] !== current[key]) labelChanged({ kind: 'name', id: key, label: current[key] ?? null })
  }
  const titled = (session: string) => {
    held = undefined
    for (const named of new Set([session, sessions.knownAgentOf?.(session)])) {
      if (named === undefined) continue
      authorOf.forget(`person+${named}`)
      labelChanged({ kind: 'agent', id: named, label: authorOf(`person+${named}`).name })
    }
    namesChanged()
  }
  const queuedUpTo = () => Number(options.database.getLocal(queuedSeq) ?? 0)
  let queuing: Promise<unknown> = Promise.resolve()
  let isBehind = false
  const queueWakes = async (log: Log, entries: readonly BoardEntry[], arrivals: readonly Arrival[]) => {
    const followers = [...new Set(arrivals.flatMap(({ actor }) => sessionOfActor(actor) ?? []))]
    const running = new Set((await Promise.all(followers.map(async (session) => ((await (sessions.runs?.(session) ?? false)) ? [session] : [])))).flat())
    const telling = { authorOf, cursorOf: (entry: BoardEntry) => cursorText({ [engine.deviceKey]: entry.seq }), agentOf: sessions.agentOf ?? ((session: string) => session), titleOf: engine.titleOf, textOf: engine.textOf }
    const wakes = wakesOf(log, entries, arrivals, (session) => running.has(session), telling)
    for (const wake of wakes) await send(wake)
    for (const { actor, snoozed } of arrivals) if (snoozed !== undefined && Date.parse(snoozed.until) > now() && !wakes.some((wake) => wake.session === sessionOfActor(actor))) await inbox.snooze(actor, snoozed.thread, snoozed.until)
    for (const entry of entries.filter(isThreadEntry)) if (entry.type === 'message.edited') await correct(log, entry, telling)
    options.database.putLocal(queuedSeq, Math.max(queuedUpTo(), ...entries.map((entry) => entry.seq)))
  }
  const withPaths = async (wake: Wake): Promise<Wake> => {
    if (sessions.isAway?.(wake.session) === true || !wake.text.startsWith('<board-event>')) return wake
    const event = JSON.parse(wake.text.slice('<board-event>'.length, -'</board-event>'.length)) as { message?: { attachments?: { id: string; path?: string }[] } }
    const files = event.message?.attachments
    if (files === undefined || files.length === 0) return wake
    for (const file of files) {
      const path = await engine.fileOf(file).catch((error: unknown) => (report(new Error(`file ${file.id} has no path on this computer for ${wake.session}`, { cause: error })), undefined))
      if (path !== undefined) file.path = path
    }
    return { ...wake, text: `<board-event>${JSON.stringify(event)}</board-event>` }
  }
  const readExternalWakes = (): Wake[] => {
    const held = options.database.getLocal(externalWakesKey)
    return Array.isArray(held) ? (held as Wake[]) : []
  }
  const recordExternalWake = (wake: Wake): void => {
    const held = readExternalWakes()
    if (wake.key !== undefined && held.some((each) => each.key === wake.key)) return
    options.database.putLocal(externalWakesKey, [...held, wake].slice(-maxExternalWakes))
  }
  const ackExternalWake = (key: string): void => {
    const held = readExternalWakes()
    const next = held.filter((each) => each.key !== key)
    if (next.length !== held.length) options.database.putLocal(externalWakesKey, next)
  }
  const delivered = (wake: Wake) => {
    const out = { ...wake, ...(wake.post === undefined ? {} : { post: aliases.out(wake.post) }) }
    if (engine.isExternal(wake.session)) {
      if (out.key !== undefined) out.key = `${out.key}/${wake.session}`
      recordExternalWake(out)
      options.woke?.(out)
      return Promise.resolve()
    }
    return sessions.wake(out).catch((error: unknown) => {
      if (!(error instanceof RpcError && (error.code === rpcCodes.notHeld || error.code === rpcCodes.refused))) throw error
      report(error)
    })
  }
  const send = (wake: Wake) => (wake.text.includes('"attachments":[{') ? withPaths(wake).then(delivered) : delivered(wake))
  const correct = async (log: Log, entry: Extract<ThreadEntry, { type: 'message.edited' }>, telling: Parameters<typeof wakeOf>[3]) => {
    const message = log.messages.get(entry.payload.id)
    if (message === undefined) return
    const post = aliases.out(entry.payload.id)
    const mails = (sessions.mailsOf?.(post) ?? []).filter((mail) => mail.state !== 'failed' && mail.state !== 'withdrawn')
    const renewed = (text: string) =>
      text.startsWith('<board-event>') ? `<board-event>${JSON.stringify({ ...JSON.parse(text.slice('<board-event>'.length, -'</board-event>'.length)), message: messageView(message, engine.textOf(message), authorOf, engine.titleOf) })}</board-event>` : text
    const waiting = new Set<string>()
    for (const mail of mails) if (mail.state === 'queued' && (await sessions.reword?.(mail.session, mail.id, renewed))) waiting.add(telling.agentOf(mail.session))
    if (entry.payload.by.profile !== null) return
    for (const mail of mails) {
      const agent = telling.agentOf(mail.session)
      if (waiting.has(agent) || (await sessions.holds(mail.session)) === false) continue
      waiting.add(agent)
      const wake = wakeOf(log, entry, agent, telling)
      if (wake !== undefined) await send({ ...wake, key: `edit/${entry.at}/${post}` })
    }
  }
  const catchUp = async () => {
    const log = engine.logOf(engine.holders()[0]!)
    const from = queuedUpTo()
    const missed = engine.stream
      .read<BoardEntry>('e/', from)
      .filter(({ id, entry }) => engine.stream.isOwn(id) || entry.type === 'message.edited')
      .map(({ sequence, entry }) => ({ ...entry, seq: sequence }))
    if (log !== undefined && missed.length > 0) await queueWakes(log, missed, (await inbox.heard(log, missed)).filter(({ actor }) => !inbox.isPaused(actor)))
    isBehind = false
  }
  const queuePosts = (work: () => Promise<void>): Promise<unknown> => {
    queuing = queuing.then(work).catch((error: unknown) => {
      if (closing.signal.aborted) return
      report(error)
      if (isBehind) return
      isBehind = true
      const retry = () => void queuePosts(catchUp).then(() => isBehind && !closing.signal.aborted && after(queueRetryMs, retry))
      after(queueRetryMs, retry)
    })
    return queuing
  }
  const heard = async (holder: Holder, entries: readonly BoardEntry[], isOwn: boolean) => {
    const log = engine.logOf(holder)
    if (log === undefined) return
    const key = engine.deviceKey
    const arrivals = isOwn ? (await inbox.heard(log, entries).catch((error: unknown) => (report(error), []))).filter(({ actor }) => !inbox.isPaused(actor)) : []
    inbox.noticed(log, entries)
    const sent = isOwn ? entries : entries.filter((entry) => entry.type === 'message.edited')
    if (sent.length > 0) void queuePosts(() => (isBehind ? catchUp() : queueWakes(log, sent, arrivals)))
    for (const entry of entries) {
      if (entry.type === 'task.renewed') continue
      const message = isThreadEntry(entry) ? log.messages.get(entry.payload.id) : undefined
      told(aliases.out(eventView(entry, cursorText({ [key]: entry.seq }), message === undefined ? undefined : messageView(message, engine.textOf(message), authorOf, engine.titleOf), authorOf)))
    }
    for (const entry of entries) {
      if (!isThreadEntry(entry)) continue
      const root = rootOf(log, entry.payload.id)
      if (root === undefined) continue
      statuses.settle(root.id)
    }
    options.changed?.({ holder: key, seq: log.seq })
    wakeWaiters()
  }
  const settlePause = async (actor: string, until: string) => {
    if (inbox.pauseOf(actor) !== until) return
    const session = sessionOfActor(actor)
    const arrived = await inbox.endPause(actor)
    for (const due of inbox.snoozes()) if (due.actor === actor && Date.parse(due.until) <= now()) await wakeSnooze(actor, due.thread, due.until)
    if (session === undefined || arrived.length === 0) return
    const isRunning = (await (sessions.runs?.(session) ?? false)) === true
    if (!isRunning && !arrived.some(({ reasons }) => reasons.some((reason) => reason === 'mention' || reason === 'review' || reason === 'task'))) return
    await sessions.wake({ session, text: `<board-event>${JSON.stringify({ type: 'inbox.resumed', items: arrived })}</board-event>` })
    await inbox.read(actor, arrived.flatMap(({ message }) => message ?? []))
  }
  const wakeSnooze = async (actor: string, thread: string, until: string) => {
    const session = sessionOfActor(actor)
    if (session !== undefined && inbox.isPaused(actor)) return
    if (!(await inbox.wake(actor, thread, until))) return
    const event = aliases.out({ cursor: cursorText({}), type: 'item.woke' as const, createdAt: new Date(now()).toISOString(), payload: { thread, reader: actor }, actor: boardActor })
    options.told?.(event)
    wakeWaiters()
    if (session !== undefined) await send({ session, text: `<board-event>${JSON.stringify(event)}</board-event>`, key: `snooze/${until}/${thread}` })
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
  let isEngineSet = false
  let inbox: Inbox
  let scheduler: Scheduler
  let checks: ReturnType<typeof createChecks>
  let own: BoardReads
  let hasScheduler = false
  const closing = new AbortController()
  let indexed = Promise.resolve()
  const indexPosts = async () => {
    if (!engine.isIndexed()) await indexInWorker(options.database.path, options.database.name, closing.signal)
    while (!closing.signal.aborted && !engine.indexPage());
  }
  const opened = (async () => {
    engine = createLocalBoard({ store, database: options.database, device: await options.device, ...(options.deviceName === undefined ? {} : { deviceName: options.deviceName }), now, after, authorOf, canon, resolve: resolved, ready, statusesOf: statuses.of, onWrite: heard, report, ...(options.repository === undefined ? {} : { repository: options.repository }), ...(options.fetchFull === undefined ? {} : { fetchFull: options.fetchFull }), ...(options.compact === undefined ? {} : { compact: options.compact }), ...(options.sources === undefined ? {} : { sources: options.sources }), ...(sessions.works === undefined ? {} : { works: sessions.works }) })
    isEngineSet = true
    inbox = createInbox({ stream: engine.stream, store, now, logs: () => engine.holders().flatMap((holder) => engine.logOf(holder) ?? []), postKeys: engine.postKeys, authorOf, canon, report, changed: (reader, thread, change) => options.told?.(aliases.out({ cursor: cursorText({}), type: 'inbox.changed', createdAt: new Date(now()).toISOString(), payload: { thread, change, reader }, actor: boardActor })) })
    scheduler = createScheduler({ store, board: engine, now, after, authorOf, holds: sessions.holds, forbids: sessions.forbids, run: options.run ?? runInShell, onFail: (schedule, error) => report(new Error(`schedule ${schedule} failed to fire`, { cause: error })) })
    checks = createChecks({ device: engine.deviceKey, after, run: options.run ?? runInShell, blocked: () => engine.blockers(), checked: (id, command, exit) => engine.tasksChecked(id, command, exit), report })
    hasScheduler = true
    own = readsOf({ engine, inbox, scheduler })
    await engine.open()
    recordAccount(options.database, person, new Date(now()).toISOString())
    indexed = indexPosts().catch(report)
    engine.startPictures()
    await inbox.open()
    if (options.database.getLocal(queuedSeq) === null) options.database.putLocal(queuedSeq, options.database.info().sequence)
    else void queuePosts(catchUp)
    for (const { actor, until } of inbox.pauses()) holdPause(actor, until)
    for (const { actor, thread, until } of inbox.snoozes()) holdSnooze(actor, thread, until)
    if (closing.signal.aborted) return
    await scheduler.open()
    checks.look()
    const pending: Streamed<unknown>[] = []
    const stop = options.database.onChange(({ sequence, document }) => {
      if (engine.stream.isOwn(document.id) || !/^[ers]\//.test(document.id)) return
      if (pending.length === 0) arriving = arriving.then(() => arrived(pending.splice(0))).catch(report)
      pending.push({ id: document.id, device: deviceOfKey(document.id), sequence, entry: document.body })
    })
    closing.signal.addEventListener('abort', stop, { once: true })
  })()

  let arriving = Promise.resolve()
  const arrived = async (documents: readonly Streamed<unknown>[]) => {
    engine.stream.observe(documents.map((each) => each.id))
    const entries = documents.filter((each) => each.id.startsWith('e/')) as Streamed<BoardEntry>[]
    await engine.arrived(entries)
    inbox.arrived(documents.filter((each) => each.id.startsWith('r/')) as Streamed<ReaderEntry & { readonly actor: string }>[])
    scheduler.arrived(documents.filter((each) => each.id.startsWith('s/')) as Streamed<Stored & { readonly holder: string }>[])
    if (entries.length > 0) {
      const log = engine.logOf(engine.holders()[0]!)
      if (log !== undefined) {
        const synced = entries.map(({ sequence, entry }) => ({ ...entry, seq: sequence }))
        const arrivals = inbox.arrivals(log, synced).filter(({ actor }) => !inbox.isPaused(actor))
        const telling = { authorOf, cursorOf: (entry: BoardEntry) => cursorText({ [engine.deviceKey]: entry.seq }), agentOf: sessions.agentOf ?? ((session: string) => session), titleOf: engine.titleOf, textOf: engine.textOf }
        const wakes = wakesOf(log, synced, arrivals, () => false, telling).filter((wake) => engine.isExternal(wake.session))
        for (const wake of wakes) await send(wake)
      }
    }
    wakeWaiters()
  }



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
  const local = {
    upload: (as, file) => engine.upload(as as string | null, file),
    attachment: (as, id) => engine.attachment(as as string | null, id as string),
    download: (as, id) => engine.download(as as string | null, id as string),
    artifactPublish: (as, input) => engine.artifactPublish(as as string | null, input),
    artifactRead: (as, id, options) => engine.artifactRead(as as string | null, id as string, options),
    artifactVersions: (as, id) => engine.artifactVersions(as as string | null, id as string),
    artifacts: (as) => engine.artifacts(as as string | null),
    artifactDelete: (as, id) => engine.artifactDelete(as as string | null, id as string),
    artifactAnswer: (as, id, answer) => engine.artifactAnswer(as as string | null, id as string, answer),
    artifactAnswers: (as, id) => engine.artifactAnswers(as as string | null, id as string),
    post: (as, channel, input) => engine.post(as as string | null, channel as string, input),
    reply: (as, id, input) => engine.reply(as as string | null, id as string, input),
    delete: (as, id) => engine.delete(as as string | null, id as string),
    versions: (id) => engine.versions(id as string),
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
    profile: async (as, change) => {
      namesSent ??= directoryNow().names
      held = undefined
      const answered = await engine.profile(as as string | null, change)
      if (typeof as === 'string') {
        const actor = byOf(as).actor
        if (engine.agentProfile(actor) !== undefined) {
          authorOf.forget(actor)
          labelChanged({ kind: 'agent', id: as, label: answered.name ?? as })
        }
      }
      namesChanged()
      return { ...answered, name: answered.name ?? authorOf(person).name }
    },
    createChannel: (as, path, options) => engine.createChannel(as as string | null, path as string, options),
    renameChannel: (as, path, to) => engine.renameChannel(as as string | null, path as string, to as string),
    archiveChannel: (as, path) => engine.archiveChannel(as as string | null, path as string),
    unarchiveChannel: (as, path) => engine.unarchiveChannel(as as string | null, path as string),
    openDirect: async (as, direct) => {
      const given = typeof direct === 'object' && direct !== null ? (direct as Record<string, unknown>) : {}
      if (typeof given['agentType'] !== 'string') return engine.openDirect(as as string | null, direct)
      if (typeof given['cwd'] !== 'string' || sessions.agentOfType === undefined) return refuse('invalid_request', 400, 'agentType: name the folder it runs in too, as { agentType, cwd }')
      return engine.openDirect(as as string | null, { agent: await sessions.agentOfType(given['agentType'], given['cwd']) })
    },
    deleteChannel: (as, path) => engine.deleteChannel(as as string | null, path as string),
    tasksCreate: (as, target, input) => engine.tasksCreate(as as string | null, target as string | { readonly re: string }, input).finally(() => checks.look()),
    tasksList: (as, query) => own.tasksList(as as string | null, query as Readonly<Record<string, unknown>>),
    tasksClaim: (as, target, given) => engine.tasksClaim(as as string | null, target, given as { readonly lease?: number; readonly token?: string }),
    tasksRenew: (as, id, proof, lease) => engine.tasksRenew(as as string | null, id as string, proof as Proof, lease as number | undefined),
    tasksRelease: (as, id, proof) => engine.tasksRelease(as as string | null, id as string, proof as Proof),
    tasksComplete: (as, id, proof, result) => engine.tasksComplete(as as string | null, id as string, (proof ?? undefined) as Proof | undefined, (result ?? undefined) as string | undefined),
    tasksFail: (as, id, proof, reason) => engine.tasksFail(as as string | null, id as string, proof as Proof, reason as string),
    tasksBlock: (as, id, reason, given) => engine.tasksBlock(as as string | null, id as string, reason as string, given as { readonly kind?: string; readonly message?: string; readonly proof?: Proof }),
    tasksBlockedBy: (as, id, given) => engine.tasksBlockedBy(as as string | null, id as string, given as { readonly by?: unknown; readonly proof?: Proof }).finally(() => checks.look()),
    tasksUnblock: (as, id, given) => engine.tasksUnblock(as as string | null, id as string, given as { readonly by?: unknown } | undefined),
    tasksCancel: (as, id, reason) => engine.tasksCancel(as as string | null, id as string, (reason ?? undefined) as string | undefined),
    tasksReopen: (as, id, reason) => engine.tasksReopen(as as string | null, id as string, (reason ?? undefined) as string | undefined),
    tasksAssign: (as, id, to) => engine.tasksAssign(as as string | null, id as string, to as string | null),
    poll: (as, query) => own.poll(as as string | null, query as Readonly<Record<string, unknown>> | undefined),
    inboxItems: (as, query) => own.inboxItems(as as string | null, query as Readonly<Record<string, unknown>>),
    labels: () => labelsNow(),
    inboxMark: (as, id, given) => inbox.mark(actor(as as string | null), id as string, given as { readonly unread?: boolean }),
    inboxMarkPosts: (as, posts) => inbox.read(actor(as as string | null), posts as readonly string[]),
    inboxSnooze: async (as, id, until) => {
      const reader = actor(as as string | null)
      const item = await inbox.snooze(reader, id as string, until as string | null)
      if (until !== null) holdSnooze(reader, String(item['thread']), until as string)
      return item
    },
    inboxDone: async (as, id) => {
      const done = await inbox.done(actor(as as string | null), id as string)
      settlePost(id as string)
      return done
    },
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
    (id) => engine.logFor(id)?.messages.get(id),
    (alias) => {
      for (const holder of engine.holders()) {
        const root = engine.logOf(holder)?.aliases.get(alias)
        if (root !== undefined && !isThreadId(root)) return root
      }
      return undefined
    },
    (root) => engine.logFor(root)?.threads.get(root) ?? [],
  )

  const isUnreached = (error: unknown) => isConnectionGone(error) || (error instanceof RpcError && error.code === rpcCodes.notProvided)
  const isUnanswered = (error: unknown) => isUnreached(error) || (error instanceof RpcError && error.code === rpcCodes.methodNotFound)
  const modsNow = async () => (await options.peers?.()) ?? []

  const onHolder = async (id: string, method: string, args: readonly unknown[]): Promise<unknown> => {
    if (!isModChannel(id)) return ownMethod(method)?.(...args)
    const mod = id.slice(0, id.indexOf(':'))
    const provider = (await modsNow()).find((peer) => peer.key === `${mod}:`)
    if (provider === undefined) throw new RpcError(rpcCodes.notHeld, `No mod named ${mod} provides ${boardInterface}, so nothing holds ${id}.`)
    return provider.call(method, args)
  }

  const restingUntil = new Map<string, number>()
  const modsGathered = async <Page>(method: string, args: readonly unknown[]): Promise<{ readonly pages: readonly Page[]; readonly unreached: readonly BoardUnreached[] }> => {
    const answers = await Promise.all(
      (await modsNow()).map(async (peer) => {
          if ((restingUntil.get(peer.key) ?? 0) > now()) return { unreached: peer.name }
          const waited = new AbortController()
          after(deviceWaitMs, () => waited.abort())
          try {
            const page = (await peer.call(method, args, waited.signal)) as Page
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
    const mods = withMods ? await modsGathered<Page>(method, args) : { pages: [], unreached: [] }
    return { pages: [await here(), ...mods.pages], unreached: mods.unreached }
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
    const isLaterStep = typeof given['before'] === 'string' && /^[23]:/.test(given['before'])
    const { pages, unreached } = await gathered<BoardThreads>('threads', [as, query], () => local.threads(as, query), given['unread'] !== true && !isLaterStep)
    const [own, ...others] = pages as [BoardThreads, ...BoardThreads[]]
    if (others.length === 0) return withUnreached(own, unreached)
    const steps = engine.stepsOf(own)
    const found = pages
      .flatMap((page) => page.threads.map((each, at) => ({ each, step: page === own ? (steps?.[at] ?? 1) : 1, at: Date.parse((each.last ?? each.message).createdAt), id: each.message.id })))
      .sort((left, right) => left.step - right.step || byPlace(right, left))
    const taken = found.slice(0, limit)
    const last = taken.at(-1)
    const page = taken.sort((left, right) => left.step - right.step || byPlace(left, right))
    const hasOlder = found.length > page.length || pages.some((each) => each.older !== null)
    const older = hasOlder && last !== undefined ? `${last.step === 1 ? '' : `${last.step}:`}${placeOf(last.at, last.id)}` : null
    return withUnreached({ threads: page.map(({ each }) => each), cursor: mergedCursor(deviceCursors(pages)), older, ...(own.near === undefined ? {} : { near: own.near }) }, unreached)
  }

  const joined = (left: BoardChannel, right: BoardChannel): BoardChannel => {
    const sum = (first?: number, second?: number) => (first === undefined && second === undefined ? undefined : (first ?? 0) + (second ?? 0))
    const lastIndex = Math.max(left.lastIndex ?? 0, right.lastIndex ?? 0)
    const messages = sum(left.messages, right.messages)
    const threads = sum(left.threads, right.threads)
    const rules = left.rules ?? right.rules
    const members = left.members ?? right.members
    return { path: left.path, ...(members === undefined ? {} : { members }), ...(rules === undefined ? {} : { rules }), ...(lastIndex === 0 ? {} : { lastIndex }), ...(messages === undefined ? {} : { messages }), ...(threads === undefined ? {} : { threads }) }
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

  const channelChange = (method: string, as: unknown, args: readonly unknown[]) => ownMethod(method)?.(as, ...args)

  const tasksMerged = async (as: unknown, query: unknown) => {
    const { fields, ...given } = (query ?? {}) as Readonly<Record<string, unknown>>
    const pick = pickerOf(fields, taskFields)
    const limit = typeof given['limit'] === 'number' ? given['limit'] : 50
    const isLatest = given['latest'] === true
    const { pages, unreached } = await gathered<BoardTasks & { readonly active?: readonly number[] }>('tasksList', [as, given], () => local.tasksList(as, given), true)
    const rows = pages.flatMap((page) => page.tasks.map((task, index) => ({ task, id: task.id, at: Date.parse(task.createdAt), active: page.active?.[index] ?? Date.parse(task.createdAt) })))
    const ordered = isLatest ? rows.sort((left, right) => left.active - right.active).slice(-limit) : rows.sort(byPlace).slice(0, limit)
    const last = ordered.at(-1)
    const bound = typeof given['cursor'] === 'string' ? given['cursor'] : null
    const titled = ordered.map(({ task }) => ({ ...task, title: (task as { readonly title?: string }).title ?? wholeTitle(task.text) }))
    return withUnreached({ tasks: pick(titled), cursor: last === undefined ? bound : placeOf(last.at, last.id) }, unreached)
  }

  const inboxPage = async (as: unknown, query: unknown) => {
    const pick = pickerOf((query as Readonly<Record<string, unknown>> | undefined)?.['fields'], inboxFields)
    const page = await own.inboxItems(as as string | null, query as Readonly<Record<string, unknown>> | undefined)
    return { items: pick(page.items), older: page.older, mentions: page['mentions'] ?? 0, unread: page['unread'] ?? 0, questions: page['questions'] ?? 0 }
  }

  const pollMerged = async (as: unknown, query: unknown) => {
    const given = (query ?? {}) as Readonly<Record<string, unknown>>
    const ask = (from: Readonly<Record<string, unknown>>) => gathered<BoardEvents>('poll', [as, from], () => local.poll(as, from))
    const start = given['after'] === undefined && given['last'] === undefined ? { ...given, after: mergedCursor(deviceCursors((await ask({ ...given, wait: 0 })).pages)) } : given
    const read = async () => {
      const { pages, unreached } = await ask({ ...start, wait: 0 })
      const events = pages.flatMap((page) => page.events).sort((left, right) => (left.createdAt < right.createdAt ? -1 : left.createdAt > right.createdAt ? 1 : 0))
      const shown = typeof given['last'] === 'number' ? events.slice(-Math.max(given['last'], 1)) : events
      return withUnreached({ events: shown, cursor: mergedCursor([...(typeof start['after'] === 'string' ? [start['after']] : []), ...deviceCursors(pages)]) }, unreached)
    }
    return waited(waitOf(given['wait']), read, (answer) => answer.events.length === 0)
  }

  const labelsNow = async () => {
    await titlesReady()
    namesSent ??= directoryNow().names
    return labelsOf(
      engine.holders().flatMap((holder) => engine.logOf(holder) ?? []).map((log) => ({ log, authorOf })),
      (id) => aliases.out(id),
      (sessions.agentRecords?.(0) ?? []).map(([session, agent]) => [session, agent] as const),
      (await sessions.projects?.()) ?? [],
      directoryNow(),
    )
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
    return { ...given, attachments: await Promise.all((ids as string[]).map((id) => local.attachment(as, id))) }
  }
  const writtenInput = async (as: unknown, action: 'post' | 'reply', target: string, input: unknown) => {
    const fields = typeof input === 'string' ? { text: input } : ((input ?? {}) as { readonly text?: unknown; readonly labels?: Record<string, string> })
    const text = typeof fields.text === 'string' ? fields.text : ''
    const kept = await written(as, action, target, text, fields.labels)
    if (kept.text === text && kept.labels === fields.labels) return input
    return { ...fields, text: kept.text, ...(kept.labels === undefined ? {} : { labels: kept.labels }) }
  }

  const asWritten: Readonly<Record<string, (session: unknown, ...given: unknown[]) => Promise<unknown[]>>> = {
    post: async (session, channel, given) => [channel, await writtenInput(session, 'post', channel as string, given)],
    reply: async (session, id, given) => [id, await writtenInput(session, 'reply', id as string, given)],
    edit: async (session, id, text, given) => [id, (await written(session, 'edit', id as string, text as string, undefined)).text, given],
  }

  const claimAnywhere = (as: unknown, target: unknown, given: unknown) => (typeof target === 'string' ? onHolder(target, 'tasksClaim', [as, target, given]) : local.tasksClaim(as, target, given))

  const methods: Methods = {
    upload: (as, file) => local.upload(as, file),
    download: (as, id) => onHolder(id as string, 'download', [as, id]),
    post: async (as, channel, given) => {
      const input = await filed(as, given)
      if (isModChannel(channel as string)) return onHolder(channel as string, 'post', [as, channel, input])
      return local.post(as, channel, input)
    },
    reply: async (as, id, given) => onHolder(id as string, 'reply', [as, id, await filed(as, given)]),
    delete: (as, id) => onHolder(id as string, 'delete', [as, id]),
    move: (as, id, channel) => onHolder(id as string, 'move', [as, id, channel]),
    edit: (as, id, text, given) => onHolder(id as string, 'edit', [as, id, text, given]),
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
    thread: (as, id, range) => onHolder(id as string, 'thread', [as, id, range]),
    threads: threadsMerged,
    typing: (as, thread) => onHolder(thread as string, 'typing', [as, thread]),
    channels: channelsMerged,
    profile: (as, change) => channelChange('profile', as, [change]),
    artifactPublish: (as, input) => channelChange('artifactPublish', as, [input]),
    artifactRead: (as, id, options) => local.artifactRead(as, id, options),
    artifactVersions: (as, id) => local.artifactVersions(as, id),
    artifacts: (as) => local.artifacts(as),
    artifactDelete: (as, id) => channelChange('artifactDelete', as, [id]),
    artifactAnswer: (as, id, answer) => channelChange('artifactAnswer', as, [id, answer]),
    artifactAnswers: (as, id) => local.artifactAnswers(as, id),
    createChannel: (as, path, options) => channelChange('createChannel', as, [path, options]),
    renameChannel: (as, path, to) => channelChange('renameChannel', as, [path, to]),
    archiveChannel: (as, path) => channelChange('archiveChannel', as, [path]),
    unarchiveChannel: (as, path) => channelChange('unarchiveChannel', as, [path]),
    openDirect: (as, direct) => channelChange('openDirect', as, [direct]),
    deleteChannel: (as, path) => channelChange('deleteChannel', as, [path]),
    tasksCreate: async (as, target, given) => {
      const input = await filed(as, given)
      if (typeof target === 'object' && target !== null) return onHolder((target as { readonly re: string }).re, 'tasksCreate', [as, target, input])
      if (isModChannel(target as string)) return onHolder(target as string, 'tasksCreate', [as, target, input])
      return local.tasksCreate(as, target, input)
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
    tasksBlockedBy: (as, id, given) => onHolder(id as string, 'tasksBlockedBy', [as, id, given]),
    tasksUnblock: (as, id, given) => onHolder(id as string, 'tasksUnblock', [as, id, given]),
    tasksCancel: (as, id, reason) => onHolder(id as string, 'tasksCancel', [as, id, reason]),
    tasksReopen: (as, id, reason) => onHolder(id as string, 'tasksReopen', [as, id, reason]),
    tasksAssign: (as, id, to) => onHolder(id as string, 'tasksAssign', [as, id, to]),
    labels: () => labelsNow(),
    poll: pollMerged,
    inboxItems: inboxPage,
    inboxMark: (as, id, given) => onHolder(id as string, 'inboxMark', [as, id, given]),
    inboxSnooze: (as, id, until) => onHolder(id as string, 'inboxSnooze', [as, id, until]),
    inboxDone: (as, id) => onHolder(id as string, 'inboxDone', [as, id]),
    inboxSave: (as, id) => onHolder(id as string, 'inboxSave', [as, id]),
    inboxUnsave: (as, id) => onHolder(id as string, 'inboxUnsave', [as, id]),
    inboxSettings: (as) => inbox.settings(actor(as as string | null)),
    inboxUnfollow: (as, id) => onHolder(id as string, 'inboxUnfollow', [as, id]),
    inboxRestoreFollows: () => inbox.restoreFollows(),
    inboxLevel: (as, channel, level) => inbox.level(actor(as as string | null), channel as string, level as string),
    inboxCatchUp: (as, options) => inbox.catchUp(actor(as as string | null), options as { readonly keep?: boolean } | undefined),
    inboxPause: pause,
    inboxMarkAll: (as) => inbox.markAll(actor(as as string | null)),
    inboxFollow: (as, target) => local.inboxFollow(as, target),
    inboxMarkPosts: (as, posts) => local.inboxMarkPosts(as, posts),
    accountsList: () => accountsNow(),
    accountsCreate: async (_as, name, given) => {
      const isEmpty = (given as { readonly empty?: boolean } | undefined)?.empty === true
      await createTestUser(options.store, options.database, name as string, { isEmpty, createdAt: new Date(now()).toISOString() })
      return { id: `test+${name as string}` }
    },
    accountsDelete: async (_as, name) => {
      const user = await testUserNamed(options.store, name as string)
      await closeTestBoard(user.name)
      await deleteTestUser(user)
      return { ok: true }
    },
    pendingWakes: (_as, agent) => {
      const all = readExternalWakes()
      return typeof agent === 'string' && agent !== '' ? all.filter((wake) => wake.session === agent) : all
    },
    ackWake: (_as, key) => {
      if (typeof key === 'string' && key !== '') ackExternalWake(key)
      return { ok: true as const }
    },
  }

  async function accountsNow(): Promise<readonly Account[]> {
    await titlesReady()
    const held = new Map(recordedAccounts(options.database).map((account) => [account.id, account]))
    for (const holder of engine.holders()) {
      for (const { by, createdAt } of engine.logOf(holder)?.messages.values() ?? []) {
        const id = canon(by.actor)
        if (!held.has(id)) held.set(id, { id, kind: namedAccountOf(id)?.kind ?? 'agent', createdAt })
      }
    }
    for (const [actor, profile] of engine.agentProfiles()) {
      const id = canon(actor)
      if (!held.has(id)) held.set(id, { id, kind: namedAccountOf(id)?.kind ?? 'agent', createdAt: profile.at })
    }
    const tested = (await testUsers(options.store)).map(({ name, createdAt }) => ({ id: `test+${name}`, kind: 'test', createdAt }))
    return [...held.values(), ...tested].map((account) => ({ ...account, name: authorOf(account.id).name }))
  }

  const remember = (named: unknown) => {
    const account = typeof named === 'object' && named !== null ? (named as { readonly account?: unknown }).account : named
    if (typeof account !== 'string') return
    const id = account === person || namedAccountOf(account) !== undefined ? account : canon(actorOf(account.startsWith(`${person}+`) ? account.slice(person.length + 1) : account))
    recordAccount(options.database, id, new Date(now()).toISOString())
  }

  const testBoards = new Map<string, { readonly board: TestBoard; calls: number; uses: number }>()

  const closeTestBoard = async (name: string) => {
    const held = testBoards.get(name)
    testBoards.delete(name)
    await held?.board.close()
  }

  async function asTestUser(name: string, method: string, given: readonly unknown[]): Promise<unknown> {
    const user = await testUserNamed(options.store, name)
    let held = testBoards.get(user.name)
    if (held === undefined) {
      const fetchFull = async (id: string) => {
        const file = (await methods['download']?.(null, id)) as { readonly data: string } | undefined
        return file === undefined ? undefined : Buffer.from(file.data, 'base64')
      }
      testBoards.set(user.name, (held = { board: startTestBoard({ real: options.store, user, sessions, fetchFull, report: options.report }), calls: 0, uses: 0 }))
    }
    const used = held
    used.calls += 1
    try {
      return await used.board.ask(method, given)
    } finally {
      used.calls -= 1
      const use = ++used.uses
      after(testIdleMs, () => (testBoards.get(user.name) === used && used.calls === 0 && used.uses === use ? closeTestBoard(user.name) : undefined))
    }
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

  const answered = (method: Methods[string]) => async (...args: unknown[]) => {
    await opened
    await arriving
    return aliases.out(await method(...aliases.in(args)))
  }
  const actorOf = (session: string) => `person+${sessions.actingAs?.(session) ?? session}`
  const threadWrites: readonly string[] = ['edit', 'label', 'tasksClaim', 'tasksComplete', 'tasksFail', 'tasksBlock', 'tasksUnblock', 'tasksCancel', 'tasksReopen', 'tasksAssign']
  const showWork = (name: string, session: unknown, target: unknown, answer: unknown) => {
    if (typeof session !== 'string' || namedAccountOf(session) !== undefined || (name !== 'reply' && !threadWrites.includes(name))) return
    const id = typeof target === 'string' ? target : (answer as BoardClaim | null)?.task.id
    const log = id === undefined ? undefined : engine.logFor(id)
    const root = id === undefined || log === undefined ? undefined : rootOf(log, id)
    if (root !== undefined) statuses[name === 'reply' ? 'replied' : 'wrote'](root.id, actorOf(session), session)
  }
  const implementation: Implementation = {
    ...Object.fromEntries(
      Object.entries(methods).map(([name, method]) => [
        name,
        async (named: unknown, ...given: unknown[]) => {
          const as = callerOf(name, named, given)
          const account = typeof as === 'string' ? namedAccountOf(as) : undefined
          if (account?.kind === 'test') return asTestUser(account.name, name, given)
          return answered(async (caller, ...args) => {
            const answer = await method(typeof caller === 'string' && namedAccountOf(caller) === undefined && sessions.actingAs !== undefined ? sessions.actingAs(caller) : caller, ...((await asWritten[name]?.(caller, ...args)) ?? args))
            remember(named)
            showWork(name, caller, args[0], answer)
            return answer
          })(as, ...given)
        },
      ]),
    ),
    versions: answered((id) => onHolder(id as string, 'versions', [id])),
  }

  return {
    implementation,
    opened,
    get indexed() {
      return indexed
    },
    testUsersOpen: () => [...testBoards.keys()],
    sessionHere: (session) => hasScheduler && scheduler.sessionHere(session),
    titled,
    intake: (session, post, text) => {
      taken.set(session, [...(taken.get(session) ?? []), { post: aliases.in(post), text }])
    },
    answering(session, unsent) {
      const held = taken.get(session)
      if (held === undefined) return
      const isUnsent = ({ text }: { readonly text: string }) => unsent.some((each) => each.includes(text))
      const waiting = held.filter(isUnsent)
      if (waiting.length === 0) taken.delete(session)
      else taken.set(session, waiting)
      const actor = actorOf(session)
      const given = held.filter((each) => !isUnsent(each))
      void inbox.read(actor, given.map(({ post }) => post)).catch(report)
      for (const { post } of given) {
        const log = engine.logFor(post)
        const root = log === undefined ? undefined : rootOf(log, post)
        if (log === undefined || root === undefined || hasReplied(log, root, post, actor)) continue
        statuses.answering(root.id, actor, session)
      }
    },
    turnEnded: (session) => statuses.turnEnded(session),
    mailChanged: (post) => settlePost(post),
    turnChanged: (session) => {
      const turn = sessions.turnOf?.(session)
      if (turn !== undefined && !turn.isOpen && turn.endedAt !== undefined && !isMailWaiting(session)) rested.set(session, turn.endedAt)
      const threads = new Set((sessions.heldPostsOf?.(session) ?? []).flatMap((post) => threadOf(post) ?? []))
      for (const thread of threads) statuses.settle(thread)
      statuses.settleActor(actorOf(session))
    },
    refreshed: (session) => statuses.refresh(session),
    close: async () => {
      closing.abort()
      await indexed
      await Promise.all([...testBoards.keys()].map(closeTestBoard))
      if (hasScheduler) {
        checks.close()
        await scheduler.close()
      }
    },
  }
}

