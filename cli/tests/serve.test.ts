import { Database } from 'bun:sqlite'
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { appendFile, chmod, mkdir, rename, rm, stat, utimes } from 'node:fs/promises'
import { connect } from 'node:net'
import { dirname, join } from 'node:path'
import { openStore } from '../src/database.js'
import { sessionRecords, sessionsDatabase } from '../src/session-records.js'
import { SessionId } from '@cmodjs/core/src/ids.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import { claudeCodeHarness, sessionMetadataOf, settingsRow } from '@cmodjs/core/src/records.js'
import { bunClock, bunFetch } from '@cmodjs/core/src/runtime/bun.js'
import { addressCall, connectRpc, RpcError, rpcCodes, type RpcClient } from '@cmodjs/core/src/runtime/rpc.js'
import { methodName, storeInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { scripts, version } from '../package.json'
import { capture } from '../src/process.js'
import { keepRunning } from '../src/serve.js'
import { fakePrograms } from './fake-programs.js'
import { claudeCodeProgram, cmod, cmodExecutable, cmodWith, deleteTemporaryHomes, environment, fakeHarness, fakeSession, recordedRunning, servedChanges, serveChanges, spawned, spawningTestLimitMs, startCmod, startCmodWith, procStartOf, temporaryHome, until, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
const clients: RpcClient[] = []

afterAll(async () => {
  for (const client of clients.splice(0)) await client.close()
  await deleteTemporaryHomes()
})

const project = (home: string) => join(home, 'work/app')

const transcript = (session: string, folder: string) =>
  [
    { type: 'user', uuid: `${session}-u`, sessionId: session, timestamp: '2026-11-19T10:00:00.000Z', cwd: folder, message: { role: 'user', content: 'Fix the login test' } },
    { type: 'assistant', uuid: `${session}-a`, sessionId: session, timestamp: '2026-11-19T10:00:02.000Z', cwd: folder, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Fixed.' }] } },
  ]
    .map((row) => `${JSON.stringify(row)}\n`)
    .join('')

const backgroundClaude = `#!/bin/sh
case "$1" in
  --bg) printf '%s\\n' "$@" >> "$HOME/bg-args"; echo 'backgrounded · ended00' ;;
  agents) echo '[{"pid":4242,"id":"ended00","cwd":"/work","kind":"background","sessionId":"ended","name":"Fix","status":"running","state":"working"}]' ;;
  *) exit 1 ;;
esac
`

const olderRecord = (home: string, status: object = {}) => JSON.stringify({ pid: process.pid, sessionId: 'older', cwd: project(home), kind: 'interactive', entrypoint: 'cli', ...status })

const woken = (home: string) => {
  const args = readFileSync(join(home, 'hc-args'), 'utf8').trimEnd().split('\n')
  const claudeAt = args.indexOf('--') + 1
  return { placed: args.slice(0, claudeAt), claude: args.slice(args.indexOf('--resume')) }
}

const projectFolder = (home: string) => `.claude/projects/${project(home).replace(/[^A-Za-z0-9]/g, '-')}`

async function servedFiles(home: string, status: object = {}): Promise<string> {
  const folder = projectFolder(home)
  await writeFiles(home, {
    'bin/claude': backgroundClaude,
    'work/app/.keep': '',
    [`${folder}/ended.jsonl`]: transcript('ended', project(home)),
    [`${folder}/older.jsonl`]: transcript('older', project(home)),
    '.claude/sessions/1.json': olderRecord(home, status),
    '.local/share/cmod/data/cmod/goals/ended.txt': 'Fix the login test',
  })
  return home
}

async function servedHome(status: object = {}, served?: string) {
  const home = served ?? (await servedFiles(await temporaryHome(), status))
  const folder = projectFolder(home)
  const heardAll: unknown[] = []
  let hear: (heard: unknown) => void = () => undefined
  await cmod(home, 'sessions', 'index')
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')
  const socket = join(home, '.local/share/cmod/serve.sock')
  const client = connectRpc({
    call: addressCall(bunFetch, `unix:${socket}`),
    handle: async (method, params) => {
      if (method !== '$/on' && method !== '$/act') throw new Error(`no ${method}`)
      heardAll.push(params)
      hear(params)
      return null
    },
    clock: bunClock(true),
    keepsConnecting: true,
  })
  clients.push(client)
  const act = (action: string, session: string, input: unknown = null, context: object = {}) => client.request(`cmod/Sessions.${action}`, [session, input, { project: project(home), ...context }])
  const nextHeard = () => new Promise<unknown>((resolve) => void (hear = resolve))
  const stop = () => serving.child.kill()
  const mailChanges = (session: string) => serveChanges(home).listen('cmod/Sessions', { session, part: 'mail' })
  const indexChanges = () => serveChanges(home).listen('cmod/Sessions', { part: 'indexed' })
  return { home, folder, client, act, nextHeard, heardAll, mailChanges, indexChanges, waitForOutput: serving.waitForOutput, printed: serving.printed, stop, stopped: () => (stop(), serving.done), exited: serving.done }
}


const withoutExitLine = (stderr: string) => stderr.replace(/^cmod serve: \S+ exits, because it got SIGTERM\n/m, '')

test.concurrent('a running cmod serve exits 0 once cmod/Store tells that the plugins changed and a newer cmod is in the cmod store, so its service starts the newer one, and writes why it exited to its log', async () => {
  const { home, client, exited } = await servedHome()
  await writeFiles(home, { '.local/share/cmod/programs/cmod': cmodExecutable, [`.local/share/cmod/bin/cmod/${Number(version.split('.')[0]) + 1}.0.0/cmod`]: cmodExecutable })

  await client.request('cmod/Store.changed', ['plugins'])
  const { exitCode, stderr } = await exited

  expect([exitCode, existsSync(join(home, '.local/share/cmod/serve.sock'))]).toEqual([0, false])
  expect(stderr).toMatch(/cmod serve: \S+ exits, because a newer cmod is installed\n/)
})

test.concurrent("cmod serve keeps a program's database on this device: a write is read back, a stale write is refused, and listeners hear each change", async () => {
  const { home, client } = await servedHome()
  const heard = await serveChanges(home).listen('cmod/Database', { database: 'mod:demo' })

  await client.request('cmod/Database.create', [{ name: 'mod:demo', isReplicated: true }])
  const written = await client.request<{ revision: { edits: number; hash: string } }>('cmod/Database.put', ['mod:demo', { id: 'pins', body: { pinned: ['s1'] }, base: null }])
  const stale = await client.request('cmod/Database.put', ['mod:demo', { id: 'pins', body: { pinned: [] }, base: null }]).catch((error: unknown) => (error as Error).message)

  expect([written.revision.edits, await heard(), (await client.request<{ body: unknown }>('cmod/Database.get', ['mod:demo', 'pins'])).body, stale]).toEqual([1, { database: 'mod:demo', sequence: 1 }, { pinned: ['s1'] }, expect.stringContaining('pins changed since the revision this write names')])
})

test.concurrent('a cmod serve that gets SIGTERM writes that it exits because of it', async () => {
  const { stopped } = await servedHome()

  expect((await stopped()).stderr).toMatch(/cmod serve: \S+ exits, because it got SIGTERM\n/)
})

test.concurrent('a cmod serve that wrote its CPU profile exits 0 so its service starts a fresh one, because the sampler it started never stops and holds every sample in memory', async () => {
  const { home, exited } = await servedHome()

  await cmod(home, 'serve', 'profile', '0.02')
  const { exitCode, stderr } = await exited

  expect(exitCode).toBe(0)
  expect(stderr).toMatch(/cmod serve: \S+ exits, because it wrote its CPU profile, and the sampler it started cannot stop\n/)
})

test.concurrent('cmod serve profile makes the running cmod serve write a CPU profile to profiles/ in the cmod store once the time passes, keeps the other preferences, and writes no service', async () => {
  const { home, stopped, waitForOutput } = await servedHome()
  const store = join(home, '.local/share/cmod')
  await writeFiles(home, { '.local/share/cmod/preferences.json': '{"roundsBarEnds":true}\n' })

  const { exitCode, stdout } = await cmod(home, 'serve', 'profile', '0.02')
  const preferences = JSON.parse(readFileSync(join(store, 'preferences.json'), 'utf8')) as { roundsBarEnds: boolean; profileServeUntil: string }
  await waitForOutput('cmod serve: wrote a CPU profile to')
  const names = readdirSync(join(store, 'profiles')).filter((name) => /^serve-.+\.txt$/.test(name))
  const written = readFileSync(join(store, 'profiles', names[0] as string), 'utf8')

  expect(exitCode).toBe(0)
  expect(stdout).toBe(`cmod serve profiles until ${preferences.profileServeUntil} and writes profiles/serve-<start>.txt in the cmod store.\n`)
  expect(preferences.roundsBarEnds).toBe(true)
  expect(names).toHaveLength(1)
  expect(written.length).toBeGreaterThan(0)
  expect(existsSync(join(store, 'services'))).toBe(false)
  expect((await stopped()).stderr).toMatch(/cmod serve: wrote a CPU profile to \S+profiles\/serve-\S+\.txt\n/)
})

test.concurrent('a cmod the launcher just installed tells cmod/Store that the plugins changed, so every older cmod watch and cmod serve reads the newest cmod', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { '.local/share/cmod/records/.keep': '' })
  const serve = await servedChanges(home)
  const changes = await serve.listen('cmod/Store', { part: 'plugins' })

  expect((await cmodWith(home, { CMOD_INSTALLED_VERSION: version }, '--version')).exitCode).toBe(0)

  expect(await changes()).toEqual({ part: 'plugins' })
})

test.concurrent("one cmod serve follows the files every session's mods watch: it tells each change under a watched folder to its listeners, with no session polling, and tells nothing for the files it found when the watch began", async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'work/agents/old.md': 'Old.', 'work/elsewhere.md': '' })
  const serve = await servedChanges(home)
  const changes = await serve.listen('cmod/Files', { root: join(home, 'work/agents') })

  await writeFiles(home, { 'work/elsewhere.md': 'Changed.', 'work/agents/new.md': 'New.' })

  expect(await changes()).toEqual({ root: join(home, 'work/agents'), path: join(home, 'work/agents/new.md'), type: 'add' })
})

test.concurrent('cmod serve tells a watched path that did not exist yet once it appears', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'work/.keep': '' })
  const serve = await servedChanges(home)
  const changes = await serve.listen('cmod/Files', { root: join(home, 'work/later/rulebook.config.ts') })

  await writeFiles(home, { 'work/later/rulebook.config.ts': 'export default {}' })

  expect(await changes()).toEqual({ root: join(home, 'work/later/rulebook.config.ts'), path: join(home, 'work/later/rulebook.config.ts'), type: 'add' })
})

test.concurrent('a file saved in a watched folder that was made after cmod serve started reaches its listeners and cmod/Files.find, each time it is saved', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { '.claude/.keep': '' })
  const serve = await servedChanges(home)
  const folder = join(home, '.claude/cmods/roles')
  const changes = await serve.listen('cmod/Files', { root: folder })
  const described = async () => ((await serve.request('cmod/Files.find', [[join(folder, '*.md')]])) as { readonly description?: string }[]).map((file) => file.description)

  await writeFiles(home, { '.claude/cmods/roles/locked.md': '---\ndescription: old\n---\n' })
  const first = await changes()
  await writeFiles(home, { '.claude/cmods/roles/locked.md': '---\ndescription: new text\n---\n' })
  const second = await changes()

  expect([first, second]).toEqual([
    { root: folder, path: join(folder, 'locked.md'), type: 'add' },
    { root: folder, path: join(folder, 'locked.md'), type: 'change' },
  ])
  expect(await described()).toEqual(['new text'])
})

test.concurrent('a cmod serve older than the newest cmod installed exits 0 and takes its socket away, so its service starts the newer one', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { '.local/share/cmod/programs/cmod': cmodExecutable, [`.local/share/cmod/bin/cmod/${Number(version.split('.')[0]) + 1}.0.0/cmod`]: cmodExecutable })

  const { exitCode, stdout } = await cmod(home, 'serve')

  expect(exitCode).toBe(0)
  expect(stdout).toStartWith('unix:')
  expect(existsSync(join(home, '.local/share/cmod/serve.sock'))).toBe(false)
})

test.concurrent('cmod serve exits and takes its socket away when its parent process dies, so a crashed test run or holder leaves no cmod serve behind', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/cmod': cmodExecutable })
  const parent = spawned(['sh', '-c', 'cmod serve & wait'], { cwd: home, env: environment(home), stdout: 'pipe', stderr: 'ignore' })
  const output = parent.stdout.getReader()
  const decoder = new TextDecoder()
  let printed = ''
  while (!printed.includes('unix:')) printed += decoder.decode((await output.read()).value, { stream: true })
  expect(existsSync(join(home, '.local/share/cmod/serve.sock'))).toBe(true)

  parent.kill('SIGKILL')
  while (!(await output.read()).done);

  expect(existsSync(join(home, '.local/share/cmod/serve.sock'))).toBe(false)
})

test.concurrent('a cmod serve that stops after a newer one took serve.sock leaves the newer one its socket and serve.json, so every command still reaches it', async () => {
  const home = await temporaryHome()
  const store = join(home, '.local/share/cmod')
  const older = startCmod(home, 'serve')
  await older.waitForOutput('unix:')
  const newer = Bun.serve({ unix: join(store, 'serve.sock.newer'), fetch: () => new Response('newer') })
  await rename(join(store, 'serve.sock.newer'), join(store, 'serve.sock'))
  await writeFiles(home, { '.local/share/cmod/serve.json': JSON.stringify({ url: 'ws://127.0.0.1:1/ui', token: 'newer' }) })

  older.child.kill('SIGTERM')
  await older.done
  const answer = await fetch('http://localhost/', { unix: join(store, 'serve.sock') }).then((each) => each.text())
  await newer.stop(true)

  expect(answer).toBe('newer')
  expect(JSON.parse(readFileSync(join(store, 'serve.json'), 'utf8'))).toEqual({ url: 'ws://127.0.0.1:1/ui', token: 'newer' })
})

test.concurrent('cmod harness fake exits when cmod serve, its parent, dies before the adapter ever connects, so no adapter outlives its cmod serve', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/cmod': cmodExecutable })
  const parent = spawned(['sh', '-c', 'CMOD_MOD=cmod CMOD_PROGRAM=harness-fake cmod harness fake & wait'], { cwd: home, env: environment(home), stdout: 'pipe', stderr: 'pipe' })
  const errors = parent.stderr.getReader()
  const decoder = new TextDecoder()
  let printed = ''
  while (!printed.includes('waits for cmod serve')) printed += decoder.decode((await errors.read()).value, { stream: true })

  parent.kill('SIGKILL')
  while (!(await errors.read()).done);

  expect(printed).toContain('waits for cmod serve')
})

test.concurrent("cmod serve lists each of this computer's sessions with the name and id of the device cmod device reads", async () => {
  const { home, client, stop } = await servedHome()

  const listed = await client.request<readonly { readonly id: string; readonly device?: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home), everyProject: true }])
  const { id, name } = JSON.parse((await cmod(home, 'device', '--json')).stdout) as { readonly id: string; readonly name: string }
  stop()

  expect(listed.map((session) => [session.id, session.device]).toSorted()).toEqual([
    ['ended', { id, name }],
    ['older', { id, name }],
  ])
})

test.concurrent('cmod serve measures this computer at each start and writes it to device.json in the cmod store, which cmod device reads', async () => {
  const deviceFile = (home: string) => JSON.parse(readFileSync(join(home, '.local/share/cmod/device.json'), 'utf8')) as Record<string, unknown>
  const first = await servedHome()
  await first.client.request('cmod/Sessions.sessions', [{ project: project(first.home), everyProject: true }])
  await first.stopped()
  const written = deviceFile(first.home)
  await writeFiles(first.home, { '.local/share/cmod/device.json': JSON.stringify({ ...written, name: 'renamed' }) })
  const read: unknown = JSON.parse((await cmod(first.home, 'device', '--json')).stdout)

  const second = await servedHome({}, first.home)
  await second.client.request('cmod/Sessions.sessions', [{ project: project(first.home), everyProject: true }])
  second.stop()

  expect(written).toEqual({ id: expect.stringMatching(/^[0-9a-f]{32}$/), name: expect.any(String), os: process.platform, arch: process.arch })
  expect(read).toEqual({ ...written, name: 'renamed' })
  expect(deviceFile(first.home)).toEqual(written)
})

test.concurrent('cmod serve lists a session Claude Code records as waiting with the dialog it waits on, and tells a Change of its status when the record changes', async () => {
  const { home, client, nextHeard, stopped } = await servedHome({ status: 'waiting', waitingFor: 'permission prompt' })
  const list = async () => (await client.request<readonly { readonly id: string; readonly process?: { readonly status?: string }; readonly waitingFor?: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home) }])).map(({ id, process: running, waitingFor }) => ({ id, status: running?.status, waitingFor }))

  const waiting = await list()
  await client.request('$/listen', { id: '1', interface: 'cmod/Sessions', event: 'Change', kind: 'on', args: ['older'] })
  const heard = nextHeard()
  await writeFiles(home, { '.claude/sessions/1.json': olderRecord(home, { status: 'busy' }) })
  const change = await heard
  const busy = await list()
  const { stderr } = await stopped()

  expect(waiting.toSorted((first, second) => first.id.localeCompare(second.id))).toEqual([
    { id: 'ended', status: undefined, waitingFor: undefined },
    { id: 'older', status: 'waiting', waitingFor: { dialog: 'permission prompt' } },
  ])
  expect(change).toEqual({ id: '1', payload: { session: 'older', part: 'status', sequence: expect.any(String) }, cursor: expect.any(String), prior: expect.any(String) })
  expect(busy.find(({ id }) => id === 'older')).toEqual({ id: 'older', status: 'running', waitingFor: undefined })
  expect(withoutExitLine(stderr)).toBe('')
})

test.concurrent('cmod serve tells one title Change and no status Change when the name Claude Code records for a running session changes', async () => {
  const { home, client, nextHeard, heardAll, stopped } = await servedHome({ status: 'busy', name: 'Fix the login' })

  await client.request('$/listen', { id: '1', interface: 'cmod/Sessions', event: 'Change', kind: 'on', args: ['older'] })
  const renamed = nextHeard()
  await writeFiles(home, { '.claude/sessions/1.json': olderRecord(home, { status: 'busy', name: 'Fix the signup' }) })
  await renamed
  const idle = nextHeard()
  await writeFiles(home, { '.claude/sessions/1.json': olderRecord(home, { status: 'idle', name: 'Fix the signup' }) })
  await idle
  const { stderr } = await stopped()

  expect(heardAll).toEqual([
    { id: '1', payload: { session: 'older', part: 'title', sequence: expect.any(String) }, cursor: expect.any(String), prior: expect.any(String) },
    { id: '1', payload: { session: 'older', part: 'status', sequence: expect.any(String) }, cursor: expect.any(String), prior: expect.any(String) },
  ])
  expect(withoutExitLine(stderr)).toBe('')
})

test.concurrent('cmod serve answers the cmod/SessionStore and cmod/Session names a cmod plugin from 7.0.0 calls, and refuses its listener on another session', async () => {
  const { home, client, stop } = await servedHome()

  const listed = await client.request<readonly { readonly id: string }[]>('cmod/SessionStore.sessions', [{ project: project(home), everyProject: true }])
  const goal = await client.request('cmod/SessionStore.read', ['ended', 'goal', { project: project(home) }])
  const unknown = await client.request('cmod/Session.abort', ['gone', null, { project: project(home) }]).catch((error: unknown) => (error as Error).message)
  const change = await client.request('$/listen', { id: '1', interface: 'cmod/SessionStore', event: 'Change', kind: 'on', args: ['ended'] })
  const listener = await client.request('$/listen', { id: '2', interface: 'cmod/Session', event: 'prompt', kind: 'before', args: ['older'] }).catch((error: unknown) => (error as Error).message)
  stop()

  expect(listed.map((session) => session.id).toSorted()).toEqual(['ended', 'older'])
  expect(goal).toEqual({ text: 'Fix the login test' })
  expect(unknown).toBe('No session gone on this computer.')
  expect(change).toEqual({ cursor: expect.any(String) })
  expect(listener).toBe('cmod/Session tells only Change, because a mod hears only the session it runs in.')
})

test.concurrent('cmod serve tears down a mod that only a --plugin-dir session set up once that session has ended, and keeps one a running development session loaded, one set up with no development session, and one Claude Code also lists in another scope', async () => {
  const home = await servedFiles(await temporaryHome())
  const store = join(home, '.local/share/cmod')
  const ended = 'a1b2c3d4-0000-4000-8000-000000000001'
  const record = (name: string, session: string) => JSON.stringify({ name, version: '0.1.0', root: join(home, 'dev', name), installedAt: '2026-12-19T10:00:00.000Z', scriptsSha256: '', uninstall: null, program: null, keys: {}, permissions: [], grantedOnUpdate: [], installedBy: { session, pid: 1 } })
  await writeFiles(home, {
    'bin/claude': backgroundClaude.replace('  *) exit 1 ;;', `  plugin) echo '${JSON.stringify([{ id: 'listed@market', version: '0.1.0', scope: 'user', enabled: true, installPath: join(home, 'dev', 'listed') }])}' ;;\n  *) exit 1 ;;`),
    '.local/share/cmod/records/tried.json': record('tried', ended),
    '.local/share/cmod/records/listed.json': record('listed', ended),
    '.local/share/cmod/records/running.json': record('running', 'older'),
    '.local/share/cmod/records/plain.json': record('plain', 'a1b2c3d4-0000-4000-8000-000000000002'),
    [`.local/share/cmod/development/${ended}.json`]: JSON.stringify({ pluginDirs: [join(home, 'dev', 'tried'), join(home, 'dev', 'listed')] }),
    '.local/share/cmod/development/older.json': JSON.stringify({ pluginDirs: [join(home, 'dev', 'running')] }),
    'dev/tried/.keep': '',
    'dev/listed/.claude-plugin/plugin.json': JSON.stringify({ name: 'listed', version: '0.1.0' }),
    'dev/running/.keep': '',
    'dev/plain/.keep': '',
  })
  const { stop } = await servedHome({}, home)

  for (let waited = 0; existsSync(join(store, 'records/tried.json')) && waited < 5000; waited += 50) await Bun.sleep(50)
  stop()

  expect([existsSync(join(store, 'records/tried.json')), existsSync(join(store, 'records/listed.json')), existsSync(join(store, 'records/running.json')), existsSync(join(store, 'records/plain.json'))]).toEqual([false, true, true, true])
})

test.concurrent('cmod serve labels each supervised runner terminal with its session once at its start, and leaves a labeled one and a plain one alone', async () => {
  const home = await servedFiles(await temporaryHome())
  const terminals = [
    { address: 't1', argv: ['/cmod', 'sessions', 'run', 'older', '--', 'claude'], pid: 11, labels: {} },
    { address: 't2', argv: ['/cmod', 'sessions', 'run', 'newer', '--', 'claude'], pid: 12, labels: { 'cmod.session': 'newer' } },
    { address: 't3', argv: ['/bin/zsh', '-l'], pid: 13, labels: {} },
  ]
  await writeFiles(home, { 'hc-terminals.json': `${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { terminals } })}\n` })
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')
  const labels = join(home, 'hc-labels')
  await Promise.race([until(() => existsSync(labels)), Bun.sleep(10000)])
  serving.child.kill()

  expect(existsSync(labels) ? readFileSync(labels, 'utf8') : '').toBe('t1 cmod.session=older\n')
})

test.concurrent('cmod serve wakes an ended session on a message in a herdr-core terminal under its own session id, keeps a visit in visited.json, and deletes an ended session whole', async () => {
  const { home, folder, act, mailChanges, stop } = await servedHome()
  const nextMailChange = await mailChanges('ended')

  const resumed = await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  await act('visit', 'ended', '2026-11-19T11:00:00.000Z')
  const visited = JSON.parse(readFileSync(join(home, '.local/share/cmod/visited.json'), 'utf8')) as unknown
  await act('delete', 'ended')
  stop()

  expect(resumed).toEqual({ id: 1, state: 'queued', isConnected: false, isHeld: false })
  expect(woken(home)).toEqual({ placed: ['run', '--bg', '--json', '--no-parent', '--label', 'cmod.session=ended', '--cwd', project(home), '--'], claude: ['--resume', 'ended', '--model', 'claude-opus-5-5', '--', '<cmod-message id="1">', 'Run it again', '</cmod-message>'] })
  expect(existsSync(join(home, 'bg-args'))).toBe(false)
  expect(visited).toEqual({ ended: '2026-11-19T11:00:00.000Z' })
  expect([existsSync(join(home, folder, 'ended.jsonl')), existsSync(join(home, '.local/share/cmod/data/cmod/goals/ended.txt'))]).toEqual([false, false])
  expect(JSON.parse(readFileSync(join(home, '.local/share/cmod/visited.json'), 'utf8'))).toEqual({})
})

test('cmod serve runs a woken session straight in its herdr-core terminal, so no cmod program stands between them that a force quit could end', async () => {
  const { home, act, mailChanges, stop } = await servedHome()
  const nextMailChange = await mailChanges('ended')

  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  stop()
  const args = readFileSync(join(home, 'hc-args'), 'utf8').trimEnd().split('\n')

  expect(args).toContain('--resume')
  expect(args).not.toContain('sessions')
})

const runningProgram = (session: string) => `rm -f "$HOME/hc-finished-t9"
sleep 300 >/dev/null 2>&1 &
printf '%s\n' "$!" >> "$HOME/program-pids"
printf '{"pid":%s,"sessionId":"${session}","cwd":"/work","kind":"interactive","status":"idle","startedAt":%s}' "$!" "$(date +%s)000" > "$HOME/.claude/sessions/4.json"
`

const programPids = (home: string) => (existsSync(join(home, 'program-pids')) ? readFileSync(join(home, 'program-pids'), 'utf8').trim().split('\n').map(Number) : [])

async function programServedHome(session = 'ended') {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { 'hc-run-effect': runningProgram(session), 'hc-events': '' })
  const end = async (exit: string) => {
    process.kill(programPids(home).at(-1) as number, 'SIGKILL')
    await writeFiles(home, { 'hc-finished-t9': exit })
    await appendFile(join(home, 'hc-events'), '{"jsonrpc":"2.0","method":"event","params":{"terminal":"t9","type":"finished","data":{}}}\n')
  }
  const endPrograms = () => capture(['/bin/kill', '-9', ...programPids(home).map(String)])
  return { home, end, endPrograms }
}

test('cmod serve starts a session again by itself after its program crashed, and leaves one the person quit asleep', async () => {
  const { home, end, endPrograms } = await programServedHome()
  const { act, stop } = await servedHome({}, home)
  await act('open', 'ended')
  const database = new Database(join(home, '.local/share/cmod/mail.sqlite'))
  database.query("insert into sessions (session, isTurnOpen, at) values ('ended', 1, ?1) on conflict (session) do update set isKept = 1, isTurnOpen = 1, endedAt = null, endReason = null").run(new Date().toISOString())
  await rm(join(home, 'hc-args'))

  await end(',"reason":"exited","exit_code":null,"signal":9')
  await until(() => programPids(home).length === 2)
  await until(() => existsSync(join(home, 'hc-removed')))
  const afterCrash = programPids(home).length
  const resumedWith = readFileSync(join(home, 'hc-args'), 'utf8')
  await rm(join(home, 'hc-removed'))
  const again = (await act('open', 'ended')) as { readonly pid: number }
  await end(',"reason":"exited","exit_code":0,"signal":null')
  await until(() => existsSync(join(home, 'hc-removed')))
  const slept = await act('session', 'ended')
  const lastEnd = database.query("select endReason from sessions where session = 'ended'").get()
  database.close()
  stop()
  await endPrograms()

  expect(afterCrash).toBe(2)
  expect(resumedWith).toMatch(/\n--\n[^\n]*(cut|interrupted|continue)/i)
  expect(lastEnd).toEqual({ endReason: 'quit' })
  expect(again.pid).toBe(programPids(home)[1] as number)
  expect(programPids(home).length).toBe(2)
  expect(slept).not.toHaveProperty('process')
})

test('a session the Agent tool started is listed and read with the call that opened it, and one started with a parent alone with none', async () => {
  const [opened, started] = ['7d8e9f00-0000-4000-8000-000000000021', '7d8e9f00-0000-4000-8000-000000000022']
  const { home, endPrograms } = await programServedHome(opened)
  const { client, stop } = await servedHome({}, home)

  await client.request('cmod/Sessions.start', [{ id: opened, cwd: project(home), title: 'Explore the tree', parent: 'ended', openedBy: 'toolu_1' }])
  await client.request('cmod/Sessions.start', [{ id: started, cwd: project(home), title: 'Build the tree', parent: 'ended' }])
  const read = [await client.request('cmod/Sessions.session', [opened]), await client.request('cmod/Sessions.session', [started])] as readonly { readonly parent?: string; readonly openedBy?: string }[]
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--every-project', '--json')).stdout) as readonly { readonly id: string; readonly openedBy?: string }[]
  stop()
  await endPrograms()

  expect(read.map((each) => [each.parent, each.openedBy])).toEqual([['ended', 'toolu_1'], ['ended', undefined]])
  expect([opened, started].map((id) => listed.find((each) => each.id === id)?.openedBy)).toEqual(['toolu_1', undefined])
})

test('a session that crashed before its first prompt starts again as it was started, with its title and metadata', async () => {
  const id = '7d8e9f00-0000-4000-8000-000000000011'
  const { home, end, endPrograms } = await programServedHome(id)
  const { client, act, stop } = await servedHome({}, home)
  await client.request('cmod/Sessions.start', [{ id, cwd: project(home), title: 'Fix the login', metadata: { board: { thread: 'th_1' } } }])
  await act('open', id)
  const startedWith = readFileSync(join(home, 'hc-args'), 'utf8')
  await rm(join(home, 'hc-args'))

  await end(',"reason":"exited","exit_code":1,"signal":null')
  await until(() => programPids(home).length === 2)
  const startedAgainWith = readFileSync(join(home, 'hc-args'), 'utf8')
  stop()
  await endPrograms()

  expect(startedWith).toContain('Fix the login')
  expect(startedWith).toContain('th_1')
  const withoutTimes = (text: string) => text.replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'at')
  expect(withoutTimes(startedAgainWith)).toBe(withoutTimes(startedWith))
})

test('a session whose program crashed while cmod serve was down starts again once cmod serve runs', async () => {
  const { home, end, endPrograms } = await programServedHome()
  const first = await servedHome({}, home)
  await first.act('open', 'ended')
  await first.stopped()

  await end(',"reason":"exited","exit_code":1,"signal":null')
  const second = await servedHome({}, home)
  await until(() => programPids(home).length === 2)
  second.stop()
  await endPrograms()

  expect(programPids(home).length).toBe(2)
})

test('a pane an older cmod opened shows its session through attach once the session wakes, so it keeps its place', async () => {
  const { home, act, mailChanges, stop } = await servedHome()
  const socket = join(home, '.local/share/cmod/supervisors/ended.sock')
  await mkdir(dirname(socket), { recursive: true })
  const woke: string[] = []
  const listener = Bun.listen({ unix: socket, socket: { data: (answering, data) => (woke.push(String(data)), void answering.write('{"terminal":"t8"}\n')) } })
  const nextMailChange = await mailChanges('ended')

  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  stop()
  listener.stop(true)

  expect(woke.map((each) => (JSON.parse(each) as { readonly argv: readonly string[] }).argv.slice(-3))).toEqual([['sessions', 'attach', 'ended']])
  expect(readFileSync(join(home, 'hc-args'), 'utf8')).toContain('--resume')
})

test('cmod serve notes a reload of a released session with the running session whose command asked, and leaves it released', async () => {
  const { home, waitForOutput, printed, stop } = await servedHome()

  const reloaded = await cmod(home, 'sessions', 'reload', 'ended')
  await waitForOutput('reload of session ended')
  const noted = printed()
  stop()

  expect([reloaded.exitCode, reloaded.stdout]).toEqual([0, 'Session ended is asleep and loads the current plugins and skills when it wakes, so a reload runs nothing now.\n'])
  expect(noted).toMatch(/reload of session ended, which sleeps, asked by session older \(process \d+\)/)
  expect(existsSync(join(home, 'hc-args'))).toBe(false)
})

test("cmod serve ends an open of a released session on the harness's change that names its process, with no poll of the harness every 100 ms", async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) (sleep 1.5; printf '{"pid":${process.pid},"sessionId":"ended","cwd":"/work","kind":"interactive","status":"idle","startedAt":%s}' "$(date +%s)000" > "$HOME/.claude/sessions/4.json") >/dev/null 2>&1 &
       echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, stop } = await servedHome({}, await servedFiles(home))
  const opened = await act('open', 'ended')
  const listed = existsSync(join(home, 'list-calls')) ? readFileSync(join(home, 'list-calls'), 'utf8').length : 0
  stop()

  expect(opened).toMatchObject({ status: 'ready', pid: process.pid })
  expect(listed).toBeLessThan(10)
})

test('cmod serve logs each step of an open of a released session once, with its milliseconds', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '{"pid":${process.pid},"sessionId":"ended","cwd":"/work","kind":"interactive","status":"idle","startedAt":%s}' "$(date +%s)000" > "$HOME/.claude/sessions/4.json"
       echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, printed, stop } = await servedHome({}, await servedFiles(home))
  await act('open', 'ended')
  const noted = printed()
  stop()

  const steps = [...noted.matchAll(/open of session ended: (.+?) (\d+) ms/g)].map((each) => each[1])
  expect(steps.filter((step) => step === 'launch spec')).toEqual(['launch spec'])
  expect(steps.filter((step) => step === 'hc run')).toEqual(['hc run'])
  expect(steps.filter((step) => step === 'process list')).toEqual(['process list'])
  expect(steps.filter((step) => step === 'open')).toEqual(['open'])
  expect(noted).toMatch(/open of session ended: hc terminal\.list \d+ ms, \d+ bytes/)
  expect(noted).toMatch(/open of session ended: index getSession \d+ ms, waited \d+ ms for the worker/)
})

test("cmod serve started again still holds a running copy's Board call for its agent's own session, and the listener that comes back decides cmod board in the copy's shell", async () => {
  const home = await servedFiles(await temporaryHome())
  const stored = join(home, '.local/share/cmod')
  const first = await servedHome({}, home)
  await first.stopped()
  const database = new Database(join(stored, 'mail.sqlite'))
  database.query("insert into agents (id, createdAt) values ('ag_jarvisagent2', '2026-12-22T10:00:00.000Z')").run()
  database.query("insert into agent_sessions (session, agent, at, isBranch) values ('jarvis', 'ag_jarvisagent2', '2026-12-22T10:00:00.000Z', 0), ('copy', 'ag_jarvisagent2', '2026-12-22T10:00:01.000Z', 1)").run()
  database.close()
  const store = openStore(join(stored, 'cmod.sqlite'))
  sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined).keepBoardListeners(SessionId.parse('copy'), [{ caller: 'recall', matcher: { method: 'inbox.items' } }])
  store.close()
  const { client, stop } = await servedHome({}, home)
  let isSettled = false

  const reading = client.request('cmod/Board.inboxItems', ['copy', {}]).finally(() => void (isSettled = true))
  await client.request('cmod/Board.channels', ['copy'])
  const wasHeld = !isSettled
  const jarvis = connectRpc({ call: addressCall(bunFetch, `unix:${join(stored, 'serve.sock')}`), handle: async (method) => (method === '$/before' ? { result: { items: [], older: null, mentions: 0, unread: 7 } } : null), clock: bunClock(true), keepsConnecting: true })
  clients.push(jarvis)
  await jarvis.request('$/registerSession', { session: 'jarvis', project: project(home), cwd: project(home) })
  await jarvis.request('$/listen', { id: '1', interface: 'cmod/Board', event: 'Call', kind: 'before', caller: 'recall', matcher: { method: 'inbox.items' } })
  const read = await reading
  const printed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'copy' }, 'board', 'inbox', '--json')
  stop()

  expect([wasHeld, read]).toEqual([true, { items: [], older: null, mentions: 0, unread: 7 }])
  expect(JSON.parse(printed.stdout)).toMatchObject({ unread: 7 })
})

test("cmod serve answers cmod board inbox of 5 copies starting at once, each decided by the listener its own mod registers, while its agent's own session answers nothing", async () => {
  const home = await servedFiles(await temporaryHome())
  const stored = join(home, '.local/share/cmod')
  const first = await servedHome({}, home)
  await first.stopped()
  const copies = ['c1', 'c2', 'c3', 'c4', 'c5']
  const database = new Database(join(stored, 'mail.sqlite'))
  database.query("insert into agents (id, createdAt) values ('ag_jarvisagent3', '2026-12-22T10:00:00.000Z')").run()
  database.query("insert into agent_sessions (session, agent, at, isBranch) values ('jarvis', 'ag_jarvisagent3', '2026-12-22T10:00:00.000Z', 0)").run()
  for (const copy of copies) database.query(`insert into agent_sessions (session, agent, at, isBranch) values ('${copy}', 'ag_jarvisagent3', '2026-12-22T10:00:01.000Z', 1)`).run()
  database.close()
  const store = openStore(join(stored, 'cmod.sqlite'))
  const records = sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined)
  for (const copy of copies) records.keepBoardListeners(SessionId.parse(copy), [{ caller: 'recall', matcher: { method: 'inbox.items', session: copy } }])
  store.close()
  const { client, stop } = await servedHome({}, home)
  const socket = `unix:${join(stored, 'serve.sock')}`
  const mod = async (session: string, answers: boolean) => {
    const connection = connectRpc({ call: addressCall(bunFetch, socket), handle: async (method) => (method === '$/before' ? (answers ? { result: { items: [], older: null, mentions: 0, unread: copies.indexOf(session) + 1 } } : new Promise(() => undefined)) : null), clock: bunClock(true), keepsConnecting: true })
    clients.push(connection)
    await connection.request('$/registerSession', { session, project: project(home), cwd: project(home) })
    await connection.request('$/listen', { id: '1', interface: 'cmod/Board', event: 'Call', kind: 'before', caller: 'recall', matcher: { method: 'inbox.items', session } })
    await connection.request('$/started', { caller: 'recall' })
  }
  let isSettled = false
  const held = client.request('cmod/Board.inboxItems', ['c1', {}]).finally(() => void (isSettled = true))
  const reading = copies.map((copy) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: copy }, 'board', 'inbox', '--json'))
  await client.request('cmod/Board.channels', ['c1'])
  const wasHeld = !isSettled

  await mod('jarvis', false)
  await Promise.all(copies.map((copy) => mod(copy, true)))
  const printed = await Promise.all(reading)
  const read = await held
  stop()

  expect(wasHeld).toBe(true)
  expect(read).toMatchObject({ unread: 1 })
  expect(printed.map(({ stdout }) => (JSON.parse(stdout) as { unread: number }).unread)).toEqual([1, 2, 3, 4, 5])
  expect(printed.map(({ stderr }) => stderr)).toEqual(['', '', '', '', ''])
})

test.concurrent("cmod serve wakes an ended task on a message as a sub-agent of its owner's herdr-core terminal", async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    '.claude/sessions/2.json': JSON.stringify({ pid: process.pid, sessionId: 'owner', cwd: project(home), procStart: await procStartOf(process.pid), kind: 'interactive' }),
    '.local/share/cmod/data/cmod/tasks/owner/ended.json': JSON.stringify({ id: 'ended', title: 'Fix', openedBy: '', openedAt: '2026-11-19T10:00:00.000Z', isBackground: true }),
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t7","pid":${process.pid}}]}}' ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, mailChanges, stop } = await servedHome({}, await servedFiles(home))
  const nextMailChange = await mailChanges('ended')

  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  stop()

  expect(woken(home)).toEqual({ placed: ['run', '--bg', '--json', '--parent', 't7', '--no-notify', '--outlive-parent', '--label', 'cmod.session=ended', '--cwd', project(home), '--'], claude: ['--resume', 'ended', '--model', 'claude-opus-5-5', '--', '<cmod-message id="1">', 'Run it again', '</cmod-message>'] })
})

test.concurrent('cmod serve restarts a running session no cmod plugin reaches, as docker restart does: it ends the process and opens the session again in a terminal that carries every label of the old one', async () => {
  const home = await temporaryHome()
  const stuck = Bun.spawn(['/bin/sh', '-c', 'exec sleep 300'], { stdout: 'ignore', stderr: 'ignore' })
  await writeFiles(home, {
    '.claude/sessions/3.json': JSON.stringify({ pid: stuck.pid, sessionId: 'stuck', cwd: project(home), procStart: await procStartOf(stuck.pid), kind: 'interactive', status: 'idle' }),
    'work/app/.keep': '',
    [`${projectFolder(home)}/stuck.jsonl`]: transcript('stuck', project(home)),
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t1","pid":${stuck.pid},"labels":{"cmod.session":"stuck","herdr.tab":"main","tab.order":"3"}}]}}' ;;
  label) printf '%s\\n' "$@" >> "$HOME/hc-label" ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; printf '{"pid":${process.pid},"sessionId":"stuck","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/4.json"; echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, stop } = await servedHome({}, home)

  const restarted = await act('restart', 'stuck').then((answer) => answer, (error: unknown) => (error as Error).message)
  const exitCode = await stuck.exited
  stop()

  expect([restarted, exitCode === 0 ? 'ended' : 'killed']).toEqual([{ runs: 'now' }, 'killed'])
  expect(woken(home).claude.slice(0, 2)).toEqual(['--resume', 'stuck'])
  expect(readFileSync(join(home, 'hc-label'), 'utf8').trimEnd().split('\n')).toEqual(['label', 't9', 'cmod.session=stuck', 'herdr.tab=main', 'tab.order=3'])
})

const movedSession = async (home: string, how: 'ran cd in a shell command' | 'used /cd' | 'started in a git worktree' | 'was resumed from a git worktree before cmod kept its folder') => {
  const started = project(home)
  const file = join(home, projectFolder(home), 'moved.jsonl')
  const row = (uuid: string, cwd: string) => `${JSON.stringify({ type: 'user', uuid, sessionId: 'moved', timestamp: '2026-11-19T10:00:00.000Z', cwd, message: { role: 'user', content: 'Fix the login test' } })}\n`
  if (how === 'ran cd in a shell command') {
    const shell = join(started, 'sub')
    await writeFiles(home, { 'work/app/sub/.keep': '' })
    return { file, rows: transcript('moved', started), given: started, shell, registers: false, move: () => appendFile(file, row('shell', shell)) }
  }
  if (how === 'started in a git worktree' || how === 'was resumed from a git worktree before cmod kept its folder') {
    const given = join(home, 'work/app-worktree')
    const shell = join(given, 'sub')
    const git = (...args: string[]) => spawned(['git', '-C', started, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { stdout: 'ignore', stderr: 'ignore' }).exited
    await writeFiles(home, { 'work/app/.keep': '' })
    await git('init', '-q')
    await git('commit', '-q', '--allow-empty', '-m', 'first')
    await git('worktree', 'add', '-q', given)
    await writeFiles(home, { 'work/app-worktree/sub/.keep': '' })
    return { file, rows: transcript('moved', started), given, shell, registers: how === 'started in a git worktree', move: () => appendFile(file, row('shell', shell)) }
  }
  const given = join(home, 'work/other')
  const moved = join(home, '.claude/projects', given.replace(/[^A-Za-z0-9]/g, '-'), 'moved.jsonl')
  return {
    file,
    rows: transcript('moved', started),
    given,
    shell: started,
    registers: true,
    move: async () => {
      await writeFiles(home, { 'work/other/.keep': '' })
      await mkdir(dirname(moved), { recursive: true })
      await rename(file, moved)
      await appendFile(moved, `${JSON.stringify({ type: 'relocated', sessionId: 'moved', relocatedCwd: given })}\n${row('cd', given)}${row('shell', started)}`)
    },
  }
}

for (const how of ['ran cd in a shell command', 'used /cd', 'started in a git worktree', 'was resumed from a git worktree before cmod kept its folder'] as const)
  for (const way of ['send', 'open', 'restart'] as const)
    test.concurrent(`cmod sessions ${way} starts a session that ${how} in the folder it was last given`, async () => {
      const home = await servedFiles(await temporaryHome())
      const stuck = way === 'restart' ? Bun.spawn(['/bin/sh', '-c', 'exec sleep 300'], { stdout: 'ignore', stderr: 'ignore' }) : undefined
      const { file, rows, given, shell, registers, move } = await movedSession(home, how)
      await writeFiles(home, {
        [file.slice(home.length + 1)]: rows,
        'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t1","pid":${stuck?.pid ?? 0},"labels":{"cmod.session":"moved"}}]}}' ;;
  label) exit 0 ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; printf '{"pid":${process.pid},"sessionId":"moved","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/4.json"; echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
      })
      const { act, stop } = await servedHome({}, home)
      await move()
      if (registers) {
        const plugin = connectRpc({ call: addressCall(bunFetch, `unix:${join(home, '.local/share/cmod/serve.sock')}`), handle: async () => null, clock: bunClock(true) })
        await plugin.request('$/registerSession', { session: 'moved', project: given, cwd: shell })
        await plugin.close()
        while (((await act('session', 'moved')) as { readonly isRunning?: boolean }).isRunning === true) await Bun.sleep(20)
      }
      if (stuck !== undefined) await writeFiles(home, { '.claude/sessions/3.json': JSON.stringify({ pid: stuck.pid, sessionId: 'moved', cwd: shell, procStart: await procStartOf(stuck.pid), kind: 'interactive', status: 'idle' }) })

      await act(way, 'moved', way === 'send' ? { type: 'prompt', text: 'Run it again' } : null)
      await until(() => existsSync(join(home, 'hc-args')) && readFileSync(join(home, 'hc-args'), 'utf8').includes('--cwd\n'))
      stop()
      stuck?.kill()

      const args = readFileSync(join(home, 'hc-args'), 'utf8').split('\n')
      expect(args[args.indexOf('--cwd') + 1]).toBe(given)
    })

test.concurrent('cmod serve restarts a session no one has prompted yet as the agent chosen for it, under its own id, because it has no conversation to resume', async () => {
  const home = await temporaryHome()
  const fresh = '6d2fb9fe-c045-453c-83d4-3d6ffa8ca17a'
  const running = Bun.spawn(['/bin/sh', '-c', 'exec sleep 300'], { stdout: 'ignore', stderr: 'ignore' })
  await writeFiles(home, {
    '.claude/sessions/3.json': JSON.stringify({ pid: running.pid, sessionId: fresh, cwd: project(home), procStart: await procStartOf(running.pid), kind: 'interactive', status: 'idle' }),
    'work/app/.claude/agents/designer.md': '---\nname: designer\ndescription: Designs\n---\nDesign.\n',
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t1","pid":${running.pid},"labels":{"cmod.session":"${fresh}","herdr.tab":"main"}}]}}' ;;
  label) printf '%s\\n' "$@" >> "$HOME/hc-label" ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; printf '{"pid":${process.pid},"sessionId":"${fresh}","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/4.json"; echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, stop } = await servedHome({}, home)

  await act('update', fresh, { agentType: 'designer' })
  const restarted = await act('restart', fresh).then((answer) => answer, (error: unknown) => (error as Error).message)
  await running.exited
  stop()

  expect(restarted).toEqual({ runs: 'now' })
  const launched = readFileSync(join(home, 'hc-args'), 'utf8').split('\n')
  expect(launched.slice(launched.indexOf('--session-id')).slice(0, 4)).toEqual(['--session-id', fresh, '--agent', 'designer'])
})

test.concurrent('cmod serve restarts no running session that runs in no herdr-core terminal, and leaves it running with the reason', async () => {
  const home = await temporaryHome()
  const stuck = Bun.spawn(['/bin/sh', '-c', 'exec sleep 300'], { stdout: 'ignore', stderr: 'ignore' })
  await writeFiles(home, {
    '.claude/sessions/3.json': JSON.stringify({ pid: stuck.pid, sessionId: 'stuck', cwd: project(home), procStart: await procStartOf(stuck.pid), kind: 'interactive', status: 'idle' }),
    'work/app/.keep': '',
    [`${projectFolder(home)}/stuck.jsonl`]: transcript('stuck', project(home)),
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, stop } = await servedHome({}, home)

  const refused = await act('restart', 'stuck').then(() => 'restarted', (error: unknown) => (error as Error).message)
  const isRunning = stuck.exitCode === null
  stuck.kill()
  stop()

  expect({ refused, isRunning, opened: existsSync(join(home, 'hc-args')) }).toEqual({ refused: 'No session stuck runs in a herdr-core terminal on this computer.', isRunning: true, opened: false })
})

test.concurrent('two messages that reach an ended session at once wake it once, and the later one stays queued for the woken session', async () => {
  const { home, client, act, mailChanges, stop } = await servedHome()
  const nextMailChange = await mailChanges('ended')

  const answers = (await Promise.all([act('send', 'ended', { type: 'prompt', text: 'Run it again' }), act('send', 'ended', { type: 'prompt', text: 'Run it again' })])) as readonly { readonly id: number; readonly state: string }[]
  for (let change = 0; change < 3; change += 1) await nextMailChange()
  const mail = await client.request<readonly { readonly id: number; readonly deliveredAt?: string }[]>('cmod/Sessions.read', ['ended', 'mail', {}])
  stop()

  expect(answers.map(({ id, state }) => [id, state]).toSorted()).toEqual([
    [1, 'queued'],
    [2, 'queued'],
  ])
  expect(mail.map((each) => [each.id, typeof each.deliveredAt])).toEqual([
    [1, 'undefined'],
    [2, 'undefined'],
  ])
  expect(woken(home).claude).toEqual(['--resume', 'ended', '--model', 'claude-opus-5-5', '--', '<cmod-message id="1">', 'Run it again', '</cmod-message>'])
})

test.concurrent("a message to a running session no cmod plugin holds survives a cmod serve restart in mail.sqlite, and its cmod plugin's $/hold after the restart delivers it once", async () => {
  const first = await servedHome()
  const queued = await first.act('send', 'older', { type: 'prompt', text: 'Go on', from: { session: '4b1e9c2a-7d3f-4e15-9a0b-2c6d8e1f3a57', title: 'Plan' } }, { caller: 'demo' })
  await first.stopped()

  const { home, client, act, mailChanges, heardAll, stop } = await servedHome({}, first.home)
  const nextMailChange = await mailChanges('older')
  const hold = () => client.request('$/registerSession', { session: 'older', project: project(home), cwd: project(home) })
  await hold()
  await nextMailChange()
  await hold()
  const after = await act('send', 'older', { type: 'note', text: 'Tests pass.' })
  await nextMailChange()
  await nextMailChange()
  const mail = await client.request<readonly { readonly id: number; readonly deliveredAt?: string }[]>('cmod/Sessions.read', ['older', 'mail', {}])
  stop()

  expect([queued, after]).toEqual([
    { id: 1, state: 'queued', isConnected: false, isHeld: false },
    { id: 2, state: 'queued', isConnected: true, isHeld: true },
  ])
  expect(heardAll.map((each) => [(each as { readonly input: unknown }).input, (each as { readonly caller?: unknown }).caller])).toEqual([
    [{ type: 'prompt', text: '<cmod-message from="4b1e9c2a-7d3f-4e15-9a0b-2c6d8e1f3a57" title="Plan" reply="cmod sessions send 4b1e9c2a --reply-to 1">\nGo on\n</cmod-message>' }, 'demo'],
    [{ type: 'note', text: 'Tests pass.' }, undefined],
  ])
  expect(mail.map((each) => [each.id, typeof each.deliveredAt])).toEqual([
    [1, 'string'],
    [2, 'string'],
  ])
})

test.concurrent('cmod sessions send --task counts the message to that Board task, whatever its text names, after a cmod serve restart too', async () => {
  const first = await servedHome()
  const sent = await cmodWith(first.home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'send', 'older', 'Fix it as #th_qdrjymwpdks7 says.', '--task', 'th_gd2mg6oo5hsq')
  await first.stopped()

  const { client, stop } = await servedHome({}, first.home)
  const mail = await client.request<readonly { readonly context: { readonly tasks: readonly string[] } }[]>('cmod/Sessions.read', ['older', 'mail', {}])
  stop()

  expect(sent).toMatchObject({ exitCode: 0, stderr: '' })
  expect(mail.map(({ context }) => context.tasks)).toEqual([['th_gd2mg6oo5hsq']])
})

test.concurrent('cmod serve reads a session record Claude Code left with bytes after its JSON, so a running session lists as running, and finds one session by its id', async () => {
  const { home, client, stop } = await servedHome()
  await recordedRunning(home, { '.claude/sessions/1.json': `${olderRecord(home, { status: 'idle' })}}` }, 1, 'status')

  const running = await client.request<readonly { readonly id: string; readonly process?: { readonly status?: string } }[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  const found = await client.request<{ readonly id: string; readonly isRunning: boolean; readonly process?: { readonly status?: string } }>('cmod/Sessions.session', ['older'])
  const missing = await client.request('cmod/Sessions.session', ['gone']).catch((error: unknown) => (error as Error).message)
  stop()

  expect(running.map(({ id, process: each }) => ({ id, status: each?.status }))).toEqual([{ id: 'older', status: 'ready' }])
  expect({ id: found.id, isRunning: found.isRunning, status: found.process?.status }).toEqual({ id: 'older', isRunning: true, status: 'ready' })
  expect(missing).toBe('No session gone on this computer.')
})

const answeredTranscript = (session: string, folder: string) =>
  [
    { type: 'user', uuid: `${session}-deploy`, sessionId: session, timestamp: '2026-11-19T10:01:00.000Z', cwd: folder, message: { role: 'user', content: 'Deploy the app' } },
    { type: 'assistant', uuid: `${session}-deployed`, sessionId: session, timestamp: '2026-11-19T10:01:02.000Z', cwd: folder, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Deployed to production.\nDetails follow.' }] } },
    { type: 'system', subtype: 'turn_duration', uuid: `${session}-d`, sessionId: session, timestamp: '2026-11-19T10:01:03.000Z', cwd: folder, durationMs: 3000 },
  ]
    .map((row) => `${JSON.stringify(row)}\n`)
    .join('')

test.concurrent("cmod serve lists a running session no cmod plugin holds with the last turn its index holds, so an older cmod plugin's session still shows its reply", async () => {
  const { home, folder, client, indexChanges, stop } = await servedHome()
  const indexed = await indexChanges()
  await appendFile(join(home, folder, 'older.jsonl'), answeredTranscript('older', project(home)))
  await indexed()

  const [listed] = await client.request<readonly { readonly lastTurn?: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  const found = await client.request<{ readonly lastTurn?: unknown }>('cmod/Sessions.session', ['older'])
  stop()

  expect(listed?.lastTurn).toEqual({ reason: 'answered', at: '2026-11-19T10:01:03.000Z', reply: 'Deployed to production.' })
  expect(found.lastTurn).toEqual({ reason: 'answered', at: '2026-11-19T10:01:03.000Z', reply: 'Deployed to production.' })
})

test.concurrent('cmod serve lists the last turn a holding cmod plugin tells over the one its index holds', async () => {
  const { home, folder, client, stop } = await servedHome()
  await writeFiles(home, { [`${folder}/older.jsonl`]: answeredTranscript('older', project(home)) })
  await client.request('$/registerSession', { session: 'older', project: project(home), cwd: project(home) })
  await client.request('$/status', { session: 'older', status: 'idle', lastTurn: { reason: 'stopped', at: '2026-11-19T10:05:00.000Z' } })

  const [listed] = await client.request<readonly { readonly lastTurn?: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  stop()

  expect(listed?.lastTurn).toEqual({ reason: 'stopped', at: '2026-11-19T10:05:00.000Z' })
})

test.concurrent('cmod serve lists a running session a cmod plugin holds with no last turn from its index, and a running one no plugin holds with its index last turn', async () => {
  const { home, folder, client, indexChanges, stop } = await servedHome()
  const indexed = await indexChanges()
  await appendFile(join(home, folder, 'older.jsonl'), answeredTranscript('older', project(home)))
  await writeFiles(home, { [`${folder}/held.jsonl`]: answeredTranscript('held', project(home)) })
  const told = new Set(([await indexed(), await indexed()] as { readonly session: string; readonly part: string }[]).map(({ session, part }) => JSON.stringify({ session, part })))
  await client.request('$/registerSession', { session: 'held', project: project(home), cwd: project(home) })
  await client.request('$/status', { session: 'held', status: 'idle' })

  const listed = await client.request<readonly { readonly id: string; readonly lastTurn?: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  const found = await client.request<{ readonly lastTurn?: unknown }>('cmod/Sessions.session', ['held'])
  stop()

  expect(told).toEqual(new Set([JSON.stringify({ session: 'older', part: 'indexed' }), JSON.stringify({ session: 'held', part: 'indexed' })]))
  expect(Object.fromEntries(listed.map(({ id, lastTurn }) => [id, lastTurn]))).toEqual({ held: undefined, older: { reason: 'answered', at: '2026-11-19T10:01:03.000Z', reply: 'Deployed to production.' } })
  expect(found.lastTurn).toBeUndefined()
})

test.concurrent("cmod serve reads and types into the herdr-core terminal that runs a session's process, though no cmod plugin in the session reaches it, and answers not held for a session no terminal of this computer runs", async () => {
  const { home, client, stop } = await servedHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
[ "$1" = connect ] || exit 2
read -r line
case "$line" in
  *terminal.list*) echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"mac-studio/t9","pid":${process.pid}},{"address":"t2","pid":1},{"address":"t4","pid":7,"foreground":{"pid":${process.pid}}}]}}' ;;
  *terminal.read*) echo '{"jsonrpc":"2.0","id":1,"result":{"text":"the screen"}}'; echo "$line" >> "$HOME/hc-calls" ;;
  *terminal.keys*) echo '{"jsonrpc":"2.0","id":1,"result":{}}'; echo "$line" >> "$HOME/hc-calls" ;;
esac
`,
  })

  const screen = await client.request('cmod/Terminal.screen', ['older'])
  await client.request('cmod/Terminal.press', ['older', '1\r'])
  const ended = await client.request('cmod/Terminal.screen', ['ended']).catch((error: unknown) => error as RpcError)
  stop()

  expect(screen).toBe('the screen')
  expect(readFileSync(join(home, 'hc-calls'), 'utf8').trimEnd().split('\n').map((line) => (JSON.parse(line) as { readonly params: unknown }).params)).toEqual([{ terminal: 't4' }, { terminal: 't4', keys: ['1', 'enter'] }])
  expect([(ended as RpcError).message, (ended as RpcError).code]).toEqual(['No session ended runs in a herdr-core terminal on this computer.', rpcCodes.notHeld])
})

test.concurrent("a running session cmod did not open names the herdr-core terminal that runs it, so an app can attach to it", async () => {
  const home = await temporaryHome()
  await fakeSession(home, 'older', { pid: process.pid, cwd: project(home), startedAt: '2026-12-08T09:00:00.000Z' })
  await writeFiles(home, {
    'work/app/.keep': '',
    'bin/hc': `#!/bin/sh
[ "$1" = connect ] || exit 2
read -r line
case "$line" in
  *terminal.list*) echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t4","pid":7,"foreground":{"pid":${process.pid}}}]}}' ;;
esac
`,
  })
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.waitForOutput('unix:')

  const found = (await serveChanges(home).tell('cmod/Sessions', 'session', ['older'])) as { readonly process?: { readonly runner?: unknown; readonly isOwned?: boolean } }
  serving.child.kill()

  expect([found.process?.runner, found.process?.isOwned]).toEqual([{ kind: 'terminal', terminal: 't4' }, false])
})

test.concurrent('a second cmod serve exits naming the process that serves the store, and the first keeps serving, as a second postgres refuses a data folder whose postmaster.pid is live', async () => {
  const { home, client, stop } = await servedHome()

  const second = await cmod(home, 'serve')
  const listed = (await client.request('cmod/Sessions.sessions', [{ project: project(home), everyProject: true }])) as readonly unknown[]
  stop()

  expect({ exitCode: second.exitCode, stderr: second.stderr.trim().replace(/process \d+/, 'process <pid>'), isServing: listed.length > 0 }).toEqual({ exitCode: 1, stderr: `cmod serve: process <pid> already serves ${join(home, '.local/share/cmod')}, and one cmod serve serves every session of this computer.`, isServing: true })
})

test.concurrent('cmod serve takes over the serve.sock a killed cmod serve left, since no process answers on it', async () => {
  const home = await temporaryHome()
  const killed = startCmod(home, 'serve')
  await killed.firstLine()
  killed.child.kill('SIGKILL')
  await killed.done
  const isLeft = existsSync(join(home, '.local/share/cmod/serve.sock'))

  const serving = startCmod(home, 'serve')
  const address = await serving.firstLine()
  serving.child.kill()

  expect({ isLeft, address }).toEqual({ isLeft: true, address: `unix:${join(home, '.local/share/cmod/serve.sock')}` })
})

test.concurrent('a failure cmod serve reports reaches the Log from its own file, counted on each repeat, and still reaches standard error', async () => {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { '.local/share/cmod/visited.json': '{ not json' })
  const { client, stopped } = await servedHome({}, home)

  await client.request('cmod/Sessions.sessions', [{ project: project(home), everyProject: true }])
  const { stderr } = await stopped()
  const logged = JSON.parse((await cmod(home, 'log', '--json')).stdout) as readonly { readonly mod: string; readonly level: string; readonly message: string; readonly count: number }[]
  const file = JSON.parse(readFileSync(join(home, '.local/share/cmod/data/cmod/log/cmod-serve.json'), 'utf8')) as readonly unknown[]

  expect(stderr).toContain('cmod serve: starts with no visits')
  expect(logged).toEqual([expect.objectContaining({ mod: 'cmod', level: 'error', message: expect.stringContaining('cmod serve starts with no visits'), count: 1 })])
  expect(file).toEqual(logged)
})

type Logged = { readonly mod: string; readonly id: string; readonly level: string; readonly message: string; readonly at: string; readonly firstAt?: string; readonly count?: number; readonly session?: string; readonly versions?: { readonly program?: string }; readonly contact?: unknown }

const logAdd = (override: object = {}) => ({ mod: 'cmod-herdr-ui', id: 'open:s1', level: 'error', message: 'Herdr could not open a session', details: 'ENOENT: no such session', at: '2026-12-23T10:00:00.000Z', ...override })

const loggedOf = async (home: string, ...args: string[]) => JSON.parse((await cmod(home, 'log', ...args, '--json')).stdout) as Logged[]

test.concurrent("a program adds a failure to the Log over cmod serve, and cmod log prints its message, details, and versions, and --json holds its session and contact", async () => {
  const { home, client, stopped } = await servedHome()

  await client.request('cmod/Log.add', [logAdd({ version: '0.4.1', session: '6b0c2a0e-3f43-4d6c-9a43-3a1f5d2f1111', contact: { kind: 'github', repository: 'heyJordanParker/cmod-herdr-ui' } })])
  await stopped()
  const printed = (await cmod(home, 'log', 'cmod-herdr-ui')).stdout

  expect(printed).toContain('Herdr could not open a session')
  expect(printed).toContain('ENOENT: no such session')
  expect(printed).toContain('cmod program 0.4.1')
  expect(printed).not.toContain('Claude Code')
  expect(await loggedOf(home, 'cmod-herdr-ui')).toEqual([expect.objectContaining({ mod: 'cmod-herdr-ui', level: 'error', session: '6b0c2a0e-3f43-4d6c-9a43-3a1f5d2f1111', count: 1, contact: { kind: 'github', repository: 'heyJordanParker/cmod-herdr-ui' }, versions: expect.objectContaining({ program: '0.4.1' }) })])
})

test.concurrent('a program adds the same failure at two times, and the Log counts 2, and an add of either time again counts nothing', async () => {
  const { home, client, stopped } = await servedHome()

  for (const at of ['2026-12-23T10:00:00.000Z', '2026-12-23T11:00:00.000Z', '2026-12-23T10:00:00.000Z', '2026-12-23T11:00:00.000Z']) await client.request('cmod/Log.add', [logAdd({ at })])
  const counted = await Promise.resolve(cmod(home, 'log', '--json')).then(({ stdout }) => JSON.parse(stdout) as Logged[])
  await client.request('cmod/Log.add', [logAdd({ at: '2026-12-23T09:00:00.000Z' })])
  await stopped()

  expect(counted).toEqual([expect.objectContaining({ count: 2, firstAt: '2026-12-23T10:00:00.000Z', at: '2026-12-23T11:00:00.000Z' })])
  expect(await loggedOf(home)).toEqual([expect.objectContaining({ count: 3, firstAt: '2026-12-23T09:00:00.000Z', at: '2026-12-23T11:00:00.000Z' })])
})

test.concurrent('a program adds a failure after cmod serve started again, and the entry says when the failure happened', async () => {
  const first = await servedHome()
  await first.stopped()
  const { client, stopped } = await servedHome({}, first.home)

  await client.request('cmod/Log.add', [logAdd({ at: new Date(Date.now() - 3_600_000).toISOString() })])
  await stopped()

  const [entry] = await loggedOf(first.home)

  expect(Date.now() - Date.parse(entry?.at ?? '')).toBeGreaterThan(3_500_000)
})

test.concurrent('two failures a program adds at the same moment are both in the Log', async () => {
  const { home, client, stopped } = await servedHome()

  await Promise.all([client.request('cmod/Log.add', [logAdd({ id: 'open:s1' })]), client.request('cmod/Log.add', [logAdd({ id: 'open:s2', message: 'Herdr could not open another session' })])])
  await stopped()

  expect((await loggedOf(home, 'cmod-herdr-ui')).map((entry) => entry.id).toSorted()).toEqual(['open:s1', 'open:s2'])
})

test.concurrent('cmod serve refuses an add with a level that is neither error nor warning, with no mod, or with no time, and says what is missing', async () => {
  const { client, stopped } = await servedHome()

  const refused = await Promise.all([logAdd({ level: 'info' }), logAdd({ mod: undefined }), logAdd({ at: undefined })].map((entry) => client.request('cmod/Log.add', [entry]).catch((error: unknown) => (error as Error).message)))
  await stopped()

  expect(refused).toEqual([expect.stringContaining('Its level is neither'), expect.stringContaining('It got no mod'), expect.stringContaining('It got no at')])
})

test.concurrent("on a real cmod serve, cmod board tasks block <thread> --by an agent's short id waits for it, and its next post in the thread makes the thread ready", async () => {
  const { home, client, stopped } = await servedHome()
  const agent = 'ag_testagentone'
  await client.request('cmod/Board.post', [agent, 'work', 'hello'])
  const { task } = await client.request<{ task: { id: string } }>('cmod/Board.tasksCreate', [null, 'work', { text: 'wait for the review' }])

  const blocked = await cmod(home, 'board', 'tasks', 'block', task.id, '--by', 'ag_testa')
  const waiting = await client.request<{ message: { labels: Record<string, string> } }>('cmod/Board.thread', [null, task.id])
  await client.request('cmod/Board.reply', [agent, task.id, 'it holds'])
  const ready = await client.request<{ message: { labels: Record<string, string> } }>('cmod/Board.thread', [null, task.id])
  const refused = await cmod(home, 'board', 'tasks', 'block', task.id, '--by', 'nobody-has-this-name')
  await stopped()

  expect([blocked.exitCode, waiting.message.labels['board.task'], ready.message.labels['board.task'], refused.exitCode]).toEqual([0, 'waiting', 'ready', 1])
  expect(refused.stderr).toContain('no agent of that id, short id, or name has posted on the Board')
})

test.concurrent('cmod serve sets aside a Log file a cut write left unreadable at its start, and leaves one still being written, so the Log reads every other file with no skip', async () => {
  const home = await servedFiles(await temporaryHome())
  const log = join(home, '.local/share/cmod/data/cmod/log')
  const failure = { mod: 'demo', id: 'timer', message: 'The every 1000 ms timer failed', details: 'demo 1.0.0', at: '2026-10-25T08:00:00.000Z' }
  const cut = `${JSON.stringify([failure], null, 2)}\n    "count": 4\n  }\n]\n`
  await writeFiles(home, { '.local/share/cmod/data/cmod/log/cut-session.json': cut, '.local/share/cmod/data/cmod/log/writing-session.json': '[\n  {', '.local/share/cmod/data/cmod/log/whole-session.json': JSON.stringify([failure]) })
  const hourAgo = new Date(Date.now() - 3_600_000)
  await utimes(join(log, 'cut-session.json'), hourAgo, hourAgo)
  const { stopped } = await servedHome({}, home)

  await stopped()
  const { stdout, stderr } = await cmod(home, 'log', '--json')

  expect(stderr).toBe('')
  expect((JSON.parse(stdout) as readonly { readonly message: string }[]).map((entry) => entry.message)).toEqual(expect.arrayContaining(['The every 1000 ms timer failed', expect.stringContaining('set aside the unreadable Log file cut-session.json')]))
  expect([readFileSync(join(log, 'cut-session.json~'), 'utf8'), readFileSync(join(log, 'writing-session.json'), 'utf8')]).toEqual([cut, '[\n  {'])
})

test.concurrent("a session's record in the sessions database keeps the agent an update chose, which its list answers", async () => {
  const { client, act, stopped } = await servedHome()

  await act('update', 'older', { agentType: 'reviewer' })
  const record = await client.request<{ readonly body: unknown } | null>('cmod/Database.get', ['sessions', 'older'])
  const listed = await client.request<{ readonly agentType?: string }>('cmod/Sessions.session', ['older'])
  await stopped()

  expect([record?.body, listed.agentType]).toMatchObject([{ agentType: 'reviewer' }, 'reviewer'])
})

test.concurrent('two messages sent long ago still wait in the mail after a cmod serve start, and nothing reaches the Log', async () => {
  const first = await servedHome()
  await first.act('send', 'older', { type: 'prompt', text: 'Go on' })
  await first.act('send', 'older', { type: 'prompt', text: 'Stop there' })
  await first.stopped()
  const mail = new Database(join(first.home, '.local/share/cmod/mail.sqlite'))
  mail.run("update queue set sentAt = '2026-01-01T00:00:00.000Z'")
  mail.close()

  const { client, stopped } = await servedHome({}, first.home)
  const states = await client.request<readonly { readonly id: number; readonly failure?: string }[]>('cmod/Sessions.read', ['older', 'mail', {}])
  await stopped()
  const logged = JSON.parse((await cmod(first.home, 'log', '--json')).stdout) as readonly { readonly level: string; readonly details: string; readonly count: number }[]

  expect(states.map((each) => [each.id, each.failure === undefined ? 'queued' : 'failed'])).toEqual([[1, 'queued'], [2, 'queued']])
  expect(logged.filter((each) => each.details.includes('Mail '))).toEqual([])
})

test.concurrent('cmod serve keeps the replies cmod web serve before 7.0.0 marked read as the visits of their sessions', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { '.local/share/cmod/web-read.json': JSON.stringify({ s1: '2026-11-18T09:00:00.000Z' }) })
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')
  serving.child.kill()

  expect(JSON.parse(readFileSync(join(home, '.local/share/cmod/visited.json'), 'utf8'))).toEqual({ s1: '2026-11-18T09:00:00.000Z' })
  expect(existsSync(join(home, '.local/share/cmod/web-read.json'))).toBe(false)
})

test.concurrent('ending a session whose program still waits on a startup dialog ends that program', async () => {
  const { home, client, act, stop } = await servedHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo "$line" >> "$HOME/hc-asked"; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const id = '7d8e9f00-0000-4000-8000-000000000010'
  await client.request('cmod/Sessions.start', [{ id, cwd: project(home) }])

  const ended = await act('end', id)
  stop()

  expect(ended).toMatchObject({ ends: 'now' })
  expect(readFileSync(join(home, 'hc-asked'), 'utf8').split('\n').filter((line) => line.includes('terminal.kill'))).toEqual([expect.stringContaining('"terminal":"t9"')])
})

test.concurrent('a restart or a reload of a session whose program still waits on a startup dialog is refused with its terminal and the dialog, never answered as asleep', async () => {
  const { home, client, stopped } = await servedHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; case "$line" in
    *terminal.read*) printf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{"text":"\\nAllow external CLAUDE.md file imports?\\n\\n1. Yes   \\n2. No\\n"}}' ;;
    *) echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  esac ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const id = '7d8e9f00-0000-4000-8000-000000000009'
  await client.request('cmod/Sessions.start', [{ id, cwd: project(home) }])
  await stopped()
  const { act, stop } = await servedHome({}, home)

  const refused = await Promise.all(['restart', 'reload'].map((action) => act(action, id).catch((error: unknown) => (error as Error).message)))
  stop()

  expect(refused).toEqual(['restart', 'reload'].map((action) => `Session ${id} still starts in the herdr-core terminal t9, so it takes no ${action} yet. Answer what its screen asks there with hc attach t9. Its screen shows:\n\nAllow external CLAUDE.md file imports?\n1. Yes\n2. No`))
})

test.concurrent('cmod serve refuses an action on a session no transcript names, on a session an older cmod plugin runs, the delete of a running session, and the visit of a session another device serves', async () => {
  const { act, stop } = await servedHome()

  const unknown = await act('abort', 'gone').catch((error: unknown) => (error as Error).message)
  const older = await act('send', 'older', { type: 'prompt', text: 'Go on' })
  const running = await act('delete', 'older').catch((error: unknown) => (error as Error).message)
  const ended = await act('abort', 'ended').catch((error: unknown) => (error as Error).message)
  const asleep = [await act('reload', 'ended'), await act('restart', 'ended')]
  const elsewhere = await act('visit', 'gone', '2026-11-19T11:00:00.000Z').catch((error: unknown) => (error as Error).message)
  stop()

  expect(unknown).toBe('No session gone on this computer.')
  expect(older).toEqual({ id: 1, state: 'queued', isConnected: false, isHeld: false })
  expect(running).toBe('session older runs, so it stays. End it first.')
  expect(ended).toBe('session ended has ended, so it takes no abort. Message it to resume it.')
  expect(asleep).toEqual([{ runs: 'atWake' }, { runs: 'atWake' }])
  expect(elsewhere).toBe('No session gone on this computer.')
})

test.concurrent("cmod serve answers every connection and every call outside the conversation index while another process holds the index's write lock, and answers the index read once the lock is free", async () => {
  const { home, folder, client, stop } = await servedHome()
  const read = () => client.request<readonly { readonly id: string; readonly text?: string }[]>('cmod/Sessions.read', ['ended', 'messages', { project: project(home) }])
  const before = await read()
  const holder = new Database(join(home, '.local/share/cmod/history.sqlite'))
  holder.exec('begin immediate')
  await appendFile(join(home, folder, 'ended.jsonl'), `${JSON.stringify({ type: 'assistant', uuid: 'ended-b', sessionId: 'ended', timestamp: '2026-11-19T10:00:04.000Z', cwd: project(home), message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Ran it again.' }] } })}\n`)
  const reading = read()
  const connect = () => fetch('http://localhost/rpc/connect', { method: 'POST', unix: join(home, '.local/share/cmod/serve.sock') } as RequestInit).then((answer) => answer.status)
  const connected = [await connect(), await connect()]
  const usage = await client.request('cmod/Sessions.read', ['ended', 'usage', { project: project(home) }])
  const isWaiting = await Promise.race([reading.then(() => false), Promise.resolve(true)])
  holder.exec('commit')
  holder.close()
  const after = await reading
  stop()

  expect(connected).toEqual([200, 200])
  expect(usage).toEqual({ model: '', contextWindow: {} })
  expect(isWaiting).toBe(true)
  expect(after.length).toBe(before.length + 1)
  expect(after.at(-1)?.text).toBe('Ran it again.')
})

test.concurrent('cmod serve finds one session while a search of every project waits on the conversation index, so a lookup never queues behind a whole-index read', async () => {
  const { home, folder, client, stop } = await servedHome()
  await client.request('cmod/Sessions.session', ['older'])
  const holder = new Database(join(home, '.local/share/cmod/history.sqlite'))
  holder.exec('begin immediate')
  await appendFile(join(home, folder, 'ended.jsonl'), `${JSON.stringify({ type: 'assistant', uuid: 'ended-b', sessionId: 'ended', timestamp: '2026-11-19T10:00:04.000Z', cwd: project(home), message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Ran it again.' }] } })}\n`)
  const searching = client.request('cmod/Sessions.search', ['again', { everyProject: true }])

  const found = await client.request<{ readonly id: string }>('cmod/Sessions.session', ['older'])
  const isSearchWaiting = await Promise.race([searching.then(() => false), Promise.resolve(true)])
  holder.exec('commit')
  holder.close()
  await searching
  stop()

  expect([found.id, isSearchWaiting]).toEqual(['older', true])
})

test.concurrent('a cmod command that changes the set of mods tells every listener of cmod/Store that the plugins changed, after it wrote plugins-changed', async () => {
  const { home, client, nextHeard, stop } = await servedHome()
  await client.request('$/listen', { id: 'store', interface: 'cmod/Store', event: 'Change', kind: 'on' })
  const heard = nextHeard()

  await cmod(home, 'remove', 'ghost')
  const told = await heard
  stop()

  expect(told).toEqual({ id: 'store', payload: { part: 'plugins' }, cursor: expect.any(String), prior: expect.any(String) })
  expect(existsSync(join(home, '.local/share/cmod/plugins-changed'))).toBe(true)
})

const coreSource = join(import.meta.dir, '..', '..', 'core', 'src')

const codexProgram = `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Harness', {
  capabilities: () => ({ harness: 'codex', canFork: false, canResume: true }),
  launch: (intent) => ({ program: '/bin/sh', args: ['-c', 'echo codex-1'], env: {}, cwd: intent.cwd, isDetached: true }),
})
`

test.concurrent("cmod/Sessions.harnesses answers the harness of cmod serve's own claude-code adapter and of every other cmod/Harness provider", async () => {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { 'codex.ts': codexProgram, 'bin/codex-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/codex.ts"\n` })
  const { client, stop } = await servedHome({}, home)
  expect(await startCmod(home, 'program', 'codex', '--no-wait', '--', 'codex-provider').firstLine()).toBe('provided')

  const harnesses = await client.request('cmod/Sessions.harnesses', [])
  stop()

  expect(harnesses).toEqual(['claude-code', 'codex'])
})

test.concurrent('cmod serve runs one adapter for each name in CMOD_HARNESSES and prints its address only once every one provides cmod/Harness, so cmod sessions harnesses lists each at once', async () => {
  const home = await temporaryHome()
  const serving = startCmodWith(home, fakeHarness, 'serve')

  expect(await serving.firstLine()).toBe(`unix:${join(home, '.local/share/cmod/serve.sock')}`)
  const harnesses = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'harnesses', '--json')
  serving.child.kill()

  expect([harnesses.exitCode, harnesses.stderr, JSON.parse(harnesses.stdout)]).toEqual([0, '', ['claude-code', 'fake']])
})

const adapterProgram = (harness: string) => `import { connect } from '${join(import.meta.dir, '..', '..', 'core', 'src')}/rpc.ts'
import { provide } from '${join(import.meta.dir, '..', '..', 'core', 'src')}/mod.ts'
await connect()
provide('cmod/Harness', { capabilities: () => ({ harness: '${harness}', canFork: false, canResume: true }), list: () => [] })
await new Promise(() => undefined)
`

test.concurrent('cmod serve runs the program of each mod whose record names a harness, starts one set up while it runs, and stops one removed', async () => {
  const home = await temporaryHome()
  const store = join(home, '.local/share/cmod')
  const record = (name: string, harness: string) => JSON.stringify({ name, version: '0.1.0', root: join(home, 'dev', name), installedAt: '2026-12-22T10:00:00.000Z', scriptsSha256: '', uninstall: null, program: name, harness })
  const programOf = (name: string) => `#!/bin/sh\nexec "${process.execPath}" "${join(home, `${name}.ts`)}"\n`
  await writeFiles(home, {
    'one-adapter.ts': adapterProgram('one'),
    'two-adapter.ts': adapterProgram('two'),
    '.local/share/cmod/programs/one-adapter': programOf('one-adapter'),
    '.local/share/cmod/programs/two-adapter': programOf('two-adapter'),
    '.local/share/cmod/records/one-adapter.json': record('one-adapter', 'one'),
  })
  for (const name of ['one-adapter', 'two-adapter']) await chmod(join(store, 'programs', name), 0o755)
  const serving = startCmod(home, 'serve')
  await serving.firstLine()
  const changes = serveChanges(home)
  const providersChange = await changes.listen('cmod/Providers', { interface: 'cmod/Harness' })
  const harnesses = async () => ((await changes.request('$/providers', { interface: 'cmod/Harness' })) as readonly { readonly mod: string }[]).map(({ mod }) => mod).sort()
  const became = async (expected: readonly string[]) => {
    while (JSON.stringify(await harnesses()) !== JSON.stringify(expected)) await providersChange()
    return harnesses()
  }

  const atStart = await became(['one-adapter'])
  await writeFiles(store, { 'records/two-adapter.json': record('two-adapter', 'two') })
  const afterSetup = await became(['one-adapter', 'two-adapter'])
  await rm(join(store, 'records/one-adapter.json'))
  const afterRemoval = await became(['two-adapter'])
  serving.child.kill()

  expect([atStart, afterSetup, afterRemoval]).toEqual([['one-adapter'], ['one-adapter', 'two-adapter'], ['two-adapter']])
})

test.concurrent('a harness that stops answering holds no read back: a session reads as the harness listed it last', async () => {
  const home = await temporaryHome()
  await fakeSession(home, 'worker', { status: 'running', pid: process.pid, cwd: project(home) })
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.firstLine()
  const socket = join(home, '.local/share/cmod/serve.sock')
  const client = connectRpc({ call: addressCall(bunFetch, `unix:${socket}`), handle: () => Promise.resolve(null), clock: bunClock(true), keepsConnecting: true })
  clients.push(client)
  const read = async () => {
    const startedAt = performance.now()
    const { id, isRunning } = await client.request<{ readonly id: string; readonly isRunning: boolean }>('cmod/Sessions.session', ['worker'])
    return { id, isRunning, isQuick: performance.now() - startedAt < 5000 }
  }
  const before = await read()
  const adapter = Number((await capture(['pgrep', '-P', String(serving.child.pid), '-f', 'harness fake'])).stdout.trim())
  process.kill(adapter, 'SIGSTOP')

  const stalled = [await read(), await read()]
  process.kill(adapter, 'SIGCONT')
  serving.child.kill()

  expect(adapter).toBeGreaterThan(0)
  expect([before, ...stalled]).toEqual(Array.from({ length: 3 }, () => ({ id: 'worker', isRunning: true, isQuick: true })))
})

test.concurrent("a mod's cmod/Harness provider replaces cmod's own adapter of that harness while it runs, reaching a session that ran before it, and a call right after it exits waits for cmod's own to take over again", async () => {
  const home = await temporaryHome()
  const [before, after] = [spawned(['sleep', '60']), spawned(['sleep', '60'])]
  await fakeSession(home, 'before', { pid: before.pid, cwd: project(home) })
  await fakeSession(home, 'after', { pid: after.pid, cwd: project(home) })
  await writeFiles(home, {
    'work/app/.keep': '',
    'mod-harness.ts': `import { appendFileSync } from 'node:fs'
import { connect } from '${join(import.meta.dir, '..', '..', 'core', 'src')}/rpc.ts'
import { provide } from '${join(import.meta.dir, '..', '..', 'core', 'src')}/mod.ts'
import * as fake from '${join(import.meta.dir, '..', 'src', 'harness', 'fake.ts')}'
await connect()
provide('cmod/Harness', {
  capabilities: () => fake.capabilities,
  launch: async (intent) => fake.launch(intent),
  fork: () => fake.fork(),
  end: ({ id: native }) => {
    appendFileSync(\`\${process.env.HOME}/mod-calls\`, \`end \${native}\\n\`)
    return fake.end(native)
  },
  list: () => fake.list(),
  exportSession: (native, to) => fake.exportSession(native, to),
  importSession: (from) => fake.importSession(from),
  readExports: (exports, part) => fake.readExports(exports, part),
  isSingleInstance: () => false,
})
await new Promise(() => undefined)
`,
  })
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.firstLine()
  const changes = serveChanges(home)
  const providersChange = await changes.listen('cmod/Providers', { interface: 'cmod/Harness' })
  const providing = async () => ((await changes.request('$/providers', { interface: 'cmod/Harness' })) as readonly { readonly mod: string; readonly program: string }[]).map(({ mod, program }) => `${mod} ${program}`).sort()
  const providedBy = async (expected: readonly string[]) => {
    while (JSON.stringify(await providing()) !== JSON.stringify(expected)) await providersChange()
  }
  const modHarness = spawned([process.execPath, join(home, 'mod-harness.ts')], { cwd: home, env: { ...environment(home), CMOD_MOD: 'claude-code-host', CMOD_PROGRAM: 'harness' } })
  await providedBy(['claude-code-host harness', 'cmod harness-fake', 'cmod-claude-code cmod-claude-code'])

  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'list', '--running', '--json')
  const endedThroughMod = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'end', 'before')
  modHarness.kill()
  await modHarness.exited
  const endedThroughCmod = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'end', 'after')
  await providedBy(['cmod harness-fake', 'cmod-claude-code cmod-claude-code'])
  serving.child.kill()

  expect((JSON.parse(listed.stdout) as readonly { readonly id: string }[]).map(({ id }) => id).filter((id) => id === 'before' || id === 'after').sort()).toEqual(['after', 'before'])
  expect([endedThroughMod.exitCode, endedThroughCmod.exitCode, readFileSync(join(home, 'mod-calls'), 'utf8')]).toEqual([0, 0, 'end before\n'])
  expect([await before.exited, await after.exited, before.signalCode, after.signalCode]).toEqual([143, 143, 'SIGTERM', 'SIGTERM'])
})

test.concurrent("cmod serve starts the installed cmod-<harness> program of a harness itself, so a computer with no session runs the mod's adapter in place of its own", async () => {
  const home = await temporaryHome()
  const core = join(import.meta.dir, '..', '..', 'core', 'src')
  await writeFiles(home, {
    'work/app/.keep': '',
    'mod-harness.ts': `import { connect } from '${core}/rpc.ts'
import { provide } from '${core}/mod.ts'
import * as fake from '${join(import.meta.dir, '..', 'src', 'harness', 'fake.ts')}'
await connect()
provide('cmod/Harness', {
  capabilities: () => fake.capabilities,
  launch: async (intent) => fake.launch(intent),
  fork: () => fake.fork(),
  end: (session) => fake.end(session.id),
  list: () => fake.list(),
  exportSession: (native, to) => fake.exportSession(native, to),
  importSession: (from) => fake.importSession(from),
  readExports: (exports, part) => fake.readExports(exports, part),
  isSingleInstance: () => false,
})
await new Promise(() => undefined)
`,
    '.local/share/cmod/programs/cmod-fake': `#!/bin/sh\nexec "${process.execPath}" "${join(home, 'mod-harness.ts')}"\n`,
  })
  await chmod(join(home, '.local/share/cmod/programs/cmod-fake'), 0o755)
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.firstLine()
  const changes = serveChanges(home)
  const providersChange = await changes.listen('cmod/Providers', { interface: 'cmod/Harness' })
  const providing = async () => ((await changes.request('$/providers', { interface: 'cmod/Harness' })) as readonly { readonly mod: string; readonly program: string }[]).map(({ mod, program }) => `${mod} ${program}`).sort()
  const expected = ['cmod-claude-code cmod-claude-code', 'cmod-fake cmod-fake']
  while (JSON.stringify(await providing()) !== JSON.stringify(expected)) await providersChange()
  const served = await providing()
  serving.child.kill()

  expect(served).toEqual(expected)
})

test.concurrent("a program whose cmod/Harness provider fails to say which harness it runs leaves cmod's own adapters serving every harness", async () => {
  const home = await temporaryHome()
  const worker = spawned(['sleep', '60'])
  await fakeSession(home, 'running', { pid: worker.pid, cwd: project(home) })
  await writeFiles(home, {
    'work/app/.keep': '',
    'broken-harness.ts': `import { connect } from '${join(import.meta.dir, '..', '..', 'core', 'src')}/rpc.ts'
import { provide } from '${join(import.meta.dir, '..', '..', 'core', 'src')}/mod.ts'
await connect()
provide('cmod/Harness', {
  capabilities: () => {
    throw new Error('not ready')
  },
})
await new Promise(() => undefined)
`,
  })
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.firstLine()
  const changes = serveChanges(home)
  const providersChange = await changes.listen('cmod/Providers', { interface: 'cmod/Harness' })
  const providing = async () => ((await changes.request('$/providers', { interface: 'cmod/Harness' })) as readonly { readonly mod: string; readonly program: string }[]).map(({ mod, program }) => `${mod} ${program}`).sort()
  spawned([process.execPath, join(home, 'broken-harness.ts')], { cwd: home, env: { ...environment(home), CMOD_MOD: 'broken-host', CMOD_PROGRAM: 'harness' } })
  while (!(await providing()).includes('broken-host harness')) await providersChange()

  const ended = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'end', 'running')
  const provided = await providing()
  serving.child.kill()

  expect([ended.exitCode, ended.stderr]).toEqual([0, ''])
  expect(provided).toEqual(['broken-host harness', 'cmod harness-fake', 'cmod-claude-code cmod-claude-code'])
  expect([await worker.exited, worker.signalCode]).toEqual([143, 'SIGTERM'])
})

test.concurrent('a cmod/Harness provider that never says which harness it runs holds no session list', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'work/app/.keep': '',
    'hung-harness.ts': `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Harness', {
  capabilities: () => new Promise(() => undefined),
})
await new Promise(() => undefined)
`,
  })
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.firstLine()
  const changes = serveChanges(home)
  const providersChange = await changes.listen('cmod/Providers', { interface: 'cmod/Harness' })
  const providing = async () => ((await changes.request('$/providers', { interface: 'cmod/Harness' })) as readonly { readonly mod: string }[]).map(({ mod }) => mod)
  spawned([process.execPath, join(home, 'hung-harness.ts')], { cwd: home, env: { ...environment(home), CMOD_MOD: 'hung-host', CMOD_PROGRAM: 'harness' } })
  while (!(await providing()).includes('hung-host')) await providersChange()

  const started = performance.now()
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'list', '--json')
  const elapsed = performance.now() - started
  serving.child.kill()

  expect({ exitCode: listed.exitCode, isWithinASecond: elapsed < 1000 }).toEqual({ exitCode: 0, isWithinASecond: true })
})

test.concurrent('cmod serve refuses a CMOD_HARNESSES that names a harness twice or none, naming what it takes', async () => {
  const home = await temporaryHome()

  const refused = await cmodWith(home, { CMOD_HARNESSES: 'claude-code,claude-code' }, 'serve')

  expect([refused.exitCode, refused.stderr]).toEqual([1, expect.stringContaining('CMOD_HARNESSES is a comma-separated list of distinct harness names, such as claude-code, not "claude-code,claude-code".')])
})

const scriptedProgram = (home: string, running: { readonly isHosted: boolean; readonly pid: number }) => `import { existsSync, writeFileSync } from 'node:fs'
import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
const stopped = '${home}/scripted-stopped'
const provided = provide('cmod/Harness', {
  capabilities: () => ({ harness: 'scripted', canFork: false, canResume: false }),
  launch: (intent) => ({ program: '/bin/true', args: [], env: {}, cwd: intent.cwd }),
  end: (session) => {
    writeFileSync(stopped, session.id + ' ' + session.title)
    provided.tell('Change', { harness: 'scripted', native: session.id, part: 'ended' })
    return { isEnded: true }
  },
  list: () => existsSync(stopped) ? [] : [{ native: { harness: 'scripted', id: 'scripted-1' }, pid: ${running.pid}, startedAt: '2026-12-09T10:00:00.000Z', status: 'waiting', hasBackgroundWork: false, waitingFor: { dialog: 'permission prompt' }, cwd: '${home}/work/app', title: 'Scripted', isHosted: ${running.isHosted} }],
})
`

type ListedRow = { readonly id: string; readonly harness: string; readonly isRunning: boolean; readonly title: string; readonly waitingFor?: unknown; readonly process?: { readonly status: string; readonly pid: number } }

test.concurrent('a session row holds no status, statusSince, transcriptPath, or settings, and a Claude Code record that says idle lists as process.status ready', async () => {
  const { home, client, stop } = await servedHome({ status: 'idle', startedAt: Date.now() - 60_000 })

  const [row] = await client.request<readonly Record<string, unknown>[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  stop()

  expect(Object.keys(row ?? {}).filter((key) => ['status', 'statusSince', 'transcriptPath', 'settings'].includes(key))).toEqual([])
  expect(row?.['process']).toMatchObject({ status: 'ready' })
})

test.concurrent('a second cmod/Harness provider whose list() names a session makes cmod sessions list --running --json list it running with its status, with no Claude Code record for it', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'work/app/.keep': '', 'scripted.ts': scriptedProgram(home, { isHosted: false, pid: process.pid }), 'bin/scripted-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/scripted.ts"\n` })
  const { stop } = await servedHome({}, home)
  const isRunning = await serveChanges(home).listen('cmod/Sessions', { session: 'scripted-1', part: 'running' })
  expect(await startCmod(home, 'program', 'scripted', '--no-wait', '--', 'scripted-provider').firstLine()).toBe('provided')
  await isRunning()

  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'list', '--running', '--json')
  stop()

  expect(listed.exitCode).toBe(0)
  const rows = JSON.parse(listed.stdout) as readonly ListedRow[]
  expect(rows.map(({ id, harness, isRunning, title, waitingFor, process: running }) => ({ id, harness, isRunning, title, waitingFor, status: running?.status, pid: running?.pid }))).toEqual([{ id: 'scripted-1', harness: 'scripted', isRunning: true, title: 'Scripted', waitingFor: { dialog: 'permission prompt' }, status: 'waiting', pid: process.pid }])
})

test.concurrent("cmod sessions end of a session whose listed process the harness hosts runs the harness's stop and signals no process", async () => {
  const home = await temporaryHome()
  const hosted = Bun.spawn([process.execPath, '-e', 'setInterval(() => undefined, 1000)'], { stdout: 'ignore', stderr: 'ignore' })
  await writeFiles(home, { 'work/app/.keep': '', 'scripted.ts': scriptedProgram(home, { isHosted: true, pid: hosted.pid }), 'bin/scripted-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/scripted.ts"\n` })
  const { stop } = await servedHome({}, home)
  const isRunning = await serveChanges(home).listen('cmod/Sessions', { session: 'scripted-1', part: 'running' })
  expect(await startCmod(home, 'program', 'scripted', '--no-wait', '--', 'scripted-provider').firstLine()).toBe('provided')
  await isRunning()

  const ended = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'end', 'scripted-1')
  const isAlive = hosted.exitCode === null
  hosted.kill()
  stop()

  expect([ended.exitCode, ended.stderr, ended.stdout]).toEqual([0, '', 'Session scripted-1 ended.\n'])
  expect(readFileSync(join(home, 'scripted-stopped'), 'utf8')).toBe('scripted-1 Scripted')
  expect(isAlive).toBe(true)
})

test.concurrent('cmod sessions end of a session whose process no harness hosts ends the process though its harness answers no end', async () => {
  const home = await temporaryHome()
  const worker = spawned(['sleep', '60'])
  const answering = scriptedProgram(home, { isHosted: false, pid: worker.pid })
  await writeFiles(home, { 'work/app/.keep': '', 'scripted.ts': answering.replace('  end: (session) => {\n', "  end: (session) => {\n    throw new Error('the harness restarts')\n"), 'bin/scripted-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/scripted.ts"\n` })
  const { stop } = await servedHome({}, home)
  const isRunning = await serveChanges(home).listen('cmod/Sessions', { session: 'scripted-1', part: 'running' })
  expect(await startCmod(home, 'program', 'scripted', '--no-wait', '--', 'scripted-provider').firstLine()).toBe('provided')
  await isRunning()

  await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'end', 'scripted-1')
  const signalled = worker.signalCode
  worker.kill()
  stop()

  expect(signalled).toBe('SIGTERM')
})

test.concurrent('the claude-code adapter keeps its connection under a burst of calls on a computer where cmod serve runs as a cmod program, whose instances/cmod folder holds no instance of the adapter', async () => {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { '.local/share/cmod/instances/cmod/.keep': '' })
  const { client, stop } = await servedHome({}, home)

  const answers = await Promise.all(Array.from({ length: 30 }, () => client.request('cmod/Sessions.harnesses', [])))
  const after = await client.request('cmod/Sessions.harnesses', [])
  stop()

  expect([...new Set(answers.map((each) => JSON.stringify(each))), JSON.stringify(after)]).toEqual(['["claude-code"]', '["claude-code"]'])
})

test.concurrent("update on a session a cmod plugin holds reaches that plugin as the $/act action update with its changes and the caller's name", async () => {
  const { home, client, act, heardAll, stop } = await servedHome()
  await client.request('$/registerSession', { session: 'older', project: project(home), cwd: project(home) })

  await act('update', 'older', { metadata: { effort: 'xhigh' } }, { caller: 'anyhost' })
  stop()

  expect(heardAll).toContainEqual({ action: 'update', input: { metadata: { effort: 'xhigh' } }, project: project(home), caller: 'anyhost' })
})

test.concurrent("update of metadata on an ended Claude Code session appends one metadata row chained after its last row under the caller's name, tells a metadata Change once the index reads it, and refuses a call with no caller", async () => {
  const { home, folder, client, act, stop } = await servedHome()
  const changed = await serveChanges(home).listen('cmod/Sessions', { session: 'ended', part: 'metadata' })

  await act('update', 'ended', { metadata: { effort: 'xhigh' } }, { caller: 'anyhost' })
  await changed()
  const described = await client.request<readonly { readonly id: string; readonly metadata: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home), metadata: { anyhost: { effort: 'xhigh' } } }])
  const refused = await act('update', 'ended', { metadata: 1 }).catch((error: unknown) => (error as Error).message)
  const rows = readFileSync(join(home, folder, 'ended.jsonl'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
  stop()

  expect(rows.length).toBe(3)
  expect(rows[2]).toMatchObject({ type: 'system', parentUuid: 'ended-a', isSidechain: false, sessionId: 'ended', cwd: project(home) })
  expect(sessionMetadataOf(String(rows[2]?.['content']))).toEqual({ harness: claudeCodeHarness, isHeadless: false, metadata: { anyhost: { effort: 'xhigh' } } })
  expect(described.map(({ id, metadata }) => ({ id, metadata }))).toEqual([{ id: 'ended', metadata: { anyhost: { effort: 'xhigh' } } }])
  expect(refused).toBe('cmod/Sessions.update takes the calling mod as context.caller, the name of the metadata entry it sets.')
})

test.concurrent('cmod sessions update --metadata on an ended session appends a row, read metadata shows the entry, and list --metadata keeps that session and no other', async () => {
  const { home, folder, indexChanges, stop } = await servedHome()
  const outside = { CLAUDE_CODE_SESSION_ID: '' }
  const indexed = await indexChanges()

  const set = await cmodWith(home, outside, 'sessions', 'update', 'ended', '--metadata', 'anyhost={"effort":"xhigh"}')
  await indexed()
  const read = await cmodWith(home, outside, 'sessions', 'read', 'metadata', 'ended', '--json')
  const listed = await cmodWith(home, outside, 'sessions', 'list', '--every-project', '--metadata', 'anyhost.effort=xhigh', '--json')
  const rows = readFileSync(join(home, folder, 'ended.jsonl'), 'utf8').trimEnd().split('\n')
  stop()

  expect(set).toEqual({ exitCode: 0, stdout: 'Updated session ended.\n', stderr: '' })
  expect(rows).toHaveLength(3)
  expect(JSON.parse(read.stdout)).toEqual({ anyhost: { effort: 'xhigh' } })
  expect((JSON.parse(listed.stdout) as { readonly id: string }[]).map(({ id }) => id)).toEqual(['ended'])
})

test.concurrent('cmod sessions update of a registered session with no transcript answers at once and reads the new title and agent, then its transcript, created later, gets each row once', async () => {
  const { home, folder, client, stop } = await servedHome()
  const outside = { CLAUDE_CODE_SESSION_ID: '' }
  await client.request('$/registerSession', { session: 'fresh', project: project(home), cwd: project(home) })

  const renamed = await cmodWith(home, outside, 'sessions', 'update', 'fresh', '--title', 'Port the parser', '--agent-type', 'engineer')
  const fresh = await client.request<{ readonly title: string; readonly agentType?: string }>('cmod/Sessions.session', ['fresh'])
  writeFileSync(join(home, folder, 'fresh.jsonl'), `${JSON.stringify({ type: 'user', sessionId: 'fresh', cwd: project(home), message: { role: 'user', content: 'hi' }, uuid: 'u1', timestamp: new Date().toISOString() })}\n`)
  const rows = async () => {
    for (let tries = 0; tries < 100; tries += 1) {
      const read = readFileSync(join(home, folder, 'fresh.jsonl'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
      if (read.length > 1) return read
      await Bun.sleep(100)
    }
    return []
  }
  const written = await rows()
  stop()

  expect(renamed).toEqual({ exitCode: 0, stdout: 'Updated session fresh.\n', stderr: '' })
  expect({ title: fresh.title, agentType: fresh.agentType }).toEqual({ title: 'Port the parser', agentType: 'engineer' })
  expect(written.slice(1)).toEqual([{ type: 'custom-title', customTitle: 'Port the parser', sessionId: 'fresh' }, { type: settingsRow, agentType: 'engineer', sessionId: 'fresh' }])
})

test.concurrent('cmod sessions update --title on an ended session appends a custom-title row the list shows, and --color there is refused, because it changes only a running session', async () => {
  const { home, folder, indexChanges, stop } = await servedHome()
  const outside = { CLAUDE_CODE_SESSION_ID: '' }
  const indexed = await indexChanges()

  const renamed = await cmodWith(home, outside, 'sessions', 'update', 'ended', '--title', 'Port the parser')
  await indexed()
  const listed = await cmodWith(home, outside, 'sessions', 'list', '--every-project', '--json')
  const refused = await cmodWith(home, outside, 'sessions', 'update', 'ended', '--color', 'blue')
  const rows = readFileSync(join(home, folder, 'ended.jsonl'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
  stop()

  expect(renamed).toEqual({ exitCode: 0, stdout: 'Updated session ended.\n', stderr: '' })
  expect(rows.at(-1)).toEqual({ type: 'custom-title', customTitle: 'Port the parser', sessionId: 'ended' })
  expect((JSON.parse(listed.stdout) as { readonly id: string; readonly title: string }[]).find(({ id }) => id === 'ended')?.title).toBe('Port the parser')
  expect([refused.exitCode, refused.stderr]).toEqual([1, 'cmod sessions: ended is not running, so its color changes when it runs again. Resume it, then update it.\n'])
})

test.concurrent("a Board post by a running session shows the session's current title, the one the list shows, and not the name its harness record kept", async () => {
  const { home, indexChanges, stop } = await servedHome({ name: 'Harness name' })
  const inside = { CLAUDE_CODE_SESSION_ID: 'older' }
  const indexed = await indexChanges()

  await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'update', 'older', '--title', 'Current title')
  await indexed()
  const posted = await cmodWith(home, inside, 'board', 'post', 'dev', 'hello', '--json')
  const read = await cmodWith(home, inside, 'board', 'read', (JSON.parse(posted.stdout) as { readonly id: string }).id, '--json')
  stop()

  expect((JSON.parse(read.stdout) as { readonly message: { readonly author: { readonly name: string } } }).message.author.name).toBe('Current title')
})

test.concurrent('cmod board schedule edit changes the text and the repeat of a schedule through cmod serve, and schedules shows them', async () => {
  const home = await servedFiles(await temporaryHome())
  const { stop } = await servedHome({}, home)
  const inside = { CLAUDE_CODE_SESSION_ID: 'older' }
  const made = JSON.parse((await cmodWith(home, inside, 'board', 'schedule', 'dev', 'tick', '--every', '30m', '--json')).stdout) as { readonly id: string }

  const edited = await cmodWith(home, inside, 'board', 'schedule', 'edit', made.id, 'tock', '--every', '2h', '--json')
  const listed = await cmodWith(home, inside, 'board', 'schedules', '--json')
  stop()

  expect([edited.exitCode, edited.stderr]).toEqual([0, ''])
  expect(JSON.parse(listed.stdout)).toMatchObject([{ id: made.id, text: 'tock', every: 7_200_000, cron: null, sent: 0 }])
})

test.concurrent('a mention reaches the session it names when the inbox holds a reader whose id no session has', async () => {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { '.local/share/cmod/inbox/person+d7522ce2 copium.jsonl': '{"type":"item.arrived","thread":"th_old","message":null,"reasons":["task"],"task":"assigned","at":"2026-12-17T10:26:09.555Z"}\n' })
  const { stop } = await servedHome({}, home)

  const posted = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'older' }, 'board', 'post', 'dev', 'Nine builds are past due, @[person+ended], and a @mention beside it.', '--json')
  const id = (JSON.parse(posted.stdout) as { readonly id: string }).id
  stop()
  const store = openStore(join(home, '.local/share/cmod/cmod.sqlite'))
  const lines = store.open('board').all({ prefix: 'r/' }).map((document) => document.body)
  store.close()

  expect(lines).toContainEqual(expect.objectContaining({ actor: 'person+ended', message: id, reasons: ['mention'] }))
})

test.concurrent('mail to an ended headless session waits and wakes nothing, while mail to an ended session with a terminal still wakes it', async () => {
  const home = await servedFiles(await temporaryHome())
  const headless = transcript('headless', project(home))
    .trimEnd()
    .split('\n')
    .map((line) => `${JSON.stringify({ ...(JSON.parse(line) as object), entrypoint: 'sdk-cli' })}\n`)
    .join('')
  await writeFiles(home, { [`${projectFolder(home)}/headless.jsonl`]: headless })
  const { act, mailChanges, stopped } = await servedHome({}, home)
  const nextHeadlessChange = await mailChanges('headless')
  const nextEndedChange = await mailChanges('ended')

  await act('send', 'headless', { type: 'prompt', text: 'Run it again' })
  await nextHeadlessChange()
  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextEndedChange()
  await nextEndedChange()
  await stopped()
  const logged = JSON.parse((await cmod(home, 'log', '--json')).stdout) as readonly { readonly level: string; readonly details: string }[]

  expect(logged.filter((each) => each.details.includes('Mail '))).toEqual([])
  expect(woken(home).claude).toEqual(['--resume', 'ended', '--model', 'claude-opus-5-5', '--', '<cmod-message id="2">', 'Run it again', '</cmod-message>'])
  expect(readFileSync(join(home, 'hc-args'), 'utf8')).not.toContain('headless')
})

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
  const free = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() })
  const env = { CMOD_TELEMETRY_PORT: String(free.port) }
  await free.stop(true)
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
  const listing = startCmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'list', '--every-project', '--json')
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

test.concurrent("a cmod serve the service starts while a cmod serve started by hand serves the store exits and names that one's process, as a second postgres refuses a data folder whose postmaster.pid is live", async () => {
  const home = await temporaryHome()
  const byHand = startCmod(home, 'serve')
  await byHand.waitForOutput('unix:')
  const logged = () => serviceLog(home)
  const refusal = `cmod serve: process ${byHand.child.pid} already serves ${storeOf(home)}, and one cmod serve serves every session of this computer.`

  await writeFiles(home, { '.local/share/cmod/programs/cmod': cmodExecutable })
  await chmod(join(storeOf(home), 'programs', 'cmod'), 0o755)
  expect((await cmod(home, 'program', 'cmod', '--service', '--socket', join(storeOf(home), 'serve.sock'), '--', 'cmod', 'serve')).stdout).toBe('held\n')
  await Promise.race([until(() => logged().includes(refusal)), Bun.sleep(20_000)])
  const log = logged()
  byHand.child.kill()

  expect(log).toContain(refusal)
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
  await cmod(home, 'sessions', 'index')
  await serviceServing(home, { hc: fakePrograms['hc'] as string, claude: backgroundClaude })
  await serveChanges(home).tell('cmod/Sessions', 'send', ['ended', { type: 'prompt', text: 'Run it again' }, { project: project(home) }])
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
  const fireAll = (served: Awaited<ReturnType<typeof servedHome>>) => Promise.all([served.act('open', 'ended'), served.act('send', 'ended', { type: 'prompt', text: 'Run it again' }), served.client.request('cmod/Sessions.start', [{ id: 'ended', cwd: project(home) }])])
  const first = await servedHome({}, home)
  await fireAll(first)
  await first.stopped()
  const { client, stop } = await servedHome({}, home)

  await fireAll({ ...first, client, act: (action: string, session: string, input: unknown = null) => client.request(`cmod/Sessions.${action}`, [session, input, { project: project(home) }]) })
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

test('a session whose first process ended before it wrote down its parent and metadata keeps both when a message wakes it', async () => {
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
  expect(JSON.parse(asked.env.CMOD_TASK)).toMatchObject({ session: 'owner', forkedFrom: 'owner', metadata: { recall: { history: 'owner' } } })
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

  const { exitCode, stderr } = await cmodWith(home, env, 'board', 'channels')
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
  const env = { CLAUDE_CODE_SESSION_ID: '' }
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
  const onIt = JSON.stringify({ pid: process.pid, sessionId: 'onit', cwd: project(home), kind: 'interactive', entrypoint: 'cli' })
  await writeFiles(home, { [`${projectFolder(home)}/onit.jsonl`]: transcript('onit', project(home)), [`${profile}/sessions/2.json`]: onIt })
  const { act, mailChanges, stop } = await servedHome({}, home)
  const nextMailChange = await mailChanges('ended')
  const child = '11111111-2222-4333-8444-555555555555'

  await act('update', 'onit', { profile })
  await act('update', 'ended', { profile })
  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'start', 'Go', '--title', 'Child', '--parent', 'ended', '--id', child, '--cwd', project(home))
  const forked = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'start', 'Try it.', '--title', 'Copy', '--fork', 'ended', '--parent', 'none')
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'list', '--running', '--every-project', '--json')
  stop()

  expect([started.stderr, forked.stderr]).toEqual(['', ''])
  expect(readFileSync(join(home, 'launches'), 'utf8').trimEnd().split('\n').map((line) => line.replace(/ [0-9a-f]{8}-\S+ /, ' new '))).toEqual([`resume ended ${profile}`, `start new ${profile}`, `resume new ${profile}`])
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
  const start = (name: string, id: string) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'start', 'Go', '--title', name, '--agent-type', name, '--parent', 'ended', '--id', id, '--cwd', project(home))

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
