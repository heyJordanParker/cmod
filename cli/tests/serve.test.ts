import { Database } from 'bun:sqlite'
import { afterAll, expect, setDefaultTimeout, spyOn, test } from 'bun:test'
import { chmodSync, existsSync, readdirSync, readFileSync, statSync, utimesSync, watch, writeFileSync } from 'node:fs'
import { appendFile, copyFile, mkdir, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { openStore } from '../src/database.js'
import { openMail } from '../src/serve.js'
import { sessionRecords, sessionsDatabase } from '../src/session-records.js'
import { SessionId } from '@cmodjs/core/src/ids.js'
import { serveSocketPath, storeFolder } from '@cmodjs/core/src/records.js'
import { bunClock, bunFetch } from '@cmodjs/core/src/runtime/bun.js'
import { addressCall, connectRpc, RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { version } from '../package.json'
import { cmodBinary } from './cmod-binary.js'
import { cmod, cmodExecutable, cmodWith, environment, fakeHarness, fakeSession, recordedRunning, servedChanges, serveChanges, spawned, spawningTestLimitMs, startCmod, startCmodWith, procStartOf, runningIn, temporaryHome, until, writeFiles } from './cmod.js'
import { clients, closeClients, programPids, programServedHome, runningProgram, olderRecord, project, projectFolder, servedFiles, servedHome, transcript, backgroundClaude, woken, withoutExitLine } from './serving.js'

setDefaultTimeout(spawningTestLimitMs)

afterAll(closeClients)

test.concurrent('cmod serve ends within 8 seconds of SIGTERM while its adapter has not connected, so a serve a late command started leaves no process behind', async () => {
  const home = await temporaryHome()
  const adapter = join(home, '.local/share/cmod/programs/cmod-claude-code')
  writeFileSync(adapter, `#!/bin/sh\necho up > "${home}/adapter-up"\nexec sleep 60\n`)
  chmodSync(adapter, 0o755)
  const serving = startCmod(home, 'serve')
  await until(() => existsSync(join(home, 'adapter-up')))

  const endedAt = Date.now()
  serving.child.kill('SIGTERM')
  await serving.child.exited

  expect(Date.now() - endedAt).toBeLessThan(8000)
})

test.concurrent('a running cmod serve exits 0 once cmod/Store tells that the plugins changed and a newer cmod is in the cmod store, so its service starts the newer one, and writes why it exited to its log', async () => {
  const { home, client, exited } = await servedHome()
  await writeFiles(home, { '.local/share/cmod/programs/cmod': cmodExecutable, [`.local/share/cmod/bin/cmod/${Number(version.split('.')[0]) + 1}.0.0/cmod`]: cmodExecutable })

  await client.request('cmod/Store.changed', ['plugins'])
  const { exitCode, stderr } = await exited

  expect([exitCode, existsSync(join(home, '.local/share/cmod/serve.sock'))]).toEqual([0, false])
  expect(stderr).toMatch(/cmod serve: \S+ exits, because a newer cmod is installed\n/)
})

test.concurrent('a running cmod serve exits 0 once cmod/Store tells that the plugins changed and this computer holds another cmod, so its service starts the held one', async () => {
  const { home, client, exited } = await servedHome()
  await writeFiles(home, { '.local/share/cmod/programs/cmod': cmodExecutable, '.local/share/cmod/bin/cmod/0.1.0/cmod': cmodExecutable, '.local/share/cmod/bin/cmod/held': '0.1.0\n' })

  await client.request('cmod/Store.changed', ['plugins'])
  const { exitCode, stderr } = await exited

  expect(exitCode).toBe(0)
  expect(stderr).toMatch(/cmod serve: \S+ exits, because this computer holds cmod 0\.1\.0\n/)
})

test.concurrent("cmod serve keeps a program's database on this device: a write is read back, a stale write is refused, and listeners hear each change", async () => {
  const { home, client } = await servedHome()
  const heard = await serveChanges(home).listen('cmod/Database', { database: 'mod:demo' })

  await client.request('cmod/Database.create', [{ name: 'mod:demo', isReplicated: true }])
  const written = await client.request<{ revision: { edits: number; hash: string } }>('cmod/Database.put', ['mod:demo', { id: 'pins', body: { pinned: ['s1'] }, base: null }])
  const stale = await client.request('cmod/Database.put', ['mod:demo', { id: 'pins', body: { pinned: [] }, base: null }]).catch((error: unknown) => (error as Error).message)

  expect([written.revision.edits, await heard(), (await client.request<{ body: unknown }>('cmod/Database.get', ['mod:demo', 'pins'])).body, stale]).toEqual([1, { database: 'mod:demo', sequence: 1 }, { pinned: ['s1'] }, expect.stringContaining('pins changed since the revision this write names')])
})

test.concurrent('a SIGTERM that reaches cmod serve as soon as it listens stops it as one that runs, so it leaves no program running', async () => {
  const home = await temporaryHome()
  const socket = serveSocketPath(storeFolder({ HOME: home }))
  await mkdir(dirname(socket), { recursive: true })
  const listening = Promise.withResolvers<void>()
  const watching = watch(dirname(socket), () => void (existsSync(socket) && listening.resolve()))
  const serving = startCmod(home, 'serve')
  await listening.promise
  watching.close()
  serving.child.kill('SIGTERM')

  await serving.child.exited

  expect([serving.child.signalCode, (await serving.done).stderr]).toEqual([null, expect.stringMatching(/exits, because it got SIGTERM\n/)])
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

test.concurrent('cmod serve deletes the program of a --plugin-dir session that ended over 10 minutes after its last start, keeping its development/<session>.json, tears down a mod that only such a session set up once it has ended, and keeps one a running development session loaded, one set up with no development session, and one Claude Code also lists in another scope', async () => {
  const home = await servedFiles(await temporaryHome())
  const store = join(home, '.local/share/cmod')
  const ended = 'a1b2c3d4-0000-4000-8000-000000000001'
  const starting = 'a1b2c3d4-0000-4000-8000-000000000003'
  const development = join(store, 'development')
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
    [`.local/share/cmod/development/${starting}.json`]: JSON.stringify({ pluginDirs: [join(home, 'dev', 'plain')] }),
    ...Object.fromEntries([ended, 'older', starting].map((session) => [`.local/share/cmod/development/${session}/programs/hello`, 'built'])),
  })
  const longAgo = new Date(Date.now() - 11 * 60_000)
  for (const session of [ended, 'older']) utimesSync(join(development, `${session}.json`), longAgo, longAgo)
  const { stop } = await servedHome({}, home)

  for (let waited = 0; existsSync(join(store, 'records/tried.json')) && waited < 5000; waited += 50) await Bun.sleep(50)
  while ((await runningIn([home])).some((line) => line.endsWith(' teardown tried'))) await Bun.sleep(50)
  stop()

  expect([existsSync(join(store, 'records/tried.json')), existsSync(join(store, 'records/listed.json')), existsSync(join(store, 'records/running.json')), existsSync(join(store, 'records/plain.json'))]).toEqual([false, true, true, true])
  expect([ended, 'older', starting].map((session) => [existsSync(join(development, `${session}.json`)), existsSync(join(development, session, 'programs/hello'))])).toEqual([[true, false], [true, true], [true, true]])
})

const developedMod = {
  'dev-mod/.claude-plugin/plugin.json': JSON.stringify({ name: 'dev-mod', version: '0.1.0' }),
  'dev-mod/package.json': JSON.stringify({ name: 'dev-mod' }),
  'dev-mod/cli/package.json': JSON.stringify({ name: 'hello', version: '0.1.0', bin: { hello: 'hello.sh' }, cmod: { build: `mkdir -p out && printf '#!/bin/sh\\necho developed\\n' > out/hello-${process.platform}-${process.arch} && chmod +x out/hello-${process.platform}-${process.arch}`, output: 'out' } }),
}

async function endedDevelopmentHome(folder: string): Promise<string> {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { ...developedMod, '.local/share/cmod/development/ended.json': JSON.stringify({ pluginDirs: [join(home, folder)] }) })
  return home
}

async function wokenByMessage(home: string): Promise<void> {
  const { act, mailChanges, stop } = await servedHome({}, home)
  const nextMailChange = await mailChanges('ended')
  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  stop()
}

test.concurrent('an ended --plugin-dir session whose program is gone builds it again from its folder when it opens', async () => {
  const home = await endedDevelopmentHome('dev-mod')

  await wokenByMessage(home)

  expect(readFileSync(join(home, '.local/share/cmod/development/ended/programs/hello'), 'utf8')).toBe('#!/bin/sh\necho developed\n')
  expect(woken(home).claude).toContain(join(home, 'dev-mod'))
})

test.concurrent('an ended --plugin-dir session opened again with its program still there builds nothing, and writes its development/<session>.json again, so the program stays while it starts', async () => {
  const home = await endedDevelopmentHome('dev-mod')
  const written = join(home, '.local/share/cmod/development/ended.json')
  await writeFiles(home, { '.local/share/cmod/development/ended/programs/hello': 'kept' })
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000)
  utimesSync(written, fiveMinutesAgo, fiveMinutesAgo)

  await wokenByMessage(home)

  expect(readFileSync(join(home, '.local/share/cmod/development/ended/programs/hello'), 'utf8')).toBe('kept')
  expect(Date.now() - statSync(written).mtimeMs).toBeLessThan(60_000)
})

test.concurrent('an ended --plugin-dir session whose folder is gone still opens, and the Log names the folder it built no program from', async () => {
  const home = await endedDevelopmentHome('gone-mod')

  await wokenByMessage(home)

  expect(woken(home).claude).toContain('--resume')
  expect((await cmod(home, 'log')).stdout).toContain(`could not build the program of ${join(home, 'gone-mod')}`)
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

test.skipIf(process.platform !== 'linux')('a cmod serve whose program file was replaced before it started its adapter still starts it, so cmod sessions list answers', async () => {
  const home = await servedFiles(await temporaryHome())
  const program = join(home, 'own', 'cmod')
  await mkdir(dirname(program))
  await Promise.all([copyFile(cmodBinary, program), copyFile(cmodBinary, `${program}.update`)])
  spawned(['/bin/sh', '-c', 'exec 3<"$0"; mv -f "$0.update" "$0"; exec /proc/self/fd/3 serve', program], { cwd: home, env: environment(home), stdout: 'ignore' })
  await until(() => existsSync(serveSocketPath(storeFolder(environment(home)))))

  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--every-project', '--json')).stdout) as readonly { readonly id: string }[]

  expect(listed.map((each) => each.id)).toContain('older')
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

const startedSession = async () => {
  const id = '7d8e9f00-0000-4000-8000-000000000012'
  const served = await programServedHome(id)
  await writeFiles(served.home, { 'hc-run-effect': `${runningProgram(id).replace('/work', project(served.home))}printf '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t9","pid":%s,"labels":{}}]}}' "$!" > "$HOME/hc-terminals.json"\n` })
  const serving = await servedHome({}, served.home)
  const argumentsOfRuns = () => readFileSync(join(served.home, 'hc-args'), 'utf8').replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'at')
  await serving.client.request('cmod/Sessions.start', [{ id, cwd: project(served.home), title: 'Fix the login', prompt: 'Why does it loop?', model: 'haiku', effort: 'low', options: { permissionMode: 'bypassPermissions' }, metadata: { board: { thread: 'th_1' } } }])
  const startedWith = argumentsOfRuns()
  await rm(join(served.home, 'hc-args'))
  const read = () => serving.client.request('cmod/Sessions.session', [id])
  return { ...served, ...serving, id, read, startedWith, argumentsOfRuns }
}

test('a session restarted before its first answer starts again with its prompt and settings, and is answered for at every moment of the restart', async () => {
  const { id, act, read, startedWith, argumentsOfRuns, stop, endPrograms } = await startedSession()

  const restarting = act('restart', id).then(() => 'restarted')
  const answers: unknown[] = []
  while ((await Promise.race([restarting, Promise.resolve('running')])) === 'running') answers.push(await read())
  const startedAgainWith = argumentsOfRuns()
  stop()
  await endPrograms()

  expect(startedWith).toContain('Why does it loop?')
  expect(startedWith).toContain('haiku')
  expect(startedAgainWith).toBe(startedWith)
  expect(answers.filter((answer) => answer === undefined || answer === null)).toEqual([])
})

test('a session that crashed before its first answer starts again with its prompt and settings, and one the person quit is answered for no longer', async () => {
  const { home, end, read, startedWith, argumentsOfRuns, stop, endPrograms } = await startedSession()

  await end(',"reason":"exited","exit_code":1,"signal":null')
  await until(() => programPids(home).length === 2)
  const startedAgainWith = argumentsOfRuns()
  await rm(join(home, 'hc-removed'), { force: true })
  await end(',"reason":"exited","exit_code":0,"signal":null')
  await until(() => existsSync(join(home, 'hc-removed')))
  const quit = await read().then(() => 'answered', (error: unknown) => (error as Error).message)
  stop()
  await endPrograms()

  expect(startedAgainWith).toBe(startedWith)
  expect(quit).toContain('No session')
})

test('a model chosen before a session is restarted with no conversation is the one its new process runs', async () => {
  const { id, act, argumentsOfRuns, stop, endPrograms } = await startedSession()

  await act('update', id, { model: 'sonnet' })
  await act('restart', id)
  const startedAgainWith = argumentsOfRuns()
  stop()
  await endPrograms()

  expect(startedAgainWith).toContain('sonnet')
  expect(startedAgainWith).not.toContain('haiku')
  expect(startedAgainWith).toContain('Why does it loop?')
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
  const told = new Set<string>()
  while (!told.has('older') || !told.has('held')) told.add(((await indexed()) as { readonly session: string }).session)
  await client.request('$/registerSession', { session: 'held', project: project(home), cwd: project(home) })
  await client.request('$/status', { session: 'held', status: 'idle' })

  const listed = await client.request<readonly { readonly id: string; readonly lastTurn?: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  const found = await client.request<{ readonly lastTurn?: unknown }>('cmod/Sessions.session', ['held'])
  stop()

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

test("a mail file of the version before gets indexes, and keeps its mail, so a turn's start and end, the tasks paused with a session, and the tasks that owe an answer never read every message of a session", async () => {
  const home = await temporaryHome()
  const path = join(home, 'mail.sqlite')
  const store = openStore(join(home, 'cmod.sqlite'))
  const records = sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined)
  const session = SessionId.parse('api')
  await openMail(path, join(home, 'tasks'), records).computer.queue({ session, from: SessionId.parse('starter'), type: 'prompt', text: 'Upgrade', asUser: false, sentAt: '2026-12-23T10:00:00.000Z' })
  const before = new Database(path)
  before.exec('drop index queue_post_times; drop index queue_waiting_posts; drop index sessions_by_task_paused_with; drop index sessions_owed_by_parent; alter table sessions drop column askedPost; pragma user_version = 40')
  before.close()
  const mail = openMail(path, join(home, 'tasks'), records).computer
  const asked: string[] = []
  const query = Database.prototype.query
  const spy = spyOn(Database.prototype, 'query').mockImplementation(function (this: Database, sql: string) {
    asked.push(sql)
    return query.call(this, sql)
  } as typeof query)

  mail.heldPosts(session, '2026-12-23T00:00:00.000Z')
  mail.hasMailWaiting(session, '2026-12-23T00:00:00.000Z')
  await mail.tasks({ pausedWith: session })
  await mail.tasks({ isOwed: true, of: session })
  spy.mockRestore()

  const file = new Database(path, { readonly: true })
  const plans = asked.map((sql) => file.query<{ detail: string }, []>(`explain query plan ${sql}`).all().map((row) => row.detail).join('\n'))
  const kept = file.query('select text from queue').all()
  file.close()
  expect(kept).toEqual([{ text: 'Upgrade' }])
  expect(plans).toEqual([
    expect.stringContaining('USING COVERING INDEX queue_post_times (session=? AND stateAt>?)'),
    expect.stringContaining('queue_waiting_posts (session=? AND stateAt>?)'),
    expect.stringContaining('USING INDEX sessions_by_task_paused_with'),
    expect.stringContaining('USING INDEX sessions_owed_by_parent'),
  ])
})

test('a short session id finds its agent also when mail.sqlite holds a session named by that short id alone', async () => {
  const home = await temporaryHome()
  const store = openStore(join(home, 'cmod.sqlite'))
  const mail = openMail(join(home, 'mail.sqlite'), join(home, 'tasks'), sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined)).computer
  mail.agentOf(SessionId.parse('abcdef12'))
  const agent = mail.agentOf(SessionId.parse('abcdef12-2222-4333-8444-555555555555'))

  expect(mail.agentOfShort('abcdef12')).toBe(agent)
})

test('the tasks that owe an answer are one row for each parent, which waits while one of its answers is undelivered, and else names when its last one was delivered', async () => {
  const home = await temporaryHome()
  const store = openStore(join(home, 'cmod.sqlite'))
  const mail = openMail(join(home, 'mail.sqlite'), join(home, 'tasks'), sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined)).computer
  const answered = async (parent: string, child: string) => {
    await mail.keepTask({ child: SessionId.parse(child), parent: SessionId.parse(parent), title: child, openedAt: '2026-12-23T10:00:00.000Z' })
    const moved = await mail.moveTask(SessionId.parse(child), () => ({ status: 'answered', wake: 'Done.' }), '2026-12-23T10:01:00.000Z')
    return moved!.mail!
  }
  await mail.delivered(await answered('lead', 'api'), '2026-12-23T10:02:00.000Z')
  await answered('lead', 'ui')
  await mail.delivered(await answered('other', 'docs'), '2026-12-23T10:05:00.000Z')
  await mail.delivered(await answered('other', 'cli'), '2026-12-23T10:03:00.000Z')

  const owed = (await Promise.all(['lead', 'other'].map((parent) => mail.tasks({ isOwed: true, of: SessionId.parse(parent) })))).flat()

  expect(owed.map((task) => [task.parent as string, task.wakeDeliveredAt]).sort()).toEqual([
    ['lead', undefined],
    ['other', '2026-12-23T10:05:00.000Z'],
  ])
})
