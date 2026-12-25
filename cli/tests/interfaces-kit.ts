import { expect } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { chmod } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { program, type Program } from '@cmodjs/core/src/jobs/program.js'
import { defineMod } from '@cmodjs/core/src/mod.js'
import { DeviceId } from '@cmodjs/core/src/ids.js'
import { interfaceListeners, interfaceServer, type InterfaceListeners } from '@cmodjs/core/src/runtime/interfaces.js'
import { connectRpc, rpcRoutes, type RpcClient } from '@cmodjs/core/src/runtime/rpc.js'
import { testMod } from '@cmodjs/core/src/testing.js'
import { claudeCodeOf } from '@cmodjs/core/src/testing/claude-code.js'
import { calledAnswer } from '@cmodjs/core/src/testing/fake-claude.js'
import { retriesAtOnce } from '@cmodjs/core/src/testing/fake-serve.js'
import { answered } from '../src/serve.js'
import { cmod, cmodExecutable, startCmod, startCmodWith, serveChanges, temporaryHome, writeFiles } from './cmod.js'

export const stops: (() => Promise<unknown>)[] = []

export function serve(socket: string, server: ReturnType<typeof interfaceServer>, onClose: () => void = () => undefined) {
  const routes = rpcRoutes({
    handle: (connection) => server.handler(connection),
    onClose: (connection) => {
      server.closed(connection)
      onClose()
    },
    now: () => Date.now(),
  })
  const http = Bun.serve({ unix: socket, fetch: (request) => answered(routes, request) ?? new Response('', { status: 404 }) })
  stops.push(async () => {
    routes.close()
    await http.stop(true)
  })
  return routes
}

export function connect(socket: string, onConnect?: (client: RpcClient, listeners: InterfaceListeners) => unknown) {
  const listeners = interfaceListeners({ report: (error) => console.error(error) })
  const client = connectRpc({
    call: async (path, init) => {
      const answer = await fetch(`http://localhost${path}`, { method: init.method, ...(init.body === undefined ? {} : { body: init.body, headers: { 'content-type': 'application/json' } }), unix: socket } as RequestInit)
      return { status: answer.status, text: await answer.text() }
    },
    handle: async (method, params, signal) => {
      const answered = await listeners.handler(method, params, signal)
      if (answered === undefined) throw new Error(`no ${method}`)
      return answered.result
    },
    onConnect: (connected) => onConnect?.(connected, listeners),
    clock: retriesAtOnce,
  })
  stops.push(() => client.close())
  return { client, listeners }
}

export function folder() {
  const made = mkdtempSync(join(tmpdir(), 'cmod-rpc-'))
  stops.push(async () => rmSync(made, { recursive: true, force: true }))
  return join(made, 'serve.sock')
}

export const platformServer = () => interfaceServer({ implementations: { 'demo/Platform': { ping: () => null } } })

declare module 'claude-code' {
  interface CmodInterfaces {
    'demo/Echo': { methods: { echo(text: string): string; change(text: string): void }; events: { Change: { readonly text: string } } }
    'demo/DeviceList': { methods: { forget(id: string): void; remember(): void } }
    'demo/Rules': { methods: { check(tool: string): unknown[] }; events: { Check: { readonly tool: string } } }
  }
}

export type Echo = { readonly mod: string; readonly program?: string; readonly device: { readonly id: string; readonly name: string }; echo(text: string): Promise<string>; change(text: string): Promise<void>; onChange(listener: (change: { readonly text: string }) => void): unknown }

export type Rules = { readonly mod: string; check(tool: string): Promise<unknown[]>; beforeCheck(listener: (check: { readonly tool: string }) => unknown): unknown }

export const coreSource = join(import.meta.dir, '..', '..', 'core', 'src')

export const echoProgram = (heard: string) => `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
const echo = provide('demo/Echo', {
  echo: (text) => \`${heard} \${text}\`,
  change: (text) => echo.tell('Change', { text }),
})
`

export const rulesProgram = `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
const rules = provide('demo/Rules', { check: (tool) => rules.ask('Check', { tool }) })
`

export async function servedHome() {
  const home = await temporaryHome()
  await writeFiles(home, { 'echo.ts': echoProgram('heard'), 'bin/echo-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/echo.ts"\n` })
  await startCmod(home, 'serve').firstLine()
  return home
}

export async function providing(home: string) {
  const program = startCmod(home, 'program', 'demo', '--no-wait', '--', 'echo-provider')
  return { ...program, line: await program.firstLine() }
}

export function sessionOn(home: string) {
  const socket = join(home, '.local/share/cmod/serve.sock')
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  tested.fakes.http.fetch = async (url, init = {}) => {
    const answer = await fetch(url, { method: init.method ?? 'GET', ...(typeof init.body === 'string' ? { body: init.body } : {}), ...(init.headers === undefined ? {} : { headers: init.headers }), ...(init.socketPath === undefined ? {} : { unix: socket }) })
    return { status: answer.status, ok: answer.ok, headers: {}, text: await answer.text() }
  }
  return tested
}

export const ticketsProgram = `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
const tickets = provide('cmod/Board', {
  post: async (as, channel, input) => {
    const message = { id: 'tickets:1', channel, text: input.text }
    tickets.tell('Event', { cursor: '', type: 'message.posted', createdAt: 0, payload: { id: message.id, channel }, message })
    return message
  },
})
`

export const providesOnceTold = `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
await Bun.connect({
  unix: \`\${process.env.HOME}/told.sock\`,
  socket: {
    open: (socket) => void socket.write(String(process.pid)),
    data: () => void provide('demo/Echo', { echo: (text) => \`\${process.env.CMOD_MOD} heard \${text}\` }),
  },
})
`

export type LaterProvider = { readonly pid: number; provide(): void }

export async function writeServicePrograms(home: string, programs: Readonly<Record<string, string>>) {
  const folder = join(home, '.local/share/cmod/programs')
  await writeFiles(folder, { cmod: cmodExecutable, ...programs })
  for (const name of ['cmod', ...Object.keys(programs)]) await chmod(join(folder, name), 0o755)
}

export async function writeLaterProvider(home: string): Promise<{ readonly connected: Promise<LaterProvider> }> {
  const connected = Promise.withResolvers<LaterProvider>()
  const told = Bun.listen({ unix: join(home, 'told.sock'), socket: { data: (socket, pid) => connected.resolve({ pid: Number(pid.toString()), provide: () => void socket.write('provide') }) } })
  stops.push(async () => told.stop(true))
  await writeFiles(home, { 'later.ts': providesOnceTold })
  await writeServicePrograms(home, { 'later-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/later.ts"\n` })
  return { connected: connected.promise }
}

export async function serviceProviderOn(home: string, elected: { readonly isService: true } | { readonly singleInstance: true } = { isService: true }) {
  const { connected } = await writeLaterProvider(home)
  const plugin = sessionOn(home)
  await plugin.start()
  let server: Program | undefined
  const demo = testMod(defineMod({ name: 'demo', setup: (mod) => void (server = mod.use(program({ command: ['later-provider'], ...elected }))) }))
  demo.fakes.cmod.call = async (call) => calledAnswer('demo', await claudeCodeOf(plugin).fire('cmod.call', { ...call, caller: 'demo' } as never, { deny: `${call.to} is not installed.` }))
  let isOver = false
  stops.push(async () => {
    isOver = true
  })
  demo.fakes.process.spawn = (request) => {
    const started = isOver ? undefined : startCmod(home, ...request.argv.slice(1))
    const ended = started === undefined ? new Promise<never>(() => undefined) : started.done.then(({ exitCode }) => ({ code: exitCode, signal: null }))
    return Object.assign(
      (async function* () {
        if (started !== undefined) yield { stream: 'stdout' as const, text: `${await started.firstLine()}\n` }
        return await ended
      })(),
      { result: ended },
    )
  }
  await demo.start()
  return { server: server as Program, connected }
}

export const loggedProvider = (heard: string) => `import { appendFileSync } from 'node:fs'
import { connect } from '${coreSource}/rpc.ts'
import { provide, providers } from '${coreSource}/mod.ts'
const log = \`\${process.env.HOME}/provider-log\`
process.on('SIGTERM', () => {
  appendFileSync(log, \`stop \${process.pid}\\n\`)
  process.exit(0)
})
await connect()
appendFileSync(log, \`start \${process.pid}\\n\`)
provide('demo/Echo', { echo: (text) => \`${heard} \${text}\` })
await providers('demo/Echo')
`

export function providerLog(home: string): string[] {
  return existsSync(join(home, 'provider-log')) ? readFileSync(join(home, 'provider-log'), 'utf8').trim().split('\n') : []
}

export const devicesProgram = `import { connect } from '${coreSource}/rpc.ts'
import { provide, providers } from '${coreSource}/mod.ts'
await connect()
let listed = JSON.parse(await Bun.file(\`\${process.env.HOME}/devices.json\`).text())
const devices = provide('cmod/Devices', { devices: () => listed })
provide('demo/DeviceList', {
  forget: async (id) => {
    listed = listed.filter((device) => device.id !== id)
    devices.tell('Change', { device: id })
    await providers('demo/Echo')
  },
  remember: async () => {
    listed = JSON.parse(await Bun.file(\`\${process.env.HOME}/devices.json\`).text())
    devices.tell('Change', {})
  },
})
`

export const devboxClaude = `#!/bin/sh
case "$1" in
  --bg) printf '%s\\n' "$@" > "$HOME/bg-args"; echo 'backgrounded · task0001' ;;
  agents) echo '[{"id":"task0001","sessionId":"task-on-devbox","status":"running"}]' ;;
  *) exit 1 ;;
esac
`

export type DeviceHome = { readonly home: string; readonly device: { readonly id: DeviceId; readonly name: string }; readonly address: string; readonly serving: ReturnType<typeof startCmod> }

export async function deviceHome(name: string, platform: string, files: (home: string) => Record<string, string> = () => ({}), env: Record<string, string> = {}): Promise<DeviceHome> {
  const home = await temporaryHome()
  await writeFiles(home, {
    'bin/uname': `#!/bin/sh\nif [ "$1" = -snm ]; then echo 'Darwin ${name} arm64'; else exec /usr/bin/uname "$@"; fi\n`,
    'bin/ioreg': `#!/bin/sh\necho '"IOPlatformUUID" = "${platform}"'\n`,
    'bin/scutil': `#!/bin/sh\necho ${name}\n`,
    'echo.ts': echoProgram(`${name} heard`),
    'bin/echo-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/echo.ts"\n`,
    'devices.ts': devicesProgram,
    'bin/devices-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/devices.ts"\n`,
    ...files(home),
  })
  const serving = startCmodWith(home, env, 'serve')
  await serving.firstLine()
  const { id } = JSON.parse((await cmod(home, 'device', '--json')).stdout) as { readonly id: string }
  return { home, device: { id: DeviceId.parse(id), name }, address: join(home, '.local/share/cmod/serve.sock'), serving }
}

export async function startProgram(home: string, program: string) {
  expect(await startCmod(home, 'program', 'demo', '--no-wait', '--', program).firstLine()).toBe('provided')
}

export async function listsDevices(on: DeviceHome, ...devices: readonly DeviceHome[]) {
  const nextChange = await serveChanges(on.home).listen('cmod/Providers', { interface: 'cmod/Sessions' })
  await writeFiles(on.home, { 'devices.json': JSON.stringify(devices.map(({ device, address }) => ({ ...device, address }))) })
  await startProgram(on.home, 'devices-provider')
  const unreached = new Set<string>(devices.map(({ device }) => device.id))
  while (unreached.size > 0) unreached.delete(((await nextChange()) as { readonly device: { readonly id: string } }).device.id)
}

export const transcript = (session: string, folder: string) =>
  [
    { type: 'user', uuid: `${session}-u`, sessionId: session, timestamp: '2026-11-20T10:00:00.000Z', cwd: folder, message: { role: 'user', content: 'Upgrade the dependencies' } },
    { type: 'assistant', uuid: `${session}-a`, sessionId: session, timestamp: '2026-11-20T10:00:02.000Z', cwd: folder, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Upgraded.' }] } },
  ]
    .map((row) => `${JSON.stringify(row)}\n`)
    .join('')

export const elsewhereProgram = (home: string) => `import { existsSync, writeFileSync } from 'node:fs'
import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
const asked = '${home}/elsewhere-asked'
provide('cmod/Sessions', {
  sessions: () => {
    if (existsSync(asked)) return [{ id: 'devbox-elsewhere', title: 'Elsewhere', project: '/work/app', model: '', cwd: '/work/app', isRunning: false, startedAt: '', lastAt: '' }]
    writeFileSync(asked, '')
    return new Promise(() => undefined)
  },
})
`

export const endedOn = (home: string, session = 'devbox-1') => ({ 'bin/claude': devboxClaude, 'work/app/.keep': '', [`.claude/projects/${join(home, 'work/app').replace(/[^A-Za-z0-9]/g, '-')}/${session}.jsonl`]: transcript(session, join(home, 'work/app')) })

export const ownerProgram = `import { appendFileSync } from 'node:fs'
  import { connect, NotHeld } from '${coreSource}/rpc.ts'
  import { provide } from '${coreSource}/mod.ts'
  await connect()
  provide('cmod/Sessions', {
    sessions: () => [],
    session: (session) => {
      if (session !== 'devbox-1') throw new NotHeld(session)
      return { id: session, title: session, project: '/work/app', model: '', cwd: '/work/app', isRunning: false, startedAt: '', lastAt: '' }
    },
    send: (session, message) => void appendFileSync(\`\${process.env.HOME}/owner-sent\`, \`\${JSON.stringify([session, message.text])}\\n\`),
  })
  `

export const starterProgram = `import { appendFileSync } from 'node:fs'
  import { connect } from '${coreSource}/rpc.ts'
  import { provide } from '${coreSource}/mod.ts'
  await connect()
  provide('cmod/Sessions', {
    sessions: () => [],
    startTask: (session, task) => (appendFileSync(\`\${process.env.HOME}/starter-started\`, \`\${task.title}\\n\`), { id: 'started-by-another-provider', title: task.title, openedBy: '', openedAt: '', isBackground: true }),
  })
  `

export const listedSession = (id: string) => ({ id, title: id, project: '/work/app', model: 'claude-opus-5-5', cwd: '/work/app', isRunning: true, startedAt: '2026-11-20T10:00:00.000Z', lastAt: '2026-11-20T10:00:02.000Z' })

export const offlineProgram = `import { connect, NotHeld } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Sessions', {
  sessions: () => [],
  usage: (session) => {
    if (session === 's1') throw new NotHeld(session)
    throw new Error(\`offline cannot reach \${session}\`)
  },
})
`

export const devboxProgram = `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'

await connect()
provide('cmod/Sessions', {
  sessions: () => ${JSON.stringify([listedSession('s1'), listedSession('s2')])},
  usage: (session) => ({ model: \`devbox \${session}\`, contextWindow: { size: 200000 }, rateLimits: [] }),
})
`

export async function sessionsProvidersOn(home: string) {
  await writeFiles(home, {
    'offline.ts': offlineProgram,
    'bin/offline-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/offline.ts"\n`,
    'devbox.ts': devboxProgram,
    'bin/devbox-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/devbox.ts"\n`,
  })
  expect(await startCmod(home, 'program', 'offline', '--no-wait', '--', 'offline-provider').firstLine()).toBe('provided')
  expect(await startCmod(home, 'program', 'devbox', '--no-wait', '--', 'devbox-provider').firstLine()).toBe('provided')
  await sessionOn(home).start()
}

export async function stopAll(): Promise<void> {
  for (const stop of stops.splice(0).reverse()) await stop()
}
