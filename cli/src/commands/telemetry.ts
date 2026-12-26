import type { JsonValue } from '@cmodjs/core/src/records.js'
import { parseArgs } from 'node:util'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { methodName, telemetryInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { sinceOf } from './sessions.js'
import { recordCommit } from '../commits.js'
import { currentSession } from '../process.js'
import { withServe } from '../script.js'
import { costKeys, type CostFilter, type CostKey, type CostRow } from '../costs.js'
import type { CostPage, TelemetryFilter, TelemetryPage } from '../telemetry.js'

export const summary = 'Sum what sessions cost, and query their traces and events, on this device or on every device.'

export const help = `Usage: cmod telemetry sum [--by <key>]... [--task <thread>] [--agent <agent>] [--project <channel>] [--commit <sha>] [--session <session>]... [--role <role>]... [--since 2d] [--until <time>] [--every-device] [--json]
       cmod telemetry query [--session <session>]... [--role <role>]... [--name <span>] [--attribute <key>=<json>]... [--since 2d] [--limit <count>] [--every-device] [--json]
       cmod telemetry commit

${summary}

cmod serve receives the OpenTelemetry traces and events of each session cmod
starts or resumes, on 127.0.0.1:4318 as OTLP http/json, and keeps them on this
device in telemetry.sqlite, never backed up. A session keeps them for the
keep its roles or its agent set, as in telemetry: { keep: 14d }, and for good
without one.

sum adds up what model requests cost: dollars, tokens by kind, requests, the
replies telemetry missed, with their tokens and no dollars, and active time, one
line for each group of --by, most dollars first. --by takes
${costKeys.join(', ')},
once for each key to group by. A request counts to the Board task of the prompt
that started its turn: the --task it was sent with, else the one thread the
prompt names. A prompt that names several counts to none of them, and each row
shows it on a line of its own, "+ tokens shared with" the other tasks. A prompt
that names none, or that a person typed, counts to none. The prompt an agent
starts a session with counts to the thread it names. A task's row also shows
"+ tokens left out, while its agent held it", the work its agent did in turns
that name no task, while it held the task. A commit's cost holds every turn on
its task since the session's commit before it. Two commits of one turn share it.
A cost with a ~ before it holds replies from before this device received
telemetry, priced from their tokens with a public price table. A day of old
records is worked out once, while cmod serve runs, and the sum over it reads
the old way until then.

query prints each span and event, oldest first, with its device, session, name
and duration. --session, --role, --name and --attribute narrow it, --since
takes a duration such as 2d, and --limit caps each device's answer at 1000 by
default. --every-device asks every device cmod reaches and names each one that
did not answer.

commit records the commit a session just made, or the commits it rewrote. git
runs it after each commit and rewrite in a session cmod launched, beside the
repository's own hooks, and a repository in a temporary folder records none.`

export async function run(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      session: { type: 'string', multiple: true },
      role: { type: 'string', multiple: true },
      name: { type: 'string' },
      attribute: { type: 'string', multiple: true },
      since: { type: 'string' },
      until: { type: 'string' },
      by: { type: 'string', multiple: true },
      task: { type: 'string' },
      agent: { type: 'string' },
      project: { type: 'string' },
      commit: { type: 'string' },
      limit: { type: 'string' },
      'every-device': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
    },
  })
  if (positionals[0] === 'commit') {
    const session = currentSession(process.env)
    if (session !== undefined) await recordCommit(session, positionals.length > 1 ? await Bun.stdin.text() : '')
    return 0
  }
  if (positionals[0] === 'sum' && positionals.length === 1) return sum(values)
  if (positionals[0] !== 'query' || positionals.length > 1) throw new Error(help)
  const attributes = Object.fromEntries(
    (values.attribute ?? []).map((pair) => {
      const at = pair.indexOf('=')
      if (at < 1) throw new Error(`cmod telemetry query takes --attribute <key>=<json>, such as tool_name="Bash", and ${pair} has no =.`)
      return [pair.slice(0, at), JSON.parse(pair.slice(at + 1)) as unknown]
    }),
  )
  const since = sinceOf(values.since)
  const filter: TelemetryFilter = {
    ...(values.session === undefined ? {} : { sessions: values.session }),
    ...(values.role === undefined ? {} : { roles: values.role }),
    ...(values.name === undefined ? {} : { name: values.name }),
    ...(Object.keys(attributes).length === 0 ? {} : { attributes: attributes as Readonly<Record<string, JsonValue>> }),
    ...(since.since === undefined ? {} : { since: since.since }),
    ...(values.limit === undefined ? {} : { limit: Number(values.limit) }),
  }
  const page = await asked<TelemetryPage>('query', filter, values['every-device'] ? { on: 'every' } : {})
  if (values.json) {
    process.stdout.write(`${JSON.stringify(page)}\n`)
    return 0
  }
  const lines = [
    ...page.spans.map((span) => `${span.start}  ${span.device.name}  ${span.session ?? '-'}  ${span.name}  ${Date.parse(span.end) - Date.parse(span.start)}ms`),
    ...(page.spans.length === 0 ? ['No spans or events.'] : []),
    ...page.unreached.map((device) => `${device.name} did not answer.`),
  ]
  process.stdout.write(`${lines.join('\n')}\n`)
  return 0
}

const asked = <Page>(method: string, ...args: readonly unknown[]) => withServe('telemetry', (client) => client.request<Page>(methodName(telemetryInterface, method), args), (called) => Promise.reject(new RpcError(rpcCodes.methodNotFound, `cmod telemetry answers no ${called}.`)))

type SumValues = { readonly [Key in 'since' | 'until' | 'task' | 'agent' | 'project' | 'commit']?: string } & { readonly by?: string[]; readonly session?: string[]; readonly role?: string[]; readonly 'every-device': boolean; readonly json: boolean }

async function sum(values: SumValues): Promise<number> {
  const by = (values.by ?? []).flatMap((each) => each.split(',')).map((key) => {
    if (!costKeys.includes(key as CostKey)) throw new Error(`cmod telemetry sum takes --by ${costKeys.join(', ')}, and ${key} is none of them.`)
    return key as CostKey
  })
  const until = values.until === undefined ? undefined : new Date(values.until)
  if (until !== undefined && Number.isNaN(until.getTime())) throw new Error(`cmod telemetry sum takes --until as a time, such as 2026-12-22T12:00Z, and ${values.until} is none.`)
  const filter: CostFilter = {
    ...sinceOf(values.since),
    ...(until === undefined ? {} : { until: until.toISOString() }),
    ...(values.session === undefined ? {} : { sessions: values.session }),
    ...(values.role === undefined ? {} : { roles: values.role }),
    ...Object.fromEntries((['task', 'agent', 'project', 'commit'] as const).flatMap((key) => (values[key] === undefined ? [] : [[key, values[key]]]))),
  }
  const page = await asked<CostPage>('sum', filter, { by, ...(values['every-device'] ? { on: 'every' } : {}) })
  process.stdout.write(values.json ? `${JSON.stringify(page)}\n` : `${[...table(by, page.rows), ...page.unreached.map((device) => `${device.name} did not answer.`)].join('\n')}\n`)
  return 0
}

const tokens = (count: number) => (count >= 1_000_000 ? `${(count / 1_000_000).toFixed(1)}M` : count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count))

const duration = (ms: number) => {
  const minutes = Math.round(ms / 60_000)
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m` : minutes > 0 ? `${minutes}m` : `${Math.round(ms / 1000)}s`
}

function table(by: readonly CostKey[], rows: readonly CostRow[]): string[] {
  if (rows.length === 0) return ['No model requests.']
  const shown = (key: CostKey, value: string) => (key === 'commit' ? value.replace(/\b[0-9a-f]{40}\b/g, (sha) => sha.slice(0, 8)) : value)
  const lines = [
    [...by, 'cost', 'input', 'output', 'cache read', 'cache write', 'requests', 'missing', 'active'],
    ...rows.map((row) => [...by.map((key) => shown(key, row.group[key] ?? 'none')), `${row.isInferred ? '~' : ''}$${row.costUsd.toFixed(2)}`, tokens(row.input), tokens(row.output), tokens(row.cacheRead), tokens(row.cacheCreation), String(row.requests), String(row.missing), duration(row.activeMs)]),
  ]
  const widths = lines[0]?.map((_, column) => Math.max(...lines.map((line) => line[column]?.length ?? 0))) ?? []
  const aligned = lines.map((line) => line.map((cell, column) => (column < by.length ? cell.padEnd(widths[column] ?? 0) : cell.padStart(widths[column] ?? 0))).join('  ').trimEnd())
  const all = ({ input, output, cacheRead, cacheCreation }: Pick<CostRow, 'input' | 'output' | 'cacheRead' | 'cacheCreation'>) => tokens(input + output + cacheRead + cacheCreation)
  return [
    ...aligned.slice(0, 1),
    ...rows.flatMap((row, at) => [
      aligned[at + 1] ?? '',
      ...(row.shared === undefined ? [] : [`  + ${all(row.shared)} tokens shared with ${row.shared.with.map((name) => shown('task', name)).join(', ')}`]),
      ...(row.leftOut === undefined ? [] : [`  + ${all(row.leftOut)} tokens left out, while its agent held it`]),
    ]),
  ]
}
