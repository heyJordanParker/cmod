import { Database as Sqlite } from 'bun:sqlite'
import { randomBytes } from 'node:crypto'
import { chmodSync, rmSync } from 'node:fs'
import { isObject, type JsonValue } from '@cmodjs/core/src/records.js'
import { isConnectionGone, RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import type { Attributes, Request as ModelRequest } from '@cmodjs/core/src/telemetry.js'
import type { Implementation } from '@cmodjs/core/src/runtime/interfaces.js'
import type { Device } from '@cmodjs/core/src/session/context/turn/device.js'
import { passConnections } from './activation.js'
import { lockWaitMs } from './shards.js'
import { canonicalId } from './board/aliases.js'
import { pastCostUsd } from './past-costs.js'
import type { ReplyUsage } from './history.js'
import { costKeys, createTurns, kindOfReply, mergedRows, missedReplies, needsTurns, otherWork, sumCosts, type Turn, type CostFilter, type CostKey, type CostRow, type CostSources } from './costs.js'

type Place = Pick<Device, 'id' | 'name'>

export type DeviceSpan = Span & { readonly device: Place }

export type TelemetryPage = { readonly spans: readonly DeviceSpan[]; readonly unreached: readonly Place[] }

export type CostPage = { readonly rows: readonly CostRow[]; readonly unreached: readonly Place[] }

export const telemetryPort = (): number => Number(process.env['CMOD_TELEMETRY_PORT'] ?? 4318)

export const telemetryEndpoint = (): string => `http://127.0.0.1:${telemetryPort()}`

export type StoredRequest = ModelRequest & { readonly session: string; readonly at: string; readonly isInferred: boolean; readonly turn?: Turn | undefined }

export type Span = {
  readonly trace: string
  readonly id: string
  readonly parent: string | null
  readonly name: string
  readonly session: string | null
  readonly start: string
  readonly end: string
  readonly attributes: Attributes
}

export type TelemetryFilter = {
  readonly since?: string
  readonly sessions?: readonly string[]
  readonly roles?: readonly string[]
  readonly name?: string
  readonly attributes?: Attributes
  readonly limit?: number
}

type SpanRow = { trace: string; span: string; parent: string | null; name: string; session: string | null; start: number; end: number; attributes: string; sharedAttributes: string | null }

const schema = `
create table if not exists spans (trace text not null, span text not null, parent text, name text not null, session text, start integer not null, end integer not null, attributes text not null, primary key (trace, span));
create index if not exists spans_by_start on spans (start);
create index if not exists spans_by_session on spans (session, start);
create table if not exists shared (id integer primary key, attributes text not null unique);
create table if not exists requests (trace text not null, span text not null, session text not null, at integer not null, model text not null, kind text not null, input integer not null, output integer not null, cacheRead integer not null, cacheCreation integer not null, costUsd real, durationMs integer, isInferred integer not null default 0, primary key (trace, span));
create index if not exists requests_by_at on requests (at);
create index if not exists requests_by_session on requests (session, at);
create table if not exists labelled (id integer primary key check (id = 1), at integer not null);
insert or ignore into labelled values (1, 0);
create table if not exists translated (id integer primary key check (id = 1), upto integer not null);
insert or ignore into translated values (1, 0);
create table if not exists imported (id integer primary key check (id = 1), upto integer not null);
`

const iso = (ms: number) => new Date(ms).toISOString()

const attributesIn = ({ attributes, sharedAttributes }: SpanRow): Attributes => ({ ...(sharedAttributes === null ? {} : (JSON.parse(sharedAttributes) as Attributes)), ...(JSON.parse(attributes) as Attributes) })

const spanOf = (row: SpanRow): Span => ({ trace: row.trace, id: row.span, parent: row.parent, name: row.name, session: row.session, start: iso(row.start), end: iso(row.end), attributes: attributesIn(row) })

const spanRows = 'select spans.rowid as row, spans.*, shared.attributes as sharedAttributes from spans left join shared on shared.id = spans.shared'

const quietSessionMs = 3_600_000

type Shared = { attributes: Attributes; text: string; id?: number }

type Heard = { at: number; readonly names: Map<string, Shared> }

const isSame = (one: JsonValue | undefined, other: JsonValue | undefined) => one === other || (typeof one === 'object' && JSON.stringify(one) === JSON.stringify(other))

const sharedByTheSession = () => {
  const sessions = new Map<string | null, Heard>()
  return ({ session, name, attributes }: Span): Shared | undefined => {
    const now = Date.now()
    for (const [each, { at }] of sessions) {
      if (now - at < quietSessionMs) break
      sessions.delete(each)
    }
    const heard = sessions.get(session) ?? { at: now, names: new Map<string, Shared>() }
    heard.at = now
    sessions.delete(session)
    sessions.set(session, heard)
    const shared = heard.names.get(name)
    if (shared === undefined) {
      heard.names.set(name, { attributes: { ...attributes }, text: '' })
      return undefined
    }
    let differs = shared.text === ''
    for (const key in shared.attributes) differs ||= !isSame(attributes[key], shared.attributes[key])
    if (differs) {
      shared.attributes = Object.fromEntries(Object.entries(shared.attributes).filter(([key, value]) => isSame(attributes[key], value)))
      shared.text = JSON.stringify(shared.attributes)
      delete shared.id
    }
    return shared.text === '{}' ? undefined : shared
  }
}

const without = (attributes: Attributes, { attributes: shared }: Shared) => {
  const own: Record<string, JsonValue> = {}
  for (const key in attributes) if (!Object.hasOwn(shared, key)) own[key] = attributes[key]!
  return own
}

const translatedAtOnce = 1000

const readAtOnce = 5000

const labelledAtOnce = 1000

const indexedWithinMs = 600_000

type Window = { readonly since?: string; readonly until?: string; readonly sessions?: readonly string[] }

type RequestRow = Omit<StoredRequest, 'at' | 'isInferred' | 'turn'> & { readonly row: number; readonly at: number; readonly isInferred: number; readonly turnSession: string | null; readonly turnAt: number | null; readonly tasks: string | null }

const requestOf = ({ row: _row, turnSession, turnAt, tasks, at, isInferred, ...request }: RequestRow): StoredRequest => ({
  ...request,
  at: iso(at),
  isInferred: isInferred === 1,
  ...(turnSession === null || turnAt === null || tasks === null ? {} : { turn: turnOf(turnSession, turnAt, tasks) }),
})

const turnOf = (session: string, at: number, tasks: string): Turn => ({ session, at: iso(at), tasks: tasks === '' ? [] : tasks.split(',') })

const windowOf = ({ since, until }: Window): [number, number] => [since === undefined ? 0 : Date.parse(since), until === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(until)]

export function openTelemetry(path: string) {
  const sqlite = new Sqlite(path, { create: true })
  sqlite.exec(`pragma busy_timeout = ${lockWaitMs}`)
  sqlite.exec('pragma journal_mode = wal')
  sqlite.exec('pragma synchronous = normal')
  sqlite.exec(schema)
  const columns = new Set(sqlite.query<{ name: string }, []>("select name from pragma_table_info('requests')").all().map(({ name }) => name))
  for (const [name, type] of [['isInferred', 'integer not null default 0'], ['turnSession', 'text'], ['turnAt', 'integer'], ['tasks', 'text']] as const) if (!columns.has(name)) sqlite.exec(`alter table requests add column ${name} ${type}`)
  if (sqlite.query("select 1 from pragma_table_info('spans') where name = 'shared'").get() === null) sqlite.exec('alter table spans add column shared integer')
  sqlite.exec('create index if not exists requests_by_tasks on requests (tasks, at)')
  sqlite.exec('create index if not exists requests_unlabelled on requests (session, at) where tasks is null')
  const insert = sqlite.query('insert or replace into spans (trace, span, parent, name, session, start, end, attributes, shared) values (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const sharedSet = sqlite.query<{ id: number }, [string]>('select id from shared where attributes = ?')
  const keepShared = sqlite.query<{ id: number }, [string]>('insert into shared (attributes) values (?) returning id')
  let commonTo = sharedByTheSession()
  const dropSpan = sqlite.query('delete from spans where trace = ? and span = ?')
  const lowerMark = sqlite.query('update translated set upto = min(upto, coalesce((select max(rowid) from spans), 0))')
  const keepRequest = sqlite.query('insert or replace into requests (trace, span, session, at, model, kind, input, output, cacheRead, cacheCreation, costUsd, durationMs) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const keepPast = sqlite.query("insert or ignore into requests (trace, span, session, at, model, kind, input, output, cacheRead, cacheCreation, costUsd, isInferred) values ('inferred', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)")
  return {
    importedUpto(): string | undefined {
      const row = sqlite.query<{ upto: number }, []>('select upto from imported').get()
      return row === null ? undefined : iso(row.upto)
    },
    firstReceived(): string | undefined {
      const row = sqlite.query<{ at: number }, []>("select at from requests where trace <> 'inferred' order by at limit 1").get()
      return row === null ? undefined : iso(row.at)
    },
    importReplies(replies: readonly ReplyUsage[]): void {
      sqlite.transaction(() => {
        for (const reply of replies) keepPast.run(reply.id, reply.session, Date.parse(reply.at), reply.model, kindOfReply(reply.task), reply.input, reply.output, reply.cacheRead, reply.cacheCreation, pastCostUsd(reply))
      })()
    },
    keepImported(upto: string): void {
      sqlite.query('insert or replace into imported values (1, ?)').run(Date.parse(upto))
    },
    record(spans: readonly Span[]): void {
      const stored = sqlite.transaction(() => {
        for (const span of spans) {
          const common = commonTo(span)
          const own = common === undefined ? span.attributes : without(span.attributes, common)
          if (common !== undefined) common.id ??= (sharedSet.get(common.text) ?? keepShared.get(common.text))!.id
          insert.run(span.trace, span.id, span.parent, span.name, span.session, Date.parse(span.start), Date.parse(span.end), JSON.stringify(own), common?.id ?? null)
        }
      })
      try {
        stored()
      } catch (error) {
        commonTo = sharedByTheSession()
        throw error
      }
    },
    query({ since, sessions, name, attributes = {}, limit = 1000 }: TelemetryFilter): Span[] {
      const clauses = ['start >= ?']
      const values: (string | number)[] = [since === undefined ? 0 : Date.parse(since)]
      if (sessions !== undefined) {
        clauses.push(`session in (${sessions.map(() => '?').join(', ') || 'null'})`)
        values.push(...sessions)
      }
      if (name !== undefined) {
        clauses.push('name = ?')
        values.push(name)
      }
      for (const [key, value] of Object.entries(attributes)) {
        clauses.push('coalesce(json_extract(spans.attributes, ?), json_extract(shared.attributes, ?)) = json_extract(?, ?)')
        values.push(`$."${key}"`, `$."${key}"`, JSON.stringify({ value }), '$.value')
      }
      return sqlite
        .query<SpanRow, (string | number)[]>(`${spanRows} where ${clauses.join(' and ')} order by start limit ?`)
        .all(...values, limit)
        .map(spanOf)
    },
    async translate(translated: (record: Attributes) => Promise<ModelRequest | null>): Promise<readonly string[]> {
      const upto = sqlite.query<{ upto: number }, []>('select upto from translated').get()?.upto ?? 0
      const rows = sqlite.query<SpanRow & { row: number }, [number, number]>(`${spanRows} where spans.rowid > ? order by spans.rowid limit ?`).all(upto, translatedAtOnce)
      const last = rows.at(-1)
      if (last === undefined) return []
      const found = (await Promise.all(rows.map(async (row) => ({ row, request: row.session === null ? null : await translated(attributesIn(row)) })))).flatMap(({ row, request }) => (row.session === null || request === null ? [] : [{ row, session: row.session, request }]))
      sqlite.transaction(() => {
        for (const { row, session, request } of found) {
          if (request.kind === 'mod') dropSpan.run(row.trace, row.span)
          else keepRequest.run(row.trace, row.span, session, row.start, request.model, request.kind, request.input, request.output, request.cacheRead, request.cacheCreation, request.costUsd, request.durationMs)
        }
        sqlite.query('update translated set upto = ?').run(last.row)
        lowerMark.run()
      })()
      return [...new Set([...found.map((each) => each.session), ...(rows.length < translatedAtOnce ? [] : await this.translate(translated))])]
    },
    async *requests({ sessions, task, ...window }: Window & { readonly task?: string }): AsyncGenerator<readonly StoredRequest[]> {
      const [since, until] = windowOf(window)
      for (const session of sessions ?? [null]) {
        const wanted = [...(session === null ? [] : ['session = $session']), ...(task === undefined ? [] : ['tasks = $task'])].join(' and ')
        let [at, row] = [since, 0]
        for (;;) {
          const rows = sqlite
            .query<RequestRow, [Record<string, string | number>]>(`select rowid as row, session, at, model, kind, input, output, cacheRead, cacheCreation, costUsd, durationMs, isInferred, turnSession, turnAt, tasks from requests where ${wanted === '' ? '' : `${wanted} and `}at >= $at and (at, rowid) > ($at, $row) and at < $until order by at, rowid limit ${readAtOnce}`)
            .all({ $at: at, $row: row, $until: until, ...(session === null ? {} : { $session: session }), ...(task === undefined ? {} : { $task: task }) })
          const last = rows.at(-1)
          if (last === undefined) break
          yield rows.map(requestOf)
          if (rows.length < readAtOnce) break
          ;[at, row] = [last.at, last.row]
          await otherWork()
        }
      }
    },
    turnBefore(session: string, at: string): Turn | undefined {
      const row = sqlite.query<{ turnSession: string; turnAt: number; tasks: string }, [string, number]>('select turnSession, turnAt, tasks from requests where session = ? and at <= ? and turnSession is not null order by at desc limit 1').get(session, Date.parse(at))
      return row === null ? undefined : turnOf(row.turnSession, row.turnAt, row.tasks)
    },
    async label(window: Window, turnsOf: (since: string) => ReturnType<typeof createTurns>): Promise<void> {
      const [since, until] = windowOf(window)
      const before = sqlite.query<{ at: number }, []>('select at from labelled').get()?.at ?? 0
      if (before > 0) sqlite.query('update requests set turnSession = null, turnAt = null, tasks = null where at >= ?').run(before - indexedWithinMs)
      sqlite.query('update labelled set at = ?').run(Date.now())
      const label = sqlite.query('update requests set turnSession = ?, turnAt = ?, tasks = ? where rowid = ?')
      const unlabelled = sqlite.query<{ session: string; first: number }, [number, number]>('select session, min(at) as first from requests where tasks is null and at >= ? and at < ? group by session order by first').all(since, until).filter(({ session }) => window.sessions?.includes(session) !== false)
      const [earliest] = unlabelled
      if (earliest === undefined) return
      const turnAt = turnsOf(iso(earliest.first))
      for (const { session, first } of unlabelled) {
        for (let from = first; ; ) {
          const rows = sqlite.query<{ row: number; at: number }, [string, number, number]>(`select rowid as row, at from requests where session = ? and tasks is null and at >= ? and at < ? order by at limit ${labelledAtOnce}`).all(session, from, until)
          const last = rows.at(-1)
          if (last === undefined) break
          const turns = await Promise.all(rows.map(({ at }) => turnAt(session, iso(at))))
          sqlite.transaction(() => rows.forEach(({ row }, index) => label.run(turns[index]?.session ?? null, turns[index] === undefined ? null : Date.parse(turns[index].at), turns[index]?.tasks.join() ?? '', row)))()
          from = last.at
          await otherWork()
        }
      }
    },
    sessions: (): (string | null)[] => sqlite.query<{ session: string | null }, []>('select distinct session from spans').all().map((row) => row.session),
    requestSessions: (): string[] => sqlite.query<{ session: string }, []>('select distinct session from requests').all().map((row) => row.session),
    prune(session: string | null, before: number): number {
      return sqlite.transaction(() => {
        sqlite.query('delete from requests where session is ? and at < ?').run(session, before)
        const { changes } = sqlite.query('delete from spans where session is ? and end < ?').run(session, before)
        lowerMark.run()
        return changes
      })()
    },
    close: () => sqlite.close(),
  }
}

export type Telemetry = ReturnType<typeof openTelemetry>

type OtlpValue = { readonly stringValue?: string; readonly intValue?: string | number; readonly doubleValue?: number; readonly boolValue?: boolean; readonly arrayValue?: { readonly values?: readonly OtlpValue[] }; readonly kvlistValue?: { readonly values?: readonly OtlpKeyValue[] } }
type OtlpKeyValue = { readonly key: string; readonly value?: OtlpValue }

const valueOf = (value: OtlpValue | undefined): JsonValue => {
  if (value === undefined) return null
  if (value.stringValue !== undefined) return value.stringValue
  if (value.intValue !== undefined) return Number(value.intValue)
  if (value.doubleValue !== undefined) return value.doubleValue
  if (value.boolValue !== undefined) return value.boolValue
  if (value.arrayValue !== undefined) return (value.arrayValue.values ?? []).map(valueOf)
  if (value.kvlistValue !== undefined) return attributesOf(value.kvlistValue.values)
  return null
}

const attributesOf = (pairs: readonly OtlpKeyValue[] | undefined): Record<string, JsonValue> => Object.fromEntries((pairs ?? []).map((pair) => [pair.key, valueOf(pair.value)]))

const msOf = (nanos: string | number | undefined) => (nanos === undefined ? 0 : Math.floor(Number(BigInt(nanos) / 1_000_000n)))

const sessionOf = (attributes: Attributes): string | null => (typeof attributes['session.id'] === 'string' ? attributes['session.id'] : null)

type OtlpSpan = { readonly traceId?: string; readonly spanId?: string; readonly parentSpanId?: string; readonly name?: string; readonly startTimeUnixNano?: string; readonly endTimeUnixNano?: string; readonly attributes?: readonly OtlpKeyValue[] }
type OtlpLog = { readonly timeUnixNano?: string; readonly observedTimeUnixNano?: string; readonly traceId?: string; readonly spanId?: string; readonly body?: OtlpValue; readonly attributes?: readonly OtlpKeyValue[] }
type Resource<Scope> = { readonly resource?: { readonly attributes?: readonly OtlpKeyValue[] } } & Scope

export function spansOfTraces(body: { readonly resourceSpans?: readonly Resource<{ readonly scopeSpans?: readonly { readonly spans?: readonly OtlpSpan[] }[] }>[] }): Span[] {
  return (body.resourceSpans ?? []).flatMap((resource) =>
    (resource.scopeSpans ?? []).flatMap((scope) =>
      (scope.spans ?? []).map((span): Span => {
        const attributes = { ...attributesOf(resource.resource?.attributes), ...attributesOf(span.attributes) }
        return { trace: span.traceId ?? '', id: span.spanId ?? '', parent: span.parentSpanId === undefined || span.parentSpanId === '' ? null : span.parentSpanId, name: span.name ?? '', session: sessionOf(attributes), start: iso(msOf(span.startTimeUnixNano)), end: iso(msOf(span.endTimeUnixNano)), attributes }
      }),
    ),
  )
}

export function spansOfLogs(body: { readonly resourceLogs?: readonly Resource<{ readonly scopeLogs?: readonly { readonly logRecords?: readonly OtlpLog[] }[] }>[] }): Span[] {
  return (body.resourceLogs ?? []).flatMap((resource) =>
    (resource.scopeLogs ?? []).flatMap((scope) =>
      (scope.logRecords ?? []).map((log): Span => {
        const attributes = { ...attributesOf(resource.resource?.attributes), ...attributesOf(log.attributes) }
        const at = iso(msOf(log.timeUnixNano ?? log.observedTimeUnixNano))
        const named = typeof attributes['event.name'] === 'string' ? attributes['event.name'] : valueOf(log.body)
        const name = typeof named === 'string' && named !== '' ? named : 'event'
        return { trace: log.traceId ?? '', id: log.spanId === undefined || log.spanId === '' ? randomBytes(8).toString('hex') : `${log.spanId}-${randomBytes(4).toString('hex')}`, parent: log.spanId === undefined || log.spanId === '' ? null : log.spanId, name, session: sessionOf(attributes), start: at, end: at, attributes: { ...attributes, 'span.kind': 'event' } }
      }),
    ),
  )
}

export function serveOtlp(telemetry: Telemetry, listens: { readonly port: number } | { readonly fd: number; readonly path: string }, { recorded, report }: { readonly recorded: (sessions: readonly string[]) => Promise<void>; readonly report: (error: unknown) => void }) {
  const answer = async (request: Request, read: (body: never) => Span[]) => {
    if (!(request.headers.get('content-type') ?? '').includes('json')) return new Response('cmod serve takes OTLP as http/json. Set OTEL_EXPORTER_OTLP_PROTOCOL=http/json.', { status: 415 })
    const spans = read((await request.json()) as never)
    telemetry.record(spans)
    await recorded([...new Set(spans.flatMap((span) => (span.session === null ? [] : [span.session])))])
    return Response.json({})
  }
  const fetch = async (request: Request) => {
    const { pathname } = new URL(request.url)
    if (request.method !== 'POST') return new Response('cmod serve takes OTLP posts only.', { status: 405 })
    if (pathname === '/v1/traces') return answer(request, spansOfTraces)
    if (pathname === '/v1/logs') return answer(request, spansOfLogs)
    if (pathname === '/v1/metrics') return Response.json({})
    return new Response(`cmod serve takes no ${pathname}.`, { status: 404 })
  }
  if ('fd' in listens) {
    rmSync(listens.path, { force: true })
    const server = Bun.serve({ unix: listens.path, fetch })
    chmodSync(listens.path, 0o600)
    const passing = passConnections(listens.fd, listens.path)
    return {
      stop: () => {
        void passing.stop(true)
        void server.stop(true)
        rmSync(listens.path, { force: true })
      },
    }
  }
  try {
    const server = Bun.serve({ hostname: '127.0.0.1', port: listens.port, fetch })
    return { stop: () => void server.stop(true) }
  } catch (error) {
    report(new Error(`cmod serve could not listen for OpenTelemetry on 127.0.0.1:${listens.port}, so this device records no telemetry: ${error instanceof Error ? error.message : String(error)}`))
    return undefined
  }
}

const filterOf = (filter: unknown): TelemetryFilter => {
  const strings = (value: unknown) => Array.isArray(value) && value.every((each) => typeof each === 'string')
  if (!isObject(filter) || (filter['since'] !== undefined && typeof filter['since'] !== 'string') || (filter['sessions'] !== undefined && !strings(filter['sessions'])) || (filter['roles'] !== undefined && !strings(filter['roles'])) || (filter['name'] !== undefined && typeof filter['name'] !== 'string') || (filter['attributes'] !== undefined && !isObject(filter['attributes'])) || (filter['limit'] !== undefined && typeof filter['limit'] !== 'number')) {
    throw new RpcError(rpcCodes.invalidParams, 'cmod/Telemetry.query takes { since?, sessions?, roles?, name?, attributes?, limit? }.')
  }
  return filter
}

const exportedWithinMs = 60_000

const noFailure = () => undefined

const importedAtOnce = 5000

const costFields: readonly string[] = ['since', 'until', 'task', 'agent', 'project', 'commit']

const costAskOf = (filter: unknown, options: unknown): { readonly filter: CostFilter; readonly by: readonly CostKey[]; readonly isEvery: boolean } => {
  const by = isObject(options) ? options['by'] : undefined
  const areStrings = (value: unknown) => Array.isArray(value) && value.every((each) => typeof each === 'string')
  if (!isObject(filter) || !Object.entries(filter).every(([key, value]) => value === undefined || (costFields.includes(key) ? typeof value === 'string' : (key === 'sessions' || key === 'roles') && areStrings(value))) || !isObject(options) || !Array.isArray(by) || !by.every((key) => costKeys.includes(key as CostKey))) {
    throw new RpcError(rpcCodes.invalidParams, `cmod/Telemetry.sum takes { since?, until?, sessions?, roles?, task?, agent?, project?, commit? } and { by, on? }, by a list of ${costKeys.join(', ')}.`)
  }
  return { filter, by: by as CostKey[], isEvery: options['on'] === 'every' }
}

type OtherDevice = { readonly device: Place; readonly query: (filter: TelemetryFilter) => Promise<TelemetryPage>; readonly sum: (filter: CostFilter, by: readonly CostKey[]) => Promise<CostPage> }

export function serveTelemetry(telemetry: Telemetry, { here, rolesOf, others, translated, costs }: { readonly here: () => Promise<Place>; readonly rolesOf: (session: string) => Promise<readonly string[]>; readonly others: () => Promise<readonly OtherDevice[]>; readonly translated: () => Promise<void>; readonly costs: CostSources }): Implementation {
  const sessionsWithin = async ({ roles, sessions }: { readonly roles?: readonly string[]; readonly sessions?: readonly string[] }, costed: () => readonly string[] = () => []) => {
    if (roles === undefined) return sessions
    const known = [...new Set([...telemetry.sessions(), ...costed()])]
    const held = (await Promise.all(known.map(async (session) => (session !== null && (await rolesOf(session)).some((role) => roles.includes(role)) ? [session] : [])))).flat()
    return held.filter((session) => sessions?.includes(session) ?? true)
  }
  const everywhere = async <Page>(ask: (other: OtherDevice) => Promise<Page>): Promise<readonly ({ readonly page: Page } | { readonly unreached: Place })[]> =>
    Promise.all(
      (await others()).map((other) =>
        ask(other).then(
          (page) => ({ page }),
          (error: unknown) => {
            if (!isConnectionGone(error)) throw error
            return { unreached: other.device }
          },
        ),
      ),
    )
  const collected = async (pages: AsyncIterable<readonly StoredRequest[]>) => {
    const found: StoredRequest[] = []
    for await (const page of pages) found.push(...page)
    return found
  }
  let labelling: Promise<void> = Promise.resolve()
  const labelled = (window: Window) => (labelling = labelling.then(noFailure, noFailure).then(() => telemetry.label(window, (from) => createTurns(costs, from))))
  const importPast = async () => {
    if (telemetry.importedUpto() !== undefined) return
    await costs.readEverySession()
    const received = telemetry.firstReceived()
    const upto = iso((received === undefined ? Date.now() : Date.parse(received)) - exportedWithinMs)
    for (let since = iso(0); ; ) {
      const replies = await costs.replies({ since, until: upto, limit: importedAtOnce })
      telemetry.importReplies(replies)
      const last = replies.at(-1)
      if (replies.length < importedAtOnce || last === undefined) break
      since = last.at
      await otherWork()
    }
    telemetry.keepImported(upto)
  }
  let importing: Promise<void> = Promise.resolve()
  const imported = () => (importing = importing.then(noFailure, noFailure).then(importPast))
  const repliesWithin = async ({ since = iso(0), until }: { readonly since?: string; readonly until?: string }) => {
    const exported = iso(Date.now() - exportedWithinMs)
    const from = telemetry.importedUpto() ?? since
    return costs.replies({ since: from > since ? from : since, until: until === undefined || until > exported ? exported : until })
  }
  const missedBy = async (isByTurn: boolean, every: readonly ReplyUsage[], sessions: readonly string[] | undefined) => {
    const replies = every.filter(({ session }) => sessions?.includes(session) ?? true)
    const [first] = replies
    if (first === undefined) return []
    const missed = missedReplies(replies, await collected(telemetry.requests({ since: iso(Date.parse(first.at) - exportedWithinMs), sessions: [...new Set(replies.map((reply) => reply.session))] })))
    if (!isByTurn || missed[0] === undefined) return missed
    // The index gave these replies, so it holds their prompts. A check of each session for new rows would wait behind the indexing, once for every session.
    const turnAt = createTurns({ ...costs, openings: (session, since) => costs.openings(session, since, true) }, missed[0].at)
    const turned = []
    for (const each of missed) turned.push({ ...each, turn: await turnAt(each.session, each.at) })
    return turned
  }
  return {
    sum: async (given: unknown, options?: unknown): Promise<CostPage> => {
      const { filter, by, isEvery } = costAskOf(given, options)
      await translated()
      await imported()
      const { since, until } = filter
      const replies = await repliesWithin(filter)
      const sessions = await sessionsWithin(filter, () => [...telemetry.requestSessions(), ...replies.map((reply) => reply.session)])
      const window = { ...(since === undefined ? {} : { since }), ...(until === undefined ? {} : { until }), ...(sessions === undefined ? {} : { sessions }) }
      const isByTurn = needsTurns(filter, by)
      if (isByTurn) await labelled(window)
      const task = filter.task === undefined ? undefined : canonicalId(filter.task)
      const missed = await missedBy(isByTurn, replies, sessions)
      const pages = async function* () {
        yield* telemetry.requests({ ...window, ...(task === undefined ? {} : { task }) })
        yield missed
      }
      const rows = await sumCosts(pages(), filter, by, costs)
      if (!isEvery) return { rows, unreached: [] }
      const others = await everywhere((other) => other.sum(filter, by))
      return { rows: mergedRows([...rows, ...others.flatMap((each) => ('page' in each ? each.page.rows : []))]), unreached: others.flatMap((each) => ('unreached' in each ? [each.unreached] : [])) }
    },
    query: async (filter: unknown, options?: unknown): Promise<TelemetryPage> => {
      const asked = filterOf(filter)
      const device = await here()
      const sessions = await sessionsWithin(asked)
      const own = telemetry.query({ ...asked, ...(sessions === undefined ? {} : { sessions }) }).map((span) => ({ ...span, device }))
      if (!isObject(options) || options['on'] !== 'every') return { spans: own, unreached: [] }
      const pages = await everywhere((other) => other.query(asked))
      return { spans: [own, ...pages.map((each) => ('page' in each ? each.page.spans : []))].flat().toSorted((one, other) => one.start.localeCompare(other.start)), unreached: pages.flatMap((each) => ('unreached' in each ? [each.unreached] : [])) }
    },
  }
}
