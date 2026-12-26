import { Database as Sqlite } from 'bun:sqlite'
import { randomBytes } from 'node:crypto'
import { chmodSync, rmSync } from 'node:fs'
import { isObject, type JsonValue } from '@cmodjs/core/src/records.js'
import { isConnectionGone, RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import type { Attributes, Request as ModelRequest } from '@cmodjs/core/src/telemetry.js'
import type { Implementation } from '@cmodjs/core/src/runtime/interfaces.js'
import type { Device } from '@cmodjs/core/src/session/context/turn/device.js'
import { passConnections } from './activation.js'
import { sharedPass } from './passes.js'
import { lockWaitMs } from './shards.js'
import { canonicalId } from './board/aliases.js'
import { pastCostUsd } from './past-costs.js'
import type { ReplyUsage } from './history.js'
import { costKeys, createTurns, kindOfReply, mergedRows, missedReplies, otherWork, sumCosts, totalOf, type Claim, type StoredTurn, type Total, type CostFilter, type CostKey, type CostRow, type CostSources } from './costs.js'
import { rewriteSpan, commitSpan, rewrittenAttribute, shaAttribute } from './commits.js'

type Place = Pick<Device, 'id' | 'name'>

export type DeviceSpan = Span & { readonly device: Place }

export type TelemetryPage = { readonly spans: readonly DeviceSpan[]; readonly unreached: readonly Place[] }

export type CostPage = { readonly rows: readonly CostRow[]; readonly unreached: readonly Place[] }

export const telemetryPort = (): number => Number(process.env['CMOD_TELEMETRY_PORT'] ?? 4318)

export const telemetryEndpoint = (): string => `http://127.0.0.1:${telemetryPort()}`

export type StoredRequest = ModelRequest & { readonly session: string; readonly at: string; readonly isInferred: boolean; readonly isMissing?: true; readonly turn?: StoredTurn | undefined }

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
create table if not exists turns (id integer primary key, session text not null, at integer not null, unique (session, at));
create table if not exists turn_tasks (turn integer not null, task text not null, primary key (turn, task)) without rowid;
create index if not exists turn_tasks_by_task on turn_tasks (task, turn);
create table if not exists commits (id integer primary key, first text not null, sha text not null, session text not null, at integer not null, turn integer, isTied integer not null default 0);
create table if not exists turn_commits (commitId integer not null, turn integer not null, primary key (commitId, turn)) without rowid;
create index if not exists turn_commits_by_turn on turn_commits (turn);
create table if not exists translated (id integer primary key check (id = 1), upto integer not null, commits integer not null default 0, missed integer, reasked integer not null default 0);
insert or ignore into translated (id, upto) values (1, 0);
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

const indexedWithinMs = 600_000

type Window = { readonly since?: string; readonly until?: string; readonly sessions?: readonly string[] }

type RequestRow = Omit<StoredRequest, 'at' | 'isInferred' | 'isMissing' | 'turn'> & { readonly row: number; readonly at: number; readonly isInferred: number; readonly isMissing: number; readonly turn: number | null; readonly turnSession?: string | null; readonly turnAt?: number | null; readonly tasks?: string | null }

type TurnRow = { readonly id: number; readonly session: string; readonly at: number; readonly tasks: string | null; readonly commits: string }

const unit = String.fromCharCode(31)

const turnOf = ({ id, session, at, tasks, commits }: TurnRow): StoredTurn => ({ id, session, at: iso(at), tasks: tasks === null || tasks === '' ? [] : tasks.split(unit), commits: (JSON.parse(commits) as { sha: string; at: number }[]).map((commit) => ({ sha: commit.sha, at: iso(commit.at) })) })

const windowOf = ({ since, until }: Window): [number, number] => [since === undefined ? 0 : Date.parse(since), until === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(until)]

const turnedAtOnce = 1000

const sessionsAtOnce = 20

const stepMs = 60_000

const migratedAtOnce = 5000

const indexedLagMs = 2000

const dayMs = 86_400_000

const nearMs = 7 * dayMs

const commitsAtOnce = 50

const spansAtOnce = 200_000

type Translate = (record: Attributes) => Promise<ModelRequest | null>

type Pass = { readonly translate?: Translate; readonly turnsOf: (since: string) => ReturnType<typeof createTurns>; readonly indexedUpto: (session: string) => Promise<string | undefined>; readonly replies: (within: { readonly since: string; readonly until: string }) => Promise<readonly ReplyUsage[]>; readonly now?: number }

type Named = { readonly task?: string; readonly commit?: string; readonly isByCommit?: boolean }

export function openTelemetry(path: string) {
  const sqlite = new Sqlite(path, { create: true })
  sqlite.exec(`pragma busy_timeout = ${lockWaitMs}`)
  sqlite.exec('pragma journal_mode = wal')
  sqlite.exec('pragma synchronous = normal')
  sqlite.exec(schema)
  const columns = new Set(sqlite.query<{ name: string }, []>("select name from pragma_table_info('requests')").all().map(({ name }) => name))
  for (const [name, type] of [['isInferred', 'integer not null default 0'], ['isMissing', 'integer not null default 0'], ['turn', 'integer']] as const) if (!columns.has(name)) sqlite.exec(`alter table requests add column ${name} ${type}`)
  let isMigrating = columns.has('tasks')
  for (const [name, type] of [['commits', 'integer not null default 0'], ['missed', 'integer'], ['reasked', 'integer not null default 0']] as const) if (sqlite.query(`select 1 from pragma_table_info('translated') where name = '${name}'`).get() === null) sqlite.exec(`alter table translated add column ${name} ${type}`)
  if (sqlite.query("select 1 from pragma_table_info('spans') where name = 'shared'").get() === null) sqlite.exec('alter table spans add column shared integer')
  sqlite.exec('create index if not exists requests_by_turn on requests (turn)')
  sqlite.exec('create index if not exists requests_unturned on requests (session, at) where turn is null')
  const insert = sqlite.query('insert or replace into spans (trace, span, parent, name, session, start, end, attributes, shared) values (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const sharedSet = sqlite.query<{ id: number }, [string]>('select id from shared where attributes = ?')
  const keepShared = sqlite.query<{ id: number }, [string]>('insert into shared (attributes) values (?) returning id')
  let commonTo = sharedByTheSession()
  const dropSpan = sqlite.query('delete from spans where trace = ? and span = ?')
  const lowerMark = sqlite.query('update translated set upto = min(upto, coalesce((select max(rowid) from spans), 0)), commits = min(commits, coalesce((select max(rowid) from spans), 0))')
  const dropMissing = sqlite.query('delete from requests where rowid = (select rowid from requests where isMissing = 1 and session = ?1 and at >= ?2 and at <= ?3 and model = ?4 and input = ?5 and output = ?6 and cacheRead = ?7 and cacheCreation = ?8 limit 1)')
  const keepMissing = sqlite.query("insert or ignore into requests (trace, span, session, at, model, kind, input, output, cacheRead, cacheCreation, isMissing) values ('missing', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)")
  const findTurn = sqlite.query<{ id: number }, [string, number]>('select id from turns where session = ? and at = ?')
  const makeTurn = sqlite.query<{ id: number }, [string, number]>('insert into turns (session, at) values (?, ?) returning id')
  const keepTask = sqlite.query('insert or ignore into turn_tasks (turn, task) values (?, ?)')
  const setTurn = sqlite.query('update requests set turn = ? where rowid = ?')
  const turnFor = ({ session, at, tasks }: { readonly session: string; readonly at: string; readonly tasks: readonly string[] }): number => {
    const found = findTurn.get(session, Date.parse(at))
    if (found !== null) return found.id
    const made = makeTurn.get(session, Date.parse(at)) as { id: number }
    for (const task of tasks) keepTask.run(made.id, task)
    return made.id
  }
  const old = isMigrating
    ? {
        unmigrated: sqlite.query<{ ids: string }, [number]>('select json_group_array(row) as ids from (select rowid as row from requests where turn is null and tasks is not null limit ?)'),
        turns: sqlite.query('insert or ignore into turns (session, at) select distinct turnSession, turnAt from requests where rowid in (select value from json_each(?1)) and turnSession is not null'),
        tasks: sqlite.query(`insert or ignore into turn_tasks (turn, task) select t.id, j.value from (select distinct turnSession, turnAt, tasks from requests where rowid in (select value from json_each(?1)) and turnSession is not null and tasks <> '') r join turns t on t.session = r.turnSession and t.at = r.turnAt, json_each('["' || replace(r.tasks, ',', '","') || '"]') j`),
        requests: sqlite.query('update requests set turn = coalesce((select id from turns where session = requests.turnSession and at = requests.turnAt), 0) where rowid in (select value from json_each(?1))'),
      }
    : undefined
  const migrateStep = (): boolean => {
    if (old === undefined || !isMigrating) return false
    const ids = old.unmigrated.get(migratedAtOnce)?.ids ?? '[]'
    if (ids === '[]') {
      sqlite.exec('drop index if exists requests_by_tasks; drop index if exists requests_unlabelled')
      isMigrating = false
      return false
    }
    sqlite.transaction(() => {
      old.turns.run(ids)
      old.tasks.run(ids)
      old.requests.run(ids)
    })()
    return true
  }
  const otherRequests = sqlite.query<{ row: number; trace: string; span: string }, [number, number]>("select rowid as row, trace, span from requests where kind = 'other' and trace not in ('inferred', 'missing') and rowid > ? order by rowid limit ?")
  const spanOfRequest = sqlite.query<SpanRow, [string, string]>(`${spanRows} where spans.trace = ? and spans.span = ?`)
  const dropRequest = sqlite.query('delete from requests where rowid = ?')
  const kindRequest = sqlite.query('update requests set kind = ? where rowid = ?')
  const passedRow = sqlite.query<{ spans: number; missed: number | null }, []>('select commits as spans, missed from translated')
  const lastSpan = sqlite.query<{ last: number | null }, []>('select max(rowid) as last from spans')
  const spansOfCommits = sqlite.query<SpanRow & { row: number }, [number, number]>(`${spanRows} where spans.rowid > ? and spans.rowid <= ? and spans.name in ('${commitSpan}', '${rewriteSpan}') order by spans.rowid`)
  const keepCommit = sqlite.query('insert into commits (first, sha, session, at) values (?1, ?1, ?2, ?3)')
  const moveCommit = sqlite.query('update commits set sha = ? where sha = ?')
  const ingestCommits = (isBacklog: boolean): boolean => {
    const { spans: from } = passedRow.get() as { spans: number }
    const last = lastSpan.get()?.last ?? 0
    if (last <= from) return false
    if (!isBacklog && last - from > spansAtOnce) return true
    const to = Math.min(last, from + spansAtOnce)
    const rows = spansOfCommits.all(from, to)
    sqlite.transaction(() => {
      for (const row of rows) {
        const attributes = attributesIn(row)
        const sha = String(attributes[shaAttribute])
        if (row.name === rewriteSpan) moveCommit.run(sha, String(attributes[rewrittenAttribute]))
        else if (row.session !== null) keepCommit.run(sha, row.session, row.start)
      }
      sqlite.query('update translated set commits = ?').run(to)
    })()
    return to < last
  }
  const untied = sqlite.query<{ id: number; session: string; at: number }, [number]>('select id, session, at from commits where isTied = 0 order by at limit ?')
  const turnOfLatest = sqlite.query<{ turn: number | null }, [string, number]>('select turn from requests where session = ? and at <= ? order by at desc limit 1')
  const turnPlace = sqlite.query<{ session: string; at: number }, [number]>('select session, at from turns where id = ?')
  const labelOf = sqlite.query<{ label: string | null }, [number]>('select group_concat(task) as label from (select task from turn_tasks where turn = ? order by task)')
  const turnsBack = sqlite.query<{ id: number }, [string, number]>('select id from turns where session = ? and at <= ? order by at desc')
  const isCommitTurn = sqlite.query('select 1 from commits where turn = ? limit 1')
  const clearTies = sqlite.query('delete from turn_commits where commitId = ?')
  const keepTie = sqlite.query('insert or ignore into turn_commits (commitId, turn) values (?, ?)')
  const marked = sqlite.query('update commits set turn = ?, isTied = ? where id = ?')
  const tieCommits = (now: number): boolean => {
    const commits = untied.all(commitsAtOnce)
    let tied = 0
    for (const commit of commits) {
      const isOld = commit.at <= now - indexedWithinMs
      const latest = turnOfLatest.get(commit.session, commit.at)
      if (latest !== null && latest.turn === null) continue
      tied += 1
      sqlite.transaction(() => {
        clearTies.run(commit.id)
        const place = latest === null || latest.turn === 0 ? null : turnPlace.get(latest.turn as number)
        if (place !== null && latest !== null) {
          const label = labelOf.get(latest.turn as number)?.label ?? ''
          keepTie.run(commit.id, latest.turn)
          for (const { id } of turnsBack.all(place.session, place.at)) {
            if (id === latest.turn || (labelOf.get(id)?.label ?? '') !== label) continue
            if (isCommitTurn.get(id) !== null) break
            keepTie.run(commit.id, id)
          }
        }
        marked.run(place === null || latest === null ? null : latest.turn, isOld ? 1 : 0, commit.id)
      })()
    }
    return tied === commitsAtOnce
  }
  const keepRequest = sqlite.query('insert or replace into requests (trace, span, session, at, model, kind, input, output, cacheRead, cacheCreation, costUsd, durationMs) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const keepPast = sqlite.query("insert or ignore into requests (trace, span, session, at, model, kind, input, output, cacheRead, cacheCreation, costUsd, isInferred) values ('inferred', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)")
  return {
    importedUpto(): string | undefined {
      const row = sqlite.query<{ upto: number }, []>('select upto from imported').get()
      return row === null ? undefined : iso(row.upto)
    },
    firstReceived(): string | undefined {
      const row = sqlite.query<{ at: number }, []>("select at from requests where trace not in ('inferred', 'missing') order by at limit 1").get()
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
          else {
            dropMissing.run(session, row.start - indexedWithinMs, row.start + indexedWithinMs, request.model, request.input, request.output, request.cacheRead, request.cacheCreation)
            keepRequest.run(row.trace, row.span, session, row.start, request.model, request.kind, request.input, request.output, request.cacheRead, request.cacheCreation, request.costUsd, request.durationMs)
          }
        }
        sqlite.query('update translated set upto = ?').run(last.row)
        lowerMark.run()
      })()
      return [...new Set([...found.map((each) => each.session), ...(rows.length < translatedAtOnce ? [] : await this.translate(translated))])]
    },
    async *requests({ sessions, task, commit, isByCommit, ...window }: Window & Named): AsyncGenerator<readonly StoredRequest[]> {
      const [since, until] = windowOf(window)
      const turns = new Map<number, StoredTurn>()
      const ofCommits = 'select tc.turn from turn_commits tc join commits c on c.id = tc.commitId where'
      const bound = task !== undefined || commit !== undefined ? ['turn is not null'] : [isByCommit === true ? `((at >= $since and at < $until) or turn in (${ofCommits} c.at >= $since and c.at < $until))` : 'at >= $since and at < $until']
      const wanted = [...bound, ...(task === undefined ? [] : ['turn in (select turn from turn_tasks where task = $task)']), ...(commit === undefined ? [] : [`turn in (${ofCommits} substr(c.sha, 1, length($commit)) = $commit)`])]
      const oldColumns = isMigrating ? ', turnSession, turnAt, tasks' : ''
      const turnsOf = (ids: readonly number[]) =>
        sqlite
          .query<TurnRow, (number)[]>(`select t.id, t.session, t.at, (select group_concat(task, char(31)) from turn_tasks where turn = t.id) as tasks, (select json_group_array(json_object('sha', c.sha, 'at', c.at)) from turn_commits tc join commits c on c.id = tc.commitId where tc.turn = t.id) as commits from turns t where t.id in (${ids.map(() => '?').join(', ')})`)
          .all(...ids)
      for (const session of sessions ?? [null]) {
        let [at, row] = [commit === undefined && task === undefined ? since : 0, 0]
        for (;;) {
          const rows = sqlite
            .query<RequestRow, [Record<string, string | number>]>(`select rowid as row, session, at, model, kind, input, output, cacheRead, cacheCreation, costUsd, durationMs, isInferred, isMissing, turn${oldColumns} from requests where ${[...wanted, ...(session === null ? [] : ['session = $session'])].join(' and ')} and (at, rowid) > ($at, $row) order by at, rowid limit ${readAtOnce}`)
            .all({ $at: at, $row: row, ...(task !== undefined || commit !== undefined ? {} : { $since: since, $until: until }), ...(session === null ? {} : { $session: session }), ...(task === undefined ? {} : { $task: task }), ...(commit === undefined ? {} : { $commit: commit }) })
          const last = rows.at(-1)
          if (last === undefined) break
          const unknown = [...new Set(rows.flatMap(({ turn }) => (turn === null || turn === 0 || turns.has(turn) ? [] : [turn])))]
          for (let from = 0; from < unknown.length; from += 500) for (const each of turnsOf(unknown.slice(from, from + 500))) turns.set(each.id, turnOf(each))
          yield rows.map(({ row: _row, turn, turnSession, turnAt, tasks, at: when, isInferred, isMissing, ...request }) => ({
            ...request,
            at: iso(when),
            isInferred: isInferred === 1,
            ...(isMissing === 1 ? { isMissing: true as const } : {}),
            ...(turn !== null && turns.has(turn) ? { turn: turns.get(turn) as StoredTurn } : turn === null && tasks !== null && tasks !== undefined && turnSession !== null && turnSession !== undefined && turnAt !== null && turnAt !== undefined ? { turn: { session: turnSession, at: iso(turnAt), tasks: tasks === '' ? [] : tasks.split(',') } } : {}),
          }))
          if (rows.length < readAtOnce) break
          ;[at, row] = [last.at, last.row]
          await otherWork()
        }
      }
    },
    leftOut(task: string, claims: readonly { readonly sessions: readonly string[]; readonly from: string; readonly to: string }[]): Total {
      const spans: (readonly [number, number])[] = []
      const total = { costUsd: 0, input: 0, output: 0, cacheRead: 0, cacheCreation: 0, requests: 0, spans }
      for (const { sessions, from, to } of claims) {
        const rows = sqlite
          .query<{ at: number; durationMs: number | null; costUsd: number | null; input: number; output: number; cacheRead: number; cacheCreation: number }, (string | number)[]>(
            `select r.at, r.durationMs, r.costUsd, r.input, r.output, r.cacheRead, r.cacheCreation from requests r join turns t on t.id = r.turn where t.session in (${sessions.map(() => '?').join(', ') || 'null'}) and t.at >= ? and t.at <= ? and not exists (select 1 from turn_tasks where turn = t.id and task = ?)`,
          )
          .all(...sessions, Date.parse(from), Date.parse(to), task)
        for (const row of rows) {
          total.costUsd += row.costUsd ?? 0
          total.input += row.input
          total.output += row.output
          total.cacheRead += row.cacheRead
          total.cacheCreation += row.cacheCreation
          total.requests += 1
          if (row.durationMs !== null) spans.push([row.at - row.durationMs, row.at])
        }
      }
      return totalOf(total)
    },
    async reask(translated: Translate): Promise<boolean> {
      const from = sqlite.query<{ reasked: number }, []>('select reasked from translated').get()?.reasked ?? 0
      const rows = otherRequests.all(from, translatedAtOnce)
      const last = rows.at(-1)
      if (last === undefined) return false
      const found = await Promise.all(
        rows.map(async ({ row, trace, span }) => {
          const held = spanOfRequest.get(trace, span)
          return { row, trace, span, kind: held === null ? null : ((await translated(attributesIn(held)))?.kind ?? null) }
        }),
      )
      sqlite.transaction(() => {
        for (const { row, trace, span, kind } of found) {
          if (kind === 'mod') {
            dropRequest.run(row)
            dropSpan.run(trace, span)
          } else if (kind !== null && kind !== 'other') kindRequest.run(kind, row)
        }
        sqlite.query('update translated set reasked = ?').run(last.row)
        lowerMark.run()
      })()
      return rows.length === translatedAtOnce
    },
    async work({ translate, turnsOf, indexedUpto, replies, now = Date.now() }: Pass, isBacklog: boolean): Promise<boolean> {
      if (isBacklog) {
        const reasking = translate === undefined ? false : await this.reask(translate)
        const migrating = migrateStep()
        const ingesting = ingestCommits(true)
        const missing = await this.missed(replies, now, true)
        return reasking || migrating || ingesting || missing
      }
      const turning = await this.turn({ turnsOf, indexedUpto, now })
      const tying = ingestCommits(false) || tieCommits(now)
      const missing = await this.missed(replies, now, false)
      return turning || tying || missing
    },
    async turn({ turnsOf, indexedUpto, now = Date.now() }: Omit<Pass, 'replies'>): Promise<boolean> {
      const sessions = sqlite.query<{ session: string }, [number]>(`select session from requests where turn is null${isMigrating ? ' and tasks is null' : ''} group by session order by min(at) limit ?`).all(sessionsAtOnce)
      let more = false
      for (const { session } of sessions) {
        const indexed = await indexedUpto(session)
        const ready = Math.max(indexed === undefined ? 0 : Date.parse(indexed) + indexedLagMs, now - indexedWithinMs)
        const rows = sqlite.query<{ row: number; at: number }, [string, number, number]>(`select rowid as row, at from requests where session = ? and turn is null${isMigrating ? ' and tasks is null' : ''} and at <= ? order by at limit ?`).all(session, ready, turnedAtOnce)
        const [first] = rows
        if (first === undefined) continue
        const turnAt = turnsOf(iso(first.at))
        const turns = await Promise.all(rows.map(({ at }) => turnAt(session, iso(at))))
        sqlite.transaction(() => rows.forEach(({ row }, index) => setTurn.run(turns[index] === undefined ? 0 : turnFor(turns[index]), row)))()
        more ||= rows.length === turnedAtOnce || (sessions.length === sessionsAtOnce && session === sessions.at(-1)?.session)
        await otherWork()
      }
      return more
    },
    async missed(read: Pass['replies'], now = Date.now(), isBacklog = true): Promise<boolean> {
      const held = passedRow.get()?.missed
      const from = held ?? sqlite.query<{ upto: number }, []>('select upto from imported').get()?.upto
      if (from === undefined) return false
      const limit = now - indexedWithinMs
      if (limit - from < stepMs) return false
      if (!isBacklog && limit - from > nearMs) return true
      const until = Math.min(limit, from + dayMs)
      const replies = await read({ since: iso(from), until: iso(until) })
      const [first] = replies
      if (first !== undefined) {
        const sent = sqlite.query<Pick<StoredRequest, 'session' | 'model' | 'input' | 'output' | 'cacheRead' | 'cacheCreation'>, [number, number]>('select session, model, input, output, cacheRead, cacheCreation from requests where at >= ? and at < ?').all(Date.parse(first.at) - exportedWithinMs, until + exportedWithinMs)
        const missed = missedReplies(replies, sent)
        sqlite.transaction(() => {
          for (const reply of missed) keepMissing.run(reply.id, reply.session, Date.parse(reply.at), reply.model, reply.kind, reply.input, reply.output, reply.cacheRead, reply.cacheCreation)
        })()
      }
      sqlite.query('update translated set missed = ?').run(until)
      return until < limit && (isBacklog || (await this.missed(read, now, false)))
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

const claimedUntil = (claim: Claim, now: number) => claim.to ?? (claim.until < iso(now) ? claim.until : iso(now))

export function workTelemetry(telemetry: Telemetry, costs: CostSources, { translated, translate, report }: { readonly translated: () => Promise<void>; readonly translate?: Translate; readonly report: (error: unknown) => void }) {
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
  const pass = () => ({ ...(translate === undefined ? {} : { translate }), turnsOf: (since: string) => createTurns(costs, since), indexedUpto: (session: string) => costs.indexedUpto(session), replies: (within: { readonly since: string; readonly until: string }) => costs.replies(within) })
  let left = { fresh: false, backlog: false }
  const worked = sharedPass(async () => {
    await translated()
    await importPast()
    left = { ...left, fresh: await telemetry.work(pass(), false) }
    if (left.fresh) drive()
  })
  const caught = sharedPass(async () => {
    left = { ...left, backlog: await telemetry.work(pass(), true) }
  })
  const settled = async (isBacklogOnly = false) => {
    do {
      if (!isBacklogOnly) {
        await worked()
        await otherWork()
      }
      await caught()
      await otherWork()
    } while ((left.fresh && !isBacklogOnly) || left.backlog)
  }
  let isDriving = false
  const drive = (isBacklogOnly = false) => {
    if (isDriving) return
    isDriving = true
    void settled(isBacklogOnly)
      .catch((error: unknown) => report(error))
      .finally(() => {
        isDriving = false
      })
  }
  return { worked, settled, drive }
}

export function serveTelemetry(telemetry: Telemetry, { here, rolesOf, others, worked, costs }: { readonly here: () => Promise<Place>; readonly rolesOf: (session: string) => Promise<readonly string[]>; readonly others: () => Promise<readonly OtherDevice[]>; readonly worked: () => Promise<void>; readonly costs: CostSources }): Implementation {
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
  const withLeftOut = (rows: readonly CostRow[], filter: CostFilter, by: readonly CostKey[]): readonly CostRow[] => {
    if (by.length !== 1 || by[0] !== 'task') return rows
    const now = Date.now()
    const named = filter.task === undefined ? undefined : canonicalId(filter.task)
    const claims = costs.claims(filter.since ?? iso(0)).filter((claim) => (named === undefined || claim.task === named) && (filter.until === undefined || claim.from < filter.until))
    const left = new Map<string, Total>()
    for (const task of new Set(claims.map((claim) => claim.task))) {
      const total = telemetry.leftOut(task, claims.filter((claim) => claim.task === task).map((claim) => ({ sessions: costs.sessionsOf(claim.actor), from: claim.from, to: claimedUntil(claim, now) })))
      if (total.requests > 0) left.set(task, total)
    }
    const held = new Set(rows.map((row) => row.group.task))
    const empty = { costUsd: 0, isInferred: false, input: 0, output: 0, cacheRead: 0, cacheCreation: 0, requests: 0, missing: 0, activeMs: 0 }
    return [...rows, ...[...left.keys()].filter((task) => !held.has(task)).map((task): CostRow => ({ group: { task }, ...empty }))].map((row) => {
      const total = row.group.task === undefined ? undefined : left.get(row.group.task)
      return total === undefined ? row : { ...row, leftOut: total }
    })
  }
  return {
    sum: async (given: unknown, options?: unknown): Promise<CostPage> => {
      const { filter, by, isEvery } = costAskOf(given, options)
      await worked()
      const { since, until } = filter
      const sessions = await sessionsWithin(filter, () => telemetry.requestSessions())
      const window = { ...(since === undefined ? {} : { since }), ...(until === undefined ? {} : { until }), ...(sessions === undefined ? {} : { sessions }) }
      const task = filter.task === undefined ? undefined : canonicalId(filter.task)
      const rows = withLeftOut(await sumCosts(telemetry.requests({ ...window, ...(task === undefined ? {} : { task }), ...(filter.commit === undefined ? {} : { commit: filter.commit }), isByCommit: by.includes('commit') }), filter, by, costs), filter, by)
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
