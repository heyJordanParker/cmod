import { Database, SQLiteError } from 'bun:sqlite'
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, type Stats } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { SHARE_ENV } from 'node:worker_threads'
import { devicePath } from '@cmodjs/core/src/records.js'
import { transcriptsChanged } from '@cmodjs/core/src/runtime/messages.js'
import { dataFolder, holdsMetadata, isAtLeast, isObject, sessionMetadataFrom, settingsRow, storeFolder, type Metadata, type SessionMetadata } from '@cmodjs/core/src/records.js'
import { ContextEnd, ContextStart } from '@cmodjs/core/src/session/context/context.js'
import type { Device } from '@cmodjs/core/src/session/context/turn/device.js'
import type { Request } from '@cmodjs/core/src/telemetry.js'
import { Message, messagesOf, rowOfLine, searchText, type Message as SessionMessage, type Unplaced } from '@cmodjs/core/src/session/context/turn/message/message.js'
import { Note } from '@cmodjs/core/src/session/context/turn/message/note.js'
import { Prompt } from '@cmodjs/core/src/session/context/turn/message/prompt.js'
import { Command } from '@cmodjs/core/src/session/context/turn/message/command.js'
import { Reply } from '@cmodjs/core/src/session/context/turn/message/reply.js'
import { Person } from '@cmodjs/core/src/session/context/turn/message/sender.js'
import { Subagent } from '@cmodjs/core/src/session/subagent.js'
import { ToolCall } from '@cmodjs/core/src/session/context/turn/message/tool-call.js'
import { ToolResult } from '@cmodjs/core/src/session/context/turn/message/tool-result.js'
import { TurnEnd, TurnStart } from '@cmodjs/core/src/session/context/turn/turn.js'
import { SubagentEnd, SubagentStart, type SubagentStatus } from '@cmodjs/core/src/session/subagent.js'
import { UsageChange, type Usage } from '@cmodjs/core/src/session/session.js'
import { createConversation, emptyConversation, metadataOf, ownerOfSpawn, searchLimit, type ContextData, type Conversation, type ConversationState, type GoalData, type SessionChange, type SessionData, type TaskData, type TurnData } from '@cmodjs/core/src/session/conversation.js'
import { firstLine, leadingJson } from '@cmodjs/core/src/utils/text.js'
import { AgentId, DeviceId, MessageId, noSession, SessionId, SubagentId } from '@cmodjs/core/src/ids.js'
import type { IndexReads, IndexWrites } from './history-worker.js'
import { configRoot } from './settings.js'
import { isIn, type Running } from './running.js'
import { boundWal, busyTimeoutMs, forgetNames, nameId, openShards, switchToWal, walLimitBytes, weekEndMs, weekOf, type Shards } from './shards.js'
import { cachedRepository, isGuarded, type Repository } from './repository.js'
import { storePath } from './store.js'
import { stepNotes, type StepNote } from './worklog.js'

type Raw = Readonly<Record<string, unknown>>

type Transcript = { readonly path: string; readonly folder: string; readonly session: SessionId; readonly task: AgentId | undefined }

type Line = { readonly bytes: Buffer; readonly offset: number; readonly length: number }

type Place = { readonly week: string; readonly row: number; readonly id: string; readonly session: string; readonly task: string; readonly context: number; readonly turn: string | null; readonly agent_type: string | null; readonly file: number; readonly offset: number; readonly length: number; readonly part: number }

type Summary = { startedAt: string; lastAt: string; project: string; cwd: string; model: string; title: string; customTitle: string | null; color: string | null; agentType: string | null; forkedFrom: string | null; isPrompted: number; modelChoice: string | null; effortChoice: string | null; agentChoice: string | null }

type Meta = { readonly task: AgentId; readonly title: string; readonly agentType: string; readonly call: string }

type Where = { readonly transcript: Transcript; readonly line: Line; readonly raw: Raw }

type Step = Where & { readonly changes: readonly SessionChange[]; readonly released?: Where; readonly holding?: Where }

type Located = { readonly file: number; readonly line: Line; readonly row: string }

export type Scope = { readonly project: string; readonly everyProject: boolean; readonly repository?: string; readonly since: string | undefined; readonly running?: boolean; readonly metadata?: Metadata; readonly held?: readonly string[]; readonly harnessRunning?: readonly string[] }

export type IndexedSession = SessionData & { readonly transcriptPath: string; readonly settings?: Metadata; readonly chosen?: { readonly model?: string; readonly effort?: string; readonly agentType?: string } }

const repliesTable = `
create table replies (session text not null, id text not null, task text not null, device text, at text not null, model text not null, input integer not null, output integer not null, cacheRead integer not null, cacheCreation integer not null, cacheCreationHour integer not null, isFast integer not null, primary key (session, id)) without rowid;
create index replies_by_at on replies (at);
`

const replyBackfillTable = 'create table reply_backfill (file integer primary key, reached integer not null default 0);\n'
const turnsByTimeIndex = 'create index turns_by_time on turns (session, task, opened_at);\n'

const schema = `${repliesTable}${replyBackfillTable}create table files (id integer primary key, path text not null unique, session text not null, task text not null, offset integer not null);
create table sessions (id text primary key, folder text not null, project text not null default '', cwd text not null default '', model text not null default '', title text not null default '', custom_title text, color text, agent_type text, started_at text not null default '', last_at text not null default '', forked_from text, is_prompted integer not null default 0, is_fork_checked integer not null default 0, summarized_size integer, state text, metadata text, indexed_by integer not null default 0, is_rebuilding integer not null default 0, repository text, repository_url text, built integer not null default 0, repository_root text, model_choice text, effort_choice text, agent_choice text);
create table folders (id integer primary key, path text not null unique);
create table session_weeks (session text not null, week text not null, primary key (session, week)) without rowid;
create table about (device text not null);
create table turns (session text not null, task text not null, prompt text not null, context integer not null, opened_at text not null, closed_at text, device text, built integer not null default 0, primary key (session, prompt));
${turnsByTimeIndex}create table contexts (session text not null, task text not null default '', number integer not null, opened_at text not null, closed_at text, built integer not null default 0, primary key (session, task, number));
create table tasks (session text not null, id text not null, title text not null, agent_type text, forked_from text, model text, opened_by text not null, opened_at text not null, closed_at text, status text, parent text, context integer not null, built integer not null default 0, primary key (session, id));
`

const indexFile = 'history.sqlite'

export const indexVersion = 32

const parseVersion = 4

const firstMigrated = 25

const migrations: Readonly<Record<number, string>> = {
  26: ['sessions', 'turns', 'contexts', 'tasks'].map((table) => `alter table ${table} add column built integer not null default 2;`).join('\n'),
  27: 'alter table sessions add column repository_root text;',
  28: 'alter table sessions add column model_choice text;\nalter table sessions add column effort_choice text;',
  29: "update sessions set model = '', indexed_by = 0 where model = '<synthetic>';",
  30: 'alter table sessions add column agent_choice text;',
  31: repliesTable,
  32: `drop table replies;\n${repliesTable}${replyBackfillTable}insert into reply_backfill (file) select id from files;\n${turnsByTimeIndex}`,
}

const syntheticModel = '<synthetic>'

const storedChars = 1024

const numberedIndex = /^history-\d+\.sqlite(-wal|-shm)?$/

const textRank = 'bm25(3.0, 2.0, 1.0, 1.5)'

const rankedWindow = 400

const fallbackHits = 3

const chunkBytes = 65_536

const batchBytes = 8_388_608

const tailBytes = 65_536

const analysisRows = 400

const wantedRows: readonly string[] = ['"type":"user"', '"type":"assistant"', '"type":"system"', '"type":"custom-title"', '"type":"agent-color"', '"type":"agent-setting"', '"type":"cmod-settings"', '"nested_memory"', '"type":"file"', '"compact_file_reference"', '"edited_text_file"', '"hook_additional_context"', '"plugin_note"', '"queued_command"', '"forkedFrom"']

export type History = { readonly catalog: Database; readonly shards: Shards; close(): void }

export function openHistory({ isInMemory = false, isReadOnly = false, device = localDevice() }: { readonly isInMemory?: boolean; readonly isReadOnly?: boolean; readonly device?: string } = {}): History {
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
    if (builtVersion(catalog) !== indexVersion) build(catalog, isInMemory ? undefined : storePath('history'), device)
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

function build(db: Database, shards: string | undefined, device: string): void {
  const tables = (only = '') => db.query<{ name: string }, []>(`select name from sqlite_schema where type = 'table' and name not like 'sqlite_%' ${only}`).all()
  const hadTables = db.transaction(() => {
    const version = builtVersion(db)
    if (version > indexVersion) throw new Error(`A newer cmod built the conversation index at version ${version}, and this cmod reads version ${indexVersion}. Run cmod update cmod.`)
    if (version === indexVersion) return false
    if (version >= firstMigrated) {
      for (let next = version + 1; next <= indexVersion; next += 1) db.exec(migrations[next] ?? '')
      db.exec(`pragma user_version = ${indexVersion}`)
      return false
    }
    const had = tables().length > 0
    for (const { name } of tables("and sql like 'create virtual table%'")) db.exec(`drop table "${name}"`)
    for (const { name } of tables()) db.exec(`drop table "${name}"`)
    if (shards !== undefined) rmSync(shards, { recursive: true, force: true })
    db.exec(schema)
    db.query('insert into about (device) values (?)').run(device)
    db.exec(`pragma user_version = ${indexVersion}`)
    return had
  }).immediate()
  if (hadTables) db.exec('vacuum')
}

export type IndexCall = { readonly id: number; readonly method: string; readonly args: readonly unknown[]; readonly postedAt: number }

export type IndexAnswer = { readonly id: number; readonly value?: unknown; readonly error?: string; readonly stale?: Stale; readonly ms: number; readonly startedAt: number; readonly endedAt: number }

type Asked<Methods> = { readonly [Method in keyof Methods]: Methods[Method] extends (history: History, ...args: infer Args) => infer Value ? (...args: Args) => Promise<Value> : never }

type SessionAsk = (request: Parameters<IndexReads['getSession']>[1] & { readonly by?: string }) => Promise<ReturnType<IndexReads['getSession']>>

export type HistoryIndex = Omit<Asked<Omit<IndexReads, 'isIndexed'>>, 'getSession' | 'titlesOf'> & Pick<Asked<IndexWrites>, 'removeSession' | 'setRepository' | 'forgetRepository' | 'seedRepositories'> & { getSession: SessionAsk; findSession: SessionAsk; titles(sessions: readonly string[]): Promise<readonly { readonly id: string; readonly title: string }[]>; indexSessions(sessions?: readonly SessionId[], changed?: ChangedFiles): Promise<SessionId[]>; backfillReplies(): Promise<void>; work(): readonly IndexWork[]; onIndexed(listener: (sessions: readonly SessionId[]) => void): () => void; close(): Promise<void> }

export type IndexWork = { readonly method: string; readonly calls: number; readonly ms: number; readonly runMs: number; readonly toWorkerMs?: number; readonly backMs?: number; readonly peak?: number; readonly by?: Readonly<Record<string, number>> }

type IndexWorker = { ask(method: string, args: readonly unknown[]): Promise<unknown>; close(): Promise<void> }

function startIndexWorker(ran: (method: string, ms: number, toWorkerMs: number, backMs: number) => void): IndexWorker {
  const worker = new Worker(new URL('./history-worker.ts', import.meta.url).href, { env: SHARE_ENV })
  type Waiting = { readonly method: string; readonly postedAt: number; readonly note: StepNote | undefined; resolve(value: unknown): void; reject(error: Error): void }
  const waiting = new Map<number, Waiting>()
  let last = 0
  let failure: Error | undefined
  worker.onmessage = ({ data: { id, value, error, stale, ms, startedAt, endedAt } }: MessageEvent<IndexAnswer>) => {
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
  worker.onerror = (event) => {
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
      worker.postMessage({ id: last, method, args, postedAt } satisfies IndexCall)
    })
  const close = async () => {
    failure = new Error('The conversation index closed.')
    for (const asked of waiting.values()) asked.reject(failure)
    waiting.clear()
    worker.terminate()
  }
  return { ask, close }
}

const sweepStepMs = 200

const refreshWaitMs = 2000

export function openIndex({ waitMs = refreshWaitMs }: { readonly waitMs?: number } = {}): HistoryIndex {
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
  const reads = counted(startIndexWorker(ran))
  const scans = counted(startIndexWorker(ran))
  const writes = counted(startIndexWorker(ran))
  const written = <Method extends keyof IndexWrites>(method: Method) => ((...args: readonly unknown[]) => writes.ask(method, args)) as Asked<IndexWrites>[Method]
  const listeners = new Set<(sessions: readonly SessionId[]) => void>()
  const untranscribed = new Set<string>()
  const told = (sessions: readonly SessionId[]): SessionId[] => {
    const changed = [...new Set(sessions)]
    for (const session of changed) untranscribed.delete(session)
    if (changed.length > 0) for (const listener of listeners) listener(changed)
    return changed
  }
  const indexed = async (sessions: readonly SessionId[], changed?: ChangedFiles) => told(await written('indexSessions')(sessions, changed))
  const refreshing = new Map<SessionId, { readonly isHeld: Promise<boolean>; readonly refreshed: Promise<void> }>()
  const refreshOf = (session: SessionId, project: string) => {
    const running = refreshing.get(session)
    if (running !== undefined) return running
    const isHeld = reads.ask('isIndexed', [session]) as Promise<boolean>
    const refreshed = written('refreshSession')(session, project).then((changed) => {
      refreshing.delete(session)
      if (changed) told([session])
    })
    const started = { isHeld, refreshed }
    refreshing.set(session, started)
    return started
  }
  const refresh = async (session: SessionId, project: string) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))
    const { isHeld, refreshed } = refreshOf(session, project)
    try {
      await ((await isHeld) ? Promise.race([refreshed, late]) : refreshed)
    } catch (error) {
      refreshing.delete(session)
      throw error
    } finally {
      clearTimeout(timer)
    }
  }
  const sweep = written('sweepSessions')
  const backfill = written('backfillReplies')
  const healed = async <Value>(read: () => Promise<Value>, refreshed?: { readonly session: SessionId; readonly project: string }): Promise<Value> => {
    if (refreshed !== undefined) await refresh(refreshed.session, refreshed.project)
    try {
      return await read()
    } catch (error) {
      if (!(error instanceof StaleIndex)) throw error
      await written('forgetStale')(error.stale)
      if (refreshed !== undefined) await refresh(refreshed.session, refreshed.project)
      return read()
    }
  }
  const read =
    <Method extends keyof IndexReads>(method: Method, worker: IndexWorker, isFresh: (...args: Parameters<Asked<IndexReads>[Method]>) => { readonly session: SessionId; readonly project: string } | undefined = () => undefined) =>
    (...args: Parameters<Asked<IndexReads>[Method]>) =>
      healed(() => worker.ask(method, args), isFresh(...args)) as ReturnType<Asked<IndexReads>[Method]>
  const fresh = (request: { readonly session: SessionId; readonly project: string }) => ({ session: request.session, project: request.project })
  const readList = read('listSessions', reads)
  const readFreshMessages = read('readMessages', reads, fresh)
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
  const readSearch = read('searchMessages', scans, (...[, scope]) => (scope.record?.session === undefined ? undefined : { session: scope.record.session, project: scope.project }))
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
  const readListSessions = sharing(readList)
  const listSessions: Asked<IndexReads>['listSessions'] = (given) => readListSessions(scoped(given))
  const readTitles = read('titlesOf', reads)
  const readIndexedOpenings = read('readOpenings', scans, fresh)
  const readGetSession = sharing(read('getSession', reads))
  const readIndexedSession = sharing(async (request: Parameters<typeof readGetSession>[0]) => {
    const found = await readGetSession(request)
    if (found !== undefined || !hasTranscript(request.session, request.project)) return found
    await indexed([request.session])
    return readGetSession(request)
  })
  return {
    async indexSessions(sessions, files) {
      if (sessions !== undefined) return indexed(sessions, files)
      const changed: SessionId[] = []
      for (let step = await sweep(sweepStepMs); ; step = await sweep(sweepStepMs)) {
        changed.push(...step.changed)
        if (step.isDone) return told(changed)
      }
    },
    async backfillReplies() {
      while (!(await backfill(sweepStepMs))) continue
    },
    onIndexed(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    listSessions,
    findSession({ by, ...request }) {
      noting('getSession', by)
      return readGetSession(request)
    },
    getSession({ by, ...request }) {
      noting('getSession', by)
      return readIndexedSession(request)
    },
    async titles(sessions) {
      const found = await readTitles(sessions)
      const held = new Set(found.map((row) => row.id))
      const unread = sessions.filter((session) => {
        if (held.has(session) || untranscribed.has(session) || !SessionId.is(session)) return false
        if (hasTranscript(session, '')) return true
        untranscribed.add(session)
        return false
      })
      const indexed = await Promise.all(
        unread.map(async (session) => {
          noting('getSession', 'titleOf')
          return { id: session, title: (await readIndexedSession({ session: SessionId.parse(session), project: '', held: [], harnessRunning: [] }))?.title ?? '' }
        }),
      )
      return [...found, ...indexed]
    },
    searchMessages: (text, scope) => readSearch(text, scoped(scope)),
    readMessages,
    readTurns: read('readTurns', reads, fresh),
    readContexts: read('readContexts', reads, fresh),
    readOpenings: async (request) => (hasTranscript(request.session, request.project) ? readIndexedOpenings(request) : []),
    readTasks: read('readTasks', reads, fresh),
    readGoal: read('readGoal', reads, fresh),
    readState: read('readState', reads),
    removeSession: written('removeSession'),
    setRepository: written('setRepository'),
    forgetRepository: written('forgetRepository'),
    seedRepositories: written('seedRepositories'),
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
      await Promise.all([reads.close(), scans.close(), writes.close()])
    },
  }
}

export function projectsFolder(): string {
  return join(configRoot(), 'projects')
}

export function folderOf(project: string): string {
  return join(projectsFolder(), project.replace(/[^A-Za-z0-9]/g, '-'))
}

export function foldersIn(scope: Pick<Scope, 'project' | 'everyProject'>): string[] {
  return scope.everyProject ? projectFolders() : [folderOf(scope.project)]
}

// A new project folder changes the modification time of the projects folder, so the list stays until it does. A change inside the clock tick of a listing could hide behind the same time, so a listing of a folder that changed in the last 2 seconds is not kept.
let listed: { readonly root: string; readonly mtimeMs: number; readonly folders: string[] } | undefined

function projectFolders(): string[] {
  const root = projectsFolder()
  const stat = statSync(root, { throwIfNoEntry: false })
  if (stat === undefined) return []
  if (listed?.root === root && listed.mtimeMs === stat.mtimeMs) return listed.folders
  const folders = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(root, entry.name))
  listed = Date.now() - stat.mtimeMs > 2000 ? { root, mtimeMs: stat.mtimeMs, folders } : undefined
  return folders
}

export function sessionRootOf({ transcriptPath, cwd, project }: Pick<IndexedSession, 'transcriptPath' | 'cwd' | 'project'>): string {
  const isStart = (folder: string) => folderOf(folder) === dirname(transcriptPath) || (!isGuarded(folder) && existsSync(join(folder, '.git')))
  for (let folder = cwd; isAbsolute(folder) && folder !== dirname(folder); folder = dirname(folder)) if (isStart(folder)) return folder
  return project || cwd
}

function mainTranscripts(folder: string, only?: ReadonlySet<string>): { readonly main: Transcript; readonly stat: Stats }[] {
  if (!existsSync(folder)) return []
  return (only === undefined ? readdirSync(folder) : [...only].map((session) => `${session}.jsonl`).filter((name) => existsSync(join(folder, name))))
    .flatMap((name) => {
      const session = name.endsWith('.jsonl') ? name.slice(0, -'.jsonl'.length) : undefined
      if (!SessionId.is(session) || (only !== undefined && !only.has(session))) return []
      return [{ main: { path: join(folder, name), folder, session, task: undefined }, stat: statSync(join(folder, name)) }]
    })
}

function taskTranscripts(main: Transcript): Transcript[] {
  const subagents = join(main.folder, main.session, 'subagents')
  if (!existsSync(subagents)) return []
  return readdirSync(subagents)
    .flatMap((name) => {
      const task = /^agent-(.+)\.jsonl$/.exec(name)?.[1]
      return !AgentId.is(task) ? [] : [{ transcript: { path: join(subagents, name), folder: main.folder, session: main.session, task }, born: statSync(join(subagents, name)).birthtimeMs }]
    })
    .sort((first, second) => first.born - second.born)
    .map(({ transcript }) => transcript)
}

// Memory says only where to look first, and one look at the path proves it, so a moved or deleted transcript is searched for again and a missing one is never remembered. Each thread remembers for itself.
const foundIn = new Map<string, string>()

function sessionFolder(session: SessionId, project: string): string | undefined {
  const has = (folder: string) => existsSync(join(folder, `${session}.jsonl`))
  const preferred = folderOf(project)
  if (has(preferred)) return preferred
  const key = `${projectsFolder()}\0${session}`
  const remembered = foundIn.get(key)
  if (remembered !== undefined && has(remembered)) return remembered
  const found = projectFolders().find((each) => each !== preferred && has(each))
  if (found === undefined) foundIn.delete(key)
  else foundIn.set(key, found)
  return found
}

export function transcriptPaths(session: SessionId, project: string): string[] {
  const folder = existsSync(join(folderOf(project), `${session}.jsonl`)) ? folderOf(project) : sessionFolder(session, project)
  if (folder === undefined) return []
  const main = { path: join(folder, `${session}.jsonl`), folder, session, task: undefined }
  return [main.path, ...taskTranscripts(main).map((transcript) => transcript.path)]
}

export function transcriptSessions(): SessionId[] {
  return [...new Set(foldersIn({ project: '', everyProject: true }).flatMap((folder) => readdirSync(folder).flatMap((name) => (name.endsWith('.jsonl') ? [name.slice(0, -'.jsonl'.length)] : [])).filter(SessionId.is)))]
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


export function hasTranscript(session: SessionId, project: string): boolean {
  return sessionFolder(session, project) !== undefined
}

export function sessionTranscripts(session: SessionId, project: string): Transcript[] {
  const folder = sessionFolder(session, project)
  if (folder === undefined && session === process.env['CLAUDE_CODE_SESSION_ID']) return []
  if (folder === undefined) throw new Error(`No Claude Code transcript is named ${session}.jsonl under ${projectsFolder()}. cmod sessions list --every-project lists the sessions.`)
  const main = { path: join(folder, `${session}.jsonl`), folder, session, task: undefined }
  return [main, ...taskTranscripts(main)]
}

export function readFolders(history: History, folders: readonly string[], fully: boolean, fullSessions: ReadonlySet<string> = new Set(), only?: ReadonlySet<string>): SessionId[] {
  return [...(only === undefined ? forgetDeleted(history) : []), ...readTranscripts(history, folders, fully, fullSessions, only)]
}

export type ChangedFiles = Readonly<Record<string, readonly string[]>>

export function indexSessions(history: History, sessions?: readonly SessionId[], changed: ChangedFiles = {}): SessionId[] {
  if (sessions === undefined) return [...new Set(readFolders(history, foldersIn({ project: '', everyProject: true }), true))]
  const named = sessions.flatMap((session) => {
    const paths = changed[session]
    const transcripts = paths === undefined ? undefined : namedTranscripts(history, session, paths)
    return transcripts === undefined ? [] : [{ session, paths: paths ?? [], transcripts }]
  })
  const whole = sessions.filter((session) => !named.some((each) => each.session === session))
  const indexed = whole.length === 0 ? [] : history.catalog.query<{ path: string }, string[]>(`select path from files where session in (${foldersMarks(whole.length)})`).all(...whole)
  const read = whole.length === 0 ? [] : indexPaths(history, [...new Set([...indexed.map((file) => file.path), ...whole.flatMap((session) => transcriptPaths(session, ''))])])
  const gone = named.flatMap(({ paths }) => paths.filter((path) => !existsSync(path)))
  const forgotten = gone.length === 0 ? [] : forgetDeleted(history, gone)
  const readNamed = named.flatMap(({ session, transcripts }) => (readSession(history, transcripts) ? [session] : []))
  return [...new Set([...read, ...forgotten, ...readNamed])]
}

function namedTranscripts(history: History, session: SessionId, paths: readonly string[]): Transcript[] | undefined {
  const row = history.catalog.query<{ folder: string; indexed_by: number; is_rebuilding: number }, [string]>('select folder, indexed_by, is_rebuilding from sessions where id = ?').get(session)
  if (row === null || row.indexed_by < parseVersion || row.is_rebuilding === 1) return undefined
  const main = { path: join(row.folder, `${session}.jsonl`), folder: row.folder, session, task: undefined }
  const offset = history.catalog.query<{ offset: number }, [string]>('select offset from files where path = ?').get(main.path)?.offset
  if (offset === undefined || !existsSync(main.path) || offset > sizeOf(main.path)) return undefined
  const subagents = join(row.folder, session, 'subagents')
  const tasks = paths
    .flatMap((path) => {
      const task = dirname(path) === subagents ? /^agent-(.+)\.jsonl$/.exec(basename(path))?.[1] : undefined
      const stat = AgentId.is(task) ? statSync(path, { throwIfNoEntry: false }) : undefined
      return stat === undefined || !AgentId.is(task) ? [] : [{ transcript: { path, folder: row.folder, session, task }, born: stat.birthtimeMs }]
    })
    .sort((first, second) => first.born - second.born)
    .map(({ transcript }) => transcript)
  return [main, ...tasks]
}

export function indexPaths(history: History, paths: readonly string[]): SessionId[] {
  const wholeFolders = new Set<string>()
  const sessions = new Map<string, Set<string>>()
  for (const path of paths) {
    const [project, name] = relative(projectsFolder(), path).split(sep)
    if (project === undefined || project === '' || project === '..') continue
    const folder = join(projectsFolder(), project)
    if (name === undefined) wholeFolders.add(folder)
    else sessions.set(folder, (sessions.get(folder) ?? new Set()).add(name.replace(/\.jsonl$/, '')))
  }
  const read = [...wholeFolders].flatMap((folder) => readTranscripts(history, [folder], true))
  const readSessions = [...sessions].filter(([folder]) => !wholeFolders.has(folder)).flatMap(([folder, only]) => readTranscripts(history, [folder], true, new Set(), only))
  return [...new Set([...forgetDeleted(history, paths), ...read, ...readSessions])]
}

export function titlesOf(history: History, sessions: readonly string[]): readonly { readonly id: string; readonly title: string }[] {
  const found: { id: string; title: string }[] = []
  for (let at = 0; at < sessions.length; at += 500) {
    const chunk = sessions.slice(at, at + 500)
    for (const row of history.catalog.query<{ id: string; title: string }, string[]>(`select id, coalesce(custom_title, title) as title from sessions where id in (${chunk.map(() => '?').join(', ')})`).all(...chunk)) found.push(row)
  }
  return found
}

export function isIndexed(history: History, session: SessionId): boolean {
  return history.catalog.query<{ id: string }, [string]>('select id from sessions where id = ? and built > 0').get(session) !== null
}

export function refreshSession(history: History, session: SessionId, project: string): boolean {
  return readSession(history, sessionTranscripts(session, project), undefined, isIndexed(history, session) ? Date.now() + sweepStepMs : Number.POSITIVE_INFINITY)
}

type Sweep = { readonly folders: readonly string[]; readonly queue: Transcript[]; readonly changed: SessionId[] }

const sweeps = new WeakMap<History, Sweep>()

export function sweepSessions(history: History, budgetMs: number): { readonly changed: readonly SessionId[]; readonly isDone: boolean } {
  const deadline = Date.now() + budgetMs
  const sweep = sweeps.get(history) ?? startSweep(history)
  sweeps.set(history, sweep)
  const offsets = offsetsOf(history.catalog)
  for (let main = sweep.queue.shift(); main !== undefined; main = Date.now() < deadline ? sweep.queue.shift() : undefined) {
    const transcripts = [main, ...taskTranscripts(main)]
    if (readSession(history, transcripts, offsets, deadline)) sweep.changed.push(main.session)
    if (Date.now() >= deadline && isUnread(history.catalog, transcripts)) sweep.queue.unshift(main)
  }
  if (sweep.queue.length > 0) return { changed: sweep.changed.splice(0), isDone: false }
  sweeps.delete(history)
  return { changed: [...sweep.changed, ...checkForks(history, sweep.folders)], isDone: true }
}

export function backfillReplies(history: History, budgetMs: number): boolean {
  const { catalog } = history
  const deadline = Date.now() + budgetMs
  const files = catalog.query<{ id: number; path: string; session: string; task: string; offset: number; reached: number }, []>('select f.id, f.path, f.session, f.task, f.offset, b.reached from reply_backfill b join files f on f.id = b.file').all()
  for (const file of files) {
    catalog.transaction(() => {
      const keep = replyKeeper(catalog, SessionId.parse(file.session), true)
      const stop = { isOutOfTime: false }
      const reached = readLines(file.path, file.reached, file.offset, (line) => {
        const raw = line.bytes.includes('"usage"') ? parsedRow(line.bytes.toString('utf8')) : undefined
        if (raw !== undefined) keep(file.task, raw, [])
        stop.isOutOfTime = Date.now() >= deadline
        return !stop.isOutOfTime
      })
      if (stop.isOutOfTime && reached < file.offset) catalog.query('update reply_backfill set reached = ? where file = ?').run(reached, file.id)
      else catalog.query('delete from reply_backfill where file = ?').run(file.id)
    })()
    if (Date.now() >= deadline) return false
  }
  return true
}

function startSweep(history: History): Sweep {
  const folders = foldersIn({ project: '', everyProject: true })
  const mains = folders.flatMap((folder) => mainTranscripts(folder)).sort((first, second) => second.stat.mtimeMs - first.stat.mtimeMs)
  return { folders, queue: mains.map(({ main }) => main), changed: forgetDeleted(history) }
}

function readTranscripts(history: History, folders: readonly string[], fully: boolean, fullSessions: ReadonlySet<string> = new Set(), only?: ReadonlySet<string>): SessionId[] {
  const offsets = offsetsOf(history.catalog, only === undefined ? undefined : [...only])
  const mains = folders.flatMap((folder) => mainTranscripts(folder, only))
  const changed = mains
    .sort((first, second) => second.stat.mtimeMs - first.stat.mtimeMs)
    .flatMap(({ main, stat }) => ((fully || offsets.has(main.path) || fullSessions.has(main.session) ? readSession(history, [main, ...taskTranscripts(main)], offsets) : summarize(history.catalog, main, stat.size)) ? [main.session] : []))
  return folders.length > 0 ? [...changed, ...checkForks(history, folders)] : changed
}

function offsetsOf(db: Database, sessions?: readonly string[]): Map<string, number> {
  const rows = sessions === undefined ? db.query<{ path: string; offset: number }, []>('select path, offset from files').all() : db.query<{ path: string; offset: number }, string[]>(`select path, offset from files where session in (${foldersMarks(sessions.length)})`).all(...sessions)
  return new Map(rows.map((file) => [file.path, file.offset]))
}

function sizeOf(path: string): number {
  return piecesOf(path).reduce((total, piece) => total + piece.to - piece.from, 0)
}

export type SummarizedBoundary = { readonly uuid: string; readonly offset: number }

export type SummarizedSegment = { readonly file: string; readonly from?: SummarizedBoundary; readonly to?: SummarizedBoundary }

export type Summarized = { readonly boundary: string; readonly segments?: readonly SummarizedSegment[] }

export function summarizedFolder(transcript: string): string {
  return join(dirname(transcript), basename(transcript, '.jsonl'))
}

export function readSummarized(transcript: string): Summarized | undefined {
  const path = join(summarizedFolder(transcript), 'summarized.json')
  const read = existsSync(path) ? leadingJson(readFileSync(path, 'utf8')) : undefined
  return isObject(read) && typeof read['boundary'] === 'string' ? (read as Summarized) : undefined
}

export function segmentsOf(summarized: Summarized): readonly SummarizedSegment[] {
  return summarized.segments ?? [{ file: 'summarized.jsonl' }]
}

type Piece = { readonly path: string; readonly from: number; readonly to: number }

const firstBoundaries = new Map<string, { readonly key: string; readonly boundary: SummarizedBoundary | undefined }>()

export function firstBoundaryOf(path: string): SummarizedBoundary | undefined {
  const stat = statSync(path, { throwIfNoEntry: false })
  if (stat === undefined) return undefined
  const key = `${stat.ino}:${stat.birthtimeMs}`
  const known = firstBoundaries.get(path)
  if (known?.key === key && known.boundary !== undefined) return known.boundary
  const boundary = boundaryIn(path, stat.size, () => true)
  firstBoundaries.set(path, { key, boundary })
  return boundary
}

function boundaryIn(path: string, size: number, isWanted: (uuid: string) => boolean): SummarizedBoundary | undefined {
  let boundary: SummarizedBoundary | undefined
  readFileLines(path, 0, size, 0, (line) => {
    const row = line.bytes.includes(boundaryMarker) ? parsedRow(line.bytes.toString('utf8')) : undefined
    if (row?.['subtype'] !== 'compact_boundary' || typeof row['uuid'] !== 'string' || !isWanted(row['uuid'])) return true
    boundary = { offset: line.offset, uuid: row['uuid'] }
    return false
  })
  return boundary
}

const boundaryMarker = Buffer.from('"compact_boundary"')

const placedBoundaries = new Map<string, number | undefined>()

function offsetOf(path: string, boundary: SummarizedBoundary): number | undefined {
  const stat = statSync(path, { throwIfNoEntry: false })
  if (stat === undefined) return undefined
  const key = `${path}:${stat.ino}:${stat.size}:${boundary.uuid}`
  if (placedBoundaries.has(key)) return placedBoundaries.get(key)
  const offset = isBoundaryAt(path, boundary) ? boundary.offset : boundaryIn(path, stat.size, (uuid) => uuid === boundary.uuid)?.offset
  placedBoundaries.set(key, offset)
  return offset
}

function isBoundaryAt(path: string, boundary: SummarizedBoundary): boolean {
  const descriptor = openSync(path, 'r')
  try {
    const before = Buffer.alloc(1)
    if (boundary.offset > 0 && (readSync(descriptor, before, 0, 1, boundary.offset - 1) !== 1 || before[0] !== 10)) return false
    const bytes = Buffer.alloc(boundaryProbeBytes)
    const count = readSync(descriptor, bytes, 0, bytes.length, boundary.offset)
    const end = bytes.subarray(0, count).indexOf(10)
    const line = bytes.subarray(0, end < 0 ? count : end)
    return line.includes(boundaryMarker) && line.includes(`"uuid":"${boundary.uuid}"`)
  } finally {
    closeSync(descriptor)
  }
}

const boundaryProbeBytes = 262_144

function piecesOf(path: string): Piece[] {
  const size = existsSync(path) ? statSync(path).size : 0
  const whole = [{ path, from: 0, to: size }]
  const summarized = readSummarized(path)
  if (summarized === undefined) return whole
  const segments = segmentsOf(summarized)
  const first = firstBoundaryOf(path)
  const isLanded = first?.uuid === summarized.boundary
  const settled = isLanded ? segments : segments.slice(0, -1)
  const pending = segments.at(-1)?.from
  const start = isLanded ? first.offset : pending === undefined ? 0 : offsetOf(path, pending)
  if (settled.length === 0 || start === undefined) return whole
  const folder = summarizedFolder(path)
  const files = settled.map((segment) => ({ segment, file: join(folder, segment.file) }))
  if (!files.every(({ file }) => existsSync(file))) return []
  const pieces = files.flatMap(({ segment, file }): Piece[] => {
    const from = segment.from === undefined ? 0 : offsetOf(file, segment.from)
    const to = segment.to === undefined ? statSync(file).size : offsetOf(file, segment.to)
    return from === undefined || to === undefined ? [] : [{ path: file, from, to }]
  })
  return [...pieces, { path, from: start, to: Math.max(size, start) }]
}

export function transcriptText(path: string): string {
  return piecesOf(path)
    .map((piece) => {
      const descriptor = openSync(piece.path, 'r')
      try {
        const buffer = Buffer.alloc(piece.to - piece.from)
        readSync(descriptor, buffer, 0, buffer.length, piece.from)
        return buffer.toString('utf8')
      } finally {
        closeSync(descriptor)
      }
    })
    .join('')
}

type Rebuild = { readonly indexed_by: number; readonly is_rebuilding: number }

function isUnread(db: Database, transcripts: readonly Transcript[], known: ReadonlyMap<string, number> = offsetsOf(db, transcripts.slice(0, 1).map(({ session }) => session))): boolean {
  const [main] = transcripts
  if (main === undefined) return false
  const rebuild = db.query<Rebuild, [string]>('select indexed_by, is_rebuilding from sessions where id = ?').get(main.session)
  const isStale = rebuild !== null && (rebuild.indexed_by < parseVersion || rebuild.is_rebuilding === 1)
  return isStale || transcripts.some((transcript) => hasNewLine(transcript.path, known.get(transcript.path) ?? 0))
}

function generationOf(db: Database, session: string): number {
  const row = db.query<{ built: number; is_rebuilding: number }, [string]>('select built, is_rebuilding from sessions where id = ?').get(session)
  return row === null ? 0 : row.built + row.is_rebuilding
}

export function readSession(history: History, transcripts: readonly Transcript[], known: ReadonlyMap<string, number> = offsetsOf(history.catalog, transcripts.slice(0, 1).map(({ session }) => session)), deadline = Number.POSITIVE_INFINITY): boolean {
  const { catalog } = history
  const [main] = transcripts
  if (main === undefined) return false
  if (!isUnread(catalog, transcripts, known)) return false
  const writes = shardWrites(history)
  catalog.exec('begin immediate')
  try {
    const before = catalog.query<Rebuild, [string]>('select indexed_by, is_rebuilding from sessions where id = ?').get(main.session)
    const stored = offsetsOf(catalog, [main.session])
    const isRewritten = transcripts.some((transcript) => (stored.get(transcript.path) ?? 0) > sizeOf(transcript.path))
    if (before !== null && ((before.is_rebuilding === 0 && before.indexed_by < parseVersion) || isRewritten)) {
      catalog.query('update files set offset = 0 where session = ?').run(main.session)
      catalog.query('update sessions set state = null, indexed_by = ?, is_rebuilding = 1 where id = ?').run(parseVersion, main.session)
    }
    const offsets = offsetsOf(catalog, [main.session])
    catalog.query('insert into sessions (id, folder, indexed_by, is_rebuilding) values (?, ?, ?, 1) on conflict (id) do nothing').run(main.session, main.folder, parseVersion)
    const generation = generationOf(catalog, main.session)
    catalog.query('insert into folders (path) values (?) on conflict (path) do nothing').run(main.folder)
    const files = new Map(transcripts.map((transcript) => [transcript.path, fileOf(catalog, transcript)]))
    const conversation = createConversation(stateOf(catalog, main.session) ?? emptyConversation(main.session))
    let summary = emptySummary()
    const reached = new Map<string, number>()
    let pending = 0
    const keepReply = replyKeeper(catalog, main.session)
    const stop = { isOutOfTime: false }
    let holding: Where | undefined
    const resting = (path: string, offset: number) => (holding?.transcript.path === path ? holding.line.offset : offset)
    const located = ({ transcript, line, raw }: Where): Located => ({ file: files.get(transcript.path) ?? 0, line, row: typeof raw['uuid'] === 'string' ? raw['uuid'] : '' })
    const save = () => {
      saveSummary(catalog, main.session, summary)
      summary = emptySummary()
      const state = Object.fromEntries(Object.entries(conversation.state).filter(([key]) => key !== 'held'))
      catalog.query('update sessions set state = ?, metadata = ? where id = ?').run(JSON.stringify(state), JSON.stringify(metadataOf(conversation.state)), main.session)
      for (const [path, offset] of reached) catalog.query('update files set offset = ? where path = ?').run(resting(path, offset), path)
    }
    const commit = () => {
      writes.commit()
      catalog.exec('commit')
      boundWal(catalog)
    }
    const ended = stepThrough(conversation, transcripts, offsets, (step) => {
      const { transcript, line, raw, changes } = step
      if (transcript.task === undefined) noteRow(summary, main.session, raw)
      saveChanges(history, writes, main.session, generation, located(step), step.released === undefined ? undefined : located(step.released), changes)
      keepReply(transcript.task ?? '', raw, changes)
      holding = step.holding
      reached.set(transcript.path, line.offset + line.length + 1)
      pending += line.length
      if (pending < batchBytes) return true
      pending = 0
      save()
      commit()
      if (Date.now() >= deadline) {
        stop.isOutOfTime = true
        return false
      }
      catalog.exec('begin immediate')
      const now = offsetsOf(catalog, [main.session])
      return [...reached].every(([path, offset]) => now.get(path) === resting(path, offset))
    })
    if (stop.isOutOfTime) return true
    if (ended === undefined) {
      commit()
      readSession(history, transcripts, undefined, deadline)
      return true
    }
    for (const [path, offset] of ended) reached.set(path, offset)
    save()
    if (catalog.query<{ is_rebuilding: number }, [string]>('select is_rebuilding from sessions where id = ?').get(main.session)?.is_rebuilding === 1) {
      for (const week of sessionWeeks(catalog, main.session)) writes.forget(week, main.session, `m.built < ${generation}`)
      for (const table of ['turns', 'contexts', 'tasks']) catalog.query(`delete from ${table} where session = ? and built < ?`).run(main.session, generation)
      catalog.query('update sessions set is_rebuilding = 0, built = ? where id = ?').run(generation, main.session)
    }
    catalog.exec('pragma optimize')
    commit()
    return true
  } catch (error) {
    writes.rollback()
    if (catalog.inTransaction) catalog.exec('rollback')
    throw error
  }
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

function hasNewLine(path: string, from: number): boolean {
  const size = sizeOf(path)
  if (size < from) return true
  let found = false
  readLines(path, from, size, () => {
    found = true
    return false
  })
  return found
}

function fileOf(db: Database, transcript: Transcript): number {
  db.query('insert into files (path, session, task, offset) values (?, ?, ?, 0) on conflict (path) do nothing').run(transcript.path, transcript.session, transcript.task ?? '')
  return db.query<{ id: number }, [string]>('select id from files where path = ?').get(transcript.path)?.id ?? 0
}

function stateOf(db: Database, session: SessionId): ConversationState | undefined {
  const saved = db.query<{ state: string | null }, [string]>('select state from sessions where id = ?').get(session)?.state
  return typeof saved === 'string' ? (JSON.parse(saved) as ConversationState) : undefined
}

function stepThrough(conversation: Conversation, transcripts: readonly Transcript[], offsets: ReadonlyMap<string, number>, onStep: (step: Step) => boolean | void): Map<string, number> | undefined {
  const isStarted = (task: string) => conversation.state.tasks[task] !== undefined
  const metas = metasOf(transcripts.filter((transcript) => transcript.task !== undefined && !isStarted(transcript.task)))
  const reached = new Map<string, number>()
  const run = { isStopped: false }
  let holding: Where | undefined
  for (const transcript of transcripts) {
    if (run.isStopped) return undefined
    const { task } = transcript
    reached.set(
      transcript.path,
      readLines(transcript.path, offsets.get(transcript.path) ?? 0, sizeOf(transcript.path), (line) => {
        const raw = wantedRow(line)
        if (raw === undefined) return true
        if (task === undefined && raw['type'] === 'agent-setting' && typeof raw['agentSetting'] === 'string') conversation.changeAgentType(raw['agentSetting'])
        const row = rowOfLine(raw)
        const changes: SessionChange[] = []
        const released = holding
        if (row !== undefined) {
          if (task !== undefined && !isStarted(task)) changes.push(...conversation.startSubagent(taskData([...metas.values()].find((meta) => meta.task === task) ?? { task, title: '', agentType: 'general-purpose', call: '' }, row.at, conversation.state.session)))
          const added = conversation.add(row, task)
          changes.push(...added)
          for (const change of added) {
            const meta = change.type === Message && change.message.type === ToolCall ? metas.get(change.message.callId) : undefined
            if (meta !== undefined && !isStarted(meta.task)) changes.push(...conversation.startSubagent(taskData(meta, row.at, conversation.state.session, task)))
          }
        }
        if (conversation.held === undefined) holding = undefined
        else if (conversation.held.id === raw['uuid']) holding = { transcript, line, raw }
        run.isStopped = onStep({ transcript, line, raw, changes, ...(released === undefined ? {} : { released }), ...(holding === undefined ? {} : { holding }) }) === false
        return !run.isStopped
      }),
    )
  }
  return run.isStopped ? undefined : reached
}

function metasOf(tasks: readonly Transcript[]): Map<string, Meta> {
  const metas = new Map<string, Meta>()
  for (const { path, task } of tasks) {
    const metaPath = path.replace(/\.jsonl$/, '.meta.json')
    const meta = task === undefined || !existsSync(metaPath) ? undefined : parsedRow(readFileSync(metaPath, 'utf8'))
    if (task === undefined || typeof meta?.['toolUseId'] !== 'string') continue
    metas.set(meta['toolUseId'], { task, title: typeof meta['description'] === 'string' ? meta['description'] : '', agentType: typeof meta['agentType'] === 'string' ? meta['agentType'] : 'general-purpose', call: meta['toolUseId'] })
  }
  return metas
}

function taskData(meta: Meta, at: string, session: SessionId, parent?: AgentId): TaskData {
  return { id: meta.task, title: meta.title, ...ownerOfSpawn(meta.agentType, session), openedBy: meta.call, openedAt: at, ...(parent === undefined ? {} : { parent }) }
}

function saveChanges(history: History, writes: ShardWrites, session: SessionId, generation: number, current: Located, released: Located | undefined, changes: readonly SessionChange[]): void {
  const { catalog } = history
  for (const change of changes) {
    if (change.type === Message) {
      const { message } = change
      const { file, line, row } = released !== undefined && (message.id === released.row || message.id.startsWith(`${released.row}:`)) ? released : current
      const week = weekOf(message.at)
      const shard = writes.shard(week)
      catalog.query('insert into session_weeks (session, week) values (?, ?) on conflict do nothing').run(session, week)
      const part = message.id === row ? 0 : Number(message.id.slice(row.length + 1))
      const values = { $id: message.id, $session: nameId(shard, session), $task: nameId(shard, message.task ?? ''), $type: nameId(shard, message.type), $context: message.context, $turn: message.turn === undefined ? null : nameId(shard, message.turn), $agentType: message.agentType === undefined ? null : nameId(shard, message.agentType), $at: Date.parse(message.at) || 0, $file: file, $offset: line.offset, $length: line.length, $part: part, $built: generation, $source: storedOf(message) }
      const added = shard.query<{ row: number }, [typeof values]>('insert into messages (id, session, task, type, context, turn, agent_type, at, file, offset, length, part, built, source) values ($id, $session, $task, $type, $context, $turn, $agentType, $at, $file, $offset, $length, $part, $built, $source) on conflict (session, task, offset, part) do nothing returning row').get(values)
      const kept =
        added ??
        shard
          .query<{ row: number }, [typeof values]>('update messages set id = $id, type = $type, context = $context, turn = $turn, agent_type = $agentType, at = $at, file = $file, length = $length, built = $built, source = $source where session = $session and task = $task and offset = $offset and part = $part returning row')
          .get(values)
      if (kept === null) continue
      if (added === null) shard.query('delete from message_text where rowid = ?').run(kept.row)
      const text = searchText(message)
      if (text !== '') shard.query(`insert into message_text (rowid, ${textColumnOf(message.type)}) values (?, ?)`).run(kept.row, text)
    } else if (change.type === TurnStart) {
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
}

function storedOf(message: Unplaced): Uint8Array {
  const kept = message.type === ToolResult ? Object.fromEntries(Object.entries(message).filter(([key]) => key !== 'input' && key !== 'output' && key !== 'images')) : message.type === ToolCall ? { ...message, input: cappedStrings(message.input) } : message
  return Bun.zstdCompressSync(Buffer.from(JSON.stringify(kept)))
}

function cappedStrings(value: unknown): unknown {
  if (typeof value === 'string') return value.slice(0, storedChars)
  if (Array.isArray(value)) return value.map(cappedStrings)
  return isObject(value) ? Object.fromEntries(Object.entries(value).map(([key, each]) => [key, cappedStrings(each)])) : value
}

function textColumnOf(type: SessionMessage['type']): string {
  if (type === Prompt || type === Reply) return 'said'
  if (type === Note) return 'note'
  return type === ToolCall ? 'call' : 'other'
}

function readLines(path: string, from: number, to: number, onLine: (line: Line) => boolean): number {
  if (from >= to) return from
  let base = 0
  let reached = from
  for (const piece of piecesOf(path)) {
    const length = piece.to - piece.from
    const start = Math.max(from, base)
    const end = Math.min(to, base + length)
    if (start < end) {
      const reading = { isStopped: false }
      const ended = readFileLines(piece.path, piece.from + start - base, piece.from + end - base, base - piece.from, (line) => {
        reading.isStopped = !onLine(line)
        return !reading.isStopped
      })
      reached = ended + base - piece.from
      if (reading.isStopped) return reached
    }
    base += length
  }
  return reached
}

export function readFileLines(path: string, from: number, to: number, shift: number, onLine: (line: Line) => boolean): number {
  if (from >= to) return from
  const descriptor = openSync(path, 'r')
  const chunk = Buffer.alloc(chunkBytes)
  let carry = Buffer.alloc(0)
  let carried = 0
  const keep = (piece: Buffer) => {
    if (carried + piece.length > carry.length) {
      const grown = Buffer.alloc(Math.max(carry.length * 2, carried + piece.length))
      carry.copy(grown, 0, 0, carried)
      carry = grown
    }
    carried += piece.copy(carry, carried)
  }
  let lineStart = from
  let read = from
  try {
    while (read < to) {
      const count = readSync(descriptor, chunk, 0, Math.min(chunkBytes, to - read), read)
      if (count === 0) break
      read += count
      const bytes = chunk.subarray(0, count)
      let start = 0
      for (let stop = bytes.indexOf(10); stop >= 0; stop = bytes.indexOf(10, start)) {
        if (carried > 0) keep(bytes.subarray(start, stop))
        const line = carried > 0 ? carry.subarray(0, carried) : bytes.subarray(start, stop)
        carried = 0
        const offset = lineStart + shift
        lineStart += line.length + 1
        start = stop + 1
        if (line.length > 1 && !onLine({ bytes: line, offset, length: line.length })) return lineStart
      }
      if (start < count) keep(bytes.subarray(start))
    }
  } finally {
    closeSync(descriptor)
  }
  return lineStart
}

function wantedRow(line: Line): Raw | undefined {
  return wantedRows.some((marker) => line.bytes.includes(marker)) ? parsedRow(line.bytes.toString('utf8')) : undefined
}

function emptySummary(): Summary {
  return { startedAt: '', lastAt: '', project: '', cwd: '', model: '', title: '', customTitle: null, color: null, agentType: null, forkedFrom: null, isPrompted: 0, modelChoice: null, effortChoice: null, agentChoice: null }
}

function noteRow(summary: Summary, session: SessionId, raw: Raw): void {
  const at = typeof raw['timestamp'] === 'string' ? raw['timestamp'] : undefined
  if (at !== undefined && (summary.startedAt === '' || at < summary.startedAt)) summary.startedAt = at
  if (at !== undefined && at > summary.lastAt) summary.lastAt = at
  if (typeof raw['cwd'] === 'string') {
    if (summary.project === '') summary.project = raw['cwd']
    summary.cwd = raw['cwd']
  }
  if (raw['type'] === 'custom-title' && typeof raw['customTitle'] === 'string') summary.customTitle = raw['customTitle']
  if (raw['type'] === 'agent-color' && typeof raw['agentColor'] === 'string') summary.color = raw['agentColor']
  if (raw['type'] === 'agent-setting' && typeof raw['agentSetting'] === 'string') summary.agentType = raw['agentSetting']
  if (raw['type'] === settingsRow && typeof raw['model'] === 'string') summary.modelChoice = raw['model']
  if (raw['type'] === settingsRow && typeof raw['effort'] === 'string') summary.effortChoice = raw['effort']
  if (raw['type'] === settingsRow && typeof raw['agentType'] === 'string') summary.agentChoice = raw['agentType']
  const forked = isObject(raw['forkedFrom']) ? raw['forkedFrom']['sessionId'] : undefined
  if (typeof forked === 'string' && forked !== session) summary.forkedFrom = forked
  const row = rowOfLine(raw)
  if (row?.model !== undefined && row.model !== syntheticModel && row.type === 'assistant') summary.model = row.model
  if (row === undefined) return
  const chose = row.type === 'user' ? personChoiceOf(row.content) : undefined
  if (chose?.setting === 'model') summary.modelChoice = chose.value
  if (chose?.setting === 'effort') summary.effortChoice = chose.value
  for (const message of messagesOf(row, false)) {
    if (message.type === Command && message.name !== '' && row.type === 'user') {
      summary.isPrompted = 1
      if (summary.title === '') summary.title = `${message.name} ${message.args}`.trim()
    }
    if (message.type !== Prompt) continue
    summary.isPrompted = 1
    if (summary.title === '' && message.from.type === Person) summary.title = firstLine(message.text)
  }
}

const personChoice = /^<command-name>\/(model|effort)<\/command-name>[\s\S]*?<command-args>([^<]+)<\/command-args>/

function personChoiceOf(content: unknown): { readonly setting: string; readonly value: string } | undefined {
  const first = Array.isArray(content) ? content[0] : undefined
  const found = isObject(first) && typeof first['text'] === 'string' ? personChoice.exec(first['text']) : null
  return found === null || found[1] === undefined || found[2] === undefined ? undefined : { setting: found[1], value: found[2].trim() }
}

function saveSummary(db: Database, session: SessionId, summary: Summary): void {
  db.query(
    `update sessions set
       started_at = case when ?1 = '' then started_at when started_at = '' or started_at > ?1 then ?1 else started_at end,
       last_at = case when ?2 > last_at then ?2 else last_at end,
       project = case when project = '' then ?3 else project end,
       cwd = case when ?4 = '' then cwd else ?4 end,
       model = case when ?5 = '' then model else ?5 end,
       title = case when title = '' then ?6 else title end,
       custom_title = coalesce(?7, custom_title),
       color = coalesce(?8, color),
       forked_from = coalesce(?9, forked_from),
       is_prompted = max(is_prompted, ?10),
       agent_type = coalesce(?12, agent_type),
       model_choice = coalesce(?13, model_choice),
       effort_choice = coalesce(?14, effort_choice),
       agent_choice = coalesce(?15, agent_choice)
     where id = ?11`,
  ).run(summary.startedAt, summary.lastAt, summary.project, summary.cwd, summary.model, summary.title, summary.customTitle, summary.color, summary.forkedFrom, summary.isPrompted, session, summary.agentType, summary.modelChoice, summary.effortChoice, summary.agentChoice)
  const kept = keptRepositories.get(session)
  if (kept !== undefined) db.query('update sessions set repository = ?1, repository_url = ?2, repository_root = ?3 where id = ?4 and (repository is not ?1 or repository_url is not ?2 or repository_root is not ?3)').run(kept.repository, kept.repositoryUrl, kept.root ?? null, session)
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

function summarize(db: Database, main: Transcript, size: number): boolean {
  const known = db.query<{ title: string; summarized_size: number | null }, [string]>('select title, summarized_size from sessions where id = ?').get(main.session)
  if (known?.summarized_size === size) return false
  const summary = emptySummary()
  const isTitled = known !== null && known.title !== ''
  let reached = known?.summarized_size ?? 0
  if (!isTitled) {
    reached = readLines(main.path, reached, size, (line) => {
      const raw = wantedRow(line)
      if (raw !== undefined) noteRow(summary, main.session, raw)
      return summary.title === ''
    })
  }
  const tail = Math.max(reached, size - tailBytes)
  let isPartial = tail > reached
  readLines(main.path, tail, size, (line) => {
    const raw = isPartial ? undefined : wantedRow(line)
    isPartial = false
    if (raw !== undefined) noteRow(summary, main.session, raw)
    return true
  })
  db.transaction(() => {
    db.query('insert into sessions (id, folder) values (?, ?) on conflict (id) do nothing').run(main.session, main.folder)
    saveSummary(db, main.session, summary)
    db.query('update sessions set summarized_size = ? where id = ?').run(isTitled || summary.title !== '' ? size : reached, main.session)
  }).immediate()
  return true
}

function forgetDeleted(history: History, under?: readonly string[]): SessionId[] {
  const { catalog } = history
  const given = new Set(under)
  const isGivenOrInside = (path: string): boolean => given.has(path) || (dirname(path) !== path && isGivenOrInside(dirname(path)))
  const isUnder = (path: string) => under === undefined || isGivenOrInside(path)
  const named = under === undefined ? undefined : { files: under.filter((path) => path.endsWith('.jsonl')), folders: under.filter((path) => !path.endsWith('.jsonl')) }
  const fileRows = named === undefined ? catalog.query<{ id: number; path: string; session: string }, []>('select id, path, session from files').all() : [
    ...catalog.query<{ id: number; path: string; session: string }, [string]>('select id, path, session from files where path in (select value from json_each(?))').all(JSON.stringify(named.files)),
    ...named.folders.flatMap((folder) => catalog.query<{ id: number; path: string; session: string }, [string, string]>('select id, path, session from files where path > ? and path < ?').all(`${folder}${sep}`, `${folder}${String.fromCharCode(sep.charCodeAt(0) + 1)}`)),
  ]
  const sessionRows = named === undefined ? catalog.query<{ id: string; folder: string }, []>('select id, folder from sessions').all() : [
    ...catalog.query<{ id: string; folder: string }, [string]>('select id, folder from sessions where id in (select value from json_each(?))').all(JSON.stringify(named.files.map((path) => basename(path, '.jsonl')))),
    ...named.folders.flatMap((folder) => catalog.query<{ id: string; folder: string }, [string, string, string]>('select id, folder from sessions where folder = ? or (folder > ? and folder < ?)').all(folder, `${folder}${sep}`, `${folder}${String.fromCharCode(sep.charCodeAt(0) + 1)}`)),
  ]
  const files = [...new Map(fileRows.map((file) => [file.id, file])).values()].filter((file) => isUnder(file.path))
  const sessions = [...new Map(sessionRows.map((session) => [session.id, session])).values()].filter((session) => isUnder(join(session.folder, `${session.id}.jsonl`)))
  const listings = new Map<string, ReadonlySet<string>>()
  const exists = (path: string) => {
    const folder = dirname(path)
    const names = listings.get(folder) ?? new Set(existsSync(folder) ? readdirSync(folder) : [])
    listings.set(folder, names)
    return names.has(basename(path))
  }
  const gone = files.filter((file) => !exists(file.path))
  const ended = sessions.filter((session) => !exists(join(session.folder, `${session.id}.jsonl`)))
  if (gone.length === 0 && ended.length === 0) return []
  for (const session of ended) removeSession(history, SessionId.parse(session.id))
  const writes = shardWrites(history)
  catalog.exec('begin immediate')
  try {
    for (const file of gone) {
      const session = SessionId.parse(file.session)
      for (const week of sessionWeeks(catalog, session)) writes.forget(week, session, `m.file = ${file.id}`)
      catalog.query('delete from files where id = ?').run(file.id)
    }
    writes.commit()
    catalog.exec('commit')
  } catch (error) {
    writes.rollback()
    if (catalog.inTransaction) catalog.exec('rollback')
    throw error
  }
  return [...ended, ...gone].map((each) => SessionId.parse('folder' in each ? each.id : each.session))
}

export function removeSession(history: History, session: SessionId): void {
  const writes = shardWrites(history)
  history.catalog.exec('begin immediate')
  try {
    forgetSession(history, session, writes)
    history.catalog.query('delete from session_weeks where session = ?').run(session)
    history.catalog.query('delete from files where session = ?').run(session)
    history.catalog.query('delete from sessions where id = ?').run(session)
    writes.commit()
    history.catalog.exec('commit')
  } catch (error) {
    writes.rollback()
    if (history.catalog.inTransaction) history.catalog.exec('rollback')
    throw error
  }
}

function forgetSession(history: History, session: SessionId, writes: ShardWrites): void {
  const { catalog } = history
  for (const week of sessionWeeks(catalog, session)) writes.forget(week, session)
  for (const table of ['turns', 'contexts', 'tasks', 'replies']) catalog.query(`delete from ${table} where session = ?`).run(session)
  catalog.query('update files set offset = 0 where session = ?').run(session)
  catalog.query('update sessions set state = null where id = ?').run(session)
}

function forgetTask(history: History, session: SessionId, task: string, writes: ShardWrites): void {
  const { catalog } = history
  for (const week of sessionWeeks(catalog, session)) writes.forget(week, session, `m.task = (select id from names where name = ${sqlText(task)})`)
  for (const table of ['turns', 'contexts', 'replies']) catalog.query(`delete from ${table} where session = ? and task = ?`).run(session, task)
  catalog.query('update files set offset = 0 where session = ? and task = ?').run(session, task)
  const state = stateOf(catalog, session)
  const owner = state?.tasks[task]
  const started = catalog.query<{ context: number }, [string, string]>('select context from tasks where session = ? and id = ?').get(session, task)
  if (state === undefined || owner === undefined || started === null) return
  const { contextOpenedAt, ...rest } = owner
  const restarted = { ...state, tasks: { ...state.tasks, [task]: { ...rest, context: started.context } }, taskTurns: Object.fromEntries(Object.entries(state.taskTurns).filter(([each]) => each !== task)) }
  catalog.query('update sessions set state = ? where id = ?').run(JSON.stringify(restarted), session)
}

function sqlText(text: string): string {
  return `'${text.replaceAll("'", "''")}'`
}

function checkForks(history: History, folders: readonly string[]): SessionId[] {
  const { catalog } = history
  const unchecked = catalog
    .query<{ id: string; started_at: string }, string[]>(`select id, started_at from sessions s where folder in (${foldersMarks(folders.length)}) and is_fork_checked = 0 and exists (select 1 from session_weeks where session = s.id)`)
    .all(...folders)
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

type SessionRow = { id: string; folder: string; project: string; cwd: string; model: string; title: string; custom_title: string | null; color: string | null; agent_type: string | null; started_at: string; last_at: string; forked_from: string | null; metadata: string | null; repository: string | null; repository_url: string | null; repository_root: string | null; model_choice: string | null; effort_choice: string | null; agent_choice: string | null }

const agentFields = (row: SessionRow): { readonly agentType?: string } => {
  const agentType = row.agent_choice ?? row.agent_type
  return agentType === null ? {} : { agentType }
}

const sessionColumns = `id, folder, project, cwd, model, title, custom_title, nullif(color, 'default') as color, agent_type, started_at, last_at, forked_from, metadata, repository, repository_url, repository_root, model_choice, effort_choice, agent_choice`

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

function sessionDataOf(row: SessionRow, running: ReadonlySet<string>, lastTurn: SessionData['lastTurn']): IndexedSession {
  const { harness, parent, forkedFrom, isHeadless, metadata, settings } = metadataOfRow(row.metadata)
  return { id: SessionId.parse(row.id), title: row.custom_title ?? row.title, ...(row.color === null ? {} : { color: row.color }), project: row.project, cwd: row.cwd || row.project, transcriptPath: join(row.folder, `${row.id}.jsonl`), model: row.model_choice ?? row.model, harness, ...(parent === undefined ? {} : { parent }), isHeadless, metadata, ...(settings === undefined ? {} : { settings }), ...(row.effort_choice !== null ? { effort: row.effort_choice } : typeof settings?.['effort'] === 'string' ? { effort: settings['effort'] } : {}), startedAt: row.started_at, lastAt: row.last_at, ...(row.forked_from !== null ? { forkedFrom: SessionId.parse(row.forked_from) } : forkedFrom === undefined ? {} : { forkedFrom }), ...agentFields(row), isRunning: running.has(row.id), ...(row.repository === null ? {} : { repository: row.repository }), ...(row.repository_url === null ? {} : { repositoryUrl: row.repository_url }), ...(row.repository_root === null ? {} : { root: row.repository_root }), ...(row.model_choice === null && row.effort_choice === null && row.agent_choice === null ? {} : { chosen: { ...(row.model_choice === null ? {} : { model: row.model_choice }), ...(row.effort_choice === null ? {} : { effort: row.effort_choice }), ...(row.agent_choice === null ? {} : { agentType: row.agent_choice }) } }), ...(lastTurn === undefined ? {} : { lastTurn }) }
}

export function listSessions(history: History, scope: Scope): IndexedSession[] {
  const { catalog } = history
  const folders = scope.everyProject ? [] : [folderOf(scope.project), scopeRepository(history, scope)]
  const held = scope.held ?? []
  const unheld = new Set((scope.harnessRunning ?? []).filter((session) => !held.includes(session)))
  const running = new Set([...unheld, ...held])
  const inFolder = scope.everyProject ? '' : '(folder = ? or repository = ?) and'
  const wanted = scope.metadata ?? {}
  const ids = scope.running === true ? [...running] : []
  const onlyRunning = scope.running === true ? `id in (${foldersMarks(ids.length)}) and` : ''
  const rows = catalog
    .query<SessionRow, string[]>(`select ${sessionColumns} from sessions where ${inFolder} ${onlyRunning} last_at >= ? and (is_prompted = 1 or custom_title is not null or json_extract(metadata, '$.parent') is not null) order by last_at desc`)
    .all(...folders, ...ids, scope.since ?? '')
    .filter((row) => Object.keys(wanted).length === 0 || holdsMetadata(metadataOfRow(row.metadata).metadata, wanted))
  const lastTurns = answeredTurnsOf(history, rows.flatMap((row) => (unheld.has(row.id) ? [row.id] : [])))
  return rows.map((row) => sessionDataOf(row, running, lastTurns.get(SessionId.parse(row.id))))
}

export function getSession(history: History, request: { readonly session: SessionId; readonly project: string; readonly held: readonly string[]; readonly harnessRunning?: readonly string[] }): IndexedSession | undefined {
  const folder = sessionFolder(request.session, request.project)
  if (folder === undefined) return undefined
  const unheld = new Set((request.harnessRunning ?? []).filter((session) => !request.held.includes(session)))
  const running = new Set([...unheld, ...request.held])
  const row = history.catalog.query<SessionRow, [string]>(`select ${sessionColumns} from sessions where id = ?`).get(request.session)
  return row === null ? undefined : sessionDataOf(row, running, answeredTurnsOf(history, unheld.has(row.id) ? [row.id] : []).get(SessionId.parse(row.id)))
}

function answeredTurnsOf(history: History, sessions: readonly string[]): ReadonlyMap<SessionId, NonNullable<SessionData['lastTurn']>> {
  if (sessions.length === 0) return new Map()
  const newest = history.catalog.query<{ prompt: string; closed_at: string | null }, [string]>("select prompt, closed_at from turns where session = ? and task = '' order by opened_at desc, rowid desc limit 1")
  const turns = sessions.flatMap((session) => {
    const turn = newest.get(session)
    return turn === null || turn.closed_at === null ? [] : [{ session, prompt: turn.prompt, closed_at: turn.closed_at }]
  })
  const places = turns.flatMap((turn) => placesOf(history, SessionId.parse(turn.session), '', `and ${named('turn', '$turn')} and ${named('type', '$type')}`, { $turn: turn.prompt, $type: Reply }, { last: 1, isKeyed: true }))
  const replies = messagesAt(history, places)
  const replyOf = new Map(replies.flatMap((message) => (message.type === Reply ? [[message.session, firstLine(message.text)] as const] : [])))
  return new Map(
    turns.map((turn) => {
      const session = SessionId.parse(turn.session)
      const reply = replyOf.get(session)
      return [session, { reason: 'answered', at: turn.closed_at, ...(reply === undefined ? {} : { reply }) }]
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
      ?.query<{ session: string; offset: number; part: number }, [Record<string, string>]>(
        `select o.name as session, own.offset, own.part from messages own
         join messages other on other.id = own.id and other.session != own.session and other.task = 0
         join names o on o.id = other.session
         where own.session = (select id from names where name = $session) and own.task = 0 and o.name in (select value from json_each($earlier))
         order by own.offset desc, own.part desc limit 64`,
      )
      .all({ $session: session, $earlier: JSON.stringify([...startOf.keys()]) })
    const [last] = found ?? []
    if (last === undefined) continue
    return (found ?? []).filter((each) => each.offset === last.offset && each.part === last.part).toSorted((first, second) => (startOf.get(first.session) ?? '').localeCompare(startOf.get(second.session) ?? ''))[0]?.session
  }
  return undefined
}

const placeColumns = 'm.row, m.id, s.name as session, t.name as task, m.context, u.name as turn, a.name as agent_type, m.file, m.offset, m.length, m.part'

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
  const found = sessionWeeks(history.catalog, session).flatMap((week) =>
    (
      history.shards
        .existing(week)
        ?.query<Omit<Place, 'week'>, [Params]>(`select ${placeColumns} from messages m ${placeNames} where ${named('session', '$session', isOrdered)} and ${named('task', '$task', isOrdered)} ${where} order by m.offset ${order}, m.part ${order}${limit === undefined ? '' : ` limit ${limit}`}`)
        .all({ ...params, $session: session, $task: task }) ?? []
    ).map((place) => ({ ...place, week })),
  )
  const sorted = found.toSorted((first, second) => first.offset - second.offset || first.part - second.part)
  if (take.first !== undefined) return sorted.slice(0, take.first)
  return take.last === undefined ? sorted : sorted.slice(-take.last)
}

export type MessagesRequest = { readonly session: SessionId; readonly project: string; readonly task?: SubagentId; readonly turn?: string; readonly after?: string; readonly limit?: number; readonly last?: number; readonly around?: string; readonly surrounding?: number }

export function readMessages(history: History, request: MessagesRequest): SessionMessage[] {
  if (request.around !== undefined) return messagesAround(history, request, request.around)
  const task = request.task ?? ''
  const after = request.after === undefined ? undefined : placesOf(history, request.session, task, 'and m.id = $after', { $after: request.after }, { first: 1, isKeyed: true })[0]
  if (request.after !== undefined && after === undefined) {
    if (request.limit === undefined) return []
    throw new Error(new StaleIndex({ [request.session]: [task] }).message)
  }
  const inTurn = request.turn === undefined ? '' : `and ${named('turn', '$turn')}`
  const past = after === undefined ? '' : 'and (m.offset, m.part) > ($offset, $part)'
  const params = { ...(request.turn === undefined ? {} : { $turn: request.turn }), ...(after === undefined ? {} : { $offset: after.offset, $part: after.part }) }
  return messagesAt(history, placesOf(history, request.session, task, `${inTurn} ${past}`, params, { ...(request.limit === undefined ? {} : { first: request.limit }), ...(request.last === undefined ? {} : { last: request.last }), isKeyed: request.turn !== undefined }))
}

function messagesAround(history: History, request: MessagesRequest, around: string): SessionMessage[] {
  const task = request.task ?? ''
  const [center] = placesOf(history, request.session, task, 'and m.id = $around', { $around: around }, { first: 1, isKeyed: true })
  if (center === undefined) throw new Error(`session ${request.session} has no message ${around}${task === '' ? '' : ` in task ${task}`}. read messages lists each message's id.`)
  const reach = request.surrounding ?? 3
  const at = { $offset: center.offset, $part: center.part }
  return messagesAt(history, [...placesOf(history, request.session, task, 'and (m.offset, m.part) <= ($offset, $part)', at, { last: reach + 1 }), ...placesOf(history, request.session, task, 'and (m.offset, m.part) > ($offset, $part)', at, { first: reach })])
}

export function readTurns(history: History, request: { readonly session: SessionId; readonly project: string; readonly task?: SubagentId; readonly context?: number; readonly last?: number }): TurnData[] {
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

function replyKeeper(catalog: Database, session: SessionId, isBackfill = false): (task: string, raw: Raw, changes: readonly SessionChange[]) => void {
  const keep = catalog.query('insert or replace into replies (session, id, task, device, at, model, input, output, cacheRead, cacheCreation, cacheCreationHour, isFast) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const ranOn = new Map<string, string | null>()
  const deviceOf = (task: string) => {
    const device = ranOn.get(task) ?? catalog.query<{ device: string | null }, [string, string]>("select json_extract(device, '$.id') as device from turns where session = ? and task = ? order by opened_at desc limit 1").get(session, task)?.device ?? null
    ranOn.set(task, device)
    return device
  }
  return (task, raw, changes) => {
    for (const change of changes) if (change.type === TurnStart) ranOn.set(change.turn.prompt.task ?? '', change.turn.device?.id ?? null)
    const counts = countsOfRow(raw)
    const message = raw['message']
    if (counts === undefined || raw['forkedFrom'] !== undefined || !isObject(message) || typeof message['id'] !== 'string' || typeof raw['timestamp'] !== 'string') return
    const ran = isBackfill ? catalog.query<{ device: string | null }, [string, string, string]>("select json_extract(device, '$.id') as device from turns where session = ? and task = ? and opened_at <= ? order by opened_at desc limit 1").get(session, task, raw['timestamp'])?.device ?? null : deviceOf(task)
    keep.run(session, message['id'], task, ran, raw['timestamp'], counts.model, counts.input, counts.output, counts.cacheRead, counts.cacheCreation, counts.cacheCreationHour, counts.isFast)
  }
}

export function readReplies(history: History, { since, until, device, limit = -1 }: { readonly since: string; readonly until: string; readonly device: string; readonly limit?: number }): ReplyUsage[] {
  return history.catalog.query<ReplyUsage, [string, string, string, number]>('select id, session, task, at, model, input, output, cacheRead, cacheCreation, cacheCreationHour, isFast from replies where at >= ? and at < ? and (device is null or device = ?) order by at limit ?').all(since, until, device, limit)
}

export type Opening = { readonly at: string; readonly prompts: readonly { readonly prompt: Prompt; readonly isFirst: boolean }[] }

type OpeningPlace = Place & { readonly type: string; readonly at: number }

export function readOpenings(history: History, request: { readonly session: SessionId; readonly project: string; readonly since: string; readonly until?: string }): Opening[] {
  const { session, since, until } = request
  const first = history.catalog.query<{ prompt: string }, [string]>("select prompt from turns where session = ? and task = '' order by opened_at limit 1").get(session)?.prompt
  const before = history.catalog.query<{ prompt: string }, [string, string]>("select prompt from turns where session = ? and task = '' and opened_at <= ? order by opened_at desc limit 1").get(session, since)?.prompt
  const from = before === undefined ? undefined : placesOf(history, session, '', 'and m.id = $prompt', { $prompt: before }, { isKeyed: true })[0]
  const rows = sessionWeeks(history.catalog, session)
    .flatMap((week) =>
      (
        history.shards
          .existing(week)
          ?.query<Omit<OpeningPlace, 'week'>, [Params]>(`select ${placeColumns}, k.name as type, m.at from messages m ${placeNames} join names k on k.id = +m.type where ${named('session', '$session')} and m.task = 0 and m.offset >= $from and m.at <= $until and k.name in ('${Prompt}', '${Note}', '${Reply}', '${ToolCall}') order by m.offset, m.part`)
          .all({ $session: session, $from: from?.offset ?? 0, $until: until === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(until) }) ?? []
      ).map((row) => ({ ...row, week })),
    )
    .toSorted((one, other) => one.offset - other.offset || one.part - other.part)
  const isOpener = (row: OpeningPlace) => (row.type === Prompt ? row.turn === row.id : row.type === Note && row.turn === null)
  const messages = new Map(messagesAt(history, rows.filter(isOpener)).map((message) => [message.id as string, message]))
  const openings: { at: string; offset: number; prompts: { prompt: Prompt; isFirst: boolean }[]; isAnswered: boolean }[] = []
  const lines = lineReader(history.catalog)
  const promptsOf = (row: OpeningPlace): Opening['prompts'] | undefined => {
    const message = isOpener(row) ? messages.get(row.id) : undefined
    if (message?.type === Prompt) return [{ prompt: message, isFirst: message.id === first }]
    if (message?.type !== Note || message.from.type !== Subagent || message.from.openedBy === undefined) return undefined
    const call = callBefore(history, session, row, message.from.openedBy, lines)
    if (call === undefined) return []
    const opened = openings.findLast(({ offset }) => offset <= call.offset)
    return opened?.prompts ?? readOpenings(history, { session, project: request.project, since: call.at, until: call.at }).at(-1)?.prompts ?? []
  }
  try {
    for (const row of rows) {
      const last = openings.at(-1)
      const prompts = promptsOf(row)
      if (prompts === undefined) {
        if (last !== undefined && row.type !== Note) last.isAnswered = true
      } else if (last === undefined || last.isAnswered) openings.push({ at: new Date(row.at).toISOString(), offset: row.offset, prompts: [...prompts], isAnswered: false })
      else last.prompts.push(...prompts)
    }
  } finally {
    lines.close()
  }
  return openings.map(({ at, prompts }) => ({ at, prompts }))
}

function callBefore(history: History, session: SessionId, report: OpeningPlace, callId: string, lines: ReturnType<typeof lineReader>): { readonly offset: number; readonly at: string } | undefined {
  let before = report
  for (let last = callSearchRows; ; last *= 4) {
    const calls = placesOf(history, session, '', `and (m.offset, m.part) < ($offset, $part) and ${named('type', '$type', false)}`, { $offset: before.offset, $part: before.part, $type: ToolCall }, { last })
    for (const place of calls.toReversed()) {
      const call = lines.messages(place)?.[place.part]
      if (call?.type === ToolCall && call.callId === callId) return { offset: place.offset, at: call.at }
    }
    const [earliest] = calls
    if (earliest === undefined) return undefined
    before = { ...report, offset: earliest.offset, part: earliest.part }
  }
}

export function readContexts(history: History, request: { readonly session: SessionId; readonly project: string; readonly task?: SubagentId }): ContextData[] {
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

export function readTasks(history: History, request: { readonly session: SessionId; readonly project: string; readonly task?: SubagentId; readonly isNested?: boolean }): TaskData[] {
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

export function readState(history: History, request: { readonly session: SessionId; readonly project: string }): ConversationState {
  const transcripts = sessionTranscripts(request.session, request.project)
  const { catalog } = history
  const [saved, indexed] = catalog.transaction(() => [stateOf(catalog, request.session), offsetsOf(catalog)] as const)()
  const isRewritten = transcripts.some((transcript) => (indexed.get(transcript.path) ?? 0) > sizeOf(transcript.path))
  const conversation = createConversation((isRewritten ? undefined : saved) ?? emptyConversation(request.session))
  let chosen = isRewritten ? undefined : (catalog.query<{ agentType: string | null }, [string]>('select agent_choice as agentType from sessions where id = ?').get(request.session)?.agentType ?? undefined)
  stepThrough(conversation, transcripts, isRewritten ? new Map() : indexed, ({ transcript, raw }) => {
    if (transcript.task === undefined && raw['type'] === settingsRow && typeof raw['agentType'] === 'string') chosen = raw['agentType']
  })
  const { state } = conversation
  const goal = savedGoal(request.session)
  return { ...state, ...(chosen === undefined ? {} : { agentType: chosen }), ...(goal === undefined ? {} : { goal }) }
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

export function readGoal(history: History, request: { readonly session: SessionId; readonly project: string; readonly task?: SubagentId }): GoalData {
  if (request.task === undefined) return { text: readState(history, request).goal ?? '' }
  const saved = savedGoal(request.task)
  if (saved !== undefined) return { text: saved }
  const [first] = readTurns(history, request)
  return { text: first?.prompt.text ?? '' }
}

export function readUsage(request: { readonly session: SessionId; readonly project: string; readonly task?: SubagentId }): Usage {
  const transcripts = sessionTranscripts(request.session, request.project)
  const child = request.task === undefined ? undefined : SessionId.parse(request.task)
  const transcript = transcripts.find((each) => each.task === request.task) ?? (child !== undefined && hasTranscript(child, request.project) ? sessionTranscripts(child, request.project)[0] : undefined)
  if (transcript === undefined) throw new Error(`Session ${request.session} has no task ${request.task ?? ''}.`)
  const size = sizeOf(transcript.path)
  let usage: Usage | undefined
  let tail = Math.max(0, size - tailBytes)
  while (usage === undefined) {
    let isPartial = tail > 0
    readLines(transcript.path, tail, size, (line) => {
      const raw = isPartial ? undefined : parsedRow(line.bytes.toString('utf8'))
      isPartial = false
      usage = usageOfRow(raw) ?? usage
      return true
    })
    if (tail === 0) break
    tail = Math.max(0, tail - tailBytes)
  }
  return usage ?? { model: '', contextWindow: {} }
}

function countsOfRow(raw: Raw | undefined): Pick<ReplyUsage, 'model' | 'input' | 'output' | 'cacheRead' | 'cacheCreation' | 'cacheCreationHour' | 'isFast'> | undefined {
  const message = raw?.['type'] === 'assistant' && isObject(raw['message']) ? raw['message'] : undefined
  const counts = message !== undefined && isObject(message['usage']) ? message['usage'] : undefined
  if (message === undefined || counts === undefined || typeof message['model'] !== 'string' || message['model'] === syntheticModel) return undefined
  const count = (key: string, of = counts) => (typeof of[key] === 'number' ? of[key] : 0)
  const written = isObject(counts['cache_creation']) ? counts['cache_creation'] : {}
  return { model: message['model'], input: count('input_tokens'), output: count('output_tokens'), cacheRead: count('cache_read_input_tokens'), cacheCreation: count('cache_creation_input_tokens'), cacheCreationHour: count('ephemeral_1h_input_tokens', written), isFast: counts['speed'] === 'fast' ? 1 : 0 }
}

export function usageOfRow(raw: Raw | undefined): Usage | undefined {
  const counts = countsOfRow(raw)
  return counts === undefined ? undefined : { model: counts.model, contextWindow: { tokenCount: counts.input + counts.cacheCreation + counts.cacheRead + counts.output } }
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
    record.isAgent === true ? { sql: `and ${named('task', '$task')}`, params: { $task: record.task ?? '' } } : tasks === undefined ? undefined : { sql: 'and t.name in (select value from json_each($tasks))', params: { $tasks: JSON.stringify(tasks) } },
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

export type SearchQuery = { readonly all: string; readonly any?: string; readonly words: readonly string[] }

const operators: readonly string[] = ['AND', 'OR', 'NOT', '(', ')']

export function searchQuery(text: string): SearchQuery {
  const pieces = text.match(/-?"[^"]*"?|[()]|[^\s()"]+/g) ?? []
  const kept: string[] = []
  const left: string[] = []
  const words: string[] = []
  let isPlain = true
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
    const phrase = `"${term}"${isPrefix ? '*' : ''}`
    if (isLeft) {
      left.push(`NOT ${phrase}`)
      isPlain = false
    } else {
      kept.push(phrase)
      words.push(term)
    }
  }
  if (words.length === 0) throw new Error('cmod sessions search takes at least one word to find. Words are ANDed, and OR, NOT, -word, "a phrase", prefix*, and parentheses work.')
  const all = [...kept, ...left].join(' ')
  return { all, ...(isPlain && kept.length > 1 ? { any: kept.join(' OR ') } : {}), words }
}

type Ranked = Place & { readonly score: number; readonly at: number }

export function searchMessages(history: History, text: string, scope: SearchScope): SessionMessage[] {
  const query = searchQuery(text)
  const { catalog } = history
  const session = scope.record?.session
  const record = recordFilter(history, scope.record ?? {})
  const sessionSets = [
    scope.everyProject || session !== undefined ? undefined : catalog.query<{ id: string }, [string, string]>('select id from sessions where folder = ? or repository = ?').all(folderOf(scope.project), scopeRepository(history, scope)).map((row) => row.id),
    scope.running === true ? [...(scope.harnessRunning ?? [])] : undefined,
    Object.keys(scope.metadata ?? {}).length === 0 ? undefined : sessionsHolding(catalog, scope.metadata ?? {}),
  ].filter((each) => each !== undefined)
  const allowed = sessionSets.reduce<string[] | undefined>((kept, each) => (kept === undefined ? each : kept.filter((id) => each.includes(id))), undefined)
  const inSessions: Filter = allowed === undefined ? { sql: '', params: {} } : { sql: 'and s.name in (select value from json_each($allowed))', params: { $allowed: JSON.stringify(allowed) } }
  const sinceMs = scope.since === undefined || scope.since === '' ? 0 : Date.parse(scope.since)
  const filters = `${inSessions.sql} ${record.sql} and m.at >= $since`
  const params = { ...inSessions.params, ...record.params, $since: sinceMs }
  const matching = <Row>(shard: Database, sql: string, match: string, more: Params = {}) => {
    try {
      return shard.query<Row, [Params]>(sql).all({ ...params, ...more, $match: match })
    } catch (error) {
      if (error instanceof SQLiteError && /fts5/i.test(error.message)) throw new Error(`cmod sessions search could not read ${JSON.stringify(text)}: ${error.message}. Words are ANDed, and OR, NOT, -word, "a phrase", prefix*, and parentheses work.`)
      throw error
    }
  }
  const from = (window: string) => `(select rowid, rank as score from message_text where message_text match $match and rank match '${textRank}' order by rank limit ${window}) f join messages m on m.row = f.rowid ${placeNames}`
  const weeks = (session === undefined ? history.shards.weeks() : sessionWeeks(catalog, session)).filter((week) => weekEndMs(week) > sinceMs)
  const shards = weeks.flatMap((week) => {
    const shard = history.shards.existing(week)
    return shard === undefined ? [] : [{ week, shard }]
  })
  const { any } = query
  const counted = (match: string) => shards.reduce((sum, { shard }) => sum + (matching<{ found: number }>(shard, `select count(*) as found from (select 1 from ${from('-1')} where 1 ${filters} limit ${fallbackHits})`, match)[0]?.found ?? 0), 0)
  const match = any !== undefined && counted(query.all) < fallbackHits ? any : query.all
  const before = scope.before
  const cursor = before === undefined ? undefined : shards.flatMap(({ week, shard }) => matching<Ranked>(shard, `select ${placeColumns}, f.score, m.at from ${from('-1')} where s.name = $cursorSession and m.id = $cursorId limit 1`, match, { $cursorSession: before.session, $cursorId: before.id }).map((found) => ({ ...found, week })))[0]
  if (before !== undefined && cursor === undefined) throw new Error(`No message ${before.id} of session ${before.session} matches ${JSON.stringify(text)}.`)
  const limit = scope.limit ?? searchLimit
  const found = shards.flatMap(({ week, shard }) => {
    const tie = cursor === undefined ? '' : week < cursor.week ? '1' : week > cursor.week ? '0' : 'm.row < $row'
    const after = cursor === undefined ? '' : `and (f.score > $score or (f.score = $score and (m.at < $at or (m.at = $at and ${tie}))))`
    const more = { $limit: limit, ...(cursor === undefined ? {} : { $score: cursor.score, $at: cursor.at, $row: cursor.row }) }
    const total = matching<{ found: number }>(shard, 'select count(*) as found from message_text where message_text match $match', match)[0]?.found ?? 0
    const ranked = (window: number): Ranked[] => {
      const places = matching<Omit<Ranked, 'week'>>(shard, `select ${placeColumns}, f.score, m.at from ${from(String(window))} where 1 ${filters} ${after} order by f.score, m.at desc, m.row desc limit $limit`, match, more)
      return places.length >= limit || window >= total ? places.map((place) => ({ ...place, week })) : ranked(window * 4)
    }
    return ranked(Math.max(rankedWindow, limit * 8))
  })
  const best = found.toSorted((first, second) => first.score - second.score || second.at - first.at || second.week.localeCompare(first.week) || second.row - first.row).slice(0, limit)
  return messagesAt(history, best)
}

export type SessionsFollower = { look(): void; step(session?: string): void }

export function followSessions(history: History, { sessions, isEveryRunning, running }: { readonly sessions: readonly SessionId[]; readonly isEveryRunning: boolean; readonly running: () => readonly Running[] }, project: string, onChange: (session: SessionId, change: SessionChange, isInProject: boolean) => void): SessionsFollower {
  const own = process.env['CLAUDE_CODE_SESSION_ID']
  const began = Date.now()
  const runningIn = (folder: string) => running().filter((each) => isIn(each, folder) || existsSync(join(folderOf(folder), `${each.session}.jsonl`)))
  const runningAtStart = new Set(isEveryRunning ? runningIn(project).map((each) => each.session) : [])
  const followed = new Map<string, () => void>()
  const add = (session: SessionId, since?: number) => {
    if (followed.has(session) || session === own) return
    const isInProject = runningIn(project).some((each) => each.session === session) || existsSync(join(folderOf(project), `${session}.jsonl`))
    const step = followSession(history, session, project, (change) => onChange(session, change, isInProject), since)
    followed.set(session, step)
    step()
  }
  for (const session of sessions) add(session)
  return {
    look() {
      if (isEveryRunning) for (const { session, startedAt } of runningIn(project)) add(session, runningAtStart.has(session) ? undefined : (Date.parse(startedAt) || began))
    },
    step(session) {
      for (const [each, step] of followed) if (session === undefined || session === each) step()
    },
  }
}

function followSession(history: History, session: SessionId, project: string, onChange: (change: SessionChange) => void, since: number | undefined): () => void {
  let conversation: Conversation | undefined
  let offsets = new Map<string, number>()
  const transcripts = () => {
    const folder = sessionFolder(session, project)
    if (folder === undefined) return []
    const main = { path: join(folder, `${session}.jsonl`), folder, session, task: undefined }
    return [main, ...taskTranscripts(main)]
  }
  return () => {
    if (conversation === undefined && since !== undefined) conversation = createConversation(emptyConversation(session))
    if (conversation === undefined) {
      const found = transcripts()
      readSession(history, found)
      const { catalog } = history
      const [state, indexed] = catalog.transaction(() => [stateOf(catalog, session), offsetsOf(catalog)] as const)()
      conversation = createConversation(found.length === 0 ? emptyConversation(session) : (state ?? emptyConversation(session)))
      offsets = indexed
      return
    }
    const reached = stepThrough(conversation, transcripts(), offsets, ({ transcript, raw, changes }) => {
      if (since !== undefined && typeof raw['timestamp'] === 'string' && Date.parse(raw['timestamp']) < since) return
      for (const change of changes) onChange(change)
      const usage = transcript.task === undefined ? usageOfRow(raw) : undefined
      if (usage !== undefined) onChange({ type: UsageChange, usage })
    })
    for (const [path, offset] of reached ?? []) offsets.set(path, offset)
  }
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

function messagesAt(history: History, places: readonly Place[]): SessionMessage[] {
  const lines = lineReader(history.catalog)
  try {
    const messages: SessionMessage[] = []
    const stale = new Map<string, Set<string>>()
    for (const place of places) {
      const unplaced = lines.messages(place)?.[place.part]
      if (unplaced === undefined || unplaced.id !== place.id) stale.set(place.session, (stale.get(place.session) ?? new Set()).add(place.task))
      else messages.push({ ...unplaced, ...(unplaced.type === ToolResult ? callOf(history, lines, place, unplaced.callId, messages) : {}), session: SessionId.parse(place.session), context: place.context, ...(place.turn === null ? {} : { turn: MessageId.parse(place.turn) }), ...(place.task === '' ? {} : { task: SubagentId.parse(place.task) }), ...(place.agent_type === null ? {} : { agentType: place.agent_type }) })
    }
    if (stale.size > 0) throw new StaleIndex(Object.fromEntries([...stale].map(([session, tasks]) => [session, [...tasks]])))
    return messages
  } finally {
    lines.close()
  }
}

export function forgetStale(history: History, stale: Stale): void {
  const writes = shardWrites(history)
  history.catalog.exec('begin immediate')
  try {
    for (const [session, tasks] of Object.entries(stale)) {
      if (tasks.includes('')) forgetSession(history, SessionId.parse(session), writes)
      else for (const task of tasks) forgetTask(history, SessionId.parse(session), task, writes)
    }
    writes.commit()
    history.catalog.exec('commit')
  } catch (error) {
    writes.rollback()
    if (history.catalog.inTransaction) history.catalog.exec('rollback')
    throw error
  }
}

function callOf(history: History, lines: ReturnType<typeof lineReader>, place: Place, callId: string, read: readonly SessionMessage[]): Pick<ToolCall, 'name' | 'input' | 'cwd'> | undefined {
  const isTheCall = (message: { readonly type: string } | undefined): message is Pick<ToolCall, 'type' | 'callId' | 'name' | 'input' | 'cwd'> => message?.type === ToolCall && (message as ToolCall).callId === callId
  for (let index = read.length - 1; index >= 0; index -= 1) {
    const each = read[index]
    if (isTheCall(each)) return { name: each.name, input: each.input, cwd: each.cwd }
  }
  const earlier = placesOf(history, SessionId.parse(place.session), place.task, 'and (m.offset, m.part) < ($offset, $part)', { $offset: place.offset, $part: place.part }, { last: callSearchRows })
  for (const each of earlier.toReversed()) {
    const call = lines.messages(each)?.[each.part]
    if (isTheCall(call)) return { name: call.name, input: call.input, cwd: call.cwd }
  }
  return undefined
}

const callSearchRows = 64

function lineReader(db: Database): { messages(place: Pick<Place, 'file' | 'offset' | 'length' | 'task'>): readonly Unplaced[] | undefined; close(): void } {
  const descriptors = new Map<string, number>()
  const parsed = new Map<string, readonly Unplaced[] | undefined>()
  const pathOf = db.query<{ path: string }, [number]>('select path from files where id = ?')
  const pieces = new Map<number, readonly (Piece & { readonly base: number })[]>()
  const read = (file: number, offset: number, length: number) => {
    if (!pieces.has(file)) {
      const path = pathOf.get(file)?.path
      let base = 0
      pieces.set(
        file,
        path === undefined
          ? []
          : piecesOf(path).map((piece) => {
              const placed = { ...piece, base }
              base += piece.to - piece.from
              return placed
            }),
      )
    }
    const piece = pieces.get(file)?.find((each) => offset >= each.base && offset < each.base + each.to - each.from)
    if (piece === undefined || !existsSync(piece.path)) return undefined
    if (!descriptors.has(piece.path)) descriptors.set(piece.path, openSync(piece.path, 'r'))
    const descriptor = descriptors.get(piece.path) as number
    const buffer = Buffer.allocUnsafe(length)
    const count = readSync(descriptor, buffer, 0, length, piece.from + offset - piece.base)
    return buffer.toString('utf8', 0, count)
  }
  return {
    messages({ file, offset, length, task }) {
      const key = `${file}:${offset}`
      if (!parsed.has(key)) {
        const raw = parsedRow(read(file, offset, length) ?? '')
        const row = raw === undefined ? undefined : rowOfLine(raw)
        parsed.set(key, row === undefined ? undefined : messagesOf(row, task !== ''))
      }
      return parsed.get(key)
    },
    close() {
      for (const descriptor of descriptors.values()) closeSync(descriptor)
    },
  }
}

function parsedRow(line: string): Raw | undefined {
  try {
    const value: unknown = JSON.parse(line)
    return isObject(value) ? value : undefined
  } catch (error) {
    if (error instanceof SyntaxError) return undefined
    throw error
  }
}

function scoped<Held extends Scope>(scope: Held): Held {
  if (scope.everyProject) return scope
  const hit = cachedRepository(scope.project)
  return hit === undefined ? scope : { ...scope, repository: hit.found?.repository ?? '' }
}
