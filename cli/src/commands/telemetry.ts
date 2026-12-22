import type { JsonValue } from '@cmodjs/core/src/records.js'
import { parseArgs } from 'node:util'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { methodName, telemetryInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { sinceOf } from './sessions.js'
import { recordCommit } from '../commits.js'
import { currentSession } from '../process.js'
import { withServe } from '../script.js'
import type { TelemetryFilter, TelemetryPage } from '../telemetry.js'

export const summary = 'Query the traces and events of every session on this device, or on every device.'

export const help = `Usage: cmod telemetry query [--session <session>]... [--role <role>]... [--name <span>] [--attribute <key>=<json>]... [--since 2d] [--limit <count>] [--every-device] [--json]
       cmod telemetry commit

${summary}

cmod serve receives the OpenTelemetry traces and events of each session cmod
starts or resumes, on 127.0.0.1:4318 as OTLP http/json, and keeps them on this
device in telemetry.sqlite, never backed up. A session keeps them for the
telemetry.keep under cmod in its roles' metadata, such as 14d, and for good
without one.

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
  const page = await withServe('telemetry', (client) => client.request<TelemetryPage>(methodName(telemetryInterface, 'query'), [filter, values['every-device'] ? { on: 'every' } : {}]), (called) => Promise.reject(new RpcError(rpcCodes.methodNotFound, `cmod telemetry answers no ${called}.`)))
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
