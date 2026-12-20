import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { providers, sessions } from '@cmodjs/core/src/mod.js'
import { SessionId } from '@cmodjs/core/src/ids.js'
import { claudeCodeOf } from '@cmodjs/core/src/testing/claude-code.js'
import { cmodWith, deleteTemporaryHomes, spawningTestLimitMs, startCmod, startCmodWith, serveChanges, until } from './cmod.js'
import { connect, type Echo, servedHome, sessionOn, deviceHome, startProgram, listsDevices, elsewhereProgram, endedOn, ownerProgram, starterProgram, sessionsProvidersOn, stopAll } from './interfaces-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterEach(stopAll)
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

  const task = await sessions.start({ title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', cwd: join(devbox.home, 'work/app'), device: 'devbox' })
  const args = readFileSync(join(devbox.home, 'hc-args'), 'utf8').trimEnd().split('\n')
  const settings = JSON.parse(args[args.indexOf('--settings') + 1] ?? '{}') as { readonly env: { readonly CMOD_TASK: string } }

  expect(args.slice(0, 5)).toEqual(['run', '--bg', '--json', '--rm', '--no-parent'])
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

  const task = await sessions.start({ title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', cwd: join(devbox.home, 'work/app'), device: 'devbox' })
  const args = readFileSync(join(devbox.home, 'hc-args'), 'utf8').trimEnd().split('\n')

  expect(args[args.indexOf('--session-id') + 1]).toBe(task.id)
  expect(existsSync(join(devbox.home, 'starter-started'))).toBe(false)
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

test("a post that names a thread another device holds labels the reference with that thread's first line, as it does for a thread this device holds", async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222')
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  await listsDevices(mac, devbox)
  const there = JSON.parse((await cmodWith(devbox.home, { CLAUDE_CODE_SESSION_ID: '' }, 'board', 'post', 'dev', 'Checkout times out\nit takes 40 s', '--json')).stdout) as { readonly id: string }
  await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'board', 'read', 'dev')

  const post = JSON.parse((await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'board', 'post', 'dev', `see #${there.id}`, '--json')).stdout) as { readonly references: readonly { readonly id: string; readonly label: string }[] }

  expect(post.references.map((each) => [each.id, each.label])).toEqual([[there.id, 'Checkout times out']])
})

test("a post another device holds that names a thread this device holds reads here with that thread's first line", async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222')
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  await listsDevices(mac, devbox)
  const here = JSON.parse((await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'board', 'post', 'dev', 'Login loops\nit never ends', '--json')).stdout) as { readonly id: string }
  const there = JSON.parse((await cmodWith(devbox.home, { CLAUDE_CODE_SESSION_ID: '' }, 'board', 'post', 'dev', `see #${here.id}`, '--json')).stdout) as { readonly id: string }
  await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'board', 'read', 'dev')

  const read = JSON.parse((await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'board', 'read', there.id, '--json')).stdout) as { readonly message: { readonly references: readonly { readonly id: string; readonly label: string }[] } }

  expect(read.message.references.map((each) => [each.id, each.label])).toEqual([[here.id, 'Login loops']])
})

test("cmod board read lists another device's threads from this device's copy, and once that device's cmod serve stops, still lists them and names it unreached as of the copy's last event", async () => {
  const devbox = await deviceHome('devbox', '22222222-2222-2222-2222-222222222222')
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  await listsDevices(mac, devbox)
  const posted = JSON.parse((await cmodWith(devbox.home, { CLAUDE_CODE_SESSION_ID: '' }, 'board', 'post', 'dev', 'held on the devbox', '--json')).stdout) as { readonly createdAt: string }
  const linked = await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'board', 'read', 'dev')

  devbox.serving.child.kill('SIGTERM')
  await devbox.serving.done
  const stopped = await cmodWith(mac.home, { CLAUDE_CODE_SESSION_ID: '' }, 'board', 'read', 'dev')

  expect(linked.stdout).toContain('held on the devbox')
  expect(linked.stdout).not.toContain('unreached')
  expect(stopped.stdout).toContain('held on the devbox')
  expect(stopped.stdout).toContain(`devbox unreached, as of ${posted.createdAt}`)
})
