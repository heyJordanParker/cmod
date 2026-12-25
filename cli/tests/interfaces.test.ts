import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { board, providers } from '@cmodjs/core/src/mod.js'
import type { ProgramInstance } from '@cmodjs/core/src/records.js'
import { interfaceServer, listeningOf, methodName, providersIn } from '@cmodjs/core/src/runtime/interfaces.js'
import { startTime } from '../src/store.js'
import { cmod, cmodWith, deleteTemporaryHomes, environment, spawned, spawningTestLimitMs, startCmod, serveChanges, temporaryHome, writeFiles } from './cmod.js'
import { serve, connect, folder, platformServer, type Echo, type Rules, coreSource, rulesProgram, servedHome, providing, sessionOn, ticketsProgram, writeServicePrograms, writeLaterProvider, serviceProviderOn, loggedProvider, providerLog, stopAll } from './interfaces-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterEach(stopAll)
afterAll(deleteTemporaryHomes)

test("a client calls a provider's method by its interface and gets the answer", async () => {
  const socket = folder()
  serve(socket, interfaceServer({ implementations: { 'demo/Platform': { machines: (region: string) => [{ name: `${region}-1` }] } } }))
  const { client } = connect(socket)

  expect(await client.request<unknown>(methodName('demo/Platform', 'machines'), ['eu'])).toEqual([{ name: 'eu-1' }])
})

test('a method the provider lacks fails with its name', async () => {
  const socket = folder()
  serve(socket, interfaceServer({ implementations: { 'demo/Platform': {} } }))
  const { client } = connect(socket)

  await expect(client.request(methodName('demo/Platform', 'destroy'), [])).rejects.toThrow('This program answers no demo/Platform.destroy.')
})

test("an on listener hears each event its matcher matches, and a before listener's refusal reaches the provider", async () => {
  const socket = folder()
  const server = platformServer()
  serve(socket, server)
  const { client, listeners } = connect(socket)

  const heard = new Promise<unknown>((resolve) => listeners.listen(client, listeningOf('demo/Platform', 'on', 'MachineChange', [], { state: 'ready' }), (machine: unknown) => resolve(machine)))
  listeners.listen(client, listeningOf('demo/Platform', 'before', 'MachineCreate', [], undefined, { timeoutMs: 5000 }), (spec: { readonly size: string }) => (spec.size === 'huge' ? { refuse: 'too big' } : undefined))
  await client.request('demo/Platform.ping', [])
  server.emit('demo/Platform', 'MachineChange', { name: 'a', state: 'booting' })
  server.emit('demo/Platform', 'MachineChange', { name: 'a', state: 'ready' })
  const [creating] = server.listeners('demo/Platform', 'MachineCreate')
  const answer = await creating?.connection.request('$/before', { id: creating.id, payload: { size: 'huge' } })

  expect(await heard).toEqual({ name: 'a', state: 'ready' })
  expect(answer).toEqual({ refuse: 'too big' })
  expect(creating?.timeoutMs).toBe(5000)
})

test('a listener the client removed hears nothing, and a closed connection drops its listeners at the provider', async () => {
  const socket = folder()
  const server = platformServer()
  let closed: () => void = () => undefined
  const isClosed = new Promise<void>((resolve) => {
    closed = resolve
  })
  serve(socket, server, () => closed())
  const { client, listeners } = connect(socket)

  const subscription = listeners.listen(client, listeningOf('demo/Platform', 'on', 'MachineChange', [], undefined), () => undefined)
  listeners.listen(client, listeningOf('demo/Platform', 'on', 'MachineDelete', [], undefined), () => undefined)
  await client.request('demo/Platform.ping', [])
  subscription.remove()
  await client.request('demo/Platform.ping', [])
  const afterRemove = server.listeners('demo/Platform').map((each) => each.event)
  await client.close()
  await isClosed

  expect(afterRemove).toEqual(['MachineDelete'])
  expect(server.listeners('demo/Platform')).toEqual([])
})

test("a client that lost its connection connects again, listens again from the last event it heard, and hears what it missed", async () => {
  const socket = folder()
  const server = platformServer()
  const routes = serve(socket, server)
  let connects = 0
  const replayed = Promise.withResolvers<void>()
  const { client, listeners } = connect(socket, async (connected, held) => {
    connects += 1
    if (connects === 1) return
    await held.replay(connected)
    replayed.resolve()
  })
  let hear: (machine: unknown) => void = () => undefined
  const nextHeard = () =>
    new Promise<unknown>((resolve) => {
      hear = resolve
    })
  listeners.listen(client, listeningOf('demo/Platform', 'on', 'MachineChange', [], undefined), (machine: unknown) => hear(machine))
  await client.request('demo/Platform.ping', [])
  const first = nextHeard()
  server.emit('demo/Platform', 'MachineChange', { name: 'first' })
  const heardFirst = await first

  const missed = nextHeard()
  for (const connection of routes.connections()) connection.close(new Error('dropped'))
  routes.close()
  server.emit('demo/Platform', 'MachineChange', { name: 'missed' })
  await client.request('demo/Platform.ping', []).catch((error: unknown) => {
    expect(error).toBeInstanceOf(Error)
  })

  await replayed.promise

  expect(heardFirst).toEqual({ name: 'first' })
  expect(await missed).toEqual({ name: 'missed' })
  expect(connects).toBe(2)
})

test('providers are the programs whose instance record provides the interface', () => {
  const records = [
    { mod: 'demo', program: 'demo', instance: { address: 'unix:/run/demo.sock', pid: 1, started: '', provides: ['cmod/Sessions', 'cmod/Terminal'] } },
    { mod: 'boat', program: 'boat', instance: { address: '127.0.0.1:4000', pid: 2, started: '', provides: ['demo/Platform'] } },
    { mod: 'preview', program: 'preview-server', instance: { address: '127.0.0.1:4001', pid: 3, started: '' } },
  ]

  expect(providersIn(records, 'cmod/Terminal')).toEqual([{ mod: 'demo', program: 'demo', address: 'unix:/run/demo.sock', provides: ['cmod/Sessions', 'cmod/Terminal'] }])
  expect(providersIn(records, 'demo/Platform').map((each) => each.mod)).toEqual(['boat'])
})

test("a program cmod program started provides an interface through connect(), and a session's providers calls its method and hears what it tells", async () => {
  const home = await servedHome()
  const program = await providing(home)
  await sessionOn(home).start()

  const found = (await providers('demo/Echo')) as unknown as readonly Echo[]
  const heard = new Promise<string>((resolve) => found[0]?.onChange((change) => resolve(change.text)))
  const answer = await found[0]?.echo('ping')
  await found[0]?.change('eu-2')

  expect(program.line).toBe('provided')
  expect(found.map((each) => [each.mod, each.program])).toEqual([['demo', 'echo-provider']])
  expect(answer).toBe('heard ping')
  expect(await heard).toBe('eu-2')
})

test("a program that provides an interface through connect() asks a session mod's beforeCheck listener and gets its answer", async () => {
  const home = await servedHome()
  await writeFiles(home, { 'rules.ts': rulesProgram, 'bin/rules-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/rules.ts"\n` })
  const program = startCmod(home, 'program', 'rulebook', '--no-wait', '--', 'rules-provider')
  const line = await program.firstLine()
  await sessionOn(home).start()

  const [rules] = (await providers('demo/Rules')) as unknown as readonly Rules[]
  rules?.beforeCheck((check) => (check.tool === 'Bash' ? { rules: { a: 'off' } } : undefined))
  const answers = await rules?.check('Bash')

  expect(line).toBe('provided')
  expect(rules?.mod).toBe('rulebook')
  expect(answers).toEqual([{ rules: { a: 'off' } }])
})

test("each Board event a program that provides cmod/Board tells reaches a session's board.onEvent through cmod serve", async () => {
  const home = await servedHome()
  await writeFiles(home, { 'tickets.ts': ticketsProgram, 'bin/tickets-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/tickets.ts"\n` })
  expect(await startCmod(home, 'program', 'tickets', '--no-wait', '--', 'tickets-provider').firstLine()).toBe('provided')
  await sessionOn(home).start()
  const heard = new Promise<unknown>((resolve) => board.onEvent({ type: 'message.posted' }, (event) => resolve(event.message?.text)))

  await board.post('tickets:review', { text: 'approve the plan' })

  expect(await heard).toBe('approve the plan')
})

test("a session hears inbox.changed only for its own inbox, and a client that is no session hears every reader's", async () => {
  const home = await servedHome()
  await sessionOn(home).start()
  const worker = '11111111-2222-4333-8444-555555555555'
  const socket = join(home, '.local/share/cmod/serve.sock')
  const app = connect(socket)
  const running = connect(socket)
  await running.client.request('$/registerSession', { session: worker, project: home, cwd: home, acceptsMail: true })
  const heardByApp: unknown[] = []
  const heardBySession: unknown[] = []
  let done = () => {}
  const both = new Promise<void>((resolve) => (done = resolve))
  const listen = ({ client, listeners }: ReturnType<typeof connect>, heard: unknown[]) =>
    listeners.listen(client, listeningOf('cmod/Board', 'on', 'Event', [], { type: 'inbox.changed' }), (event: unknown) => {
      heard.push((event as { readonly payload: { readonly reader: string } }).payload.reader)
      if (heardByApp.includes('person') && heardByApp.some((reader) => reader !== 'person') && heardBySession.length > 0) done()
    })
  await Promise.all([listen(app, heardByApp).ready, listen(running, heardBySession).ready])

  await app.client.request(methodName('cmod/Board', 'post'), [worker, 'dev', '@[person] the build is green'])
  await app.client.request(methodName('cmod/Board', 'post'), [{ account: 'person', by: 'press' }, 'dev', `@[person+${worker}] look`])
  await both

  expect(heardBySession).toEqual(heardByApp.filter((reader) => reader !== 'person'))
})

test('a provider program that dies leaves providers at once, and a call to it fails at once, naming it', async () => {
  const home = await servedHome()
  const program = await providing(home)
  await sessionOn(home).start()
  const [echo] = (await providers('demo/Echo')) as unknown as readonly Echo[]
  const { pid } = JSON.parse(readFileSync(join(home, '.local/share/cmod/instances/demo/echo-provider.json'), 'utf8')) as { readonly pid: number }

  process.kill(pid, 'SIGKILL')
  await program.child.exited
  const failed = await echo?.echo('ping').then(
    () => 'answered',
    (error: unknown) => (error as Error).message,
  )

  expect(echo?.mod).toBe('demo')
  expect(await providers('demo/Echo')).toEqual([])
  expect(failed).toBe("demo's echo-provider program does not run, so it answers no demo/Echo.")
})

test('a cmod run script calls the program that provides an interface through providers', async () => {
  const home = await servedHome()
  await writeFiles(home, { 'call.ts': "import { providers } from '@cmodjs/core/mod.js'\nconst [echo] = await providers('demo/Echo')\nconsole.log(JSON.stringify({ mod: echo.mod, program: echo.program, answer: await echo.echo('ping') }))\n" })
  await providing(home)

  const ran = await cmodWith(home, {}, 'run', 'call.ts')

  expect([ran.exitCode, ran.stderr]).toEqual([0, ''])
  expect(JSON.parse(ran.stdout)).toEqual({ mod: 'demo', program: 'echo-provider', answer: 'heard ping' })
})

test("a program from a 7.0.0 core, whose instance file names demo/Echo in provides, still answers a session's providers through cmod serve", async () => {
  const home = await servedHome()
  const socket = join(home, 'boat.sock')
  serve(socket, interfaceServer({ implementations: { 'demo/Echo': { echo: (text: string) => `boat heard ${text}` } } }))
  await writeFiles(home, { '.local/share/cmod/instances/boat/boat.json': JSON.stringify({ address: `unix:${socket}`, pid: process.pid, started: '', provides: ['demo/Echo'] }) })
  await sessionOn(home).start()

  const found = (await providers('demo/Echo')) as unknown as readonly Echo[]

  expect(found.map((each) => [each.mod, each.program])).toEqual([['boat', 'boat']])
  expect(await found[0]?.echo('ping')).toBe('boat heard ping')
})

test("a mod's isService program that only connect()s and provides demo/Echo later: provider('demo/Echo'), asked before the provide, resolves after it, and its call answers", async () => {
  const home = await servedHome()
  const { server, connected } = await serviceProviderOn(home)
  let isProvided = false

  const asked = server.provider('demo/Echo').then((echo) => ((isProvided = true), echo))
  const later = await connected
  const wasProvidedBeforeTold = isProvided
  later.provide()
  const echo = await asked

  expect(wasProvidedBeforeTold).toBe(false)
  expect([echo.mod, echo.program]).toEqual(['demo', 'later-provider'])
  expect(await echo.echo('ping')).toBe('demo heard ping')
})

test("provider('demo/Echo') of a mod's program ignores another mod's program on this computer that provides demo/Echo, and resolves with its own once it provides", async () => {
  const home = await servedHome()
  expect(await startCmod(home, 'program', 'boat', '--no-wait', '--', 'echo-provider').firstLine()).toBe('provided')
  const { server, connected } = await serviceProviderOn(home)
  let isProvided = false

  const asked = server.provider('demo/Echo').then((echo) => ((isProvided = true), echo))
  const later = await connected
  const wasProvidedBeforeTold = isProvided
  later.provide()
  const echo = await asked

  expect(wasProvidedBeforeTold).toBe(false)
  expect((await providers('demo/Echo')).map((each) => each.mod).toSorted()).toEqual(['boat', 'demo'])
  expect([echo.mod, echo.program]).toEqual(['demo', 'later-provider'])
  expect(await echo.echo('ping')).toBe('demo heard ping')
})

test("a mod's singleInstance program that only connect()s and provides is starting until its holder prints provided, then running with no address, so ready() names provider(name)", async () => {
  const home = await servedHome()
  const { server, connected } = await serviceProviderOn(home, { singleInstance: true })

  const readied = server.ready().catch((error: unknown) => (error as Error).message)
  const later = await connected
  const beforeProvide = server.state
  later.provide()
  const refusal = await readied

  expect(beforeProvide).toBe('starting')
  expect(server.state).toBe('running')
  expect(refusal).toBe('demo: the later-provider program printed no address, because it only provides interfaces. Reach them through provider(name).')
})

test("a holder that waits for its copy's first provide asks cmod serve again once it restarts, then writes the copy's record and prints provided", async () => {
  const home = await temporaryHome()
  const { connected } = await writeLaterProvider(home)
  const record = join(home, '.local/share/cmod/instances/demo/later-provider.json')
  const firstServe = startCmod(home, 'serve')
  await firstServe.firstLine()
  const holder = startCmod(home, 'program', 'demo', '--no-wait', '--', 'later-provider')
  const later = await connected

  firstServe.child.kill('SIGTERM')
  await firstServe.done
  await startCmod(home, 'serve').firstLine()
  later.provide()
  const line = await holder.firstLine()

  expect(line).toBe('provided')
  expect(JSON.parse(readFileSync(record, 'utf8'))).toEqual({ pid: later.pid, started: await startTime(later.pid) })
})

test("cmod program --service of a program that only connect()s and provides prints held without waiting on it, and the service's holder writes its instance record once it provides, with its pid and start time and no address", async () => {
  const home = await servedHome()
  const { connected } = await writeLaterProvider(home)
  const record = join(home, '.local/share/cmod/instances/demo/later-provider.json')
  const instanceChanged = await serveChanges(home).listen('cmod/Programs', { mod: 'demo', program: 'later-provider' })

  const held = await cmod(home, 'program', 'demo', '--service', '--', 'later-provider')
  const later = await connected
  const isRecordedBeforeProvide = existsSync(record)
  later.provide()
  while (!existsSync(record)) await instanceChanged()

  expect([held.exitCode, held.stdout, held.stderr, isRecordedBeforeProvide]).toEqual([0, 'held\n', '', false])
  expect(JSON.parse(readFileSync(record, 'utf8'))).toEqual({ pid: later.pid, started: await startTime(later.pid) })
})

test("a build of a linked checkout that changes the program of a service that only connect()s and provides stops its copy with SIGTERM, and the service starts the new build, which provides again", async () => {
  const home = await servedHome()
  const checkout = join(home, 'Developer', 'demo')
  const instances = join(home, '.local/share/cmod/instances/demo')
  const recorded = () => (existsSync(join(instances, 'linked-provider.json')) ? (JSON.parse(readFileSync(join(instances, 'linked-provider.json'), 'utf8')) as ProgramInstance) : undefined)
  const buildOf = (source: string) => `#!/bin/sh\nexec "${process.execPath}" "$HOME/${source}"\n`
  await writeServicePrograms(home, {})
  await writeFiles(home, { 'first.ts': loggedProvider('first'), 'second.ts': loggedProvider('second'), 'provider-build': buildOf('first.ts') })
  await writeFiles(checkout, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0' }),
    'cli/package.json': JSON.stringify({ name: 'linked-provider', cmod: { build: `mkdir -p dist && cp "$HOME/provider-build" dist/linked-provider-${process.platform}-${process.arch}`, output: 'dist' } }),
  })
  expect((await cmod(home, 'link', checkout)).exitCode).toBe(0)
  const instanceChanged = await serveChanges(home).listen('cmod/Programs', { mod: 'demo', program: 'linked-provider' })
  expect(await cmod(home, 'program', 'demo', '--service', '--', 'linked-provider')).toMatchObject({ exitCode: 0, stdout: 'held\n' })
  while (recorded() === undefined) await instanceChanged()
  const first = recorded()?.pid

  await writeFiles(home, { 'provider-build': buildOf('second.ts') })
  expect((await cmod(home, 'link', checkout)).exitCode).toBe(0)
  while (recorded() === undefined || recorded()?.pid === first) await instanceChanged()
  const next = recorded()?.pid as number
  await sessionOn(home).start()
  const [echo] = (await providers('demo/Echo')) as unknown as readonly Echo[]

  expect(providerLog(home)).toEqual([`start ${first}`, `stop ${first}`, `start ${next}`])
  expect(recorded()).toEqual({ pid: next, started: await startTime(next) })
  expect(await echo?.echo('ping')).toBe('second ping')
})

test("cmod program --service of a program that prints its address and provides nothing prints held, and the service's holder writes an instance file that holds its address, pid, and start time and nothing else", async () => {
  const home = await servedHome()
  await writeServicePrograms(home, { 'address-server': '#!/bin/sh\necho "unix:$HOME/$$.sock"\nexec sleep 600\n' })
  const record = join(home, '.local/share/cmod/instances/demo/address-server.json')
  const instanceChanged = await serveChanges(home).listen('cmod/Programs', { mod: 'demo', program: 'address-server' })

  const held = await cmod(home, 'program', 'demo', '--service', '--', 'address-server')
  while (!existsSync(record)) await instanceChanged()
  const instance = JSON.parse(readFileSync(record, 'utf8')) as ProgramInstance

  expect([held.exitCode, held.stdout]).toEqual([0, 'held\n'])
  expect(instance).toEqual({ address: `unix:${home}/${instance.pid}.sock`, pid: instance.pid, started: await startTime(instance.pid) })
})

test('connect() outside a program cmod program started fails, naming CMOD_MOD', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'connect.ts': `import { connect } from '${coreSource}/rpc.ts'\nawait connect()\n` })

  const ran = spawned([process.execPath, join(home, 'connect.ts')], { cwd: home, env: { ...environment(home), CMOD_MOD: '' }, stdout: 'pipe', stderr: 'pipe' })
  const [exitCode, stderr] = await Promise.all([ran.exited, new Response(ran.stderr).text()])

  expect(exitCode).toBe(1)
  expect(stderr).toContain('connect() names its mod by CMOD_MOD, which cmod program sets for every program it starts, and CMOD_MOD is not set. Start this program from a program job with singleInstance or isService.')
})
