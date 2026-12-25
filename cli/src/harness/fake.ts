import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { HarnessId, NativeId } from '@cmodjs/core/src/ids.js'
import { isObject, storeFolder } from '@cmodjs/core/src/records.js'
import type { HarnessCapabilities, HarnessChange, HarnessQuestion, HarnessRunning, LaunchIntent, LaunchSpec, ProcessStatus } from '@cmodjs/core/src/session/session.js'
import { writeAtomically } from '../files.js'
import { exportFormat, exportVersion } from '../launch.js'
import { observe } from '../observer.js'
import { cmodArgv, isAlive } from '../process.js'
import { stopCopy } from '../program.js'
import { startTime } from '../store.js'

export const fakeHarness = HarnessId.parse('fake') as HarnessId & 'fake'

export const capabilities: HarnessCapabilities & { readonly sessionVariable: string } = { harness: fakeHarness, canFork: false, canResume: true, sessionVariable: 'CMOD_FAKE_SESSION' }

const statuses: readonly unknown[] = ['starting', 'ready', 'running', 'waiting', 'stopped', 'error'] satisfies ProcessStatus[]

const emptyParts = ['messages', 'turns', 'contexts', 'tasks', 'goal', 'usage']

type FakeSession = {
  readonly native: NativeId
  readonly cwd: string
  readonly status: ProcessStatus
  readonly title?: string
  readonly pid?: number
  readonly startedAt: string
  readonly waitingFor?: string
  readonly hasBackgroundWork?: boolean
  readonly carries?: HarnessRunning['native']
}

export function fakeFolder(): string {
  return join(storeFolder(process.env), 'harness-fake')
}

function fakePath(native: string): string {
  return join(fakeFolder(), `${native}.json`)
}

function readSession(path: string): FakeSession | undefined {
  const stat = statSync(path, { throwIfNoEntry: false })
  if (stat === undefined) return undefined
  let row: unknown
  try {
    row = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  const isValid = (each: unknown): each is Record<string, unknown> => isObject(each) && NativeId.is(each['native']) && typeof each['cwd'] === 'string' && statuses.includes(each['status']) && typeof each['startedAt'] === 'string' && (each['pid'] === undefined || typeof each['pid'] === 'number') && (each['title'] === undefined || typeof each['title'] === 'string') && (each['waitingFor'] === undefined || typeof each['waitingFor'] === 'string') && (each['hasBackgroundWork'] === undefined || typeof each['hasBackgroundWork'] === 'boolean')
  if (!isValid(row)) throw new Error(`${path} is not a fake harness session: it holds { native, cwd, status, startedAt } and may hold title, pid, waitingFor, hasBackgroundWork, and carries, with status one of ${statuses.join(', ')}.`)
  if (!path.endsWith(`/${row['native']}.json`)) throw new Error(`${path} names the session ${String(row['native'])}, so it must be called ${String(row['native'])}.json.`)
  return row as unknown as FakeSession
}

function sessionsHeld(): { readonly session: FakeSession; readonly changedAt: number }[] {
  const folder = fakeFolder()
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .flatMap((name) => {
      const path = join(folder, name)
      const session = readSession(path)
      const stat = statSync(path, { throwIfNoEntry: false })
      return session === undefined || stat === undefined ? [] : [{ session, changedAt: stat.mtimeMs }]
    })
}

export function list(): HarnessRunning[] {
  return sessionsHeld()
    .filter(({ session }) => session.pid === undefined || isAlive(session.pid))
    .map(({ session, changedAt }): HarnessRunning => ({
      native: { harness: fakeHarness, id: session.native },
      pid: session.pid ?? process.pid,
      startedAt: session.startedAt,
      status: session.status,
      statusSince: new Date(changedAt).toISOString(),
      hasBackgroundWork: session.hasBackgroundWork ?? false,
      ...(session.status === 'waiting' && session.waitingFor !== undefined ? { waitingFor: { dialog: session.waitingFor } } : {}),
      cwd: session.cwd,
      ...(session.title === undefined ? {} : { title: session.title }),
      ...(session.carries === undefined ? {} : { carries: session.carries }),
      isHosted: true,
    }))
}

export function question(screen: string): HarnessQuestion | null {
  return screen.startsWith('{') ? (JSON.parse(screen) as HarnessQuestion) : null
}

export function launch(intent: LaunchIntent): LaunchSpec {
  return { program: cmodArgv()[0] as string, args: [...cmodArgv().slice(1), 'harness', fakeHarness, 'run', intent.native], env: {}, cwd: intent.cwd }
}

export async function runFake(native: NativeId): Promise<number> {
  const path = fakePath(native)
  const ending = new Promise<void>((resolve) => process.once('SIGTERM', () => resolve()))
  await writeAtomically(path, `${JSON.stringify({ native, cwd: process.cwd(), status: 'ready', pid: process.pid, startedAt: new Date().toISOString() } satisfies FakeSession)}\n`)
  await ending
  rmSync(path, { force: true })
  return 0
}

export async function fork(): Promise<NativeId> {
  throw new Error('The fake harness does not fork.')
}

export async function end(native: NativeId): Promise<{ readonly isEnded: boolean }> {
  const session = readSession(fakePath(native))
  if (session === undefined) return { isEnded: false }
  if (session.pid === undefined) {
    rmSync(fakePath(native), { force: true })
    return { isEnded: true }
  }
  if (!isAlive(session.pid)) return { isEnded: false }
  await stopCopy(session.pid, await startTime(session.pid))
  return { isEnded: true }
}

type Header = { readonly format: string; readonly version: number; readonly harness: string; readonly session: NativeId; readonly cwd: string }

function exported(path: string): { readonly header: Header; readonly body: string | undefined } {
  const [first, second] = readFileSync(path, 'utf8').split('\n')
  const header: unknown = first === undefined || first === '' ? undefined : JSON.parse(first)
  if (!isObject(header) || header['format'] !== exportFormat) throw new Error(`${path} is not a ${exportFormat} file.`)
  if (header['version'] !== exportVersion) throw new Error(`${path} is version ${String(header['version'])} of ${exportFormat}, and this cmod reads version ${exportVersion}. Update cmod.`)
  if (header['harness'] !== fakeHarness || !NativeId.is(header['session'])) throw new Error(`${path} is not an export of the ${fakeHarness} harness.`)
  return { header: header as unknown as Header, body: second === undefined || second === '' ? undefined : second }
}

export async function exportSession(native: NativeId, to: { readonly path: string; readonly since?: string; readonly isAll?: boolean }, signal?: AbortSignal): Promise<{ readonly cursor: string }> {
  signal?.throwIfAborted()
  const session = readSession(fakePath(native))
  if (session === undefined) throw new Error(`The fake harness holds no session ${native}. It keeps each one in ${fakePath(native)}.`)
  const body = readFileSync(fakePath(native), 'utf8').trimEnd()
  const cursor = Buffer.from(body).toString('base64url')
  const header: Header = { format: exportFormat, version: exportVersion, harness: fakeHarness, session: native, cwd: session.cwd }
  await writeFile(to.path, `${JSON.stringify(header)}\n${to.since === cursor ? '' : `${body}\n`}`)
  return { cursor }
}

export async function importSession(from: { readonly paths: readonly string[]; readonly cwd?: string; readonly native?: string; readonly title?: string }): Promise<{ readonly native: NativeId }> {
  let native: NativeId | undefined
  for (const path of from.paths) {
    const { header, body } = exported(path)
    native = NativeId.parse(from.native ?? header.session)
    const held = body === undefined ? readSession(fakePath(native)) : (JSON.parse(body) as FakeSession)
    if (held === undefined) throw new Error(`${path} holds no session file, and the fake harness holds no session ${native} to continue.`)
    await writeAtomically(fakePath(native), `${JSON.stringify({ ...held, native, ...(from.cwd === undefined ? {} : { cwd: from.cwd }), ...(from.title === undefined ? {} : { title: from.title }) })}\n`)
  }
  if (native === undefined) throw new Error('importSession takes at least one export file.')
  return { native }
}

export function readExports(exports: readonly string[], part: string): unknown {
  const [path] = exports
  if (path === undefined) throw new Error('readExports takes at least one export file.')
  const { header } = exported(path)
  if (part === 'state') return { session: header.session }
  if (emptyParts.includes(part)) return []
  throw new Error(`An export holds no part ${part}. Read messages, turns, contexts, tasks, goal, usage, or state.`)
}

export function followFake(tell: (change: HarnessChange) => void, report: (error: unknown) => void): { close(): void } {
  const readState = () => new Map(list().map((each) => [each.native.id, JSON.stringify([each.status, each.waitingFor, each.title, each.hasBackgroundWork])]))
  mkdirSync(fakeFolder(), { recursive: true })
  let known = readState()
  const records = observe({
    folders: () => [fakeFolder()],
    isRecursive: false,
    list: async () => (existsSync(fakeFolder()) ? readdirSync(fakeFolder()).filter((name) => name.endsWith('.json')).map((name) => join(fakeFolder(), name)) : []),
    onChange: () => compare(),
    report,
  })
  const compare = () => {
    const read = readState()
    for (const native of new Set([...known.keys(), ...read.keys()])) {
      const [before, after] = [known.get(native), read.get(native)]
      const part = before === undefined ? 'discovered' : after === undefined ? 'ended' : before !== after ? 'status' : undefined
      if (part !== undefined) tell({ harness: fakeHarness, native, part })
    }
    known = read
  }
  void records.look().then(compare).catch(report)
  return { close: () => records.close() }
}
