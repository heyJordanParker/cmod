import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { cmod, cmodWith, deleteTemporaryHomes, spawningTestLimitMs, writeFiles } from './cmod.js'
import { deviceHome, listsDevices, stopAll } from './interfaces-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterEach(stopAll)
afterAll(deleteTemporaryHomes)

const freePort = () => {
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() })
  const { port } = server
  void server.stop(true)
  return String(port)
}

const nanos = (at: string) => String(BigInt(Date.parse(at)) * 1_000_000n)

const text = (value: string) => ({ stringValue: value })

const traces = (session: string, spans: readonly { readonly id: string; readonly parent?: string; readonly name: string; readonly start: string; readonly end: string; readonly tool?: string }[]) => ({
  resourceSpans: [
    {
      resource: { attributes: [{ key: 'service.name', value: text('claude-code') }] },
      scopeSpans: [
        {
          spans: spans.map((span) => ({
            traceId: 't1',
            spanId: span.id,
            ...(span.parent === undefined ? {} : { parentSpanId: span.parent }),
            name: span.name,
            startTimeUnixNano: nanos(span.start),
            endTimeUnixNano: nanos(span.end),
            attributes: [{ key: 'session.id', value: text(session) }, ...(span.tool === undefined ? [] : [{ key: 'tool_name', value: text(span.tool) }])],
          })),
        },
      ],
    },
  ],
})

const exported = async (port: string, path: string, body: unknown) => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return response.status
}

type Page = { readonly spans: readonly { readonly name: string; readonly session: string | null; readonly parent: string | null; readonly device: { readonly name: string }; readonly attributes: Readonly<Record<string, unknown>> }[]; readonly unreached: readonly { readonly name: string }[] }

const queried = async (home: string, ...args: string[]) => JSON.parse((await cmod(home, 'telemetry', 'query', '--json', ...args)).stdout) as Page

test("cmod telemetry query answers the turns, tool calls, and events a session exported to this device's cmod serve, narrowed by session, name, and attribute", async () => {
  const port = freePort()
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', () => ({}), { CMOD_TELEMETRY_PORT: port })
  const statuses = [
    await exported(port, '/v1/traces', traces('worker', [
      { id: 'turn', name: 'claude_code.interaction', start: '2026-12-20T10:00:00Z', end: '2026-12-20T10:00:09Z' },
      { id: 'bash', parent: 'turn', name: 'claude_code.tool', start: '2026-12-20T10:00:02Z', end: '2026-12-20T10:00:05Z', tool: 'Bash' },
    ])),
    await exported(port, '/v1/traces', traces('planner', [{ id: 'plan', name: 'claude_code.interaction', start: '2026-12-20T11:00:00Z', end: '2026-12-20T11:00:01Z' }])),
    await exported(port, '/v1/logs', { resourceLogs: [{ scopeLogs: [{ logRecords: [{ timeUnixNano: nanos('2026-12-20T10:00:04Z'), attributes: [{ key: 'event.name', value: text('claude_code.api_request') }, { key: 'session.id', value: text('worker') }, { key: 'cost_usd', value: { doubleValue: 0.25 } }] }] }] }] }),
  ]

  const all = await queried(mac.home)
  const worker = await queried(mac.home, '--session', 'worker')
  const tools = await queried(mac.home, '--name', 'claude_code.tool', '--attribute', 'tool_name="Bash"')

  expect(statuses).toEqual([200, 200, 200])
  expect(all.spans.map(({ name, session, device }) => [name, session, device.name])).toEqual([
    ['claude_code.interaction', 'worker', 'mac'],
    ['claude_code.tool', 'worker', 'mac'],
    ['claude_code.api_request', 'worker', 'mac'],
    ['claude_code.interaction', 'planner', 'mac'],
  ])
  expect(worker.spans.map(({ name }) => name)).toEqual(['claude_code.interaction', 'claude_code.tool', 'claude_code.api_request'])
  expect(tools.spans.map(({ parent, attributes }) => [parent, attributes['tool_name']])).toEqual([['turn', 'Bash']])
})

test('cmod telemetry query --every-device answers the spans of each device cmod reaches, each from its own device', async () => {
  const [macPort, devboxPort] = [freePort(), freePort()]
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222', () => ({}), { CMOD_TELEMETRY_PORT: devboxPort })
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', () => ({}), { CMOD_TELEMETRY_PORT: macPort })
  await listsDevices(mac, devbox)
  await exported(macPort, '/v1/traces', traces('here', [{ id: 'a', name: 'claude_code.interaction', start: '2026-12-20T10:00:00Z', end: '2026-12-20T10:00:01Z' }]))
  await exported(devboxPort, '/v1/traces', traces('there', [{ id: 'b', name: 'claude_code.interaction', start: '2026-12-20T09:00:00Z', end: '2026-12-20T09:00:01Z' }]))

  const own = await queried(mac.home)
  const every = await queried(mac.home, '--every-device')

  expect(own.spans.map(({ session, device }) => [session, device.name])).toEqual([['here', 'mac']])
  expect([every.spans.map(({ session, device }) => [session, device.name]), every.unreached]).toEqual([[['there', 'devbox'], ['here', 'mac']], []])
})

test("a session's spans older than the telemetry keep of its roles are deleted as new ones arrive, and --role answers only sessions with that role", async () => {
  const port = freePort()
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', (home) => ({
    '.agents/roles/default.md': '---\ndescription: Every session\nmetadata:\n  cmod:\n    telemetry:\n      keep: 1d\n---\n',
    [`.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`]: `${JSON.stringify({ type: 'user', uuid: 'u1', sessionId: 'worker', timestamp: '2026-12-20T10:00:00.000Z', cwd: join(home, 'work'), message: { role: 'user', content: 'Go' } })}\n`,
  }), { CMOD_TELEMETRY_PORT: port })
  await writeFiles(mac.home, { 'work/.keep': '' })
  await cmodWith(mac.home, {}, 'sessions', 'index')
  const recent = new Date(Date.now() - 60_000).toISOString()
  const old = new Date(Date.now() - 3 * 24 * 60 * 60_000).toISOString()
  await exported(port, '/v1/traces', traces('worker', [{ id: 'old', name: 'claude_code.interaction', start: old, end: old }, { id: 'new', name: 'claude_code.interaction', start: recent, end: recent }]))

  const kept = await queried(mac.home)
  const byRole = await queried(mac.home, '--role', 'default')
  const byOtherRole = await queried(mac.home, '--role', 'reviewer')

  expect(kept.spans.map(({ session }) => session)).toEqual(['worker'])
  expect([byRole.spans.length, byOtherRole.spans.length]).toEqual([1, 0])
})
