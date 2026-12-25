import { Database } from 'bun:sqlite'
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { once } from 'node:events'
import { chmod, mkdir, rm, stat } from 'node:fs/promises'
import { connect } from 'node:net'
import { dirname, join } from 'node:path'
import { openStore } from '../src/database.js'
import { sessionRecords, sessionsDatabase } from '../src/session-records.js'
import { SessionId } from '@cmodjs/core/src/ids.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import { claudeCodeHarness } from '@cmodjs/core/src/records.js'
import { bunClock, bunFetch } from '@cmodjs/core/src/runtime/bun.js'
import { addressCall, connectRpc, RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { methodName, storeInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { scripts } from '../package.json'
import { capture } from '../src/process.js'
import { keepRunning } from '../src/serve.js'
import { fakePrograms } from './fake-programs.js'
import { changedTo, claudeCodeProgram, cmod, cmodExecutable, cmodWith, freePort, serveChanges, spawned, spawningTestLimitMs, startCmod, startCmodWith, procStartOf, temporaryHome, until, writeFiles } from './cmod.js'
import { clients, closeClients, programPids, programServedHome, runningProgram, coreSource, project, projectFolder, servedFiles, servedHome, transcript, backgroundClaude, withoutExitLine } from './serving.js'

setDefaultTimeout(spawningTestLimitMs)

afterAll(closeClients)

test('the build compiles each worker the cmod program starts, because a compiled cmod loads no file its build did not name', async () => {
  const source = join(import.meta.dir, '../src')
  const workers: string[] = []
  for await (const path of new Bun.Glob('**/*.ts').scan({ cwd: source })) {
    for (const [, file] of (await Bun.file(join(source, path)).text()).matchAll(/new Worker\(new URL\('\.\/([\w-]+\.ts)'/g)) workers.push(join(dirname(path), file ?? ''))
  }

  expect(workers).toContain('history-worker.ts')
  for (const worker of workers) expect(scripts.build).toContain(` src/${worker} `)
})

const storeOf = (home: string) => join(home, '.local/share/cmod')

const instanceOf = (home: string) => join(storeOf(home), 'instances/cmod/cmod.json')

const copyOf = (home: string) => (existsSync(instanceOf(home)) ? (JSON.parse(readFileSync(instanceOf(home), 'utf8')) as { pid: number }).pid : undefined)

const serviceLog = (home: string) => ['service-log', '.local/share/cmod/services/cmod/cmod.log'].map((file) => (existsSync(join(home, file)) ? readFileSync(join(home, file), 'utf8') : '')).join('')

async function serviceServing(home: string, programs: Record<string, string> = {}, env: Record<string, string> = {}): Promise<number> {
  const executables = { cmod: cmodExecutable, 'cmod-claude-code': claudeCodeProgram, ...programs }
  await writeFiles(home, Object.fromEntries(Object.entries(executables).map(([name, text]) => [`.local/share/cmod/programs/${name}`, text])))
  for (const name of Object.keys(executables)) await chmod(join(storeOf(home), 'programs', name), 0o755)
  expect((await cmodWith(home, env, 'program', 'cmod', '--service', '--socket', join(storeOf(home), 'serve.sock'), '--', 'cmod', 'serve')).stdout).toBe('held\n')
  await until(() => copyOf(home) !== undefined)
  return copyOf(home) as number
}

async function restartedCopy(home: string): Promise<void> {
  const first = await serviceServing(home)
  process.kill(first, 'SIGTERM')
  await until(() => copyOf(home) !== first)
}

test.concurrent("a call made while the service restarts cmod serve waits and is answered, with no 'there is no socket'", async () => {
  const home = await temporaryHome()
  await restartedCopy(home)

  const { exitCode, stderr } = await cmod(home, 'sessions', 'list')

  expect([exitCode, stderr]).toEqual([0, ''])
})

test.concurrent('telemetry a session sends while the service restarts cmod serve waits and is recorded', async () => {
  const home = await temporaryHome()
  const env = { CMOD_TELEMETRY_PORT: freePort() }
  const first = await serviceServing(home, {}, env)
  process.kill(first, 'SIGTERM')
  await until(() => copyOf(home) !== first)

  const at = String(BigInt(Date.parse('2026-12-20T10:00:00Z')) * 1_000_000n)
  const span = { traceId: 't1', spanId: 'turn', name: 'claude_code.interaction', startTimeUnixNano: at, endTimeUnixNano: at, attributes: [{ key: 'session.id', value: { stringValue: 'worker' } }] }
  const sent = await fetch(`http://127.0.0.1:${env.CMOD_TELEMETRY_PORT}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans: [span] }] }] }) })
  const { spans } = JSON.parse((await cmodWith(home, env, 'telemetry', 'query', '--json')).stdout) as { readonly spans: readonly { readonly name: string; readonly session: string }[] }

  expect(sent.status).toBe(200)
  expect(spans.map(({ name, session }) => [name, session])).toEqual([['claude_code.interaction', 'worker']])
})

test.concurrent('the service of cmod serve starts without the telemetry port another process holds, and the Log names that process', async () => {
  const home = await temporaryHome()
  const taker = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() })
  const { port } = taker

  await serviceServing(home, {}, { CMOD_TELEMETRY_PORT: String(port) })
  const log = JSON.parse(readFileSync(join(storeOf(home), 'data/cmod/log/program-cmod-cmod.json'), 'utf8')) as readonly { readonly id: string; readonly message: string }[]
  await taker.stop(true)

  expect(log).toMatchObject([{ id: 'service:cmod:otlp', message: expect.stringMatching(new RegExp(`\\(pid ${process.pid}\\) holds 127\\.0\\.0\\.1:${port}`)) }])
})

test.concurrent('a copy of cmod serve that exits right after it names its address is started again, and a call made meanwhile is answered', async () => {
  const home = await temporaryHome()
  const diesOnce = `#!/bin/sh
if [ "$1" = serve ] && [ ! -e "$HOME/died-once" ]; then touch "$HOME/died-once"; echo "unix:$HOME/gone.sock"; exit 0; fi
${cmodExecutable.split('\n').slice(1).join('\n')}`
  await writeFiles(home, { '.local/share/cmod/programs/cmod': diesOnce })
  await chmod(join(storeOf(home), 'programs/cmod'), 0o755)
  expect((await cmod(home, 'program', 'cmod', '--service', '--socket', join(storeOf(home), 'serve.sock'), '--', 'cmod', 'serve')).stdout).toBe('held\n')
  await until(() => existsSync(join(home, 'died-once')))

  const { exitCode, stderr } = await cmod(home, 'sessions', 'list')

  expect([exitCode, stderr]).toEqual([0, ''])
})

const elsewhereProgram = (home: string) => `import { existsSync, writeFileSync } from 'node:fs'
import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
const asked = '${home}/elsewhere-asked'
provide('cmod/Sessions', {
  sessions: () => {
    if (existsSync(asked)) return [{ id: 'elsewhere-1', title: 'Elsewhere', project: '/work/app', model: '', cwd: '/work/app', isRunning: false, startedAt: '', lastAt: '' }]
    writeFileSync(asked, '')
    return new Promise(() => undefined)
  },
})
`

test.concurrent("a list made while the service restarts cmod serve still lists another sessions provider's sessions", async () => {
  const home = await temporaryHome()
  const copy = await serviceServing(home)
  await writeFiles(home, { 'elsewhere.ts': elsewhereProgram(home), 'bin/elsewhere-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/elsewhere.ts"\n` })
  expect(await startCmod(home, 'program', 'elsewhere', '--no-wait', '--', 'elsewhere-provider').firstLine()).toBe('provided')
  const listing = startCmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--every-project', '--json')
  await until(() => existsSync(join(home, 'elsewhere-asked')))

  process.kill(copy, 'SIGTERM')
  const listed = await listing.done

  expect([listed.exitCode, listed.stderr, (JSON.parse(listed.stdout || '[]') as readonly { readonly id: string }[]).map(({ id }) => id)]).toEqual([0, '', ['elsewhere-1']])
})

test.concurrent('30 calls made at once while the service restarts cmod serve are all answered', async () => {
  const home = await temporaryHome()
  await restartedCopy(home)

  const calls = await Promise.all(Array.from({ length: 30 }, () => cmod(home, 'sessions', 'list')))

  expect(calls.map(({ exitCode, stderr }) => [exitCode, stderr])).toEqual(Array.from({ length: 30 }, () => [0, '']))
})

test.concurrent('a cmod serve the service starts ends the one a command started, takes its place, and answers the calls on serve.sock', async () => {
  const home = await temporaryHome()
  const byHand = startCmod(home, 'serve')
  await byHand.waitForOutput('unix:')

  await writeFiles(home, { '.local/share/cmod/programs/cmod': cmodExecutable })
  await chmod(join(storeOf(home), 'programs', 'cmod'), 0o755)
  const askedAt = Date.now()
  expect((await cmod(home, 'program', 'cmod', '--service', '--socket', join(storeOf(home), 'serve.sock'), '--', 'cmod', 'serve')).stdout).toBe('held\n')
  expect(Date.now() - askedAt).toBeLessThan(10_000)
  await byHand.done
  const listed = await cmod(home, 'sessions', 'list')
  await changedTo(dirname(instanceOf(home)), () => copyOf(home) !== undefined)

  expect([listed.exitCode, listed.stderr]).toEqual([0, ''])
})

test.concurrent('a cmod serve started by hand while the service holds the socket exits without binding, and serve.sock still reaches the service', async () => {
  const home = await temporaryHome()
  const copy = await serviceServing(home)
  const socket = join(storeOf(home), 'serve.sock')
  const inode = (await stat(socket)).ino

  const byHand = await cmod(home, 'serve')
  const listed = await cmod(home, 'sessions', 'list')

  expect([byHand.exitCode, byHand.stdout, byHand.stderr]).toEqual([1, '', `cmod serve: process ${copy} already serves ${storeOf(home)}, and one cmod serve serves every session of this computer.\n`])
  expect([listed.exitCode, (await stat(socket)).ino, copyOf(home)]).toEqual([0, inode, copy])
})

test.concurrent('cmod serve with no inherited socket binds and renames its own, and removes it at exit, as before', async () => {
  const home = await temporaryHome()
  const socket = join(storeOf(home), 'serve.sock')
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')

  const isBound = existsSync(socket)
  serving.child.kill()
  await serving.done

  expect([isBound, existsSync(socket)]).toEqual([true, false])
})

test.concurrent("cmod serve takes fd 3 only from its parent's LISTEN_PID, and nothing it starts inherits LISTEN_FDS", async () => {
  const strange = await temporaryHome()
  const stranger = startCmodWith(strange, { LISTEN_FDS: '1', LISTEN_PID: '1' }, 'serve')
  await stranger.waitForOutput('unix:')
  const strangerAnswer = await cmod(strange, 'sessions', 'list')
  stranger.child.kill()

  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { 'hc-run-effect': 'printf "%s\\n" "$(env | grep -c ^LISTEN_)" "$([ -e /dev/fd/3 ] && echo open || echo closed)" > "$HOME/child-state.part" && mv "$HOME/child-state.part" "$HOME/child-state"' })
  await serviceServing(home, { hc: fakePrograms['hc'] as string, claude: backgroundClaude })
  await cmod(home, 'sessions', 'index')
  await serveChanges(home).tell('cmod/Sessions', 'send', ['ended', { type: 'prompt', text: 'Run it again' }, { project: project(home), as: { account: 'app+probe' } }])
  await until(() => existsSync(join(home, 'child-state')))

  expect([strangerAnswer.exitCode, strangerAnswer.stderr]).toEqual([0, ''])
  expect(readFileSync(join(home, 'child-state'), 'utf8')).toBe('0\nclosed\n')
})

const runsOf = (home: string) => (existsSync(join(home, 'hc-args')) ? readFileSync(join(home, 'hc-args'), 'utf8').split('\n').filter((line) => line === '--bg').length : 0)

const terminalClaude = `#!/bin/sh
case "$1" in
  agents) echo '[]' ;;
  *) exit 1 ;;
esac
`

async function launchedOnce(home: string): Promise<number> {
  const copy = spawned(['sleep', '60'])
  await writeFiles(home, { 'bin/claude': terminalClaude, 'hc-terminals.json': JSON.stringify({ jsonrpc: '2.0', id: 1, result: { terminals: [{ address: 't9', pid: copy.pid }] } }) })
  const mail = new Database(join(home, '.local/share/cmod/mail.sqlite'))
  mail.run("insert into sessions (session, isTurnOpen, at) values ('ended', 0, '2026-11-19T10:00:00.000Z')")
  mail.close()
  const fireAll = (served: Awaited<ReturnType<typeof servedHome>>) => Promise.all([served.act('open', 'ended'), served.act('send', 'ended', { type: 'prompt', text: 'Run it again' }), served.client.request('cmod/Sessions.start', [{ as: { account: 'app+probe' }, id: 'ended', cwd: project(home) }])])
  const first = await servedHome({}, home)
  await fireAll(first)
  await first.stopped()
  const { client, stop } = await servedHome({}, home)

  await fireAll({ ...first, client, act: (action: string, session: string, input: unknown = null) => client.request(`cmod/Sessions.${action}`, [session, input, { project: project(home), as: { account: 'app+probe' } }]) })
  await writeFiles(home, { '.claude/sessions/9.json': JSON.stringify({ pid: copy.pid, sessionId: 'ended', cwd: project(home), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now(), statusUpdatedAt: Date.now() }) })
  await cmod(home, 'sessions', 'wait', 'ended', '--condition', 'ready', '--timeout', '10s')
  const delivered = await serveChanges(home).listen('cmod/Sessions', { session: 'ended', part: 'mail' })
  await client.request('$/registerSession', { session: 'ended', project: project(home), cwd: project(home), pid: copy.pid })
  await delivered()
  stop()
  copy.kill()
  return runsOf(home)
}

test.concurrent('open, a mail wake, a start by id, and the restore of a cmod serve that restarts while the launch runs, fired at one ended session, start one Claude Code process, in 10 runs of 10', async () => {
  const template = await servedHome()
  await template.stopped()
  const homes = await Promise.all(Array.from({ length: 10 }, async () => {
    const home = await temporaryHome()
    await Bun.$`cp -R ${`${template.home}/.`} ${home}`.quiet()
    return home
  }))

  const runs = await Promise.all(homes.map(launchedOnce))

  expect(runs).toEqual(Array.from({ length: 10 }, () => 1))
})

test.concurrent("a task's owner gets no ended notice while a message wakes the task, before Claude Code records the woken process", async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    '.claude/sessions/2.json': JSON.stringify({ pid: process.pid, sessionId: 'owner', cwd: project(home), procStart: await procStartOf(process.pid), kind: 'interactive' }),
    '.local/share/cmod/data/cmod/tasks/owner/ended.json': JSON.stringify({ id: 'ended', title: 'Fix', openedBy: '', openedAt: '2026-11-19T10:00:00.000Z', closedAt: '2026-11-19T10:05:00.000Z', isBackground: true }),
  })
  const { client, act, mailChanges, stop } = await servedHome({}, await servedFiles(home))
  const mail = new Database(join(home, '.local/share/cmod/mail.sqlite'))
  mail.run("update sessions set endedAt = '2026-11-19T10:06:00.000Z', endReason = 'idle' where session = 'ended'")
  mail.close()
  const nextMailChange = await mailChanges('ended')

  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  await act('send', 'ended', { type: 'note', text: 'One more thing.' })
  await nextMailChange()
  const owners = await client.request<readonly { readonly text: string }[]>('cmod/Sessions.read', ['owner', 'mail', {}])
  stop()

  expect(owners.filter((each) => each.text.includes('[ended]'))).toEqual([])
})

test('a session whose first process ended before it wrote down its metadata starts with it again when a message wakes it, and its record keeps its parent', async () => {
  const home = await servedFiles(await temporaryHome())
  const store = openStore(join(home, '.local/share/cmod/cmod.sqlite'))
  sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined).merge(SessionId.parse('ended'), { data: { id: 'ended', parent: 'owner', forkedFrom: 'owner', metadata: { recall: { history: 'owner' } } } as unknown as SessionData })
  store.close()
  const { act, mailChanges, stop } = await servedHome({}, home)
  const nextMailChange = await mailChanges('ended')

  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  stop()

  const settings = readFileSync(join(home, 'hc-args'), 'utf8').split('\n').find((line) => line.includes('CMOD_TASK')) ?? ''
  const asked = JSON.parse(settings.slice(settings.indexOf('{'), settings.lastIndexOf('}') + 1)) as { readonly env: { readonly CMOD_TASK: string } }
  expect(JSON.parse(asked.env.CMOD_TASK)).toMatchObject({ forkedFrom: 'owner', metadata: { recall: { history: 'owner' } } })
  const after = openStore(join(home, '.local/share/cmod/cmod.sqlite'))
  expect(after.create({ name: sessionsDatabase, isReplicated: true }).get<{ readonly started: { readonly parent: string } }>('ended')?.body.started).toMatchObject({ parent: 'owner' })
  after.close()
})

test('a message wakes a session while another program reads the mail database', async () => {
  const { home, act, mailChanges, stop } = await servedHome()
  const reader = new Database(join(home, '.local/share/cmod/mail.sqlite'), { readonly: true })
  reader.run('begin')
  reader.query('select count(*) from sessions').get()
  const nextMailChange = await mailChanges('ended')

  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  stop()
  reader.close()

  expect(readFileSync(join(home, 'hc-args'), 'utf8')).toContain('--resume')
})

test('a launch whose terminal exits before Claude Code records a process frees its session at once, and the next message starts one process again', async () => {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { 'bin/claude': terminalClaude })
  const { act, mailChanges, stop } = await servedHome({}, home)
  const nextMailChange = await mailChanges('ended')

  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  await writeFiles(home, { 'hc-finished-t9': '' })
  await act('send', 'ended', { type: 'prompt', text: 'Try once more' })
  while (runsOf(home) < 2) await Bun.sleep(10)
  stop()

  expect(runsOf(home)).toBe(2)
})

test('a program cmod serve keeps running does not start again once serve closed it while the program was waiting to restart', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/exits': `#!/bin/sh\necho started >> "${join(home, 'starts')}"\nexit 1\n` })
  const keeping = keepRunning({ program: 'exits', argv: [join(home, 'bin', 'exits')] }, () => undefined)
  await until(() => existsSync(join(home, 'starts')))
  await Bun.sleep(100)
  keeping.close()
  await Bun.sleep(1500)

  expect(readFileSync(join(home, 'starts'), 'utf8')).toBe('started\n')
})

test('cmod serve prints its address within 5 seconds when a mod program provides its harness, not after the 10 second wait for a harness name', async () => {
  const home = await temporaryHome()
  const startedAt = Date.now()
  const serving = startCmod(home, 'serve')
  await serving.firstLine()
  const tookMs = Date.now() - startedAt
  serving.child.kill()

  expect(tookMs).toBeLessThan(5000)
})

async function preloaded(home: string, source: string): Promise<Record<string, string>> {
  await writeFiles(home, { 'preload.ts': `if (process.env.CMOD_PROGRAM === undefined) {\n${source}}\n` })
  return { BUN_OPTIONS: `--preload=${join(home, 'preload.ts')}` }
}

test.concurrent('cmod serve ends once it has closed, with a socket and a timer still open in it', async () => {
  const home = await temporaryHome()
  const env = await preloaded(home, `Bun.listen({ unix: ${JSON.stringify(join(home, 'left.sock'))}, socket: { data() {} } })\nsetInterval(() => undefined, 1000)\n`)
  const serving = startCmodWith(home, env, 'serve')
  await serving.waitForOutput('unix:')

  serving.child.kill('SIGTERM')
  const { exitCode, stderr } = await serving.done

  expect([exitCode, withoutExitLine(stderr)]).toEqual([0, ''])
})

test.concurrent('a closing step of cmod serve that never finishes is cut 5 s after it says it exits, and is named', async () => {
  const home = await temporaryHome()
  const env = await preloaded(home, 'const serve = Bun.serve.bind(Bun)\nBun.serve = ((options) => Object.assign(serve(options), { stop: () => new Promise(() => undefined) })) as typeof Bun.serve\n')
  const serving = startCmodWith(home, env, 'serve')
  await serving.waitForOutput('unix:')

  serving.child.kill('SIGTERM')
  const { exitCode, stderr } = await serving.done

  expect(exitCode).toBe(0)
  expect(withoutExitLine(stderr)).toMatch(/cmod serve: \S+ ends, because 5 s after it said it exits it had not stopped its server\n$/)
})

test.concurrent('a last check of cmod serve that never ends is dropped, so cmod serve still closes and is not cut', async () => {
  const home = await temporaryHome()
  const stall = join(home, 'stall')
  const env = await preloaded(
    home,
    `const { existsSync, unlinkSync } = require('node:fs')
const file = Bun.file.bind(Bun)
Bun.file = ((path, options) => {
  const opened = file(path, options)
  if (!String(path).endsWith('/preferences.json') || !existsSync(${JSON.stringify(stall)})) return opened
  unlinkSync(${JSON.stringify(stall)})
  return Object.assign(opened, { text: () => new Promise(() => process.stdout.write('stalled\\n')) })
}) as typeof Bun.file
`,
  )
  const serving = startCmodWith(home, env, 'serve')
  await serving.waitForOutput('unix:')
  const client = connectRpc({ call: addressCall(bunFetch, `unix:${join(home, '.local/share/cmod/serve.sock')}`), handle: () => Promise.resolve(null), clock: bunClock(true) })
  clients.push(client)
  await writeFiles(home, { stall: '' })
  await client.request(methodName(storeInterface, 'changed'), ['preferences'])
  await serving.waitForOutput('stalled')

  serving.child.kill('SIGTERM')
  const { exitCode, stderr } = await serving.done

  expect([exitCode, withoutExitLine(stderr)]).toEqual([0, ''])
})

test.concurrent('a Board read and a post held open while cmod serve exits are both answered', async () => {
  const home = await servedFiles(await temporaryHome())
  const { stop, exited, waitForOutput } = await servedHome({}, home)
  const asked: unknown[] = []
  const bothAsked = Promise.withResolvers<void>()
  const answered = Promise.withResolvers<void>()
  const listener = connectRpc({
    call: addressCall(bunFetch, `unix:${join(home, '.local/share/cmod/serve.sock')}`),
    handle: async (method, params) => {
      if (method !== '$/before') return null
      if (asked.push(params) === 2) bothAsked.resolve()
      await answered.promise
      return null
    },
    clock: bunClock(true),
    keepsConnecting: true,
  })
  clients.push(listener)
  await listener.request('$/registerSession', { session: 'worker', project: project(home), cwd: project(home) })
  await listener.request('$/listen', { id: '1', interface: 'cmod/Board', event: 'Call', kind: 'before', caller: 'recall', matcher: { method: 'inbox.items' } })
  await listener.request('$/listen', { id: '2', interface: 'cmod/Board', event: 'Post', kind: 'before' })
  const env = { CLAUDE_CODE_SESSION_ID: 'worker' }
  const read = cmodWith(home, env, 'board', 'inbox', '--json')
  const posted = cmodWith(home, env, 'board', 'post', 'dev', 'Held post', '--json')
  await bothAsked.promise

  stop()
  await waitForOutput('exits, because')
  answered.resolve()
  const answers = await Promise.all([read, posted])
  await exited

  expect(answers.map(({ exitCode, stderr }) => [exitCode, stderr])).toEqual([[0, ''], [0, '']])
})

test.concurrent('requests sent on connections taken before cmod serve exits are answered, and each then closes', async () => {
  const home = await temporaryHome()
  const copy = await serviceServing(home)
  const socket = join(storeOf(home), 'serve.sock')
  const ask = 'GET / HTTP/1.1\r\nHost: localhost\r\n\r\n'
  const taken = () => {
    const client = connect(socket)
    const answers: string[] = []
    client.on('data', (chunk) => void answers.push(chunk.toString()))
    client.on('error', () => undefined)
    return { client, answers, closed: once(client, 'close') }
  }
  const [halfSent, kept] = [taken(), taken()]
  halfSent.client.write('POST /rpc HTTP/1.1\r\nHost: localhost\r\nContent-Length: 2\r\n\r\n[')
  kept.client.write(ask)
  await once(kept.client, 'data')

  process.kill(copy, 'SIGTERM')
  await until(() => serviceLog(home).includes('exits, because'))
  kept.client.write(ask)
  await kept.closed
  halfSent.client.write(']')
  await halfSent.closed

  expect(kept.answers.join('').split('HTTP/1.1 404').length - 1).toBe(2)
  expect(kept.answers.at(-1)).toMatch(/connection: close/i)
  expect(halfSent.answers.join('')).toStartWith('HTTP/1.1 ')
})

test.concurrent('a command whose request is refused after it reached cmod serve sends it again', async () => {
  const home = await servedFiles(await temporaryHome())
  const served = await servedHome({}, home)
  const env = await preloaded(home, "const ask = globalThis.fetch\nlet isRefused = false\nglobalThis.fetch = ((url, init) => {\n  if (isRefused || !String(url).endsWith('/rpc/connect')) return ask(url, init)\n  isRefused = true\n  return Promise.reject(Object.assign(new TypeError('ECONNREFUSED'), { code: 'ECONNREFUSED' }))\n}) as typeof fetch\n")

  const { exitCode, stderr } = await cmodWith(home, { ...env, CMOD_AS: 'app+probe' }, 'board', 'channels')
  await served.stopped()

  expect([exitCode, stderr]).toEqual([0, ''])
})

test.concurrent('a command that finds serve.sock refused waits for the next cmod serve, and is answered', async () => {
  const home = await servedFiles(await temporaryHome())
  const store = join(home, '.local/share/cmod')
  const socket = join(store, 'serve.sock')
  await mkdir(store, { recursive: true })
  const dead = spawned([process.execPath, '-e', `Bun.listen({ unix: ${JSON.stringify(socket)}, socket: { data() {} } }); console.log('up'); setInterval(() => undefined, 1000)`], { stdout: 'pipe', stderr: 'pipe' })
  await dead.stdout.getReader().read()
  dead.kill('SIGKILL')
  await dead.exited
  const refusals = join(home, 'refusals')
  const env = { ...(await preloaded(home, `const { appendFileSync } = require('node:fs')\nconst ask = globalThis.fetch\nglobalThis.fetch = ((...args) => ask(...args).catch((error) => (appendFileSync(${JSON.stringify(refusals)}, 'refused\\n'), Promise.reject(error)))) as typeof fetch\n`)), CLAUDE_CODE_SESSION_ID: 'worker' }
  const waiting = [['board', 'channels'], ['board', 'post', 'dev', 'Waited'], ['sessions', 'list']].map((args) => cmodWith(home, env, ...args))
  await until(() => existsSync(refusals) && readFileSync(refusals, 'utf8').split('\n').length > 3)

  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')
  const answers = await Promise.all(waiting)
  serving.child.kill()

  expect(answers.map(({ exitCode, stderr }) => [exitCode, stderr])).toEqual([[0, ''], [0, ''], [0, '']])
})

test.concurrent('a post, a mail, and a label sent just before cmod serve exits are there once it starts again', async () => {
  const home = await servedFiles(await temporaryHome())
  const first = await servedHome({}, home)
  const env = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }
  const { id } = JSON.parse((await cmodWith(home, env, 'board', 'post', 'dev', 'Kept post', '--json')).stdout) as { readonly id: string }
  await cmodWith(home, env, 'board', 'label', id, 'stage=todo')
  const mail = (await first.act('send', 'older', { type: 'prompt', text: 'Kept mail' })) as { readonly id: number }
  await first.stopped()

  const second = await servedHome({}, home)
  const thread = await cmodWith(home, env, 'board', 'read', id, '--json')
  const kept = await second.client.request('cmod/Sessions.read', ['older', 'mail', { id: mail.id }])
  await second.stopped()

  expect(JSON.parse(thread.stdout)).toMatchObject({ message: { text: 'Kept post', labels: { stage: 'todo' } } })
  expect(kept).toMatchObject([{ id: mail.id, text: 'Kept mail' }])
})

const sleeper = () => Bun.spawn(['/bin/sh', '-c', 'exec sleep 300'], { stdout: 'ignore', stderr: 'ignore' })

const listingOf = async (home: string, pid: number, session: string) => JSON.stringify({ pid, sessionId: session, cwd: project(home), procStart: await procStartOf(pid), kind: 'interactive', status: 'idle' })

const runningAs = async (served: Awaited<ReturnType<typeof servedHome>>, session: string) => {
  const found = await served.client.request<{ readonly isRunning: boolean; readonly process?: { readonly pid: number } } | undefined>('cmod/Sessions.session', [session]).catch((error: unknown) => (error instanceof RpcError && error.code === rpcCodes.notHeld ? undefined : Promise.reject(error)))
  return found?.isRunning === true ? found.process?.pid : undefined
}

const starts = (home: string) => (existsSync(join(home, 'hc-args')) ? readFileSync(join(home, 'hc-args'), 'utf8').split('\n').filter((line) => line === '--resume').length : 0)

const openAndPost = async (served: Awaited<ReturnType<typeof servedHome>>, session: string) => {
  await served.act('open', session)
  await served.act('send', session, { type: 'prompt', text: 'Are you there' })
}

test.concurrent('a session whose process lives runs while Claude Code does not list it, as during /restart, so an open and a post start nothing, and one starts once its process ends', async () => {
  const home = await servedFiles(await temporaryHome())
  const agent = sleeper()
  await writeFiles(home, { '.claude/sessions/7.json': await listingOf(home, agent.pid, 'gap'), [`${projectFolder(home)}/gap.jsonl`]: transcript('gap', project(home)) })
  const first = await servedHome({}, home)
  const listed = await runningAs(first, 'gap')

  await rm(join(home, '.claude/sessions/7.json'))
  const unlisted = await runningAs(first, 'gap')
  await openAndPost(first, 'gap')
  await first.stopped()
  const second = await servedHome({}, home)
  const afterServe = await runningAs(second, 'gap')
  await openAndPost(second, 'gap')
  const startedWhileAlive = starts(home)

  agent.kill('SIGKILL')
  await agent.exited
  const afterEnd = await runningAs(second, 'gap')
  const nextMailChange = await second.mailChanges('gap')
  await second.act('send', 'gap', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  second.stop()

  expect({ listed, unlisted, afterServe, startedWhileAlive, afterEnd, started: starts(home) }).toEqual({ listed: agent.pid, unlisted: agent.pid, afterServe: agent.pid, startedWhileAlive: 0, afterEnd: undefined, started: 1 })
})

test.concurrent('a session cmod started runs while its process lives and Claude Code does not list it', async () => {
  const { home, endPrograms } = await programServedHome()
  const served = await servedHome({}, home)
  await served.act('open', 'ended')
  const listed = await runningAs(served, 'ended')

  await rm(join(home, '.claude/sessions/4.json'))
  await openAndPost(served, 'ended')
  const unlisted = await runningAs(served, 'ended')
  const started = programPids(home).length
  served.stop()
  await endPrograms()

  expect({ unlisted, started }).toEqual({ unlisted: listed, started: 1 })
})

test.concurrent('a session whose process Claude Code lists under another session, as after /clear, has ended', async () => {
  const home = await servedFiles(await temporaryHome())
  const agent = sleeper()
  await writeFiles(home, { '.claude/sessions/7.json': await listingOf(home, agent.pid, 'gap') })
  const served = await servedHome({}, home)
  const before = await runningAs(served, 'gap')

  await writeFiles(home, { '.claude/sessions/7.json': await listingOf(home, agent.pid, 'cleared') })
  const after = [await runningAs(served, 'gap'), await runningAs(served, 'cleared')]
  served.stop()
  agent.kill('SIGKILL')

  expect({ before, after }).toEqual({ before: agent.pid, after: [undefined, agent.pid] })
})

const keptRecords = <Result>(home: string, use: (records: ReturnType<typeof sessionRecords>) => Result): Result => {
  const store = openStore(join(home, '.local/share/cmod/cmod.sqlite'))
  const result = use(sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined))
  store.close()
  return result
}

test.concurrent('cmod serve puts the living process into a record that says restarting with none or names an ended one, starts nothing, and starts the session again once its terminal crashes', async () => {
  const home = await servedFiles(await temporaryHome())
  const [stuck, named] = [sleeper(), sleeper()]
  const terminal = (address: string, pid: number, session: string) => ({ address, pid, labels: { 'cmod.session': session } })
  await writeFiles(home, {
    '.claude/sessions/7.json': await listingOf(home, stuck.pid, 'gap'),
    '.claude/sessions/8.json': await listingOf(home, named.pid, 'named'),
    [`${projectFolder(home)}/gap.jsonl`]: transcript('gap', project(home)),
    'hc-terminals.json': JSON.stringify({ jsonrpc: '2.0', id: 1, result: { terminals: [terminal('t1', stuck.pid, 'gap'), terminal('t2', named.pid, 'named')] } }),
  })
  keptRecords(home, (records) => {
    records.merge(SessionId.parse('gap'), { harness: claudeCodeHarness, cwd: project(home), state: { status: 'restarting', crashStarts: [] } })
    records.merge(SessionId.parse('named'), { harness: claudeCodeHarness, cwd: project(home), openedAt: new Date().toISOString(), state: { status: 'running', process: { pid: 2 ** 30 }, crashStarts: [] } })
  })
  const served = await servedHome({}, home)
  const listed = [await runningAs(served, 'gap'), await runningAs(served, 'named')]
  const startedWhileAlive = starts(home)

  await writeFiles(home, { 'hc-finished-t1': ',"reason":"exited","exit_code":null,"signal":9', 'hc-run-effect': runningProgram('gap') })
  stuck.kill('SIGKILL')
  await stuck.exited
  await served.waitForOutput('open of session gap: open ')
  await served.stopped()
  named.kill('SIGKILL')
  await capture(['/bin/kill', '-9', ...programPids(home).map(String)])
  const states = keptRecords(home, (records) => ['gap', 'named'].map((session) => records.stateOf(SessionId.parse(session))?.process?.terminal))

  expect({ listed, startedWhileAlive, started: starts(home), states }).toEqual({ listed: [stuck.pid, named.pid], startedWhileAlive: 0, started: 1, states: ['t9', 't2'] })
})

test.concurrent('a session started in a plain terminal and quit while cmod serve was down reads exited, and records that owe no start start nothing', async () => {
  const home = await servedFiles(await temporaryHome())
  const agent = sleeper()
  await writeFiles(home, { '.claude/sessions/7.json': await listingOf(home, agent.pid, 'gap') })
  const unowed = Array.from({ length: 100 }, (_, each) => SessionId.parse(`unowed-${each}`))
  keptRecords(home, (records) => {
    for (const session of unowed) records.merge(session, { harness: claudeCodeHarness, cwd: project(home), state: { status: 'restarting', crashStarts: [] } })
  })
  const first = await servedHome({}, home)
  await runningAs(first, 'gap')
  await first.stopped()

  agent.kill('SIGKILL')
  await agent.exited
  await rm(join(home, '.claude/sessions/7.json'))
  const second = await servedHome({}, home)
  const running = await runningAs(second, 'gap')
  await second.stopped()
  const states = keptRecords(home, (records) => [SessionId.parse('gap'), ...unowed].map((session) => records.stateOf(session)?.status))

  expect({ running, states: [...new Set(states)], started: starts(home) }).toEqual({ running: undefined, states: ['exited'], started: 0 })
})

test.concurrent('a session that told cmod its profile resumes on it, starts its agents and a fork of it on it, and cmod sessions list --running shows the ones running there', async () => {
  const profile = '.claude/profiles/next'
  const home = await servedFiles(await temporaryHome())
  const onIt = JSON.stringify({ pid: spawned(['sleep', '60']).pid, sessionId: 'onit', cwd: project(home), kind: 'interactive', entrypoint: 'cli' })
  await writeFiles(home, { [`${projectFolder(home)}/onit.jsonl`]: transcript('onit', project(home)), [`${profile}/sessions/2.json`]: onIt })
  await rm(join(home, '.claude/sessions/1.json'))
  const { act, mailChanges, stop } = await servedHome({}, home)
  const nextMailChange = await mailChanges('ended')
  const child = '11111111-2222-4333-8444-555555555555'

  await act('update', 'onit', { profile })
  await act('update', 'ended', { profile })
  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Go', '--title', 'Child', '--parent', 'ended', '--id', child, '--cwd', project(home))
  const forked = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Try it.', '--title', 'Copy', '--fork', 'ended', '--parent', 'none')
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--running', '--every-project', '--json')
  stop()

  expect([started.stderr, forked.stderr]).toEqual(['', ''])
  // A fork asks for the command of a new session before it answers, and for its resume once its conversation is copied.
  expect(readFileSync(join(home, 'launches'), 'utf8').trimEnd().split('\n').map((line) => line.replace(/ [0-9a-f]{8}-\S+ /, ' new '))).toEqual([`resume ended ${profile}`, `start new ${profile}`, `start new ${profile}`, `resume new ${profile}`])
  const rows = JSON.parse(listed.stdout) as readonly { readonly id: string; readonly profile?: string }[]
  expect(rows.filter(({ id }) => id === 'onit').map(({ profile }) => profile)).toEqual([profile])
})

test.concurrent("a session on a profile runs on that profile's roles and agents, and cmod refuses by name an agent or a role that only the usual folder holds", async () => {
  const profile = '.claude/profiles/next'
  const home = await servedFiles(await temporaryHome())
  const role = (text: string) => `---\ndescription: ${text}\n---\n${text}\n`
  const agent = (role: string) => `---\nroles: [${role}]\n---\n`
  await writeFiles(home, {
    '.agents/roles/lead.md': role('usual lead'),
    '.agents/roles/scribe.md': role('usual scribe'),
    '.agents/agents/helper.md': agent('lead'),
    [`${profile}/.agents/roles/lead.md`]: role('next lead'),
    'work/app/.agents/agents/boss.md': agent('lead'),
    'work/app/.agents/agents/writer.md': agent('scribe'),
  })
  const { act, stop } = await servedHome({}, home)
  await act('update', 'ended', { profile })
  const start = (name: string, id: string) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'start', 'Go', '--title', name, '--agent-type', name, '--parent', 'ended', '--id', id, '--cwd', project(home))

  const boss = await start('boss', '11111111-2222-4333-8444-555555555551')
  const helper = await start('helper', '11111111-2222-4333-8444-555555555552')
  const writer = await start('writer', '11111111-2222-4333-8444-555555555553')
  const roles = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'ended' }, 'roles', '--cwd', project(home), '--json')
  stop()

  expect(boss.stderr).toBe('')
  expect(readFileSync(join(home, 'launch-instructions'), 'utf8')).toBe('next lead')
  expect([helper.stderr, writer.stderr]).toEqual([
    `cmod sessions: The profile ${profile} has no agent helper. Add it to ${home}/${profile}/.agents/agents.\n`,
    `cmod sessions: The profile ${profile} has no role scribe, which the agent writer lists. Add it to ${home}/${profile}/.agents/roles.\n`,
  ])
  expect((JSON.parse(roles.stdout) as { readonly roles: readonly { readonly name: string; readonly instructions: string }[] }).roles.map(({ name, instructions }) => [name, instructions])).toEqual([['lead', 'next lead']])
})
