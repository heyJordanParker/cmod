import { closeSync, constants, openSync, readFileSync, writeSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { ActingAccount } from '@cmodjs/core/src/mod.js'
import { SessionId } from '@cmodjs/core/src/ids.js'
import { parseEvent, type RunnerEvent } from '@cmodjs/core/src/records.js'
import { ifMissing } from '@cmodjs/core/src/utils/paths.js'
import { sessionAccount } from '@cmodjs/core/src/runtime/account.js'
import { Person } from '@cmodjs/core/src/session/context/turn/message/sender.js'

export function currentSession(env: Readonly<Record<string, string | undefined>>): SessionId | undefined {
  const id = env['CLAUDE_CODE_SESSION_ID']
  return id === undefined || id === '' ? undefined : SessionId.parse(id)
}

export function callerAccount(env: Readonly<Record<string, string | undefined>>, isTyped: boolean): ActingAccount | undefined {
  const session = currentSession(env)
  if (session !== undefined) return sessionAccount(session)
  const named = env['CMOD_AS']
  if (named !== undefined && named !== '') return { account: named }
  return isTyped ? { account: Person, by: 'type' } : undefined
}

export const commandAccount = () => callerAccount(process.env, process.stdin.isTTY === true || process.stdout.isTTY === true)

type Line = { stream: 'stdout' | 'stderr'; text: string }

export type RunOptions = { cwd?: string; env?: Record<string, string | undefined>; stdin?: 'inherit' | 'ignore' | { readonly text: string }; signal?: AbortSignal; sockets?: readonly number[] }

export async function runStep(argv: string[], cwd: string, env: Record<string, string | undefined>, emit: (event: Extract<RunnerEvent, { type: 'progress' | 'log' }>) => void): Promise<{ exitCode: number; lastError: string }> {
  let lastError = ''
  const exitCode = await runLines(argv, { cwd, env }, (line) => {
    if (line.stream === 'stderr' && line.text.trim() !== '') lastError = line.text
    const event = line.stream === 'stdout' ? parseEvent(line.text) : undefined
    emit(event?.type === 'progress' ? event : { type: 'log', text: line.text })
  })
  return { exitCode, lastError }
}

async function runLines(argv: string[], options: RunOptions, onLine: (line: Line) => void): Promise<number> {
  const child = spawn(argv, { ...options, stdout: 'pipe', stderr: 'pipe' })
  await Promise.all([readLines(child.stdout, (text) => onLine({ stream: 'stdout', text })), readLines(child.stderr, (text) => onLine({ stream: 'stderr', text }))])
  return child.exited
}

export type Captured = { exitCode: number; stdout: string; stderr: string }

export async function capture(argv: string[], options: RunOptions = {}): Promise<Captured> {
  const child = spawn(argv, { ...options, stdout: 'pipe', stderr: 'pipe' })
  const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { exitCode, stdout, stderr }
}

export async function terminalOf(processId: number): Promise<string | undefined> {
  const { stdout } = await capture(['/bin/ps', '-o', 'tty=', '-p', String(processId)], { cwd: '/', env: { ...process.env, LC_ALL: 'C' } })
  const terminal = stdout.trim()
  return terminal === '' || terminal.startsWith('?') ? undefined : `/dev/${terminal}`
}

const closedTerminal: readonly string[] = ['ENOENT', 'ENXIO', 'EIO', 'EACCES', 'EAGAIN']

export function writeToTerminal(path: string, text: string): boolean {
  try {
    const terminal = openSync(path, constants.O_WRONLY | constants.O_NOCTTY | constants.O_NONBLOCK)
    try {
      writeSync(terminal, text)
    } finally {
      closeSync(terminal)
    }
    return true
  } catch (error) {
    if (closedTerminal.includes((error as NodeJS.ErrnoException).code ?? '')) return false
    throw error
  }
}

export async function run(argv: string[], options: RunOptions = {}): Promise<string> {
  const result = await capture(argv, options)
  if (result.exitCode !== 0) {
    const detail = (result.stderr.trim() || result.stdout.trim()).split('\n').slice(-5).join('\n')
    throw new Error(`${argv.join(' ')} exited ${result.exitCode}${detail ? `:\n${detail}` : ''}`)
  }
  return result.stdout
}

export async function runAttached(argv: string[], options: RunOptions = {}): Promise<number> {
  return spawn(argv, { ...options, stdout: 'inherit', stderr: 'inherit', stdin: 'inherit' }).exited
}

const executablePath = () => process.execPath.replace(/ \(deleted\)$/, '')

export function cmodArgv(): string[] {
  return Bun.main.startsWith('/$bunfs/') ? [executablePath()] : [executablePath(), Bun.main]
}

export function bunArgv(...args: string[]): { argv: string[]; env: Record<string, string | undefined> } {
  return { argv: [executablePath(), ...args], env: { ...process.env, BUN_BE_BUN: '1' } }
}

export function spawn<Out extends 'pipe' | 'inherit' | 'ignore', Err extends 'pipe' | 'inherit' | 'ignore' = Out>(argv: string[], options: RunOptions & { stdout: Out; stderr: Err }) {
  const stdin = typeof options.stdin === 'object' ? new TextEncoder().encode(options.stdin.text) : (options.stdin ?? 'ignore')
  try {
    return Bun.spawn(argv, {
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      env: { ...(options.env ?? process.env), [parentVariable]: String(process.pid) },
      ...(options.sockets === undefined ? { stdin, stdout: options.stdout, stderr: options.stderr } : { stdio: [stdin, options.stdout, options.stderr, ...options.sockets] as never }),
    })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`${argv[0]} is not on PATH. Install it, then run the command again.`, { cause: error })
    throw error
  }
}

const parentVariable = 'CMOD_PARENT_PID'

const programVariables = [parentVariable, 'CMOD_MOD', 'CMOD_PROGRAM', 'CMOD_SESSION', 'CMOD_DATA', 'CMOD_CACHE', 'CMOD_TAILNET_NAME', 'CMOD_TAILNET_LOGIN']

export function sessionEnvironment(): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !programVariables.includes(name) && name !== 'CLAUDE_CODE_SESSION_ID'))
}

let accountShell: Promise<string> | undefined

export async function inLoginShell(argv: readonly string[]): Promise<string[]> {
  accountShell ??= readAccountShell()
  const shell = await accountShell
  return shell.endsWith('/fish') ? [shell, '-l', '-c', 'exec $argv', ...argv] : [shell, '-l', '-c', 'exec "$@"', 'cmod', ...argv]
}

const loginShells = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'yash', 'fish'])

async function readAccountShell(): Promise<string> {
  const entry = process.platform === 'darwin' ? ['/usr/bin/id', '-P'] : ['getent', 'passwd', String(process.getuid?.() ?? '')]
  const found = Bun.which(entry[0] as string) === null ? undefined : await capture(entry)
  const shell = found?.exitCode === 0 ? found.stdout.trim().split(':').at(-1) : undefined
  return shell !== undefined && loginShells.has(shell.split('/').at(-1) ?? '') && Bun.which(shell) !== null ? shell : '/bin/sh'
}

export const parentCheckMs = 1000

const startedUnder = process.ppid

const designatedParent = Number(process.env[parentVariable])

function holdsDesignation(pid: number): boolean {
  if (pid === 1) return false
  if (process.platform !== 'linux') return true
  try {
    return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`${parentVariable}=${designatedParent}`)
  } catch (error) {
    if (!['ENOENT', 'EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    return false
  }
}

const isRunning = (pid: number) => /^[^Z]/.test(Bun.spawnSync(['/bin/ps', '-o', 'stat=', '-p', String(pid)]).stdout.toString().trim())

const isOrphanAtStart = Number.isInteger(designatedParent) && designatedParent > 1 && designatedParent !== startedUnder && !holdsDesignation(startedUnder) && !isRunning(designatedParent)

export function whenParentEnds(end: () => void): () => void {
  if (isOrphanAtStart) setImmediate(end)
  const check = setInterval(() => {
    if (process.ppid !== startedUnder) end()
  }, parentCheckMs)
  return () => clearInterval(check)
}

export async function parentPids(): Promise<ReadonlyMap<number, number>> {
  const { exitCode, stdout, stderr } = await capture(['/bin/ps', '-axo', 'pid=,ppid='])
  if (exitCode !== 0) throw new Error(`ps listed no processes: ${stderr.trim()}`)
  return new Map(stdout.split('\n').flatMap((line) => {
    const [pid, parent] = line.trim().split(/\s+/).map(Number)
    return pid !== undefined && parent !== undefined && Number.isInteger(pid) && Number.isInteger(parent) ? [[pid, parent] as const] : []
  }))
}

const interactiveShells: readonly string[] = ['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'tcsh', 'csh']

async function hasTerminals(pid: number): Promise<boolean> {
  const isLinux = process.platform === 'linux'
  const { stdout } = await capture(isLinux ? ['readlink', `/proc/${pid}/fd/0`, `/proc/${pid}/fd/2`] : ['/usr/sbin/lsof', '-a', '-p', String(pid), '-d', '0,2', '-Fn'])
  const files = stdout.split('\n').flatMap((line) => (isLinux ? [line.trim()] : line.startsWith('n') ? [line.slice(1)] : [])).filter((file) => file !== '')
  return files.length === 2 && files.every((file) => /^\/dev\/(tty|pts\/)/.test(file))
}

export async function isTypedInto(pid: number): Promise<boolean> {
  const { stdout } = await capture(['/bin/ps', '-o', 'args=', '-p', String(pid)])
  const [program = '', ...words] = stdout.trim().split(/\s+/)
  if (!interactiveShells.includes(program.replace(/^-/, '').split('/').at(-1) ?? '')) return false
  const flags = words.filter((word) => /^-[a-zA-Z]+$/.test(word)).map((word) => word.slice(1))
  if (flags.some((flag) => flag.includes('i'))) return true
  if (flags.some((flag) => flag.includes('c')) || words.some((word) => !word.startsWith('-') && !word.startsWith('+'))) return false
  return hasTerminals(pid)
}

export async function environmentOf(pid: number): Promise<string> {
  if (process.platform === 'linux') return readFile(`/proc/${pid}/environ`, 'utf8').catch(ifMissing(''))
  return (await capture(['/bin/ps', '-E', '-ww', '-o', 'command=', '-p', String(pid)])).stdout
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export async function readLines(stream: ReadableStream<Uint8Array> | number | undefined, onLine: (text: string) => void): Promise<void> {
  if (!(stream instanceof ReadableStream)) return
  const decoder = new TextDecoder()
  let pending = ''
  for await (const chunk of stream) {
    pending += decoder.decode(chunk, { stream: true })
    const lines = pending.split('\n')
    pending = lines.pop() ?? ''
    for (const line of lines) onLine(line.replace(/\r$/, ''))
  }
  pending += decoder.decode()
  if (pending !== '') onLine(pending)
}
