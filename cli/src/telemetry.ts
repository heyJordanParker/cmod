import { Database as Sqlite } from 'bun:sqlite'
import { randomBytes } from 'node:crypto'
import { chmodSync, rmSync } from 'node:fs'
import { isObject, type JsonValue } from '@cmodjs/core/src/records.js'
import { isConnectionGone, RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import type { Attributes, Request as ModelRequest } from '@cmodjs/core/src/telemetry.js'
import type { Implementation } from '@cmodjs/core/src/runtime/interfaces.js'
import type { Device } from '@cmodjs/core/src/session/context/turn/device.js'
import { passConnections } from './activation.js'
import { costKeys, mergedRows, missedReplies, sumCosts, type CostFilter, type CostKey, type CostRow, type CostSources } from './costs.js'

type Place = Pick<Device, 'id' | 'name'>

export type DeviceSpan = Span & { readonly device: Place }

export type TelemetryPage = { readonly spans: readonly DeviceSpan[]; readonly unreached: readonly Place[] }

export type CostPage = { readonly rows: readonly CostRow[]; readonly unreached: readonly Place[] }

export const telemetryPort = (): number => Number(process.env['CMOD_TELEMETRY_PORT'] ?? 4318)

export const telemetryEndpoint = (): string => `http://127.0.0.1:${telemetryPort()}`

export type StoredRequest = ModelRequest & { readonly session: string; readonly at: string; readonly isInferred: boolean }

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

type SpanRow = { trace: string; span: string; parent: string | null; name: string; session: string | null; start: number; end: number; attributes: string }

const schema = `
create table if not exists spans (trace text not null, span text not null, parent text, name text not null, session text, start integer not null, end integer not null, attributes text not null, primary key (trace, span));
create index if not exists spans_by_start on spans (start);
create index if not exists spans_by_session on spans (session, start);
create table if not exists requests (trace text not null, span text not null, session text not null, at integer not null, model text not null, kind text not null, input integer not null, output integer not null, cacheRead integer not null, cacheCreation integer not null, costUsd real, durationMs integer, isInferred integer not null default 0, primary key (trace, span));
create index if not exists requests_by_at on requests (at);
create index if not exists requests_by_session on requests (session, at);
create table if not exists translated (id integer primary key check (id = 1), upto integer not null);
insert or ignore into translated values (1, 0);
`

const iso = (ms: number) => new Date(ms).toISOString()

const spanOf = (row: SpanRow): Span => ({ trace: row.trace, id: row.span, parent: row.parent, name: row.name, session: row.session, start: iso(row.start), end: iso(row.end), attributes: JSON.parse(row.attributes) as Attributes })

const translatedAtOnce = 1000

export function openTelemetry(path: string) {
  const sqlite = new Sqlite(path, { create: true })
  sqlite.exec('pragma journal_mode = wal')
  sqlite.exec('pragma synchronous = normal')
  sqlite.exec(schema)
  if (sqlite.query("select 1 from pragma_table_info('requests') where name = 'isInferred'").get() === null) sqlite.exec('alter table requests add column isInferred integer not null default 0')
  const insert = sqlite.query('insert or replace into spans (trace, span, parent, name, session, start, end, attributes) values (?, ?, ?, ?, ?, ?, ?, ?)')
  const keepRequest = sqlite.query('insert or replace into requests (trace, span, session, at, model, kind, input, output, cacheRead, cacheCreation, costUsd, durationMs) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  return {
    record(spans: readonly Span[]): void {
      sqlite.transaction(() => {
        for (const span of spans) insert.run(span.trace, span.id, span.parent, span.name, span.session, Date.parse(span.start), Date.parse(span.end), JSON.stringify(span.attributes))
      })()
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
        clauses.push('json_extract(attributes, ?) = json_extract(?, ?)')
        values.push(`$."${key}"`, JSON.stringify({ value }), '$.value')
      }
      return sqlite
        .query<SpanRow, (string | number)[]>(`select * from spans where ${clauses.join(' and ')} order by start limit ?`)
        .all(...values, limit)
        .map(spanOf)
    },
    async translate(translated: (record: Attributes) => Promise<ModelRequest | null>): Promise<readonly string[]> {
      const upto = sqlite.query<{ upto: number }, []>('select upto from translated').get()?.upto ?? 0
      const rows = sqlite.query<SpanRow & { row: number }, [number, number]>('select rowid as row, * from spans where rowid > ? order by rowid limit ?').all(upto, translatedAtOnce)
      const last = rows.at(-1)
      if (last === undefined) return []
      const found = (await Promise.all(rows.map(async (row) => ({ row, request: row.session === null ? null : await translated(JSON.parse(row.attributes) as Attributes) })))).flatMap(({ row, request }) => (row.session === null || request === null ? [] : [{ row, session: row.session, request }]))
      sqlite.transaction(() => {
        for (const { row, session, request } of found) keepRequest.run(row.trace, row.span, session, row.start, request.model, request.kind, request.input, request.output, request.cacheRead, request.cacheCreation, request.costUsd, request.durationMs)
        sqlite.query('update translated set upto = ?').run(last.row)
      })()
      return [...new Set([...found.map((each) => each.session), ...(rows.length < translatedAtOnce ? [] : await this.translate(translated))])]
    },
    requests({ since, until, sessions }: { readonly since?: string; readonly until?: string; readonly sessions?: readonly string[] }): StoredRequest[] {
      return sqlite
        .query<Omit<StoredRequest, 'at' | 'isInferred'> & { at: number; isInferred: number }, [number, number, string | null]>('select session, at, model, kind, input, output, cacheRead, cacheCreation, costUsd, durationMs, isInferred from requests where at >= ?1 and at < ?2 and (?3 is null or session in (select value from json_each(?3))) order by at')
        .all(since === undefined ? 0 : Date.parse(since), until === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(until), sessions === undefined ? null : JSON.stringify(sessions))
        .map((row) => ({ ...row, at: iso(row.at), isInferred: row.isInferred === 1 }))
    },
    sessions: (): (string | null)[] => sqlite.query<{ session: string | null }, []>('select distinct session from spans').all().map((row) => row.session),
    prune(session: string | null, before: number): number {
      sqlite.query('delete from requests where session is ? and at < ?').run(session, before)
      return sqlite.query('delete from spans where session is ? and end < ?').run(session, before).changes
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
        passing.stop(true)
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
  const sessionsWithin = async ({ roles, sessions }: { readonly roles?: readonly string[]; readonly sessions?: readonly string[] }) => {
    if (roles === undefined) return sessions
    const held = (await Promise.all(telemetry.sessions().map(async (session) => (session !== null && (await rolesOf(session)).some((role) => roles.includes(role)) ? [session] : [])))).flat()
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
  const missedBy = async ({ since = iso(0), until, sessions }: { readonly since: string | undefined; readonly until: string | undefined; readonly sessions: readonly string[] | undefined }) => {
    const exported = iso(Date.now() - exportedWithinMs)
    const replies = (await costs.replies({ since, until: until === undefined || until > exported ? exported : until })).filter(({ session }) => sessions?.includes(session) ?? true)
    return missedReplies(replies, telemetry.requests({ since: iso(Math.max(0, Date.parse(since) - exportedWithinMs)), sessions: [...new Set(replies.map((reply) => reply.session))] }))
  }
  return {
    sum: async (given: unknown, options?: unknown): Promise<CostPage> => {
      const { filter, by, isEvery } = costAskOf(given, options)
      await translated()
      const sessions = await sessionsWithin(filter)
      const { since, until } = filter
      const requests = telemetry.requests({ ...(since === undefined ? {} : { since }), ...(until === undefined ? {} : { until }), ...(sessions === undefined ? {} : { sessions }) })
      const rows = await sumCosts([...requests, ...(await missedBy({ since, until, sessions }))], filter, by, costs)
      if (!isEvery) return { rows, unreached: [] }
      const pages = await everywhere((other) => other.sum(filter, by))
      return { rows: mergedRows([...rows, ...pages.flatMap((each) => ('page' in each ? each.page.rows : []))]), unreached: pages.flatMap((each) => ('unreached' in each ? [each.unreached] : [])) }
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
