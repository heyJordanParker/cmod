import { existsSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { developmentPath, isObject, storeFolder, type JsonValue, type SessionMetadata } from '@cmodjs/core/src/records.js'
import { harnessInterface, isNotHeld } from '@cmodjs/core/src/runtime/interfaces.js'
import { RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import type { ConversationState, SessionData } from '@cmodjs/core/src/session/conversation.js'
import type { Unplaced } from '@cmodjs/core/src/session/context/turn/message/message.js'
import type { ChangePage, HarnessQuestion, HarnessRunning, HeldSession, LaunchIntent, LaunchSpec } from '@cmodjs/core/src/session/session.js'
import type { BoundKey, Plugin, PluginChange } from '@cmodjs/core/src/plugins.js'
import type { Attributes, Request as ModelRequest } from '@cmodjs/core/src/telemetry.js'
import { HarnessId, NativeId, nativeOf, SessionId, sessionOfNative } from '@cmodjs/core/src/ids.js'
import { readJson, writeAtomically } from './files.js'
import { timedStep } from './worklog.js'
import { hasHerdrCore, runInTerminal, terminalOfPid } from './herdr.js'
import { readPlugin } from './plugin.js'
import { findCheckout } from './repository.js'
import { developmentFolder, installDevelopmentProgram } from './program.js'
import { commitHooks } from './commits.js'
import { capture, inLoginShell, sessionEnvironment } from './process.js'
import { attachOldPane } from './old-panes.js'
import type { WithAgent } from './agents.js'
import { telemetryEndpoint } from './telemetry.js'

export type Harness = {
  capabilities(): Promise<{ readonly harness: string; readonly sessionVariable?: string }>
  launch(intent: LaunchIntent): Promise<LaunchSpec>
  fork(source: NativeId, options: { readonly at?: string; readonly native?: string }): Promise<string>
  end(session: SessionData): Promise<{ readonly isEnded: boolean }>
  list(profile?: string): Promise<readonly HarnessRunning[]>
  question(screen: string): Promise<HarnessQuestion | null>
  translate(record: Attributes): Promise<ModelRequest | null>
  exportSession(native: NativeId, to: { readonly path: string; readonly since?: string; readonly isAll?: boolean }, signal?: AbortSignal): Promise<{ readonly cursor: string }>
  importSession(from: { readonly paths: readonly string[]; readonly cwd?: string; readonly native?: string; readonly title?: string }): Promise<{ readonly native: string }>
  readExports(exports: readonly string[], part: string, options: Readonly<Record<string, unknown>>): Promise<unknown>
  plugins(folder?: { readonly path: string }): Promise<readonly Plugin[]>
  changePlugin(change: PluginChange): Promise<Plugin | null>
  hotkeys(): Promise<readonly BoundKey[]>
  sessions(): Promise<readonly HeldSession[]>
  changes(native: string, options: { readonly after: string | null }): Promise<ChangePage>
  messages(native: string, places: readonly string[]): Promise<readonly (Unplaced | null)[]>
  state(native: string): Promise<ConversationState | null>
  update(native: string, changes: { readonly title?: string; readonly metadata?: SessionMetadata; readonly model?: string; readonly effort?: string; readonly agentType?: string }): Promise<null>
  delete(native: string): Promise<null>
}

export const exportFormat = 'cmod-export'

export const exportVersion = 2

export async function harnessOfExport(path: string): Promise<string> {
  const header = await Bun.file(path)
    .slice(0, 65_536)
    .text()
    .then((head) => JSON.parse(head.split('\n')[0] ?? '') as unknown)
  if (!isObject(header) || header['format'] !== exportFormat || typeof header['harness'] !== 'string') throw new Error(`${path} is not a ${exportFormat} file.`)
  return header['harness']
}

export type PidOf = (session: string) => Promise<number | undefined> | number | undefined

export async function runningOn(harness: Pick<Harness, 'list'>): Promise<readonly HarnessRunning[]> {
  try {
    return await harness.list()
  } catch (error) {
    if (isNotHeld(error)) return []
    throw error
  }
}

export type StartedAs = Pick<LaunchIntent, 'parent' | 'forkedFrom' | 'metadata'>

export type SessionStart = {
  readonly id: SessionId
  readonly harness: string
  readonly title?: string
  readonly prompt?: string
  readonly cwd: string
  readonly fields?: Readonly<Record<string, string>>
  readonly metadata?: JsonValue
  readonly color?: string
  readonly profile?: string
  readonly parent?: SessionId
  readonly startedBy?: SessionId
  readonly fork?: { readonly source: SessionId; readonly at?: string; readonly isCopiedFirst?: boolean }
  readonly forkedFrom?: SessionId
  readonly pluginDirs?: readonly string[]
  readonly args?: readonly string[]
  readonly disablesInstalledPlugins?: boolean
  readonly isBranch?: boolean
}

export async function prepareDevelopment(session: SessionId, pluginDirs: readonly string[]): Promise<void> {
  const real = await Promise.all(pluginDirs.map((folder) => realpath(folder)))
  await writeDevelopment(session, real)
  for (const folder of real) await buildDevelopment(session, folder)
}

async function reopenDevelopment(session: SessionId, failed: (doing: string, error: unknown) => void): Promise<readonly string[] | undefined> {
  const developed = (await readJson(developmentPath(storeFolder(process.env), session))) as { readonly pluginDirs?: readonly string[] } | undefined
  if (developed?.pluginDirs === undefined) return undefined
  await writeDevelopment(session, developed.pluginDirs)
  if (!existsSync(developmentFolder(session))) for (const folder of developed.pluginDirs) await buildDevelopment(session, folder).catch((error: unknown) => failed(`could not build the program of ${folder}`, error))
  return developed.pluginDirs
}

const writeDevelopment = (session: SessionId, pluginDirs: readonly string[]) => writeAtomically(developmentPath(storeFolder(process.env), session), `${JSON.stringify({ pluginDirs })}\n`)

const buildDevelopment = async (session: SessionId, folder: string) => installDevelopmentProgram(await readPlugin(folder), session)

const intentFields = ['model', 'effort', 'agentType'] as const

export function harnessThrough(call: (method: string, args: readonly unknown[], signal?: AbortSignal) => Promise<unknown>): Harness {
  return {
    capabilities: () => call('capabilities', []) as Promise<{ readonly harness: string; readonly sessionVariable?: string }>,
    launch: (intent) => call('launch', [intent]) as Promise<LaunchSpec>,
    fork: (source, options) => call('fork', [source, options]) as Promise<string>,
    end: (session) => call('end', [session]) as Promise<{ readonly isEnded: boolean }>,
    list: (profile) => call('list', profile === undefined ? [] : [profile]) as Promise<readonly HarnessRunning[]>,
    question: (screen) => call('question', [screen]) as Promise<HarnessQuestion | null>,
    translate: (record) => call('translate', [record]) as Promise<ModelRequest | null>,
    exportSession: (native, to, signal) => call('exportSession', [native, to], signal) as Promise<{ readonly cursor: string }>,
    importSession: (from) => call('importSession', [from]) as Promise<{ readonly native: string }>,
    readExports: (exports, part, options) => call('readExports', [exports, part, options]),
    plugins: (folder) => call('plugins', folder === undefined ? [] : [folder]) as Promise<readonly Plugin[]>,
    changePlugin: (change) => call('changePlugin', [change]) as Promise<Plugin | null>,
    hotkeys: () => call('hotkeys', []) as Promise<readonly BoundKey[]>,
    sessions: () => call('sessions', []) as Promise<readonly HeldSession[]>,
    changes: (native, options) => call('changes', [native, options]) as Promise<ChangePage>,
    messages: (native, places) => call('messages', [native, places]) as Promise<readonly (Unplaced | null)[]>,
    state: (native) => call('state', [native]) as Promise<ConversationState | null>,
    update: (native, changes) => call('update', [native, changes]) as Promise<null>,
    delete: (native) => call('delete', [native]) as Promise<null>,
  }
}

// What a start can refuse is refused here, before it is answered. What it returns copies the conversation and starts the program, which can take minutes, and answers with the program's terminal.
export async function startSession(harnesses: (name: string) => Promise<readonly Harness[]>, start: SessionStart, pidOf: PidOf, withAgent: WithAgent): Promise<(isWanted: () => boolean) => Promise<string | undefined>> {
  const harness = await harnessNamed(harnesses, start.harness)
  const harnessId = HarnessId.parse(start.harness)
  const fields = start.fields ?? {}
  const options = Object.fromEntries(Object.entries(fields).filter(([field]) => !(intentFields as readonly string[]).includes(field)))
  const forkedFrom = start.fork?.source ?? start.forkedFrom
  const parentTerminal = start.parent === undefined || start.isBranch === true ? undefined : await terminalOfPid(await pidOf(start.parent))
  const native = nativeOf(harnessId, start.id).id
  const intent: LaunchIntent = {
    kind: start.fork === undefined ? 'start' : 'resume',
    native,
    ...(start.pluginDirs === undefined ? {} : { pluginDirs: start.pluginDirs }),
    ...(start.args === undefined ? {} : { args: start.args }),
    ...(start.disablesInstalledPlugins === true ? { disablesInstalledPlugins: true } : {}),
    cwd: start.cwd,
    ...(start.prompt === undefined || start.prompt === '' ? {} : { prompt: start.prompt }),
    ...(start.title === undefined || start.title.trim() === '' ? {} : { title: start.title }),
    ...Object.fromEntries(intentFields.flatMap((field) => (fields[field] === undefined ? [] : [[field, fields[field]]]))),
    ...(Object.keys(options).length === 0 ? {} : { options }),
    ...(start.metadata === undefined ? {} : { metadata: start.metadata }),
      ...(start.color === undefined ? {} : { color: start.color }),
    ...(start.profile === undefined ? {} : { profile: start.profile }),
    ...(start.parent === undefined ? {} : { parent: start.parent }),
    ...(forkedFrom === undefined ? {} : { forkedFrom }),
    isBackground: parentTerminal === undefined && !hasHerdrCore(),
  }
  const agented = await withAgent(intent, start.id)
  const spec = (kind: LaunchIntent['kind']) => harness.launch({ ...agented, kind, telemetry: { endpoint: telemetryEndpoint() } })
  // The harness refuses a field or an id it can't take, and it is asked for the command of a new session, which a fork has no conversation for yet.
  const asNew = await spec('start')
  const refuseAnotherId = (made: string) => {
    if (made !== native) throw new Error(`${start.harness} started the session as ${made}, not the id ${native} cmod gave it.`)
  }
  const copy = async () => {
    if (start.fork !== undefined) refuseAnotherId(await harness.fork(nativeOf(harnessId, start.fork.source).id, { ...(start.fork.at === undefined ? {} : { at: start.fork.at }), native }))
  }
  if (start.fork?.isCopiedFirst === true) await copy()
  return async (isWanted) => {
    if (start.fork?.isCopiedFirst !== true) await copy()
    if (start.pluginDirs !== undefined) await prepareDevelopment(start.id, start.pluginDirs)
    if (!isWanted()) return undefined
    const ran = await run(start.harness, intent.kind === 'start' ? asNew : await spec(intent.kind), intent, parentTerminal)
    refuseAnotherId(ran.native)
    return ran.terminal
  }
}

export async function resumeSession(harnesses: () => Promise<readonly Harness[]>, resumed: { readonly harness: string; readonly session: SessionId; readonly cwd: string; readonly prompt?: string; readonly model?: string; readonly agentType?: string; readonly effort?: string; readonly profile?: string; readonly options?: Readonly<Record<string, string>>; readonly owner?: string; readonly pluginDirs?: readonly string[]; readonly checkouts?: readonly string[]; readonly isBranch?: boolean; readonly unwritten?: StartedAs }, pidOf: PidOf, withAgent: WithAgent, failed: (doing: string, error: unknown) => void): Promise<string | undefined> {
  const harness = await harnessNamed(harnesses, resumed.harness)
  const { session, prompt, model, agentType, effort, options, owner } = resumed
  const checkout = existsSync(resumed.cwd) ? undefined : await findCheckout(resumed.checkouts ?? [])
  if (checkout !== undefined) await importInto(harness, nativeOf(HarnessId.parse(resumed.harness), session).id, checkout)
  if (checkout === undefined && !existsSync(resumed.cwd)) throw new RpcError(rpcCodes.notHeld, `Session ${session} ran in ${resumed.cwd}, which is gone, and this computer holds no checkout of its repository, so it cannot resume.`)
  const cwd = checkout ?? resumed.cwd
  if (resumed.pluginDirs !== undefined) await prepareDevelopment(session, resumed.pluginDirs)
  const pluginDirs = resumed.pluginDirs ?? (await reopenDevelopment(session, failed))
  const intent: LaunchIntent = { kind: 'resume', native: nativeOf(HarnessId.parse(resumed.harness), session).id, cwd, ...(pluginDirs === undefined ? {} : { pluginDirs }), ...(prompt === undefined ? {} : { prompt }), ...(model === undefined ? {} : { model }), ...(agentType === undefined ? {} : { agentType }), ...(effort === undefined ? {} : { effort }), ...(resumed.profile === undefined ? {} : { profile: resumed.profile }), ...(options === undefined || Object.keys(options).length === 0 ? {} : { options }), ...resumed.unwritten }
  const ran = await run(resumed.harness, await timedStep('launch spec', async () => harness.launch({ ...(await withAgent(intent, session)), telemetry: { endpoint: telemetryEndpoint() } })), intent, owner === undefined ? undefined : await terminalOfPid(await pidOf(owner)))
  return ran.terminal
}

async function importInto(harness: Harness, native: NativeId, checkout: string): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), 'cmod-resume-'))
  try {
    const path = join(folder, 'export')
    await harness.exportSession(native, { path })
    await harness.importSession({ paths: [path], cwd: checkout })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

export async function harnessNamed(harnesses: (name: string) => Promise<readonly Harness[]>, name: string): Promise<Harness> {
  const named = await Promise.all((await harnesses(name)).map(async (harness) => ({ harness, name: (await harness.capabilities()).harness })))
  const found = named.find((each) => each.name === name)
  if (found === undefined) throw new Error(`No ${harnessInterface} provider on this computer runs the harness ${name}. It runs ${named.map((each) => each.name).join(', ') || 'none'}.`)
  return found.harness
}

async function run(harness: string, launched: LaunchSpec, intent: LaunchIntent, parentTerminal: string | undefined): Promise<{ readonly native: string; readonly terminal?: string }> {
  const spec = { ...launched, env: { ...launched.env, ...commitHooks({ ...process.env, ...launched.env }) } }
  if (spec.isDetached === true) {
    const { exitCode, stdout, stderr } = await capture(await inLoginShell([spec.program, ...spec.args]), { cwd: spec.cwd, env: { ...sessionEnvironment(), ...spec.env } })
    const id = stdout.trim().split('\n').at(-1)?.trim()
    if (exitCode !== 0 || id === undefined || id === '') throw new Error(`${spec.program} exited ${exitCode} and printed no session id: ${(stderr || stdout).trim().split('\n').slice(-5).join('\n')}`)
    return { native: id }
  }
  if (intent.isBackground === true) throw new Error(`The ${harness} harness answered a background launch with a program that does not detach, and this computer has no herdr-core terminal to run it in.`)
  const env = Object.entries(spec.env).map(([name, value]) => `${name}=${value}`)
  const argv = await inLoginShell(['env', ...env, spec.program, ...spec.args])
  const session = sessionOfNative({ harness: HarnessId.parse(harness), id: NativeId.parse(intent.native) })
  const terminal = await runInTerminal(argv, spec.cwd, parentTerminal, session)
  await attachOldPane(session, spec.cwd)
  return { native: intent.native, terminal }
}

export function harnessFieldsOf(argv: readonly string[], known: Readonly<Record<string, unknown>>, command: string): { readonly known: string[]; readonly fields: Readonly<Record<string, string>> } {
  if (argv.find((arg) => !arg.startsWith('-')) !== 'start') return { known: [...argv], fields: {} }
  const kept: string[] = []
  const fields: Record<string, string> = {}
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at] as string
    if (arg === '--') {
      kept.push(...argv.slice(at))
      break
    }
    const [, name, inline] = /^--([a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?:=([\s\S]*))?$/.exec(arg) ?? []
    if (name === undefined || name in known) {
      kept.push(arg)
      continue
    }
    const value = inline ?? argv[at + 1]
    if (value === undefined) throw new Error(`${command} takes --${name} <value>, a field it hands to the harness.`)
    if (inline === undefined) at += 1
    fields[name.replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase())] = value
  }
  return { known: kept, fields }
}
