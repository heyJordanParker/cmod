import type { HookStream, ProcessSpawnChunk, ProcessSpawnResult } from '../harness.js'
import { readCmodVersion, readHeldCmodVersion, storeFolder, type ReadFile } from '../records.js'
import { ifMissing } from '../utils/paths.js'
import { formatExit, messageOf } from '../utils/text.js'
import type { ModSession } from '../harness.js'

export type Programs = { readonly claude: ModSession; refresh(): Promise<void>; waitFor(download: Promise<void>): void }

export function lastLineOf(text: string): string | undefined {
  const trimmed = text.trim()
  return trimmed === '' ? undefined : trimmed.slice(trimmed.lastIndexOf('\n') + 1).trim()
}

export function cmodError(stderr: string, command: string | undefined): string {
  const line = lastLineOf(stderr) ?? ''
  const prefix = `cmod ${command}: `
  return line.startsWith(prefix) ? line.slice(prefix.length) : line
}

export async function readLines(stream: HookStream<ProcessSpawnChunk, ProcessSpawnResult>, onLine: (text: string) => void): Promise<{ code: number | null; signal: string | null; lastError: string }> {
  let pending = ''
  let lastError = ''
  let piece = await stream.next()
  while (piece.done !== true) {
    if (piece.value.stream === 'stderr') {
      lastError = lastLineOf(piece.value.text) ?? lastError
    } else {
      const lines = `${pending}${piece.value.text}`.split('\n')
      pending = lines.pop() ?? ''
      for (const text of lines) onLine(text)
    }
    piece = await stream.next()
  }
  if (pending !== '') onLine(pending)
  return { code: piece.value.code, signal: piece.value.signal, lastError }
}

const stopSignals = ['SIGTERM', 'SIGHUP', 'SIGINT']

function stoppedBy(signal: string): string {
  return `was stopped by ${signal}.`
}

export function isStoppedFromOutside(error: unknown): boolean {
  const message = messageOf(error)
  return stopSignals.some((signal) => message.endsWith(stoppedBy(signal)))
}

export function spawnCmod(claude: ModSession, args: readonly string[], session: string, env: Readonly<Record<string, string>> = {}): HookStream<ProcessSpawnChunk, ProcessSpawnResult> {
  return claude.process.spawn({ argv: ['cmod', ...args], env: { ...env, CLAUDE_CODE_SESSION_ID: session } })
}

export async function isHeld(claude: ModSession, lock: string, staleMs: number): Promise<boolean> {
  const now = await claude.clock.now()
  const holders = await claude.fs.list(lock).catch(ifMissing([]))
  const touched = await Promise.all(holders.map(async ({ name }) => (await claude.fs.stat(`${lock}/${name}`).catch(ifMissing(undefined)))?.mtimeMs ?? 0))
  return touched.some((at) => now - at < staleMs)
}

export async function cmodStore(claude: ModSession): Promise<string> {
  return storeFolder({ HOME: await claude.env.home(), XDG_DATA_HOME: await claude.env.dataHome() })
}

export async function newestCmodVersion(claude: ModSession): Promise<string | undefined> {
  const store = await cmodStore(claude)
  return readCmodVersion(
    {
      read: cmodStoreFile(claude),
      list: async (folder) => (await claude.fs.list(folder).catch(ifMissing([]))).map((entry) => entry.name),
      exists: async (path) => (await claude.fs.stat(path).catch(ifMissing(undefined))) !== undefined,
    },
    store,
  )
}

export async function heldCmodVersion(claude: ModSession): Promise<string | undefined> {
  return readHeldCmodVersion(cmodStoreFile(claude), await cmodStore(claude))
}

const cmodStoreFile = (claude: ModSession): ReadFile => (path) => claude.fs.read(path).catch(ifMissing(undefined))

export async function runCmod(claude: ModSession, args: readonly string[], session: string): Promise<string> {
  const lines: string[] = []
  const { code, signal, lastError } = await readLines(spawnCmod(claude, args, session), (line) => void lines.push(line))
  const command = `cmod ${args.slice(0, 2).join(' ')}`
  if (signal !== null) throw new Error(`${command} ${stoppedBy(signal)}`)
  if (code !== 0) throw new Error(cmodError(lastError, args[0]) || `${command} ${formatExit(code, '')}.`)
  return lines.join('\n')
}

function spawnedAfter(ready: Promise<void>, spawn: () => HookStream<ProcessSpawnChunk, ProcessSpawnResult>): HookStream<ProcessSpawnChunk, ProcessSpawnResult> {
  let resolve: (ended: ProcessSpawnResult) => void = () => undefined
  let reject: (error: Error) => void = () => undefined
  const result = new Promise<ProcessSpawnResult>((resolved, rejected) => {
    resolve = resolved
    reject = rejected
  })
  result.catch(() => undefined)
  const stream = (async function* () {
    try {
      await ready
      const ended = yield* spawn()
      resolve(ended)
      return ended
    } finally {
      reject(new Error('cmod: the stream closed before the program ended.'))
    }
  })()
  return Object.assign(stream, { result })
}

export function locatingPrograms(claude: ModSession): Programs {
  let folder: string | undefined
  let names: ReadonlySet<string> = new Set()
  let downloading: Promise<void> | undefined
  const located = (argv: readonly string[]): readonly string[] => {
    const [name, ...rest] = argv
    return folder !== undefined && name !== undefined && (name === 'cmod' || names.has(name)) ? [`${folder}/${name}`, ...rest] : argv
  }
  const waiting = (argv: readonly string[]) => (argv[0] === 'cmod' ? downloading : undefined)
  return {
    claude: {
      ...claude,
      process: {
        run: (argv, init) => {
          const ready = waiting(argv)
          return ready === undefined ? claude.process.run(located(argv), init) : ready.then(() => claude.process.run(located(argv), init))
        },
        spawn: (request) => {
          const ready = waiting(request.argv)
          const spawn = () => claude.process.spawn({ ...request, argv: located(request.argv) })
          return ready === undefined ? spawn() : spawnedAfter(ready, spawn)
        },
        hookEnv: () => claude.process.hookEnv(),
      },
    },
    waitFor(download) {
      const current = download.then(() => {
        if (downloading === current) downloading = undefined
      })
      current.catch(() => undefined)
      downloading = current
    },
    async refresh() {
      const programs = `${await cmodStore(claude)}/programs`
      names = new Set((await claude.fs.list(programs).catch(ifMissing([]))).map((entry) => entry.name))
      folder = programs
    },
  }
}
