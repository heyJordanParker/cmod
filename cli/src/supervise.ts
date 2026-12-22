import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { storeFolder } from '@cmodjs/core/src/records.js'
import { pressTerminal } from './herdr.js'
import { cmodArgv } from './process.js'

export type Spec = { readonly argv: readonly string[]; readonly cwd: string; readonly env: Readonly<Record<string, string>> }

export type Wake = { readonly spec: Spec } | { readonly isKey: true; readonly keys: string }

export type Supervision = {
  readonly run: (spec: Spec, keys?: string) => Promise<number>
  readonly nextWake: () => Promise<Wake>
  readonly reopen: () => Promise<void>
  readonly report: (error: unknown) => void
  readonly exited?: () => Promise<void>
}

export async function supervise(first: Spec | undefined, supervision: Supervision): Promise<void> {
  let woke = first === undefined ? await woken(supervision) : { spec: first, keys: '' }
  for (;;) {
    await supervision.run(woke.spec, woke.keys === '' ? undefined : woke.keys)
    await supervision.exited?.().catch(supervision.report)
    woke = await woken(supervision)
  }
}

async function woken(supervision: Supervision): Promise<{ readonly spec: Spec; readonly keys: string }> {
  let isOpening = false
  let keys = ''
  for (;;) {
    const wake = await supervision.nextWake()
    if ('spec' in wake) return { spec: wake.spec, keys }
    keys += wake.keys
    if (isOpening) continue
    isOpening = true
    void supervision.reopen().catch(supervision.report).finally(() => void (isOpening = false))
  }
}

const wakeAnswerMs = 3000

const newline = 10

export function resumeReport({ argv, cwd, pid, time, token }: { readonly argv: readonly string[]; readonly cwd: string; readonly pid: number; readonly time: number; readonly token: string }): string {
  const encoded = (text: string) => Buffer.from(text).toString('base64')
  const body = `pid=${pid}:time=${time}:argv=${argv.map(encoded).join(',')}:cwd=${encoded(cwd)}`
  return `\x1b]7577;${body}:mac=${createHash('sha256').update(`${body}:${token}`).digest('hex')}\x1b\\`
}

export const supervisorSocket = (session: string): string => join(storeFolder(process.env), 'supervisors', `${session}.sock`)

const shellQuoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`

async function shortSpec(session: string, { argv, cwd, env }: Spec): Promise<Spec> {
  const script = join(storeFolder(process.env), 'supervisors', `${session}.sh`)
  await writeFile(script, `rm -f "$0"\nexec ${argv.map(shellQuoted).join(' ')}\n`, { mode: 0o600 })
  return { argv: ['/bin/sh', script], cwd, env }
}

export async function wakeSupervisor(session: string, spec: Spec): Promise<string | undefined> {
  if (!existsSync(supervisorSocket(session))) return undefined
  let answer: string | undefined
  const done = Promise.withResolvers<void>()
  const timer = setTimeout(() => done.resolve(), wakeAnswerMs)
  let left = Buffer.from(`${JSON.stringify(await shortSpec(session, spec))}\n`)
  const write = (to: { write: (data: Uint8Array) => number }) => void (left = left.subarray(Math.max(0, to.write(left))))
  const handlers = { open: write, drain: write, data: (_: unknown, data: Uint8Array) => ((answer = String(data).trim()), done.resolve()), close: () => done.resolve(), error: () => done.resolve() }
  const socket = await Bun.connect({ unix: supervisorSocket(session), socket: handlers }).catch((error: unknown) => {
    if (error instanceof Error && ['ENOENT', 'ECONNREFUSED'].includes((error as { code?: string }).code ?? '')) return undefined
    throw error
  })
  if (socket === undefined) return undefined
  await done.promise
  clearTimeout(timer)
  socket.end()
  return answer === undefined || answer === '' ? undefined : (JSON.parse(answer) as { readonly terminal: string }).terminal
}

export function paneWakes(isRunning: () => boolean): { readonly arrive: (spec: Spec) => void; readonly next: () => Wake | undefined } {
  const queued: Spec[] = []
  let isAskedWhileRunning = false
  return {
    arrive: (spec) => {
      if (isRunning()) isAskedWhileRunning = true
      else queued.push(spec)
    },
    next: () => {
      if (isAskedWhileRunning) {
        isAskedWhileRunning = false
        return { isKey: true, keys: '' }
      }
      const spec = queued.shift()
      return spec === undefined ? undefined : { spec }
    },
  }
}

export async function runPane(session: string, first: Spec | undefined, reopen: () => Promise<void>, card?: () => Promise<string>): Promise<void> {
  const path = supervisorSocket(session)
  await mkdir(dirname(path), { recursive: true })
  await rm(path, { force: true })
  const reportError = (error: unknown) => process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  let child: ReturnType<typeof Bun.spawn> | undefined
  const wakes = paneWakes(() => child !== undefined)
  let wakeUp: (() => void) | undefined
  const listener = Bun.listen<{ sent: Uint8Array[] }>({
    unix: path,
    socket: {
      open(socket) {
        socket.data = { sent: [] }
      },
      data(socket, data) {
        socket.data.sent.push(Uint8Array.from(data))
        if (data.at(-1) !== newline) return
        try {
          wakes.arrive(JSON.parse(String(Buffer.concat(socket.data.sent.splice(0)))) as Spec)
        } catch (error) {
          reportError(new Error(`This pane was sent a start command it cannot read: ${String(error)}`))
          socket.end()
          return
        }
        socket.write(`${JSON.stringify({ terminal: process.env['HC_TERMINAL_ID'] ?? '' })}\n`)
        wakeUp?.()
      },
    },
  })
  const token = process.env['OSC7577_TOKEN']
  if (token !== undefined) process.stdout.write(resumeReport({ argv: [...cmodArgv(), 'sessions', 'run', session, '--waiting'], cwd: process.cwd(), pid: process.pid, time: Math.floor(Date.now() / 1000), token }))
  const stop = () => {
    child?.kill()
    listener.stop(true)
    void rm(path, { force: true }).finally(() => process.exit(0))
  }
  process.on('SIGINT', () => undefined)
  process.on('SIGTERM', stop)
  process.on('SIGHUP', stop)
  const nextWake = async (): Promise<Wake> => {
    const waiting = wakes.next()
    if (waiting !== undefined) return waiting
    const key = Promise.withResolvers<Wake>()
    const heard = (chunk: Buffer | string) => {
      for (const typed of String(chunk)) {
        if (typed === 'q' || typed === '\x03') return stop()
        if (typed === '\r' || typed === '\n') return key.resolve({ isKey: true, keys: '' })
      }
    }
    wakeUp = () => {
      const woke = wakes.next()
      if (woke !== undefined) key.resolve(woke)
    }
    if (process.stdin.isTTY) process.stdin.setRawMode(true)
    process.stdin.on('data', heard)
    process.stdin.resume()
    try {
      return await key.promise
    } finally {
      wakeUp = undefined
      process.stdin.off('data', heard)
      process.stdin.pause()
      if (process.stdin.isTTY) process.stdin.setRawMode(false)
    }
  }
  await supervise(first, {
    run: async (spec, keys) => {
      child = Bun.spawn([...spec.argv], { cwd: spec.cwd, env: { ...process.env, ...spec.env }, stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' })
      const terminal = process.env['HC_TERMINAL_ID']
      if (keys !== undefined && terminal !== undefined) void pressTerminal(terminal, keys).catch(reportError)
      const code = await child.exited
      child = undefined
      return code
    },
    nextWake,
    reopen,
    report: reportError,
    ...(card === undefined ? {} : { exited: async () => void process.stdout.write(`\x1b[2J\x1b[H${await card()}`) }),
  })
}
