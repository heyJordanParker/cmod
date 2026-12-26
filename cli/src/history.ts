import { Database, SQLiteError } from 'bun:sqlite'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { SHARE_ENV } from 'node:worker_threads'
import { devicePath } from '@cmodjs/core/src/records.js'
import { transcriptsChanged } from '@cmodjs/core/src/runtime/messages.js'
import { dataFolder, holdsMetadata, isAtLeast, isObject, sessionMetadataFrom, storeFolder, type Metadata, type SessionMetadata } from '@cmodjs/core/src/records.js'
import { ContextEnd, ContextStart } from '@cmodjs/core/src/session/context/context.js'
import type { Device } from '@cmodjs/core/src/session/context/turn/device.js'
import type { Request } from '@cmodjs/core/src/telemetry.js'
import { Message, searchText, type Message as SessionMessage, type Unplaced } from '@cmodjs/core/src/session/context/turn/message/message.js'
import type { Searched } from '@cmodjs/core/src/runtime/conversations.js'
import { Note } from '@cmodjs/core/src/session/context/turn/message/note.js'
import { Prompt } from '@cmodjs/core/src/session/context/turn/message/prompt.js'
import { Command } from '@cmodjs/core/src/session/context/turn/message/command.js'
import { Reply } from '@cmodjs/core/src/session/context/turn/message/reply.js'
import { Subagent } from '@cmodjs/core/src/session/subagent.js'
import { ToolCall } from '@cmodjs/core/src/session/context/turn/message/tool-call.js'
import { ToolResult } from '@cmodjs/core/src/session/context/turn/message/tool-result.js'
import { TurnEnd, TurnStart } from '@cmodjs/core/src/session/context/turn/turn.js'
import { SubagentEnd, SubagentStart, type SubagentStatus } from '@cmodjs/core/src/session/subagent.js'
import type { ChangePage, Usage } from '@cmodjs/core/src/session/session.js'
import { addWords, countWords, isListed, nearWords, tokensOf, wordsTable } from './near-words.js'
import { metadataOf, searchLimit, type ContextData, type GoalData, type SessionData, type TaskData, type TurnData } from '@cmodjs/core/src/session/conversation.js'
import { firstLine, leadingJson, messageOf } from '@cmodjs/core/src/utils/text.js'
import { DeviceId, MessageId, noSession, SessionId, SubagentId } from '@cmodjs/core/src/ids.js'
import type { IndexReads, IndexWrites } from './history-worker.js'
import { bridgeTo, NotConnected, NotHeld, type AsyncSource, type HeldSource, type Source } from './source.js'
import { boundWal, busyTimeoutMs, forgetNames, nameId, openShards, switchToWal, walLimitBytes, weekEndMs, weekOf, type Shards } from './shards.js'
import { cachedRepository, isGuarded, type Repository } from './repository.js'
import { storePath } from './store.js'
import { stepNotes, type StepNote } from './worklog.js'

type Place = { readonly week: string; readonly row: number; readonly id: string; readonly session: string; readonly task: string; readonly context: number; readonly turn: string | null; readonly agent_type: string | null; readonly seq: number; readonly place: string; readonly source?: Uint8Array }

export type Scope = { readonly parented?: readonly string[]; readonly project: string; readonly everyProject: boolean; readonly repository?: string; readonly since: string | undefined; readonly running?: boolean; readonly metadata?: Metadata; readonly held?: readonly string[]; readonly harnessRunning?: readonly string[] }

export type IndexedSession = SessionData & { readonly settings?: Metadata }

type ListedSession = IndexedSession & { readonly replyAt?: Place }

type Answered = { readonly lastTurn: NonNullable<SessionData['lastTurn']>; readonly replyAt?: Place }

const repliesTable = `
create table replies (session text not null, id text not null, task text not null, device text, at text not null, model text not null, input integer not null, output integer not null, cacheRead integer not null, cacheCreation integer not null, cacheCreationHour integer not null, isFast integer not null, primary key (session, id)) without rowid;
create index replies_by_at on replies (at);
create index replies_by_task on replies (session, task, at);
`

const sessionsTable = `create table sessions (id text primary key, project text not null default '', cwd text not null default '', model text not null default '', title text not null default '', color text, agent_type text, effort text, started_at text not null default '', last_at text not null default '', forked_from text, is_prompted integer not null default 0, is_fork_checked integer not null default 0, metadata text, goal text, cursor text, revision text, seq integer not null default 0, built integer not null default 0, is_rebuilding integer not null default 0, repository text, repository_url text, repository_root text);
create index sessions_by_project on sessions (project);
create index sessions_by_repository on sessions (repository);
`

// What the 35.4.0 cmod's index read of each session whole, until the sweep has the adapter's revision to put in its place.
const carriedTable = 'create table carried (session text not null, path text not null, size integer not null, primary key (session, path)) without rowid;\n'

const wordsTables = `${wordsTable('words')};\ncreate table unlisted (week text primary key) without rowid;\n`

const schema = `${repliesTable}${sessionsTable}${carriedTable}${wordsTables}create table session_weeks (session text not null, week text not null, primary key (session, week)) without rowid;
create table about (device text not null);
create table turns (session text not null, task text not null, prompt text not null, context integer not null, opened_at text not null, closed_at text, device text, built integer not null default 0, primary key (session, prompt));
create index turns_by_time on turns (session, task, opened_at);
create table contexts (session text not null, task text not null default '', number integer not null, opened_at text not null, closed_at text, built integer not null default 0, primary key (session, task, number));
create table tasks (session text not null, id text not null, title text not null, agent_type text, forked_from text, model text, opened_by text not null, opened_at text not null, closed_at text, status text, parent text, context integer not null, built integer not null default 0, primary key (session, id));
`

const indexFile = 'history.sqlite'

// The 35.4.0 cmod built version 32, and an index of that version or a later one changes in place, so an update leaves every session listed and every position kept.
const oldestCarried = 32

export type Steps = Readonly<Record<number, (db: Database) => void>>

// One step for each version number, as a Rails migration is one for each change: the step at 34 moves an index of version 33 to version 34 where it stands. A change of the format adds its step here, with its tables in `schema`, and `indexVersion` is the highest one.
export const indexSteps: Steps = { 33: carryCatalog, 34: listWeeks }

const versionOf = (steps: Steps): number => Math.max(...Object.keys(steps).map(Number))

export const indexVersion = versionOf(indexSteps)

// Each session keeps its columns, and its rows in the week files stay where they are until a week file is opened. A session whose files the old index read whole is listed with their sizes, so the sweep can give it the adapter's revision and read it only once it changes. A session's old title is the one a person set, when one was.
function carryCatalog(db: Database): void {
  db.exec(`${carriedTable}insert into carried (session, path, size) select f.session, f.path, f.offset from files f join sessions s on s.id = f.session where s.built > 0 and s.is_rebuilding = 0;
    alter table sessions rename to old_sessions;
    ${sessionsTable}insert into sessions (id, project, cwd, model, title, color, agent_type, effort, started_at, last_at, forked_from, is_prompted, is_fork_checked, metadata, built, is_rebuilding, repository, repository_url, repository_root)
      select id, project, cwd, model, coalesce(nullif(custom_title, ''), title), color, agent_type, effort_choice, started_at, last_at, forked_from, is_prompted, is_fork_checked, metadata, built, is_rebuilding, repository, repository_url, repository_root from old_sessions;
    drop table old_sessions; drop table files; drop table folders; drop table reply_backfill;`)
}

function listWeeks(db: Database): void {
  db.exec(`${wordsTables}insert into unlisted (week) select distinct week from session_weeks;`)
}

const numberedIndex = /^history-\d+\.sqlite(-wal|-shm)?$/

const textRank = 'bm25(3.0, 2.0, 1.0, 1.5)'

const fallbackHits = 3

const unfilteredWindow = 400

const newestFirstFrom = 5000

const analysisRows = 400

export type History = { readonly catalog: Database; readonly shards: Shards; readonly source: Source; close(): void }

const noSource: Source = {
  sessions: () => [],
  changes: () => {
    throw new Error('This conversation index reads no harness.')
  },
  messages: () => {
    throw new Error('This conversation index reads no harness.')
  },
}

export function openHistory({ isInMemory = false, isReadOnly = false, device = localDevice(), source = noSource, steps = indexSteps }: { readonly isInMemory?: boolean; readonly isReadOnly?: boolean; readonly device?: string; readonly source?: Source; readonly steps?: Steps } = {}): History {
  if (!isInMemory) {
    mkdirSync(storePath(), { recursive: true })
    for (const numbered of readdirSync(storePath()).filter((name) => numberedIndex.test(name))) rmSync(storePath(numbered), { force: true })
  }
  const catalog = new Database(isInMemory ? ':memory:' : storePath(indexFile))
  try {
    catalog.exec(`pragma busy_timeout = ${busyTimeoutMs}`)
    const version = catalog.query<{ version: string }, []>('select sqlite_version() as version').get()?.version ?? ''
    if (!isAtLeast(version, '3.43.0')) throw new Error(`cmod sessions needs SQLite 3.43 or later, and this system has ${version}.`)
    switchToWal(catalog)
    catalog.exec('pragma synchronous = normal')
    catalog.exec(`pragma journal_size_limit = ${walLimitBytes}`)
    if (builtVersion(catalog) !== versionOf(steps)) build(catalog, isInMemory ? undefined : storePath('history'), device, steps)
    catalog.exec(`pragma analysis_limit = ${analysisRows}`)
    if (isReadOnly) catalog.exec('pragma query_only = 1')
  } catch (error) {
    catalog.close()
    throw error
  }
  const builtBy = catalog.query<{ device: string }, []>('select device from about').get()?.device ?? device
  const shards = openShards(isInMemory ? undefined : storePath('history', builtBy), isReadOnly)
  return {
    catalog,
    shards,
    source,
    close() {
      shards.close()
      catalog.close()
    },
  }
}

function localDevice(): string {
  const path = devicePath(storePath())
  const read: unknown = existsSync(path) ? leadingJson(readFileSync(path, 'utf8')) : undefined
  return isObject(read) && typeof read['id'] === 'string' && /^[0-9a-f]{32}$/.test(read['id']) ? read['id'] : 'local'
}

function builtVersion(db: Database): number {
  return db.query<{ user_version: number }, []>('pragma user_version').get()?.user_version ?? 0
}

// An index older than the oldest carried version is read again through the adapter, because its rows name places in files and the adapter names its own.
function build(db: Database, shards: string | undefined, device: string, steps: Steps): void {
  const latest = versionOf(steps)
  const tables = (only = '') => db.query<{ name: string }, []>(`select name from sqlite_schema where type = 'table' and name not like 'sqlite_%' ${only}`).all()
  const hadTables = db.transaction(() => {
    const version = builtVersion(db)
    if (version > latest) throw new Error(`A newer cmod built the conversation index at version ${version}, and this cmod reads version ${latest}. Run cmod update cmod.`)
    if (version === latest) return false
    if (version >= oldestCarried) {
      for (let next = version + 1; next <= latest; next += 1) steps[next]?.(db)
      db.exec(`pragma user_version = ${latest}`)
      return false
    }
    const had = tables().length > 0
    for (const { name } of tables("and sql like 'create virtual table%'")) db.exec(`drop table "${name}"`)
    for (const { name } of tables()) db.exec(`drop table "${name}"`)
    if (shards !== undefined) rmSync(shards, { recursive: true, force: true })
    db.exec(schema)
    db.query('insert into about (device) values (?)').run(device)
    db.exec(`pragma user_version = ${latest}`)
    return had
  }).immediate()
  if (hadTables) db.exec('vacuum')
}

export type IndexCall = { readonly id: number; readonly method: string; readonly args: readonly unknown[]; readonly postedAt: number }

export type IndexAnswer = { readonly id: number; readonly value?: unknown; readonly error?: string; readonly stale?: Stale; readonly ms: number; readonly startedAt: number; readonly endedAt: number }

type Asked<Methods> = { readonly [Method in keyof Methods]: Methods[Method] extends (history: History, ...args: infer Args) => infer Value ? (...args: Args) => Promise<Value> : never }

type SessionAsk = (request: Parameters<IndexReads['getSession']>[1] & { readonly by?: string }) => Promise<ReturnType<IndexReads['getSession']>>

export type HistoryIndex = Omit<Asked<Omit<IndexReads, 'isIndexed' | 'isMoving'>>, 'getSession' | 'titlesOf'> & Pick<Asked<IndexWrites>, 'removeSession' | 'setRepository' | 'forgetRepository' | 'seedRepositories' | 'metadataParents'> & { getSession: SessionAsk; findSession: SessionAsk; routedSession(session: SessionId, isListed: boolean): Promise<IndexedSession | undefined>; titles(sessions: readonly string[]): Promise<readonly { readonly id: string; readonly title: string }[]>; indexSessions(sessions?: readonly SessionId[]): Promise<SessionId[]>; work(): readonly IndexWork[]; onIndexed(listener: (sessions: readonly SessionId[]) => void): () => void; close(): Promise<void> }

export type IndexWork = { readonly method: string; readonly calls: number; readonly ms: number; readonly runMs: number; readonly toWorkerMs?: number; readonly backMs?: number; readonly peak?: number; readonly by?: Readonly<Record<string, number>> }

type IndexWorker = { ask(method: string, args: readonly unknown[]): Promise<unknown>; close(): Promise<void> }

function startIndexWorker(ran: (method: string, ms: number, toWorkerMs: number, backMs: number) => void, source: AsyncSource | undefined): IndexWorker {
  let started: { readonly worker: Worker; readonly bridge: ReturnType<typeof bridgeTo> | undefined } | undefined
  const start = () => {
    if (started !== undefined) return started.worker
    const bridge = source === undefined ? undefined : bridgeTo(source)
    const worker = new Worker(new URL('./history-worker.ts', import.meta.url).href, { env: SHARE_ENV, ...(bridge === undefined ? {} : { workerData: bridge.worker, transferList: [bridge.worker.port] }) } as never)
    worker.onmessage = answered
    worker.onerror = failed
    started = { worker, bridge }
    return worker
  }
  type Waiting = { readonly method: string; readonly postedAt: number; readonly note: StepNote | undefined; resolve(value: unknown): void; reject(error: Error): void }
  const waiting = new Map<number, Waiting>()
  let last = 0
  let failure: Error | undefined
  const answered = ({ data: { id, value, error, stale, ms, startedAt, endedAt } }: MessageEvent<IndexAnswer>) => {
    const asked = waiting.get(id)
    waiting.delete(id)
    if (asked !== undefined) {
      const toWorkerMs = Math.max(0, startedAt - asked.postedAt)
      ran(asked.method, ms, toWorkerMs, Math.max(0, performance.timeOrigin + performance.now() - endedAt))
      asked.note?.(`index ${asked.method}`, performance.timeOrigin + performance.now() - asked.postedAt, `waited ${Math.round(toWorkerMs)} ms for the worker, ${Math.round(ms)} ms running`)
    }
    if (stale !== undefined) asked?.reject(new StaleIndex(stale))
    else if (error === undefined) asked?.resolve(value)
    else asked?.reject(new Error(error))
  }
  const failed = (event: ErrorEvent) => {
    failure = new Error(`The conversation index stopped: ${event.message}`)
    for (const asked of waiting.values()) asked.reject(failure)
    waiting.clear()
  }
  const ask = (method: string, args: readonly unknown[]) =>
    new Promise<unknown>((resolve, reject) => {
      if (failure !== undefined) return reject(failure)
      last += 1
      const postedAt = performance.timeOrigin + performance.now()
      waiting.set(last, { method, postedAt, note: stepNotes.getStore(), resolve, reject })
      start().postMessage({ id: last, method, args, postedAt } satisfies IndexCall)
    })
  const close = async () => {
    failure = new Error('The conversation index closed.')
    for (const asked of waiting.values()) asked.reject(failure)
    waiting.clear()
    started?.worker.terminate()
    started?.bridge?.close()
  }
  return { ask, close }
}

const sweepStepMs = 200

const refreshWaitMs = 2000

const replyWaitMs = 1000

const keptRepliesMax = 1000

const movesStartMs = 10_000

export function openIndex({ source, waitMs = refreshWaitMs }: { readonly source?: HeldSource; readonly waitMs?: number } = {}): HistoryIndex {
  let work = new Map<string, IndexWork>()
  const inFlight = new Map<string, number>()
  const noting = (method: string, by: string | undefined) => {
    const done = work.get(method) ?? { method, calls: 0, ms: 0, runMs: 0 }
    const callers = done.by ?? {}
    work.set(method, { ...done, by: { ...callers, [by ?? 'unnamed']: (callers[by ?? 'unnamed'] ?? 0) + 1 } })
  }
  const counted = (worker: IndexWorker): IndexWorker => ({
    ask: async (method, args) => {
      const startedAt = performance.now()
      const asked = (inFlight.get(method) ?? 0) + 1
      inFlight.set(method, asked)
      const before = work.get(method) ?? { method, calls: 0, ms: 0, runMs: 0 }
      work.set(method, { ...before, peak: Math.max(before.peak ?? 0, asked) })
      try {
        return await worker.ask(method, args)
      } finally {
        inFlight.set(method, (inFlight.get(method) ?? 1) - 1)
        const done = work.get(method) ?? { method, calls: 0, ms: 0, runMs: 0 }
        work.set(method, { ...done, calls: done.calls + 1, ms: done.ms + performance.now() - startedAt })
      }
    },
    close: () => worker.close(),
  })
  const ran = (method: string, ms: number, toWorkerMs: number, backMs: number) => {
    const done = work.get(method) ?? { method, calls: 0, ms: 0, runMs: 0 }
    work.set(method, { ...done, runMs: done.runMs + ms, toWorkerMs: (done.toWorkerMs ?? 0) + toWorkerMs, backMs: (done.backMs ?? 0) + backMs })
  }
  const reads = counted(startIndexWorker(ran, source))
  const scans = counted(startIndexWorker(ran, source))
  const writes = counted(startIndexWorker(ran, source))
  const texts = counted(startIndexWorker(ran, source))
  const moves = startIndexWorker(() => undefined, undefined)
  let isClosed = false
  const written = <Method extends keyof IndexWrites>(method: Method) => ((...args: readonly unknown[]) => writes.ask(method, args)) as Asked<IndexWrites>[Method]
  const listeners = new Set<(sessions: readonly SessionId[]) => void>()
  const routed = new Map<SessionId, Promise<IndexedSession | undefined>>()
  const untranscribed = new Set<string>()
  const told = (sessions: readonly SessionId[]): SessionId[] => {
    const changed = [...new Set(sessions)]
    for (const session of changed) {
      untranscribed.delete(session)
      routed.delete(session)
    }
    if (changed.length > 0) for (const listener of listeners) listener(changed)
    return changed
  }
  const indexed = async (sessions?: readonly SessionId[]) => told(await written('indexSessions')(sessions))
  // The weeks of a 35.4.0 index move in this worker, which ends with the last, so a read or a sweep never waits for one. It starts once the first sweep step has listed the sessions, so the first list does not share the Mac with it.
  let isMoving = false
  const startMoves = () => {
    if (isMoving || isClosed) return
    isMoving = true
    moves
      .ask('moveWeeks', [])
      .catch((error: unknown) => (isClosed ? undefined : console.error(`cmod moves the conversation index's week files again at its next start, because ${messageOf(error)}`)))
      .then((count) => ((count as number | undefined) === undefined || count === 0 ? undefined : sweepAll()))
      .then(undefined, (error: unknown) => (isClosed ? undefined : console.error(`cmod reads the sessions of the moved weeks at its next sweep, because ${messageOf(error)}`)))
      .then(async () => {
        while (!isClosed && ((await moves.ask('listWords', [])) as number) > 0) continue
      })
      .then(undefined, (error: unknown) => (isClosed ? undefined : console.error(`cmod lists the words of the older weeks again at its next start, because ${messageOf(error)}`)))
      .finally(() => void moves.close())
  }
  setTimeout(startMoves, movesStartMs).unref()
  const refreshing = new Map<SessionId, { readonly isHeld: Promise<boolean>; readonly refreshed: Promise<void> }>()
  const refreshOf = (session: SessionId) => {
    const running = refreshing.get(session)
    if (running !== undefined) return running
    const isHeld = reads.ask('isIndexed', [session]) as Promise<boolean>
    const refreshed = written('refreshSession')(session).then((changed) => {
      refreshing.delete(session)
      if (changed) told([session])
    })
    const started = { isHeld, refreshed }
    refreshing.set(session, started)
    return started
  }
  const refresh = async (session: SessionId) => {
    if ((await reads.ask('isMoving', [session])) as boolean) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))
    const { isHeld, refreshed } = refreshOf(session)
    try {
      await ((await isHeld) ? Promise.race([refreshed, late]) : refreshed)
    } catch (error) {
      refreshing.delete(session)
      throw error
    } finally {
      clearTimeout(timer)
    }
  }
  const sweepStep = written('sweepSessions')
  const sweep: typeof sweepStep = (...args) => sweepStep(...args).finally(startMoves)
  const sweepAll = async () => {
    const changed: SessionId[] = []
    for (let step = await sweep(sweepStepMs); ; step = await sweep(sweepStepMs)) {
      changed.push(...step.changed)
      if (step.isDone) return told(changed)
    }
  }
  const healed = async <Value>(read: () => Promise<Value>, refreshed?: { readonly session: SessionId }): Promise<Value> => {
    if (refreshed !== undefined) await refresh(refreshed.session)
    try {
      return await read()
    } catch (error) {
      if (!(error instanceof StaleIndex)) throw error
      await written('forgetStale')(error.stale)
      if (refreshed !== undefined) await refresh(refreshed.session)
      return read()
    }
  }
  const read =
    <Method extends keyof IndexReads>(method: Method, worker: IndexWorker, isFresh: (...args: Parameters<Asked<IndexReads>[Method]>) => { readonly session: SessionId } | undefined = () => undefined) =>
    (...args: Parameters<Asked<IndexReads>[Method]>) =>
      healed(() => worker.ask(method, args), isFresh(...args)) as ReturnType<Asked<IndexReads>[Method]>
  const fresh = (request: { readonly session: SessionId }) => ({ session: request.session })
  const readList = read('listSessions', reads)
  const readFreshMessages = read('readMessages', texts, fresh)
  const readHeldPage = read('readMessages', scans)
  const readMessages: Asked<IndexReads>['readMessages'] = async (request) => {
    if (request.limit !== undefined && request.after !== undefined) {
      const page = await readHeldPage(request).catch((error: unknown) => {
        if (error instanceof Error && error.message.endsWith(transcriptsChanged)) return []
        throw error
      })
      if (page.length === request.limit) return page
    }
    return readFreshMessages(request)
  }
  const readSearch = read('searchMessages', scans, (...[, scope]) => (scope.record?.session === undefined ? undefined : { session: scope.record.session }))
  const sharing = <Args extends readonly unknown[], Answer>(ask: (...args: Args) => Promise<Answer>) => {
    const asking = new Map<string, Promise<Answer>>()
    return (...args: Args): Promise<Answer> => {
      const key = JSON.stringify(args)
      const asked = asking.get(key)
      if (asked !== undefined) return asked
      const answering = ask(...args).finally(() => asking.delete(key))
      asking.set(key, answering)
      return answering
    }
  }
  const replies = new Map<string, { text?: string; waited: Promise<unknown> }>()
  const readReply = async (key: string, place: Place): Promise<string | undefined> => {
    const [found] = await (source as HeldSource).messages(place.session, [place.place])
    const message = readOrKept(found, place)
    if (message?.id === place.id) return message.type === Reply ? firstLine(message.text) : undefined
    replies.delete(key)
    await written('forgetStale')({ [place.session]: [place.task] })
    return undefined
  }
  const replyOf = (place: Place) => {
    const key = `${place.session}\n${place.place}`
    const held = replies.get(key)
    if (held !== undefined) return held
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, replyWaitMs)))
    const asked: { text?: string; waited: Promise<unknown> } = { waited: late }
    replies.set(key, asked)
    if (replies.size > keptRepliesMax) replies.delete(replies.keys().next().value as string)
    const answered = readReply(key, place)
      .then((text) => void (text === undefined ? undefined : (asked.text = text)))
      .catch((error: unknown) => {
        replies.delete(key)
        if (!isClosed && !(error instanceof NotConnected)) console.error(`cmod shows no last reply of session ${place.session}, because ${messageOf(error)}`)
      })
      .finally(() => clearTimeout(timer))
    asked.waited = Promise.race([answered, late])
    return asked
  }
  const withReplies = async (sessions: readonly ListedSession[]): Promise<IndexedSession[]> => {
    const asked = sessions.map(({ replyAt }) => (replyAt === undefined || source === undefined ? undefined : replyOf(replyAt)))
    await Promise.all(asked.map((each) => each?.waited))
    return sessions.map(({ replyAt: _, ...session }, index) => {
      const reply = asked[index]?.text
      return reply === undefined ? session : { ...session, lastTurn: { ...(session.lastTurn as Answered['lastTurn']), reply } }
    })
  }
  const withReply = async (found: ListedSession | undefined): Promise<IndexedSession | undefined> => (found === undefined ? undefined : (await withReplies([found]))[0])
  const readListSessions = sharing(readList)
  const listSessions: Asked<IndexReads>['listSessions'] = (given) => readListSessions(scoped(given)).then(withReplies)
  const readTitles = read('titlesOf', reads)
  const readIndexedOpenings = read('readOpenings', scans, fresh)
  const readGetSession = sharing(read('getSession', reads))
  const isHeld = async (session: string): Promise<boolean | undefined> => {
    try {
      return (await source?.holds(session)) ?? false
    } catch (error) {
      if (error instanceof NotConnected) return undefined
      throw error
    }
  }
  const readIndexedSession = sharing(async (request: Parameters<typeof readGetSession>[0]) => {
    const found = await readGetSession(request)
    if (found !== undefined) return found
    await indexed([request.session])
    return readGetSession(request)
  })
  return {
    async indexSessions(sessions) {
      return sessions === undefined ? sweepAll() : indexed(sessions)
    },
    onIndexed(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    listSessions,
    findSession({ by, ...request }) {
      noting('getSession', by)
      return readGetSession(request).then(withReply)
    },
    getSession({ by, ...request }) {
      noting('getSession', by)
      return readIndexedSession(request).then(withReply)
    },
    routedSession(session, isListed) {
      const held = routed.get(session)
      if (held !== undefined) return held
      noting('getSession', 'routes')
      const asked = (isListed ? readGetSession : readIndexedSession)({ session, held: [], harnessRunning: [] })
      routed.set(session, asked)
      const forget = () => void (routed.get(session) === asked && routed.delete(session))
      void asked.then((found) => (found === undefined ? forget() : undefined), forget)
      return asked
    },
    async titles(sessions) {
      const found = await readTitles(sessions)
      const held = new Set(found.map((row) => row.id))
      const missing = sessions.filter((session) => !held.has(session) && !untranscribed.has(session) && SessionId.is(session))
      const indexed = await Promise.all(
        missing.map(async (session) => {
          const held = await isHeld(session)
          if (held === false) untranscribed.add(session)
          if (held !== true) return []
          noting('getSession', 'titleOf')
          const found = await readIndexedSession({ session: SessionId.parse(session), held: [], harnessRunning: [] })
          if (found === undefined) untranscribed.add(session)
          return found === undefined ? [] : [{ id: session, title: found.title }]
        }),
      )
      return [...found, ...indexed.flat()]
    },
    searchMessages: (text, scope) => readSearch(text, scoped(scope)),
    readMessages,
    readTurns: read('readTurns', texts, fresh),
    readContexts: read('readContexts', reads, fresh),
    readOpenings: readIndexedOpenings,
    readTasks: read('readTasks', reads, fresh),
    readGoal: read('readGoal', reads, fresh),
    readUsage: read('readUsage', reads, fresh),
    removeSession(...args) {
      routed.delete(args[0])
      return written('removeSession')(...args)
    },
    setRepository: written('setRepository'),
    forgetRepository: written('forgetRepository'),
    seedRepositories: written('seedRepositories'),
    metadataParents: written('metadataParents'),
    readReplies: read('readReplies', reads),
    repositoryAt: read('repositoryAt', reads),
    placeOf: read('placeOf', reads),
    unrootedSessions: read('unrootedSessions', reads),
    checkoutsOf: read('checkoutsOf', reads),
    repositories: read('repositories', reads),
    work() {
      const done = [...work.values()].toSorted((first, second) => second.ms - first.ms)
      work = new Map([...inFlight].flatMap(([method, asked]) => (asked > 0 ? [[method, { method, calls: 0, ms: 0, runMs: 0, peak: asked }] as const] : [])))
      return done
    },
    async close() {
      isClosed = true
      await Promise.all([reads.close(), scans.close(), writes.close(), texts.close(), moves.close()])
    },
  }
}

export function sessionRootOf({ cwd, project }: Pick<IndexedSession, 'cwd' | 'project'>): string {
  const isStart = (folder: string) => folder === project || (!isGuarded(folder) && existsSync(join(folder, '.git')))
  for (let folder = cwd; isAbsolute(folder) && folder !== dirname(folder); folder = dirname(folder)) if (isStart(folder)) return folder
  return project || cwd
}

const sessionId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function isWhole(given: string): boolean {
  return sessionId.test(given) || !/^[0-9a-f-]+$/.test(given)
}

export function onlyStarting<Session extends { readonly id: string }>(given: string, sessions: readonly Session[], lineOf: (session: Session) => string): string {
  const matches = sessions.filter((session) => session.id.startsWith(given))
  const [only] = matches
  if (matches.length === 1 && only !== undefined) return only.id
  if (matches.length === 0) throw new Error(`no session id starts with ${given}. cmod sessions list --every-project lists the sessions.`)
  throw new Error(`${matches.length} sessions start with ${given}. Give more of the id:\n${matches.map(lineOf).join('').trimEnd()}`)
}


export function titlesOf(history: History, sessions: readonly string[]): readonly { readonly id: string; readonly title: string }[] {
  const found: { id: string; title: string }[] = []
  for (let at = 0; at < sessions.length; at += 500) {
    const chunk = sessions.slice(at, at + 500)
    for (const row of history.catalog.query<{ id: string; title: string }, string[]>(`select id, title from sessions where id in (${chunk.map(() => '?').join(', ')})`).all(...chunk)) found.push(row)
  }
  return found
}

// Whether a week of the session has not moved, so a refresh would wait for that move and does nothing before it.
export function isMoving(history: History, session: SessionId): boolean {
  return history.shards.hasUnmoved(sessionWeeks(history.catalog, session))
}

export function isIndexed(history: History, session: SessionId): boolean {
  return history.catalog.query<{ id: string }, [string]>('select id from sessions where id = ? and built > 0').get(session) !== null
}

type Progress = { readonly built: number; readonly is_rebuilding: number; readonly seq: number }

type Read = { readonly isChanged: boolean; readonly isDone: boolean }

// Reads what the adapter says happened in a session after the cursor it was last read to, one page at a time, and stops once the deadline passed and the session has more pages.
export function readSession(history: History, session: SessionId, deadline = Number.POSITIVE_INFINITY, revision?: string): Read {
  const { catalog } = history
  let isChanged = false
  for (;;) {
    const before = catalog.query<{ cursor: string | null; is_rebuilding: number }, [string]>('select cursor, is_rebuilding from sessions where id = ?').get(session)
    const page = history.source.changes(session, before?.cursor ?? null)
    // The last page of a read can hold nothing new and keep its cursor, and it still ends the read.
    if (before === null || page.cursor !== before.cursor || (page.isLast && before.is_rebuilding === 1)) {
      isChanged = applyPage(history, session, page, revision, before?.cursor ?? null) || isChanged
    } else if (revision !== undefined) catalog.query('update sessions set revision = ? where id = ?').run(revision, session)
    if (page.isLast) return { isChanged, isDone: true }
    if (Date.now() >= deadline) return { isChanged, isDone: false }
  }
}

// A session no adapter holds anymore is forgotten, as a deleted transcript was.
function readOrForget(history: History, session: SessionId, deadline: number, revision?: string): Read {
  // A session with a week that has not moved is read once the move ends, so a sweep or an open never waits for it.
  if (history.shards.hasUnmoved(sessionWeeks(history.catalog, session))) return { isChanged: false, isDone: true }
  try {
    return readSession(history, session, deadline, revision)
  } catch (error) {
    if (error instanceof NotConnected) return { isChanged: false, isDone: true }
    if (!(error instanceof NotHeld)) throw error
    const isKnown = history.catalog.query<{ id: string }, [string]>('select id from sessions where id = ?').get(session) !== null
    if (isKnown) removeSession(history, session)
    return { isChanged: isKnown, isDone: true }
  }
}

// The newest row a session has, which a pass over the session numbers its new rows after.
function topSeq(history: History, session: SessionId): number {
  return Math.max(0, ...sessionWeeks(history.catalog, session).map((week) => history.shards.existing(week)?.query<{ top: number | null }, [string]>('select max(seq) as top from messages where session = (select id from names where name = ?)').get(session)?.top ?? 0))
}

// A page and the cursor after it go in one transaction, so a stop between them asks for the same page again. A page another reader saved first, since this one read it, is dropped.
function applyPage(history: History, session: SessionId, page: ChangePage, revision: string | undefined, after: string | null): boolean {
  const { catalog } = history
  const writes = shardWrites(history)
  const counted = new Map<string, number>()
  catalog.exec('begin immediate')
  try {
    const saved = catalog.query<{ cursor: string | null }, [string]>('select cursor from sessions where id = ?').get(session)?.cursor ?? null
    if (saved !== after) {
      writes.rollback()
      catalog.exec('rollback')
      return false
    }
    catalog.query('insert into sessions (id, is_rebuilding) values (?, 1) on conflict (id) do nothing').run(session)
    const before = catalog.query<Progress, [string]>('select built, is_rebuilding, seq from sessions where id = ?').get(session) as Progress
    const isRebuilding = before.is_rebuilding === 1 || page.isRestart || (after === null && before.built > 0)
    const generation = before.built + (isRebuilding ? 1 : 0)
    if (isRebuilding && before.is_rebuilding === 0) catalog.query('update sessions set is_rebuilding = 1 where id = ?').run(session)
    if (page.isRestart && before.is_rebuilding === 1) {
      for (const week of sessionWeeks(catalog, session)) writes.forget(week, session, `m.built = ${generation}`)
      for (const table of ['turns', 'contexts', 'tasks']) catalog.query(`delete from ${table} where session = ? and built = ?`).run(session, generation)
    }
    const isReplacing = isRebuilding && before.built > 0
    let seq = isReplacing && before.is_rebuilding === 0 ? Math.max(before.seq, topSeq(history, session)) : before.seq
    let startedAt = ''
    let lastAt = ''
    let isPrompted = 0
    const saw = (at: string) => {
      if (startedAt === '' || at < startedAt) startedAt = at
      if (at > lastAt) lastAt = at
    }
    for (const { change, place } of page.changes) {
      if (change.type === Message) {
        if (place === null) continue
        const { message } = change
        saw(message.at)
        if (message.task === undefined && (message.type === Prompt || (message.type === Command && message.name !== ''))) isPrompted = 1
        const week = weekOf(message.at)
        const shard = writes.shard(week)
        catalog.query('insert into session_weeks (session, week) values (?, ?) on conflict do nothing').run(session, week)
        const values = { $id: message.id, $session: nameId(shard, session), $task: nameId(shard, message.task ?? ''), $type: nameId(shard, message.type), $context: message.context, $turn: message.turn === undefined ? null : nameId(shard, message.turn), $agentType: message.agentType === undefined ? null : nameId(shard, message.agentType), $at: Date.parse(message.at) || 0, $place: place, $built: generation }
        // A pass over a session that has rows puts each message in the row its id already has, so the session lists and searches each message once while it runs. A row at the place the adapter names keeps its text.
        const held = isReplacing ? shard.query<{ row: number; place: string }, [number, string]>('select row, place from messages indexed by messages_by_id where session = ? and id = ?').get(values.$session, message.id) : null
        if (held?.place === place) {
          shard.query('update messages set built = ? where row = ?').run(generation, held.row)
          continue
        }
        if (held === null) seq += 1
        const row = held?.row ?? shard.query<{ row: number }, [typeof values & { $seq: number }]>('insert into messages (id, session, task, type, context, turn, agent_type, at, seq, place, built) values ($id, $session, $task, $type, $context, $turn, $agentType, $at, $seq, $place, $built) returning row').get({ ...values, $seq: seq })?.row
        if (held !== null) {
          shard.query('update messages set task = $task, type = $type, context = $context, turn = $turn, agent_type = $agentType, at = $at, place = $place, built = $built where row = $row').run({ $task: values.$task, $type: values.$type, $context: values.$context, $turn: values.$turn, $agentType: values.$agentType, $at: values.$at, $place: values.$place, $built: values.$built, $row: held.row })
          shard.query('delete from message_text where rowid = ?').run(held.row)
        }
        const text = searchText(message)
        if (row !== undefined && text !== '') {
          shard.query(`insert into message_text (rowid, ${textColumnOf(message.type)}) values (?, ?)`).run(row, text)
          countWords(counted, text)
        }
      } else if (change.type === TurnStart) {
        saw(change.turn.openedAt)
        catalog.query('insert or replace into turns (session, task, prompt, context, opened_at, closed_at, device, built) values (?, ?, ?, ?, ?, ?, ?, ?)').run(session, change.turn.prompt.task ?? '', change.turn.prompt.id, change.turn.context, change.turn.openedAt, change.turn.closedAt ?? null, change.turn.device === undefined ? null : JSON.stringify(change.turn.device), generation)
      } else if (change.type === TurnEnd) {
        catalog.query('update turns set closed_at = ?, built = ? where session = ? and prompt = ?').run(change.turn.closedAt ?? null, generation, session, change.turn.prompt.id)
      } else if (change.type === ContextStart) {
        catalog.query('insert or replace into contexts (session, task, number, opened_at, built) values (?, ?, ?, ?, ?)').run(session, change.context.task ?? '', change.context.number, change.context.openedAt, generation)
      } else if (change.type === ContextEnd) {
        catalog.query('insert into contexts (session, task, number, opened_at, closed_at, built) values (?, ?, ?, ?, ?, ?) on conflict (session, task, number) do update set closed_at = excluded.closed_at, built = excluded.built').run(session, change.context.task ?? '', change.context.number, change.context.openedAt, change.context.closedAt ?? null, generation)
      } else if (change.type === SubagentStart) {
        const { task } = change
        catalog.query('insert or replace into tasks (session, id, title, agent_type, forked_from, model, opened_by, opened_at, parent, context, built) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(session, task.id, task.title, task.agentType ?? null, task.forkedFrom ?? null, task.model ?? null, task.openedBy, task.openedAt, task.parent ?? null, task.context, generation)
      } else if (change.type === SubagentEnd) {
        catalog.query('update tasks set closed_at = ?, status = ?, built = ? where session = ? and id = ?').run(change.task.closedAt ?? null, change.task.status ?? null, generation, session, change.task.id)
      }
    }
    const deviceAt = catalog.query<{ device: string | null }, [string, string, string]>("select json_extract(device, '$.id') as device from turns where session = ? and task = ? and opened_at <= ? order by opened_at desc limit 1")
    const keepReply = catalog.query('insert or replace into replies (session, id, task, device, at, model, input, output, cacheRead, cacheCreation, cacheCreationHour, isFast) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    for (const request of page.requests) {
      const task = request.task ?? ''
      keepReply.run(session, request.id, task, deviceAt.get(session, task, request.at)?.device ?? null, request.at, request.model, request.input, request.output, request.cacheRead, request.cacheCreation, request.cacheCreationHour ?? 0, request.isFast === true ? 1 : 0)
    }
    catalog
      .query(
        `update sessions set
           started_at = case when ?1 = '' then started_at when started_at = '' or started_at > ?1 then ?1 else started_at end,
           last_at = case when ?2 > last_at then ?2 else last_at end,
           cursor = ?3,
           seq = ?4
         where id = ?5`,
      )
      .run(startedAt, lastAt, page.cursor, seq, session)
    // A page of a second read holds the facts of its own point in the conversation, so the row keeps the newest ones until the last page.
    const facts = page.session
    if (!isReplacing || page.isLast)
      catalog
        .query(
          `update sessions set
             project = case when project = '' then ?1 else project end,
             cwd = case when ?1 = '' then cwd else ?1 end,
             model = coalesce(nullif(?2, ''), model),
             title = coalesce(nullif(?3, ''), title),
             color = ?4,
             agent_type = coalesce(?5, agent_type),
             effort = coalesce(?6, effort),
             forked_from = coalesce(?7, forked_from),
             is_prompted = max(is_prompted, ?8),
             metadata = ?9,
             goal = ?10,
             revision = coalesce(?11, revision)
           where id = ?12`,
        )
        .run(facts.cwd ?? '', facts.model, facts.title, facts.color, facts.agentType, facts.effort, facts.forkedFrom, isPrompted, JSON.stringify(facts.metadata), facts.goal, revision ?? null, session)
    const kept = keptRepositories.get(session)
    if (kept !== undefined) catalog.query('update sessions set repository = ?1, repository_url = ?2, repository_root = ?3 where id = ?4 and (repository is not ?1 or repository_url is not ?2 or repository_root is not ?3)').run(kept.repository, kept.repositoryUrl, kept.root ?? null, session)
    if (page.isLast && isRebuilding) {
      for (const week of sessionWeeks(catalog, session)) writes.forget(week, session, `m.built < ${generation}`)
      for (const table of ['turns', 'contexts', 'tasks']) catalog.query(`delete from ${table} where session = ? and built < ?`).run(session, generation)
      catalog.query('update sessions set is_rebuilding = 0, built = ? where id = ?').run(generation, session)
    }
    if (page.isLast) {
      catalog.query('delete from carried where session = ?').run(session)
      catalog.exec('pragma optimize')
    }
    addWords(catalog, 'words', counted)
    writes.commit()
    catalog.exec('commit')
    boundWal(catalog)
    return true
  } catch (error) {
    writes.rollback()
    if (catalog.inTransaction) catalog.exec('rollback')
    throw error
  }
}

// A session the 35.4.0 index read whole, whose files are as long as it read them, has nothing the adapter would add.
function isCarried(history: History, session: string): boolean {
  const files = history.catalog.query<{ path: string; size: number }, [string]>('select path, size from carried where session = ?').all(session)
  return files.length > 0 && files.every(({ path, size }) => statSync(path, { throwIfNoEntry: false })?.size === size)
}

export function refreshSession(history: History, session: SessionId): boolean {
  if (isCarried(history, session)) return false
  return readOrForget(history, session, isIndexed(history, session) ? Date.now() + sweepStepMs : Number.POSITIVE_INFINITY).isChanged
}

export function indexSessions(history: History, sessions?: readonly SessionId[]): SessionId[] {
  if (sessions === undefined) {
    const changed: SessionId[] = []
    for (let step = sweepSessions(history, Number.POSITIVE_INFINITY); ; step = sweepSessions(history, Number.POSITIVE_INFINITY)) {
      changed.push(...step.changed)
      if (step.isDone) return [...new Set(changed)]
    }
  }
  const read = sessions.flatMap((session) => (readOrForget(history, session, isIndexed(history, session) ? Date.now() + sweepStepMs : Number.POSITIVE_INFINITY).isChanged ? [session] : []))
  return [...new Set([...read, ...checkForks(history)])]
}

type Sweep = { readonly queue: { readonly session: SessionId; readonly revision: string }[]; readonly changed: SessionId[] }

const sweeps = new WeakMap<History, Sweep>()

export function sweepSessions(history: History, budgetMs: number): { readonly changed: readonly SessionId[]; readonly isDone: boolean } {
  const deadline = Date.now() + budgetMs
  const sweep = sweeps.get(history) ?? startSweep(history)
  sweeps.set(history, sweep)
  for (let next = sweep.queue.shift(); next !== undefined; next = Date.now() < deadline ? sweep.queue.shift() : undefined) {
    const { isChanged, isDone } = readOrForget(history, next.session, deadline, next.revision)
    if (isChanged) sweep.changed.push(next.session)
    if (!isDone) sweep.queue.unshift(next)
  }
  if (sweep.queue.length > 0) return { changed: sweep.changed.splice(0), isDone: false }
  sweeps.delete(history)
  return { changed: [...sweep.changed, ...checkForks(history)], isDone: true }
}

// The week files an index of the 35.4.0 cmod holds move one by one, oldest first, so a recent week keeps the old rows of a rewritten session the longest, in a worker of their own that ends with the last, so no read and no sweep waits for one. A write into a week that has not moved moves it first. The index over the replies takes 10 s to build over a long index, so it is built after the last week, where the first list would wait for it.
export function moveWeeks(history: History): number {
  let count = 0
  for (const week of history.shards.weeks()) {
    if (history.shards.hasUnmoved([week])) count += 1
    history.shards.shard(week)
  }
  history.catalog.exec('create index if not exists replies_by_task on replies (session, task, at)')
  return count
}

export function listWords(history: History): number {
  const { catalog } = history
  const week = catalog.query<{ week: string }, []>('select week from unlisted order by week desc limit 1').get()?.week
  if (week === undefined) return 0
  const counted = new Map<string, number>()
  const shard = history.shards.existing(week)
  if (shard !== undefined) {
    for (const { term, doc } of shard.query<{ term: string; doc: number }, []>('select term, doc from temp.listed').iterate()) if (isListed(term)) counted.set(term, doc)
  }
  catalog
    .transaction(() => {
      addWords(catalog, 'words', counted)
      catalog.query('delete from unlisted where week = ?').run(week)
    })
    .immediate()
  return 1
}

// A session the 35.4.0 index read whole takes the revision the adapter lists while its files are as long as that index read them, and is read only once it changes.
function takeCarried(history: History, held: readonly { readonly native: string; readonly revision: string }[]): void {
  const { catalog } = history
  const waiting = new Set(catalog.query<{ session: string }, []>('select distinct c.session from carried c join sessions s on s.id = c.session where s.revision is null').all().map(({ session }) => session))
  catalog.transaction(() => {
    for (const { native, revision } of held) if (waiting.has(native) && isCarried(history, native)) catalog.query('update sessions set revision = ? where id = ?').run(revision, native)
  })()
}

// The adapter's list holds each session with a revision, so a sweep reads only a session whose revision changed or whose first read is not done.
function startSweep(history: History): Sweep {
  const held = history.source.sessions()
  takeCarried(history, held)
  const stored = new Map(history.catalog.query<{ id: string; revision: string | null; is_rebuilding: number }, []>('select id, revision, is_rebuilding from sessions').all().map((row) => [row.id, row]))
  const names = new Set<string>(held.map(({ native }) => native))
  const gone = [...stored.keys()].filter((id) => !names.has(id))
  for (const session of gone) removeSession(history, SessionId.parse(session))
  const queue = held.flatMap(({ native, revision }) => {
    const row = stored.get(native)
    return SessionId.is(native) && (row === undefined || row.revision !== revision || row.is_rebuilding === 1) ? [{ session: SessionId.parse(native), revision }] : []
  })
  return { queue, changed: gone.map((session) => SessionId.parse(session)) }
}

type ShardWrites = { shard(week: string): Database; forget(week: string, session: SessionId, where?: string): void; commit(): void; rollback(): void }

function shardWrites(history: History): ShardWrites {
  const open = new Set<Database>()
  const shard = (week: string) => {
    const db = history.shards.shard(week)
    if (!open.has(db)) {
      db.exec('begin immediate')
      open.add(db)
    }
    return db
  }
  return {
    shard,
    forget(week, session, where = '1') {
      const db = history.shards.existing(week)
      if (db === undefined) return
      shard(week)
      const matching = `select m.row from messages m where m.session = (select id from names where name = ?) and ${where}`
      db.query(`delete from message_text where rowid in (${matching})`).run(session)
      db.query(`delete from messages where row in (${matching})`).run(session)
    },
    commit() {
      for (const db of open) {
        db.exec('commit')
        boundWal(db)
      }
      open.clear()
    },
    rollback() {
      for (const db of open) {
        if (db.inTransaction) db.exec('rollback')
        forgetNames(db)
      }
      open.clear()
    },
  }
}

function sessionWeeks(catalog: Database, session: SessionId): string[] {
  return catalog.query<{ week: string }, [string]>('select week from session_weeks where session = ? order by week').all(session).map((row) => row.week)
}

function textColumnOf(type: SessionMessage['type']): string {
  if (type === Prompt || type === Reply) return 'said'
  if (type === Note) return 'note'
  return type === ToolCall ? 'call' : 'other'
}

const keptRepositories = new Map<string, Repository>()

export function setRepository(history: History, session: SessionId, found: Repository): void {
  keptRepositories.set(session, found)
  history.catalog.query('update sessions set repository = ?, repository_url = ?, repository_root = ? where id = ?').run(found.repository, found.repositoryUrl, found.root ?? null, session)
}

export function forgetRepository(history: History, session: SessionId): void {
  keptRepositories.delete(session)
  history.catalog.query('update sessions set repository = null, repository_url = null, repository_root = null where id = ?').run(session)
}

export function seedRepositories(history: History, kept: readonly (Repository & { readonly session: string })[]): void {
  history.catalog.transaction(() => {
    for (const { session, ...found } of kept) setRepository(history, SessionId.parse(session), found)
  })()
}

export function repositoryAt(history: History, folder: string): Repository | null {
  const row = history.catalog.query<{ repository: string; repository_url: string; repository_root: string | null }, [string]>('select repository, repository_url, repository_root from sessions where cwd = ? and repository is not null and repository_url is not null order by last_at desc limit 1').get(folder)
  return row === null ? null : { repository: row.repository, repositoryUrl: row.repository_url, ...(row.repository_root === null ? {} : { root: row.repository_root }) }
}

export function metadataParents(history: History): (readonly [SessionId, SessionId])[] {
  return history.catalog
    .query<{ id: string; parent: unknown }, []>("select id, json_extract(metadata, '$.parent') as parent from sessions where metadata is not null")
    .all()
    .flatMap(({ id, parent }) => (SessionId.is(parent) ? [[SessionId.parse(id), parent] as const] : []))
}

export function unrootedSessions(history: History): SessionId[] {
  return history.catalog.query<{ id: string }, []>('select id from sessions where repository is not null and repository_root is null').all().map(({ id }) => SessionId.parse(id))
}

export function placeOf(history: History, session: SessionId): { readonly folder: string; readonly kept: Repository | undefined } | null {
  const row = history.catalog.query<{ folder: string; repository: string | null; repository_url: string | null; repository_root: string | null }, [string]>("select coalesce(nullif(cwd, ''), project) as folder, repository, repository_url, repository_root from sessions where id = ?").get(session)
  if (row === null) return null
  return { folder: row.folder, kept: row.repository === null || row.repository_url === null ? undefined : { repository: row.repository, repositoryUrl: row.repository_url, ...(row.repository_root === null ? {} : { root: row.repository_root }) } }
}

function scopeRepository(history: History, scope: Scope): string {
  return scope.repository ?? repositoryAt(history, scope.project)?.repository ?? ''
}

export function repositories(history: History): string[] {
  return history.catalog
    .query<{ repository: string }, []>('select distinct repository from sessions where repository is not null order by repository')
    .all()
    .map((row) => row.repository)
}

export function checkoutsOf(history: History, repository: string): string[] {
  return history.catalog
    .query<{ cwd: string }, [string]>("select distinct cwd from sessions where repository = ? and cwd != '' order by cwd")
    .all(repository)
    .map((row) => row.cwd)
}

export function removeSession(history: History, session: SessionId): void {
  const writes = shardWrites(history)
  history.catalog.exec('begin immediate')
  try {
    forgetSession(history, session, writes)
    history.catalog.query('delete from sessions where id = ?').run(session)
    writes.commit()
    history.catalog.exec('commit')
  } catch (error) {
    writes.rollback()
    if (history.catalog.inTransaction) history.catalog.exec('rollback')
    throw error
  }
}

// What a session's rows say is read again from the adapter's start of it, and its list and search entries wait for that.
function forgetSession(history: History, session: SessionId, writes: ShardWrites): void {
  const { catalog } = history
  for (const week of sessionWeeks(catalog, session)) writes.forget(week, session)
  for (const table of ['turns', 'contexts', 'tasks', 'replies', 'session_weeks', 'carried']) catalog.query(`delete from ${table} where session = ?`).run(session)
  catalog.query('update sessions set cursor = null, revision = null, seq = 0, built = 0, is_rebuilding = 1 where id = ?').run(session)
}

function checkForks(history: History): SessionId[] {
  const { catalog } = history
  const unchecked = catalog.query<{ id: string; started_at: string }, []>('select id, started_at from sessions s where is_fork_checked = 0 and is_rebuilding = 0 and exists (select 1 from session_weeks where session = s.id)').all()
  return unchecked.flatMap((session) => {
    const id = SessionId.parse(session.id)
    const parent = parentOf(history, id, session.started_at)
    catalog.query('update sessions set forked_from = coalesce(forked_from, ?), is_fork_checked = 1 where id = ?').run(parent ?? null, id)
    return parent === undefined ? [] : [id]
  })
}

export function indexedProjects(history: History): string[] {
  const asked = history.catalog.query<{ project: string }, []>("select distinct project from sessions where project != '' order by project")
  try {
    return asked.all().map(({ project }) => project)
  } finally {
    asked.finalize()
  }
}

type SessionRow = { id: string; project: string; cwd: string; model: string; title: string; color: string | null; agent_type: string | null; effort: string | null; started_at: string; last_at: string; forked_from: string | null; metadata: string | null; repository: string | null; repository_url: string | null; repository_root: string | null }

const sessionColumns = 'id, project, cwd, model, title, color, agent_type, effort, started_at, last_at, forked_from, metadata, repository, repository_url, repository_root'

function metadataOfRow(metadata: string | null): SessionMetadata {
  return (metadata === null ? undefined : sessionMetadataFrom(JSON.parse(metadata))) ?? metadataOf({})
}

function sessionsHolding(db: Database, wanted: Metadata): string[] {
  return db
    .query<{ id: string; metadata: string | null }, []>('select id, metadata from sessions where metadata is not null')
    .all()
    .filter((row) => holdsMetadata(metadataOfRow(row.metadata).metadata, wanted))
    .map((row) => row.id)
}

function sessionDataOf(row: SessionRow, running: ReadonlySet<string>, answered: Answered | undefined): ListedSession {
  const { harness, forkedFrom, isHeadless, metadata, settings } = metadataOfRow(row.metadata)
  return { id: SessionId.parse(row.id), title: row.title, ...(row.color === null ? {} : { color: row.color }), project: row.project, cwd: row.cwd || row.project, model: row.model, harness, isHeadless, metadata, ...(settings === undefined ? {} : { settings }), ...(row.effort !== null ? { effort: row.effort } : typeof settings?.['effort'] === 'string' ? { effort: settings['effort'] } : {}), startedAt: row.started_at, lastAt: row.last_at, ...(row.forked_from !== null ? { forkedFrom: SessionId.parse(row.forked_from) } : forkedFrom === undefined ? {} : { forkedFrom }), ...(row.agent_type === null ? {} : { agentType: row.agent_type }), isRunning: running.has(row.id), ...(row.repository === null ? {} : { repository: row.repository }), ...(row.repository_url === null ? {} : { repositoryUrl: row.repository_url }), ...(row.repository_root === null ? {} : { root: row.repository_root }), ...answered }
}

export function listSessions(history: History, scope: Scope): ListedSession[] {
  const { catalog } = history
  const folders = scope.everyProject ? [] : [scope.project, scopeRepository(history, scope)]
  const held = scope.held ?? []
  const unheld = new Set((scope.harnessRunning ?? []).filter((session) => !held.includes(session)))
  const running = new Set([...unheld, ...held])
  const inFolder = scope.everyProject ? '' : '(project = ? or repository = ?) and'
  const wanted = scope.metadata ?? {}
  const ids = scope.running === true ? [...running] : []
  const onlyRunning = scope.running === true ? `id in (${foldersMarks(ids.length)}) and` : ''
  const rows = catalog
    .query<SessionRow, string[]>(`select ${sessionColumns} from sessions where ${inFolder} ${onlyRunning} last_at >= ? and (is_prompted = 1 or title != '' or id in (select value from json_each(?))) order by last_at desc`)
    .all(...folders, ...ids, scope.since ?? '', JSON.stringify(scope.parented ?? []))
    .filter((row) => Object.keys(wanted).length === 0 || holdsMetadata(metadataOfRow(row.metadata).metadata, wanted))
  const lastTurns = answeredTurnsOf(history, rows.flatMap((row) => (unheld.has(row.id) ? [row.id] : [])))
  return rows.map((row) => sessionDataOf(row, running, lastTurns.get(SessionId.parse(row.id))))
}

export function getSession(history: History, request: { readonly session: SessionId; readonly held: readonly string[]; readonly harnessRunning?: readonly string[] }): ListedSession | undefined {
  const unheld = new Set((request.harnessRunning ?? []).filter((session) => !request.held.includes(session)))
  const running = new Set([...unheld, ...request.held])
  const row = history.catalog.query<SessionRow, [string]>(`select ${sessionColumns} from sessions where id = ?`).get(request.session)
  return row === null ? undefined : sessionDataOf(row, running, answeredTurnsOf(history, unheld.has(row.id) ? [row.id] : []).get(SessionId.parse(row.id)))
}

function answeredTurnsOf(history: History, sessions: readonly string[]): ReadonlyMap<SessionId, Answered> {
  if (sessions.length === 0) return new Map()
  const newest = history.catalog.query<{ prompt: string; closed_at: string | null }, [string]>("select prompt, closed_at from turns where session = ? and task = '' order by opened_at desc, rowid desc limit 1")
  const turns = sessions.flatMap((session) => {
    const turn = newest.get(session)
    return turn === null || turn.closed_at === null ? [] : [{ session, prompt: turn.prompt, closed_at: turn.closed_at }]
  })
  const places = turns.flatMap((turn) => placesOf(history, SessionId.parse(turn.session), '', `and ${named('turn', '$turn')} and ${named('type', '$type')}`, { $turn: turn.prompt, $type: Reply }, { last: 1, isKeyed: true }))
  const placeOfReply = new Map(places.map((place) => [place.session, place]))
  return new Map(
    turns.map((turn) => {
      const replyAt = placeOfReply.get(turn.session)
      return [SessionId.parse(turn.session), { lastTurn: { reason: 'answered', at: turn.closed_at }, ...(replyAt === undefined ? {} : { replyAt }) }]
    }),
  )
}

function parentOf(history: History, session: SessionId, startedAt: string): string | undefined {
  const earlier = history.catalog
    .query<{ id: string; started_at: string }, [string, string]>(
      `with recursive copies(id) as (select id from sessions where forked_from = ?1 union select s.id from sessions s join copies c on s.forked_from = c.id)
       select id, started_at from sessions where id != ?1 and started_at != '' and started_at < ?2 and id not in (select id from copies)`,
    )
    .all(session, startedAt)
  if (earlier.length === 0) return undefined
  const startOf = new Map(earlier.map((row) => [row.id, row.started_at]))
  for (const week of sessionWeeks(history.catalog, session).toReversed()) {
    const found = history.shards
      .existing(week)
      ?.query<{ session: string; seq: number }, [Record<string, string>]>(
        `select o.name as session, own.seq from messages own
         join messages other on other.id = own.id and other.session != own.session and other.task = 0
         join names o on o.id = other.session
         where own.session = (select id from names where name = $session) and own.task = 0 and o.name in (select value from json_each($earlier))
         order by own.seq desc limit 64`,
      )
      .all({ $session: session, $earlier: JSON.stringify([...startOf.keys()]) })
    const [last] = found ?? []
    if (last === undefined) continue
    return (found ?? []).filter((each) => each.seq === last.seq).toSorted((first, second) => (startOf.get(first.session) ?? '').localeCompare(startOf.get(second.session) ?? ''))[0]?.session
  }
  return undefined
}

const placeColumns = 'm.row, m.id, s.name as session, t.name as task, m.context, u.name as turn, a.name as agent_type, m.seq, m.place'

const placeNames = 'join names s on s.id = m.session join names t on t.id = m.task left join names u on u.id = m.turn left join names a on a.id = m.agent_type'

function named(column: string, param: string, isIndexed = true): string {
  return `${isIndexed ? '' : '+'}m.${column} = (select id from names where name = ${param})`
}

type Params = Readonly<Record<string, string | number>>

type Take = { readonly first?: number; readonly last?: number; readonly isKeyed?: boolean }

function placesOf(history: History, session: SessionId, task: string, where: string, params: Params, take: Take = {}): Place[] {
  const isOrdered = take.isKeyed !== true
  const order = take.last === undefined ? 'asc' : 'desc'
  const limit = take.first ?? take.last
  const found = sessionWeeks(history.catalog, session).flatMap((week) => {
    const shard = history.shards.existing(week)
    // A week of version 1 reads through a view, which orders by its index only when asked in the order of its columns.
    const isViewed = history.shards.isViewed(week)
    const by = isViewed ? `m."offset" ${order}, m.part ${order}` : `m.seq ${order}`
    return (
      shard
        ?.query<Omit<Place, 'week'>, [Params]>(`select ${placeColumns}${isViewed ? ', m.source' : ''} from messages m ${placeNames} where ${named('session', '$session', isOrdered)} and ${named('task', '$task', isOrdered)} ${where} order by ${by}${limit === undefined ? '' : ` limit ${limit}`}`)
        .all({ ...params, $session: session, $task: task }) ?? []
    ).map((place) => ({ ...place, week }))
  })
  const sorted = found.toSorted((first, second) => first.seq - second.seq)
  if (take.first !== undefined) return sorted.slice(0, take.first)
  return take.last === undefined ? sorted : sorted.slice(-take.last)
}

export type MessagesRequest = { readonly session: SessionId; readonly task?: SubagentId; readonly turn?: string; readonly after?: string; readonly limit?: number; readonly last?: number; readonly around?: string; readonly surrounding?: number }

export function readMessages(history: History, request: MessagesRequest): SessionMessage[] {
  if (request.around !== undefined) return messagesAround(history, request, request.around)
  const task = request.task ?? ''
  const after = request.after === undefined ? undefined : placesOf(history, request.session, task, 'and m.id = $after', { $after: request.after }, { first: 1, isKeyed: true })[0]
  if (request.after !== undefined && after === undefined) {
    if (request.limit === undefined) return []
    throw new Error(new StaleIndex({ [request.session]: [task] }).message)
  }
  const inTurn = request.turn === undefined ? '' : `and ${named('turn', '$turn')}`
  const past = after === undefined ? '' : 'and m.seq > $seq'
  const params = { ...(request.turn === undefined ? {} : { $turn: request.turn }), ...(after === undefined ? {} : { $seq: after.seq }) }
  return messagesAt(history, placesOf(history, request.session, task, `${inTurn} ${past}`, params, { ...(request.limit === undefined ? {} : { first: request.limit }), ...(request.last === undefined ? {} : { last: request.last }), isKeyed: request.turn !== undefined }))
}

function messagesAround(history: History, request: MessagesRequest, around: string): SessionMessage[] {
  const task = request.task ?? ''
  const [center] = placesOf(history, request.session, task, 'and m.id = $around', { $around: around }, { first: 1, isKeyed: true })
  if (center === undefined) throw new Error(`session ${request.session} has no message ${around}${task === '' ? '' : ` in task ${task}`}. read messages lists each message's id.`)
  const reach = request.surrounding ?? 3
  const at = { $seq: center.seq }
  return messagesAt(history, [...placesOf(history, request.session, task, 'and m.seq <= $seq', at, { last: reach + 1 }), ...placesOf(history, request.session, task, 'and m.seq > $seq', at, { first: reach })])
}

export function readTurns(history: History, request: { readonly session: SessionId; readonly task?: SubagentId; readonly context?: number; readonly last?: number }): TurnData[] {
  const inContext = request.context === undefined ? '' : 'and context = ?3'
  const rows = history.catalog
    .query<{ prompt: string; context: number; opened_at: string; closed_at: string | null; device: string | null }, (string | number)[]>(`select prompt, context, opened_at, closed_at, device from turns where session = ?1 and task = ?2 ${inContext} order by opened_at`)
    .all(request.session, request.task ?? '', ...(request.context === undefined ? [] : [request.context]))
  const kept = request.last === undefined ? rows : rows.slice(-request.last)
  const prompts = messagesAt(history, placesOf(history, request.session, request.task ?? '', 'and m.id in (select value from json_each($ids))', { $ids: JSON.stringify(kept.map((turn) => turn.prompt)) }, { isKeyed: true }))
  const byId = new Map(prompts.map((message) => [message.id, message]))
  return kept.flatMap((turn) => {
    const prompt = byId.get(MessageId.parse(turn.prompt))
    return prompt?.type === Prompt ? [{ prompt, context: turn.context, openedAt: turn.opened_at, ...(turn.closed_at === null ? {} : { closedAt: turn.closed_at }), ...(turn.device === null ? {} : { device: storedDevice(turn.device) }) }] : []
  })
}

export type ReplyUsage = Pick<Request, 'model' | 'input' | 'output' | 'cacheRead' | 'cacheCreation'> & { readonly id: string; readonly session: string; readonly task: string; readonly at: string; readonly cacheCreationHour: number; readonly isFast: number }

export function readReplies(history: History, { since, until, device, limit = -1 }: { readonly since: string; readonly until: string; readonly device: string; readonly limit?: number }): ReplyUsage[] {
  return history.catalog.query<ReplyUsage, [string, string, string, number]>('select id, session, task, at, model, input, output, cacheRead, cacheCreation, cacheCreationHour, isFast from replies where at >= ? and at < ? and (device is null or device = ?) order by at limit ?').all(since, until, device, limit)
}

export type Opening = { readonly at: string; readonly prompts: readonly { readonly prompt: Prompt; readonly isFirst: boolean }[] }

type OpeningPlace = Place & { readonly type: string; readonly at: number }

export function readOpenings(history: History, request: { readonly session: SessionId; readonly since: string; readonly until?: string }): Opening[] {
  const { session, since, until } = request
  const first = history.catalog.query<{ prompt: string }, [string]>("select prompt from turns where session = ? and task = '' order by opened_at limit 1").get(session)?.prompt
  const before = history.catalog.query<{ prompt: string }, [string, string]>("select prompt from turns where session = ? and task = '' and opened_at <= ? order by opened_at desc limit 1").get(session, since)?.prompt
  const from = before === undefined ? undefined : placesOf(history, session, '', 'and m.id = $prompt', { $prompt: before }, { isKeyed: true })[0]
  const rows = sessionWeeks(history.catalog, session)
    .flatMap((week) =>
      (
        history.shards
          .existing(week)
          ?.query<Omit<OpeningPlace, 'week'>, [Params]>(`select ${placeColumns}, k.name as type, m.at from messages m ${placeNames} join names k on k.id = +m.type where ${named('session', '$session')} and m.task = 0 and m.seq >= $from and m.at <= $until and k.name in ('${Prompt}', '${Note}', '${Reply}', '${ToolCall}') order by m.seq`)
          .all({ $session: session, $from: from?.seq ?? 0, $until: until === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(until) }) ?? []
      ).map((row) => ({ ...row, week })),
    )
    .toSorted((one, other) => one.seq - other.seq)
  const isOpener = (row: OpeningPlace) => (row.type === Prompt ? row.turn === row.id : row.type === Note && row.turn === null)
  const messages = new Map(messagesAt(history, rows.filter(isOpener)).map((message) => [message.id as string, message]))
  const openings: { at: string; seq: number; prompts: { prompt: Prompt; isFirst: boolean }[]; isAnswered: boolean }[] = []
  const promptsOf = (row: OpeningPlace): Opening['prompts'] | undefined => {
    const message = isOpener(row) ? messages.get(row.id) : undefined
    if (message?.type === Prompt) return [{ prompt: message, isFirst: message.id === first }]
    if (message?.type !== Note || message.from.type !== Subagent || message.from.openedBy === undefined) return undefined
    const call = callBefore(history, session, row, message.from.openedBy)
    if (call === undefined) return []
    const opened = openings.findLast(({ seq }) => seq <= call.seq)
    return opened?.prompts ?? readOpenings(history, { session, since: call.at, until: call.at }).at(-1)?.prompts ?? []
  }
  for (const row of rows) {
    const last = openings.at(-1)
    const prompts = promptsOf(row)
    if (prompts === undefined) {
      if (last !== undefined && row.type !== Note) last.isAnswered = true
    } else if (last === undefined || last.isAnswered) openings.push({ at: new Date(row.at).toISOString(), seq: row.seq, prompts: [...prompts], isAnswered: false })
    else last.prompts.push(...prompts)
  }
  return openings.map(({ at, prompts }) => ({ at, prompts }))
}

function callBefore(history: History, session: SessionId, report: OpeningPlace, callId: string): { readonly seq: number; readonly at: string } | undefined {
  let before = report
  for (let last = callSearchRows; ; last *= 4) {
    const calls = placesOf(history, session, '', `and m.seq < $seq and ${named('type', '$type', false)}`, { $seq: before.seq, $type: ToolCall }, { last })
    const read = history.source.messages(session, calls.map((call) => call.place))
    for (let index = calls.length - 1; index >= 0; index -= 1) {
      const call = read[index]
      const place = calls[index]
      if (place !== undefined && call?.type === ToolCall && call.callId === callId) return { seq: place.seq, at: call.at }
    }
    const [earliest] = calls
    if (earliest === undefined) return undefined
    before = { ...report, seq: earliest.seq }
  }
}

export function readContexts(history: History, request: { readonly session: SessionId; readonly task?: SubagentId }): ContextData[] {
  const db = history.catalog
  const contexts = db
    .query<{ number: number; opened_at: string; closed_at: string | null }, [string, string]>('select number, opened_at, closed_at from contexts where session = ? and task = ? order by number')
    .all(request.session, request.task ?? '')
    .map((row): ContextData => ({ number: row.number, openedAt: row.opened_at, ...(row.closed_at === null ? {} : { closedAt: row.closed_at }), ...(request.task === undefined ? {} : { task: request.task }) }))
  if (request.task === undefined) return contexts
  const task = db.query<{ context: number; opened_at: string; closed_at: string | null }, [string, string]>('select context, opened_at, closed_at from tasks where session = ? and id = ?').get(request.session, request.task)
  if (task === null) throw new Error(`Session ${request.session} has no task ${request.task}.`)
  const first: ContextData = { number: task.context, openedAt: task.opened_at, task: request.task }
  const all = contexts.some((context) => context.number === task.context) ? contexts : [first, ...contexts]
  const last = all.at(-1)
  return task.closed_at === null || last === undefined || last.closedAt !== undefined ? all : [...all.slice(0, -1), { ...last, closedAt: task.closed_at }]
}

export function readTasks(history: History, request: { readonly session: SessionId; readonly task?: SubagentId; readonly isNested?: boolean }): TaskData[] {
  const under = request.isNested === true ? '' : 'and parent is ?2'
  return history.catalog
    .query<{ id: string; title: string; agent_type: string | null; forked_from: string | null; model: string | null; opened_by: string; opened_at: string; closed_at: string | null; status: string | null; parent: string | null }, (string | null)[]>(
      `select id, title, agent_type, forked_from, model, opened_by, opened_at, closed_at, status, parent from tasks where session = ?1 ${under} order by opened_at`,
    )
    .all(request.session, ...(request.isNested === true ? [] : [request.task ?? null]))
    .map((row) => ({
      id: SubagentId.parse(row.id),
      title: row.title,
      ...(row.agent_type === null ? {} : { agentType: row.agent_type }),
      ...(row.forked_from === null ? {} : { forkedFrom: SessionId.parse(row.forked_from) }),
      ...(row.model === null ? {} : { model: row.model }),
      openedBy: row.opened_by,
      openedAt: row.opened_at,
      ...(row.closed_at === null ? {} : { closedAt: row.closed_at }),
      ...(row.status === null ? {} : { status: row.status as SubagentStatus }),
      ...(row.parent === null ? {} : { parent: SubagentId.parse(row.parent) }),
    }))
}

export function taskOf(options: Readonly<Record<string, unknown>>): { readonly task?: SubagentId } {
  return options['task'] === undefined ? {} : { task: SubagentId.parse(options['task']) }
}

export function text(key: string, options: Readonly<Record<string, unknown>>): Readonly<Record<string, string>> {
  return typeof options[key] === 'string' ? { [key]: options[key] } : {}
}

export function count(key: string, options: Readonly<Record<string, unknown>>): Readonly<Record<string, number>> {
  return typeof options[key] === 'number' ? { [key]: options[key] } : {}
}

export function readGoal(history: History, request: { readonly session: SessionId; readonly task?: SubagentId }): GoalData {
  if (request.task === undefined) return { text: savedGoal(request.session) ?? history.catalog.query<{ goal: string | null }, [string]>('select goal from sessions where id = ?').get(request.session)?.goal ?? '' }
  const saved = savedGoal(request.task)
  if (saved !== undefined) return { text: saved }
  const [first] = readTurns(history, request)
  return { text: first?.prompt.text ?? '' }
}

// The newest request of the session's main conversation, or of the subagent's, or of the session a subagent is.
export function readUsage(history: History, request: { readonly session: SessionId; readonly task?: SubagentId }): Usage {
  const newest = history.catalog.query<{ model: string; tokens: number }, [string, string]>('select model, input + cacheCreation + cacheRead + output as tokens from replies where session = ? and task = ? order by at desc limit 1')
  const found = newest.get(request.session, request.task ?? '') ?? (request.task === undefined ? null : newest.get(request.task, ''))
  if (found !== null) return { model: found.model, contextWindow: { tokenCount: found.tokens } }
  const isTask = request.task === undefined || history.catalog.query<{ id: string }, [string, string]>('select id from tasks where session = ? and id = ?').get(request.session, request.task) !== null || history.catalog.query<{ id: string }, [string]>('select id from sessions where id = ?').get(request.task) !== null
  if (!isTask) throw new Error(`Session ${request.session} has no task ${request.task ?? ''}.`)
  return { model: '', contextWindow: {} }
}

function storedDevice(text: string): Device {
  const device = JSON.parse(text) as Device
  return { ...device, id: DeviceId.parse(device.id) }
}

function savedGoal(owner: SubagentId): string | undefined {
  const path = join(dataFolder(storeFolder(process.env), 'cmod'), 'goals', `${owner}.txt`)
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined
}

export type RecordScope = { readonly session?: SessionId; readonly task?: SubagentId; readonly turn?: MessageId; readonly context?: number; readonly isAgent?: boolean }

type Filter = { readonly sql: string; readonly params: Readonly<Record<string, string | number>> }

function recordFilter(history: History, record: RecordScope): Filter {
  const tasks = record.task === undefined || record.isAgent === true ? undefined : taskTree(history.catalog, record.session ?? noSession, record.task)
  const parts: Filter[] = [
    record.session === undefined ? undefined : { sql: `and ${named('session', '$session')}`, params: { $session: record.session } },
    record.isAgent === true ? { sql: `and ${named('task', '$task')}`, params: { $task: record.task ?? '' } } : tasks === undefined ? undefined : { sql: 'and m.task in (select id from names where name in (select value from json_each($tasks)))', params: { $tasks: JSON.stringify(tasks) } },
    record.turn === undefined ? undefined : { sql: `and ${named('turn', '$turn')}`, params: { $turn: record.turn } },
    record.context === undefined ? undefined : { sql: `and m.context = $context and ${named('task', '$contextTask')}`, params: { $context: record.context, $contextTask: record.task ?? '' } },
  ].filter((part) => part !== undefined)
  return { sql: parts.map((part) => part.sql).join(' '), params: Object.assign({}, ...parts.map((part) => part.params)) }
}

function taskTree(catalog: Database, session: SessionId, task: string): string[] {
  return catalog
    .query<{ id: string }, [string, string]>('with recursive tree(id) as (select ?1 union select tasks.id from tasks join tree on tasks.parent = tree.id where tasks.session = ?2) select id from tree')
    .all(task, session)
    .map((row) => row.id)
}

type SearchScope = Scope & { readonly limit?: number; readonly before?: { readonly session: SessionId; readonly id: MessageId }; readonly record?: RecordScope }

export type SearchQuery = { readonly all: string; readonly any?: string; readonly rankBy?: string; readonly words: readonly string[]; readonly near: readonly string[] }

const operators: readonly string[] = ['AND', 'OR', 'NOT', '(', ')']

function joined(pieces: readonly string[]): string {
  const runs: string[][] = [[]]
  for (const piece of pieces) {
    if (operators.includes(piece)) runs.push([piece], [])
    else runs.at(-1)!.push(piece)
  }
  return runs.flatMap((run) => (run.length === 0 ? [] : [run.length === 1 ? run[0]! : `(${run.join(' AND ')})`])).join(' ')
}

// SQLite joins every word that starts with a beginning before it gives the first match, so a search asks for the words themselves, and ranks them by the whole words beside them.
export function searchQuery(text: string, nearOf: (word: string, isPrefix: boolean) => readonly string[] = () => [], wordsOf: (beginning: string) => readonly string[] | undefined = () => undefined): SearchQuery {
  const pieces = text.match(/-?"[^"]*"?|[()]|[^\s()"]+/g) ?? []
  const kept: string[] = []
  const left: string[] = []
  const words: string[] = []
  const near: string[] = []
  const whole: string[] = []
  let isPlain = true
  let isListing = false
  for (const piece of pieces) {
    if (operators.includes(piece)) {
      kept.push(piece)
      isPlain = false
      continue
    }
    const isLeft = piece.length > 1 && piece.startsWith('-')
    const body = isLeft ? piece.slice(1) : piece
    const isPrefix = !body.startsWith('"') && body.endsWith('*')
    const term = body.replace(/^"|"$/g, '').replace(/\*$/, '')
    if (!/[\p{L}\p{N}]/u.test(term)) continue
    const starting = isPrefix ? wordsOf(term) : undefined
    const phrase = starting === undefined ? `"${term}"${isPrefix ? '*' : ''}` : starting.length === 0 ? `"${term}"` : `(${starting.map((word) => `"${word}"`).join(' OR ')})`
    isListing ||= starting !== undefined
    if (isLeft) {
      left.push(`NOT ${phrase}`)
      isPlain = false
    } else {
      const nearby = body.startsWith('"') ? [] : nearOf(term, isPrefix)
      near.push(...nearby)
      const group = nearby.length === 0 ? phrase : `(${[phrase, ...nearby.map((word) => `"${word}"`)].join(' OR ')})`
      kept.push(group)
      if (!isPrefix) whole.push(group)
      words.push(term)
    }
  }
  if (words.length === 0) throw new Error('cmod sessions search takes at least one word to find. Words are ANDed, and OR, NOT, -word, "a phrase", prefix*, and parentheses work.')
  const all = [...(near.length === 0 && !isListing ? kept : [joined(kept)]), ...left].join(' ')
  const isRankedByWhole = isPlain && whole.length > 0 && whole.length < kept.length
  return { all, ...(isPlain && kept.length > 1 ? { any: kept.join(' OR ') } : {}), ...(isRankedByWhole ? { rankBy: joined(whole) } : {}), words, near }
}

type Ranked = Place & { readonly score: number; readonly at: number }

const textColumns = ['said', 'note', 'call', 'other']

export function searchMessages(history: History, text: string, scope: SearchScope, newestFrom = newestFirstFrom): Searched[] {
  const query = searchQuery(text)
  const { catalog } = history
  const listedIn = new Map<Database, Map<string, readonly string[]>>()
  const startingIn = (shard: Database) => (beginning: string) => {
    const [token, ...others] = tokensOf(beginning)
    if (token === undefined || others.length > 0) return undefined
    const found = listedIn.get(shard) ?? new Map<string, readonly string[]>()
    listedIn.set(shard, found)
    const words = found.get(token) ?? shard.query<{ term: string }, [string, string]>('select term from temp.listed where term >= ? and term < ?').all(token, `${token}\u{10FFFF}`).map(({ term }) => term)
    found.set(token, words)
    return words
  }
  const session = scope.record?.session
  const record = recordFilter(history, scope.record ?? {})
  const sessionSets = [
    scope.everyProject || session !== undefined ? undefined : catalog.query<{ id: string }, [string, string]>('select id from sessions where project = ? or repository = ?').all(scope.project, scopeRepository(history, scope)).map((row) => row.id),
    scope.running === true ? [...(scope.harnessRunning ?? [])] : undefined,
    Object.keys(scope.metadata ?? {}).length === 0 ? undefined : sessionsHolding(catalog, scope.metadata ?? {}),
  ].filter((each) => each !== undefined)
  const allowed = sessionSets.reduce<string[] | undefined>((kept, each) => (kept === undefined ? each : kept.filter((id) => each.includes(id))), undefined)
  const inSessions: Filter = allowed === undefined ? { sql: '', params: {} } : { sql: 'and m.session in (select id from names where name in (select value from json_each($allowed)))', params: { $allowed: JSON.stringify(allowed) } }
  const sinceMs = scope.since === undefined || scope.since === '' ? 0 : Date.parse(scope.since)
  const filters = [inSessions.sql, record.sql, sinceMs > 0 ? 'and m.at >= $since' : ''].join(' ').trim()
  const params = { ...inSessions.params, ...record.params, $since: sinceMs }
  const matching = <Row>(shard: Database, sql: string, match: string, more: Params = {}) => {
    try {
      return shard.query<Row, [Params]>(sql).all({ ...params, ...more, $match: match })
    } catch (error) {
      if (error instanceof SQLiteError && /fts5/i.test(error.message)) throw new Error(`cmod sessions search could not read ${JSON.stringify(text)}: ${error.message}. Words are ANDed, and OR, NOT, -word, "a phrase", prefix*, and parentheses work.`)
      throw error
    }
  }
  const matches = `from message_text f cross join messages m on m.row = f.rowid where message_text match $match and f.rank match '${textRank}'`
  const weeks = (session === undefined ? history.shards.weeks() : sessionWeeks(catalog, session)).filter((week) => weekEndMs(week) > sinceMs)
  const shards = weeks.flatMap((week) => {
    const shard = history.shards.existing(week)
    return shard === undefined ? [] : [{ week, shard }]
  })
  const newestShards = shards.toReversed()
  type Step = { readonly match: (shard: Database) => string; readonly rank: string; readonly rankBy?: string | undefined }
  const counted = (match: Step['match'], most: number, from: string) => {
    let found = 0
    for (const { shard } of newestShards) {
      if (found >= most) break
      found += matching<{ found: number }>(shard, `select count(*) as found from (select 1 ${from} limit $most)`, match(shard), { $most: most - found })[0]?.found ?? 0
    }
    return found
  }
  const listedQuery = (shard: Database) => searchQuery(text, undefined, startingIn(shard))
  const asTyped: Step = { match: (shard) => listedQuery(shard).all, rank: query.all, rankBy: query.rankBy }
  const isFallback = query.any !== undefined && counted(asTyped.match, fallbackHits, `${matches} ${filters}`) < fallbackHits
  const before = scope.before
  const cursorIn = ({ match, rank, rankBy }: Step) => {
    if (before === undefined) return undefined
    const sent = `${named('session', '$cursorSession')} and m.id = $cursorId`
    const more = { $cursorSession: before.session, $cursorId: before.id }
    return shards.flatMap(({ week, shard }) => {
      const [held] = matching<{ row: number; at: number; type: string }>(shard, `select m.at, m.row, (select name from names where id = m.type) as type from messages m cross join message_text f on f.rowid = m.row where message_text match $match and ${sent} limit 1`, match(shard), more)
      if (held === undefined) return []
      const [ranked] = matching<{ score: number }>(shard, `select f.rank as score from message_text f where message_text match $match and f.rank match '${textRank}' and f.rowid = $held`, rankBy ?? rank, { $held: held.row })
      return [{ ...held, score: ranked?.score ?? 0, week }]
    })[0]
  }
  const newest = (match: Step['match'], cursor: ReturnType<typeof cursorIn>, limit: number) => {
    const found: Place[] = []
    const cursorColumn = cursor === undefined ? 0 : textColumns.indexOf(textColumnOf(cursor.type as SessionMessage['type']))
    for (const [index, column] of textColumns.entries()) {
      if (index < cursorColumn) continue
      for (const { week, shard } of newestShards) {
        const last = index === cursorColumn ? cursor : undefined
        if (found.length === limit || (last !== undefined && week > last.week)) continue
        const after = week === last?.week ? 'and f.rowid < $row' : ''
        const latest = `select m.row ${matches} ${filters} ${after} order by f.rowid desc limit $limit`
        const places = matching<Omit<Place, 'week'>>(shard, `select ${placeColumns} from (${latest}) f join messages m on m.row = f.row ${placeNames} order by m.row desc`, `{${column}} : (${match(shard)})`, { $limit: limit - found.length, ...(last === undefined ? {} : { $row: last.row }) })
        found.push(...places.map((place) => ({ ...place, week })))
      }
    }
    return found
  }
  const best = ({ match, rank, rankBy }: Step, cursor: ReturnType<typeof cursorIn>, limit: number) => {
    const found = shards.flatMap(({ week, shard }) => {
      const rows = rankBy === undefined ? undefined : matching<{ row: number }>(shard, 'select rowid as row from message_text where message_text match $match', match(shard)).map(({ row }) => row)
      if (rows?.length === 0) return []
      const tie = cursor === undefined ? '' : week < cursor.week ? '1' : week > cursor.week ? '0' : 'm.row < $row'
      const after = cursor === undefined ? '' : `and (f.rank > $score or (f.rank = $score and (m.at < $at or (m.at = $at and ${tie}))))`
      const more = { $limit: limit, ...(cursor === undefined ? {} : { $score: cursor.score, $at: cursor.at, $row: cursor.row }), ...(rows === undefined ? {} : { $rows: JSON.stringify(rows) }) }
      const ranked =
        filters === '' && after === '' && rows === undefined
          ? `select rowid as row, rank as score from message_text where message_text match $match and rank match '${textRank}' order by rank limit ${Math.max(unfilteredWindow, limit * 8)}`
          : `select f.rowid as row, f.rank as score ${matches} ${rows === undefined ? '' : 'and +f.rowid in (select value from json_each($rows))'} ${filters} ${after} order by f.rank, m.at desc, m.row desc limit $limit`
      return matching<Omit<Ranked, 'week'>>(shard, `select ${placeColumns}, f.score, m.at from (${ranked}) f join messages m on m.row = f.row ${placeNames} order by f.score, m.at desc, m.row desc limit $limit`, rankBy ?? rank, more).map((place) => ({ ...place, week }))
    })
    return found.toSorted((first, second) => first.score - second.score || second.at - first.at || second.week.localeCompare(first.week) || second.row - first.row).slice(0, limit)
  }
  const foundBy = (step: Step, cursor: ReturnType<typeof cursorIn>, limit: number): Place[] => (counted(step.match, newestFrom, 'from message_text where message_text match $match') >= newestFrom ? newest(step.match, cursor, limit) : best(step, cursor, limit))
  const limit = scope.limit ?? searchLimit
  let widened: SearchQuery | undefined
  const nearOf = (word: string, isPrefix: boolean) => nearWords(catalog, 'words', word, isPrefix)
  const nearby = () => (widened ??= searchQuery(text, nearOf))
  const listedNearby = (shard: Database) => searchQuery(text, nearOf, startingIn(shard))
  const steps: readonly { readonly step: () => Step | undefined; readonly marked: (message: SessionMessage) => Searched }[] = [
    { step: () => asTyped, marked: (message) => message },
    {
      step: () => (nearby().near.length === 0 ? undefined : { match: (shard) => `(${listedNearby(shard).all}) NOT (${listedQuery(shard).all})`, rank: `(${nearby().all}) NOT (${query.all})`, rankBy: nearby().rankBy }),
      marked: (message) => {
        const held = new Set(tokensOf(searchText(message)))
        return { ...message, near: nearby().near.filter((word) => held.has(word)) }
      },
    },
    { step: () => (isFallback ? { match: (shard) => `(${listedQuery(shard).any}) NOT (${listedNearby(shard).all})`, rank: `(${query.any}) NOT (${nearby().all})` } : undefined), marked: (message) => ({ ...message, isPartial: true }) },
  ]
  let cursor: ReturnType<typeof cursorIn>
  const first =
    before === undefined
      ? 0
      : steps.findIndex((each) => {
          const step = each.step()
          cursor = step === undefined ? undefined : cursorIn(step)
          return cursor !== undefined
        })
  if (before !== undefined && first === -1) throw new Error(`No message ${before.id} of session ${before.session} matches ${JSON.stringify(text)}.`)
  const found: Searched[] = []
  for (const [index, each] of steps.entries()) {
    const step = index < first || found.length === limit ? undefined : each.step()
    if (step !== undefined) found.push(...messagesAt(history, foundBy(step, index === first ? cursor : undefined, limit - found.length)).map(each.marked))
  }
  return found
}

function foldersMarks(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ')
}

export type Stale = Readonly<Record<string, readonly string[]>>

export class StaleIndex extends Error {
  readonly stale: Stale

  constructor(stale: Stale) {
    super(`The transcripts of ${Object.keys(stale).join(', ')} ${transcriptsChanged}`)
    this.stale = stale
  }
}

const callSearchRows = 64

// The adapter reads each message again by the place it gave. One it no longer has, or one that is another message now, means the index is stale.
function messagesAt(history: History, places: readonly Place[]): SessionMessage[] {
  const bySession = new Map<string, Place[]>()
  for (const place of places) bySession.set(place.session, [...(bySession.get(place.session) ?? []), place])
  const read = new Map<Place, Unplaced | null>()
  for (const [session, group] of bySession) {
    const found = history.source.messages(session, group.map((place) => place.place))
    group.forEach((place, index) => read.set(place, found[index] ?? null))
  }
  const messages: SessionMessage[] = []
  const stale = new Map<string, Set<string>>()
  for (const place of places) {
    const unplaced = readOrKept(read.get(place), place)
    if (unplaced === null || unplaced === undefined || unplaced.id !== place.id) stale.set(place.session, (stale.get(place.session) ?? new Set()).add(place.task))
    else messages.push({ ...unplaced, session: SessionId.parse(place.session), context: place.context, ...(place.turn === null ? {} : { turn: MessageId.parse(place.turn) }), ...(place.task === '' ? {} : { task: SubagentId.parse(place.task) }), ...(place.agent_type === null ? {} : { agentType: place.agent_type }) })
  }
  if (stale.size > 0) throw new StaleIndex(Object.fromEntries([...stale].map(([session, tasks]) => [session, [...tasks]])))
  return messages
}

// A message the adapter no longer finds at its place, in a week that has not moved, is the message its old row kept. The old row keeps no output of a tool result, so that stays empty until the session is read again.
function readOrKept(read: Unplaced | null | undefined, place: Place): Unplaced | null | undefined {
  if ((read !== null && read !== undefined && read.id === place.id) || place.source === undefined) return read
  const { session: _session, context: _context, turn: _turn, task: _task, agentType: _agentType, ...kept } = JSON.parse(Buffer.from(Bun.zstdDecompressSync(place.source)).toString()) as Record<string, unknown>
  return (kept['type'] === ToolResult ? { input: {}, output: '', images: [], ...kept } : kept) as unknown as Unplaced
}

// A session with a week that has not moved keeps its rows until that move ends, so no read waits for it.
export function forgetStale(history: History, stale: Stale): void {
  const writes = shardWrites(history)
  history.catalog.exec('begin immediate')
  try {
    for (const session of Object.keys(stale)) if (!history.shards.hasUnmoved(sessionWeeks(history.catalog, SessionId.parse(session)))) forgetSession(history, SessionId.parse(session), writes)
    writes.commit()
    history.catalog.exec('commit')
  } catch (error) {
    writes.rollback()
    if (history.catalog.inTransaction) history.catalog.exec('rollback')
    throw error
  }
}

function scoped<Held extends Scope>(scope: Held): Held {
  if (scope.everyProject) return scope
  const hit = cachedRepository(scope.project)
  return hit === undefined ? scope : { ...scope, repository: hit.found?.repository ?? '' }
}
