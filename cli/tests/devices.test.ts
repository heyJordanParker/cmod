import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { providers, sessions } from '@cmodjs/core/src/mod.js'
import { SessionId } from '@cmodjs/core/src/ids.js'
import type { JsonValue } from '@cmodjs/core/src/records.js'
import type { Document, RevisionsMissing } from '@cmodjs/core/src/store.js'
import { providerActs, type ProviderIdentity } from '@cmodjs/core/src/runtime/interfaces.js'
import { claudeCodeOf } from '@cmodjs/core/src/testing/claude-code.js'
import { openStore } from '../src/database.js'
import { closeClients, connected, project } from './serving.js'
import { cmod, cmodWith, deleteTemporaryHomes, fakeOnly, fakeRunning, spawningTestLimitMs, startCmod, startCmodTyping, startCmodWith, serveChanges, until, writeFiles } from './cmod.js'
import { coreSource, connect, type DeviceHome, type Echo, servedHome, sessionOn, deviceHome, startProgram, listsDevices, elsewhereProgram, endedOn, ownerProgram, starterProgram, sessionsProvidersOn, stopAll } from './interfaces-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterEach(stopAll)
afterAll(closeClients)
afterAll(deleteTemporaryHomes)

test("a list made while this computer's cmod serve restarts still lists a sessions provider on another device, once that device links again", async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222', (home) => ({ 'elsewhere.ts': elsewhereProgram(home), 'bin/elsewhere-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/elsewhere.ts"\n` }))
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  await startProgram(devbox.home, 'elsewhere-provider')
  await listsDevices(mac, devbox)
  const listing = startCmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'list', '--every-project', '--json')
  await until(() => existsSync(join(devbox.home, 'elsewhere-asked')))

  mac.serving.child.kill('SIGTERM')
  await mac.serving.done
  await startCmod(mac.home, 'serve').firstLine()
  const listed = await listing.done

  expect([listed.exitCode, listed.stderr, (JSON.parse(listed.stdout || '[]') as readonly { readonly id: string }[]).map(({ id }) => id)]).toEqual([0, '', ['devbox-elsewhere']])
})

test("a session reaches a program on another device at the address a cmod/Devices provider gives: providers names that device, the call answers, and its Change reaches the session", async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222')
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  await startProgram(devbox.home, 'echo-provider')
  await listsDevices(mac, devbox)
  await sessionOn(mac.home).start()

  const found = (await providers('demo/Echo')) as unknown as readonly Echo[]
  const heard = new Promise<string>((resolve) => found[0]?.onChange((change) => resolve(change.text)))
  const answer = await found[0]?.echo('ping')
  await found[0]?.change('eu-2')

  expect(found.map((each) => [each.mod, each.program, each.device])).toEqual([['demo', 'echo-provider', devbox.device]])
  expect(answer).toBe('devbox heard ping')
  expect(await heard).toBe('eu-2')
})

test("a session lists another device's sessions with that device, and a message to one of them resumes it on that device", async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222', endedOn)
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  await listsDevices(mac, devbox)
  await sessionOn(mac.home).start()
  const nextMailChange = await serveChanges(devbox.home).listen('cmod/Sessions', { session: 'devbox-1', part: 'mail' })

  const listed = await sessions.list({ everyProject: true })
  const sent = await listed.find((each) => each.id === 'devbox-1')?.send({ type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()

  expect(listed.map((each) => [each.id, each.device])).toEqual([[SessionId.parse('devbox-1'), devbox.device]])
  expect(sent).toMatchObject({ id: 1, state: 'queued', isConnected: false })
  expect(readFileSync(join(devbox.home, 'hc-args'), 'utf8').trimEnd().split('\n').slice(-8)).toEqual(['--resume', 'devbox-1', '--model', 'claude-opus-5-5', '--', '<cmod-message id="1">', 'Run it again', '</cmod-message>'])
})

test('a message to an ended session that a program on this computer owns resumes here, and never reaches the program that also lists it', async () => {
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', (home) => ({ ...endedOn(home), 'owner.ts': ownerProgram, 'bin/owner-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/owner.ts"\n` }))
  expect(await startCmod(mac.home, 'program', 'owner', '--no-wait', '--', 'owner-provider').firstLine()).toBe('provided')
  await sessionOn(mac.home).start()
  const nextMailChange = await serveChanges(mac.home).listen('cmod/Sessions', { session: 'devbox-1', part: 'mail' })

  const sent = await (await sessions.get(SessionId.parse('devbox-1'))).send({ type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()

  expect(sent).toMatchObject({ id: 1, state: 'queued', isConnected: false })
  expect(readFileSync(join(mac.home, 'hc-args'), 'utf8').trimEnd().split('\n').slice(-3)).toEqual(['<cmod-message id="1">', 'Run it again', '</cmod-message>'])
  expect(existsSync(join(mac.home, 'owner-sent'))).toBe(false)
})

test('a message to an ended session that a program on this computer owns whose files are not on this computer goes to the program that owns it, and cmod wakes nothing itself', async () => {
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', () => ({ 'owner.ts': ownerProgram, 'bin/owner-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/owner.ts"\n` }))
  expect(await startCmod(mac.home, 'program', 'owner', '--no-wait', '--', 'owner-provider').firstLine()).toBe('provided')
  await sessionOn(mac.home).start()

  const sent = await (await sessions.get(SessionId.parse('devbox-1'))).send({ type: 'prompt', text: 'Run it again' })
  await until(() => existsSync(join(mac.home, 'owner-sent')))

  expect(sent).toMatchObject({ state: 'delivered' })
  expect(readFileSync(join(mac.home, 'owner-sent'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line) as unknown)).toEqual([['devbox-1', 'Run it again']])
  expect(existsSync(join(mac.home, 'hc-args'))).toBe(false)
})

test("a background task that names another device starts there, from that device's cmod serve, in a herdr-core terminal of its own", async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222', endedOn)
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  await listsDevices(mac, devbox)
  const session = sessionOn(mac.home)
  await session.start()
  await claudeCodeOf(session).fire('SessionStart', { source: 'startup' })
  await session.settle()

  const changed = await serveChanges(devbox.home).listen('cmod/Sessions', { part: 'running' })

  const task = await sessions.start({ title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', cwd: join(devbox.home, 'work/app'), device: 'devbox' })
  const startedWith = () => (existsSync(join(devbox.home, 'hc-args')) ? readFileSync(join(devbox.home, 'hc-args'), 'utf8') : '')
  while (!startedWith().includes('--session-id')) await changed()
  const args = readFileSync(join(devbox.home, 'hc-args'), 'utf8').trimEnd().split('\n')
  const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '{}') as { readonly env: { readonly CMOD_TASK: string } }

  expect(args.slice(0, 4)).toEqual(['run', '--bg', '--json', '--no-parent'])
  expect(args[args.indexOf('--session-id') + 1]).toBe(task.id)
  expect(args.at(-1)).toBe('Upgrade every dependency.')
  expect(existsSync(join(devbox.home, 'bg-args'))).toBe(false)
  expect(JSON.parse(settings.env.CMOD_TASK)).toMatchObject({ title: 'Upgrade the dependencies', isBackground: true })
})

test("a background task that names another device starts through that device's cmod serve, though another program there provides cmod/Sessions too", async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222', (home) => ({ ...endedOn(home), 'starter.ts': starterProgram, 'bin/starter-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/starter.ts"\n` }))
  expect(await startCmod(devbox.home, 'program', 'another', '--no-wait', '--', 'starter-provider').firstLine()).toBe('provided')
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  await listsDevices(mac, devbox)
  const session = sessionOn(mac.home)
  await session.start()
  await claudeCodeOf(session).fire('SessionStart', { source: 'startup' })
  await session.settle()

  const changed = await serveChanges(devbox.home).listen('cmod/Sessions', { part: 'running' })

  const task = await sessions.start({ title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', cwd: join(devbox.home, 'work/app'), device: 'devbox' })
  const startedWith = () => (existsSync(join(devbox.home, 'hc-args')) ? readFileSync(join(devbox.home, 'hc-args'), 'utf8') : '')
  while (!startedWith().includes('--session-id')) await changed()
  const args = readFileSync(join(devbox.home, 'hc-args'), 'utf8').trimEnd().split('\n')

  expect(args[args.indexOf('--session-id') + 1]).toBe(task.id)
  expect(existsSync(join(devbox.home, 'starter-started'))).toBe(false)
})

test('a person who opens a session that ran here and has no conversation file is told the conversation is missing', async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222', () => ({}), fakeOnly)
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', () => ({}), fakeOnly)
  await listsDevices(mac, devbox)
  const session = sessionOn(mac.home)
  await session.start()
  await claudeCodeOf(session).fire('SessionStart', { source: 'startup' })
  await session.settle()
  await claudeCodeOf(session).fire('SessionEnd', { reason: 'prompt_input_exit' })
  await session.settle()

  const opened = await startCmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'open', 'test-session').done

  expect([opened.exitCode, opened.stderr]).toEqual([1, 'cmod sessions: Session test-session has no conversation on this computer, where it last ran, so it cannot open.\n'])
})

test('two devices that list each other carry a call one hop, because each offers the other only its own providers', async () => {
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222')
  await startProgram(mac.home, 'echo-provider')
  await startProgram(devbox.home, 'echo-provider')
  await listsDevices(mac, devbox)
  await listsDevices(devbox, mac)
  await sessionOn(mac.home).start()
  const { client: devboxServe } = connect(devbox.address)

  const found = (await providers('demo/Echo')) as unknown as readonly Echo[]
  const answers = await Promise.all(found.map((each) => each.echo('ping')))
  const carriedByDevbox = await devboxServe.request<readonly { readonly device: { readonly name: string } }[]>('$/providers', { interface: 'demo/Echo' })
  const offeredByDevbox = await devboxServe.request('$/providers', { interface: 'demo/Echo', device: devbox.device.id })
  const offeredAsMac = await devboxServe.request('$/providers', { interface: 'demo/Echo', device: mac.device.id })

  expect(found.map((each) => each.device.name)).toEqual(['mac', 'devbox'])
  expect(answers).toEqual(['mac heard ping', 'devbox heard ping'])
  expect(carriedByDevbox.map((each) => each.device.name)).toEqual(['devbox', 'mac'])
  expect(offeredByDevbox).toEqual([{ mod: 'demo', program: 'echo-provider', device: devbox.device }])
  expect(offeredAsMac).toEqual([])
})

test("a page published on one device is read in both versions on a linked one from the file on the first, the second hears one artifact.published, and with the first stopped it names the first", async () => {
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222')
  await listsDevices(mac, devbox)
  await listsDevices(devbox, mac)
  const script = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }
  const from = connect(mac.address).client
  const to = connect(devbox.address).client
  const replicate = async () => {
    const changes = await from.request<readonly { readonly document: Document }[]>('cmod/Database.changes', ['board', { since: 0 }])
    const missing = await to.request<readonly RevisionsMissing[]>('cmod/Database.revsDiff', ['board', changes.map(({ document }) => ({ id: document.id, revisions: [document.revision] }))])
    const documents = await from.request<readonly Document[]>('cmod/Database.bulkGet', ['board', missing.flatMap(({ id, missing: revisions }) => revisions.map((revision) => ({ id, revision })))])
    await to.request('cmod/Database.bulkDocs', ['board', documents])
  }
  const nextPublish = await serveChanges(devbox.home).listen('cmod/Board', { type: 'artifact.published' }, 'Event')
  const page = join(mac.home, 'tests.html')
  writeFileSync(page, '<h1>12 passed</h1>')

  const first = JSON.parse((await cmodWith(mac.home, script, 'artifacts', 'publish', page, '--title', 'Tests', '--json')).stdout) as { readonly id: string }
  writeFileSync(page, '<h1>14 passed</h1>')
  await cmodWith(mac.home, script, 'artifacts', 'publish', page, '--to', first.id)
  await replicate()
  const heard = await Promise.race([nextPublish(), Bun.sleep(5000).then(() => 'nothing in 5 s')])
  const old = await cmodWith(devbox.home, script, 'artifacts', 'read', first.id, '--version', '1')
  const newest = await cmodWith(devbox.home, script, 'artifacts', 'read', first.id)
  const published = await serveChanges(devbox.home).request('cmod/Database.changes', ['board', { since: 0 }]).then((changes) => (changes as readonly { readonly document: Document }[]).filter(({ document }) => document.id.startsWith('a/')))
  mac.serving.child.kill('SIGTERM')
  await mac.serving.done
  const off = await cmodWith(devbox.home, script, 'artifacts', 'read', first.id)

  expect(heard).toMatchObject({ type: 'artifact.published', payload: { id: first.id, version: 1 } })
  expect([old.stdout, old.stderr]).toEqual(['<h1>12 passed</h1>\n', ''])
  expect([newest.stdout, newest.stderr]).toEqual(['<h1>14 passed</h1>\n', ''])
  expect(published).toEqual([])
  expect(off.stderr).toContain('mac is off, and it holds version 2')
})

test('a device leaves providers once its cmod/Devices provider tells it is gone', async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222')
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  await startProgram(devbox.home, 'echo-provider')
  await listsDevices(mac, devbox)
  await sessionOn(mac.home).start()
  const before = (await providers('demo/Echo')) as unknown as readonly Echo[]
  const [list] = await providers('demo/DeviceList')

  await list?.forget(devbox.device.id)

  expect(before.map((each) => each.device.name)).toEqual(['devbox'])
  expect(await providers('demo/Echo')).toEqual([])
})

test('a call on a session that a connect() program throws NotHeld for goes on to the next cmod/Sessions provider, which answers it', async () => {
  await sessionsProvidersOn(await servedHome())

  const usage = await (await sessions.get(SessionId.parse('s1'))).usage()

  expect(usage.model).toBe('devbox s1')
})

test("any other error a connect() program's cmod/Sessions method throws ends the call with its message, and no later provider answers it", async () => {
  await sessionsProvidersOn(await servedHome())

  const failed = await (await sessions.get(SessionId.parse('s2'))).usage().then(
    () => 'answered',
    (error: unknown) => (error as Error).message,
  )

  expect(failed).toBe('offline cannot reach s2')
})

test("a computer frees a linked computer's lapsed claim once cmod serve reads that it holds what that computer holds", async () => {
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222')
  await listsDevices(mac, devbox)
  const script = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }
  const from = connect(devbox.address).client
  const to = connect(mac.address).client
  const made = JSON.parse((await cmodWith(devbox.home, script, 'board', 'tasks', 'create', 'dev', 'fix the login', '--json')).stdout) as { readonly task: { readonly id: string } }
  expect((await cmodWith(devbox.home, { CLAUDE_CODE_SESSION_ID: '99999999-8888-4777-8666-555555555555' }, 'board', 'tasks', 'claim', made.task.id, '--lease', '1h')).stderr).toBe('')
  const nextExpiry = await serveChanges(mac.home).listen('cmod/Board', { type: 'task.expired' }, 'Event')
  const changes = await from.request<readonly { readonly document: Document }[]>('cmod/Database.changes', ['board', { since: 0 }])
  const lapsed = changes.map(({ document }) => {
    const body = document.body as { readonly type?: string; readonly payload?: object }
    return body.type === 'task.claimed' ? { ...document, body: { ...body, payload: { ...body.payload, until: '2020-01-01T00:00:00.000Z' } } } : document
  })

  await to.request('cmod/Database.bulkDocs', ['board', lapsed])

  expect(await nextExpiry()).toMatchObject({ type: 'task.expired', payload: { id: made.task.id } })
})

test("a replicator that copies the board database through each cmod serve's cmod/Database brings one device's threads, replies, and references to the other", async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222')
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  const from = connect(devbox.address).client
  const to = connect(mac.address).client
  const replicate = async () => {
    const changes = await from.request<readonly { readonly document: Document }[]>('cmod/Database.changes', ['board', { since: 0 }])
    const missing = await to.request<readonly RevisionsMissing[]>('cmod/Database.revsDiff', ['board', changes.map(({ document }) => ({ id: document.id, revisions: [document.revision] }))])
    const documents = await from.request<readonly Document[]>('cmod/Database.bulkGet', ['board', missing.flatMap(({ id, missing: revisions }) => revisions.map((revision) => ({ id, revision })))])
    await to.request('cmod/Database.bulkDocs', ['board', documents])
  }
  const script = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }
  const here = JSON.parse((await cmodWith(mac.home, script, 'board', 'post', 'dev', 'Login loops\nit never ends', '--json')).stdout) as { readonly id: string }
  const there = JSON.parse((await cmodWith(devbox.home, script, 'board', 'post', 'dev', 'Checkout times out\nit takes 40 s', '--json')).stdout) as { readonly id: string }
  await cmodWith(devbox.home, script, 'board', 'reply', there.id, `see #${here.id}`)

  await replicate()
  const read = JSON.parse((await cmodWith(mac.home, script, 'board', 'read', there.id, '--json')).stdout) as { readonly message: { readonly text: string }; readonly replies: readonly { readonly text: string; readonly references: readonly { readonly id: string; readonly label: string }[] }[] }

  expect(read.message.text).toBe('Checkout times out\nit takes 40 s')
  expect(read.replies.map((reply) => [reply.text, reply.references.map((each) => [each.id, each.label])])).toEqual([[`see @${here.id}`, [[here.id, 'Login loops']]]])
})

const uuid = () => globalThis.crypto.randomUUID()

const saidBy = (session: string, content: string, at: string) => (home: string) => ({
  'work/app/.keep': '',
  [`.claude/projects/${join(home, 'work/app').replace(/[^a-zA-Z0-9]/g, '-')}/${session}.jsonl`]: `${JSON.stringify({ type: 'user', uuid: `${session}-u1`, timestamp: at, cwd: join(home, 'work/app'), origin: { kind: 'human' }, message: { role: 'user', content } })}\n`,
})

const sessionsOfLines = (stdout: string) => stdout.split('\n').map((line) => (line.startsWith('Also') ? line : (line.split('  ')[1] ?? '')))

const readIntoIndex = ({ home }: DeviceHome, session: string) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'search', 'repository', '--session', session)

test('a search over two devices gives the messages that hold every word, as typed or near, before those of either that hold only one of the words', async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222', saidBy('devbox-1', 'the repository is down', '2026-12-02T10:00:00.000Z'))
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', saidBy('mac-1', 'the breadguy repository', '2026-12-01T10:00:00.000Z'))
  await listsDevices(mac, devbox)
  await Promise.all([readIntoIndex(mac, 'mac-1'), readIntoIndex(devbox, 'devbox-1')])

  const searched = await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'search', 'breadgy repository', '--every-project')

  expect(sessionsOfLines(searched.stdout)).toEqual(['Also found: breadguy', 'mac-1', 'devbox-1', ''])
})

test('a search over two devices gives the matches as typed of both first, then those of a near word, and names it', async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222', saidBy('devbox-1', 'breadgy is how I spelled it', '2026-12-01T10:00:00.000Z'))
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', saidBy('mac-1', 'the repository of breadguy', '2026-12-02T10:00:00.000Z'))
  await listsDevices(mac, devbox)
  await Promise.all([readIntoIndex(mac, 'mac-1'), readIntoIndex(devbox, 'devbox-1')])

  const searched = await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'search', 'breadgy', '--every-project')

  expect(sessionsOfLines(searched.stdout)).toEqual(['Also found: breadguy', 'devbox-1', 'mac-1', ''])
})

async function toldSession(home: string, session: string, settings: Readonly<Record<string, unknown>> = {}) {
  await fakeRunning(home, { [session]: { cwd: home } })
  return registered(home, session, settings)
}

async function registered(home: string, session: string, settings: Readonly<Record<string, unknown>> = {}) {
  const told: string[] = []
  let heard = Promise.withResolvers<void>()
  const client = connected(home, async (method, params) => {
    const { action, input } = (params ?? {}) as { readonly action?: string; readonly input?: { readonly text?: string } }
    if (method === '$/act' && action === 'send') {
      told.push(input?.text ?? '')
      heard.resolve()
      heard = Promise.withResolvers<void>()
    }
    return null
  })
  await client.request('$/registerSession', { session, project: home, cwd: home, acceptsMail: true, ...settings })
  return {
    client,
    hears: async (id: string) => {
      while (!told.some((text) => text.includes(id))) await heard.promise
    },
  }
}

async function twoComputers(env: Record<string, string> = fakeOnly, files: (home: string) => Record<string, string> = () => ({}), macFiles = files, macEnv = env) {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222', files, env)
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', macFiles, macEnv)
  await listsDevices(mac, devbox)
  const from = connect(devbox.address).client
  const to = connect(mac.address).client
  const copyRecords = async () => {
    const changes = await from.request<readonly { readonly document: Document }[]>('cmod/Database.changes', ['sessions', { since: 0 }])
    const missing = await to.request<readonly RevisionsMissing[]>('cmod/Database.revsDiff', ['sessions', changes.map(({ document }) => ({ id: document.id, revisions: [document.revision] }))])
    const documents = await from.request<readonly Document[]>('cmod/Database.bulkGet', ['sessions', missing.flatMap(({ id, missing: revisions }) => revisions.map((revision) => ({ id, revision })))])
    await to.request('cmod/Database.bulkDocs', ['sessions', documents])
  }
  const namedThere = async (session: string) => (JSON.parse((await cmodWith(devbox.home, { CLAUDE_CODE_SESSION_ID: session }, 'board', 'post', 'there', 'Here', '--json')).stdout) as { readonly by: { readonly actor: string } }).by.actor
  const assignsHere = async (session: string) => (JSON.parse((await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'board', 'tasks', 'create', 'dev', 'Ship the parser', '--for', session, '--json')).stdout) as { readonly task: { readonly id: string } }).task.id
  const assigneeHere = async (id: string) => (JSON.parse((await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'board', 'read', id, '--json')).stdout) as { readonly message: { readonly task: { readonly for: string } } }).message.task.for
  return { devbox, mac, copyRecords, namedThere, assignsHere, assigneeHere }
}

test('a task assigned by the id of a session on another computer wakes it, and both computers name the same agent', async () => {
  const { devbox, copyRecords, namedThere, assignsHere, assigneeHere } = await twoComputers()
  const session = uuid()
  const there = await toldSession(devbox.home, session)
  const actor = await namedThere(session)
  await copyRecords()

  const first = await assignsHere(session)
  await there.hears(first)
  const second = await assignsHere(session)
  await there.hears(second)

  expect([await assigneeHere(first), await assigneeHere(second)]).toEqual([actor, actor])
})

test("a task assigned before another computer's record of the session came wakes it, and is its agent once the record comes", async () => {
  const { devbox, mac, copyRecords, namedThere, assignsHere } = await twoComputers()
  const session = uuid()
  const there = await toldSession(devbox.home, session)
  const actor = await namedThere(session)

  const first = await assignsHere(session)
  await there.hears(first)
  const second = await assignsHere(session)
  await there.hears(second)
  await copyRecords()

  const listed = await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'board', 'tasks', 'list', '--for', actor, '--json')

  expect((JSON.parse(listed.stdout) as { readonly tasks: readonly { readonly id: string }[] }).tasks.map(({ id }) => id)).toEqual([first, second])
})

const madeAWrongAgent = (home: string, session: string): void => {
  const mail = new Database(join(home, '.local/share/cmod/mail.sqlite'))
  mail.query("insert into agents (id, createdAt) values ('ag_aaaaaaaaaaaa', '2026-12-01T00:00:00.000Z')").run()
  mail.query("insert into agent_sessions (session, agent, at) values (?, 'ag_aaaaaaaaaaaa', '2026-12-01T00:00:00.000Z')").run(session)
  mail.close()
}

test('a tag by the short id of a session on another computer names its agent, not one this computer made for it before', async () => {
  const { devbox, mac, copyRecords, namedThere } = await twoComputers()
  const session = uuid()
  await toldSession(devbox.home, session)
  const actor = await namedThere(session)
  madeAWrongAgent(mac.home, session)
  await copyRecords()

  const posted = await cmodWith(mac.home, { ...fakeOnly, CMOD_AS: 'app+probe' }, 'board', 'post', 'how-we-work', `hello @${session.slice(0, 8)}`, '--json')
  const read = await cmodWith(mac.home, { ...fakeOnly, CMOD_AS: 'app+probe' }, 'board', 'read', (JSON.parse(posted.stdout) as { id: string }).id, '--json')

  expect((JSON.parse(read.stdout) as { message: { text: string } }).message.text).toBe(`hello @[${actor}]`)
})

test("the record of a session on another computer corrects the agent this computer made for it before", async () => {
  const { devbox, mac, copyRecords, namedThere, assignsHere, assigneeHere } = await twoComputers()
  const session = uuid()
  const there = await toldSession(devbox.home, session)
  const actor = await namedThere(session)
  madeAWrongAgent(mac.home, session)
  await copyRecords()

  const task = await assignsHere(session)
  await there.hears(task)

  expect(await assigneeHere(task)).toBe(actor)
})

test('a session cleared, forked, and branched on one computer is the same agent for each on the other', async () => {
  const { devbox, copyRecords, namedThere, assignsHere, assigneeHere } = await twoComputers()
  const [started, cleared, forked, branch] = [uuid(), uuid(), uuid(), uuid()]
  const first = await toldSession(devbox.home, started)
  await toldSession(devbox.home, cleared, { replaces: started })
  await toldSession(devbox.home, forked, { forkedFrom: started })
  await first.client.request('cmod/Sessions.start', [{ as: { account: 'app+probe' }, id: branch, parent: cleared, asAgent: true, prompt: 'Review it', cwd: devbox.home }])
  await connected(devbox.home, async () => null).request('$/registerSession', { session: branch, project: devbox.home, cwd: devbox.home })
  const there = []
  for (const session of [started, cleared, forked, branch]) there.push(await namedThere(session))
  await copyRecords()

  const here = []
  for (const session of [started, cleared, forked, branch]) here.push(await assigneeHere(await assignsHere(session)))

  expect(here).toEqual(there)
  expect(new Set(there).size).toBe(2)
})

test('a session whose record had no agent before this version gets it at the next start of its cmod serve', async () => {
  const { devbox, copyRecords, namedThere, assignsHere, assigneeHere } = await twoComputers()
  const session = uuid()
  await toldSession(devbox.home, session)
  const actor = await namedThere(session)
  devbox.serving.child.kill('SIGTERM')
  await devbox.serving.done
  const store = openStore(join(devbox.home, '.local/share/cmod/cmod.sqlite'))
  const records = store.create({ name: 'sessions', isReplicated: true })
  const kept = records.get(session)
  const before = Object.fromEntries(Object.entries((kept?.body ?? {}) as Readonly<Record<string, JsonValue>>).filter(([key]) => key !== 'agent'))
  records.put({ id: session, body: before, base: kept?.revision ?? null })
  records.putLocal('agents-recorded', false)
  store.close()
  await startCmodWith(devbox.home, fakeOnly, 'serve').firstLine()
  await copyRecords()

  expect(await assigneeHere(await assignsHere(session))).toBe(actor)
})

const adapterProgram = (home: string) => `import { existsSync } from 'node:fs'
import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Harness', {
  capabilities: async () => {
    if (!existsSync('${home}/harness-answers')) await new Promise(() => undefined)
    return { harness: 'slow' }
  },
} as never)
`

async function hotkeysBesideAnotherDevicesAdapter(macAdapters: string, files: Readonly<Record<string, string>> = {}) {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222', (home) => ({ 'slow.ts': adapterProgram(home), 'bin/slow-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/slow.ts"\n`, ...files }), { adapters: '' })
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111', () => ({ 'demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '1.0.0' }) }), { adapters: macAdapters })
  await startProgram(devbox.home, 'slow-provider')
  await listsDevices(mac, devbox)
  return cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'hotkeys', 'list', './demo')
}

test('a command ends while the adapter of another device does not answer', async () => {
  const ran = await hotkeysBesideAnotherDevicesAdapter('claude-code')

  expect([ran.exitCode, ran.stderr]).toEqual([0, ''])
})

test('a command on a computer with no adapter says no harness is set up there, though another device has one', async () => {
  const ran = await hotkeysBesideAnotherDevicesAdapter('', { 'harness-answers': '' })

  expect(ran.stderr).toBe("cmod hotkeys: No harness is set up here. Install its cmod adapter with the harness's own plugin command.\n")
})

const sleeper = '5b7f3c1a-9d2e-4a6b-8c1f-2e4d6a8b0c13'

async function sleepingOnDevbox(macFiles: (home: string) => Record<string, string> = () => ({ 'work/app/.keep': '' })) {
  const computers = await twoComputers({}, (home) => endedOn(home, sleeper), macFiles)
  const client = connected(computers.devbox.home, async () => null)
  await client.request('$/registerSession', { session: sleeper, project: project(computers.devbox.home), cwd: project(computers.devbox.home), acceptsMail: true })
  const actor = await computers.namedThere(sleeper)
  await client.close()
  await computers.copyRecords()
  const tags = (tagged: string) => cmodWith(computers.mac.home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'board', 'post', 'dev', `Look at this @[${tagged}]`)
  return { ...computers, actor, tags }
}

const resumed = async (home: string): Promise<string> => {
  await until(() => existsSync(join(home, 'hc-args')) && readFileSync(join(home, 'hc-args'), 'utf8').includes('</cmod-message>'))
  return readFileSync(join(home, 'hc-args'), 'utf8')
}

test('a tag of an agent whose session ended on another computer wakes it there', async () => {
  const { devbox, actor, tags } = await sleepingOnDevbox()

  await tags(actor)

  expect(await resumed(devbox.home)).toContain(`--resume\n${sleeper}`)
  expect(await resumed(devbox.home)).toContain('Look at this')
})

test('a tag of the id of a session that ended on another computer wakes it there', async () => {
  const { devbox, tags } = await sleepingOnDevbox()

  await tags(`person+${sleeper}`)

  expect(await resumed(devbox.home)).toContain(`--resume\n${sleeper}`)
})

test('a tag of an agent on a computer that is off holds up no later wake', async () => {
  const { devbox, mac, actor, tags } = await sleepingOnDevbox()
  const session = uuid()
  const here = await registered(mac.home, session)
  const mine = (JSON.parse((await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: session }, 'board', 'post', 'here', 'Here', '--json')).stdout) as { readonly by: { readonly actor: string } }).by.actor
  await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'list', '--every-project', '--json')
  devbox.serving.child.kill('SIGSTOP')

  const started = Date.now()
  await tags(actor)
  await tags(mine)

  await here.hears('Look at this').finally(() => devbox.serving.child.kill('SIGCONT'))
  expect(Date.now() - started).toBeLessThan(15_000)
})

test('a tag of an agent whose session moved here and has not started yet wakes it here', async () => {
  const { mac, devbox, actor, tags } = await sleepingOnDevbox((home) => ({ ...endedOn(home, sleeper), 'bin/owner-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/owner.ts"\n` }))
  writeFileSync(join(mac.home, 'owner.ts'), ownsHere(mac.device))
  await startProgram(mac.home, 'owner-provider')

  await tags(actor)

  expect(await resumed(mac.home)).toContain(`--resume\n${sleeper}`)
  expect(existsSync(join(devbox.home, 'hc-args'))).toBe(false)
})

const ownsHere = (device: DeviceHome['device']) => `import { connect, NotHeld } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Sessions', {
  sessions: () => [],
  session: (session) => {
    if (session !== '${sleeper}') throw new NotHeld(session)
    return { id: session, title: '', project: '/work/app', model: '', cwd: '/work/app', isRunning: false, startedAt: '', lastAt: '', device: ${JSON.stringify(device)} }
  },
})
`

async function linkedWithEcho() {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222')
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  await startProgram(devbox.home, 'echo-provider')
  await listsDevices(mac, devbox)
  const app = connect(mac.address).client
  const changes = () => serveChanges(mac.home).listen('cmod/Providers', { interface: 'demo/Echo' })
  const echoing = async () => (await app.request<readonly ProviderIdentity[]>(providerActs.providers, { interface: 'demo/Echo' })).map(({ device }) => device?.name)
  return { devbox, mac, changes, echoing }
}

const toldOf = (devbox: DeviceHome) => ({ interface: 'demo/Echo', device: { id: devbox.device.id } })

test('a computer that answers the providers list late is left out of it, then told of, and the next list has it', async () => {
  const { devbox, changes, echoing } = await linkedWithEcho()
  const nextChange = await changes()
  devbox.serving.child.kill('SIGSTOP')

  const without = await echoing().finally(() => devbox.serving.child.kill('SIGCONT'))

  expect(without).toEqual([])
  expect(await nextChange()).toMatchObject(toldOf(devbox))
  expect(await echoing()).toEqual(['devbox'])
})

test('a linked computer whose answer to the providers list fails is asked again, and told of once it answers', async () => {
  const { devbox, changes, echoing } = await linkedWithEcho()
  const nextChange = await changes()
  const broken = '.local/share/cmod/instances/demo/broken.json'
  await writeFiles(devbox.home, { [broken]: '{' })

  expect(await echoing()).toEqual([])
  rmSync(join(devbox.home, broken))

  expect(await nextChange()).toMatchObject(toldOf(devbox))
  expect(await echoing()).toEqual(['devbox'])
})

test('a computer dropped while cmod waits for its providers list is told of again once it links again', async () => {
  const { devbox, mac, changes, echoing } = await linkedWithEcho()
  await sessionOn(mac.home).start()
  const [list] = await providers('demo/DeviceList')
  devbox.serving.child.kill('SIGSTOP')
  await echoing()
  await list?.forget(devbox.device.id).finally(() => devbox.serving.child.kill('SIGCONT'))
  const nextChange = await changes()

  await list?.remember()

  expect(await nextChange()).toMatchObject({ device: { id: devbox.device.id } })
  expect(await echoing()).toEqual(['devbox'])
})

const claudeCodeOnly = { adapters: 'claude-code' }

const outside = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }

const opensAt = (home: string, session: string) => ({
  'hc-run-effect': `printf '%s' '${recordOf(home, session, process.ppid)}' > "$HOME/.claude/sessions/777.json"; cp "$HOME/hc-terminals-t9.json" "$HOME/hc-terminals.json"`,
  'hc-terminals-t9.json': terminalsOf('t9', process.ppid),
})

const sleepingCopyProgram = (device: DeviceHome['device']) => `import { connect, NotHeld } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Sessions', {
  sessions: () => [],
  session: (id) => ({ id, title: 'Sleeping', project: '/work/app', model: '', cwd: '/work/app', isRunning: false, startedAt: '', lastAt: '', device: ${JSON.stringify(device)} }),
  read: (id) => {
    throw new NotHeld(id)
  },
})
`

async function holdsSleepingCopies(on: DeviceHome, of: DeviceHome) {
  await writeFiles(on.home, { 'sleeping.ts': sleepingCopyProgram(of.device), 'bin/sleeping-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/sleeping.ts"\n` })
  await startProgram(on.home, 'sleeping-provider')
}

const recordOf = (home: string, session: string, pid: number) => JSON.stringify({ pid, sessionId: session, cwd: join(home, 'work/app'), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now() - 5_000, statusUpdatedAt: Date.now() - 5_000, version: '2.1.305' })

const terminalsOf = (address: string, pid: number) => `${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { terminals: [{ address, pid }] } })}\n`

async function runningOnDevbox(pid = process.pid) {
  const session = uuid()
  const opened = JSON.stringify({ [session]: { openedAt: new Date(Date.now() - 10_000).toISOString() } })
  const computers = await twoComputers(claudeCodeOnly, (home) => ({ ...saidBy(session, 'Upgrade the dependencies', '2026-12-02T10:00:00.000Z')(home), '.local/share/cmod/processes.json': opened }), () => ({}), fakeOnly)
  const { devbox, mac, copyRecords } = computers
  await writeFiles(devbox.home, { '.claude/sessions/1.json': recordOf(devbox.home, session, pid), 'hc-terminals.json': terminalsOf('t7', pid) })
  expect((await cmod(devbox.home, 'sessions', 'index')).exitCode).toBe(0)
  const plugin = await registered(devbox.home, session)
  await holdsSleepingCopies(mac, devbox)
  await copyRecords()
  await writeFiles(mac.home, { 'hc-machines': JSON.stringify({ machines: [{ name: 'devbox' }] }) })
  return { ...computers, session, plugin }
}

test('sessions.get gives a session that runs on another computer with its process, also while a program here holds a sleeping copy of it', async () => {
  const { devbox, mac, session } = await runningOnDevbox()
  await sessionOn(mac.home).start()

  const found = await sessions.get(SessionId.parse(session))

  expect([found.device?.id, found.process?.runner]).toEqual([devbox.device.id, { kind: 'terminal', terminal: 't7' }])
})

test('a new pane shows a session that already runs on another computer, and opens nothing', async () => {
  const { mac, session } = await runningOnDevbox()

  const attached = await cmodWith(mac.home, outside, 'sessions', 'attach', session)

  expect([attached.stderr, attached.exitCode]).toEqual(['', 0])
  expect(readFileSync(join(mac.home, 'hc-attached'), 'utf8')).toBe('devbox/t7\n')
  expect(existsSync(join(mac.home, 'hc-args'))).toBe(false)
})

test('a pane shows a session of another computer again once it is released and opened there', async () => {
  const running = Bun.spawn(['/bin/sleep', '300'])
  const { devbox, mac, session, plugin } = await runningOnDevbox(running.pid)
  await writeFiles(devbox.home, opensAt(devbox.home, session))
  await writeFiles(mac.home, { 'hc-finished-devbox/t7': '' })
  const pane = startCmodTyping(mac.home, outside, 'sessions', 'attach', session)
  await pane.waitForOutput('enter: open')

  const released = await cmodWith(devbox.home, outside, 'sessions', 'release', session)
  await plugin.client.close()
  await pane.waitForOutput('Released')
  const opened = await cmodWith(devbox.home, outside, 'sessions', 'open', session)
  const finished = await pane.done

  expect([released.stderr, opened.stderr, finished.stderr, finished.exitCode]).toEqual(['', '', '', 0])
  expect(readFileSync(join(mac.home, 'hc-attached'), 'utf8')).toBe('devbox/t7\ndevbox/t9\n')
  rmSync(join(devbox.home, '.claude/sessions/777.json'), { force: true })
})

test('release and answer on one computer are done on the computer that runs the session', async () => {
  const running = Bun.spawn(['/bin/sleep', '300'])
  const { mac, session } = await runningOnDevbox(running.pid)
  await sessionOn(mac.home).start()
  const found = await sessions.get(SessionId.parse(session))

  const answered = await connect(mac.address)
    .client.request('cmod/Sessions.answer', [session, { question: 'Deploy it?', choice: 0 }, { as: { account: 'person', by: 'press' } }])
    .catch((error: unknown) => (error as Error).message)
  await found.release()

  expect(answered).toBe(`Session ${session} shows no question, so cmod pressed no key.`)
  await running.exited
})

test('with the computer that runs a session off, this computer answers with what its other program holds', async () => {
  const { devbox, mac, session } = await runningOnDevbox()
  devbox.serving.child.kill()
  await devbox.serving.done
  await sessionOn(mac.home).start()

  expect((await sessions.get(SessionId.parse(session))).title).toBe('Sleeping')
})

test('a session that moved here and has not started yet opens here', async () => {
  const session = uuid()
  const { devbox, mac, copyRecords } = await twoComputers(claudeCodeOnly, saidBy(session, 'Upgrade the dependencies', '2026-12-02T10:00:00.000Z'))
  const plugin = await registered(devbox.home, session)
  await plugin.client.close()
  await holdsSleepingCopies(mac, mac)
  await writeFiles(mac.home, opensAt(mac.home, session))
  await copyRecords()
  expect((await cmod(mac.home, 'sessions', 'index')).exitCode).toBe(0)

  const opened = await cmodWith(mac.home, outside, 'sessions', 'open', session)

  expect([opened.stderr, opened.exitCode]).toEqual(['', 0])
  expect(readFileSync(join(mac.home, 'hc-args'), 'utf8')).toContain(`--resume\n${session}`)
})

test('cmod sessions read state prints the state of a session that runs on another computer', async () => {
  const session = uuid()
  const { devbox, mac, copyRecords } = await twoComputers(claudeCodeOnly, saidBy(session, 'Upgrade the dependencies', '2026-12-02T10:00:00.000Z'), () => ({}), fakeOnly)
  await registered(devbox.home, session)
  expect((await cmod(devbox.home, 'sessions', 'index')).exitCode).toBe(0)
  await copyRecords()

  const state = await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'read', 'state', session)

  expect([state.stderr, state.exitCode]).toEqual(['', 0])
  expect(JSON.parse(state.stdout)).toMatchObject({ session, goal: 'Upgrade the dependencies' })
})
