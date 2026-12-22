import { createHash } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isObject } from '@cmodjs/core/src/records.js'
import type { SessionTerminals } from '@cmodjs/core/src/runtime/interfaces.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { capture, parentPids, sessionEnvironment } from './process.js'
import { stepNotes, timedStep } from './worklog.js'
import { home, ifMissing, readJson, readText, writeAtomically } from './files.js'
import { storePath, takeLock } from './store.js'

const writtenWhileRunning: readonly string[] = ['gpui-kit.d.ts', 'jsconfig.json', '.drawn']

type Placed = Record<string, Record<string, string>>

export async function removeHerdrMod(): Promise<void> {
  await withPlaced(async (placed) => {
    for (const [folder, files] of Object.entries(placed)) {
      for (const [name, hash] of Object.entries(files)) {
        const found = await readText(join(folder, name))
        if (found !== undefined && hashOf(found) === hash) await rm(join(folder, name))
      }
      const left = await readdir(folder).catch(ifMissing([]))
      if (left.every((name) => writtenWhileRunning.includes(name))) await rm(folder, { recursive: true, force: true })
      delete placed[folder]
    }
  })
}

const herdrCallMs = 10_000

const namedKeys: Readonly<Record<string, string>> = { '\r': 'enter', '\n': 'enter', '\t': 'tab', '\x1b': 'esc', '\x7f': 'backspace', ' ': 'space', '\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left' }

export function keyNamesOf(typed: string): string[] {
  const keys: string[] = []
  for (let at = 0; at < typed.length; ) {
    const arrow = typed.slice(at, at + 3)
    const key = namedKeys[arrow] !== undefined && arrow.length === 3 ? arrow : String.fromCodePoint(typed.codePointAt(at) ?? 0)
    at += key.length
    keys.push(namedKeys[key] ?? (key < ' ' ? `ctrl+${String.fromCharCode(key.charCodeAt(0) + 96)}` : key === key.toLowerCase() ? key : `shift+${key.toLowerCase()}`))
  }
  return keys
}

type CoreTerminal = { readonly address: string; readonly argv?: readonly string[]; readonly pid?: number | null; readonly foreground?: { readonly pid?: number | null } | null; readonly parent?: string | null; readonly labels?: Readonly<Record<string, string>> }

function installed(program: string): string | undefined {
  return Bun.which(program, { PATH: `${process.env['PATH'] ?? ''}:${join(home(), '.local', 'bin')}` }) ?? undefined
}

class HerdrCoreError extends Error {
  readonly kind: string | undefined

  constructor(message: string, kind: string | undefined) {
    super(message)
    this.kind = kind
  }
}

const herdrCalls = new Set<{ kill(): void }>()

process.once('exit', () => {
  for (const child of herdrCalls) child.kill()
})

async function herdrCore<Result>(method: string, params: Readonly<Record<string, unknown>>): Promise<Result> {
  const hc = installed('hc')
  if (hc === undefined) throw new Error('herdr-core is not installed on this computer.')
  const child = Bun.spawn([hc, 'connect'], { stdin: Buffer.from(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })}\n`), stdout: 'pipe', stderr: 'pipe' })
  herdrCalls.add(child)
  const timer = setTimeout(() => child.kill(), herdrCallMs)
  const note = stepNotes.getStore()
  const startedAt = performance.now()
  try {
    const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    note?.(`hc ${method}`, performance.now() - startedAt, `${Buffer.byteLength(stdout)} bytes`)
    const line = stdout.split('\n').find((each) => each.includes('"id":1'))
    if (line === undefined) throw new Error(`herdr-core did not answer ${method}${child.signalCode === null ? `: ${(stderr || stdout).trim()}` : ` within ${herdrCallMs / 1000} s`}.`)
    const answer = JSON.parse(line) as { readonly result?: Result; readonly error?: { readonly message: string; readonly data?: { readonly kind?: string } } }
    if (answer.error !== undefined) throw new HerdrCoreError(`herdr-core's ${method}: ${answer.error.message}`, answer.error.data?.kind)
    return answer.result as Result
  } finally {
    clearTimeout(timer)
    herdrCalls.delete(child)
  }
}

export function hasHerdrCore(): boolean {
  return installed('hc') !== undefined
}

export async function terminalOfPid(pid: number | undefined): Promise<string | undefined> {
  return pid === undefined ? undefined : (await terminalsOfPids([pid])).get(pid)
}

function isSupervised(terminal: CoreTerminal): boolean {
  const at = terminal.argv?.indexOf('sessions') ?? -1
  return at >= 0 && terminal.argv?.[at + 1] === 'run'
}

const supervisedSession = (terminal: CoreTerminal): string | undefined => (isSupervised(terminal) ? terminal.argv?.[terminal.argv.indexOf('sessions') + 2] : undefined)

export async function pidOfTerminal(address: string): Promise<number | undefined> {
  if (installed('hc') === undefined) return undefined
  const found = (await herdrCore<{ readonly terminals: readonly CoreTerminal[] }>('terminal.list', {})).terminals.find((terminal) => terminal.address === address)
  return typeof found?.pid === 'number' && !isSupervised(found) ? found.pid : undefined
}

export async function parentTerminalPids(pid: number): Promise<readonly number[]> {
  if (installed('hc') === undefined) return []
  const { terminals } = await herdrCore<{ readonly terminals: readonly CoreTerminal[] }>('terminal.list', {})
  const parent = terminals.find((terminal) => !terminal.address.includes('/') && (terminal.pid === pid || terminal.foreground?.pid === pid))?.parent
  const found = parent === undefined || parent === null ? undefined : terminals.find((terminal) => terminal.address === parent)
  return [found?.foreground?.pid, found?.pid].flatMap((each) => (typeof each === 'number' ? [each] : []))
}

async function coreTerminalsOfPids(pids: readonly number[]): Promise<ReadonlyMap<number, CoreTerminal>> {
  if (pids.length === 0 || installed('hc') === undefined) return new Map()
  const { terminals } = await herdrCore<{ readonly terminals: readonly CoreTerminal[] }>('terminal.list', {})
  const parents = terminals.some(isSupervised) ? await parentPids() : new Map<number, number>()
  return new Map(pids.flatMap((pid) => {
    const found = terminals.find((terminal) => !terminal.address.includes('/') && [terminal.pid, terminal.foreground?.pid].some((each) => each === pid || (isSupervised(terminal) && each === parents.get(pid))))
    return found === undefined ? [] : [[pid, found] as const]
  }))
}

export async function labelsOfPid(pid: number): Promise<Readonly<Record<string, string>> | undefined> {
  const found = (await coreTerminalsOfPids([pid])).get(pid)
  return found === undefined ? undefined : (found.labels ?? {})
}

export async function terminalsOfPids(pids: readonly number[]): Promise<ReadonlyMap<number, string>> {
  return new Map([...(await coreTerminalsOfPids(pids))].map(([pid, terminal]) => [pid, terminal.address]))
}

export async function stopTerminal(pid: number, isRelease: boolean): Promise<boolean> {
  const terminal = (await coreTerminalsOfPids([pid])).get(pid)
  if (terminal === undefined || isRelease) return false
  await killTerminal(terminal.address)
  return true
}

export async function killTerminal(terminal: string): Promise<void> {
  await herdrCore('terminal.kill', { terminal }).catch((error: unknown) => {
    if (!(error instanceof HerdrCoreError && error.kind === 'not_found')) throw error
  })
}

export async function screenOfTerminal(terminal: string): Promise<string> {
  return (await herdrCore<{ readonly text: string }>('terminal.read', { terminal })).text
}

const outputLines = 20

export async function outputOfTerminal(terminal: string): Promise<string> {
  return (await screenOfTerminal(terminal)).split('\n').map((line) => line.trimEnd()).filter((line) => line !== '').slice(-outputLines).join('\n')
}

async function terminalOf(session: string, pidOf: (session: string) => number | undefined): Promise<string> {
  const found = await terminalOfPid(pidOf(session))
  if (found === undefined) throw new RpcError(rpcCodes.notHeld, `No session ${session} runs in a herdr-core terminal on this computer.`)
  return found
}

export const sessionLabel = 'cmod.session'

export async function runInTerminal(argv: readonly string[], cwd: string, parent: string | undefined, session: string): Promise<string> {
  const hc = installed('hc')
  if (hc === undefined) throw new Error('herdr-core is not installed on this computer, so cmod has no terminal to run Claude Code in.')
  const placed = parent === undefined ? ['--no-parent'] : ['--parent', parent, '--no-notify', '--outlive-parent']
  const { exitCode, stdout, stderr } = await timedStep('hc run', () => capture([hc, 'run', '--bg', '--json', ...placed, '--label', `${sessionLabel}=${session}`, '--cwd', cwd, '--', ...argv], { env: sessionEnvironment() }))
  const started: unknown = exitCode === 0 ? JSON.parse(stdout) : undefined
  if (!isObject(started) || typeof started['address'] !== 'string') throw new Error(`hc run exited ${exitCode}: ${(stderr || stdout).trim()}`)
  return started['address']
}

export async function attachTerminal(target: string): Promise<number> {
  const hc = installed('hc')
  if (hc === undefined) throw new Error('herdr-core is not installed on this computer, so there is no terminal to attach to.')
  const attached = Bun.spawn([hc, 'attach', target], { stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' })
  return attached.exited
}

export async function labelTerminal(terminal: string, labels: Readonly<Record<string, string>>): Promise<void> {
  const hc = installed('hc')
  if (hc === undefined) return
  const { exitCode, stderr } = await capture([hc, 'label', terminal, ...Object.entries(labels).map(([key, value]) => `${key}=${value}`)])
  if (exitCode !== 0) throw new Error(`hc label ${terminal} exited ${exitCode}: ${stderr.trim()}`)
}

export async function labelRunners(): Promise<void> {
  if (installed('hc') === undefined) return
  const { terminals } = await herdrCore<{ readonly terminals: readonly CoreTerminal[] }>('terminal.list', {})
  await Promise.all(
    terminals.map((terminal) => {
      const session = supervisedSession(terminal)
      return session !== undefined && session !== '--' && terminal.labels?.[sessionLabel] === undefined ? labelTerminal(terminal.address, { [sessionLabel]: session }) : undefined
    }),
  )
}

export async function terminalIsLive(target: string): Promise<boolean> {
  const hc = installed('hc')
  if (hc === undefined) return false
  const { exitCode, stdout } = await capture([hc, 'get', '--json', target])
  if (exitCode !== 0) return false
  const found: unknown = JSON.parse(stdout)
  return isObject(found) && found['state'] === 'live'
}

export type TerminalExit = { readonly code?: number; readonly isClosedByPerson?: true }

export async function exitOfTerminal(terminal: string): Promise<TerminalExit | 'live'> {
  const hc = installed('hc')
  if (hc === undefined) return {}
  const { exitCode, stdout, stderr } = await capture([hc, 'get', '--json', terminal])
  if (exitCode !== 0 && (stdout + stderr).includes('"not_found"')) return {}
  const found: unknown = exitCode === 0 ? JSON.parse(stdout) : undefined
  if (!isObject(found)) throw new Error(`hc get ${terminal} exited ${exitCode}: ${(stderr || stdout).trim()}`)
  if (found['state'] === 'live') return 'live'
  if (found['reason'] === 'killed') return { isClosedByPerson: true }
  if (typeof found['exit_code'] === 'number') return { code: found['exit_code'] }
  return typeof found['signal'] === 'number' ? { code: signalExitBase + found['signal'] } : {}
}

const signalExitBase = 128

export async function removeTerminal(terminal: string): Promise<void> {
  const hc = installed('hc')
  if (hc === undefined) return
  const { exitCode, stdout, stderr } = await capture([hc, 'rm', terminal])
  if (exitCode !== 0 && !(stdout + stderr).includes('"not_found"')) throw new Error(`hc rm ${terminal} exited ${exitCode}: ${(stderr || stdout).trim()}`)
}

export async function killPanes(session: string): Promise<void> {
  if (installed('hc') === undefined) return
  const { terminals } = await herdrCore<{ readonly terminals: readonly CoreTerminal[] }>('terminal.list', {})
  await Promise.all(terminals.filter((terminal) => supervisedSession(terminal) === session).map((terminal) => killTerminal(terminal.address)))
}

export type HerdrMachine = { readonly name: string; readonly host: string }

export async function herdrMachines(): Promise<readonly HerdrMachine[]> {
  const hc = installed('hc')
  if (hc === undefined) return []
  const { exitCode, stdout } = await capture([hc, 'machine', 'ls', '--json'])
  const listed: unknown = exitCode === 0 ? JSON.parse(stdout) : undefined
  return isObject(listed) && Array.isArray(listed['machines']) ? listed['machines'].flatMap((machine: unknown) => (isObject(machine) && typeof machine['name'] === 'string' ? [{ name: machine['name'], host: typeof machine['host'] === 'string' ? machine['host'] : machine['name'] }] : [])) : []
}

export function machineOfDevice(machines: readonly HerdrMachine[], device: string): string | undefined {
  const wanted = device.toLowerCase()
  return (machines.find((machine) => machine.name.toLowerCase() === wanted) ?? machines.find((machine) => machine.host.toLowerCase() === wanted))?.name
}

async function herdrApp(...args: string[]): Promise<string> {
  const app = installed('herdr-app')
  if (app === undefined) throw new Error('The Herdr app is not installed on this computer, so no Herdr window shows the session.')
  const { exitCode, stdout, stderr } = await capture([app, ...args])
  if (exitCode !== 0) throw new Error(`herdr-app ${args.join(' ')} exited ${exitCode}: ${(stderr || stdout).trim()}`)
  return stdout
}

export type TerminalWord = { readonly state: string; readonly msg?: string; readonly at: number }

const eventsRestartMs = 1000

export function watchTerminals({ onWord, onFinished }: { readonly onWord: (session: string, word: TerminalWord | undefined) => void; readonly onFinished: () => void }, report: (error: unknown) => void): { close(): void } {
  const hc = installed('hc')
  if (hc === undefined) return { close: () => undefined }
  const sessions = new Map<string, string | undefined>()
  const state = { isClosed: false }
  let child: { kill(): void } | undefined
  const wordOf = (data: unknown): TerminalWord | undefined => {
    if (!isObject(data) || !isObject(data['status']) || typeof data['status']['state'] !== 'string' || typeof data['status_ms'] !== 'number') return undefined
    return { state: data['status']['state'], at: data['status_ms'], ...(typeof data['status']['msg'] === 'string' ? { msg: data['status']['msg'] } : {}) }
  }
  const sessionOf = async (address: string): Promise<string | undefined> => {
    if (sessions.has(address)) return sessions.get(address)
    const { exitCode, stdout } = await capture([hc, 'get', '--json', address])
    const found: unknown = exitCode === 0 ? JSON.parse(stdout) : undefined
    const labels = isObject(found) && isObject(found['labels']) ? found['labels'] : {}
    const session = typeof labels[sessionLabel] === 'string' ? labels[sessionLabel] : undefined
    if (session !== undefined) sessions.set(address, session)
    return session
  }
  const heard = async (line: string) => {
    const message: unknown = JSON.parse(line)
    if (!isObject(message)) return
    if (Array.isArray(message['terminals'])) {
      for (const terminal of message['terminals']) {
        const labels = isObject(terminal) && isObject(terminal['labels']) ? terminal['labels'] : {}
        if (!isObject(terminal) || typeof terminal['address'] !== 'string' || typeof labels[sessionLabel] !== 'string') continue
        sessions.set(terminal['address'], labels[sessionLabel])
        const word = wordOf(terminal)
        if (word !== undefined) onWord(labels[sessionLabel], word)
      }
      return
    }
    const params = message['params']
    if (message['method'] === 'event' && isObject(params) && params['type'] === 'finished') return onFinished()
    if (message['method'] !== 'event' || !isObject(params) || params['type'] !== 'status' || typeof params['terminal'] !== 'string') return
    const session = await sessionOf(params['terminal'])
    if (session !== undefined) onWord(session, wordOf(params['data']))
  }
  const run = async () => {
    const started = Bun.spawn([hc, 'events', '--json'], { stdout: 'pipe', stderr: 'ignore' })
    child = started
    herdrCalls.add(started)
    const lines = new Response(started.stdout).body?.pipeThrough(new TextDecoderStream()).getReader()
    let held = ''
    for (let chunk = await lines?.read(); chunk !== undefined && !chunk.done; chunk = await lines?.read()) {
      const parts = (held + chunk.value).split('\n')
      held = parts.pop() ?? ''
      for (const line of parts) if (line !== '') await heard(line).catch(report)
    }
    herdrCalls.delete(started)
  }
  void (async () => {
    while (!state.isClosed) {
      await run().catch(report)
      await new Promise((resolve) => setTimeout(resolve, eventsRestartMs))
    }
  })()
  return {
    close() {
      state.isClosed = true
      child?.kill()
    },
  }
}

export const pressTerminal = async (terminal: string, keys: string): Promise<void> => void (await herdrCore('terminal.keys', { terminal, keys: keyNamesOf(keys) }))

export const herdrTerminals = (pidOf: (session: string) => number | undefined): SessionTerminals => ({
  screen: async (session) => screenOfTerminal(await terminalOf(session, pidOf)),
  press: async (session, keys) => void (await herdrCore('terminal.keys', { terminal: await terminalOf(session, pidOf), keys: keyNamesOf(keys) })),
  async show(session, place) {
    const terminal = await terminalOf(session, pidOf)
    const say = (command: string, args: Readonly<Record<string, unknown>>) => herdrApp('do', command, JSON.stringify(args))
    const shown = JSON.parse(await herdrApp('ls')) as { readonly spaces: readonly { readonly tabs: readonly { readonly terminals: readonly { readonly terminal: string; readonly pane: string | null }[] }[] }[] }
    const pane = shown.spaces.flatMap(({ tabs }) => tabs).flatMap(({ terminals }) => terminals).find((each) => each.terminal === terminal)?.pane ?? null
    if (place === 'peek') return void (await say('terminal.peek', { terminal }))
    if (place === 'hide') return void (pane === null ? undefined : await say('terminal.park', { terminal }))
    if (pane === null) return void (await say('terminal.keep', { terminal, place: place === 'focus' ? 'tab' : place }))
    await say('agent.focus', { terminal })
  },
})

function hashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

async function withPlaced(change: (placed: Placed) => Promise<void>): Promise<void> {
  const lock = await takeLock(storePath('herdr.lock'))
  try {
    const parsed = await readJson(storePath('herdr.json'))
    const placed: Placed = isObject(parsed) ? (parsed as Placed) : {}
    const before = JSON.stringify(placed)
    try {
      await change(placed)
    } finally {
      if (JSON.stringify(placed) !== before) await writeAtomically(storePath('herdr.json'), `${JSON.stringify(placed)}\n`)
    }
  } finally {
    await lock[Symbol.asyncDispose]()
  }
}
