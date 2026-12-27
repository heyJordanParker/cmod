import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { DeviceId } from '@cmodjs/core/src/ids.js'
import { Database } from 'bun:sqlite'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { commitHooks } from '../src/commits.js'
import { capture, run } from '../src/process.js'
import type { CostSources } from '../src/costs.js'
import { openTelemetry, serveTelemetry, telemetryInWorker } from '../src/telemetry.js'
import { openStore } from '../src/database.js'
import { sessionsDatabase } from '../src/session-records.js'
import { cmod, cmodExecutable, cmodWith, deleteTemporaryHomes, environment, spawningTestLimitMs, startCmodWith, temporaryHome, writeFiles, freePort } from './cmod.js'
import { deviceHome, listsDevices, stopAll } from './interfaces-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterEach(stopAll)
afterAll(deleteTemporaryHomes)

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
  const statuses = [
    await exported(macPort, '/v1/traces', traces('here', [{ id: 'a', name: 'claude_code.interaction', start: '2026-12-20T10:00:00Z', end: '2026-12-20T10:00:01Z' }])),
    await exported(devboxPort, '/v1/traces', traces('there', [{ id: 'b', name: 'claude_code.interaction', start: '2026-12-20T09:00:00Z', end: '2026-12-20T09:00:01Z' }])),
  ]

  const own = await queried(mac.home)
  const every = await queried(mac.home, '--every-device')

  expect(statuses).toEqual([200, 200])
  expect(own.spans.map(({ session, device }) => [session, device.name])).toEqual([['here', 'mac']])
  expect([every.spans.map(({ session, device }) => [session, device.name]), every.unreached]).toEqual([[['there', 'devbox'], ['here', 'mac']], []])
})

test("a session's spans older than the telemetry keep of its roles are deleted as new ones arrive, and --role answers only sessions with that role", async () => {
  const port = freePort()
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', (home) => ({
    '.agents/roles/default.md': '---\ndescription: Every session\ntelemetry: { keep: 1d }\n---\n',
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

test("a session whose record names another computer gets its roles from the home folder alone, in the list, in its own read, and in --role, and a session of this computer from its own folder too", async () => {
  const port = freePort()
  const agent = (role: string) => `---\ndescription: Builds\nroles: [${role}]\n---\n`
  const home = await temporaryHome()
  const folder = `.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}`
  const told = (session: string) => `${JSON.stringify({ type: 'user', uuid: `u-${session}`, sessionId: session, timestamp: '2026-12-20T10:00:00.000Z', cwd: join(home, 'work'), message: { role: 'user', content: 'Go' } })}\n`
  await writeFiles(home, {
    '.agents/roles/atHome.md': '---\ndescription: From the home folder\n---\n',
    '.agents/agents/builder/AGENT.md': agent('atHome'),
    'work/.agents/roles/inFolder.md': '---\ndescription: From the folder\n---\n',
    'work/.agents/agents/builder/AGENT.md': agent('inFolder'),
    [`${folder}/there.jsonl`]: told('there'),
    [`${folder}/here.jsonl`]: told('here'),
    '.local/share/cmod/.keep': '',
  })
  const store = openStore(join(home, '.local/share/cmod/cmod.sqlite'))
  const records = store.create({ name: sessionsDatabase, isReplicated: true })
  records.put({ id: 'there', body: { device: { id: '22222222-2222-2222-2222-222222222222', name: 'devbox' }, agentType: 'builder' }, base: null })
  records.put({ id: 'here', body: { agentType: 'builder' }, base: null })
  store.close()
  await startCmodWith(home, { CMOD_TELEMETRY_PORT: port }, 'serve').firstLine()
  await cmodWith(home, {}, 'sessions', 'index')
  const now = new Date().toISOString()
  for (const session of ['there', 'here']) await exported(port, '/v1/traces', traces(session, [{ id: session, name: 'claude_code.interaction', start: now, end: now }]))

  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--every-project', '--json')).stdout) as readonly { readonly id: string; readonly roles: readonly { readonly name: string }[] }[]
  const own = JSON.parse((await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'there' }, 'sessions', 'current', '--json')).stdout) as (typeof listed)[number]
  const byHomeRole = await queried(home, '--role', 'atHome')
  const byFolderRole = await queried(home, '--role', 'inFolder')

  expect(Object.fromEntries(listed.map(({ id, roles }) => [id, roles.map((role) => role.name)]))).toEqual({ there: ['atHome'], here: ['inFolder'] })
  expect(own.roles.map((role) => role.name)).toEqual(['atHome'])
  expect([byHomeRole, byFolderRole].map((page) => page.spans.map(({ session }) => session))).toEqual([['there'], ['here']])
})

test("a session whose roles keep its telemetry for different times keeps it for the longest of them", async () => {
  const port = freePort()
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', (home) => ({
    '.agents/roles/default.md': '---\ndescription: Every session\ntelemetry: { keep: [5d, 1d] }\n---\n',
    [`.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`]: `${JSON.stringify({ type: 'user', uuid: 'u1', sessionId: 'worker', timestamp: '2026-12-20T10:00:00.000Z', cwd: join(home, 'work'), message: { role: 'user', content: 'Go' } })}\n`,
  }), { CMOD_TELEMETRY_PORT: port })
  await writeFiles(mac.home, { 'work/.keep': '' })
  await cmodWith(mac.home, {}, 'sessions', 'index')
  const ago = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000).toISOString()

  await exported(port, '/v1/traces', traces('worker', [{ id: 'week', name: 'claude_code.interaction', start: ago(7), end: ago(7) }, { id: 'days', name: 'claude_code.tool', start: ago(3), end: ago(3) }]))

  expect((await queried(mac.home)).spans.map(({ name }) => name)).toEqual(['claude_code.tool'])
})

test("a session's commit and its amend are recorded beside the repository's own hook, and a commit in a temporary folder is not", async () => {
  const port = freePort()
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', () => ({}), { CMOD_TELEMETRY_PORT: port })
  const folder = await mkdtemp(join(import.meta.dir, 'repository-'))
  await writeFiles(mac.home, { '.local/share/cmod/programs/cmod': cmodExecutable })
  await capture(['chmod', '+x', join(mac.home, '.local/share/cmod/programs/cmod')])
  const env = { ...environment(mac.home), CMOD_TELEMETRY_PORT: port, CLAUDE_CODE_SESSION_ID: 'worker', GIT_AUTHOR_NAME: 'Alice', GIT_AUTHOR_EMAIL: 'alice@example.com', GIT_COMMITTER_NAME: 'Alice', GIT_COMMITTER_EMAIL: 'alice@example.com', ...commitHooks(environment(mac.home)) }
  const git = async (cwd: string, ...args: string[]) => (await run(['git', ...args], { cwd, env })).trim()
  try {
    await git(folder, 'init', '-q')
    await writeFiles(folder, { '.git/hooks/post-commit': '#!/bin/sh\necho own >> own.txt\n' })
    await capture(['chmod', '+x', join(folder, '.git/hooks/post-commit')])
    await git(folder, 'commit', '-q', '--allow-empty', '-m', 'one')
    const first = await git(folder, 'rev-parse', 'HEAD')
    await git(folder, 'commit', '-q', '--amend', '--allow-empty', '-m', 'one, reworded')
    const amended = await git(folder, 'rev-parse', 'HEAD')
    await writeFiles(mac.home, { 'tmp/fixture/.keep': '' })
    await git(join(mac.home, 'tmp/fixture'), 'init', '-q')
    await git(join(mac.home, 'tmp/fixture'), 'commit', '-q', '--allow-empty', '-m', 'fixture')

    const { spans } = await queried(mac.home, '--session', 'worker')

    expect(spans.map(({ name, attributes }) => [name, attributes['cmod.repository'], attributes['cmod.commit.rewritten'], attributes['vcs.ref.head.revision']])).toEqual([
      ['commit', folder, undefined, first],
      ['commit', folder, undefined, amended],
      ['commit.rewrite', folder, first, amended],
    ])
    expect(await Bun.file(join(folder, 'own.txt')).text()).toBe('own\nown\n')
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

const requestsOf = (session: string, requests: readonly { readonly at: string; readonly costUsd: number; readonly tokens?: Readonly<Record<string, number>> }[]) => ({
  resourceLogs: [{ scopeLogs: [{ logRecords: requests.map(({ at, costUsd, tokens = {} }) => ({ timeUnixNano: nanos(at), attributes: Object.entries({ 'event.name': 'api_request', 'session.id': session, model: 'claude-opus-5-6', query_source: 'repl_main_thread' }).map(([key, value]) => ({ key, value: text(value) })).concat([{ key: 'cost_usd', value: { doubleValue: costUsd } as never }, { key: 'duration_ms', value: { intValue: '1000' } as never }, ...Object.entries(tokens).map(([key, value]) => ({ key, value: { intValue: String(value) } as never }))]) })) }] }],
})

test('cmod telemetry sum counts each reply that has no request, with its tokens, and none a fork copied, from the last minute, or from another device', async () => {
  const port = freePort()
  const thread = 'th_aaaabbbbcccc'
  const now = Date.now()
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString()
  const transcript = (home: string) => {
    const row = (type: string, uuid: string, minutesAgo: number, fields: object) => ({ type, uuid, sessionId: 'worker', timestamp: at(minutesAgo), cwd: join(home, 'work'), ...fields })
    const reply = (uuid: string, minutesAgo: number, output: number) => row('assistant', uuid, minutesAgo, { message: { id: `msg_${uuid}`, role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text: 'Done' }], usage: { input_tokens: 1, output_tokens: output, cache_read_input_tokens: 100, cache_creation_input_tokens: 10 } } })
    return [row('user', 'u1', 60, { message: { role: 'user', content: `<cmod-message from="planner">\nBuild #${thread}\n</cmod-message>` } }), { ...reply('a1', 59, 1), forkedFrom: { sessionId: 'planner', messageUuid: 'a1' } }, reply('a2', 58, 2), reply('a3', 57, 3), reply('a3', 57, 4), row('attachment', 'n1', 40, { attachment: { type: 'hook_additional_context', hookName: 'SessionStart', content: [`<cmod_mod>\nAs of ${at(40)}, this session runs on linux, a linux x64 computer with the cmod device id dc896649b2c644849a1caf192c072c77.\n</cmod_mod>`] } }), row('user', 'u2', 39, { message: { role: 'user', content: 'Go on' } }), reply('a4', 38, 6), row('attachment', 'n2', 2, { attachment: { type: 'hook_additional_context', hookName: 'SessionStart', content: [`<cmod_mod>\nAs of ${at(2)}, this session runs on mac, a darwin arm64 computer with the cmod device id 11111111111111111111111111111111.\n</cmod_mod>`] } }), row('user', 'u3', 1, { message: { role: 'user', content: 'Go on' } }), reply('a5', 0, 5)].map((each) => JSON.stringify(each)).join('\n') + '\n'
  }
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', (home) => ({ 'work/.keep': '', [`.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`]: transcript(home) }), { CMOD_TELEMETRY_PORT: port })
  await cmodWith(mac.home, {}, 'sessions', 'index')
  await exported(port, '/v1/logs', requestsOf('worker', [{ at: at(58), costUsd: 1, tokens: { input_tokens: 1, output_tokens: 2, cache_read_tokens: 100, cache_creation_tokens: 10 } }]))
  const { rows } = JSON.parse((await cmod(mac.home, 'telemetry', 'sum', '--json', '--by', 'task')).stdout) as { readonly rows: readonly object[] }

  expect(rows).toEqual([{ group: { task: thread }, costUsd: 1, isInferred: false, input: 2, output: 6, cacheRead: 200, cacheCreation: 20, requests: 1, missing: 1, activeMs: 1000 }])
})

const repliesIn = (cwd: string, replies: readonly { readonly id: string; readonly at: string; readonly usage: Readonly<Record<string, unknown>> }[]) =>
  [{ type: 'user', uuid: 'u1', sessionId: 'worker', timestamp: replies[0]?.at, cwd, message: { role: 'user', content: 'Go' } }, ...replies.map(({ id, at, usage }) => ({ type: 'assistant', uuid: id, sessionId: 'worker', timestamp: at, cwd, message: { id: `msg_${id}`, role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text: 'Done' }], usage } }))].map((row) => `${JSON.stringify(row)}\n`).join('')

const summedByDay = async (home: string, ...args: string[]) => (JSON.parse((await cmod(home, 'telemetry', 'sum', '--json', '--by', 'day', ...args)).stdout) as { readonly rows: readonly { readonly group: { readonly day: string }; readonly costUsd: number; readonly isInferred: boolean; readonly input: number; readonly requests: number; readonly missing: number }[] }).rows.map(({ group, costUsd, isInferred, input, requests, missing }) => [group.day, costUsd, isInferred, input, requests, missing]).toSorted()

const sentAt = (at: string, session = 'worker') => requestsOf(session, [{ at, costUsd: 1, tokens: { input_tokens: 9 } }])

test('cmod telemetry sum counts missing the replies an older index read without keeping them', async () => {
  const port = freePort()
  const env = { CMOD_TELEMETRY_PORT: port }
  const home = await temporaryHome()
  const cwd = join(home, 'work')
  await writeFiles(home, { '.agents/roles/default.md': '---\ndescription: Every session\n---\n', 'work/.keep': '', [`.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`]: repliesIn(cwd, [{ id: 'a1', at: '2026-12-21T12:00:00.000Z', usage: { input_tokens: 3, output_tokens: 1 } }]) })
  const first = startCmodWith(home, env, 'serve')
  await first.firstLine()
  await cmodWith(home, env, 'sessions', 'index')
  first.child.kill()
  await first.done
  const older = new Database(join(home, '.local/share/cmod/history.sqlite'))
  older.exec('delete from replies; pragma user_version = 31')
  older.close()
  await startCmodWith(home, env, 'serve').firstLine()
  await exported(port, '/v1/logs', sentAt('2026-12-20T12:00:00.000Z', 'planner'))

  expect(await summedByDay(home)).toEqual([['2026-12-20', 1, false, 9, 1, 0], ['2026-12-21', 0, false, 3, 0, 1]])
  expect(await summedByDay(home, '--role', 'default', '--session', 'worker')).toEqual([['2026-12-21', 0, false, 3, 0, 1]])
})

test('cmod telemetry sum prices the replies from before this device received telemetry from a public table, once, and only the later ones are missing', async () => {
  const port = freePort()
  const usage = { input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 200_000, cache_creation: { ephemeral_5m_input_tokens: 100_000, ephemeral_1h_input_tokens: 100_000 } }
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', (home) => ({
    '.agents/roles/default.md': '---\ndescription: Every session\n---\n',
    'work/.keep': '',
    [`.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`]: repliesIn(join(home, 'work'), [{ id: 'a1', at: '2026-12-10T12:00:00.000Z', usage }, { id: 'a2', at: '2026-12-21T12:00:00.000Z', usage: { input_tokens: 3, output_tokens: 1 } }]),
  }), { CMOD_TELEMETRY_PORT: port })
  await exported(port, '/v1/logs', sentAt('2026-12-20T12:00:00.000Z'))
  const days = [['2026-12-10', 7.5, true, 1_000_000, 1, 0], ['2026-12-20', 1, false, 9, 1, 0], ['2026-12-21', 0, false, 3, 0, 1]]

  expect(await summedByDay(mac.home)).toEqual(days)
  expect(await summedByDay(mac.home, '--role', 'default')).toEqual(days)
})

test('the requests an older cmod stored are kept, each with the price its harness sent', async () => {
  const path = join(await temporaryHome(), 'telemetry.sqlite')
  const older = new Database(path)
  older.exec("create table requests (trace text not null, span text not null, session text not null, at integer not null, model text not null, kind text not null, input integer not null, output integer not null, cacheRead integer not null, cacheCreation integer not null, costUsd real, durationMs integer, primary key (trace, span)); insert into requests values ('t', 's', 'worker', 1797900000000, 'claude-opus-5-6', 'turn', 1, 2, 3, 4, 5, 1000)")
  older.close()
  const telemetry = openTelemetry(path)
  const kept = await Array.fromAsync(telemetry.requests({}))
  telemetry.close()

  expect(kept.flat()).toEqual([{ session: 'worker', at: '2026-12-22T00:40:00.000Z', model: 'claude-opus-5-6', kind: 'turn', input: 1, output: 2, cacheRead: 3, cacheCreation: 4, costUsd: 5, durationMs: 1000, isInferred: false }])
})

const modRequest = { model: 'claude-haiku-5-5', input: 1, output: 2, cacheRead: 3, cacheCreation: 4, costUsd: 5, durationMs: 1000 } as const

const eventAt = (id: string, at: string, trace = '') => ({ trace, id, parent: null, name: 'api_request', session: 'worker', start: at, end: at, attributes: { id } })

const kindsRead = (kinds: Readonly<Record<string, 'mod' | 'other' | 'turn'>>) => async (attributes: Record<string, unknown>) => {
  const kind = new Map(Object.entries(kinds)).get(String(attributes['id']))
  return kind === undefined ? null : { ...modRequest, kind }
}

test('a request of the kind mod deletes its own span, and the events with no trace id and the other spans of its trace stay', async () => {
  const telemetry = openTelemetry(join(await temporaryHome(), 'telemetry.sqlite'))
  telemetry.record([eventAt('before', '2026-12-20T10:00:05.000Z'), eventAt('summary', '2026-12-20T10:00:06.000Z'), eventAt('after', '2026-12-20T10:00:07.000Z'), eventAt('model', '2026-12-20T10:01:05.000Z', 'mod made'), eventAt('tool', '2026-12-20T10:01:06.000Z', 'mod made'), eventAt('search', '2026-12-20T10:02:05.000Z', 'person asked')])
  await telemetry.translate(kindsRead({ summary: 'mod', model: 'mod', search: 'other' }))
  const kept = (await Array.fromAsync(telemetry.requests({}))).flat().map(({ at, kind }) => [at, kind])
  const traced = telemetry.query({}).map(({ trace, id }) => [trace, id])
  telemetry.close()

  expect(kept).toEqual([['2026-12-20T10:02:05.000Z', 'other']])
  expect(traced).toEqual([['', 'before'], ['', 'after'], ['mod made', 'tool'], ['person asked', 'search']])
})

test('a request that arrives after the newest span was a request of the kind mod is counted', async () => {
  const telemetry = openTelemetry(join(await temporaryHome(), 'telemetry.sqlite'))
  telemetry.record([eventAt('first', '2026-12-20T10:00:05.000Z'), eventAt('summary', '2026-12-20T10:00:06.000Z')])
  await telemetry.translate(kindsRead({ first: 'turn', summary: 'mod', second: 'turn' }))
  telemetry.record([eventAt('second', '2026-12-20T10:00:07.000Z')])
  await telemetry.translate(kindsRead({ first: 'turn', summary: 'mod', second: 'turn' }))
  const kept = (await Array.fromAsync(telemetry.requests({}))).flat().map(({ at }) => at)
  telemetry.close()

  expect(kept).toEqual(['2026-12-20T10:00:05.000Z', '2026-12-20T10:00:07.000Z'])
})

test('a request that arrives after prune deleted the newest span is counted', async () => {
  const telemetry = openTelemetry(join(await temporaryHome(), 'telemetry.sqlite'))
  telemetry.record([{ ...eventAt('old', '2026-12-01T10:00:05.000Z'), session: 'quiet' }])
  await telemetry.translate(kindsRead({ old: 'turn', fresh: 'turn' }))
  const { deleted } = await telemetry.prune('quiet', Date.parse('2026-12-10T00:00:00.000Z'))
  telemetry.record([eventAt('fresh', '2026-12-20T10:00:07.000Z')])
  await telemetry.translate(kindsRead({ old: 'turn', fresh: 'turn' }))
  const kept = (await Array.fromAsync(telemetry.requests({}))).flat().map(({ at }) => at)
  telemetry.close()

  expect([deleted, kept]).toEqual([1, ['2026-12-20T10:00:07.000Z']])
})

test("a request keeps the turn it counts to, so each sum after the first reads no session's prompts again, and a sum of one task reads only its requests", async () => {
  const telemetry = openTelemetry(join(await temporaryHome(), 'telemetry.sqlite'))
  const thread = 'th_aaaabbbbcccc'
  const request = { model: 'claude-opus-5-6', kind: 'turn', input: 1, output: 2, cacheRead: 3, cacheCreation: 4, costUsd: 5, durationMs: 1000 } as const
  const span = (id: string, session: string, at: string) => ({ trace: 't1', id, parent: null, name: 'api_request', session, start: at, end: at, attributes: {} })
  telemetry.record([span('s1', 'worker', '2026-12-20T10:00:05.000Z'), span('s2', 'worker', '2026-12-20T10:01:05.000Z'), span('s3', 'reviewer', '2026-12-20T10:02:05.000Z')])
  await telemetry.translate(async () => request)
  const read: string[] = []
  const turns = () => async (session: string, at: string) => (read.push(session), session === 'worker' && at >= '2026-12-20T10:01' ? { session, at: '2026-12-20T10:01:00.000Z', tasks: [thread] } : undefined)
  await telemetry.label({}, turns)
  await telemetry.label({}, turns)
  const ofTask = (await Array.fromAsync(telemetry.requests({ task: thread }))).flat()
  const turn = telemetry.turnBefore('worker', '2026-12-20T10:03:00.000Z')
  telemetry.close()

  expect(read).toEqual(['worker', 'worker', 'reviewer'])
  expect(ofTask.map(({ session, at, turn }) => [session, at, turn?.tasks])).toEqual([['worker', '2026-12-20T10:01:05.000Z', [thread]]])
  expect(turn).toEqual({ session: 'worker', at: '2026-12-20T10:01:00.000Z', tasks: [thread] })
})

test('cmod telemetry sum counts each request to the thread its turn works on, a background report to the turn that started the work, a commit to the turns before it on its task, and one of a session that keeps no transcript to none', async () => {
  const port = freePort()
  const [checkout, search] = ['th_aaaabbbbcccc', 'th_ddddeeeeffff']
  const transcript = (home: string) => {
    const cwd = join(home, 'work')
    const row = (type: string, uuid: string, at: string, fields: object) => ({ type, uuid, sessionId: 'worker', timestamp: `2026-12-20T${at}.000Z`, cwd, ...fields })
    const prompt = (uuid: string, at: string, content: string, origin?: string) => row('user', uuid, at, { ...(origin === undefined ? {} : { origin: { kind: origin } }), message: { role: 'user', content } })
    const reply = (uuid: string, at: string, block: object = { type: 'text', text: 'Done' }) => row('assistant', uuid, at, { message: { role: 'assistant', model: 'claude-opus-5-6', content: [block] } })
    const report = (uuid: string, at: string, call: string) => prompt(uuid, at, `<task-notification>\n<task-id>${call}</task-id>\n<tool-use-id>${call}</tool-use-id>\n<status>completed</status>\n<summary>Background command completed</summary>\n</task-notification>`, 'task-notification')
    const ended = (uuid: string, at: string) => row('system', uuid, at, { subtype: 'turn_duration' })
    return [
      prompt('u1', '10:00:00', `What is #${search}?`, 'human'),
      reply('a1', '10:00:05'),
      ended('s1', '10:00:06'),
      prompt('u2', '10:01:00', `<cmod-message from="planner">\nBuild #${checkout}\n</cmod-message>`),
      reply('a2', '10:01:05', { type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'bun test', run_in_background: true } }),
      row('user', 'r2', '10:01:06', { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'Command running in background with ID: b1' }] } }),
      reply('a3', '10:01:07'),
      ended('s2', '10:01:08'),
      prompt('u3', '10:02:00', `<cmod-message from="planner">\nAnswer #${search}\n</cmod-message>`),
      reply('a4', '10:02:05'),
      ended('s3', '10:02:06'),
      report('u4', '10:03:00', 'toolu_1'),
      reply('a5', '10:03:05', { type: 'tool_use', id: 'toolu_2', name: 'Bash', input: { command: 'bun run build', run_in_background: true } }),
      row('user', 'r5', '10:03:06', { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_2', content: 'Command running in background with ID: b2' }] } }),
      reply('a6', '10:03:07'),
      ended('s4', '10:03:08'),
      report('u5', '10:04:00', 'toolu_2'),
      reply('a7', '10:04:05'),
    ].map((each) => JSON.stringify(each)).join('\n') + '\n'
  }
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', (home) => ({ 'work/.keep': '', [`.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`]: transcript(home) }), { CMOD_TELEMETRY_PORT: port })
  await cmodWith(mac.home, {}, 'sessions', 'index')
  await exported(port, '/v1/logs', requestsOf('worker', [{ at: '2026-12-20T10:00:05Z', costUsd: 1 }, { at: '2026-12-20T10:01:05Z', costUsd: 2 }, { at: '2026-12-20T10:02:05Z', costUsd: 4 }, { at: '2026-12-20T10:03:05Z', costUsd: 8 }, { at: '2026-12-20T10:04:05Z', costUsd: 16 }]))
  await exported(port, '/v1/logs', requestsOf('unsaved', [{ at: '2026-12-20T10:05:05Z', costUsd: 32 }]))
  const commit = (id: string, at: string, sha: string) => ({ resourceSpans: [{ scopeSpans: [{ spans: [{ traceId: id, spanId: id, name: 'commit', startTimeUnixNano: nanos(at), endTimeUnixNano: nanos(at), attributes: [{ key: 'session.id', value: text('worker') }, { key: 'vcs.ref.head.revision', value: text(sha) }] }] }] }] })
  await exported(port, '/v1/traces', commit('c1', '2026-12-20T10:02:05.500Z', 'a11ce'))
  await exported(port, '/v1/traces', commit('c2', '2026-12-20T10:03:06Z', 'b0b'))
  const summed = async (...args: string[]) => (JSON.parse((await cmod(mac.home, 'telemetry', 'sum', '--json', ...args)).stdout) as { readonly rows: readonly { readonly group: object; readonly costUsd: number; readonly requests: number; readonly activeMs: number }[] }).rows.map(({ group, costUsd, requests, activeMs }) => [group, costUsd, requests, activeMs])

  expect(await summed('--by', 'task')).toEqual([[{ task: 'none' }, 33, 2, 2000], [{ task: checkout }, 26, 3, 3000], [{ task: search }, 4, 1, 1000]])
  expect(await summed('--by', 'commit')).toEqual([[{ commit: 'none' }, 49, 3, 3000], [{ commit: 'b0b' }, 10, 2, 2000], [{ commit: 'a11ce' }, 4, 1, 1000]])
  expect(await summed('--task', checkout, '--by', 'project,model')).toEqual([[{ project: 'work', model: 'claude-opus-5-6' }, 26, 3, 3000]])
  expect(await summed('--commit', 'a11')).toEqual([[{}, 4, 1, 1000]])
})

const shared = { 'service.name': 'claude-code', 'service.version': '2.1.358', 'host.arch': 'arm64', 'os.type': 'darwin', 'os.version': '27.2.0', 'user.id': 'u'.repeat(64), 'organization.id': '11111111-1111-1111-1111-111111111111', 'user.account_uuid': '22222222-2222-2222-2222-222222222222', 'terminal.type': 'xterm-256color', plan: 'subscription', 'workspace.host_paths': ['/Users/someone/Developer/project'], 'session.id': 'worker' }

const event = (index: number, attributes: Record<string, string | number | boolean | readonly string[]> = {}) => {
  const at = new Date(Date.parse('2026-12-20T10:00:00.000Z') + index * 1000).toISOString()
  return { trace: 't1', id: `e${String(index).padStart(4, '0')}`, parent: null, name: 'api_request', session: 'worker', start: at, end: at, attributes: { ...shared, input_tokens: index, 'event.sequence': index, ...attributes } }
}

const attributesRead = (telemetry: ReturnType<typeof openTelemetry>, attributes: Record<string, string | number> = {}) => telemetry.query({ attributes }).map((span) => span.attributes)

test('1,000 events of one session that differ in time and tokens take less than half of the bytes of their attributes, and each reads back whole', async () => {
  const path = join(await temporaryHome(), 'telemetry.sqlite')
  const events = Array.from({ length: 1000 }, (_, index) => event(index))
  const written = openTelemetry(path)
  written.record(events)
  const read = attributesRead(written)
  const bySharedAndOwn = attributesRead(written, { plan: 'subscription', input_tokens: 7 })
  const byShared = attributesRead(written, { 'os.type': 'darwin' })
  const byNeither = attributesRead(written, { 'os.type': 'linux' })
  written.close()
  const { size } = await stat(path)

  expect(size).toBeLessThan(events.reduce((bytes, each) => bytes + JSON.stringify(each.attributes).length, 0) / 2)
  expect(read).toEqual(events.map((each) => each.attributes))
  expect(bySharedAndOwn).toEqual([events[7]!.attributes])
  expect(byShared.length).toBe(1000)
  expect(byNeither).toEqual([])
})

test('an attribute that changes in the middle of a session reads right before and after the change, also across a restart of the store', async () => {
  const path = join(await temporaryHome(), 'telemetry.sqlite')
  const events = [event(0), event(1), event(2, { plan: 'api', 'terminal.type': 'dumb' }), event(3, { plan: 'api' }), event(4), event(5, { extra: true })]
  const first = openTelemetry(path)
  first.record(events.slice(0, 2))
  first.record(events.slice(2, 4))
  first.close()
  const second = openTelemetry(path)
  second.record(events.slice(4))
  const read = attributesRead(second)
  const onApi = attributesRead(second, { plan: 'api' })
  second.close()

  expect(read).toEqual(events.map((each) => each.attributes))
  expect(onApi).toEqual([events[2]!.attributes, events[3]!.attributes])
})

test('the events an older cmod stored read as before, beside the new ones, and a new event is translated with every attribute', async () => {
  const path = join(await temporaryHome(), 'telemetry.sqlite')
  const older = new Database(path)
  older.exec("create table spans (trace text not null, span text not null, parent text, name text not null, session text, start integer not null, end integer not null, attributes text not null, primary key (trace, span))")
  const old = event(0)
  older.query('insert into spans values (?, ?, ?, ?, ?, ?, ?, ?)').run(old.trace, old.id, old.parent, old.name, old.session, Date.parse(old.start), Date.parse(old.end), JSON.stringify(old.attributes))
  older.close()
  const telemetry = openTelemetry(path)
  telemetry.record([event(1), event(2)])
  const read = attributesRead(telemetry)
  const translated: unknown[] = []
  await telemetry.translate(async (attributes) => (translated.push(attributes), null))
  telemetry.close()

  expect(read).toEqual([old, event(1), event(2)].map((each) => each.attributes))
  expect(translated).toEqual(read)
})

test('a sum over 100 sessions with a missed reply each never asks for the openings of a second session before the first is answered, and counts all 100 replies', async () => {
  const path = join(await temporaryHome(), 'telemetry.sqlite')
  const telemetry = openTelemetry(path)
  telemetry.keepImported('2026-12-01T00:00:00.000Z')
  const replies = Array.from({ length: 100 }, (_, index) => ({ session: `s${index}`, at: '2026-12-20T10:00:00.000Z', model: 'claude-haiku-5-5', input: 1, output: 2, cacheRead: 3, cacheCreation: 4, task: '', id: `r${index}`, cacheCreationHour: 0, isFast: 0 }))
  let open = 0
  let most = 0
  const asked = new Set<boolean | undefined>()
  const costs: CostSources = {
    openings: async (_session, _since, isAsIndexed) => {
      asked.add(isAsIndexed)
      most = Math.max(most, ++open)
      await Promise.resolve()
      open -= 1
      return []
    },
    tasksOfMail: () => undefined,
    handedMails: () => [],
    startOf: () => ({}),
    placeOf: async () => ({}),
    commits: async () => [],
    replies: async () => replies,
    readEverySession: async () => undefined,
  }
  const { sum } = serveTelemetry(telemetryInWorker(path), { here: async () => ({ id: DeviceId.parse('11111111111111111111111111111111'), name: 'here' }), rolesOf: async () => [], others: async () => [], translated: async () => undefined, costs }) as unknown as { sum(filter: object, options: object): Promise<{ rows: readonly { missing: number }[] }> }
  const { rows } = await sum({}, { by: ['task'] })
  telemetry.close()

  expect([most, [...asked], rows.map(({ missing }) => missing)]).toEqual([1, [true], [100]])
})

const spanAt = (id: string, session: string | null, at: string) => ({ trace: 't1', id, parent: null, name: 'api_request', session, start: at, end: at, attributes: {} })

test('the store in its worker records, lists each session once, prunes what is older than a keep, and answers a query', async () => {
  const telemetry = telemetryInWorker(join(await temporaryHome(), 'telemetry.sqlite'))
  await telemetry.record([spanAt('old', 'worker', '2026-12-01T10:00:00.000Z'), spanAt('new', 'worker', '2026-12-20T10:00:00.000Z'), spanAt('plan', 'planner', '2026-12-01T10:00:00.000Z'), spanAt('review', 'reviewer', '2026-12-01T10:00:00.000Z'), spanAt('loose', null, '2026-12-01T10:00:00.000Z')])
  const sessions = await telemetry.sessions()
  const { deleted } = await telemetry.prune('worker', Date.parse('2026-12-10T00:00:00.000Z'))
  const kept = (await telemetry.query({})).map(({ id }) => id).toSorted()
  await telemetry.close()

  expect(sessions).toEqual(['planner', 'reviewer', 'worker'])
  expect([deleted, kept]).toEqual([1, ['loose', 'new', 'plan', 'review']])
})

test('a record sent while the store prunes 2000 spans is answered before the prune ends', async () => {
  const telemetry = telemetryInWorker(join(await temporaryHome(), 'telemetry.sqlite'))
  await telemetry.record(Array.from({ length: 2000 }, (_, index) => spanAt(`old${index}`, 'worker', '2026-12-01T10:00:00.000Z')))
  const answered: string[] = []
  const pruned = telemetry.prune('worker', Date.parse('2026-12-10T00:00:00.000Z')).then(({ deleted }) => (answered.push('prune'), deleted))
  await telemetry.record([spanAt('new', 'worker', '2026-12-20T10:00:00.000Z')]).then(() => answered.push('record'))
  const deleted = await pruned
  await telemetry.close()

  expect([answered, deleted]).toEqual([['record', 'prune'], 2000])
})

test('cmod serve answers other calls while its telemetry store waits to write', async () => {
  const port = freePort()
  const home = await temporaryHome()
  const serving = startCmodWith(home, { CMOD_TELEMETRY_PORT: port }, 'serve')
  await serving.firstLine()
  await exported(port, '/v1/traces', traces('worker', [{ id: 'first', name: 'claude_code.interaction', start: '2026-12-20T10:00:00Z', end: '2026-12-20T10:00:01Z' }]))
  const held = new Database(join(home, '.local/share/cmod/telemetry.sqlite'))
  held.exec('begin immediate')

  const sent = exported(port, '/v1/traces', traces('planner', [{ id: 'second', name: 'claude_code.interaction', start: '2026-12-20T10:00:02Z', end: '2026-12-20T10:00:03Z' }]))
  const { exitCode } = await cmodWith(home, { CMOD_TELEMETRY_PORT: port }, 'sessions', 'list')
  held.exec('commit')
  held.close()

  expect([exitCode, await sent]).toEqual([0, 200])
})
