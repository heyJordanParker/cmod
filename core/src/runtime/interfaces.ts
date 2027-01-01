import { chosenOf, chosenSettings, claudeCodeHarness, instanceFolder, interfaceName, isObject, mailIdsIn, mailTag, serveSocketPath, updateOf, type ChosenSettings } from '../records.js'
import { agentIdOfName, agentIdPattern, DeviceId, HarnessId, MailId, Sequence, SessionId, SubagentId, unsavedMail } from '../ids.js'
import type { BoardClaim, BoardMessage, BoardTasks, BoardThread, InterfaceProvider } from '../mod.js'
import type { Device } from '../session/context/turn/device.js'
import type { SessionData, TaskData, TurnData } from '../session/conversation.js'
import type { Message } from '../session/context/turn/message/message.js'
import { Note } from '../session/context/turn/message/note.js'
import { Prompt } from '../session/context/turn/message/prompt.js'
import { Reply } from '../session/context/turn/message/reply.js'
import { Person } from '../session/context/turn/message/sender.js'
import type { SubagentStatus } from '../session/subagent.js'
import { waitConditions, type EndReason, type ExportOptions, type SessionExport, type ListOptions, type ProcessStatus, type QuestionAnswer, type SendReceipt,type SessionEnd, type SessionPart, type SessionProcess, type SessionStartWire, type WaitCondition } from '../session/session.js'
import { matches, receivedMatcher, sentMatcher, type SentMatcher } from '../utils/matcher.js'
import type { Subscription } from '../utils/subscription.js'
import { callSummary, listed, messageOf, replyPreview } from '../utils/text.js'
import type { ModSession } from '../harness.js'
import { cmodAccount } from './account.js'
import { beforeDeadline, callDeadline, changeGapMs, deviceRestMs, deviceWaitMs, hookMs, listenerMs, listenerRestMs, listenerOf, longestMs, type Deadline } from './deadline.js'
import { cmodPluginName, isInstalling, isNoMethod, isNotInstalled, passable, whileCmodInstalls } from './dependencies.js'
import { conversationMethods, sessionMark } from './sessions.js'
import { applyChange, copiedParts, isSessionChange, queueChange, sessionsInScope, statusFields, withStatus as withStatusFields } from './session-copies.js'
import { toldOf, type Told, type ToldWire } from './claude-code-process.js'
import { historyPrompt, spokenIn } from './handoff.js'
import { messagePages } from './messages.js'
import { saysMail } from './held-mail.js'
import { unaborted } from './router.js'
import { addressCall, connectRpc, httpAddressOf, isConnectionGone, RpcError, rpcCodes, rpcPath, rpcRoutes, RpcUnreached, type HttpFetch, type Peer, type RpcClient, type RpcClock, type RpcConnection, type RpcHandler, type RpcHttpAnswer, type RpcHttpRequest, type RpcMessage, type RpcRoutes } from './rpc.js'

export type InterfaceName = `${string}/${string}`

export const listenMethod = '$/listen'

export const unlistenMethod = '$/unlisten'

export const startedMethod = '$/started'

export const onMethod = '$/on'
export const batchMethod = '$/batch'

export const beforeMethod = '$/before'

export const missedMethod = '$/missed'

export const syncedMethod = '$/synced'

export const sessionsInterface = 'cmod/Sessions'

export const harnessInterface = 'cmod/Harness'

export const harnessSessionInterface = 'cmod/HarnessSession'

// The calls of an adapter that run a program of its harness or copy a session's files, which can take minutes. Every other call of a harness ends after callDeadline.
const longHarnessCalls: ReadonlySet<string> = new Set(['changePlugin', 'link', 'unlink', 'validate', 'test', 'types', 'fork', 'exportSession', 'importSession'])

// How long a call to a provider may take, for the caller and for cmod serve alike, so a call that serve lets run for minutes is not cut at 30 s by its caller.
const providerDeadline = (named: string, method: string): Deadline => (named === harnessInterface && longHarnessCalls.has(method) ? { ms: longestMs } : callDeadline)

export const devicesInterface = 'cmod/Devices'

export const styleInterface = 'cmod/Style'

export const uiInterface = 'cmod/UI'

export const computerViewsInterface = 'cmod/ComputerViews'

export const computerPlace = 'computer:'

export const uiMethods = ['widgets', 'views', 'pages', 'draw', 'markdown', 'press', 'open', 'close', 'row', 'readResource'] as const

export const uiEvents: readonly string[] = ['Change', 'Redraw', 'Open', 'Close', 'Notify']

export const uiParts = ['widgets', 'views', 'pages'] as const

export const sessionActs = {
  register: '$/registerSession',
  initialize: '$/initialize',
  starter: '$/starter',
  stop: '$/stop',
  restart: '$/restart',
  take: '$/take',
  act: '$/act',
  changed: '$/changed',
  status: '$/status',
  end: '$/sessionEnd',
  exited: '$/exited',
  ui: '$/ui',
  uiEvent: '$/uiEvent',
  tasks: '$/tasks',
  message: '$/message',
  took: '$/took',
  answering: '$/answering',
} as const

export type HarnessAct = 'abort' | 'compact' | 'reload' | 'callTool'

export const terminalInterface = 'cmod/Terminal'

export const providersInterface = 'cmod/Providers'

export type ProvidersChange = { readonly interface: string; readonly device: Pick<Device, 'id' | 'name'> }

type ChangedProviders = (name: string | undefined, device: Pick<Device, 'id' | 'name'> | undefined) => Promise<void>

export type TerminalPlace = 'focus' | 'peek' | 'tab' | 'right' | 'down' | 'hide'

export const terminalPlaces: readonly TerminalPlace[] = ['focus', 'peek', 'tab', 'right', 'down', 'hide']

const terminalEvents: readonly string[] = ['Shown', 'Pressed']

export type SessionTerminals = {
  isIn(session: string): Promise<boolean>
  screen(session: string): Promise<string>
  press(session: string, keys: string): Promise<void>
  show(session: string, place: TerminalPlace): Promise<void>
}

export type RegisteredSession = { readonly session: SessionId; readonly project: string; readonly cwd: string; readonly acceptsMail?: true; readonly asksMail?: true; readonly tellsTook?: true; readonly tellsHeld?: true; readonly isHeadless?: true; readonly pid?: number; readonly replaces?: SessionId; readonly forkedFrom?: SessionId; readonly agentType?: string }

export type SessionEnded = { readonly session: SessionId; readonly reason: string }

export const lossGraceMs = 60_000
const typedPressMs = 10_000

export const maxContinuations = 3

export const continuationWindowMs = 300_000

export const continuePrompt = 'Continue where you left off. Your last turn was cut short, so a command or other action it started may have finished or may still be running. Before you repeat one that changes state, confirm it did not take effect and is not still running; if you cannot tell, say so instead of repeating it.'


const registerBefore12 = '$/hold'

export type SessionStatus = Told

export type VisitedAt = Readonly<Record<string, string>>

export type SessionStatusData = Pick<SessionData, 'process' | 'waitingFor' | 'contextPercent' | 'lastTurn' | 'openCall' | 'activity'>

export type TerminalRecord = { readonly state: string; readonly msg?: string; readonly at: number }

export type SessionsChange = { readonly session: SessionId; readonly part: SessionPart; readonly sequence?: Sequence; readonly data?: SessionData | null; readonly status?: SessionStatusData }

export type SequencedChange = SessionsChange & { readonly sequence: Sequence }

export type SessionSubscribed = { readonly sequence: Sequence; readonly changes: readonly SequencedChange[]; readonly snapshot?: SessionData; readonly provider?: ProviderIdentity }

export const keptChanges = 256

export const storeInterface = 'cmod/Store'

export const databaseInterface = 'cmod/Database'

export const logInterface = 'cmod/Log'

export const workspaceInterface = 'cmod/Workspace'

export const archiveInterface = 'cmod/Archive'

export const moveInterface = 'cmod/Move'

export const telemetryInterface = 'cmod/Telemetry'

export const modsInterface = 'cmod/Mods'

export const agentsInterface = 'cmod/Agents'

export const storeParts = ['plugins', 'widgets', 'buildFailures', 'preferences', 'links', 'pluginsOff', 'mods'] as const

export type StorePart = (typeof storeParts)[number]

export type StoreChange = { readonly part: StorePart }

export const programsInterface = 'cmod/Programs'

export const filesInterface = 'cmod/Files'

export const boardInterface = 'cmod/Board'

const boardEvents: readonly string[] = ['Change', 'Event', 'Post', 'Wake', 'Call'] satisfies ((keyof InterfaceProvider<'cmod/Board'> extends infer Key ? (Key extends `on${infer Event}` ? Event : never) : never) | typeof boardCallEvent)[]


export type ProgramsChange = { readonly mod: string; readonly program: string }

export type ListenKind = 'on' | 'before'

export type Listening = {
  readonly id: string
  readonly interface: string
  readonly event: string
  readonly kind: ListenKind
  readonly args?: readonly unknown[]
  readonly matcher?: SentMatcher
  readonly timeoutMs?: number
  readonly onFailure?: 'pass' | 'refuse'
  readonly decider?: string
  readonly after?: string
  readonly initial?: Readonly<Record<string, unknown>>
  readonly provider?: ProviderIdentity
  readonly caller?: string
}

export type MethodWork = { readonly method: string; readonly count: number; readonly ms: number; readonly maxMs: number }

export type Heard = { readonly id: string; readonly payload: unknown; readonly cursor?: string; readonly prior?: string }

export type Initial = { readonly args: readonly unknown[]; readonly payload: unknown }

export type Synced = { readonly onMissed?: () => unknown; readonly onSynced?: () => unknown }

export type ListenOptions = { readonly timeoutMs?: number; readonly onFailure?: 'pass' | 'refuse' }

export type Provider = { readonly mod: string; readonly program: string; readonly address: string; readonly provides: readonly string[] }

export const interfaceMethods = { providers: 'cmod:providers', provider: 'cmod:provider', provided: 'cmod:provided', listen: 'cmod:listenProvided', started: 'cmod:startedProvided', unlisten: 'cmod:unlistenProvided', tell: 'cmod:tellProvided', ask: 'cmod:askProvided', listened: 'cmod:listenedProvided', heard: 'cmod:heard' } as const

export const providerActs = { provide: '$/provide', unprovide: '$/unprovide', providers: '$/providers', provider: '$/provider', call: '$/call', link: '$/link' } as const

export const providerHoldMs = hookMs / 4

export type ProvidedCall = { readonly interface: string; readonly method: string; readonly args: readonly unknown[] } & Partial<ProviderIdentity>

export type InstanceFiles = {
  list(folder: string): Promise<readonly { readonly name: string; readonly kind: string }[]>
  read(path: string): Promise<string | undefined>
}

export async function readProviders(files: InstanceFiles, store: string, name: string): Promise<Provider[]> {
  const folder = `${store}/instances`
  const mods = (await files.list(folder)).filter((entry) => entry.kind === 'dir')
  const records = await Promise.all(
    mods.map(async (mod) =>
      Promise.all(
        (await files.list(`${folder}/${mod.name}`))
          .filter((file) => file.name.endsWith('.json') && !file.name.includes('@'))
          .map(async (file) => ({ mod: mod.name, program: file.name.slice(0, -'.json'.length), instance: await instanceAt(files, `${folder}/${mod.name}/${file.name}`) })),
      ),
    ),
  )
  return providersIn(records.flat(), name)
}

async function instanceAt(files: InstanceFiles, path: string): Promise<unknown> {
  return JSON.parse((await files.read(path)) ?? 'null') as unknown
}

export function providersIn(records: readonly { readonly mod: string; readonly program: string; readonly instance: unknown }[], name: string): Provider[] {
  return records.flatMap(({ mod, program, instance }) => {
    const provided = providesOf(instance)
    return provided.provides.includes(name) ? [{ mod, program, ...provided }] : []
  })
}

function providesOf(instance: unknown): Pick<Provider, 'address' | 'provides'> {
  if (!isObject(instance) || typeof instance['address'] !== 'string' || !Array.isArray(instance['provides'])) return { address: '', provides: [] }
  return { address: instance['address'], provides: instance['provides'].filter((each): each is string => typeof each === 'string') }
}

export function checkInterfaceName(name: string): void {
  if (!interfaceName.test(name)) throw new Error(`${name} is no interface name, such as demo/Platform.`)
}

export function methodName(name: string, method: string): string {
  return `${name}.${method}`
}

export function isHeardAt(listening: Pick<Listening, 'args' | 'matcher'>, args: readonly unknown[], payload: unknown): boolean {
  const wanted = listening.args ?? []
  if (wanted.some((each, index) => each !== undefined && each !== '*' && each !== args[index])) return false
  return listening.matcher === undefined || matches(payload, receivedMatcher(listening.matcher))
}

const namedOnlyParts: readonly unknown[] = ['messages', 'indexed', 'release'] satisfies SessionsChange['part'][]

const payloadParts: readonly SessionPart[] = ['running', 'title', 'metadata', 'visit', 'indexed', 'status', 'release']

type StatusSource = Pick<SessionData, 'id' | 'process' | 'waitingFor'>

const recordedStatus: Readonly<Record<string, 'running' | 'ready'>> = { working: 'running', idle: 'ready', done: 'ready' }

function withRecord<Listed extends StatusSource>(listed: Listed, record: TerminalRecord | undefined): Listed & Pick<SessionData, 'activity'> {
  const process = listed.process
  if (record === undefined || process === undefined) return listed
  const isOwn = process.status !== undefined && process.status !== 'starting'
  const settled = recordedStatus[record.state] ?? (record.state === 'error' && !isOwn ? 'error' : undefined)
  const isNewer = !isOwn || ((process.status === 'running' || process.status === 'ready') && !(record.at <= Date.parse(process.statusSince ?? '')))
  const status = settled === undefined || !isNewer ? process.status : settled === 'ready' && process.hasBackgroundWork === true ? 'running' : settled
  const moved = status !== process.status
  const activity = status === 'running' && record.state === 'working' ? record.msg : undefined
  return {
    ...listed,
    ...(moved && status !== undefined ? { process: { ...process, status, statusSince: new Date(record.at).toISOString() } } : {}),
    ...(activity === undefined ? {} : { activity }),
  }
}


function statusDataOf(viewed: SessionStatusData): SessionStatusData {
  return Object.fromEntries(statusFields.flatMap((field) => (viewed[field] === undefined ? [] : [[field, viewed[field]]])))
}

export function wantsPart({ matcher }: Pick<Listening, 'matcher'>, wanted: SessionsChange['part']): boolean {
  const part = isObject(matcher) && 'part' in matcher ? matcher['part'] : undefined
  return part === wanted || (Array.isArray(part) && part.includes(wanted))
}

export type Implementation = Readonly<Record<string, ((...args: never[]) => unknown) | undefined>>

const cancellableMark = Symbol('cancellable')

export function cancellable<Method extends (...args: never[]) => unknown>(method: Method): Method {
  if (method.length === 0) throw new Error('cancellable takes a method that declares its arguments, the signal last, such as (path, signal) => …, because their count places the signal. A wrapper that takes ...args declares none.')
  return Object.defineProperty(method, cancellableMark, { value: true })
}

function argumentsOf(run: (...args: never[]) => unknown, params: unknown, signal: AbortSignal): unknown[] {
  const given = Array.isArray(params) ? (params as unknown[]) : []
  if (!(cancellableMark in run)) return given
  const own = Math.max(run.length - 1, 0)
  return [...given.slice(0, own), ...Array<undefined>(Math.max(own - given.length, 0)), signal]
}

export type InterfaceServer = {
  handler(connection: Pick<Peer, 'request' | 'notify'>): RpcHandler
  emit(name: string, event: string, payload: unknown, args?: readonly unknown[]): void
  listeners(name: string, event?: string): readonly (Listening & { readonly connection: Pick<Peer, 'request' | 'notify'> })[]
  closed(connection: Pick<Peer, 'request' | 'notify'>): void
}

const keptEvents = 500

const cursorBlock = 10_000

export type CursorStore = {
  read(): Promise<number | undefined>
  write(ceiling: number): Promise<void>
}

export function interfaceServer({
  implementations,
  onListen,
  onUnlisten,
  onHeld = () => undefined,
  extraMethod,
  hears = () => true,
  onCall = () => undefined,
  initialOf = async () => [],
  replayed,
  cursors,
}: {
  readonly implementations: Readonly<Record<string, Implementation>>
  readonly onListen?: (connection: Pick<Peer, 'request' | 'notify'>, listening: Listening) => void | Promise<void>
  readonly onUnlisten?: (connection: Pick<Peer, 'request' | 'notify'>, listening: Listening) => void
  readonly onHeld?: (listening: Listening) => void | Promise<void>
  readonly extraMethod?: (connection: Pick<Peer, 'request' | 'notify'>, method: string, params: unknown, signal: AbortSignal) => { readonly result: unknown } | undefined | Promise<{ readonly result: unknown } | undefined>
  readonly hears?: (listening: Listening & { readonly connection: Pick<Peer, 'request' | 'notify'> }, payload: unknown) => boolean
  readonly onCall?: (connection: Pick<Peer, 'request' | 'notify'>, method: string, params: unknown) => void
  readonly initialOf?: (listening: Listening) => Promise<readonly Initial[]>
  readonly replayed?: (listening: Listening, payload: unknown) => unknown
  readonly cursors?: CursorStore
}): InterfaceServer {
  type Kept = { readonly cursor: number; readonly args: readonly unknown[]; readonly payload: unknown }
  const held = new Map<Pick<Peer, 'request' | 'notify'>, Map<string, Listening>>()
  const listed = new Map<string, readonly (Listening & { readonly connection: Pick<Peer, 'request' | 'notify'> })[]>()
  const recent = new Map<string, { cursor: number; dropped: number; readonly kept: Kept[] }>()
  const syncing = new Map<Pick<Peer, 'request' | 'notify'>, Map<string, Kept[]>>()
  const epoch = globalThis.crypto.randomUUID().slice(0, 8)
  const cursorOf = (listening: Pick<Listening, 'initial'>, count: number) => (listening.initial === undefined ? String(count) : `${epoch}:${count}`)
  const positions = new Map<Pick<Peer, 'request' | 'notify'>, Map<string, number>>()
  const placeAt = (connection: Pick<Peer, 'request' | 'notify'>, id: string, count: number | undefined) => {
    const placed = positions.get(connection) ?? new Map<string, number>()
    positions.set(connection, placed)
    if (count === undefined) placed.delete(id)
    else placed.set(id, count)
  }
  const tell = (connection: Pick<Peer, 'request' | 'notify'>, listening: Pick<Listening, 'id' | 'initial'>, payload: unknown, count: number) => {
    const prior = positions.get(connection)?.get(listening.id)
    placeAt(connection, listening.id, count)
    connection.notify(onMethod, { id: listening.id, payload, cursor: cursorOf(listening, count), ...(prior === undefined ? {} : { prior: cursorOf(listening, prior) }) } satisfies Heard)
  }
  const queued: (() => void)[] = []
  let start = 0
  let counter = 0
  let ceiling = Number.POSITIVE_INFINITY
  let isBlocked = cursors !== undefined
  const flush = async () => {
    while (queued.length > 0) {
      if (counter >= ceiling) {
        const next = ceiling + cursorBlock
        await cursors?.write(next)
        ceiling = next
      }
      queued.shift()?.()
    }
    isBlocked = false
  }
  let flushing: Promise<void> =
    cursors === undefined
      ? Promise.resolve()
      : (async () => {
          start = counter = (await cursors.read()) ?? 0
          await cursors.write(counter + cursorBlock)
          ceiling = counter + cursorBlock
          await flush()
        })()

  const keyOf = (name: string, event: string) => `${name}\n${event}`

  const isHeard = (listening: Listening & { readonly connection: Pick<Peer, 'request' | 'notify'> }, args: readonly unknown[], payload: unknown) => listening.kind === 'on' && isHeardAt(listening, args, payload) && hears(listening, payload)

  const listeningOf = (params: unknown): Listening => {
    if (!isObject(params) || typeof params['id'] !== 'string' || typeof params['interface'] !== 'string' || typeof params['event'] !== 'string' || (params['kind'] !== 'on' && params['kind'] !== 'before')) throw new RpcError(rpcCodes.invalidParams, `${listenMethod} takes { id, interface, event, kind }.`)
    if (implementations[params['interface']] === undefined) throw new RpcError(rpcCodes.methodNotFound, `This program provides no ${params['interface']}.`)
    return params as Listening
  }

  const positionOf = (after: string | undefined): { readonly count: number; readonly isOwn: boolean } | 'none' | 'gone' => {
    if (after === undefined) return 'none'
    if (/^\d+$/.test(after)) return { count: Number(after), isOwn: false }
    const [at, count, ...rest] = after.split(':')
    if (count === undefined || rest.length > 0 || !/^\d+$/.test(count)) return 'none'
    return at === epoch ? { count: Number(count), isOwn: true } : 'gone'
  }

  const replay = async (connection: Pick<Peer, 'request' | 'notify'>, listening: Listening, after: number) => {
    const missed = (recent.get(keyOf(listening.interface, listening.event))?.kept ?? []).filter((each) => each.cursor > after && isHeard({ ...listening, connection }, each.args, each.payload))
    if (missed.length === 0) return
    const buffered: Kept[] = []
    const list = syncing.get(connection) ?? new Map<string, Kept[]>()
    list.set(listening.id, buffered)
    syncing.set(connection, list)
    try {
      for (const each of missed) tell(connection, listening, replayed === undefined ? each.payload : await replayed(listening, each.payload), each.cursor)
    } finally {
      list.delete(listening.id)
    }
    for (const each of buffered) tell(connection, listening, each.payload, each.cursor)
  }

  const isKept = (listening: Listening, count: number) => {
    const log = recent.get(keyOf(listening.interface, listening.event))
    return count <= (log?.cursor ?? 0) && count >= (log?.dropped ?? 0)
  }

  const sync = async (connection: Pick<Peer, 'request' | 'notify'>, listening: Listening) => {
    const buffered: Kept[] = []
    const list = syncing.get(connection) ?? new Map<string, Kept[]>()
    list.set(listening.id, buffered)
    syncing.set(connection, list)
    const at = recent.get(keyOf(listening.interface, listening.event))?.cursor ?? 0
    try {
      for (const each of await initialOf(listening)) if (isHeard({ ...listening, connection }, each.args, each.payload)) connection.notify(onMethod, { id: listening.id, payload: each.payload } satisfies Heard)
    } catch (error) {
      if (held.get(connection)?.delete(listening.id) === true) listed.clear()
      throw error
    } finally {
      list.delete(listening.id)
    }
    placeAt(connection, listening.id, at)
    connection.notify(syncedMethod, { id: listening.id, cursor: cursorOf(listening, at) })
    for (const each of buffered) tell(connection, listening, each.payload, each.cursor)
  }

  const resume = async (connection: Pick<Peer, 'request' | 'notify'>, listening: Listening, isRepeat: boolean) => {
    if (listening.kind !== 'on') return
    const position = positionOf(listening.after)
    if (listening.initial === undefined) {
      placeAt(connection, listening.id, typeof position === 'object' ? position.count : (recent.get(keyOf(listening.interface, listening.event))?.cursor ?? start))
      if (typeof position !== 'object') return
      const isGone = position.count <= start || position.count < (recent.get(keyOf(listening.interface, listening.event))?.dropped ?? 0)
      if (isGone) {
        placeAt(connection, listening.id, undefined)
        connection.notify(missedMethod, { id: listening.id })
      }
      await replay(connection, listening, isGone ? -1 : position.count)
      return
    }
    if (typeof position === 'object' && position.isOwn && isKept(listening, position.count)) {
      placeAt(connection, listening.id, position.count)
      await replay(connection, listening, position.count)
      return
    }
    if (isRepeat) return
    if (listening.after !== undefined) connection.notify(missedMethod, { id: listening.id })
    await sync(connection, listening)
  }

  const server: InterfaceServer = {
    handler: (connection) => async (method, params, signal) => {
      onCall(connection, method, params)
      if (method === listenMethod) {
        const listening = listeningOf(params)
        await flushing
        await onListen?.(connection, listening)
        const list = held.get(connection) ?? new Map<string, Listening>()
        const previous = list.get(listening.id)
        list.set(listening.id, listening)
        held.set(connection, list)
        listed.clear()
        if (previous?.after !== listening.after || previous === undefined) await resume(connection, listening, previous !== undefined)
        await onHeld(listening)
        const placed = positions.get(connection)?.get(listening.id)
        return listening.initial !== undefined || placed === undefined ? {} : { cursor: cursorOf(listening, placed) }
      }
      if (method === unlistenMethod) {
        const id = isObject(params) ? params['id'] : undefined
        const listening = typeof id === 'string' ? held.get(connection)?.get(id) : undefined
        if (listening !== undefined) onUnlisten?.(connection, listening)
        if (typeof id === 'string' && held.get(connection)?.delete(id) === true) listed.clear()
        if (typeof id === 'string') placeAt(connection, id, undefined)
        return {}
      }
      const extra = await extraMethod?.(connection, method, params, signal)
      if (extra !== undefined) return extra.result
      const dot = method.lastIndexOf('.')
      const implementation = dot === -1 ? undefined : implementations[method.slice(0, dot)]
      const run = implementation === undefined ? undefined : Object.hasOwn(implementation, method.slice(dot + 1)) ? implementation[method.slice(dot + 1)] : undefined
      if (run === undefined) throw new RpcError(rpcCodes.methodNotFound, `This program answers no ${method}.`)
      return (run as (...args: unknown[]) => unknown)(...argumentsOf(run, params, signal))
    },
    emit(name, event, payload, args = []) {
      const give = () => {
        const key = keyOf(name, event)
        const log = recent.get(key) ?? { cursor: 0, dropped: 0, kept: [] }
        counter += 1
        log.cursor = counter
        const kept = { cursor: log.cursor, args, payload }
        log.kept.push(kept)
        if (log.kept.length > keptEvents) log.dropped = log.kept.shift()?.cursor ?? log.dropped
        recent.set(key, log)
        for (const listening of server.listeners(name, event)) {
          if (!isHeard(listening, args, payload)) continue
          const buffered = syncing.get(listening.connection)?.get(listening.id)
          if (buffered === undefined) tell(listening.connection, listening, payload, log.cursor)
          else buffered.push(kept)
        }
      }
      if (!isBlocked && counter < ceiling) return give()
      queued.push(give)
      if (!isBlocked) {
        isBlocked = true
        flushing = flush()
      }
    },
    listeners: (name, event) => {
      const key = `${name}\n${event ?? ''}`
      const known = listed.get(key)
      if (known !== undefined) return known
      const found = [...held].flatMap(([connection, list]) => [...list.values()].filter((each) => each.interface === name && (event === undefined || each.event === event)).map((each) => ({ ...each, connection })))
      listed.set(key, found)
      return found
    },
    closed(connection) {
      if (held.delete(connection)) listed.clear()
      syncing.delete(connection)
      positions.delete(connection)
    },
  }
  return server
}

export type Listener = (payload: never, signal: AbortSignal) => unknown

type Registered = { readonly listening: Listening; readonly joined: Set<{ readonly listener: Listener }>; readonly synced: Synced; cursor: string | undefined; isPending: boolean; sending: Promise<void>; lapse?: { cancel(): void } }

export type Registering = Subscription & { readonly ready: Promise<void> }

export type InterfaceListeners = {
  listen(request: Pick<Peer, 'request'>, listening: Omit<Listening, 'id'>, listener: Listener, synced?: Synced): Registering
  handler(method: string, params: unknown, signal: AbortSignal): { readonly result: unknown } | undefined | Promise<{ readonly result: unknown }>
  started(request: Pick<Peer, 'request'>, caller: string, error?: string): Promise<void>
  replay(request: Pick<Peer, 'request'>): Promise<void>
  followProviders(request: Pick<Peer, 'request'>): Subscription
}

export const unlistenGraceMs = 2000

export function interfaceListeners({ report: reportAll, clock }: { readonly report: (error: unknown) => void; readonly clock?: RpcClock }): InterfaceListeners {
  const registered = new Map<string, Registered>()
  const shared = new Map<string, Registered>()
  const startedMods = new Map<string, string | null>()
  let next = 0
  const sharedKey = ({ interface: name, event, args, matcher, provider }: Omit<Listening, 'id'>) => JSON.stringify([name, event, args ?? [], matcher ?? null, provider ?? null],(_key, value: unknown) => (isObject(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value))
  const report = (error: unknown) => {
    if (!isConnectionGone(error)) reportAll(error)
  }

  const send = (request: Pick<Peer, 'request'>, each: Registered) =>
    request.request(listenMethod, { ...each.listening, ...(each.cursor === undefined ? {} : { after: each.cursor }) } satisfies Listening).then(
      (answer: unknown) => {
        each.isPending = false
        if (each.cursor === undefined && isObject(answer) && typeof answer['cursor'] === 'string') each.cursor = answer['cursor']
      },
      (error: unknown) => {
        each.isPending = (error instanceof RpcError && error.code === rpcCodes.notProvided) || isInstalling(error)
        if (!each.isPending) report(error)
      },
    )

  const tellStarted = (request: Pick<Peer, 'request'>, caller: string, error: string | null) =>
    request.request(startedMethod, { caller, ...(error === null ? {} : { error }) }).then(
      () => undefined,
      (failure: unknown) => {
        if (!(failure instanceof RpcError && failure.code === rpcCodes.methodNotFound)) report(failure)
      },
    )

  const listeners: InterfaceListeners = {
    listen(request, listening, listener, synced = {}) {
      const key = listening.kind === 'on' && listening.initial === undefined ? sharedKey(listening) : undefined
      const each: Registered = (key === undefined ? undefined : shared.get(key)) ?? { listening: { ...listening, id: `${(next += 1)}` }, joined: new Set(), synced, cursor: undefined, isPending: false, sending: Promise.resolve() }
      const mine = { listener }
      each.joined.add(mine)
      each.lapse?.cancel()
      delete each.lapse
      if (!registered.has(each.listening.id)) {
        registered.set(each.listening.id, each)
        if (key !== undefined) shared.set(key, each)
        each.sending = send(request, each)
      }
      return {
        ready: each.sending,
        remove() {
          if (!each.joined.delete(mine) || each.joined.size > 0) return
          const drop = () => {
            delete each.lapse
            registered.delete(each.listening.id)
            if (key !== undefined) shared.delete(key)
            void request.request(unlistenMethod, { id: each.listening.id }).catch(report)
          }
          if (clock === undefined || key === undefined) drop()
          else each.lapse = clock.after(unlistenGraceMs, drop)
        },
      }
    },
    handler(method, params, signal) {
      if (method === missedMethod || method === syncedMethod) {
        const told = isObject(params) ? params : {}
        const each = typeof told['id'] === 'string' ? registered.get(told['id']) : undefined
        if (each === undefined) return undefined
        if (method === syncedMethod && typeof told['cursor'] === 'string') each.cursor = told['cursor']
        void (async () => (method === missedMethod ? each.synced.onMissed?.() : each.synced.onSynced?.()))().catch(report)
        return undefined
      }
      if (method !== onMethod && method !== beforeMethod) return undefined
      const heard = params as Heard
      const each = registered.get(heard.id)
      if (each === undefined) return method === beforeMethod ? Promise.resolve({ result: null }) : undefined
      if (heard.cursor !== undefined) {
        if (heard.prior !== undefined && each.cursor !== undefined && heard.prior !== each.cursor) void (async () => each.synced.onMissed?.())().catch(report)
        each.cursor = heard.cursor
      }
      const answers = [...each.joined].map(({ listener }) => (async () => listener(heard.payload as never, signal))())
      if (method === onMethod) {
        for (const answer of answers) void answer.catch(report)
        return undefined
      }
      return Promise.all(answers).then(([result]) => ({ result: result ?? null }))
    },
    started(request, caller, error) {
      startedMods.set(caller, error ?? null)
      return tellStarted(request, caller, error ?? null)
    },
    async replay(request) {
      await Promise.all([...registered.values()].map((each) => send(request, each)))
      await Promise.all([...startedMods].map(([caller, error]) => tellStarted(request, caller, error)))
    },
    followProviders: (request) =>
      listeners.listen(request, listeningOf(providersInterface, 'on', 'Change', [], undefined), (told: ProvidersChange) => {
        for (const each of registered.values()) if (each.isPending && each.listening.interface === told.interface) void send(request, each)
      }),
  }
  return listeners
}

export function listeningOf(name: string, kind: ListenKind, event: string, args: readonly unknown[], matcher: unknown, options: ListenOptions = {}): Omit<Listening, 'id'> {
  return {
    interface: name,
    event,
    kind,
    ...(args.length === 0 ? {} : { args }),
    ...(matcher === undefined ? {} : { matcher: sentMatcher(matcher) }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.onFailure === undefined ? {} : { onFailure: options.onFailure }),
  }
}

export type ProviderIdentity = { readonly mod: string; readonly program?: string; readonly session?: string; readonly device?: Pick<Device, 'id' | 'name'> | undefined }

export type ForwardedRequest = { readonly method: string; readonly path: string; readonly headers: Readonly<Record<string, string>>; readonly body?: string }

export type ProgramAddress = { readonly url: string; readonly socketPath?: string }

export const forwardPath = '/programs/'

function deviceConnectPath(): string {
  return `${rpcPath}/connect?device`
}

function decodedPart(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch (error) {
    if (error instanceof URIError) return ''
    throw error
  }
}

const unforwardedHeaders = new Set(['host', 'content-length', 'connection', 'authorization'])

const forwardedHeaders = (headers: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(headers).filter(([name]) => !unforwardedHeaders.has(name.toLowerCase())))

export type ListenTo = (kind: ListenKind, event: string, matcher: unknown, listener: Listener, options: ListenOptions) => Registering

export function providerClient(name: string, identity: ProviderIdentity, call: (method: string, args: readonly unknown[]) => Promise<unknown>, listen: ListenTo): Readonly<Record<string, unknown>> {
  return new Proxy(identity, {
    get: (known, key) => {
      if (typeof key !== 'string' || key === 'then') return undefined
      if (key === 'mod' || key === 'program' || key === 'session' || key === 'device') return known[key]
      const event = /^(on|before)([A-Z]\w*)$/.exec(key)
      if (event === null) return (...args: unknown[]) => call(key, args)
      return (...args: unknown[]) => {
        const { matcher, listener, options } = listenerOf<Listener>(name, key, args)
        return listen(event[1] as ListenKind, event[2] ?? '', matcher, listener, options)
      }
    },
  })
}

export type SessionContext = Readonly<Record<string, unknown>>

export type RegisteredSessionOf = (session: string) => RegisteredSession | undefined

export type ToldAt = ReadonlyMap<string, number>

export type { Mail, MailState } from '../session/session.js'
export type MailChange = { readonly state?: MailState; readonly at?: string; readonly handedTo?: number; readonly tries?: number; readonly nextAt?: string; readonly alarmedAt?: string; readonly askedAt?: string } & Partial<DeliveryTimes>
import type { DeliveryTimes, Mail, MailContext, MailState } from '../session/session.js'
import { sessionOfCaller } from './account.js'
import { taskContext, withContext } from './mail-context.js'
import { boardCallEvent, heardBoard, type AskedListener, type BoardDecider, type BoardListener, type Started } from './board-calls.js'

class Undelivered extends Error {}

export class NotTaken extends Error {}

const isRefused = (error: unknown): error is RpcError => error instanceof RpcError && error.code === rpcCodes.refused

export const acceptMs = callDeadline.ms

const serveCaller = 'cmod serve'

export const drainGraceMs = 30_000

export const registerWithinMs = 20_000

const sweepMs = longestMs / 10

const wokenCheckMs = 60_000

const takeRecheckMs = 1_000

const hookChars = 8_000

const stuckMs = 3_600_000

const retryMs = [60_000, 120_000, 240_000, 300_000] as const

const deviceGone: readonly number[] = [rpcCodes.unreached, rpcCodes.notProvided]

export type SessionComputer = {
  timings?: {
    call<Result>(call: string, run: () => Promise<Result>): Promise<Result>
    step<Result>(step: string, run: () => Promise<Result>): Promise<Result>
  }
  sessions(scope: Readonly<Record<string, unknown>>, registeredSession: RegisteredSessionOf, told: ToldAt): readonly SessionData[] | Promise<readonly SessionData[]>
  session(session: SessionId, registeredSession: RegisteredSessionOf, told: ToldAt, by?: string): SessionData | undefined | Promise<SessionData | undefined>
  launchedAt?(session: SessionId): number | undefined
  unstarted?(session: SessionId): SessionData | undefined
  status(session: SessionId, told: ToldAt): Pick<SessionData, 'process' | 'waitingFor'> | Promise<Pick<SessionData, 'process' | 'waitingFor'>>
  asks(session: SessionId): Pick<NonNullable<SessionData['waitingFor']>, 'question' | 'choices'> | undefined
  readQuestion(session: SessionId): Promise<void>
  answer(session: SessionId, answer: QuestionAnswer): Promise<void>
  search(text: string, options: Readonly<Record<string, unknown>>): unknown
  indexed(session: SessionId): Promise<void>
  read(session: SessionId, part: string, options: Readonly<Record<string, unknown>>, registeredSession: RegisteredSessionOf): unknown
  export(session: SessionId, options: ExportOptions, context: SessionContext, signal?: AbortSignal): Promise<SessionExport>
  import: (from: { readonly paths: readonly string[]; readonly cwd?: string; readonly id?: string; readonly title?: string }, context: SessionContext) => Promise<{ readonly session: SessionId }>
  unheld(session: SessionId, action: string, input: unknown, context: SessionContext, registeredSession: RegisteredSessionOf): Promise<unknown>
  visit(session: SessionId, at: string, registeredSession: RegisteredSessionOf): Promise<void>
  remove(session: SessionId, context: SessionContext, registeredSession: RegisteredSessionOf): Promise<void>
  stop(session: SessionId, end: SessionEnd): Promise<boolean>
  restart(session: SessionId, context: SessionContext, registeredSession: RegisteredSessionOf): Promise<void>
  open(session: SessionId, context: SessionContext, registeredSession: RegisteredSessionOf, prompt?: string): Promise<SessionProcess>
  start(task: SessionStartWire): Promise<TaskData>
  release(session: SessionId, end: SessionEnd): Promise<void>
  /** Keeps the release of a session whose starter ended, which stops it once its turn and its background work are done. */
  restWithStarter(session: SessionId, end: SessionEnd, starter: SessionId): Promise<void>
  restsWith(session: SessionId): SessionId | undefined
  keepMarks(session: SessionId, marks: { readonly pinned?: boolean; readonly resting?: boolean }): Promise<void>
  choose(session: SessionId, chosen: ChosenSettings, context: SessionContext, registeredSession: RegisteredSessionOf): Promise<{ readonly note: string } | null>
  repository(folder: string): Promise<(Pick<SessionData, 'repository' | 'repositoryUrl' | 'root'> & { readonly isGuarded?: true }) | null>
  keepRepository(session: SessionId, repositoryUrl: string, isUpdate: boolean, root?: string): Promise<void>
  forgetRepository(session: SessionId, told: string | undefined): Promise<void>
  starter(pid: number, registered?: ReadonlyMap<number, SessionId>): Promise<SessionId | undefined>
  ended(session: SessionId, askedAt: number): Promise<Pick<SessionData, 'isRunning' | 'waitingFor'> & { readonly status?: ProcessStatus; readonly isMessageShown?: boolean }>
  agentOf(session: SessionId, forkedFrom?: SessionId): string
  joinAgent(session: SessionId, previous: SessionId): string
  nameAgent(session: SessionId, name: string): string
  adoptAgent(session: SessionId, agent: string): void
  joinBranch(session: SessionId, parent: SessionId): string
  isBranch(session: SessionId): boolean
  isSingleInstance(agentType: string, cwd: string): boolean
  agentSessions(agent: string): readonly SessionId[]
  boardListeners(session: SessionId): readonly BoardListener[]
  keepBoardListeners(branch: SessionId, listeners: readonly BoardListener[]): void
  boardDeciders(session: SessionId): readonly BoardDecider[]
  keepBoardDeciders(session: SessionId, deciders: readonly BoardDecider[]): void
  ranOn(session: SessionId): SessionDevice | undefined
  newestElsewhere(agent: string): SessionId | undefined
  ran(session: SessionId, root: string): Promise<void>
  queue(mail: Omit<Mail, 'id' | 'to' | 'deliveredAt' | 'failure' | 'via' | 'context'> & { readonly context?: MailContext }): Promise<MailId>
  queuedAs(key: string): Promise<MailId | undefined>
  amend(id: MailId, fields: { readonly session?: SessionId; readonly via?: readonly SessionId[]; readonly text?: string; readonly type?: Mail['type'] }): Promise<void>
  queued(session: SessionId): Promise<readonly Mail[]>
  queuedSessions(): Promise<readonly SessionId[]>
  stated(id: MailId, change: MailChange): Promise<void>
  delivered(id: MailId, at: string): Promise<void>
  failed(id: MailId, failure: string): Promise<void>
  discarded(id: MailId, reason: string, at: string): Promise<void>
  mail(session: SessionId, options: { readonly last?: number; readonly id?: MailId }): Promise<readonly Mail[]>
  keepTask(task: StartedTask): Promise<void>
  profileOf(session: SessionId): string | undefined
  keepProfile(session: SessionId, profile: string): Promise<void>
  keepStart(session: SessionId, started: { readonly by?: SessionId; readonly parent?: SessionId; readonly task?: string; readonly openedBy?: string }): Promise<void>
  moveTask(child: SessionId, move: (task: KeptTask) => TaskMove | undefined, sentAt: string): Promise<MovedTask | undefined>
  startRound(child: SessionId, sentAt: string): Promise<KeptTask | undefined>
  acknowledge(child: SessionId, reason: string): Promise<boolean>
  cancelWake(child: SessionId, reason: string): Promise<boolean>
  tasks(scope: TaskScope): Promise<readonly KeptTask[]>
  pauseTask(child: SessionId, pausedWith: SessionId | null): Promise<void>
  forgetParent(child: SessionId): Promise<void>
  keepSession(session: SessionId, at: string): Promise<void>
  moveSession(session: SessionId, change: SessionChange): Promise<void>
  endSession(session: SessionId, end: SessionEnd): Promise<void>
  keptSessions(session?: SessionId): Promise<readonly KeptSession[]>
  startedBy(session: SessionId): Promise<SessionId | undefined>
  keepClaim(kept: KeptClaim): Promise<void>
  claims(): Promise<readonly KeptClaim[]>
  claimsOf(session: SessionId, agent: string): Promise<readonly string[]>
  dropClaims(claims: readonly string[]): Promise<void>
}

export type SessionDevice = Pick<Device, 'id' | 'name'>

export type KeptClaim = { readonly session: SessionId; readonly task: string; readonly claim?: BoardClaim | undefined; readonly leaseMs: number }

export type KeptSession ={ readonly session: SessionId; readonly isTurnOpen: boolean; readonly pausedWith?: SessionId; readonly continuations: number; readonly continuedAt?: string; readonly at: string; readonly end?: SessionEnd }

export type SessionChange = { readonly isTurnOpen?: boolean; readonly pausedWith?: SessionId | null; readonly continuations?: number; readonly continuedAt?: string }

export type TaskState = 'running' | 'waiting' | 'answered' | 'failed' | 'stopped' | 'ended' | 'lost'

export type StartedTask = { readonly child: SessionId; readonly parent: SessionId; readonly title: string; readonly openedAt: string; readonly device?: DeviceId; readonly isForeground?: true }

export type KeptTask = StartedTask & { readonly status: TaskState; readonly at: string; readonly round: number; readonly acknowledged: boolean; readonly pausedWith?: SessionId; readonly key?: string; readonly wake?: MailId; readonly wakeText?: string; readonly wakeDeliveredAt?: string; readonly held?: SettledTurn }

export type SettledTurn = { readonly status: 'answered' | 'failed' | 'stopped'; readonly body: string }

export type TaskMove = { readonly status: TaskState; readonly key?: string; readonly wake?: string; readonly fromAgent?: string; readonly held?: SettledTurn }

export type MovedTask = { readonly task: KeptTask; readonly isChanged: boolean; readonly mail?: MailId }

export type TaskScope = { readonly parent: SessionId } | { readonly child: SessionId } | { readonly pausedWith: SessionId } | { readonly isElsewhere: true } | { readonly isOpen: true; readonly of: SessionId } | { readonly isOwed: true; readonly of: SessionId }

export const settledTasks: readonly TaskState[] = ['answered', 'failed', 'stopped', 'ended', 'lost']

const loggedActions: readonly string[] = ['reload', 'restart']

const pidActions: readonly string[] = ['open', 'send', ...loggedActions]

const closedTasks: readonly TaskState[] = ['stopped', 'ended']

export const openTasks: readonly TaskState[] = ['running', 'waiting']

const answeredTasks: readonly TaskState[] = ['answered', 'failed', 'stopped']

export type SessionRouting = {
  readonly routes: RpcRoutes
  readonly interfaces: InterfaceServer
  readonly providers: Pick<ProviderRouting, 'list' | 'call' | 'hear'>
  unreached(lost: readonly SessionId[]): void
  readonly works: (session: SessionId) => Promise<boolean>
  /** Pauses the tasks of a session that stopped because its starter ended. */
  pauseTasksOf(session: SessionId, by?: string): Promise<void>
  readonly turnOf: (session: string) => { readonly isOpen: boolean; readonly endedAt: number | undefined } | undefined
  registeredSession: RegisteredSessionOf
  registeredSessions(): readonly RegisteredSession[]
  started(session: SessionId, pid: number): Promise<void>
  computerViewMods(): Promise<readonly string[]>
  restore(): Promise<void>
  restoreSession(session: SessionId): Promise<SessionProcess>
  didNotStart(session: SessionId, why: string): Promise<void>
  shownAt(session: SessionId): number | undefined
  heldFor(session: SessionId): readonly string[]
  read(session: SessionId): Promise<SessionData | undefined>
  heldAgent(session: SessionId): Promise<string | undefined>
  drain(session: SessionId): Promise<void>
  reword(session: SessionId, mail: MailId, rewrite: (text: string) => string): Promise<boolean>
  ownerHolds(session: SessionId): Promise<boolean | 'unknown' | undefined>
  call<Result>(session: SessionId, action: string, input: unknown, context?: SessionContext): Promise<Result>
  changed(change: SessionsChange): void
  ask(name: string, event: string, payload: unknown, after: ModSession['clock']['after'], session?: SessionId): Promise<unknown[]>
  resolvedSession(id: SessionId): SessionId
  actingAs(session: SessionId): SessionId
  agentOf(id: SessionId): string
  changeWork(): { readonly calls: number; readonly ms: number; readonly status: { readonly calls: number; readonly waitMs: number; readonly maxWaitMs: number; readonly buildMs: number; readonly maxHandleMs: number; readonly maxQueueMs: number; readonly maxBuildMs: number; readonly maxTransitMs: number; readonly maxPluginQueueMs: number; readonly maxPluginHopMs: number; readonly maxPluginFetchMs: number } }
  callWork(): readonly { readonly key: string; readonly count: number }[]
  methodWork(): readonly MethodWork[]
  carryWork(): readonly { readonly key: string; readonly count: number }[]
  close(): void
}

export const sessionActions = ['send', 'abort', 'end', 'fork', 'startTask', 'callTool', 'usage', 'surfaces', 'commands', 'visit', 'delete', 'compact', 'startBackgroundTask', 'reload', 'restart', 'forkSession', 'update', 'open', 'release', 'draft', 'hooks', 'move', 'answer'] as const

export const showLeaseMs = 16_000

const readingActions: readonly string[] = ['usage', 'surfaces', 'commands', 'hooks', 'draft']

const unsaidCaller = () => new RpcError(rpcCodes.invalidParams, 'Say who does this: name the account, and for a person the act, as {"account":"person","by":"press"}', { code: 'unsaid_caller', status: 400 })

function senderOfAccount(method: string, named: unknown): typeof Person | undefined {
  if (!isObject(named)) throw unsaidCaller()
  const { account, by } = named
  const isActed = by === 'press' || by === 'type' || (by === 'view' && method === 'visit')
  if (typeof account !== 'string' || account === '' || (account === Person && !isActed)) throw unsaidCaller()
  if (account.startsWith('test+')) throw new RpcError(rpcCodes.invalidParams, 'A test user changes nothing real', { code: 'forbidden', status: 403 })
  return account === Person ? Person : undefined
}

function actedCall(action: string, input: unknown, context: Readonly<Record<string, unknown>>): readonly [unknown, Readonly<Record<string, unknown>>] {
  if (readingActions.includes(action)) return [input, context]
  const message = action === 'send' && isObject(input) ? input : undefined
  const own = message !== undefined && isObject(message['as']) ? message['as'] : undefined
  const as = own ?? context['as']
  const sender = senderOfAccount(action, as)
  if (message?.['as'] === Person && sender !== Person) throw unsaidCaller()
  return [own === undefined ? input : { ...message, as: sender }, { ...context, as }]
}

const minLeaseMs = 3000

function questionAnswerOf(input: unknown): QuestionAnswer {
  if (isObject(input) && typeof input['question'] === 'string') {
    const { question, choice, text } = input
    if (typeof choice === 'number' && text === undefined) return { question, choice }
    if (typeof text === 'string' && text.trim() !== '' && choice === undefined) return { question, text }
  }
  throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.answer takes { question, choice } or { question, text }: the question as waitingFor.question reads it, and the index of one of waitingFor.choices or words that decline it.`)
}

export function sessionEnd(reason: EndReason, at: number, by?: string, message?: string): SessionEnd {
  return { reason, at: new Date(at).toISOString(), ...(by === undefined ? {} : { by }), ...(message === undefined ? {} : { message }), exitCode: null, signal: null }
}

export async function findSession(ask: (method: string, args: readonly unknown[]) => Promise<unknown>, id: string, scope: ListOptions = {}): Promise<SessionData | undefined> {
  const isAnswer = (error: unknown, code: number) => error instanceof RpcError && error.code === code
  try {
    return ((await ask('session', [id])) as SessionData | null) ?? undefined
  } catch (error) {
    if (isAnswer(error, rpcCodes.notHeld)) return undefined
    if (!isAnswer(error, rpcCodes.methodNotFound)) throw error
  }
  return ((await ask('sessions', [{ everyProject: true, ...scope }])) as readonly SessionData[]).find((each) => each.id === id)
}

export function routeSessions({
  computer,
  device,
  now,
  after,
  report,
  note = () => undefined,
  aliases = [],
  programs,
  terminals,
  terminalRecords,
  files,
  database,
  log,
  board,
  workspace,
  telemetry,
  agents,
  mods,
  onProvidersChange = () => undefined,
  onIntake = () => undefined,
  onMail = () => undefined,
  onStuck,
  onTurn = () => undefined,
  onAnswering = () => undefined,
  onPrompt = () => undefined,
  onFilesWatched = () => undefined,
  onHandedToHook = () => undefined,
  cursors,
}: {
  readonly computer: SessionComputer
  readonly device: () => Promise<Pick<Device, 'id' | 'name'>>
  readonly now: () => number
  readonly after: ModSession['clock']['after']
  readonly report: (error: unknown) => void
  readonly note?: (text: string) => void
  readonly aliases?: readonly string[]
  readonly programs?: ProgramReach
  readonly terminals?: SessionTerminals
  readonly terminalRecords?: (session: SessionId) => TerminalRecord | undefined
  readonly files?: Implementation
  readonly board?: Implementation
  readonly database?: Implementation
  readonly log?: Implementation
  readonly workspace?: Implementation
  readonly telemetry?: Implementation
  readonly agents?: Implementation
  readonly mods?: { readonly implementation: Implementation; changed(part: StorePart): Promise<void> }
  readonly onProvidersChange?: (name: string, device?: Pick<Device, 'id' | 'name'>) => void | Promise<void>
  readonly onIntake?: (mail: Mail) => void
  readonly onMail?: (mail: Mail) => void
  readonly onStuck?: (mail: Mail) => Promise<void>
  readonly onTurn?: (session: SessionId, change: 'ended' | 'status', isTurnOpen?: boolean) => void
  readonly onAnswering?: (session: SessionId, unsent: readonly string[]) => void
  /** Says a turn of the session starts, and whether a message, a person, or another session asks for it. */
  readonly onPrompt?: (session: SessionId, isAsked: boolean) => void
  readonly onFilesWatched?: () => void | Promise<void>
  readonly onHandedToHook?: (session: SessionId) => void
  readonly cursors?: CursorStore
}): SessionRouting {
  type Registration = RegisteredSession & { readonly connection: Pick<Peer, 'request' | 'notify'>; readonly told: SessionStatus; readonly toldAt: number; readonly isEnded?: true }
  const registrations = new Map<Pick<Peer, 'request' | 'notify'>, Registration>()
  const silentUntil = new WeakMap<object, Map<string, number>>()
  const lastTurns = new Map<string, NonNullable<Told['lastTurn']>>()
  const toldUrls = new Map<string, string>()
  const registrationOf = (session: string) => [...registrations.values()].find((registration) => registration.session === session)
  const runningCopiesOf = (session: SessionId): readonly Registration[] => {
    if (computer.isBranch(session)) return []
    const copies = [...registrations.values()].filter((registration) => computer.isBranch(registration.session))
    if (copies.length === 0) return []
    const agent = computer.agentOf(session)
    return copies.filter((copy) => computer.agentOf(copy.session) === agent)
  }
  const isOfAgent = (session: SessionId | undefined, copy: SessionId) => session !== undefined && computer.agentOf(session) === computer.agentOf(copy)
  const hearsSession = ({ args, matcher, connection }: Listening & { readonly connection: Pick<Peer, 'request' | 'notify'> }, session: SessionId) =>
    !computer.isBranch(session) || args?.[0] === session || (isObject(matcher) && (matcher as Readonly<Record<string, unknown>>)['session'] === session) || isOfAgent(registrations.get(connection)?.session, session)
  const hearsInbox = (listening: Listening & { readonly connection: Pick<Peer, 'request' | 'notify'> }, payload: unknown) => {
    const session = registrations.get(listening.connection)?.session
    if (listening.interface !== boardInterface || session === undefined || !isObject(payload) || payload['type'] !== 'inbox.changed') return true
    const heard = payload['payload']
    return isObject(heard) && [session, computer.agentOf(session)].some((each) => heard['reader'] === `person+${each}`)
  }
  const draining = new WeakSet<Registration['connection']>()
  const callsOf = new Map<Registration['connection'], Set<Promise<unknown>>>()
  const isDraining = (registration: Registration | undefined) => registration !== undefined && draining.has(registration.connection)
  const drain = async (session: SessionId) => {
    const registration = registrationOf(session)
    if (registration === undefined) return
    draining.add(registration.connection)
    if (registration.acceptsMail !== true) return
    const settled = async () => {
      for (let calls = callsOf.get(registration.connection); calls !== undefined && calls.size > 0; calls = callsOf.get(registration.connection)) await Promise.allSettled(calls)
    }
    await Promise.race([settled(), new Promise<void>((resolve) => after(drainGraceMs, resolve))])
  }
  const toldAt = (): ToldAt => new Map([...registrations.values()].map((registration) => [registration.session, registration.toldAt]))
  const registeredSession: RegisteredSessionOf = (session) => {
    const registration = registrationOf(session)
    return registration === undefined ? undefined : { session: registration.session, project: registration.project, cwd: registration.cwd, ...(registration.agentType === undefined ? {} : { agentType: registration.agentType }) }
  }
  const forget = (connection: Pick<Peer, 'request' | 'notify'>) => {
    const registration = registrations.get(connection)
    if (registration === undefined) return
    registrations.delete(connection)
    heardCalls?.moved()
    toldShown.delete(registration.session)
    if (registrationOf(registration.session) === undefined) relisted(registration.session)
    changed({ session: registration.session, part: 'running' })
    if (Object.keys(registration.told).length > 0) changed({ session: registration.session, part: 'status' })
    if (registration.isHeadless !== true) after(lossGraceMs, () => void lost(registration.session).catch(report))
    if (registration.isEnded === true && registrationOf(registration.session) === undefined) afterPending(registration.session, () => forgetSession(registration.session))
  }
  const forgetAll = (session: SessionId) => {
    for (const [connection, registration] of registrations) if (registration.session === session) forget(connection)
  }
  const names =[sessionsInterface, ...aliases]

  type Held = { readonly task: string; readonly claim: BoardClaim | undefined; readonly leaseMs: number }
  const held = new Map<SessionId, Held>()

  const epoch = globalThis.crypto.randomUUID().slice(0, 8)
  let dropped = 0
  const lifeEpoch = () => (dropped === 0 ? epoch : `${epoch}.${dropped.toString(36)}`)
  const counts = new Map<string, { readonly epoch: string; readonly count: number }>()
  const kept = new Map<string, SequencedChange[]>()

  const emitting = new Map<string, Promise<void>>()
  const emittingStatus = new Map<string, Promise<void>>()
  const latestStatus = new Map<string, { readonly count: number; readonly status: SessionStatusData }>()
  const replaying = new WeakMap<object, Promise<unknown>>()
  const building = { calls: 0, ms: 0 }
  const statusWork = { calls: 0, waitMs: 0, maxWaitMs: 0, buildMs: 0, maxHandleMs: 0, maxQueueMs: 0, maxBuildMs: 0, maxTransitMs: 0, maxPluginQueueMs: 0, maxPluginHopMs: 0, maxPluginFetchMs: 0 }
  const statusHeardAt = new Map<string, number>()
  const emitChange = (change: SequencedChange) => {
    const count = Sequence.countOf(change.sequence)
    if (change.status !== undefined) latestStatus.set(change.session, { count, status: change.status })
    const newer = latestStatus.get(change.session)
    if (change.data !== undefined && change.data !== null && newer !== undefined && newer.count > count) change = { ...change, data: withStatusFields(change.data, newer.status) as SessionData }
    kept.set(change.session, [...(kept.get(change.session) ?? []), change].slice(-keptChanges))
    for (const name of names) interfaces.emit(name, 'Change', change, [change.session])
  }
  const isWanted = (change: SequencedChange) => payloadParts.includes(change.part) && names.some((name) => interfaces.listeners(name, 'Change').some((listening) => listening.kind === 'on' && isHeardAt(listening, [change.session], change) && wantsPart(listening, change.part)))
  let stamped = 0
  const builds = new Map<string, { readonly stamp: number; readonly built: Promise<Pick<SessionsChange, 'data'>> }>()
  const dataOf = (session: SessionId, stamp: number | undefined): Promise<Pick<SessionsChange, 'data'>> => {
    const shared = builds.get(session)
    if (stamp !== undefined && shared !== undefined && shared.stamp >= stamp) return shared.built
    const built = (async () => {
      const found = await computer.session(session, registeredSession, toldAt(), 'dataOf')
      return found === undefined ? {} : { data: await viewOf(found) }
    })()
    builds.set(session, { stamp: stamped, built })
    return built
  }
  const payloadOf = async ({ session, part }: SequencedChange, stamp?: number): Promise<Pick<SessionsChange, 'data' | 'status'>> => {
    const startedAt = now()
    try {
      if (part === 'status') return { status: statusDataOf(withStatus({ id: session, ...(await computer.status(session, toldAt())) }, registrationOf(session))) }
      return await dataOf(session, stamp)
    } finally {
      building.calls += 1
      building.ms += now() - startedAt
    }
  }
  const afterPending = (session: string, emit: () => Promise<void> | void, lane = emitting) => {
    const next = (lane.get(session) ?? Promise.resolve()).then(emit)
    const done = next.finally(() => void (lane.get(session) === done && lane.delete(session)))
    lane.set(session, done)
  }

  const changed = ({ session, part }: SessionsChange) => {
    if (part === 'status') onTurn(session, 'status', registrationOf(session)?.told.status !== 'ready')
    const life = counts.get(session) ?? { epoch: lifeEpoch(), count: 0 }
    const count = life.count + 1
    counts.set(session, { epoch: life.epoch, count })
    const change: SequencedChange = { session, part, sequence: Sequence.of(life.epoch, count) }
    const stamp = (stamped += 1)
    const heardAt = part === 'status' ? (statusHeardAt.get(session) ?? now()) : 0
    if (part === 'status') statusHeardAt.delete(session)
    const changedAt = now()
    const counted = (emit: () => Promise<void> | void) => async () => {
      const startedAt = now()
      await emit()
      if (part !== 'status') return
      const waitMs = startedAt - heardAt
      statusWork.calls += 1
      statusWork.waitMs += waitMs
      statusWork.maxWaitMs = Math.max(statusWork.maxWaitMs, waitMs)
      statusWork.buildMs += now() - startedAt
      statusWork.maxHandleMs = Math.max(statusWork.maxHandleMs, changedAt - heardAt)
      statusWork.maxQueueMs = Math.max(statusWork.maxQueueMs, startedAt - changedAt)
      statusWork.maxBuildMs = Math.max(statusWork.maxBuildMs, now() - startedAt)
    }
    const lane = part === 'status' ? emittingStatus : emitting
    if (isWanted(change))
      afterPending(
        session,
        counted(async () =>
          emitChange({
            ...change,
            ...(await payloadOf(change, stamp).catch((error: unknown) => {
              report(error)
              return {}
            })),
          }),
        ),
        lane,
      )
    else if (lane.has(session)) afterPending(session, counted(() => emitChange(change)), lane)
    else void counted(() => emitChange(change))()
    if ((part === 'status' || part === 'running') && computer.isBranch(session)) {
      const instance = computer.agentSessions(computer.agentOf(session)).find((each) => registrationOf(each) !== undefined)
      if (instance !== undefined) changed({ session: instance, part: 'status' })
    }
    if (part === 'status' || part === 'running' || part === 'tasks' || part === 'mail') void moveTaskOf(session).catch(report)
    if (part === 'status' || part === 'running') void notified(session).catch(report)
    if (part === 'running' && held.get(session)?.claim !== undefined) void settle(session).catch(report)
  }

  const latestOf = (session: string) => Sequence.of(counts.get(session)?.epoch ?? lifeEpoch(), counts.get(session)?.count ?? 0)

  const missedSince = (session: string, after: unknown): readonly SequencedChange[] | undefined => {
    const life = counts.get(session) ?? { epoch: lifeEpoch(), count: 0 }
    if (!Sequence.is(after) || Sequence.epochOf(after) !== life.epoch) return undefined
    const since = Sequence.countOf(after)
    const latest = life.count
    if (since > latest) return undefined
    const held = kept.get(session) ?? []
    if (latest - since > held.length) return undefined
    return held.filter((each) => Sequence.countOf(each.sequence) > since)
  }

  const exit = new AbortController()
  const unlessExiting = (listed: Promise<void> | undefined) =>
    new Promise<null>((resolve, reject) => {
      const answer = () => resolve(null)
      if (listed === undefined || exit.signal.aborted) answer()
      else exit.signal.addEventListener('abort', answer, { once: true })
      void listed?.then(answer, reject).finally(() => exit.signal.removeEventListener('abort', answer))
    })

  const store: Implementation = {
    changed: (part: unknown) => {
      if (!(storeParts as readonly unknown[]).includes(part)) throw new RpcError(rpcCodes.invalidParams, `${storeInterface}.changed takes the part a writer stored: ${storeParts.join(', ')}.`)
      const listed = mods?.changed(part as StorePart)
      interfaces.emit(storeInterface, 'Change', { part: part as StorePart } satisfies StoreChange)
      return unlessExiting(listed)
    },
  }

  const programChanges: Implementation = {
    changed: async (mod: unknown, program: unknown) => {
      if (typeof mod !== 'string' || typeof program !== 'string') throw new RpcError(rpcCodes.invalidParams, `${programsInterface}.changed takes the mod and the program whose instance file changed.`)
      interfaces.emit(programsInterface, 'Change', { mod, program } satisfies ProgramsChange)
      await providers.programChanged(mod, program)
      return unlessExiting(mods?.changed('mods'))
    },
  }

  const reachOf = () => {
    if (programs === undefined) throw new RpcError(rpcCodes.methodNotFound, `${programsInterface} reaches a mod's programs only in cmod serve.`)
    return programs
  }
  const addressHere = async (mod: string, program: string) => {
    const reach = reachOf()
    const instance = await instanceAt(reach.files, `${instanceFolder(reach.store, mod)}/${program}.json`)
    const address = isObject(instance) && typeof instance['address'] === 'string' ? instance['address'] : undefined
    return address === undefined || (await reach.hasExited(mod, program)) ? undefined : address
  }
  const programsOn = async (asked: string) => {
    const found = (await providers.list(programsInterface)).find((each) => each.device !== undefined && (each.device.id === asked || each.device.name === asked))
    if (found?.device === undefined) throw new RpcError(rpcCodes.invalidParams, `cmod reaches no device ${asked}.`)
    return { ...found, device: found.device }
  }
  const programMethods = {
    running: async (mod: string, program: string) => (await addressHere(mod, program)) !== undefined,
    fetch: async (mod: string, program: string, request: ForwardedRequest) => {
      const address = await addressHere(mod, program)
      if (address === undefined) return { status: 503, text: JSON.stringify({ error: `${mod}'s ${program} program does not run on ${(await device()).name}.` }) }
      const { url, socketPath } = httpAddressOf(address)
      return reachOf().fetch(`${url}${request.path}`, { method: request.method, headers: forwardedHeaders(request.headers), ...(request.body === undefined ? {} : { body: request.body }), ...(socketPath === undefined ? {} : { socketPath }) })
    },
    devices: async (mod: string, program: string) => {
      const here = (await device()).id
      const running = await Promise.all(
        (await providers.list(programsInterface)).map(async ({ device: on, ...each }) => {
          if (on === undefined) return []
          const runs = on.id === here ? await programMethods.running(mod, program) : await providers.call({ interface: programsInterface, method: 'running', args: [mod, program], ...each, device: on }).then((answer) => answer === true, (error: unknown) => (report(new Error(`cmod could not ask ${on.name} whether ${mod}'s ${program} program runs there: ${messageOf(error)}`)), false))
          return runs ? [{ id: on.id, name: on.name }] : []
        }),
      )
      return running.flat()
    },
    forward: async (mod: string, program: string, asked: string): Promise<ProgramAddress> => {
      const target = await programsOn(asked)
      if (target.device.id === (await device()).id) {
        const address = await addressHere(mod, program)
        if (address === undefined) throw new RpcError(rpcCodes.invalidParams, `${mod}'s ${program} program does not run on ${target.device.name}.`)
        return httpAddressOf(address)
      }
      return { url: `http://localhost${forwardPath}${[target.device.id, mod, program].map(encodeURIComponent).join('/')}`, socketPath: serveSocketPath(reachOf().store) }
    },
  }
  const programMethodOf = (method: string) => {
    const name = method.startsWith(`${programsInterface}.`) ? method.slice(programsInterface.length + 1) : undefined
    return name !== undefined && Object.hasOwn(programMethods, name) ? programMethods[name as keyof typeof programMethods] : undefined
  }
  const answerProgram = async (connection: RpcConnection, method: string, run: NonNullable<ReturnType<typeof programMethodOf>>, params: unknown) => {
    const [mod, program, ...rest] = Array.isArray(params) ? (params as unknown[]) : []
    if (typeof mod !== 'string' || typeof program !== 'string') throw new RpcError(rpcCodes.invalidParams, `${method} takes the mod and its program first.`)
    const asking = providers.providerOn(connection)
    if (asking !== undefined && asking.mod !== cmodPluginName && asking.mod !== mod) throw new RpcError(rpcCodes.invalidParams, `${asking.mod} reaches only its own programs, so it cannot reach ${mod}'s ${program}.`)
    return { result: await (run as (...args: unknown[]) => Promise<unknown>)(mod, program, ...rest) }
  }
  const forwarded = async (request: RpcHttpRequest): Promise<RpcHttpAnswer> => {
    const rest = request.path.slice(forwardPath.length)
    const query = rest.indexOf('?')
    const [rawDevice, rawMod, rawProgram, ...path] = (query === -1 ? rest : rest.slice(0, query)).split('/')
    const [device, mod, program] = [rawDevice, rawMod, rawProgram].map((part) => (part === undefined ? undefined : decodedPart(part)))
    if (device === undefined || device === '' || mod === undefined || mod === '' || program === undefined || program === '') return { status: 404, json: { error: `cmod serve forwards nothing at ${forwardPath}${rest}. An address is ${forwardPath}<device>/<mod>/<program>.` } }
    try {
      const on = await programsOn(device)
      const sent: ForwardedRequest = { method: request.method, path: `/${path.join('/')}${query === -1 ? '' : rest.slice(query)}`, headers: request.headers, ...(request.method === 'GET' || request.method === 'HEAD' ? {} : { body: await request.text() }) }
      const answer = (await providers.call({ interface: programsInterface, method: 'fetch', args: [mod, program, sent], ...on })) as { readonly status: number; readonly text: string }
      return { status: answer.status, body: answer.text }
    } catch (error) {
      return { status: 502, json: { error: `cmod serve could not reach ${mod}'s ${program} program on another device: ${messageOf(error)}` } }
    }
  }

  const isServed = (name: string) => name === storeInterface || name === programsInterface || (files !== undefined && name === filesInterface) || (board !== undefined && name === boardInterface) || (database !== undefined && name === databaseInterface) || (log !== undefined && name === logInterface) || (workspace !== undefined && name === workspaceInterface) || (telemetry !== undefined && name === telemetryInterface) || (agents !== undefined && name === agentsInterface) || (mods !== undefined && name === modsInterface)

  const endOf = (reason: EndReason, by?: string, message?: string): SessionEnd => sessionEnd(reason, now(), by, message)

  const endMessageOf = (input: unknown) => (isObject(input) && typeof input['message'] === 'string' && input['message'] !== '' ? input['message'] : undefined)

  const callerOf = (context: SessionContext) => (typeof context['caller'] === 'string' ? context['caller'] : undefined)

  const resolvedSession = (id: SessionId): SessionId => {
    if (!agentIdPattern.test(id)) return id
    const sessions = computer.agentSessions(id)
    const instance = sessions.find((each) => registrationOf(each) !== undefined) ?? sessions[0]
    if (instance === undefined) throw new RpcError(rpcCodes.notHeld, `No agent ${id} on this computer.`)
    return instance
  }

  type RunningElsewhere = { readonly session: SessionData; readonly ask: (method: string, args: readonly unknown[]) => Promise<unknown> }
  const runningElsewhere = async (named: string, unasked: (provider: ProviderIdentity, error: unknown) => void): Promise<readonly RunningElsewhere[]> => {
    const here = (await device()).id
    const found: RunningElsewhere[] = []
    for (const provider of await providers.list(sessionsInterface)) {
      if (provider.device?.id === undefined || provider.device.id === here) continue
      const ask = (method: string, args: readonly unknown[]) => providers.call({ interface: sessionsInterface, method, args, ...provider })
      const listed = await ask('sessions', [{ everyProject: true, running: true }]).catch((error: unknown) => (unasked(provider, error), []))
      for (const other of Array.isArray(listed) ? (listed as readonly SessionData[]) : []) if ((other.agent === named || other.id === named) && other.isRunning) found.push({ session: other, ask })
    }
    return found
  }

  const agentElsewhere = async (asked: SessionId): Promise<RunningElsewhere | undefined> => {
    if (computer.agentSessions(asked).some((each) => registrationOf(each) !== undefined)) return undefined
    const [found] = await runningElsewhere(asked, (provider, error) => report(new Error(`cmod could not ask ${nameOf(provider)} whether agent ${asked} runs there, so it reaches the agent on this computer: ${messageOf(error)}`)))
    return found
  }

  const newestElsewhere = (asked: SessionId): SessionId | undefined =>
    agentIdPattern.test(asked) && !computer.agentSessions(asked).some((each) => registrationOf(each) !== undefined) ? computer.newestElsewhere(asked) : undefined

  const moved = new Set<string>()
  const moveSingleInstance = async (session: SessionId, agentType: string, cwd: string, pid: number | undefined) => {
    if (computer.isBranch(session)) return
    if (!computer.isSingleInstance(agentType, cwd)) return
    const agent = computer.nameAgent(session, agentType)
    if (agent !== agentIdOfName(agentType)) return
    const started = `${session} ${pid ?? ''}`
    if (moved.has(started)) return
    moved.add(started)
    const here = await device()
    const input = { message: `${agentType} moved to ${here.name}:${cwd}` }
    const context = { caller: session }
    for (const other of computer.agentSessions(agent)) if (other !== session && registrationOf(other) !== undefined) await call(other, 'end', input, context).catch(report)
    const elsewhere = await runningElsewhere(agent, (provider, error) => report(new Error(`cmod could not ask ${nameOf(provider)} whether ${agentType} runs there, so a copy there keeps running: ${messageOf(error)}`)))
    for (const other of elsewhere) await other.ask('end', [other.session.id, input, { as: cmodAccount, ...context }]).catch(report)
  }

  const call = async (asked: SessionId, action: string, input: unknown, context: SessionContext = {}): Promise<unknown> => {
    const elsewhere = agentIdPattern.test(asked) ? await agentElsewhere(asked) : undefined
    if (elsewhere !== undefined) return elsewhere.ask(action, [elsewhere.session.id, input, { as: cmodAccount, ...context }])
    const away = action === 'send' && context['task'] === undefined ? newestElsewhere(asked) : undefined
    const awayOn = away === undefined || (await ownerHolds(away)) === true ? undefined : computer.ranOn(away)
    if (awayOn !== undefined) return sendOn(awayOn, asked, [asked, input, { as: cmodAccount, ...context }])
    const session = away ?? resolvedSession(asked)
    if (!(sessionActions as readonly string[]).includes(action)) throw new RpcError(rpcCodes.methodNotFound, `A session takes no ${action}.`)
    if (action === 'visit') {
      await computer.visit(session, typeof input === 'string' ? input : new Date(now()).toISOString(), registeredSession)
      changed({ session, part: 'visit' })
      return null
    }
    if (action === 'delete') {
      if (registrationOf(session) !== undefined) throw new Error(`session ${session} runs, so it stays. End it first.`)
      const unstopped = await unstoppedTasksOf(session)
      await computer.remove(session, context, registeredSession)
      held.delete(session)
      changed({ session, part: 'deleted' })
      afterPending(session, () => forgetSession(session))
      await endTasks(unstopped)
      return null
    }
    if (action === 'move') return move(session, input)
    if (action === 'answer') {
      const runner = (await holderElsewhere(session))?.runner
      if (runner !== undefined) throw await refusedOn(session, action, runner, context, 'so this computer answers no question of it')
      const answer = questionAnswerOf(input)
      await computer.answer(session, answer)
      const from = isObject(input) ? input['from'] : undefined
      if ('text' in answer) await send(session, { type: Prompt, text: answer.text, ...(from === undefined ? { as: senderOfAccount(action, context['as']) } : { from }) }, context)
      return null
    }
    if (action === 'send' && context['task'] === undefined) return send(session, input, context)
    if (action === 'update' && isObject(input) && ['pinned', 'resting', 'repositoryUrl', 'parent', 'profile', ...chosenSettings].some((key) => input[key] !== undefined)) return update(session, input, context)
    if (action === 'open' || action === 'release') {
      const runner = (await holderElsewhere(session))?.runner
      if (runner !== undefined) throw await refusedOn(session, action, runner, context, `so this computer takes no ${action} for it`)
      if (action === 'release') return computer.release(session, endOf('release', callerOf(context)))
      return restoreSession(session, context, true)
    }
    if (action === 'startTask' && isObject(input) && input['fork'] !== undefined) {
      const { fork, ...task } = input
      if (isObject(fork) && fork['source'] !== undefined) return keptStart(session, await computer.unheld(session, action, await forkedStart(input, await sourceOf(SessionId.parse(fork['source']))), context, registeredSession))
      return call(session, 'fork', isObject(fork) ? { ...task, at: fork['at'] } : task, context)
    }
    const askedAt = now()
    const pausedWith = action === 'end' && isObject(input) && SessionId.is(input['pausedWith']) ? SessionId.parse(input['pausedWith']) : undefined
    // A started session that works rests once it is done. Its own tasks are paused once it has stopped.
    if (pausedWith !== undefined && (await works(session))) {
      note(`end of session ${pausedWith} leaves session ${session} to finish its work and then rest, asked by ${await askedBy(context)}`)
      await computer.keepSession(session, new Date(askedAt).toISOString())
      await computer.moveSession(session, { pausedWith })
      await computer.restWithStarter(session, endOf('release', callerOf(context)), pausedWith)
      return { ends: 'turn' }
    }
    const end = action === 'end' ? endOf('end', callerOf(context), endMessageOf(input)) : undefined
    const isAtQuestion = end !== undefined && (await standsAtQuestion(session))
    if (end !== undefined) {
      await computer.endSession(session, end)
      if (action === 'end') computer.keepBoardDeciders(session, [])
      if (pausedWith === undefined) await stopTaskOf(session)
      await computer.moveSession(session, { pausedWith: pausedWith ?? null })
    }
    const answer = end !== undefined && isAtQuestion ? await endAtQuestion(session, end, context) : await acted(session, action, pausedWith === undefined ? input : null, context)
    if (action !== 'end') return answer
    if (registrationOf(session) === undefined) settleMail(session)
    const unreached = await pauseTasks(await unstoppedTasksOf(session), session, context)
    const answered: Readonly<Record<string, unknown>> = isObject(answer) ? answer : {}
    const told = unreached.length === 0 ? answer : { ...answered, unreached }
    if (answered['ends'] !== 'now') return told
    const ending = await computer.ended(session, askedAt)
    if (ending.isRunning === false) forgetAll(session)
    return { ...answered, ...(unreached.length === 0 ? {} : { unreached }), ...ending }
  }

  const move = async (session: SessionId, input: unknown): Promise<null> => {
    const given = isObject(input) ? input['to'] : undefined
    const named = isObject(given) ? given['id'] : given
    if (typeof named !== 'string' || named === '') throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.move takes { to }, the device the session moves to.`)
    const here = await device()
    const to = [here, ...(await providers.list(sessionsInterface)).flatMap((other) => other.device ?? [])].find((each) => each.id === named || each.name === named)
    if (to === undefined) throw new RpcError(rpcCodes.invalidParams, `cmod reaches no device ${named}, so session ${session} stays where it is. cmod device lists the devices it reaches.`)
    const profile = computer.profileOf(session)
    if (profile !== undefined && to.id !== here.id) for (const harness of await providers.list(harnessInterface)) if (harness.device?.id === to.id) await providers.call({ interface: harnessInterface, method: 'list', args: [profile], ...harness })
    const [mover] = await providers.list(moveInterface, here.id)
    if (mover === undefined) throw new RpcError(rpcCodes.notProvided, `No mod provides ${moveInterface}, so cmod cannot move session ${session}. anyhost moves sessions between your devices.`)
    await providers.call({ interface: moveInterface, method: 'move', args: [session, { id: to.id, name: to.name }], ...mover })
    return null
  }

  const update = async (session: SessionId, input: Readonly<Record<string, unknown>>, context: SessionContext): Promise<unknown> => {
    const changes = updateOf(input)
    const chosen = chosenOf(changes)
    const { pinned, resting, repositoryUrl, profile, ...rest } = Object.fromEntries(Object.entries(changes).filter(([key]) => !(key in chosen))) as typeof changes
    const { parent } = rest
    if ((pinned !== undefined || resting !== undefined || Object.keys(chosen).length > 0) && registrationOf(session) === undefined) await startingRegistration(session)
    if ((pinned !== undefined || resting !== undefined || Object.keys(chosen).length > 0) && registrationOf(session) === undefined && (await computer.session(session, registeredSession, toldAt(), 'update'))?.isRunning !== true) {
      const runner = (await holderElsewhere(session))?.runner
      if (runner !== undefined) throw await refusedOn(session, 'update', runner, context, `so this computer keeps no ${pinned !== undefined || resting !== undefined ? 'mark' : 'title, model, or effort'} for it`)
    }
    if (parent === null) {
      const [task] = await computer.tasks({ child: session })
      const isCancelled = task !== undefined && (await computer.cancelWake(session, `Cancelled: ${session} has no parent now.`))
      await computer.forgetParent(session)
      changed({ session, part: 'metadata' })
      if (task !== undefined) changed({ session: task.parent, part: 'tasks' })
      if (task !== undefined && isCancelled) changed({ session: task.parent, part: 'mail' })
    }
    if (profile !== undefined) {
      await computer.keepProfile(session, profile)
      changed({ session, part: 'metadata' })
    }
    if (repositoryUrl === null) await computer.forgetRepository(session, toldUrls.get(session)?.split('\u0000')[0])
    else if (repositoryUrl !== undefined) await computer.keepRepository(session, repositoryUrl, true)
    if (pinned !== undefined || resting !== undefined) {
      await computer.keepMarks(session, { ...(pinned === undefined ? {} : { pinned }), ...(resting === undefined ? {} : { resting }) })
      changed({ session, part: 'release' })
    }
    const told = Object.keys(chosen).length > 0 ? await computer.choose(session, chosen, context, registeredSession) : null
    if (chosen.title !== undefined && registrationOf(session) !== undefined) await acted(session, 'rename', chosen.title, context).catch((error: unknown) => (error instanceof RpcError && error.code === rpcCodes.methodNotFound ? null : Promise.reject(error)))
    const { parent: _kept, ...others } = rest
    const acts = parent === null && registrationOf(session) !== undefined ? rest : others
    if (Object.keys(acts).length === 0) return told
    const acting = await acted(session, 'update', acts, context)
    return told ?? acting
  }

  const registeredWaits = new Map<SessionId, Set<() => void>>()

  const whenRegistered = (session: SessionId, ms: number) =>
    new Promise<void>((resolve) => {
      const waits = registeredWaits.get(session) ?? new Set<() => void>()
      registeredWaits.set(session, waits)
      const done = () => {
        waits.delete(done)
        if (waits.size === 0) registeredWaits.delete(session)
        resolve()
      }
      waits.add(done)
      after(ms, done)
    })

  const startingRegistration = async (session: SessionId) => {
    const found = await computer.session(session, registeredSession, toldAt(), 'startingRegistration')
    const startedAt = found?.isRunning === true && found.process !== undefined ? Date.parse(found.process.startedAt) : (computer.launchedAt?.(session) ?? Number.NaN)
    const left = Math.min(startedAt + registerWithinMs - now(), registerWithinMs)
    if (left > 0 && registrationOf(session) === undefined) await whenRegistered(session, left)
    return registrationOf(session)
  }

  const starterOf = (pid: number) => computer.starter(pid, new Map([...registrations.values()].flatMap((each) => (each.pid === undefined ? [] : [[each.pid, each.session] as const]))))

  const askedBy = async (context: SessionContext) => {
    const pid = typeof context['callerPid'] === 'number' ? context['callerPid'] : undefined
    const running = pid === undefined ? undefined : await starterOf(pid)
    if (running !== undefined) return `session ${running} (process ${pid})`
    const caller = callerOf(context)
    if (caller !== undefined) return `session ${caller}${pid === undefined ? '' : ` (process ${pid})`}`
    return pid === undefined ? 'no caller named' : `process ${pid}`
  }

  const refusedOn = async (session: SessionId, action: string, runner: SessionDevice, context: SessionContext, reason: string) => {
    note(`refused ${action} of session ${session}, asked by ${await askedBy(context)}, because its record says it last ran on ${runner.name}`)
    return new RpcError(rpcCodes.notHeld, `Session ${session} runs on ${runner.name}, ${reason}.`)
  }

  const acted = async (session: SessionId, action: string, input: unknown, context: SessionContext): Promise<unknown> => {
    const registration = registrationOf(session) ?? (action === 'startTask' ? undefined : await startingRegistration(session))
    if (loggedActions.includes(action)) note(`${action} of session ${session}, which ${registration === undefined ? 'sleeps' : 'runs'}, asked by ${await askedBy(context)}`)
    if (registration !== undefined) return registration.connection.request(sessionActs.act, { action, input, ...context })
    const runner = action === 'startTask' ? undefined : (await holderElsewhere(session))?.runner
    if (runner !== undefined) throw await refusedOn(session, action, runner, context, `so this computer takes no ${action} for it`)
    const answer = await computer.unheld(session, action, input, context, registeredSession)
    return action === 'startTask' ? keptStart(session, answer) : answer
  }

  const standsAtQuestion = async (session: SessionId) => (withStatus({ id: session, ...(await computer.status(session, toldAt())) }, registrationOf(session)).process?.status ?? registrationOf(session)?.told.status) === 'waiting'

  const endAtQuestion = async (session: SessionId, end: SessionEnd, context: SessionContext) => {
    note(`end of session ${session}, which stands at a question, asked by ${await askedBy(context)}`)
    await askHeld(session)
    if (await computer.stop(session, end)) forgetAll(session)
    return { ends: 'now' }
  }

  const keptStart = async (parent: SessionId, started: unknown): Promise<unknown> => {
    if (!isObject(started) || typeof started['id'] !== 'string') return started
    const openedAt = typeof started['openedAt'] === 'string' ? started['openedAt'] : new Date(now()).toISOString()
    await computer.keepTask({ child: SessionId.parse(started['id']), parent, title: typeof started['title'] === 'string' ? started['title'] : '', openedAt })
    await computer.keepStart(SessionId.parse(started['id']), { by: parent, parent })
    return started
  }

  const adoptStarted = async (session: SessionId, pid: number, replaces: SessionId | undefined) => {
    if (computer.isBranch(session) || (await computer.tasks({ child: session })).length > 0) return
    const parent = await starterOf(pid)
    if (parent === undefined || parent === session) return
    await computer.keepStart(session, { by: parent, parent })
    changed({ session, part: 'metadata' })
    const [replaced] = replaces === undefined ? [] : await computer.tasks({ child: replaces })
    await computer.keepTask({ child: session, parent, title: replaced?.title ?? '', openedAt: new Date(now()).toISOString() })
    changed({ session: parent, part: 'tasks' })
  }

  const works = async (session: SessionId): Promise<boolean> => {
    const process = await processOf(session)
    return process !== undefined && (process.status === 'starting' || process.status === 'running' || process.status === 'waiting' || process.hasBackgroundWork === true)
  }

  const unstoppedTasksOf = async (parent: SessionId) => (await computer.tasks({ parent })).filter((task) => !closedTasks.includes(task.status))

  const stopTaskOf = async (child: SessionId) => {
    const [task] = await computer.tasks({ child })
    if (task === undefined || closedTasks.includes(task.status)) return
    const isCancelled = await computer.cancelWake(child, `Cancelled: task ${child} was ended.`)
    await computer.moveTask(child, () => ({ status: 'stopped' }), new Date(now()).toISOString())
    await computer.pauseTask(child, null)
    changed({ session: task.parent, part: 'tasks' })
    if (isCancelled) changed({ session: task.parent, part: 'mail' })
  }

  const runnersOf = async (task: KeptTask) => (await providers.list(sessionsInterface)).filter((other) => other.device?.id === task.device).toSorted((first, second) => Number(second.mod === cmodPluginName) - Number(first.mod === cmodPluginName))

  const askRunnerOf = async (task: KeptTask, method: string, input: unknown, context: SessionContext = {}): Promise<boolean> => {
    for (const runner of await runnersOf(task)) {
      const ask = (name: string, given: readonly unknown[]) => providers.call({ interface: sessionsInterface, method: name, args: given, ...runner })
      if ((await findSession(ask, task.child)) === undefined) continue
      await ask(method, [task.child, input, { as: cmodAccount, ...context }])
      return true
    }
    return false
  }

  const stopForegroundTasksOf = async (parent: SessionId) => {
    const children = (await unstoppedTasksOf(parent)).filter((task) => task.isForeground === true && (task.status === 'running' || task.status === 'waiting'))
    await Promise.all(
      children.map(async (task) => {
        try {
          if (task.device === undefined) await call(task.child, 'abort', null)
          else await askRunnerOf(task, 'abort', null)
        } catch (error) {
          if (!isNotHeld(error) && !messageOf(error).startsWith('no turn is running in ')) report(new Error(`cmod could not stop task ${task.child}, which session ${parent} started in its turn: ${messageOf(error)}`, { cause: error }))
        }
      }),
    )
  }

  const endTask = async (task: KeptTask, pausedWith?: SessionId, context: SessionContext = {}): Promise<readonly SessionId[]> => {
    const input = pausedWith === undefined ? null : { pausedWith }
    if (task.device === undefined) {
      await call(task.child, 'end', input, context).catch((error: unknown) => {
        if (!isNotHeld(error)) throw error
      })
      return pausedWith === undefined ? endTasks(await unstoppedTasksOf(task.child)) : []
    }
    if (pausedWith === undefined) await stopTaskOf(task.child)
    if (await askRunnerOf(task, 'end', input, context)) return []
    throw new Error(`cmod reached no device that runs task ${task.child}, so it still runs. cmod sessions end ${task.child} ends it.`)
  }

  const eachTask = async (tasks: readonly KeptTask[], run: (task: KeptTask) => Promise<readonly SessionId[] | void>): Promise<readonly SessionId[]> => {
    const unreached: SessionId[] = []
    for (const task of tasks) {
      try {
        unreached.push(...((await run(task)) ?? []))
      } catch (error) {
        report(error)
        unreached.push(task.child)
      }
    }
    return unreached
  }

  const endTasks = (open: readonly KeptTask[]) => eachTask(open, (task) => endTask(task))

  const pauseTasks = (open: readonly KeptTask[], parent: SessionId, context: SessionContext) =>
    eachTask(
      open.filter((task) => task.pausedWith === undefined),
      async (task) => {
        if (task.device === undefined && registrationOf(task.child) === undefined && (await computer.session(task.child, registeredSession, toldAt(), 'pauseTasks'))?.isRunning !== true) return
        await computer.pauseTask(task.child, parent)
        await endTask(task, parent, context)
      },
    )

  const resumePausedTasks = (parent: SessionId) =>
    computer.tasks({ pausedWith: parent }).then((paused) =>
      eachTask(paused, async (task) => {
        await computer.pauseTask(task.child, null)
        if (task.device === undefined) await restoreSession(task.child, {}, false)
        else await askRunnerOf(task, 'open', {})
      }),
    )

  const continuationOf = async (row: KeptSession | undefined, isRunning: boolean): Promise<string | undefined> => {
    if (row === undefined || !row.isTurnOpen || isRunning) return undefined
    if (row.end !== undefined && row.end.reason !== 'shutdown' && row.pausedWith === undefined) return undefined
    const isRecent = row.continuedAt !== undefined && now() - Date.parse(row.continuedAt) <= continuationWindowMs
    if (isRecent && row.continuations >= maxContinuations) return undefined
    await computer.moveSession(row.session, { continuations: isRecent ? row.continuations + 1 : 1, continuedAt: new Date(now()).toISOString() })
    return continuePrompt
  }

  const restoreSession = async (session: SessionId, context: SessionContext, isAsked: boolean): Promise<SessionProcess> => {
    const isRunning = (await computer.session(session, registeredSession, toldAt(), 'restoreSession'))?.isRunning === true
    note(`open of session ${session}, which ${isRunning ? 'runs' : 'sleeps'}, asked by ${isAsked ? await askedBy(context) : 'cmod serve restoring it'}`)
    const row = (await computer.keptSessions(session))[0]
    const prompt = await continuationOf(row, isRunning)
    if (row?.pausedWith !== undefined) await computer.moveSession(session, { pausedWith: null })
    const opened = await computer.open(session, context, registeredSession, prompt)
    changed({ session, part: 'running' })
    return opened
  }

  const lost = async (session: SessionId) => {
    const row = (await computer.keptSessions(session))[0]
    if (row === undefined || row.end !== undefined || row.pausedWith !== undefined || registrationOf(session) !== undefined) return
    if ((await computer.session(session, registeredSession, toldAt(), 'lost'))?.isRunning === true || (await runnerElsewhere(session)) !== undefined) return
    await computer.endSession(session, endOf('lost'))
    changed({ session, part: 'running' })
    await moveTaskOf(session)
  }

  const restore = async () => {
    for (const row of await computer.keptSessions()) {
      try {
        if (row.pausedWith !== undefined || registrationOf(row.session) !== undefined) continue
        if (row.end !== undefined && row.end.reason !== 'shutdown') continue
        const found = await computer.session(row.session, registeredSession, toldAt(), 'restore')
        if (found?.isRunning === true || (await runnerElsewhere(row.session)) !== undefined) continue
        if (found === undefined) {
          await computer.endSession(row.session, endOf('lost'))
          continue
        }
        if (row.end === undefined) await computer.endSession(row.session, endOf('shutdown'))
        await restoreSession(row.session, {}, false)
      } catch (error) {
        if (!isNotHeld(error)) report(error)
      }
    }
    for (const kept of await computer.claims()) {
      held.set(kept.session, { task: kept.task, claim: kept.claim, leaseMs: kept.leaseMs })
      if (kept.claim === undefined) continue
      renewLater(kept.session, kept.claim, kept.leaseMs)
      void settle(kept.session).catch(report)
    }
  }

  const keptRows = async (session?: SessionId): Promise<ReadonlyMap<SessionId, KeptSession>> => new Map((await computer.keptSessions(session)).map((row) => [row.session, row]))

  const restoreOf = (data: SessionData, rows: ReadonlyMap<SessionId, KeptSession>, queued: ReadonlySet<SessionId>): SessionData => {
    const row = rows.get(data.id)
    if (data.isRunning || registrationOf(data.id) !== undefined) return data
    const ended = row?.end === undefined ? data : { ...data, end: row.end }
    if (queued.has(data.id) && !data.isHeadless) return { ...ended, restore: { continuesTurn: false } }
    if (row === undefined) return data
    if (row.end !== undefined && row.end.reason !== 'shutdown' && row.pausedWith === undefined) return ended
    return { ...ended, restore: { continuesTurn: row.isTurnOpen, ...(row.pausedWith === undefined ? {} : { pausedWith: row.pausedWith }) } }
  }

  const withAgent = (data: SessionData, own: DeviceId): SessionData => {
    if (data.device !== undefined && data.device.id !== own) return data
    return { ...data, agent: computer.agentOf(data.id, data.forkedFrom) }
  }
  const withInstance = (data: SessionData, own: DeviceId): SessionData => {
    if (data.device !== undefined && data.device.id !== own) return data
    const instance = computer.isBranch(data.id) ? computer.agentSessions(computer.agentOf(data.id, data.forkedFrom))[0] : undefined
    return instance === undefined ? data : { ...data, instance }
  }
  const agentRows = async (rows: readonly SessionData[]): Promise<SessionData[]> => {
    const branchesOf = new Map<string, SessionData[]>()
    for (const row of rows) if (row.agent !== undefined && computer.isBranch(row.id)) branchesOf.set(row.agent, [...(branchesOf.get(row.agent) ?? []), row])
    const placed = new Set<string>()
    const out: SessionData[] = []
    for (const row of rows) {
      const agent = row.agent
      const branches = agent === undefined ? undefined : branchesOf.get(agent)
      if (branches === undefined || agent === undefined) {
        out.push(row)
        continue
      }
      if (placed.has(agent)) continue
      placed.add(agent)
      const listedInstance = rows.find((each) => each.agent === agent && !computer.isBranch(each.id))
      const instanceId = listedInstance?.id ?? computer.agentSessions(agent)[0]
      const readInstance = async (instance: SessionId) => {
        const found = await computer.session(instance, registeredSession, toldAt(), 'agentRows')
        return found === undefined ? undefined : viewOf(found)
      }
      const read = listedInstance ?? (instanceId === undefined ? undefined : await timed('agent read by itself', () => readInstance(instanceId)))
      const newest = branches.toSorted((one, other) => Date.parse(other.lastAt) - Date.parse(one.lastAt))
      const head = read === undefined ? (newest[0] as SessionData) : read
      const inside = newest.filter((each) => each.id !== head.id)
      const lastAt = [head, ...inside].map((each) => each.lastAt).reduce((latest, each) => (Date.parse(each) > Date.parse(latest) ? each : latest))
      out.push({ ...head, isRunning: head.isRunning || inside.some((each) => each.isRunning), lastAt })
    }
    return out
  }
  const viewOf = async (data: SessionData, countsTasks = false): Promise<SessionData> => {
    const [own, isWaiting, rows] = await Promise.all([device(), countsTasks && waitsForTask(data.id), timed('kept sessions', () => keptRows(data.id))])
    const queued = await timed('queued sessions', queuedRows)
    const claims = await timed('claimed tasks', claimedTasks)
    const view = await timed('task threads', async () => withTask(restoreOf(withStatus(withInstance(withAgent(data, own.id), own.id), registrationOf(data.id)), rows, queued), claims))
    return isWaiting && view.process !== undefined ? { ...view, process: { ...view.process, hasBackgroundWork: true } } : view
  }

  const acknowledge = async (child: SessionId, reader: string) => {
    const [task] = await computer.tasks({ child })
    if (task === undefined || task.parent !== reader || task.acknowledged || !answeredTasks.includes(task.status)) return
    const isCancelled = await computer.acknowledge(child, `Cancelled: session ${reader} read the answer of task ${child} first.`)
    if (isCancelled) changed({ session: task.parent, part: 'mail' })
  }

  const startRound = async (child: SessionId) => {
    const task = await computer.startRound(child, new Date(now()).toISOString())
    if (task === undefined) return
    changed({ session: task.parent, part: 'tasks' })
    if (task.device !== undefined && !follows.has(child)) await followTask(task).catch(report)
  }

  const nameOf = (provider: ProviderIdentity) => provider.device?.name ?? provider.mod

  const runnerElsewhere = async (session: SessionId): Promise<SessionDevice | undefined> => {
    if (registrationOf(session) !== undefined) return undefined
    const ran = computer.ranOn(session)
    return ran === undefined || ran.id === (await device()).id ? undefined : ran
  }

  const chains = new Map<string, Promise<unknown>>()
  const refused = new Set<number>()

  const inOrder = <Value>(session: string, work: () => Promise<Value>): Promise<Value> => {
    const run = Promise.allSettled([chains.get(session)]).then(work)
    chains.set(session, run)
    void Promise.allSettled([run]).then(() => chains.get(session) === run && chains.delete(session))
    return run
  }


  const accepted = async (by: Registration, method: string, params: object): Promise<unknown> => {
    const passed = new AbortController()
    if (by.acceptsMail === true) after(acceptMs, () => passed.abort())
    const call = by.connection.request(method, params, passed.signal)
    const calls = callsOf.get(by.connection) ?? new Set<Promise<unknown>>()
    callsOf.set(by.connection, calls.add(call))
    try {
      return await call
    } catch (error) {
      if (passed.signal.aborted) throw new NotTaken(`Session ${by.session} did not take ${method} within ${acceptMs / 1000} s, so cmod stopped delivering it. Send it again.`)
      if (error instanceof RpcError && error.code === rpcCodes.closed) throw new Undelivered(`Session ${by.session}'s connection closed before it answered ${method}, so cmod stopped delivering it. It may have arrived, so check before you send it again.`)
      throw error
    } finally {
      passed.abort()
      calls.delete(call)
      if (calls.size === 0) callsOf.delete(by.connection)
    }
  }

  const senderOf = (mail: Mail) => {
    const sender = mail.from === undefined || mail.from === mail.session || mail.type !== Prompt || mail.asUser ? undefined : registrationOf(mail.from)
    return isDraining(sender) ? undefined : sender
  }

  const messagedBySender = async (sender: Registration, mail: Mail): Promise<boolean> => {
    try {
      await accepted(sender, sessionActs.message, { to: mail.session, text: `<${mailTag} id="${mail.id}">\n${mail.text}\n</${mailTag}>` })
      return true
    } catch (error) {
      if (error instanceof Undelivered) throw error
      if (error instanceof NotTaken) return true
      if (!(error instanceof RpcError && (error.code === rpcCodes.methodNotFound || error.code === rpcCodes.notHeld))) report(new Error(`Session ${mail.from} could not message session ${mail.session} through Claude Code, so cmod hands the message to session ${mail.session} itself: ${messageOf(error)}`))
      return false
    }
  }

  const heardMail = (mail: Mail, also: readonly SessionId[] = []) => {
    for (const session of new Set([mail.session, ...(mail.from === undefined ? [] : [mail.from]), ...(mail.sender === undefined ? [] : [mail.sender]), ...also])) {
      const registration = registrationOf(session)
      if (registration?.asksMail !== true) continue
      void accepted(registration, sessionActs.act, { action: 'tellMail', input: { mail: mailSeenBy(mail, session) } }).catch((error: unknown) => {
        if (!(error instanceof RpcError && error.code === rpcCodes.methodNotFound)) report(error)
      })
    }
  }

  const failMail = async (mail: Mail, failure: string) => {
    handedOver(mail.id)
    await computer.failed(mail.id, failure)
    heardMail({ ...mail, failure })
    report(new Error(`Mail ${mail.id} to session ${mail.session} failed: ${failure}`))
    changed({ session: mail.session, part: 'mail' })
  }

  const refuseMail = async (mail: Mail, failure: string) => {
    await failMail(mail, failure)
    const returnPath = mail.sender ?? mail.from
    if (returnPath === undefined) return
    await computer.queue({ session: returnPath, type: Note, text: `Mail ${mail.id} to session ${mail.to} was refused: ${failure}`, asUser: false, sentAt: new Date(now()).toISOString() })
    changed({ session: returnPath, part: 'mail' })
    void deliver(returnPath).catch(report)
  }

  const providersHere = async (): Promise<ProviderIdentity[]> => {
    return (await providers.list(sessionsInterface, (await device()).id)).filter((other) => other.mod !== cmodPluginName)
  }

  const harnessOf = async (provider: ProviderIdentity): Promise<readonly string[]> => {
    try {
      const told = await providers.call({ interface: harnessInterface, method: 'capabilities', args: [], ...provider })
      if (isObject(told) && typeof told['harness'] === 'string') return [told['harness']]
      throw new Error(`its capabilities answered ${JSON.stringify(told)}, which names no harness`)
    } catch (error) {
      report(new Error(`cmod could not ask ${provider.mod} which harness it runs, so it lists none: ${messageOf(error)}`))
      return []
    }
  }

  type HeldSource = { readonly data: SessionData; readonly messages: (at: string | undefined) => Promise<readonly Message[]> }

  const forkable = async (ask: (options: Readonly<Record<string, unknown>>) => unknown, at: string | undefined) => {
    const kept: Message[] = []
    for await (const page of messagePages(async (options) => (await ask(options)) as Message[], {})) {
      kept.push(...page.filter((message) => message.type === Prompt || message.type === Reply || message.id === at))
      if (page.some((message) => message.id === at)) break
    }
    return kept
  }

  const sourceOf = async (source: SessionId): Promise<HeldSource> => {
    const here = await computer.session(source, registeredSession, toldAt(), 'sourceOf')
    if (here !== undefined) return { data: here, messages: (at) => forkable((options) => computer.read(source, 'messages', options, registeredSession), at) }
    for (const other of await providers.list(sessionsInterface)) {
      const ask = (method: string, args: readonly unknown[]) => providers.call({ interface: sessionsInterface, method, args, ...other })
      const found = await findSession(ask, source).catch((error: unknown) => {
        report(new Error(`cmod could not ask ${nameOf(other)} whether it holds session ${source}, so a fork reads its conversation from another device: ${messageOf(error)}`))
        return undefined
      })
      if (found !== undefined) return { data: found, messages: (at) => forkable((options) => ask('read', [source, 'messages', options]), at) }
    }
    throw new RpcError(rpcCodes.notHeld, `No device holds session ${source}, so its fork starts nowhere. cmod sessions list names each session's device.`)
  }

  const ranAs = ({ data }: HeldSource) => ({ ...(data.model === '' ? {} : { model: data.model }), ...(data.agentType === undefined ? {} : { agentType: data.agentType }) })

  const forkedStart = async (task: Record<string, unknown>, held: HeldSource): Promise<Record<string, unknown>> => {
    const { fork, ...rest } = task
    if (!isObject(fork) || typeof task['prompt'] !== 'string') throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.start takes a prompt with a fork, because the fork's first prompt carries the conversation.`)
    const source = SessionId.parse(fork['source'])
    const at = typeof fork['at'] === 'string' ? fork['at'] : undefined
    const spoken = spokenIn(await held.messages(at), at)
    return { harness: held.data.harness, cwd: held.data.cwd, ...ranAs(held), ...rest, prompt: historyPrompt({ source, spoken, prompt: task['prompt'] }), forkedFrom: source }
  }

  const begin = async (task: unknown): Promise<SessionData> => {
    if (!isObject(task) || !['id', 'title', 'prompt', 'parent'].every((field) => task[field] === undefined || typeof task[field] === 'string')) throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.start takes a task whose id, title, prompt, and parent are text when it gives them.`)
    const fork = task['fork']
    if (fork !== undefined && !(isObject(fork) && typeof fork['source'] === 'string' && (fork['at'] === undefined || typeof fork['at'] === 'string'))) throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.start takes a fork of { source, at } when it gives one, source the session its conversation copies and at the message it ends with.`)
    if (task['isForeground'] !== undefined && (task['isForeground'] !== true || typeof task['parent'] !== 'string')) throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.start takes isForeground: true only with the parent whose turn waits on the session.`)
    if (task['openedBy'] !== undefined && (typeof task['openedBy'] !== 'string' || typeof task['parent'] !== 'string')) throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.start takes openedBy, the id of the tool call that starts the session, only with the parent that made the call.`)
    if (task['asAgent'] !== undefined && (task['asAgent'] !== true || typeof task['parent'] !== 'string')) throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.start takes asAgent: true only with the parent whose agent the session joins.`)
    const { device: named, parentDevice, asAgent: joinsAgent, agent: movedAgent, ...asked } = task
    if (movedAgent !== undefined && !(typeof movedAgent === 'string' && agentIdPattern.test(movedAgent))) throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.start takes agent as an agent id, ag_ and twelve base32 characters.`)
    const asAgent = joinsAgent === true
    const mine = await device()
    const parent = typeof task['parent'] === 'string' && parentDevice === undefined ? SessionId.parse(task['parent']) : undefined
    const inherited = parent === undefined ? undefined : registrationOf(parent)?.told.permissionMode
    const here = inherited === undefined ? asked : { ...asked, permissionMode: inherited }
    const held = isObject(fork) ? await sourceOf(SessionId.parse(fork['source'])) : undefined
    const asker = typeof task['startedBy'] === 'string' && parentDevice === undefined ? SessionId.parse(task['startedBy']) : undefined
    const profile = task['profile'] ?? (parent !== undefined ? computer.profileOf(parent) : held !== undefined ? held.data.profile : asker === undefined ? undefined : computer.profileOf(asker))
    const onProfile = typeof profile === 'string' ? { ...here, profile } : here
    const copiesOn = (target: string) => held === undefined || (held.data.device?.id ?? mine.id) === target
    if (named === undefined || named === mine.name || named === mine.id) {
      const sent = held === undefined ? onProfile : copiesOn(mine.id) ? { ...ranAs(held), ...onProfile, cwd: held.data.project, harness: held.data.harness } : await forkedStart(onProfile, held)
      const branch = parent !== undefined && asAgent ? SessionId.parse(typeof sent['id'] === 'string' ? sent['id'] : globalThis.crypto.randomUUID()) : undefined
      if (branch !== undefined && parent !== undefined) {
        computer.joinBranch(branch, parent)
        computer.keepBoardDeciders(branch, computer.boardDeciders(parent).map((each) => ({ ...each, ...(each.matcher === undefined ? {} : { matcher: namedFor(each.matcher, branch, [parent, instanceOf(parent)]) }) })))
        computer.keepBoardListeners(branch, boardListenersOf(parent).map(({ caller, matcher }) => ({ ...(caller === undefined ? {} : { caller }), ...(matcher === undefined ? {} : { matcher: namedFor(matcher, branch, [parent, instanceOf(parent)]) }) })))
      }
      const given = { ...sent, ...(branch === undefined ? {} : { id: branch, asAgent: true }), ...Object.fromEntries((['id', 'parent'] as const).flatMap((field) => (typeof sent[field] === 'string' ? [[field, SessionId.parse(sent[field])]] : []))) } as SessionStartWire
      const started = await computer.start(typeof movedAgent === 'string' && Array.isArray(given.claims) ? { ...given, agent: movedAgent } : given)
      const session = SessionId.parse(started.id)
      if (typeof movedAgent === 'string') computer.adoptAgent(session, movedAgent)
      if (typeof given.prompt === 'string' && given.prompt.trim() !== '') handedPrompt(session)
      if (branch !== undefined && branch !== session) throw new Error(`${given.harness ?? claudeCodeHarness} started the asAgent session as ${session}, not the id ${branch} cmod gave it.`)
      if (parent !== undefined && !asAgent)await computer.keepTask({ child: session, parent, title: started.title, openedAt: started.openedAt, ...(task['isForeground'] === true ? { isForeground: true } : {}) })
      if (parent !== undefined && typeof task['openedBy'] === 'string') await computer.keepStart(session, { openedBy: task['openedBy'] })
      changed({ session, part: 'running' })
      const cwd = given.cwd ?? ''
      const forkedFrom = given.forkedFrom ?? given.fork?.source
      return { id: session, title: started.title, project: cwd, cwd, model: given.model ?? '', harness: HarnessId.parse(given.harness ?? claudeCodeHarness), isHeadless: false, metadata: isObject(given.metadata) ? given.metadata : {}, startedAt: started.openedAt, lastAt: started.openedAt, isRunning: true, device: mine, ...(given.parent === undefined ? {} : { parent: given.parent }), ...(forkedFrom === undefined ? {} : { forkedFrom }) }
    }
    const listed = await providers.list(sessionsInterface)
    const runners = listed.filter((other) => other.device !== undefined && (other.device.name === named || other.device.id === named)).toSorted((first, second) => Number(second.mod === cmodPluginName) - Number(first.mod === cmodPluginName))
    const keep = async (started: SessionData, runner: ProviderIdentity) => {
      if (parent === undefined || runner.device === undefined) return started
      const kept: KeptTask = { child: started.id, parent, title: started.title, openedAt: started.startedAt, device: runner.device.id, status: 'running', at: started.startedAt, round: 1, acknowledged: false, ...(task['isForeground'] === true ? { isForeground: true } : {}) }
      await computer.keepTask(kept)
      await followTask(kept, runner).catch(report)
      return started
    }
    for (const runner of runners) {
      try {
        const sent = held === undefined ? onProfile : copiesOn(String(runner.device?.id)) ? { ...ranAs(held), ...onProfile } : await forkedStart(onProfile, held)
        return await keep((await providers.call({ interface: sessionsInterface, method: 'start', args: [{ ...(parent === undefined ? sent : { ...sent, parentDevice: mine.id }), ...(movedAgent === undefined ? {} : { agent: movedAgent }) }], ...runner })) as SessionData, runner)
      } catch (error) {
        if (!isNotHeld(error)) throw error
      }
    }
    if (parent !== undefined) {
      for (const runner of listed.filter((other) => other.mod !== cmodPluginName && !runners.includes(other))) {
        try {
          const opened = (await providers.call({ interface: sessionsInterface, method: 'startTask', args: [parent, Object.fromEntries(Object.entries(task).filter(([key]) => key !== 'parent' && key !== 'parentDevice'))], ...runner })) as { readonly id: string; readonly title: string; readonly openedAt: string }
          return await keep({ id: SessionId.parse(opened.id), title: opened.title, project: '', cwd: '', model: '', harness: HarnessId.parse(claudeCodeHarness), isHeadless: false, metadata: {}, startedAt: opened.openedAt, lastAt: opened.openedAt, isRunning: true, ...(runner.device === undefined ? {} : { device: runner.device }) }, runner)
        } catch (error) {
          if (!isNotHeld(error)) throw error
        }
      }
    }
    throw new RpcError(rpcCodes.notHeld, `No cmod serve on ${String(named)} starts sessions, so the session did not start. Leave device out to start it on ${mine.name}.`)
  }

  const askBoard = <Result>(method: string, ...args: readonly unknown[]): Promise<Result> => {
    const run = board?.[method] as ((...given: readonly unknown[]) => Promise<Result>) | undefined
    if (run === undefined) throw new RpcError(rpcCodes.methodNotFound, `${sessionsInterface}.start takes a task only while cmod serve runs a Board.`)
    return run(...args)
  }

  const proofOf = ({ epoch: claimEpoch, token }: BoardClaim) => ({ epoch: claimEpoch, token })

  const keepClaimOf = (session: SessionId, kept: Held) => computer.keepClaim({ session, ...kept })

  const renewLater = (session: SessionId, claim: BoardClaim, leaseMs: number) => after(Math.max(Math.floor(leaseMs / 3), 1), () => void renewClaim(session, claim.token).catch(report))

  const renewClaim = async (session: SessionId, token: string) => {
    const current = held.get(session)
    if (current?.claim === undefined || current.claim.token !== token) return
    try {
      const renewed = await askBoard<BoardClaim | null>('tasksRenew', session, current.claim.task.id, proofOf(current.claim))
      if (renewed === null) throw new RpcError(rpcCodes.invalidParams, 'Board no longer holds the claim.')
      const next = { ...current, claim: renewed }
      held.set(session, next)
      await keepClaimOf(session, next)
      renewLater(session, renewed, current.leaseMs)
    } catch (error) {
      if (error instanceof RpcError && error.code === rpcCodes.invalidParams) {
        const lost = { ...current, claim: undefined }
        held.set(session, lost)
        await keepClaimOf(session, lost)
        throw new Error(`Session ${session} lost its claim on Board task ${current.task}, which Board no longer holds for it: ${messageOf(error)}`)
      }
      renewLater(session, current.claim, current.leaseMs)
      throw error
    }
  }

  const claimTask = async (session: SessionId, task: string) => {
    const claim = await askBoard<BoardClaim | null>('tasksClaim', session, task)
    if (claim === null) throw new RpcError(rpcCodes.invalidParams, `Board task ${task} is not open to claim, so the session did not start.`)
    const next = { task, claim, leaseMs: Math.max(Date.parse(claim.until) - now(), minLeaseMs) }
    held.set(session, next)
    await keepClaimOf(session, next)
    renewLater(session, claim, next.leaseMs)
  }

  const settleWith = async (session: SessionId, current: Held & { readonly claim: BoardClaim }, finish: () => Promise<unknown>) => {
    const settled = { ...current, claim: undefined }
    held.set(session, settled)
    try {
      await finish()
    } catch (error) {
      held.set(session, current)
      throw error
    }
    await keepClaimOf(session, settled)
  }

  const settle = async (session: SessionId) => {
    const current = held.get(session)
    if (current?.claim === undefined) return
    const claim = current.claim
    const row = (await computer.keptSessions(session))[0]
    if (row?.end === undefined || row.end.reason === 'shutdown' || registrationOf(session) !== undefined) return
    const data = await computer.session(session, registeredSession, toldAt(), 'settle')
    if (data?.isRunning === true) return
    const end = row.end
    await settleWith(session, { ...current, claim }, async () => {
      if (end.reason === 'end' || data?.lastTurn?.reason === 'answered') {
        const read = await computer.read(session, 'messages', { last: answerMessages }, registeredSession)
        return askBoard('tasksComplete', session, claim.task.id, proofOf(claim), lastReplyOf(read))
      }
      return askBoard('tasksFail', session, claim.task.id, proofOf(claim), end.reason)
    })
  }

  // The task each actor holds a claim on now, newest claim first. A list of sessions asks the Board once, however many sessions it holds.
  const claimedTasks = async (): Promise<ReadonlyMap<string, string>> => {
    const claims = new Map<string, string>()
    if (board === undefined) return claims
    const { tasks } = await askBoard<BoardTasks>('tasksList', cmodAccount, { state: 'claimed', limit: 500 }).catch((error: unknown) => {
      report(error)
      return { tasks: [] as BoardMessage[] }
    })
    const live = tasks.flatMap(({ id, task }) => {
      const claim = task?.['claim'] as { readonly actor: string; readonly until: string } | null | undefined
      return claim === null || claim === undefined || Date.parse(claim.until) <= now() ? [] : [{ id, actor: claim.actor, until: Date.parse(claim.until) }]
    })
    for (const { id, actor } of live.toSorted((left, right) => right.until - left.until)) if (!claims.has(actor)) claims.set(actor, id)
    return claims
  }

  // The task its agent holds a claim on, which only the agent's own session shows, and without one the task the session was started with.
  const withTask = (data: SessionData, claims: ReadonlyMap<string, string>): SessionData | Promise<SessionData> => {
    const claimed = data.agent === undefined || computer.isBranch(data.id) ? undefined : [data.agent, data.id].flatMap((each) => claims.get(`person+${each}`) ?? [])[0]
    const task = claimed ?? held.get(data.id)?.task
    if (task === undefined || board === undefined) return data
    return askBoard<BoardThread>('thread', data.id, task, { limit: 1 }).then(
      (thread) => ({ ...data, task: thread }),
      (error: unknown) => {
        report(error)
        return data
      },
    )
  }

  const start = async (task: unknown): Promise<SessionData> => {
    senderOfAccount('start', isObject(task) ? task['as'] : undefined)
    try {
      return await startClaimed(task)
    } catch (error) {
      if (isObject(task) && SessionId.is(task['id']) && !isRefused(error)) await didNotStart(task['id'])
      throw error
    }
  }

  const startClaimed = async (task: unknown): Promise<SessionData> => {
    if (!isObject(task) || task['task'] === undefined) return begin(task)
    const { task: taskId, ...rest } = task
    if (typeof taskId !== 'string' || taskId === '') throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.start takes the id of a Board task as text when it gives a task.`)
    const session = typeof rest['id'] === 'string' ? SessionId.parse(rest['id']) : SessionId.parse(globalThis.crypto.randomUUID())
    await claimTask(session, taskId)
    try {
      const started = await begin({ ...rest, id: session })
      await computer.keepStart(started.id, { task: taskId })
      return await withTask(started, await claimedTasks())
    } catch (error) {
      const current = held.get(session)
      const claim = current?.claim
      if (current !== undefined && claim !== undefined && !isRefused(error)) await settleWith(session, { ...current, claim }, () => askBoard('tasksFail', session, claim.task.id, proofOf(claim), `The session did not start: ${messageOf(error)}`)).catch(report)
      throw error
    }
  }

  const harnesses = async () => {
    const local = await providers.list(harnessInterface, (await device()).id)
    return [...new Set((await Promise.all(local.map(harnessOf))).flat())].sort()
  }

  const ownerHolds = async (session: SessionId): Promise<boolean | 'unknown' | undefined> => {
    for (const other of await providersHere()) {
      try {
        const found = await findSession((method, args) => providers.call({ interface: sessionsInterface, method, args, ...other }), session)
        if (found !== undefined) return found.device === undefined ? 'unknown' : found.device.id === (await device()).id
      } catch (error) {
        report(new Error(`cmod could not ask ${other.mod} which computer holds session ${session}: ${messageOf(error)}`))
        return 'unknown'
      }
    }
    return undefined
  }

  type Unheld = { readonly to: 'wait' } | { readonly to: 'nowhere' } | { readonly to: 'wake'; readonly ended: SessionData } | { readonly to: 'device'; readonly provider: ProviderIdentity }

  const sessionsOn = async (computerThere: SessionDevice): Promise<ProviderIdentity | undefined> => (await providers.list(sessionsInterface)).find((other) => other.mod === cmodPluginName && other.device?.id === computerThere.id)

  const holderElsewhere = async (session: SessionId): Promise<{ readonly runner: SessionDevice; readonly provider: ProviderIdentity | undefined } | undefined> => {
    const runner = await runnerElsewhere(session)
    if (runner === undefined) return undefined
    const provider = await sessionsOn(runner)
    if ((await ownerHolds(session)) !== true) return { runner, provider }
    if (provider === undefined) return undefined
    const there = await providers.call({ interface: sessionsInterface, method: 'session', args: [session], ...provider }).catch((error: unknown) => {
      if (!isNotHeld(error)) report(new Error(`cmod could not ask ${runner.name} whether session ${session} runs there: ${messageOf(error)}`))
      return undefined
    })
    return (there as SessionData | undefined)?.isRunning === true ? { runner, provider } : undefined
  }

  const passedMethods: readonly string[] = ['session', 'subscribe', 'read', ...sessionActions.filter((action) => action !== 'startTask')]

  const passedOn = async (method: string, params: unknown, signal: AbortSignal): Promise<{ readonly result: unknown } | undefined> => {
    const name = passedMethods.find((each) => method === `${sessionsInterface}.${each}`)
    const args: readonly unknown[] = Array.isArray(params) ? params : []
    const [session, second, third] = args
    if (name === undefined || !SessionId.is(session)) return undefined
    if (name === 'send' && !(isObject(third) && third['task'] !== undefined)) return undefined
    const options = name === 'read' && isObject(third) ? third : {}
    if (name === 'read' && (second === 'mail' || options['exports'] !== undefined)) return undefined
    const holder = await holderElsewhere(resolvedSession(session))
    if (holder?.provider === undefined) return undefined
    if ((second === 'messages' || second === 'turns') && typeof options['reader'] === 'string') await acknowledge(session, options['reader'])
    try {
      const result = await providers.call({ interface: sessionsInterface, method: name, args, ...holder.provider }, signal)
      return { result: name === 'subscribe' ? { ...(result as SessionSubscribed), provider: holder.provider } : result }
    } catch (error) {
      if (isNotHeld(error)) return undefined
      throw error
    }
  }

  const unheldRoute = async (session: SessionId): Promise<Unheld> => {
    const elsewhere = await holderElsewhere(session)
    if (elsewhere !== undefined) return elsewhere.provider === undefined ? { to: 'wait' } : { to: 'device', provider: elsewhere.provider }
    const found = await computer.session(session, registeredSession, toldAt(), 'unheldRoute')
    if (found === undefined) return { to: 'nowhere' }
    return found.isRunning ? { to: 'wait' } : { to: 'wake', ended: found }
  }

  const answers = new Map<SessionId, { readonly at: string; readonly text: string }>()

  const answerOf = async (child: SessionId, data: SessionData, messages: () => Promise<unknown>): Promise<string | undefined> => {
    const turn = data.lastTurn
    if (turn?.reason !== 'answered' || turn.reply === undefined) return undefined
    const known = answers.get(child)
    if (known?.at === turn.at) return known.text
    const read = await messages().catch((error: unknown) => {
      report(new Error(`cmod could not read the answer of task ${child}, so its wake holds the answer's first line: ${messageOf(error)}`))
      return []
    })
    const text = wholeAnswerOf(read, turn.reply)
    if (text !== undefined) answers.set(child, { at: turn.at, text })
    return text
  }

  const moveTask = async (child: SessionId, data: SessionData, messages: () => Promise<unknown>) => {
    const answer = await answerOf(child, data, messages)
    const moved = await computer.moveTask(child, (task) => taskMoveOf(task, data, answer), new Date(now()).toISOString())
    if (moved === undefined) return
    if (settledTasks.includes(moved.task.status)) answers.delete(child)
    if (moved.isChanged) changed({ session: moved.task.parent, part: 'tasks' })
    if (moved.task.status === 'ended') {
      follows.get(child)?.remove()
      follows.delete(child)
    }
    if (moved.mail === undefined) return
    changed({ session: moved.task.parent, part: 'mail' })
    void deliver(moved.task.parent).catch(report)
  }

  const moveTaskNow = async (child: SessionId) => {
    const [task] = await computer.tasks({ child })
    if (task === undefined || task.device !== undefined) return
    const found = await computer.session(child, registeredSession, toldAt(), 'moveTaskOf')
    if (found !== undefined) await moveTask(child, await viewOf(found, true), async () => computer.read(child, 'messages', { last: answerMessages }, registeredSession))
  }

  const movingTasks = new Map<SessionId, { readonly done: Promise<void>; next?: Promise<void> }>()
  const moveTaskOf = (child: SessionId): Promise<void> => {
    const held = movingTasks.get(child)
    if (held !== undefined) return (held.next ??= held.done.then(() => moveTaskOf(child), (error: unknown) => (report(error), moveTaskOf(child))))
    const done = moveTaskNow(child).finally(() => movingTasks.delete(child))
    movingTasks.set(child, { done })
    return done
  }

  const follows = new Map<SessionId, Subscription>()

  const followTask = async (task: KeptTask, startedBy?: ProviderIdentity) => {
    const runners = startedBy !== undefined ? [startedBy] : (await providers.list(sessionsInterface)).filter((other) => other.device?.id === task.device).toSorted((first, second) => Number(second.mod === cmodPluginName) - Number(first.mod === cmodPluginName))
    for (const runner of runners) {
      const ask = (method: string, args: readonly unknown[]) => providers.call({ interface: sessionsInterface, method, args, ...runner })
      const isRunner = async () => {
        const listed = await (ask('sessions', [{ everyProject: true }]) as Promise<readonly SessionData[]>).catch((error: unknown) => {
          if (!isConnectionGone(error) && !(error instanceof RpcError && deviceGone.includes(error.code))) report(new Error(`cmod could not ask ${nameOf(runner)} whether it runs task ${task.child}: ${messageOf(error)}`))
          return []
        })
        return listed.some(({ id }) => id === task.child)
      }
      if (startedBy === undefined && !(await isRunner())) continue
      const check = async () => {
        const current = await findSession(ask, task.child)
        if (current !== undefined) await moveTask(task.child, current, () => ask('read', [task.child, 'messages', { last: answerMessages }]))
      }
      const heard = await providers.hear(listeningOf(sessionsInterface, 'on', 'Change', [task.child], { part: ['running', 'status', 'tasks', 'mail'] }), runner, () => void check().catch(report))
      follows.get(task.child)?.remove()
      follows.set(task.child, heard)
      await check()
      return
    }
  }

  const followTasksOn = async (on: DeviceId, isRelinked: boolean) => {
    for (const task of await computer.tasks({ isElsewhere: true })) if ((isRelinked && task.device === on) || !follows.has(task.child)) await followTask(task).catch(report)
  }

  const prompted = new Map<SessionId, { readonly at: number; process?: string }>()

  const handing = new Map<MailId, { readonly session: SessionId; readonly from: string | undefined; readonly at: number; readonly taken: Promise<void>; readonly take: () => void }>()

  const hand = (mail: Mail, session: SessionId, at: number) => {
    let take = () => undefined as void
    const taken = new Promise<void>((resolve) => (take = resolve))
    handing.set(mail.id, { session, from: mail.from, at, taken, take })
  }

  const handedOver = (id: MailId) => {
    handedToHooks.delete(id)
    handing.get(id)?.take()
    handing.delete(id)
  }

  const isTakingMail = async (session: SessionId, waitedMs: number | undefined): Promise<boolean> => {
    const delivering = chains.get(session)
    if (delivering !== undefined) {
      await Promise.allSettled([delivering])
      return true
    }
    const untaken = (await computer.queued(session)).filter((mail) => mail.state === 'held' || mail.state === 'starting')
    if (untaken.length === 0) return false
    const handed = untaken.map((mail) => {
      if (!handing.has(mail.id)) hand(mail, session, now())
      return handing.get(mail.id)!
    })
    const left = acceptMs - (waitedMs ?? now() - Math.min(...handed.map(({ at }) => at)))
    if (left < 0) return false
    await Promise.race([Promise.all(handed.map(({ taken }) => taken)), new Promise<void>((resolve) => after(left + 1, resolve))])
    return true
  }

  const modeOf = (session: string | undefined) => (session === undefined ? undefined : registrationOf(session)?.told.permissionMode)

  const isHeldForPerson = (session: SessionId) =>
    [...handing.values()].some((each) => {
      const [sent, took] = [modeOf(each.from), modeOf(session)]
      return each.session === session && now() - each.at > acceptMs && sent !== undefined && took !== undefined && sent !== took
    })

  const handedPrompt = (session: SessionId) => {
    prompted.set(session, { at: now() })
    changed({ session, part: 'status' })
  }

  const awaitsTurn = (data: Pick<SessionData, 'id' | 'process' | 'lastTurn'>): boolean => {
    const mark = prompted.get(data.id)
    if (mark === undefined) return false
    const process = data.process?.id
    const isGone = mark.process !== undefined && mark.process !== process
    if (isGone || (data.lastTurn !== undefined && Date.parse(data.lastTurn.at) >= mark.at)) {
      prompted.delete(data.id)
      return false
    }
    if (process !== undefined) mark.process = process
    return true
  }

  const asked = new Set<string>()

  const sentWithAsk = new Set<number>()

  const askOf = async (mail: Mail, registration: Registration, send?: object) => {
    const process = await processOf(registration.session)
    return { mail: mailSeenBy(mail, registration.session), ...(process === undefined ? {} : { process }), ...(send === undefined ? {} : { send }) }
  }

  const sendOf = (mail: Mail) => (senderOf(mail) === undefined ? { type: mail.type, text: labelledText(mail), ...(mail.asUser ? { as: Person } : {}) } : undefined)

  const asking = (mail: Mail) => computer.stated(mail.id, { askedAt: new Date(now()).toISOString() })

  const keepTimes = async (id: MailId, times: unknown) => {
    if (isObject(times)) await computer.stated(id, times)
  }

  const askedTogether = async (queued: readonly Mail[], registration: Registration): Promise<Map<MailId, unknown>> => {
    const answers = new Map<MailId, unknown>()
    const behind = new Set<string>()
    const waiting = queued.filter((mail) => {
      const isNew = mail.state !== 'starting' && mail.handedAt === undefined && !asked.has(`${mail.id}@${mail.session}`)
      if (!isNew && (mail.state === 'starting' || !isWithProcess(mail, registration.pid))) behind.add(orderOf(mail))
      return isNew && !behind.has(orderOf(mail))
    })
    if (registration.asksMail !== true || waiting.length < 2) return answers
    try {
      await Promise.all(waiting.map(asking))
      const given = await accepted(registration, sessionActs.act, { action: 'askMails', input: { asks: await Promise.all(waiting.map((mail) => askOf(mail, registration, sendOf(mail)))) } })
      if (Array.isArray(given) && given.length === waiting.length) waiting.forEach((mail, index) => answers.set(mail.id, given[index]))
    } catch (error) {
      if (!(error instanceof NotTaken || error instanceof Undelivered || isRefused(error) || (error instanceof RpcError && error.code === rpcCodes.methodNotFound))) report(error)
    }
    return answers
  }

  const isPersons = (mail: Mail) => mail.asUser || mail.byPerson === true

  const consult = async (mail: Mail, registration: Registration, send?: object, prefetched?: unknown): Promise<Mail | undefined> => {
    const key = `${mail.id}@${mail.session}`
    if (registration.asksMail !== true || asked.has(key)) return mail
    asked.add(key)
    let answer: Readonly<Record<string, unknown>> = {}
    try {
      const given = prefetched ?? (await accepted(registration, sessionActs.act, { action: 'askMail', input: await askOf(mail, registration, send) }))
      if (isObject(given)) answer = given
      await keepTimes(mail.id, answer['times'])
      if (answer['sent'] === true) sentWithAsk.add(mail.id)
    } catch (error) {
      if (error instanceof NotTaken) {
        asked.delete(key)
        throw error
      }
      if (error instanceof Undelivered) {
        asked.delete(key)
        throw new NotTaken(error.message)
      }
      if (isRefused(error) && mail.byPerson !== true) {
        await refuseMail(mail, error.message)
        return undefined
      }
      if (!(error instanceof RpcError && error.code === rpcCodes.methodNotFound)) report(error)
      return mail
    }
    if (typeof answer['refuse'] === 'string' && mail.byPerson !== true) {
      await refuseMail(mail, answer['refuse'])
      return undefined
    }
    if (typeof answer['discard'] === 'string' && !isPersons(mail)) {
      const deliveredAt = new Date(now()).toISOString()
      await computer.discarded(mail.id, answer['discard'], deliveredAt)
      heardMail({ ...mail, deliveredAt, discarded: answer['discard'] })
      changed({ session: mail.session, part: 'mail' })
      return undefined
    }
    const text = typeof answer['text'] === 'string' ? answer['text'] : undefined
    const type = answer['type'] === Prompt || answer['type'] === Note ? answer['type'] : undefined
    const reworded: Mail = { ...mail, ...(text === undefined ? {} : { text }), ...(type === undefined ? {} : { type }) }
    if (text !== undefined || type !== undefined) await computer.amend(mail.id, { ...(text === undefined ? {} : { text }), ...(type === undefined ? {} : { type }) })
    const target = answer['session']
    if (!SessionId.is(target)) return reworded
    if ([...mail.via, mail.session].includes(target)) {
      if (isPersons(mail)) return reworded
      await refuseMail(reworded, `mail ${mail.id} looped`)
      return undefined
    }
    const moved: Mail = { ...reworded, session: target, via: [...mail.via, mail.session] }
    await computer.amend(mail.id, { session: target, via: moved.via })
    changed({ session: mail.session, part: 'mail' })
    changed({ session: target, part: 'mail' })
    heardMail(moved, [mail.session])
    void deliver(target).catch(report)
    return undefined
  }

  const orderOf = (mail: Mail) => mail.post?.split('-')[0] ?? `${mail.id}`

  const isWithProcess = (mail: Mail, pid: number | undefined) => mail.state === 'starting' || (mail.state === 'held' && (pid === undefined || mail.handedTo === undefined || mail.handedTo === pid))

  const stated = async (mail: Mail, state: MailState, change: MailChange = {}) => {
    const at = new Date(now()).toISOString()
    await computer.stated(mail.id, { state, at, ...change })
    onMail({ ...mail, state, stateAt: at })
  }

  const finish = async (mail: Mail) => {
    handedOver(mail.id)
    const deliveredAt = new Date(now()).toISOString()
    await computer.delivered(mail.id, deliveredAt)
    heardMail({ ...mail, deliveredAt })
    onIntake({ ...mail, deliveredAt })
  }

  const holdFor = async (mail: Mail, session: SessionId, pid = registrationOf(session)?.pid) => {
    await stated(mail, 'held', pid === undefined ? {} : { handedTo: pid })
    if (!handing.has(mail.id)) hand(mail, session, now())
    after(acceptMs + 1, () => handing.has(mail.id) && changed({ session, part: 'status' }))
    watch(session)
    changed({ session, part: 'mail' })
  }

  const notStarted = async (mail: Mail, why = 'did not start') => {
    handedOver(mail.id)
    const tries = (mail.tries ?? 0) + 1
    await stated(mail, 'queued', { tries, nextAt: new Date(now() + retryMs[Math.min(tries, retryMs.length) - 1]!).toISOString() })
    const back = mail.via.includes(mail.session) ? undefined : mail.via.at(-1)
    if (back === undefined || tries < 2) return
    const returned: Mail = { ...mail, session: back, via: [...mail.via, mail.session] }
    await computer.amend(mail.id, { session: back, via: returned.via })
    report(new Error(`Mail ${mail.id} went back to session ${back}, which had handed it to session ${mail.session}, which ${why}.`))
    changed({ session: mail.session, part: 'mail' })
    changed({ session: back, part: 'mail' })
    heardMail(returned, [mail.session])
    void deliver(back).catch(report)
  }

  const didNotStart = async (session: SessionId) => {
    await inOrder(session, async () => {
      const unheld = (await computer.queued(session)).filter((mail) => mail.state !== 'held')
      const starting = unheld.filter((mail) => mail.state === 'starting')
      for (const mail of starting.length > 0 ? starting : unheld) await notStarted(mail)
      changed({ session, part: 'mail' })
    })
    void deliver(session).catch(report)
  }

  const watched = new Set<SessionId>()

  const watch = (session: SessionId) => {
    if (watched.has(session)) return
    watched.add(session)
    after(acceptMs, () => {
      watched.delete(session)
      void askHeld(session).catch(report)
    })
  }

  const answersOf = async (registration: Registration, mails: readonly Mail[]): Promise<Readonly<Record<string, unknown>>> => {
    try {
      const given = await accepted(registration, sessionActs.act, { action: 'askHeld', input: { mails: mails.map((mail) => ({ id: mail.id, text: labelledText(mail), ...(mail.state === 'starting' ? { isStarting: true } : {}), sentAt: mail.sentAt, type: mail.type })) } })
      return isObject(given) ? given : {}
    } catch (error) {
      if (!(error instanceof NotTaken || error instanceof Undelivered)) report(error)
      return {}
    }
  }

  const isInConversationOf = async (session: SessionId, checked: readonly Mail[]) => {
    const oldest = Math.min(...checked.map((mail) => Date.parse(mail.sentAt)))
    const said: { readonly at: number; readonly text: string }[] = []
    const ask = async (options: Readonly<Record<string, unknown>>) => (await computer.read(session, 'messages', options, registeredSession)) as Message[]
    await (async () => {
      for await (const page of messagePages(ask, {}))
        for (const message of page) if ((message.type === Prompt || message.type === Note) && Date.parse(message.at) >= oldest) said.push({ at: Date.parse(message.at), text: message.text })
    })().catch(report)
    return (mail: Mail) => {
      const after = said.filter((each) => each.at >= Date.parse(mail.sentAt)).map((each) => each.text)
      const text = labelledText(mail)
      return saysMail(after, mail.id, text) || (mail.type === Note && after.some((each) => each.includes(text)))
    }
  }

  const askHeld = (session: SessionId) =>
    inOrder(session, async () => {
      const flying = (await computer.queued(session)).filter((mail) => mail.state === 'held' || mail.state === 'starting')
      if (flying.length === 0) return
      const registration = registrationOf(session)
      if (registration === undefined) {
        const found = await computer.session(session, registeredSession, toldAt(), 'askHeld')
        const sinceOf = (mail: Mail) => Date.parse(mail.stateAt ?? mail.sentAt)
        const over = flying.filter((mail) => found?.isRunning !== true || now() - sinceOf(mail) >= longestMs)
        const checked = flying.filter((mail) => over.includes(mail) || handedToHooks.has(mail.id))
        const isInConversation = checked.length === 0 || found === undefined ? () => false : await isInConversationOf(session, checked)
        for (const mail of checked) {
          if (isInConversation(mail)) await finish(mail)
          else if (over.includes(mail) && (mail.state === 'held' || now() - sinceOf(mail) >= wokenCheckMs)) await notStarted(mail)
        }
      } else {
        const answers = registration.tellsHeld === true ? await answersOf(registration, flying) : undefined
        for (const mail of flying) {
          const answer = answers === undefined ? (mail.state === 'starting' ? 'taken' : 'unasked') : answers[mail.id]
          if (answer === 'unasked') continue
          if (answer === 'taken') await finish(mail)
          else if (answer === 'held') await holdFor(mail, session)
          else if (mail.state === 'held') {
            handedOver(mail.id)
            await stated(mail, 'queued')
          } else if (now() - Date.parse(mail.stateAt ?? mail.sentAt) >= longestMs) await notStarted(mail)
        }
      }
      if ((await computer.queued(session)).some((mail) => mail.state === 'held' || mail.state === 'starting')) watch(session)
      changed({ session, part: 'mail' })
      void deliver(session).catch(report)
    })

  const settleMail = (session: SessionId) => void askHeld(session).then(() => deliver(session)).catch(report)

  const retargeted = (mail: Mail, session: SessionId): SessionId | undefined => {
    if (mail.post === undefined || mail.via.length > 0 || registrationOf(session) !== undefined) return undefined
    const sessions = computer.agentSessions(computer.agentOf(session))
    const running = sessions.find((each) => registrationOf(each) !== undefined)
    if (running !== undefined) return running
    const own = (mail.tries ?? 0) >= 2 ? sessions.at(-1) : undefined
    return own === session ? undefined : own
  }

  const takers = new Map<SessionId, (text: string | null) => void>()
  const handedToHooks = new Set<MailId>()
  const rechecking = new Set<SessionId>()
  let unreached: ReadonlySet<SessionId> = new Set()

  const answerTaker = (session: SessionId, text: string | null) => {
    const taker = takers.get(session)
    takers.delete(session)
    taker?.(text)
  }

  const take = (session: SessionId, signal: AbortSignal) =>
    new Promise<string | null>((resolve) => {
      answerTaker(session, null)
      if (signal.aborted || registrationOf(session) !== undefined) return resolve(null)
      takers.set(session, resolve)
      signal.addEventListener('abort', () => takers.get(session) === resolve && answerTaker(session, null), { once: true })
      void deliver(session).catch(report)
    })

  const hookText = (mail: Mail) => {
    const text = labelledText(mail)
    return mailIdsIn(text).includes(mail.id) ? text : `<${mailTag} id="${mail.id}"${mail.asUser ? ' by="the person"' : ''}>\n${text}\n</${mailTag}>`
  }

  const handToTaker = async (session: SessionId) => {
    if (registrationOf(session) !== undefined) return answerTaker(session, null)
    if (!takers.has(session) || !unreached.has(session)) return
    const waiting = (await computer.queued(session)).filter((mail) => mail.state !== 'held' && mail.state !== 'starting' && (mail.nextAt === undefined || Date.parse(mail.nextAt) <= now()))
    if (!waiting.some((mail) => mail.type === Prompt)) return
    const running = await processOf(session)
    if (running?.status !== 'running' && running?.hasBackgroundWork !== true) {
      if (rechecking.has(session)) return
      rechecking.add(session)
      after(takeRecheckMs, () => {
        rechecking.delete(session)
        if (takers.has(session)) void deliver(session).catch(report)
      })
      return
    }
    const taker = takers.get(session)
    takers.delete(session)
    const texts: string[] = []
    let length = 0
    for (const mail of waiting) {
      const text = hookText(mail)
      length += text.length
      if (texts.length > 0 && length > hookChars) break
      texts.push(text)
      handedToHooks.add(mail.id)
      await holdFor(mail, session, running.pid)
    }
    taker?.(texts.join('\n'))
    onHandedToHook(session)
  }

  const leftAtEnd = async (session: SessionId, mail: Mail): Promise<boolean> => {
    const end = (await computer.keptSessions(session))[0]?.end
    if (end?.reason !== 'end' || Date.parse(mail.sentAt) >= Date.parse(end.at)) return false
    if (mail.via.length > 0 && !mail.via.includes(session)) {
      await notStarted({ ...mail, tries: Math.max(mail.tries ?? 0, 1) }, 'was ended')
      return true
    }
    if (end.by === undefined || mail.post !== undefined || isPersons(mail)) return false
    const why = 'the session was ended before it took this message'
    const returnPath = mail.sender ?? mail.from
    const senderEnd = returnPath === undefined ? undefined : (await computer.keptSessions(returnPath))[0]?.end
    const isNoted = mail.task === undefined && mail.caller !== serveCaller && !(senderEnd?.reason === 'end' && senderEnd.by !== undefined)
    if (isNoted) await refuseMail(mail, why)
    else await failMail(mail, why)
    return true
  }

  const deliver = (session: SessionId) =>
    inOrder(session, async () => {
      const done: MailId[] = []
      let unheld: Unheld | undefined
      if (takers.has(session)) await handToTaker(session)
      const queued = await computer.queued(session)
      const registered = registrationOf(session)
      const together = registered === undefined || isDraining(registered) ? new Map<MailId, unknown>() : await askedTogether(queued, registered)
      const inFlight = new Set<string>()
      for (const listed of queued) {
        let mail = listed
        const order = orderOf(mail)
        if (inFlight.has(order)) continue
        if (mail.state === 'held' || mail.state === 'starting') {
          if (isWithProcess(mail, registrationOf(session)?.pid)) {
            if (mail.state === 'held' && !handing.has(mail.id)) hand(mail, session, Date.parse(mail.stateAt ?? mail.sentAt))
            watch(session)
            if (mail.state === 'starting' || registrationOf(session) === undefined) inFlight.add(order)
            continue
          }
          handedOver(mail.id)
        }
        const target = retargeted(mail, session)
        if (target !== undefined) {
          await computer.amend(mail.id, { session: target })
          changed({ session, part: 'mail' })
          changed({ session: target, part: 'mail' })
          void deliver(target).catch(report)
          continue
        }
        const registration = registrationOf(session)
        if (isDraining(registration)) break
        const route: Unheld | { readonly to: 'registration'; readonly registration: Registration } = registration === undefined ? (unheld ??= await unheldRoute(session)) : { to: 'registration', registration }
        if ((route.to === 'wake' || route.to === 'nowhere') && (await leftAtEnd(session, mail))) continue
        if (route.to === 'nowhere') {
          if (mail.via.length === 0 || now() - Date.parse(mail.sentAt) <= longestMs) break
          await notStarted({ ...mail, tries: 1 })
          continue
        }
        if (route.to === 'wait' || (route.to === 'wake' && route.ended.isHeadless)) break
        if (route.to === 'wake' && done.length > 0) break
        // A paused task's answer waits for the session that was ended to come back by itself.
        if (route.to === 'wake' && mail.task !== undefined && (await computer.tasks({ child: mail.task }))[0]?.pausedWith === session) continue
        if (route.to === 'wake' && mail.nextAt !== undefined && Date.parse(mail.nextAt) > now()) {
          inFlight.add(order)
          continue
        }
        if (route.to === 'registration') {
          await asking(mail)
          const consulted = await consult(mail, route.registration, sendOf(mail), together.get(mail.id)).catch((error: unknown) => {
            if (error instanceof NotTaken) return null
            throw error
          })
          if (consulted === null) break
          if (consulted === undefined) continue
          mail = consulted
        }
        const sent = { type: mail.type, text: labelledText(mail), ...(mail.asUser ? { as: Person } : {}) }
        const context = mail.caller === undefined ? {} : { caller: mail.caller }
        let isHanded = false
        if (route.to !== 'wake') await stated(mail, 'sent')
        try {
          if (route.to === 'wake') await computer.unheld(session, 'send', sent, { ...context, ...(mail.from === undefined ? {} : { sentBy: mail.from }) }, registeredSession)
          else if (route.to === 'device') {
            const carried = { key: mail.key ?? `${(await device()).id}/${mail.id}`, ...(mail.byPerson === true ? { byPerson: true } : {}), ...(mail.post === undefined ? {} : { post: mail.post }), ...(mail.context.tasks.length === 1 ? { task: mail.context.tasks[0] } : {}) }
            const unanswered = new Promise<never>((_, reject) => after(acceptMs, () => reject(new NotTaken(`${route.provider.device?.name ?? route.provider.mod} did not answer within ${acceptMs / 1000} s.`))))
            await Promise.race([providers.call({ interface: sessionsInterface, method: 'send', args: [session, { ...sent, ...carried }, { as: mail.asUser ? { account: Person, by: 'press' } : cmodAccount, ...context }], ...route.provider }), unanswered])
          }
          else {
            const sender = senderOf(mail)
            if (!sentWithAsk.delete(mail.id)) {
              if (sender !== undefined && (await messagedBySender(sender, mail))) isHanded = route.registration.tellsTook === true
              else await accepted(route.registration, sessionActs.act, { action: 'send', input: sent, ...context, mail: mail.id, sentAt: mail.sentAt })
            }
          }
        } catch (error) {
          if (route.to !== 'wake') await stated(mail, 'queued')
          if (error instanceof NotTaken || error instanceof Undelivered || route.to === 'device') break
          if (isRefused(error) && mail.byPerson !== true) {
            await refuseMail(mail, error.message)
            continue
          }
          if (!refused.has(mail.id)) report(error)
          refused.add(mail.id)
          break
        }
        refused.delete(mail.id)
        if (isHanded || (route.to === 'registration' && route.registration.tellsHeld === true)) {
          await holdFor(mail, session)
          continue
        }
        if (mail.type === Prompt && (route.to === 'wake' || (route.to === 'registration' && route.registration.asksMail === true))) handedPrompt(session)
        if (route.to === 'wake') {
          for (const lost of queued) if (lost.id !== mail.id && lost.state === 'starting') await stated(lost, 'queued')
          await stated(mail, 'starting')
          watch(session)
          changed({ session, part: 'mail' })
          break
        }
        await finish(mail)
        changed({ session, part: 'mail' })
        done.push(mail.id)
      }
    })

  const took = async (session: SessionId, ids: readonly number[], times: Readonly<Record<string, unknown>>) => {
    const isTaken = await inOrder(session, async () => {
      const mails = (await computer.queued(session)).filter((each) => ids.includes(each.id))
      for (const mail of mails) {
        await keepTimes(mail.id, times[mail.id])
        await finish(mail)
      }
      return mails.length > 0
    })
    if (!isTaken) return
    if (registrationOf(session)?.asksMail === true) handedPrompt(session)
    changed({ session, part: 'mail' })
    changed({ session, part: 'status' })
    void deliver(session).catch(report)
  }

  const reword = (session: SessionId, id: MailId, rewrite: (text: string) => string) =>
    inOrder(session, async () => {
      const mail = (await computer.queued(session)).find((each) => each.id === id && each.state === 'queued')
      if (mail === undefined) return false
      await computer.amend(id, { text: rewrite(mail.text) })
      changed({ session, part: 'mail' })
      return true
    })

  const expireQueued = async () => {
    for (const session of held.keys()) void settle(session).catch(report)
    for (const session of await computer.queuedSessions()) {
      void deliver(session).catch(report)
      if (onStuck === undefined) continue
      for (const mail of await computer.queued(session)) {
        if (mail.state === 'held' || !isPersons(mail) || mail.alarmedAt !== undefined || now() - Date.parse(mail.sentAt) < stuckMs) continue
        await onStuck(mail).then(() => computer.stated(mail.id, { alarmedAt: new Date(now()).toISOString() }), report)
      }
    }
    for (const task of await computer.tasks({ isElsewhere: true })) if (!follows.has(task.child)) await followTask(task).catch(report)
  }
  const sweepQueued = () => {
    void expireQueued().catch(report)
    after(sweepMs, sweepQueued)
  }
  after(0, sweepQueued)

  const asksSend = (written: SentMail) => (written.from === undefined ? undefined : registrationOf(written.from))?.asksMail === true

  const sendersAnswer = async (session: SessionId, written: SentMail, context: SessionContext): Promise<SentMail> => {
    const registration = written.from === undefined ? undefined : registrationOf(written.from)
    if (registration === undefined) return written
    const draft: Mail = { id: unsavedMail, session, to: session, ...withContext(written), via: [], sentAt: new Date(now()).toISOString() }
    const given = await accepted(registration, sessionActs.act, { action: 'askSend', input: { mail: draft } }).catch((error: unknown) => {
      if (!(error instanceof RpcError && error.code === rpcCodes.methodNotFound)) report(error)
      return null
    })
    const answer: Readonly<Record<string, unknown>> = isObject(given) ? given : {}
    if (typeof answer['refuse'] === 'string') {
      const caller = typeof context['caller'] === 'string' ? { caller: context['caller'] } : {}
      const id = await computer.queue({ session, ...written, ...caller, sentAt: draft.sentAt })
      await computer.failed(id, answer['refuse'])
      heardMail({ ...draft, ...caller, id, failure: answer['refuse'] })
      changed({ session: registration.session, part: 'mail' })
      throw new Error(`a beforeSend listener of session ${registration.session} refused the mail: ${answer['refuse']}`)
    }
    const from = SessionId.is(answer['from']) && answer['from'] !== written.from ? answer['from'] : undefined
    const { fromTitle: writtenTitle, fromAgent: writtenAgent, ...rest } = written
    const fromSession = from === undefined ? undefined : await computer.session(from, registeredSession, toldAt(), 'sendersAnswer')
    const fromTitle = from === undefined ? writtenTitle : fromSession?.title
    const fromAgent = from === undefined ? writtenAgent : fromSession?.agentType
    return {
      ...rest,
      ...(typeof answer['text'] === 'string' ? { text: answer['text'] } : {}),
      ...(answer['type'] === Prompt || answer['type'] === Note ? { type: answer['type'] } : {}),
      ...(from === undefined ? {} : { from, sender: registration.session }),
      ...(fromTitle === undefined ? {} : { fromTitle }),
      ...(fromAgent === undefined ? {} : { fromAgent }),
    }
  }

  const instanceOf = (session: SessionId): SessionId | undefined => {
    if (!computer.isBranch(session)) return session
    const sessions = computer.agentSessions(computer.agentOf(session))
    return sessions.find((each) => registrationOf(each) !== undefined) ?? sessions[0]
  }

  const boardListenersOf = (session: SessionId) => {
    const instance = instanceOf(session)
    return interfaces.listeners(boardInterface, boardCallEvent).filter(({ kind, connection, decider }) => kind === 'before' && decider === undefined && instance !== undefined && registrations.get(connection)?.session === instance)
  }

  const boardListenersFor = (session: SessionId) => {
    const instance = instanceOf(session)
    return interfaces.listeners(boardInterface, boardCallEvent).flatMap((listening) => {
      const registered = registrations.get(listening.connection)?.session
      return listening.kind === 'before' && listening.decider === undefined && registered !== undefined && (registered === session || registered === instance) ? [{ ...listening, isOwn: registered === session }] : []
    })
  }

  // A program's entry is a fact of the session's record, so it holds with no connection to the session. It is asked as a listener that never leaves.
  const restKeys = new Map<string, object>()
  const decidersFor = (session: SessionId): AskedListener[] => {
    const instance = instanceOf(session)
    const own = computer.boardDeciders(session)
    const inherited = instance === undefined || instance === session ? [] : computer.boardDeciders(instance).filter(({ caller }) => !own.some((each) => each.caller === caller))
    return [...own, ...inherited].map(({ decider, ...entry }) => {
      const key = `${session}\n${entry.caller}`
      const connection = restKeys.get(key) ?? {}
      restKeys.set(key, connection)
      return { ...entry, connection, isOwn: true, isLive: () => true, ask: (payload, signal) => providers.decide(decider, entry.caller, payload, signal) }
    })
  }

  const sameEntry = (one: BoardDecider, other: BoardDecider) => one.caller === other.caller && (one.id === other.id || (one.decider === other.decider && JSON.stringify(one.matcher) === JSON.stringify(other.matcher)))

  const startedMods = new WeakMap<object, Map<string, string | null>>()
  const startedIn = (session: SessionId, caller: string | undefined): Started | undefined => {
    const connection = registrationOf(session)?.connection
    const error = connection === undefined || caller === undefined ? undefined : startedMods.get(connection)?.get(caller)
    return error === undefined ? undefined : { error }
  }

  const namedFor = (matcher: SentMatcher, branch: SessionId, named: readonly (SessionId | undefined)[]): SentMatcher => {
    if (typeof matcher !== 'object' || matcher === null || Array.isArray(matcher)) return matcher
    const session = (matcher as Readonly<Record<string, SentMatcher>>)['session']
    return typeof session === 'string' && named.some((each) => each === session) ? { ...matcher, session: branch } : matcher
  }

  const heardCalls: ReturnType<typeof heardBoard> | undefined =
    board === undefined
      ? undefined
      : heardBoard({
          implementation: board,
          listeners: (session) => [...boardListenersFor(session).map((listening) => ({ ...listening, isLive: () => registrations.has(listening.connection), ask: (payload: unknown, signal: AbortSignal) => listening.connection.request(beforeMethod, { id: listening.id, payload } satisfies Heard, signal) })), ...decidersFor(session)],
          kept: (session) => computer.boardListeners(session),
          started: startedIn,
          isRegistered: (session) => registrationOf(session) !== undefined,
          nameOf: async (session) => {
            const instance = instanceOf(session)
            const found = instance === undefined ? undefined : await computer.session(instance, registeredSession, toldAt(), 'boardCall')
            return found === undefined || found.title === '' ? 'The agent' : found.title
          },
          now,
          after,
          report,
        })

  const actingAs = (session: SessionId): SessionId => (computer.isBranch(session) ? resolvedSession(SessionId.parse(computer.agentOf(session))) : session)

  const asItsAgent = async (mail: SentMail & { readonly from: SessionId }): Promise<SentMail> => {
    const instance = actingAs(mail.from)
    const title = (await computer.session(instance, registeredSession, toldAt(), 'asItsAgent'))?.title
    return { ...mail, from: instance, sender: mail.sender ?? mail.from, ...(title === undefined ? {} : { fromTitle: title }) }
  }

  const startFailed = async (session: SessionId, why: string): Promise<void> => {
    const startedBy = await computer.startedBy(session)
    const text = `Session ${session} did not start. ${why}`
    await computer.endSession(session, { ...endOf('lost'), message: text })
    changed({ session, part: 'running' })
    await didNotStart(session)
    if (startedBy === undefined) report(new Error(text))
    else await send(startedBy, { type: Note, text, from: { session, title: '' } }, { caller: serveCaller })
  }

  const sendOn = async (there: SessionDevice, named: SessionId, args: readonly unknown[]): Promise<unknown> => {
    const provider = await sessionsOn(there)
    if (provider === undefined) throw new RpcError(rpcCodes.notHeld, `${there.name}, which ran ${named}, is not linked, so it gets nothing.`)
    return providers.call({ interface: sessionsInterface, method: 'send', args, ...provider })
  }

  const sendElsewhere = async (session: SessionId, args: readonly unknown[]): Promise<unknown> => {
    const ran = await runnerElsewhere(session)
    if (ran !== undefined) return sendOn(ran, session, args)
    const [elsewhere] = await runningElsewhere(session, (provider, error) => report(new Error(`cmod could not ask ${nameOf(provider)} whether session ${session} runs there, so it sends it nothing through there: ${messageOf(error)}`)))
    if (elsewhere === undefined) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
    return elsewhere.ask('send', args)
  }

  const send = async (session: SessionId, input: unknown, context: SessionContext): Promise<SendReceipt & { readonly isHeld: boolean }> => {
    const given = isObject(input) ? input['id'] : undefined
    if (given !== undefined && (typeof given !== 'string' || given === '')) throw new RpcError(rpcCodes.invalidParams, 'send takes id as the text the same message is sent again under.')
    const key = given === undefined ? undefined : `id:${session}:${given}`
    const earlier = key === undefined ? undefined : await computer.queuedAs(key)
    if (earlier !== undefined) {
      const isConnected = registrationOf(session) !== undefined
      return { id: earlier, state: 'queued', isConnected, isHeld: isConnected }
    }
    const mail = sentMail(input)
    const written = mail.from !== undefined && computer.isBranch(mail.from) ? await asItsAgent({ ...mail, from: mail.from }) : mail
    const sent = asksSend(written) ? await sendersAnswer(session, written, context) : written
    const isConnected = registrationOf(session) !== undefined
    const found = isConnected ? undefined : await computer.session(session, registeredSession, toldAt(), 'send')
    if (!isConnected && found === undefined) return sendElsewhere(session, [session, input, { as: cmodAccount, ...context }]) as Promise<SendReceipt & { readonly isHeld: boolean }>
    const caller = typeof context['caller'] === 'string' ? { caller: context['caller'] } : {}
    const stored = { session, ...sent, ...(key === undefined ? {} : { key }), ...caller, sentAt: new Date(now()).toISOString() }
    const id = await computer.queue(stored)
    if (sent.type === Prompt) {
      onPrompt(session, true)
      await startRound(session)
    }
    heardMail({ ...withContext(stored), to: session, id, via: [] })
    changed({ session, part: 'mail' })
    void deliver(session).catch(report)
    return { id, state: 'queued', isConnected, isHeld: isConnected }
  }

  type Notify = { readonly session: SessionId; readonly condition: readonly WaitCondition[]; readonly caller: SessionId }
  const notifying = new Set<Notify>()

  const notified = async (session: SessionId) => {
    for (const each of [...notifying].filter((entry) => entry.session === session)) {
      const listed = await computer.session(session, registeredSession, toldAt(), 'notified')
      if (listed === undefined) continue
      const data = await viewOf(listed)
      const reached: WaitCondition = data.isRunning ? (data.process?.status ?? 'starting') : 'ended'
      if (!each.condition.includes(reached) || !notifying.delete(each)) continue
      await send(each.caller, { type: Note, text: `Session ${session} reached ${reached}.`, from: { session, title: data.title } }, { caller: serveCaller })
    }
  }

  const notify = async (session: unknown, options: unknown) => {
    const target = SessionId.parse(session)
    const { condition, session: caller } = (isObject(options) ? options : {}) as { readonly condition?: unknown; readonly session?: unknown }
    if (!SessionId.is(caller)) throw new RpcError(rpcCodes.invalidParams, 'notify takes the session to message, as { session }.')
    const conditions = Array.isArray(condition) && condition.length > 0 ? condition : ['ended']
    if (!conditions.every((each): each is WaitCondition => typeof each === 'string' && waitConditions.includes(each as WaitCondition))) throw new RpcError(rpcCodes.invalidParams, `notify takes a condition of ${waitConditions.join(', ')}.`)
    if (registrationOf(target) === undefined && (await computer.session(target, registeredSession, toldAt(), 'notify')) === undefined) throw new RpcError(rpcCodes.notHeld, `No session ${target} on this computer.`)
    notifying.add({ session: target, condition: conditions, caller })
    void notified(target).catch(report)
    return null
  }

  const readMail = async (session: SessionId, options: Readonly<Record<string, unknown>>) => {
    const kept = (await computer.mail(session, { ...(typeof options['last'] === 'number' ? { last: options['last'] } : {}), ...(MailId.is(options['id']) ? { id: options['id'] } : {}) })).map((mail) => mailSeenBy(mail, session))
    if (kept.length > 0 || registrationOf(session) !== undefined || (await computer.session(session, registeredSession, toldAt(), 'readMail')) !== undefined) return kept
    throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
  }

  const owesWake = (task: KeptTask) => {
    const answeredAt = registrationOf(task.parent)?.told.lastTurn?.at
    return task.wakeDeliveredAt === undefined || answeredAt === undefined || Date.parse(task.wakeDeliveredAt) > Date.parse(answeredAt)
  }

  const waitsForTask = async (parent: SessionId): Promise<boolean> => {
    const [own, owed] = await Promise.all([computer.tasks({ isOpen: true, of: parent }), computer.tasks({ isOwed: true, of: parent })])
    if (owed.some(owesWake)) return true
    const unregistered = own.filter((task) => registrationOf(task.child) === undefined)
    const here = unregistered.length === 0 ? undefined : (await device()).id
    const unheld = unregistered.filter((task) => task.device === undefined || task.device === here)
    const unheldRuns = new Set(await Promise.all(unheld.map(async (task) => ((await computer.status(task.child, toldAt())).process === undefined ? undefined : task))))
    return own.some((task) => !unheld.includes(task) || unheldRuns.has(task))
  }

  const processOf = async (session: SessionId) => withStatus({ id: session, ...(await computer.status(session, toldAt())) }, registrationOf(session)).process

  const withQuestion = <Listed extends StatusSource>(shown: Listed & SessionStatusData): Listed & SessionStatusData => {
    const asked = shown.process?.status === 'waiting' && shown.waitingFor !== undefined ? computer.asks(shown.id) : undefined
    return asked === undefined ? shown : { ...shown, waitingFor: { ...(shown.waitingFor as NonNullable<SessionData['waitingFor']>), ...asked } }
  }

  const withStatus = <Listed extends StatusSource>(listed: Listed, registration: Pick<Registration, 'told' | 'toldAt'> | undefined): Listed & SessionStatusData => {
    const shown = withQuestion(toldStatus(listed, registration))
    const told = isHeldForPerson(listed.id) && shown.process !== undefined ? { ...shown, process: { ...shown.process, status: 'waiting' as const }, waitingFor: { dialog: 'message' } } : shown
    const process = told.process === undefined ? undefined : { ...told.process, ...(told.process.status === 'ready' && awaitsTurn(told) ? { status: 'running' as const } : {}) }
    if (process === undefined) return told
    const isCopyWorking = !process.hasBackgroundWork && runningCopiesOf(listed.id).some((copy) => copy.told.status !== undefined && copy.told.status !== 'ready')
    return { ...told, process: isCopyWorking ? { ...process, hasBackgroundWork: true } : process }
  }

  const toldStatus = <Listed extends StatusSource>(given: Listed, registration: Pick<Registration, 'told' | 'toldAt'> | undefined): Listed & SessionStatusData => {
    const listed = withRecord(given, terminalRecords?.(given.id))
    if (registration === undefined) return listed
    const { told, toldAt: statusAt } = registration
    const recordedStatus = listed.process?.status
    const isRecorded = recordedStatus !== undefined && recordedStatus !== 'starting'
    const status = isRecorded ? recordedStatus : (told.status ?? recordedStatus)
    const isShell = isRecorded && recordedStatus === 'running' && listed.process?.hasBackgroundWork === true
    const settled = isShell && told.status === 'ready' ? 'ready' : status
    const statusSince = isRecorded || told.status === undefined || statusAt === 0 ? listed.process?.statusSince : new Date(statusAt).toISOString()
    const recorded = listed.waitingFor
    const waitingFor = settled !== 'waiting' || told.waitingFor === undefined ? recorded : { ...told.waitingFor, ...(recorded === undefined ? {} : { dialog: recorded.dialog }) }
    const process = listed.process === undefined || settled === undefined ? {} : { process: { ...listed.process, status: settled, hasBackgroundWork: listed.process.hasBackgroundWork === true || told.hasBackgroundWork === true, jobs: told.jobs ?? listed.process.jobs ?? [], ...(statusSince === undefined ? {} : { statusSince }) } }
    return { ...listed, ...process, ...(waitingFor === undefined ? {} : { waitingFor }), ...(told.contextPercent === undefined ? {} : { contextPercent: told.contextPercent }), ...(told.lastTurn === undefined ? {} : { lastTurn: told.lastTurn }), ...(told.openCall === undefined || settled === 'ready' ? {} : { openCall: told.openCall }) }
  }

  const timedCall = <Result>(named: string, run: () => Promise<Result>): Promise<Result> => computer.timings?.call(named, run) ?? run()
  const timed = <Result>(step: string, run: () => Promise<Result>): Promise<Result> => computer.timings?.step(step, run) ?? run()
  const queuedRows = async () => new Set(await computer.queuedSessions())

  const listHere = async (scope: Readonly<Record<string, unknown>>) => {
    const found = await computer.sessions(scope, registeredSession, toldAt())
    const [rows, queued] = await Promise.all([timed('kept sessions', () => keptRows()), timed('queued sessions', queuedRows)])
    const own = (await device()).id
    const claims = await timed('claimed tasks', claimedTasks)
    const all = await timed('task threads', () => Promise.all(found.map((each) => withTask(restoreOf(withStatus(withAgent(each, own), registrationOf(each.id)), rows, queued), claims))))
    const parent = typeof scope['parent'] === 'string' ? SessionId.parse(scope['parent']) : undefined
    if (parent === undefined) return agentRows(all)
    const agent = computer.agentOf(parent)
    return all.filter((row) => row.id !== parent && (row.parent === parent || (row.agent === agent && computer.isBranch(row.id))))
  }
  const listSessions = (scope: Readonly<Record<string, unknown>> = {}) => timedCall('list of sessions', () => listHere(scope))

  const callAgent = async (asked: SessionId, action: string, given: unknown, said: SessionContext): Promise<unknown> => {
    const [input, context] = actedCall(action, given, said)
    if (action === 'send' && context['task'] === undefined && computer.isBranch(asked)) {
      const from = isObject(input) && isObject(input['from']) && SessionId.is(input['from']['session']) ? input['from']['session'] : undefined
      const isReached = isOfAgent(from, asked) || computer.agentSessions(computer.agentOf(asked)).length === 0
      return call(isReached ? asked : actingAs(asked), action, input, context)
    }
    const isElsewhere = agentIdPattern.test(asked) && (await agentElsewhere(asked)) !== undefined
    if (!isElsewhere && (action === 'abort' || action === 'end')) await Promise.all(runningCopiesOf(resolvedSession(asked)).map((copy) => call(copy.session, action, null, context).catch(report)))
    return call(asked, action, input, context)
  }

  const readHere = async (asked: SessionId) => {
    const elsewhere = agentIdPattern.test(asked) ? await timed('asked other computers', () => agentElsewhere(asked)) : undefined
    if (elsewhere !== undefined) return elsewhere.session
    const session = resolvedSession(asked)
    const found = (await computer.session(session, registeredSession, toldAt(), 'listSessions')) ?? computer.unstarted?.(session)
    if (found === undefined) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
    return viewOf(found)
  }
  const readSession = (asked: SessionId) => timedCall(`read of session ${asked}`, () => readHere(asked))

  const implementation: Implementation = {
    sessions: listSessions,
    session: readSession,
    search: (text: string, options: Readonly<Record<string, unknown>> = {}) => computer.search(text, options),
    repository: (folder: unknown) => {
      if (typeof folder !== 'string') throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.repository takes a folder as text.`)
      return computer.repository(folder)
    },
    harnesses,
    start,
    subscribe: async (session: SessionId, after?: unknown): Promise<SessionSubscribed> => {
      const before = latestOf(session)
      const found = await computer.session(session, registeredSession, toldAt(), 'listSessions')
      if (found === undefined) throw new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)
      const missed = missedSince(session, after)
      if (missed !== undefined) return { sequence: latestOf(session), changes: missed }
      return { sequence: before, changes: [], snapshot: await viewOf(found) }
    },
    export: cancellable(async (session: unknown, options: unknown, context: unknown, signal?: AbortSignal) => {
      const after = isObject(options) ? options['after'] : undefined
      if (!isObject(options) || typeof options['to'] !== 'string' || (after !== undefined && !(isObject(after) && typeof after['cursor'] === 'string')) || (options['isAll'] !== undefined && typeof options['isAll'] !== 'boolean')) throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.export takes { to, after?, isAll? }: the path to write, the export it follows, and whether it holds every file of the session.`)
      return computer.export(SessionId.parse(session), options as ExportOptions, isObject(context) ? context : {}, signal)
    }),
    import: async (from: unknown, context?: unknown) => {
      senderOfAccount('import', isObject(context) ? context['as'] : undefined)
      if (!isObject(from) || !Array.isArray(from['paths']) || from['paths'].length === 0 || !from['paths'].every((path) => typeof path === 'string') || ['cwd', 'id', 'title'].some((key) => from[key] !== undefined && typeof from[key] !== 'string')) throw new RpcError(rpcCodes.invalidParams, `${sessionsInterface}.import takes the export files to read as { paths, cwd?, id?, title? }.`)
      const { import: importSession } = computer
      return importSession(from as { readonly paths: readonly string[]; readonly cwd?: string; readonly id?: string; readonly title?: string }, isObject(context) ? context : {})
    },
    read: async (session: SessionId, part: string, options: Readonly<Record<string, unknown>> = {}) => {
      if (part === 'mail') return readMail(session, options)
      if ((part === 'messages' || part === 'turns') && typeof options['reader'] === 'string') await acknowledge(session, options['reader'])
      const read = await computer.read(session, part, options, registeredSession)
      if (options['exports'] !== undefined) return read
      const saved = part === 'tasks' && Array.isArray(read) && (options['task'] === undefined || options['all'] === true) ? [...(read as TaskData[]), ...(await computer.tasks({ parent: session })).map(taskDataOf)].toSorted((first, second) => first.openedAt.localeCompare(second.openedAt)) : read
      const registration = registrationOf(session)
      const ended = registration?.told.lastTurn
      if (part === 'turns' && options['task'] === undefined && ended !== undefined) return (saved as TurnData[]).map((turn) => (turn.closedAt === undefined && turn.openedAt <= ended.at ? { ...turn, closedAt: ended.at, reason: ended.reason } : turn))
      if (part !== 'tasks' || registration === undefined) return saved
      return registration.connection.request(sessionActs.tasks, { saved, options }).catch((error: unknown) => {
        if (error instanceof RpcError && error.code === rpcCodes.methodNotFound) return saved
        throw error
      })
    },
    notify: (session: unknown, options?: unknown) => notify(session, options),
  ...Object.fromEntries(sessionActions.map((action) => [action, (session: unknown, input?: unknown, context?: unknown) => callAgent(SessionId.parse(session), action, input ?? null, isObject(context) ? context : {})])),
  }

  const showing = async (session: string) => {
    const registration = registrationOf(session)
    if (registration !== undefined) return registration.connection
    const isRunning = (await computer.session(SessionId.parse(session), registeredSession, new Map(), 'showing'))?.isRunning === true
    throw new RpcError(rpcCodes.notHeld, isRunning ? `Session ${session} runs here, but no cmod plugin of 7.0.0 or later in it reaches cmod serve, so its views show only in Claude Code. Run /reload-plugins in it to show them here.` : `No session ${session} runs on this computer, so it shows no UI.`)
  }

  const computerUi = async (mod: string, method: string, args: readonly unknown[]) => {
    const provider = (await localComputerViews()).find((identity) => identity.mod === mod)
    if (provider === undefined) throw new RpcError(rpcCodes.notProvided, `No program of ${mod} draws a computer view on this computer.`)
    const asked = (name: string, given: readonly unknown[]) => providers.call({ interface: computerViewsInterface, method: name, args: given, ...provider })
    if (method === 'views') return asked('views', [])
    if (method === 'draw') {
      const [part, at] = args as readonly [{ readonly id: string }, { readonly columns: number; readonly surface: string }]
      return asked('draw', [part.id, { columns: at.columns, surface: at.surface }])
    }
    if (method === 'press') return asked('press', args)
    if (method === 'widgets' || method === 'pages') return []
    if (method === 'markdown') throw new RpcError(rpcCodes.invalidParams, `${computerPlace}${mod} draws no conversation, so it styles no markdown.`)
    if (method === 'row') throw new RpcError(rpcCodes.invalidParams, `${computerPlace}${mod} draws no conversation, so it styles no row.`)
    if (method === 'readResource') throw new RpcError(rpcCodes.invalidParams, `${computerPlace}${mod} draws no app, so it reads no resource.`)
    return null
  }

  const askedUi = async (session: string, method: string, args: readonly unknown[]) => {
    if (session.startsWith(computerPlace)) return computerUi(session.slice(computerPlace.length), method, args)
    try {
      return await (await showing(session)).request(sessionActs.ui, { method, args: [session, ...args] })
    } catch (error) {
      if (!(error instanceof RpcError && error.code === rpcCodes.methodNotFound)) throw error
      throw new RpcError(rpcCodes.methodNotFound, `Session ${session} runs a cmod plugin older than this cmod serve, so its views show only in Claude Code. Run /reload-plugins in it to show them here.`)
    }
  }

  type ShownPart = { readonly mod: string; readonly id: string }
  type ShownSet = { readonly parts: readonly ShownPart[]; readonly isHost: boolean; readonly until: number }
  const shownSets = new Map<string, Map<string, ShownSet>>()
  let anyReported = false
  const toldShown = new Map<string, string>()
  const shownAt = new Map<SessionId, number>()
  const perSession = { counts, kept, lastTurns, toldUrls, shownAt, latestStatus, builds }
  const forgetSession = (session: string) => {
    for (const each of Object.values(perSession)) each.delete(session as SessionId)
    inTerminal.delete(session)
    dropped += 1
  }
  const toldNothing = JSON.stringify({ union: [], hosted: [], isHosted: false, isShown: false, canSee: true })
  const inTerminal = new Map<string, boolean>()

  const tellShown = (session: string) => {
    const sets = shownSets.get(session) ?? new Map<string, ShownSet>()
    for (const [client, set] of sets) if (set.until <= now()) sets.delete(client)
    if (sets.size === 0) shownSets.delete(session)
    const union = [...new Map([...sets.values()].flatMap(({ parts }) => parts).map(({ mod, id }) => [`${mod}/${id}`, { mod, id }])).values()].sort((first, second) => `${first.mod}/${first.id}`.localeCompare(`${second.mod}/${second.id}`))
    const hosts = [...sets.values()].filter((set) => set.isHost)
    const isHosted = hosts.length > 0
    const hosted = [...new Map(hosts.flatMap(({ parts }) => parts).map(({ mod, id }) => [`${mod}/${id}`, { mod, id }])).values()].sort((first, second) => `${first.mod}/${first.id}`.localeCompare(`${second.mod}/${second.id}`))
    const isShown = sets.size > 0
    const canSee = isShown || shownSets.size === 0 || inTerminal.get(session) !== true
    const registration = registrationOf(session)
    const told = JSON.stringify({ union, hosted, isHosted, isShown, canSee })
    if (registration === undefined || (toldShown.get(session) ?? toldNothing) === told) return
    toldShown.set(session, told)
    void registration.connection.request(sessionActs.ui, { method: 'shown', args: [session, union, isHosted, isShown, canSee, hosted] }).catch((error: unknown) => {
      if (!isConnectionGone(error)) report(error)
    })
  }

  const tellAllShown = () => {
    for (const registration of registrations.values()) tellShown(registration.session)
  }

  const noteReported = () => {
    if (anyReported === shownSets.size > 0) return
    anyReported = shownSets.size > 0
    tellAllShown()
  }

  const lookedUp = (session: string) =>
    void terminals?.isIn(session).then(
      (isIn) => {
        if (inTerminal.get(session) === isIn) return
        inTerminal.set(session, isIn)
        tellShown(session)
      },
      (error: unknown) => report(error),
    )

  const show = async (session: string, client: unknown, parts: unknown, options: unknown) => {
    if (session.startsWith(computerPlace)) return null
    await showing(session)
    if (typeof client !== 'string' || client === '') throw new RpcError(rpcCodes.invalidParams, `${uiInterface}.show takes the client that shows the parts, a name its app picks.`)
    if (!Array.isArray(parts) || !parts.every((each) => isObject(each) && typeof each['mod'] === 'string' && typeof each['id'] === 'string')) throw new RpcError(rpcCodes.invalidParams, `${uiInterface}.show takes the parts it shows as { mod, id }[].`)
    const isHost = isObject(options) && options['isHost'] === true
    const isVisible = parts.length > 0 || isHost || (isObject(options) && options['isVisible'] === true)
    if (isVisible) shownAt.set(session as SessionId, now())
    const sets = shownSets.get(session) ?? new Map<string, ShownSet>()
    shownSets.set(session, sets)
    if (!isVisible) sets.delete(client)
    else sets.set(client, { parts: (parts as readonly ShownPart[]).map(({ mod, id }) => ({ mod, id })), isHost, until: now() + showLeaseMs })
    after(showLeaseMs, () => {
      tellShown(session)
      noteReported()
    })
    tellShown(session)
    noteReported()
    return null
  }

  const ui: Implementation = { ...Object.fromEntries(uiMethods.map((method) => [method, (session: string, ...args: unknown[]) => askedUi(session, method, args)])), show }

  const relisted = (session: string) => {
    for (const part of uiParts) interfaces.emit(uiInterface, 'Change', { session, part }, [session])
  }

  const terminal: Implementation | undefined =
    terminals === undefined
      ? undefined
      : {
          screen: (session: string) => terminals.screen(session),
          press: async (session: string, keys: unknown) => {
            if (typeof keys !== 'string') throw new RpcError(rpcCodes.invalidParams, `${terminalInterface}.press takes the keys as one string, such as "1\\r".`)
            await terminals.press(session, keys)
            interfaces.emit(terminalInterface, 'Pressed', { session }, [session])
            return null
          },
          show: async (session: string, place: unknown) => {
            if (!terminalPlaces.includes(place as TerminalPlace)) throw new RpcError(rpcCodes.invalidParams, `${terminalInterface}.show takes a place: ${terminalPlaces.join(', ')}.`)
            await terminals.show(session, place as TerminalPlace)
            interfaces.emit(terminalInterface, 'Shown', { session, place }, [session])
            return null
          },
        }

  const calls = new Map<string, number>()
  const methodTimes = new Map<string, { count: number; ms: number; maxMs: number }>()
  const clients = new WeakMap<Pick<Peer, 'request' | 'notify'>, string>()
  const clientPids = new WeakMap<Pick<Peer, 'request' | 'notify'>, number>()
  const callingOf = (connection: Pick<Peer, 'request' | 'notify'>) => {
    const session = registrations.get(connection)?.session
    if (session !== undefined) return `session ${session.slice(0, 8)}`
    if ('name' in connection && typeof connection.name === 'string') return connection.name
    const client = clients.get(connection)
    if (client !== undefined) return client
    const provider = providers.providerOn(connection as RpcConnection)
    return provider === undefined ? 'client' : `${provider.mod}/${provider.program ?? provider.mod}`
  }
  const interfaces = interfaceServer({
    ...(cursors === undefined ? {} : { cursors }),
    onCall: (connection, method, params) => {
      const last = Array.isArray(params) ? params.at(-1) : undefined
      const asking = isObject(last) && typeof last['asking'] === 'string' ? ` (${last['asking']})` : ''
      const part = method === `${sessionsInterface}.read` && Array.isArray(params) && typeof params[1] === 'string' ? ` ${params[1]}` : ''
      const key = `${callingOf(connection)} ${method}${part}${asking}`
      calls.set(key, (calls.get(key) ?? 0) + 1)
    },
    hears: (listening, payload) => hearsInbox(listening, payload) && (!isObject(payload) || !names.includes(listening.interface) || !SessionId.is(payload['session']) || hearsSession(listening, payload['session'])) && (!isObject(payload) || !namedOnlyParts.includes(payload['part']) || wantsPart(listening, payload['part'] as SessionsChange['part'])),
    replayed: (listening, payload) => {
      if (!names.includes(listening.interface) || listening.event !== 'Change' || !isObject(payload)) return payload
      const change = payload as SequencedChange
      if (!payloadParts.includes(change.part) || change.data !== undefined || change.status !== undefined || !wantsPart(listening, change.part)) return payload
      const known = replaying.get(payload)
      if (known !== undefined) return known
      const filled = payloadOf(change).then(
        (built) => ({ ...change, ...built }),
        (error: unknown) => {
          report(error)
          return payload
        },
      )
      replaying.set(payload, filled)
      return filled
    },
    initialOf: async (listening) =>
      names.includes(listening.interface) && listening.event === 'Change' ? (await Promise.all(await listSessions(listening.initial))).map((data) => ({ args: [data.id], payload: { session: data.id, part: 'running', sequence: latestOf(data.id), data } satisfies SequencedChange })) : [],
    implementations: { ...Object.fromEntries(names.map((name) => [name, implementation])), [uiInterface]: ui, [providersInterface]: {}, [storeInterface]: store, [programsInterface]: programChanges, ...(files === undefined ? {} : { [filesInterface]: files }), ...(database === undefined ? {} : { [databaseInterface]: database }), ...(log === undefined ? {} : { [logInterface]: log }), ...(workspace === undefined ? {} : { [workspaceInterface]: workspace }), ...(telemetry === undefined ? {} : { [telemetryInterface]: telemetry }), ...(agents === undefined ? {} : { [agentsInterface]: agents }), ...(mods === undefined ? {} : { [modsInterface]: mods.implementation }), ...(heardCalls === undefined ? {} : { [boardInterface]: heardCalls.implementation }), ...(terminal === undefined ? {} : { [terminalInterface]: terminal }) },
    onHeld: (listening) => {
      if (listening.interface === boardInterface) heardCalls?.moved()
      return listening.interface === filesInterface ? onFilesWatched() : undefined
    },
    onUnlisten: (connection, { id, caller, decider }) => {
      const session = registrations.get(connection)?.session
      if (decider !== undefined && session !== undefined) computer.keepBoardDeciders(session, computer.boardDeciders(session).filter((each) => each.caller !== caller || each.id !== id))
    },
    onListen: (connection, listening) => {
      if (listening.interface === uiInterface) {
        if (!uiEvents.includes(listening.event)) throw new RpcError(rpcCodes.methodNotFound, `${uiInterface} tells only Change, Redraw, Open, Close, and Notify.`)
        return
      }
      if (listening.interface === terminalInterface) {
        if (!terminalEvents.includes(listening.event)) throw new RpcError(rpcCodes.methodNotFound, `${terminalInterface} tells only ${terminalEvents.join(' and ')}.`)
        return
      }
      if (listening.interface === boardInterface) {
        if (!boardEvents.includes(listening.event)) throw new RpcError(rpcCodes.methodNotFound, `${boardInterface} tells only ${listed(boardEvents)}.`)
        const { id, caller, decider, matcher, timeoutMs, onFailure } = listening
        if (decider === undefined) return
        const session = registrations.get(connection)?.session
        if (session === undefined || caller === undefined) throw new RpcError(rpcCodes.invalidParams, `${listenMethod} of a decider takes a caller, on a connection that registered its session.`)
        checkInterfaceName(decider)
        const entry: BoardDecider = { id, caller, decider, ...(matcher === undefined ? {} : { matcher }), ...(timeoutMs === undefined ? {} : { timeoutMs }), ...(onFailure === undefined ? {} : { onFailure }) }
        computer.keepBoardDeciders(session, [...computer.boardDeciders(session).filter((each) => !sameEntry(each, entry)), entry])
        return
      }
      if (listening.interface === agentsInterface && listening.event === 'List' && listening.kind === 'before') return
      if (listening.event !== 'Change') throw new RpcError(rpcCodes.methodNotFound, listening.interface === providersInterface || isServed(listening.interface) ? `${listening.interface} tells only Change.` : `${listening.interface} tells only Change, because a mod hears only the session it runs in.`)
    },
    extraMethod: async (connection, method, params, signal) => {
      if (method === startedMethod) {
        const told = isObject(params) ? params : {}
        if (typeof told['caller'] !== 'string') throw new RpcError(rpcCodes.invalidParams, `${startedMethod} takes { caller, error? }.`)
        const known = startedMods.get(connection) ?? new Map<string, string | null>()
        known.set(told['caller'], typeof told['error'] === 'string' ? told['error'] : null)
        startedMods.set(connection, known)
        heardCalls?.moved()
        return { result: null }
      }
      const program = programMethodOf(method)
      if (program !== undefined) return answerProgram(connection as RpcConnection, method, program, params)
      if (method === sessionActs.starter) {
        const { pid } = (isObject(params) ? params : {}) as { readonly pid?: unknown }
        return { result: (typeof pid === 'number' ? await starterOf(pid) : undefined) ?? null }
      }
      if (method === sessionActs.initialize) {
        const { processId, clientInfo } = (isObject(params) ? params : {}) as { readonly processId?: unknown; readonly clientInfo?: { readonly name?: unknown; readonly version?: unknown } }
        if (typeof processId === 'number') clientPids.set(connection, processId)
        if (typeof clientInfo?.name === 'string') clients.set(connection, [clientInfo.name, typeof processId === 'number' ? String(processId) : undefined, typeof clientInfo.version === 'string' ? clientInfo.version : undefined].filter((part) => part !== undefined).join(' '))
        return { result: null }
      }
      const isFromDevice = deviceConnections.has((connection as RpcConnection).id) || providers.linksDevice(connection)
      const passed = isFromDevice ? undefined : await passedOn(method, params, signal)
      if (passed !== undefined) return passed
      if (method === `${sessionsInterface}.session` && Array.isArray(params) && SessionId.is(params[0])) {
        const [asked] = params
        const reader = registrations.get(connection)?.session
        if (reader !== undefined && computer.isBranch(asked) && !isOfAgent(reader, asked)) return { result: await readSession(actingAs(asked)) }
      }
      const pidAction = pidActions.find((action) => method === `${sessionsInterface}.${action}`)
      if (pidAction !== undefined) {
        const [session, input, context] = Array.isArray(params) ? (params as readonly unknown[]) : []
        const callerPid = clientPids.get(connection)
        return { result: await callAgent(SessionId.parse(session), pidAction, input ?? null, { ...(isObject(context) ? context : {}), ...(callerPid === undefined ? {} : { callerPid }) }) }
      }
      if (method === sessionActs.uiEvent) {
        const registration = registrations.get(connection)
        const { event, payload } = (isObject(params) ? params : {}) as { readonly event?: unknown; readonly payload?: unknown }
        if (registration !== undefined && typeof event === 'string' && uiEvents.includes(event)) interfaces.emit(uiInterface, event, { ...(isObject(payload) ? payload : {}), session: registration.session }, [registration.session])
        return { result: null }
      }
      if (method === sessionActs.register || method === registerBefore12) {
        const { session, project, cwd, acceptsMail, asksMail, tellsTook, tellsHeld, isHeadless, pid, replaces, forkedFrom, agentType } = params as RegisteredSession
        if (replaces !== undefined && replaces !== session) computer.joinAgent(session, replaces)
        else computer.agentOf(session, forkedFrom)
        const known = registrations.get(connection)
        for (const [each, registration] of registrations) if (registration.session === session && each !== connection) registrations.delete(each)
        registrations.set(connection, { session, project, cwd, connection, ...(acceptsMail === true ? { acceptsMail } : {}), ...(asksMail === true ? { asksMail } : {}), ...(tellsTook === true ? { tellsTook } : {}), ...(tellsHeld === true ? { tellsHeld } : {}), ...(isHeadless === true ? { isHeadless } : {}), ...(agentType === undefined ? {} : { agentType }), ...(pid === undefined ? {} : { pid }), ...(known?.session === session ? { told: known.told, toldAt: known.toldAt } : { told: {}, toldAt: 0 }) })
        for (const done of registeredWaits.get(session) ?? []) done()
        changed({ session, part: 'running' })
        relisted(session)
        toldShown.delete(session)
        inTerminal.delete(session)
        tellShown(session)
        lookedUp(session)
        settleMail(session)
        void (async () => {
          const agent = computer.agentOf(session)
          for (const other of await computer.queuedSessions()) if (other !== session && computer.agentOf(other) === agent) void deliver(other).catch(report)
        })().catch(report)
        void (async () => {
          await computer.ran(session, project)
          if (pid !== undefined) await adoptStarted(session, pid, replaces)
          if (isHeadless !== true) await computer.keepSession(session, new Date(now()).toISOString())
          if (computer.restsWith(session) === undefined) {
            await computer.moveSession(session, { pausedWith: null })
            await computer.pauseTask(session, null)
          }
          await resumePausedTasks(session)
          if (agentType !== undefined && forkedFrom === undefined) await moveSingleInstance(session, agentType, cwd, pid)
        })().catch(report)
        return { result: {} }
      }
      if (method === sessionActs.changed) {
        const told = params as SessionsChange
        if (told.part === 'metadata') await computer.indexed(told.session)
        changed(told)
        return { result: null }
      }
      if (method === sessionActs.stop) {
        const named = isObject(params) && SessionId.is(params['session']) ? params['session'] : registrations.get(connection)?.session
        if (named === undefined) throw new RpcError(rpcCodes.notHeld, `${sessionActs.stop} stops the session it names, and it named none.`)
        const waitedMs = isObject(params) && typeof params['waitedMs'] === 'number' ? params['waitedMs'] : undefined
        if (isObject(params) && params['takesMail'] === true && (await isTakingMail(named, waitedMs))) return { result: { isStopped: false, isTakingMail: true } }
        const message = endMessageOf(params) ?? (await computer.keptSessions(named))[0]?.end?.message
        const isStopped = await computer.stop(named, endOf('end', isObject(params) && typeof params['by'] === 'string' ? params['by'] : undefined, message))
        if (isStopped) {
          forgetAll(named)
          settleMail(named)
        }
        return { result: { isStopped } }
      }
      if (method === sessionActs.exited) return { result: null }
      if (method === sessionActs.take) {
        if (!isObject(params) || !SessionId.is(params['session'])) throw new RpcError(rpcCodes.invalidParams, `${sessionActs.take} takes { session }.`)
        return { result: { text: await take(SessionId.parse(params['session']), signal) } }
      }
      if (method === sessionActs.restart) {
        const named = isObject(params) && SessionId.is(params['session']) ? params['session'] : registrations.get(connection)?.session
        if (named === undefined) throw new RpcError(rpcCodes.notHeld, `${sessionActs.restart} restarts the session it names, and it named none.`)
        await computer.restart(named, {}, registeredSession)
        return { result: null }
      }
      if (method === sessionActs.status) {
        const registration = registrations.get(connection)
        const heardAt = now()
        const { session, sentAt, lag, repositoryUrl, repositoryRoot, ...wire } = (isObject(params) ? params : {}) as ToldWire & { readonly session?: unknown; readonly sentAt?: unknown; readonly lag?: unknown; readonly repositoryUrl?: unknown; readonly repositoryRoot?: unknown }
        const heard = toldOf(wire)
        if (registration === undefined || registration.session !== session) return { result: null }
        if (typeof sentAt === 'number') statusWork.maxTransitMs = Math.max(statusWork.maxTransitMs, heardAt - sentAt)
        if (isObject(lag)) {
          for (const [key, field] of [['waitedMs', 'maxPluginQueueMs'], ['hopMs', 'maxPluginHopMs'], ['fetchMs', 'maxPluginFetchMs']] as const) {
            const ms = lag[key]
            if (typeof ms === 'number') statusWork[field] = Math.max(statusWork[field], ms)
          }
        }
        const root = typeof repositoryRoot === 'string' ? repositoryRoot : undefined
        if (typeof repositoryUrl === 'string' && toldUrls.get(registration.session) !== `${repositoryUrl}\u0000${root ?? ''}`) {
          toldUrls.set(registration.session, `${repositoryUrl}\u0000${root ?? ''}`)
          void computer.keepRepository(registration.session, repositoryUrl, false, root).catch(report)
        }
        const carried = registration.told.lastTurn ?? lastTurns.get(registration.session)
        const told = heard.lastTurn === undefined && heard.status === 'ready' && carried !== undefined ? { ...heard, lastTurn: carried } : heard
        if (told.lastTurn !== undefined && told.lastTurn.at !== carried?.at) onTurn(registration.session, 'ended')
        if (told.lastTurn?.reason === 'stopped' && told.lastTurn.at !== carried?.at) void stopForegroundTasksOf(registration.session).catch(report)
        if (told.lastTurn !== undefined) lastTurns.set(registration.session, told.lastTurn)
        if (JSON.stringify(told) === JSON.stringify(registration.told)) return { result: null }
        const isMoved = told.status !== registration.told.status || JSON.stringify(told.waitingFor) !== JSON.stringify(registration.told.waitingFor)
        registrations.set(connection, { ...registration, told, toldAt: isMoved ? now() : registration.toldAt })
        if (told.status !== undefined && told.status !== 'ready' && registration.told.status !== told.status && (registration.told.status === undefined || registration.told.status === 'ready')) prompted.delete(registration.session)
        if (registration.told.status === 'ready' && told.status !== undefined && told.status !== 'ready') onPrompt(registration.session, false)
        if (told.askedTimes !== undefined && told.askedTimes !== registration.told.askedTimes) onPrompt(registration.session, true)
        statusHeardAt.set(registration.session, heardAt)
        if (told.status !== undefined && told.status !== registration.told.status) await computer.moveSession(registration.session, { isTurnOpen: told.status !== 'ready' })
        if (isMoved && told.status === 'waiting') await computer.readQuestion(registration.session)
        changed({ session: registration.session, part: 'status' })
        return { result: null }
      }
      if (method === sessionActs.answering) {
        const registration = registrations.get(connection)
        const { session, unsent } = (isObject(params) ? params : {}) as { readonly session?: unknown; readonly unsent?: unknown }
        if (registration !== undefined && registration.session === session && Array.isArray(unsent)) onAnswering(registration.session, unsent.map(String))
        return { result: null }
      }
      if (method === sessionActs.took) {
        const registration = registrations.get(connection)
        const { session, text, ids, times } = (isObject(params) ? params : {}) as { readonly session?: unknown; readonly text?: unknown; readonly ids?: unknown; readonly times?: unknown }
        if (registration !== undefined && registration.session === session) await took(registration.session, [...(typeof text === 'string' ? mailIdsIn(text) : []), ...(Array.isArray(ids) ? ids.map(Number) : [])], isObject(times) ? times : {})
        return { result: null }
      }
      if (method === sessionActs.end) {
        const registration = registrations.get(connection)
        const { session, reason } = (isObject(params) ? params : {}) as Partial<SessionEnded>
        if (registration === undefined || registration.session !== session || typeof reason !== 'string' || reason === 'other') return { result: null }
        registrations.set(connection, { ...registration, isEnded: true })
        const row = (await computer.keptSessions(session))[0]
        if (row !== undefined && row.pausedWith === undefined) await computer.endSession(session, endOf('quit'))
        return { result: null }
      }
      return undefined
    },
  })

  let computerHeard: readonly Subscription[] = []
  let hearingComputer = Promise.resolve()
  const localComputerViews = async () => {
    const own = (await device()).id
    return (await providers.list(computerViewsInterface)).filter((identity) => identity.device === undefined || identity.device.id === own)
  }
  const hearComputerViews = () =>
    (hearingComputer = hearingComputer.then(async () => {
      const listed = await localComputerViews()
      const replaced = computerHeard
      computerHeard = await Promise.all(
        listed.flatMap((identity) => {
          const session = `${computerPlace}${identity.mod}`
          return [
            providers.hear(listeningOf(computerViewsInterface, 'on', 'Redraw', [], undefined), identity, (payload) => interfaces.emit(uiInterface, 'Redraw', { ...(isObject(payload) ? payload : {}), mod: identity.mod, session }, [session])),
            providers.hear(listeningOf(computerViewsInterface, 'on', 'Notify', [], undefined), identity, (payload) => interfaces.emit(uiInterface, 'Notify', { ...(isObject(payload) ? payload : {}), mod: identity.mod, session }, [session])),
            providers.hear(listeningOf(computerViewsInterface, 'on', 'Change', [], undefined), identity, () => interfaces.emit(uiInterface, 'Change', { session, part: 'views' }, [session])),
          ]
        }),
      )
      for (const each of replaced) each.remove()
      for (const identity of listed) interfaces.emit(uiInterface, 'Change', { session: `${computerPlace}${identity.mod}`, part: 'views' }, [`${computerPlace}${identity.mod}`])
    }))

  const toldNames = new Set<string>(workspace === undefined ? [] : [workspaceInterface])
  const providersChanged: ChangedProviders = (name, from) =>
    (async () => {
      const at = from ?? (await device())
      const listened = interfaces.listeners(providersInterface, 'Change').map(({ matcher }) => (isObject(matcher) ? (matcher as Readonly<Record<string, unknown>>)['interface'] : undefined))
      for (const each of name === undefined ? new Set([...toldNames, ...listened.filter((named): named is string => typeof named === 'string')]) : [name]) {
        toldNames.add(each)
        interfaces.emit(providersInterface, 'Change', { interface: each, device: at } satisfies ProvidersChange)
        await onProvidersChange(each, from)
        if (each === sessionsInterface) void followTasksOn(at.id, from !== undefined).catch(report)
        if (each === computerViewsInterface && from === undefined) void hearComputerViews().catch(report)
      }
    })().catch(report)

  const onOwnProfile = (connection: Pick<Peer, 'request' | 'notify'>, method: string, params: unknown) => {
    if (method !== `${agentsInterface}.list` || !Array.isArray(params) || params.length !== 1) return params
    const session = registrations.get(connection)?.session
    const profile = session === undefined ? undefined : computer.profileOf(session)
    return profile === undefined ? params : [...params, profile]
  }
  const ownHandler = (connection: Pick<Peer, 'request' | 'notify'>): RpcHandler => {
    const handle = interfaces.handler(connection)
    return (method, params, signal) => handle(method, onOwnProfile(connection, method, asDeciding(connection, method, params)), signal)
  }

  // A Board call of the program that decides a session's calls is not decided, or it would ask itself.
  const asDeciding = (connection: Pick<Peer, 'request' | 'notify'>, method: string, params: unknown): unknown => {
    if (!method.startsWith(`${boardInterface}.`) || !Array.isArray(params)) return params
    const program = providers.providerOn(connection as RpcConnection)
    const [as, ...rest] = params as readonly unknown[]
    const session = sessionOfCaller(as)
    if (program === undefined || !SessionId.is(session) || !decidersFor(session).some(({ caller }) => caller === program.mod)) return params
    return [{ ...(isObject(as) ? as : { session }), isDeciding: true }, ...rest]
  }

  const typedInto = new Map<string, { readonly account: string; readonly until: number }>()
  const isPerson = (as: unknown) => isObject(as) && as['account'] === Person
  const asTyper = (connection: Pick<Peer, 'request' | 'notify'>, method: string, params: unknown): unknown => {
    const called = method === providerActs.call && isObject(params) ? params : undefined
    const [name, verb, args] = called === undefined ? [method.slice(0, method.indexOf('.')), method.slice(method.indexOf('.') + 1), params] : [called['interface'], called['method'], called['args']]
    if (!Array.isArray(args)) return params
    if (name === terminalInterface && verb === 'press') {
      const [session, , context] = args as readonly unknown[]
      const as = isObject(context) ? context['as'] : undefined
      if (typeof session !== 'string' || !isObject(as) || typeof as['account'] !== 'string') return params
      if (as['account'] === Person) typedInto.delete(session)
      else typedInto.set(session, { account: as['account'], until: now() + typedPressMs })
      return params
    }
    const session = registrations.get(connection)?.session
    const typer = session === undefined ? undefined : typedInto.get(session)
    if (typer === undefined || typer.until < now() || (name !== boardInterface && name !== sessionsInterface)) return params
    const as = { account: typer.account }
    const signed = args.map((each: unknown) => (isPerson(each) ? as : isObject(each) && isPerson(each['as']) ? { ...each, as } : each))
    return called === undefined ? signed : { ...called, args: signed }
  }

  const providers = routeProviders({ now, exiting: exit.signal, isOwn: (name) => names.includes(name) || name === uiInterface || name === providersInterface || isServed(name) || (terminal !== undefined && name === terminalInterface), listsSelf: (name) => name === providersInterface || isServed(name) || (terminal !== undefined && name === terminalInterface), changed: providersChanged, own: (connection) => ownHandler(connection), device, report, after, channel: (send) => routes.channel(send), ...(programs === undefined ? {} : { programs }) })

  const deviceConnections = new Set<string>()
  const routes = rpcRoutes({
    handle: (connection) => {
      const own = ownHandler(connection)
      return async (method, given, signal) => {
        const startedAt = now()
        const params = asTyper(connection, method, given)
        try {
          return await (providers.handler(connection, method, params, signal) ?? own(method, params, signal))
        } finally {
          const took = now() - startedAt
          const sender = method === beforeMethod ? providers.providerOn(connection) : undefined
          const key = sender === undefined ? method : `${method} from ${sender.mod}/${sender.program ?? sender.mod}`
          const held = methodTimes.get(key) ?? { count: 0, ms: 0, maxMs: 0 }
          methodTimes.set(key, { count: held.count + 1, ms: held.ms + took, maxMs: Math.max(held.maxMs, took) })
        }
      }
    },
    onClose: (connection) => {
      forget(connection)
      deviceConnections.delete(connection.id)
      interfaces.closed(connection)
      providers.closed(connection)
    },
    onUnpolled: (connection) => providers.unpolled(connection),
    now,
  })

  return {
    routes: {
      ...routes,
      route: (request) => {
        if (request.path.startsWith(forwardPath)) return forwarded(request)
        if (request.path !== deviceConnectPath()) return routes.route(request)
        return routes.route(request)?.then((answer) => (deviceConnections.add((answer.json as { readonly connection: string }).connection), answer))
      },
      drain() {
        exit.abort(new RpcError(rpcCodes.closed, 'cmod serve is exiting. Ask again.'))
        return routes.drain()
      },
    },
    interfaces,
    providers,
    registeredSession,
    unreached: (lost: readonly SessionId[]) => {
      unreached = new Set(lost)
      for (const session of lost) if (takers.has(session)) void deliver(session).catch(report)
    },
    works,
    pauseTasksOf: async (session: SessionId, by?: string) => void (await pauseTasks(await unstoppedTasksOf(session), session, by === undefined ? {} : { caller: by })),
    turnOf: (session: string): { readonly isOpen: boolean; readonly endedAt: number | undefined } | undefined => {
      const registration = registrationOf(session)
      if (registration === undefined) return undefined
      const ended = registration.told.lastTurn ?? lastTurns.get(registration.session)
      return { isOpen: registration.told.status !== undefined && registration.told.status !== 'ready', endedAt: ended === undefined ? undefined : Date.parse(ended.at) }
    },
    registeredSessions: () => [...registrations.values()].map(({ session, project, cwd }) => ({ session, project, cwd })),
    started: async (session, pid) => {
      if (registrationOf(session) === undefined) await adoptStarted(session, pid, undefined)
    },
    drain,
    computerViewMods: async () => [...new Set((await localComputerViews()).map(({ mod }) => mod))],
    shownAt: (session) => shownAt.get(session),
    heldFor: (session) => Object.entries(perSession).flatMap(([name, each]) => (each.has(session) ? [name] : [])),
    read: async (session) => {
      const found = await computer.session(session, registeredSession, toldAt(), 'routes')
      return found === undefined ? undefined : viewOf(found)
    },
    heldAgent: async (session) => {
      const found = await computer.session(session, registeredSession, toldAt(), 'send')
      return found === undefined ? undefined : computer.agentOf(session, found.forkedFrom)
    },
    reword,
    ownerHolds,
    restore,
    restoreSession: (session) => restoreSession(session, {}, false),
    didNotStart: startFailed,
    call: (session, action, input, context) => call(session, action, input, context) as never,
    changed,
    resolvedSession,
    actingAs,
    agentOf: (id) => (agentIdPattern.test(id) ? id : computer.agentOf(id)),
    ask: (name, event, payload, timers, session) =>
      askListeners(
        {
          listeners: (asked, heard) =>
            interfaces
              .listeners(asked, heard)
              .filter((listening) => {
                const owner = registrations.get(listening.connection)?.session
                return session === undefined || owner === undefined || owner === session
              })
              .map((listening) => {
                const owner = registrations.get(listening.connection)?.session
                const key = `${listening.id}\n${owner ?? ''}`
                const { connection } = listening
                const resting: Pick<Peer, 'request' | 'notify'> = {
                  notify: (method, params) => connection.notify(method, params),
                  request: async <Result>(method: string, params?: unknown, signal?: AbortSignal) => {
                    if (listening.onFailure !== 'refuse' && (silentUntil.get(connection)?.get(key) ?? 0) > now()) return null as Result
                    return connection.request<Result>(method, params, signal).catch((error: unknown) => {
                      if (listening.onFailure !== 'refuse') silentUntil.set(connection, (silentUntil.get(connection) ?? new Map<string, number>()).set(key, now() + listenerRestMs))
                      throw error
                    })
                  },
                }
                return { ...listening, connection: resting, ...(owner === undefined ? {} : { listener: `session ${owner}` }) }
              }),
        },
        name,
        event,
        payload,
        timers,
        report,
      ),
    callWork: () => {
      const counted = [...calls].map(([key, count]) => ({ key, count })).sort((first, second) => second.count - first.count)
      calls.clear()
      return counted
    },
    methodWork: () => {
      const timed = [...[...methodTimes].map(([method, each]) => ({ method, ...each })), ...providers.beforeWork()].sort((first, second) => second.ms - first.ms)
      methodTimes.clear()
      return timed
    },
    carryWork: () => providers.carryWork(),
    changeWork: () => {
      const work = { ...building, status: { ...statusWork } }
      building.calls = 0
      building.ms = 0
      Object.assign(statusWork, { calls: 0, waitMs: 0, maxWaitMs: 0, buildMs: 0, maxHandleMs: 0, maxQueueMs: 0, maxBuildMs: 0, maxTransitMs: 0, maxPluginQueueMs: 0, maxPluginHopMs: 0, maxPluginFetchMs: 0 })
      return work
    },
    close: () => {
      routes.close()
      void providers.close()
    },
  }
}

type SentMail = Pick<Mail, 'type' | 'text' | 'from' | 'fromTitle' | 'fromAgent' | 'sender' | 'replyTo' | 'asUser' | 'post' | 'key' | 'byPerson'> & { readonly context?: MailContext }

export function mailSeenBy(mail: Mail, session: SessionId): Mail {
  const hidden = [...(mail.sender === undefined || session === mail.sender || session === mail.from ? [] : ['sender']), ...(mail.discarded === undefined || session === mail.session ? [] : ['discarded'])]
  return hidden.length === 0 ? mail : (Object.fromEntries(Object.entries(mail).filter(([key]) => !hidden.includes(key))) as Mail)
}

function sentMail(input: unknown): SentMail {
  const { type, text, from, replyTo, as, post, task, key, byPerson } = (isObject(input) ? input : {}) as Readonly<Record<string, unknown>>
  if (type !== Prompt && type !== Note) throw new RpcError(rpcCodes.invalidParams, `send takes a type, ${Prompt} or ${Note}.`)
  if (typeof text !== 'string' || text.trim() === '') throw new RpcError(rpcCodes.invalidParams, 'send needs text.')
  if (from !== undefined && !(isObject(from) && SessionId.is(from['session']) && typeof from['title'] === 'string' && (from['agentType'] === undefined || typeof from['agentType'] === 'string'))) throw new RpcError(rpcCodes.invalidParams, 'send takes from as { session, title, agentType? }, the session that sends it.')
  if (replyTo !== undefined && !MailId.is(replyTo)) throw new RpcError(rpcCodes.invalidParams, 'send takes replyTo as the id of the mail it answers.')
  if (post !== undefined && typeof post !== 'string') throw new RpcError(rpcCodes.invalidParams, 'send takes post as the id of the Board message the mail carries.')
  if (task !== undefined && (typeof task !== 'string' || task.trim() === '')) throw new RpcError(rpcCodes.invalidParams, 'send takes task as the id of the Board task the message counts to.')
  return { type, text, ...(task === undefined ? {} : { context: taskContext(task) }), ...(isObject(from) && SessionId.is(from['session']) ? { from: from['session'], fromTitle: String(from['title']), ...(typeof from['agentType'] === 'string' && from['agentType'] !== '' ? { fromAgent: from['agentType'] } : {}) } : {}), ...(MailId.is(replyTo) ? { replyTo } : {}), ...(typeof post === 'string' ? { post } : {}), ...(typeof key === 'string' ? { key } : {}), ...(byPerson === true ? { byPerson } : {}), asUser: as === Person }
}

export const wakeBytes = 16_384

export function wakeText(task: Pick<KeptTask, 'child' | 'title'>, status: TaskState, body: string): string {
  const text = `Task ${task.child} (${task.title}) [${status}]:\n${body}`
  const encoded = new TextEncoder().encode(text)
  if (encoded.length <= wakeBytes) return text
  const rest = `\n\nIt goes on past ${wakeBytes / 1024} KB, and cmod sessions read messages ${task.child} holds the rest.`
  const kept = new TextDecoder().decode(encoded.slice(0, wakeBytes - new TextEncoder().encode(rest).length)).replace(/\uFFFD$/, '')
  return `${kept}${rest}`
}

const taskStatusOf: Readonly<Record<TaskState, SubagentStatus>> = { running: 'running', waiting: 'waiting', answered: 'completed', failed: 'failed', stopped: 'killed', ended: 'killed', lost: 'killed' }

function taskDataOf(task: KeptTask): TaskData {
  return { id: SubagentId.parse(task.child), title: task.title, openedBy: '', openedAt: task.openedAt, isBackground: true, status: taskStatusOf[task.status], ...(settledTasks.includes(task.status) ? { closedAt: task.at } : {}) }
}

export function isNotHeld(error: unknown): boolean {
  return error instanceof RpcError && (error.code === rpcCodes.notHeld || error.code === rpcCodes.methodNotFound)
}

function stoppedAt(session: string, question: string, choices: readonly string[]): string {
  const numbered = choices.map((label, index) => `${index + 1}. ${label}`).join('\n')
  return `It is stopped at a question, and goes on once that is answered:\n\n${question}\n${numbered}\n\nAnswer with cmod sessions answer ${session} <number>, or with your own words, which decline it.`
}

function taskMoveOf(task: KeptTask, data: SessionData, answer: string | undefined): TaskMove | undefined {
  const woken = (status: TaskState, key: string, body: string): TaskMove => ({ status, key, wake: wakeText(task, status, body), ...(data.agentType === undefined || data.agentType === '' ? {} : { fromAgent: data.agentType }) })
  const turn = data.lastTurn
  const settled = turn !== undefined && turn.at > task.at ? settledTurnOf(turn, answer) : undefined
  const settledMove = ({ status, body }: SettledTurn): TaskMove => (task.acknowledged ? { status, key: `${task.round}:${status}` } : woken(status, `${task.round}:${status}`, body))
  if (!data.isRunning) {
    if (task.pausedWith !== undefined || data.restore !== undefined || !openTasks.includes(task.status)) return undefined
    const answer = settled ?? task.held
    if (answer !== undefined) return settledMove(answer)
    return data.end?.reason === 'lost' ? woken('lost', 'lost', "Its session's process went away before it answered, and nobody ended it. Message it to resume it.") : woken('ended', 'ended', 'Its session ended before it answered.')
  }
  const status = data.process?.status
  const waiting = status === 'waiting' ? data.waitingFor : undefined
  if (waiting?.question !== undefined) return woken('waiting', `waiting:${waiting.question}`, stoppedAt(task.child, waiting.question, waiting.choices ?? []))
  const shown = `cmod terminal screen ${task.child} shows it.`
  if (waiting?.tool !== undefined) return woken('waiting', `waiting:${waiting.tool}:${JSON.stringify(waiting.input)}`, `It waits to be allowed ${waiting.tool}: ${callSummary(waiting.input ?? {})}\n${shown}`)
  if (waiting !== undefined) return woken('waiting', `waiting:${waiting.dialog}`, `It waits at ${waiting.dialog}. ${shown}`)
  if (settled !== undefined) {
    if (data.process?.hasBackgroundWork === true) return task.status === 'running' && JSON.stringify(task.held) === JSON.stringify(settled) ? undefined : { status: 'running', held: settled }
    return settledMove(settled)
  }
  return task.status === 'waiting' && status === 'running' ? { status: 'running' } : undefined
}

const answerMessages = 20

function lastReplyOf(read: unknown): string | undefined {
  return (Array.isArray(read) ? read : []).findLast((message): message is { readonly text: string } => isObject(message) && message['type'] === Reply && typeof message['text'] === 'string')?.text
}

function wholeAnswerOf(read: unknown, preview: string): string | undefined {
  const last = lastReplyOf(read)
  return last !== undefined && replyPreview(last) === preview ? last : undefined
}

function settledTurnOf(turn: NonNullable<SessionData['lastTurn']>, answer: string | undefined): SettledTurn {
  if (turn.reason === 'answered') return { status: 'answered', body: answer ?? turn.reply ?? 'It answered with no text.' }
  if (turn.reason === 'failed') return { status: 'failed', body: turn.failure ?? 'Its turn failed with no error text.' }
  return { status: 'stopped', body: 'Its turn was stopped before it answered.' }
}

function labelledText(mail: Mail): string {
  if (mail.from === undefined) return mail.asUser || mail.type !== Prompt || mail.text.startsWith(`<${mailTag} `) ? mail.text : `<${mailTag} id="${mail.id}">\n${mail.text}\n</${mailTag}>`
  const quoted = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const replyTo = mail.replyTo === undefined ? '' : ` reply-to="${mail.replyTo}"`
  const title = ` title="${quoted(mail.fromTitle === undefined || mail.fromTitle === '' ? mail.from.slice(0, 8) : mail.fromTitle)}"`
  const agent = mail.fromAgent === undefined ? '' : ` agent="${quoted(mail.fromAgent)}"`
  return `<${mailTag} from="${quoted(mail.from)}"${title}${agent} reply="cmod sessions send ${quoted(mail.from.slice(0, 8))} --reply-to ${mail.id}"${replyTo}>\n${mail.text}\n</${mailTag}>`
}

export type ProgramReach = { readonly store: string; readonly files: InstanceFiles; readonly fetch: HttpFetch; readonly clock: RpcClock; hasExited(mod: string, program: string, session?: string): Promise<boolean> }

export type ProviderRouting = {
  handler(connection: RpcConnection, method: string, params: unknown, signal: AbortSignal): Promise<unknown> | undefined
  list(name: string, device?: string): Promise<ProviderIdentity[]>
  call(called: ProvidedCall, signal?: AbortSignal): Promise<unknown>
  decide(name: string, mod: string, payload: unknown, signal: AbortSignal): Promise<unknown>
  hear(listening: Omit<Listening, 'id' | 'provider'>, provider: ProviderIdentity, heard: (payload: unknown) => void): Promise<Subscription>
  unpolled(connection: RpcConnection): void
  providerOn(connection: RpcConnection): ProviderIdentity | undefined
  linksDevice(connection: Pick<Peer, 'request'>): boolean
  beforeWork(): readonly MethodWork[]
  carryWork(): readonly { readonly key: string; readonly count: number }[]
  programChanged(mod: string, program: string): Promise<void>
  closed(connection: RpcConnection): void
  close(): Promise<void>
}

type ProviderEnd = {
  readonly identity: ProviderIdentity
  readonly listeners: InterfaceListeners
  readonly link: Pick<Peer, 'request'>
  connection: RpcConnection | undefined
  replaced: AbortController
  names: Set<string>
  older: { readonly address: string; readonly client: RpcClient } | undefined
  readonly awaited: Set<{ readonly name: string | undefined; readonly provided: () => void }>
}

type DeviceListed = Pick<Device, 'id' | 'name'> & { readonly address?: string; readonly carrier: ProviderEnd }

type AddressServe = { readonly name: string; readonly listeners: InterfaceListeners; readonly address: string; readonly client: RpcClient }

type MessageServe = { name: string; readonly listeners: InterfaceListeners; readonly carrier: ProviderEnd; link: RpcConnection; theirs: string | undefined }

type DeviceServe = AddressServe | MessageServe
type DeviceQuestion = { answer: Promise<ProviderIdentity[]>; isLeftOut: boolean }
const askAgainMs = 5000
const askAgainMostMs = 60_000

type Hello = { readonly link: string; readonly answers?: string }

type Target = Pick<ProviderEnd, 'listeners' | 'link'> & { readonly provider?: ProviderIdentity }

export function providerPeer(serve: Pick<Peer, 'request'>, identity: ProviderIdentity): Pick<Peer, 'request'> {
  return {
    request: <Result>(method: string, params?: unknown, signal?: AbortSignal) => {
      if (method.startsWith('$/')) return serve.request<Result>(method, params, signal)
      const dot = method.lastIndexOf('.')
      return serve.request<Result>(providerActs.call, { interface: method.slice(0, dot), method: method.slice(dot + 1), args: Array.isArray(params) ? params : [], ...identity } satisfies ProvidedCall, signal)
    },
  }
}

export function routeProviders({
  isOwn,
  listsSelf,
  own,
  device,
  report,
  channel,
  programs,
  after,
  now,
  exiting,
  changed: toldChanged,
}: {
  readonly now: () => number
  readonly exiting: AbortSignal
  readonly after: ModSession['clock']['after']
  readonly isOwn: (name: string) => boolean
  readonly listsSelf: (name: string) => boolean
  readonly changed: ChangedProviders
  readonly own: (connection: RpcConnection) => RpcHandler
  readonly device: () => Promise<Pick<Device, 'id' | 'name'>>
  readonly report: (error: unknown) => void
  readonly channel: RpcRoutes['channel']
  readonly programs?: ProgramReach
}): ProviderRouting {
  const ends = new Map<string, ProviderEnd>()
  const forwarded = new Map<RpcConnection, Map<string, Subscription>>()
  const beforeTimes = new Map<string, { count: number; ms: number; maxMs: number }>()
  const timed = async <Result>(label: string, run: () => Promise<Result>): Promise<Result> => {
    const startedAt = now()
    try {
      return await run()
    } finally {
      const took = now() - startedAt
      const held = beforeTimes.get(label) ?? { count: 0, ms: 0, maxMs: 0 }
      beforeTimes.set(label, { count: held.count + 1, ms: held.ms + took, maxMs: Math.max(held.maxMs, took) })
    }
  }
  const devices = new Map<DeviceId, DeviceServe>()
  const deviceListeners = new Map<DeviceId, InterfaceListeners>()
  const deviceProviders = new Map<DeviceId, Map<string, DeviceQuestion>>()
  const listedBefore = new Map<DeviceId, Map<string, ProviderIdentity[]>>()
  const followed = new WeakSet<ProviderEnd>()
  let following: Promise<void> = Promise.resolve()
  const keyOf = ({ mod, program, session }: ProviderIdentity) => `${mod}\n${program ?? ''}\n${session ?? ''}`
  const isSameList = (one: readonly ProviderIdentity[], other: readonly ProviderIdentity[]) => one.length === other.length && one.every((each) => other.some((found) => keyOf(found) === keyOf(each)))
  const named = ({ mod, program }: ProviderIdentity) => `${mod}'s ${program ?? mod} program`
  const deviceWaiters = new Set<() => void>()
  const changed: ChangedProviders = async (name, changedDevice) => {
    for (const wake of deviceWaiters) wake()
    await toldChanged(name, changedDevice)
  }

  const closeIfExited = async (end: ProviderEnd, connection: RpcConnection) => {
    if (programs === undefined) return
    const { mod, program = mod, session } = end.identity
    if ((await programs.hasExited(mod, program, session)) && end.connection === connection) connection.close(new Error(`${named(end.identity)} exited`))
  }
  const isSelf = ({ mod, program }: Partial<ProviderIdentity>) => mod === cmodPluginName && program === cmodPluginName

  const endOf = (identity: ProviderIdentity): ProviderEnd => {
    const known = ends.get(keyOf(identity))
    if (known !== undefined) return known
    const end: ProviderEnd = {
      identity: { mod: identity.mod, ...(identity.program === undefined ? {} : { program: identity.program }), ...(identity.session === undefined ? {} : { session: identity.session }) },
      listeners: interfaceListeners({ report }),
      link: {
        request: <Result>(method: string, params?: unknown, signal?: AbortSignal) => {
          const peer = end.connection ?? end.older?.client
          if (peer === undefined) return Promise.reject(new RpcUnreached(`${named(identity)} does not run.`))
          const { signal: replaced } = end.replaced
          return new Promise<Result>((resolve, reject) => {
            const stop = () => reject(replaced.reason)
            replaced.addEventListener('abort', stop, { once: true })
            peer.request<Result>(method, params, signal === undefined ? replaced : AbortSignal.any([signal, replaced])).then(resolve, reject).finally(() => replaced.removeEventListener('abort', stop))
          })
        },
      },
      connection: undefined,
      replaced: new AbortController(),
      names: new Set(),
      older: undefined,
      awaited: new Set(),
    }
    ends.set(keyOf(identity), end)
    return end
  }

  const heardBy = (listeners: InterfaceListeners, who: string) => async (method: string, params: unknown, signal: AbortSignal) => {
    const answered = await listeners.handler(method, params, signal)
    if (answered !== undefined) return answered.result
    if (method === onMethod) return null
    throw new RpcError(rpcCodes.methodNotFound, `cmod serve answers ${who} no ${method}.`)
  }

  const instanceNames = new Map<string, readonly string[]>()
  const instanceNamesOf = async (mod: string, program: string): Promise<readonly string[]> => {
    if (programs === undefined || mod === cmodPluginName) return []
    return providesOf(await instanceAt(programs.files, `${instanceFolder(programs.store, mod)}/${program}.json`)).provides
  }

  const instances = async (name: string): Promise<Provider[]> => (programs === undefined ? [] : (await readProviders(programs.files, programs.store, name)).filter((each) => each.mod !== cmodPluginName))

  const ownOf = async (name: string, session?: string): Promise<ProviderIdentity[]> => {
    const registered = [...ends.values()].filter((end) => end.connection !== undefined && end.names.has(name) && (end.identity.session === undefined || end.identity.session === session)).map((end) => end.identity)
    const keys = new Set(registered.map(keyOf))
    const older = (await instances(name)).filter((each) => !keys.has(keyOf(each))).map(({ mod, program }) => ({ mod, program }))
    return [...registered, ...older]
  }

  const listed = async (name: string, asked: string | undefined, session?: string): Promise<ProviderIdentity[]> => {
    const here = await device()
    const stamped = (identities: readonly ProviderIdentity[]) => identities.map((identity) => ({ ...identity, device: here }))
    const self = { mod: cmodPluginName, program: cmodPluginName }
    if (asked !== undefined) return asked === here.id ? stamped([...(await ownOf(name, session)), ...(isOwn(name) && name !== providersInterface ? [self] : [])]) : []
    const carried = await Promise.all(
      [...devices.entries()]
        .filter(([, each]) => isReached(each))
        .map(([id, each]) =>
          providersOn(id, each, name).catch((error: unknown) => {
            report(new Error(`cmod serve lists no ${name} of ${each.name}: ${messageOf(error)}`))
            return []
          }),
        ),
    )
    return [...stamped([...(listsSelf(name) ? [self] : []), ...(await ownOf(name, session))]), ...carried.flat()]
  }

  const reachOlder = (end: ProviderEnd, address: string, reach: ProgramReach) => {
    if (end.older?.address === address) return
    void end.older?.client.close()
    const client = connectRpc({ call: addressCall(reach.fetch, address), handle: heardBy(end.listeners, named(end.identity)), onConnect: (connected) => end.listeners.replay(connected), clock: reach.clock })
    end.older = { address, client }
  }

  const isLinked = (each: DeviceServe): each is MessageServe => 'carrier' in each

  const isReached = (each: DeviceServe) => (isLinked(each) ? each.theirs !== undefined : each.client.isConnected)

  const peerOf = (each: DeviceServe): Pick<Peer, 'request'> =>
    isLinked(each)
      ? { request: <Result>(method: string, params?: unknown, signal?: AbortSignal) => (each.theirs === undefined ? Promise.reject(new RpcUnreached(`The cmod serve of ${each.name} has not linked yet.`)) : each.link.request<Result>(method, params, signal)) }
      : each.client

  const ask = (id: DeviceId, each: DeviceServe, name: string, question: DeviceQuestion, againMs: number) => {
    const isOpen = () => deviceProviders.get(id)?.get(name) === question
    question.answer = beforeDeadline({ after }, callDeadline, `$/providers of ${name} on ${each.name}`, (signal) => peerOf(each).request<ProviderIdentity[]>(providerActs.providers, { interface: name, device: id }, signal))
    void question.answer.then(
      (found) => {
        if (!isOpen()) return
        const before = listedBefore.get(id)?.get(name) ?? []
        listedBefore.get(id)?.set(name, found)
        if (question.isLeftOut && !isSameList(before, found)) void changed(name, { id, name: each.name })
      },
      (error: unknown) => {
        if (!isOpen()) return
        if (!isReached(each)) return void deviceProviders.get(id)?.delete(name)
        report(new Error(`cmod serve asks ${each.name} for its ${name} providers again in ${againMs / 1000} s: ${messageOf(error)}`))
        after(againMs, () => {
          if (isOpen()) ask(id, each, name, question, Math.min(againMs * 2, askAgainMostMs))
        })
      },
    )
  }

  const providersOn = (id: DeviceId, each: DeviceServe, name: string): Promise<ProviderIdentity[]> => {
    const known = deviceProviders.get(id) ?? new Map<string, DeviceQuestion>()
    deviceProviders.set(id, known)
    const before = listedBefore.get(id) ?? new Map<string, ProviderIdentity[]>()
    listedBefore.set(id, before)
    let question = known.get(name)
    if (question === undefined) {
      question = { answer: Promise.resolve([]), isLeftOut: false }
      known.set(name, question)
      ask(id, each, name, question, askAgainMs)
    }
    const open = question
    return new Promise((resolve, reject) => {
      const leaveOut = (error: unknown) => {
        open.isLeftOut = true
        const last = before.get(name)
        if (last === undefined) reject(error)
        else resolve(last)
      }
      const held = after(providerHoldMs, () => leaveOut(new RpcUnreached(`The cmod serve of ${each.name} did not list its ${name} providers within ${providerHoldMs / 1000} s.`)))
      open.answer.then(
        (found) => (held.cancel(), resolve(found)),
        (error: unknown) => (held.cancel(), leaveOut(error)),
      )
    })
  }

  type CopiedProvider = ProviderIdentity & { readonly device: Pick<Device, 'id' | 'name'> }
  type SessionsCopy = { readonly provider: CopiedProvider; readonly rows: Map<string, SessionData>; filled: Promise<void>; isFilled: boolean; changing: Set<string> | undefined; relisting: Promise<void>; listening: Registering | undefined }
  const sessionsCopies = new Map<string, SessionsCopy>()
  const restingUntil = new Map<string, number>()

  const listInto = async (copy: SessionsCopy) => {
    const changing = new Set<string>()
    copy.changing = changing
    try {
      const target = await targetOf(sessionsInterface, copy.provider)
      const listed = (await target?.link.request<SessionData[]>(methodName(sessionsInterface, 'sessions'), [{ everyProject: true }])) ?? []
      const ids = new Set<string>(listed.map((row) => row.id))
      for (const id of copy.rows.keys()) if (!ids.has(id) && !changing.has(id)) copy.rows.delete(id)
      for (const row of listed) if (!changing.has(row.id)) copy.rows.set(row.id, row)
    } finally {
      if (copy.changing === changing) copy.changing = undefined
    }
  }

  const listAgain = (copy: SessionsCopy) => {
    copy.relisting = copy.relisting
      .then(() => listInto(copy))
      .catch((error: unknown) => {
        if (!isConnectionGone(error) && !(error instanceof RpcError && error.code === rpcCodes.notProvided)) report(new Error(`cmod serve lists no sessions of ${copy.provider.device.name} again: ${messageOf(error)}`))
      })
  }

  const listAgainOn = (id: DeviceId) => {
    for (const copy of sessionsCopies.values()) if (copy.provider.device.id === id) listAgain(copy)
  }

  const copyKeyOf = (provider: ProviderIdentity) => `${provider.device?.id ?? ''}\n${keyOf(provider)}`

  const copyOf = (provider: CopiedProvider): SessionsCopy => {
    const key = copyKeyOf(provider)
    const known = sessionsCopies.get(key)
    if (known !== undefined) return known
    const copy: SessionsCopy = { provider, rows: new Map(), filled: Promise.resolve(), isFilled: false, changing: undefined, relisting: Promise.resolve(), listening: undefined }
    sessionsCopies.set(key, copy)
    const heard = (change: unknown) => {
      const session = applyChange(copy.rows, change)
      if (session !== undefined) copy.changing?.add(session)
    }
    copy.filled = (async () => {
      const target = await targetOf(sessionsInterface, provider)
      if (target === undefined) throw new Error(`cmod serve copies no sessions of its own computer.`)
      copy.listening = target.listeners.listen(target.link, { ...listeningOf(sessionsInterface, 'on', 'Change', [], { part: copiedParts }), ...(target.provider === undefined ? {} : { provider: target.provider }) }, heard, { onMissed: () => listAgain(copy) })
      await Promise.all([copy.listening.ready, listInto(copy)])
      copy.isFilled = true
      restingUntil.delete(key)
    })()
    copy.filled.catch(() => {
      if (sessionsCopies.get(key) !== copy) return
      sessionsCopies.delete(key)
      copy.listening?.remove()
    })
    return copy
  }

  const listenersOf = (id: DeviceId) => {
    const listeners = deviceListeners.get(id) ?? interfaceListeners({ report })
    deviceListeners.set(id, listeners)
    return listeners
  }

  const followedDevices = new Set<DeviceId>()

  const forward = (id: DeviceId, peer: Pick<Peer, 'request'>) => {
    if (followedDevices.has(id)) return
    followedDevices.add(id)
    listenersOf(id).listen(peer, listeningOf(providersInterface, 'on', 'Change', [], { device: { id } }), (told: unknown) => {
      if (!isObject(told) || typeof told['interface'] !== 'string' || !isObject(told['device'])) return
      deviceProviders.get(id)?.delete(told['interface'])
      void changed(told['interface'], { id, name: String(told['device']['name']) })
    })
  }

  const drop = (id: DeviceId, each: DeviceServe) => {
    devices.delete(id)
    deviceProviders.delete(id)
    listedBefore.delete(id)
    void changed(undefined, { id, name: each.name })
    if (!isLinked(each)) return each.client.close()
    each.link.close(new Error(`cmod serve dropped ${each.name}`))
    return undefined
  }

  const carried = new Map<string, number>()
  const carriedKind = (message: RpcMessage): string => {
    if (!('method' in message)) return 'answer'
    const params = isObject(message.params) ? message.params : {}
    const payload = isObject(params['payload']) ? params['payload'] : {}
    const about = [params['interface'], params['method'], payload['interface'], payload['part']].filter((each) => typeof each === 'string')
    return [message.method, ...about].join(' ')
  }
  const carry = (carrier: ProviderEnd, id: DeviceId, message: RpcMessage) => {
    const key = `${devices.get(id)?.name ?? id} ${carriedKind(message)}`
    carried.set(key, (carried.get(key) ?? 0) + 1)
    return carrier.link.request(methodName(devicesInterface, 'send'), [id, message])
  }

  const linkTo = (id: DeviceId, name: string, carrier: ProviderEnd, theirs: string | undefined) => {
    const carried = (message: RpcMessage) =>
      carry(carrier, id, message).then(
        () => undefined,
        (error: unknown) => {
          const failed = `${named(carrier.identity)} carried no message to ${name}: ${messageOf(error)}`
          if ('method' in message && 'id' in message) return link.receive({ jsonrpc: '2.0', id: message.id, error: { code: rpcCodes.closed, message: failed } })
          report(new Error(failed))
          if ('id' in message) void carry(carrier, id, { jsonrpc: '2.0', id: message.id, error: { code: rpcCodes.internal, message: failed, data: { bytes: new TextEncoder().encode(JSON.stringify(message)).length } } }).catch(report)
        },
      )
    const changes: RpcMessage[] = []
    let isCarryingChange = false
    const carryChange = (message: RpcMessage): void =>
      void carried(message).then(() =>
        after(changeGapMs, () => {
          const next = changes.splice(0)
          if (next.length === 0) isCarryingChange = false
          else carryChange(next.length === 1 ? (next[0] as RpcMessage) : { jsonrpc: '2.0', method: batchMethod, params: { messages: next } })
        }),
      )
    const link: RpcConnection = channel((message) => {
      if (!isSessionChange(message)) return void carried(message)
      if (isCarryingChange) return queueChange(changes, message)
      isCarryingChange = true
      carryChange(message)
    })
    const each: MessageServe = { name, listeners: listenersOf(id), carrier, link, theirs }
    devices.set(id, each)
    deviceProviders.delete(id)
    forward(id, peerOf(each))
    link.notify(providerActs.link, { link: link.id, ...(theirs === undefined ? {} : { answers: theirs }) } satisfies Hello)
    if (theirs === undefined) return
    void changed(undefined, { id, name })
    void each.listeners.replay(peerOf(each))
    listAgainOn(id)
  }

  const greeted = (id: DeviceId, known: MessageServe | undefined, carrier: ProviderEnd, hello: Hello) => {
    if (known === undefined) return linkTo(id, id, carrier, hello.link)
    if (known.theirs !== undefined && hello.answers !== known.link.id) {
      known.link.close(new Error(`the cmod serve of ${known.name} linked again`))
      return linkTo(id, known.name, carrier, hello.link)
    }
    if (known.theirs === hello.link) return
    known.theirs = hello.link
    if (hello.answers !== known.link.id) known.link.notify(providerActs.link, { link: known.link.id, answers: hello.link } satisfies Hello)
    void changed(undefined, { id, name: known.name })
    void known.listeners.replay(peerOf(known))
    listAgainOn(id)
  }

  const heardThrough = (carrier: ProviderEnd, told: unknown) => {
    if (!isObject(told) || !DeviceId.is(told['device']) || !isObject(told['message'])) return
    const id = told['device']
    const message = told['message']
    const known = devices.get(id)
    if (known !== undefined && !(isLinked(known) && known.carrier === carrier)) return report(new Error(`${named(carrier.identity)} carried a message from device ${id}, which cmod serve reaches another way.`))
    const params = message['params']
    if (message['method'] === providerActs.link && isObject(params) && typeof params['link'] === 'string') return greeted(id, known, carrier, params as Hello)
    if (known?.theirs !== undefined) {
      if (message['method'] === batchMethod && isObject(params) && Array.isArray(params['messages'])) for (const each of params['messages']) known.link.receive(each as RpcMessage)
      else known.link.receive(message)
      return
    }
    const asked = message['id']
    if (known === undefined && typeof message['method'] === 'string' && (typeof asked === 'number' || typeof asked === 'string'))
      void carry(carrier, id, { jsonrpc: '2.0', id: asked, error: { code: rpcCodes.closed, message: `This cmod serve holds no link to device ${id}, so it answers nothing from it.` } }).catch(report)
  }

  const reachDevice = ({ id, name, address }: Pick<Device, 'id' | 'name'> & { readonly address: string }, reach: ProgramReach) => {
    const listeners = listenersOf(id)
    const toDevice = addressCall(reach.fetch, address)
    const client = connectRpc({
      call: (path, init) => toDevice(path === `${rpcPath}/connect` ? deviceConnectPath() : path, init),
      handle: heardBy(listeners, `the cmod serve of ${name}`),
      onConnect: async (connected) => {
        deviceProviders.delete(id)
        void changed(undefined, { id, name })
        await listeners.replay(connected)
        listAgainOn(id)
      },
      clock: reach.clock,
      keepsConnecting: true,
    })
    devices.set(id, { name, address, client, listeners })
    forward(id, client)
  }

  const connectDevices = async () => {
    const here = await device()
    const sources = [...ends.values()].filter((end) => end.connection !== undefined && end.names.has(devicesInterface))
    const lists = await Promise.all(
      sources.map((end) =>
        end.link.request<Omit<DeviceListed, 'carrier'>[]>(methodName(devicesInterface, 'devices'), []).then(
          (list): DeviceListed[] => list.map((each) => ({ ...each, id: DeviceId.parse(each.id), carrier: end })),
          (error: unknown) => {
            report(new Error(`${named(end.identity)} lists no ${devicesInterface}: ${messageOf(error)}`))
            return []
          },
        ),
      ),
    )
    const wanted = new Map(lists.flat().filter((each) => each.id !== here.id).map((each) => [each.id, each]))
    for (const [id, each] of devices) {
      const kept = wanted.get(id)
      if (kept === undefined || (isLinked(each) ? kept.address !== undefined || kept.carrier !== each.carrier : kept.address !== each.address)) void drop(id, each)
      else if (isLinked(each)) each.name = kept.name
    }
    const added = [...wanted.values()].filter((each) => !devices.has(each.id))
    for (const { address, ...each } of added) {
      if (address === undefined) linkTo(each.id, each.name, each.carrier, undefined)
      else if (programs !== undefined) reachDevice({ ...each, address }, programs)
    }
  }

  const followDevices = () => {
    following = following.then(connectDevices).catch(report)
  }

  const follow = (end: ProviderEnd) => {
    if (!followed.has(end)) {
      followed.add(end)
      end.listeners.listen(end.link, listeningOf(devicesInterface, 'on', 'Change', [], undefined), () => followDevices())
      end.listeners.listen(end.link, listeningOf(devicesInterface, 'on', 'Message', [], undefined), (told: unknown) => heardThrough(end, told))
    }
    followDevices()
  }

  const targetOf = async (name: string, asked: ProviderIdentity | undefined): Promise<Target | undefined> => {
    if (asked === undefined) {
      const found = await listed(name, undefined)
      const [only] = found
      if (only === undefined) throw new RpcError(rpcCodes.methodNotFound, `No program on this computer or the devices it reaches provides ${name}.`)
      if (found.length > 1) throw new RpcError(rpcCodes.methodNotFound, `${found.map(named).join(' and ')} provide ${name}, so cmod serve picks none. Call one through providers('${name}').`)
      return targetOf(name, only)
    }
    if (asked.device !== undefined && asked.device.id !== (await device()).id) {
      const carrier = devices.get(asked.device.id)
      if (carrier === undefined) throw new RpcError(rpcCodes.notProvided, `cmod serve reaches no device ${asked.device.name}, so ${named(asked)} there answers no ${name}.`)
      return { listeners: carrier.listeners, link: providerPeer(peerOf(carrier), asked), provider: asked }
    }
    if (isSelf(asked)) return undefined
    return providerOf(name, asked)
  }

  const providerOf = async (name: string, asked: ProviderIdentity): Promise<ProviderEnd> => {
    const end = endOf(asked)
    if (end.connection !== undefined && end.names.has(name)) return end
    const older = programs === undefined ? undefined : (await instances(name)).find((each) => keyOf(each) === keyOf(asked))
    if (older === undefined || programs === undefined) throw new RpcError(rpcCodes.notProvided, `${named(asked)} does not run, so it answers no ${name}.`)
    reachOlder(end, older.address, programs)
    return end
  }

  const provide = async (connection: RpcConnection, params: unknown) => {
    if (!isObject(params) || typeof params['interface'] !== 'string' || typeof params['mod'] !== 'string' || (params['program'] !== undefined && typeof params['program'] !== 'string')) throw new RpcError(rpcCodes.invalidParams, `${providerActs.provide} takes { interface, mod, program }.`)
    checkInterfaceName(params['interface'])
    const end = endOf({ mod: params['mod'], ...(typeof params['program'] === 'string' ? { program: params['program'] } : {}), ...(typeof params['session'] === 'string' ? { session: params['session'] } : {}) })
    const isNew = end.connection !== connection || !end.names.has(params['interface'])
    if (end.connection !== connection) {
      if (end.connection !== undefined) {
        end.replaced.abort(new RpcError(rpcCodes.closed, `The connection closed: ${named(end.identity)} started again`))
        end.replaced = new AbortController()
      }
      end.connection = connection
      end.names = new Set()
      void end.listeners.replay(end.link)
    }
    end.names.add(params['interface'])
    if (isNew) await changed(params['interface'], undefined)
    for (const each of end.awaited) if (each.name === undefined || each.name === params['interface']) each.provided()
    if (params['interface'] === devicesInterface) follow(end)
    return {}
  }

  const decide = async (name: string, mod: string, payload: unknown, signal: AbortSignal): Promise<unknown> => {
    for (;;) {
      signal.throwIfAborted()
      let wake: () => void = () => undefined
      const changedSince = new Promise<void>((resolve) => void (wake = resolve))
      deviceWaiters.add(wake)
      signal.addEventListener('abort', wake, { once: true })
      try {
        const found = (await ownOf(name)).find((each) => each.mod === mod)
        if (found !== undefined) return await (await providerOf(name, found)).link.request(methodName(name, 'decide'), [payload], signal)
        await changedSince
      } catch (error) {
        if (!isConnectionGone(error) && !(error instanceof RpcError && error.code === rpcCodes.notProvided)) throw error
        await changedSince
      } finally {
        deviceWaiters.delete(wake)
        signal.removeEventListener('abort', wake)
      }
    }
  }

  const listedOn = async (id: DeviceId, name: string, asked: ProviderIdentity): Promise<boolean> => {
    const each = devices.get(id)
    if (each === undefined || !isReached(each)) return false
    const found = await providersOn(id, each, name).catch((error: unknown) => {
      if (isConnectionGone(error)) return []
      throw error
    })
    return found.some((identity) => keyOf(identity) === keyOf(asked))
  }

  const providedOn = async (id: DeviceId, name: string, asked: ProviderIdentity, signal: AbortSignal): Promise<void> => {
    while (!(await listedOn(id, name, asked))) {
      await new Promise<void>((resolve, reject) => {
        const wake = () => {
          deviceWaiters.delete(wake)
          signal.removeEventListener('abort', stop)
          resolve()
        }
        const stop = () => {
          deviceWaiters.delete(wake)
          reject(signal.reason)
        }
        if (signal.aborted) return stop()
        deviceWaiters.add(wake)
        signal.addEventListener('abort', stop, { once: true })
      })
    }
  }

  const provider = async (params: unknown, asked: AbortSignal): Promise<ProviderIdentity> => {
    const signal = AbortSignal.any([asked, exiting])
    if (!isObject(params) || (params['interface'] !== undefined && typeof params['interface'] !== 'string') || typeof params['mod'] !== 'string' || typeof params['program'] !== 'string') throw new RpcError(rpcCodes.invalidParams, `${providerActs.provider} takes { interface, mod, program }, or { mod, program } for any interface.`)
    const elsewhere = isObject(params['device']) && DeviceId.is(params['device']['id']) && params['device']['id'] !== (await device()).id ? { id: params['device']['id'], name: String(params['device']['name'] ?? params['device']['id']) } : undefined
    if (elsewhere !== undefined) {
      const asked = { mod: params['mod'], program: params['program'], ...(typeof params['session'] === 'string' ? { session: params['session'] } : {}) }
      if (typeof params['interface'] !== 'string') throw new RpcError(rpcCodes.invalidParams, `${providerActs.provider} of a program on another device takes the interface it waits for.`)
      await providedOn(elsewhere.id, params['interface'], asked, signal)
      return { ...asked, device: elsewhere }
    }
    const name = params['interface']
    const end = endOf({ mod: params['mod'], program: params['program'], ...(typeof params['session'] === 'string' ? { session: params['session'] } : {}) })
    if (end.connection === undefined || (name === undefined ? end.names.size === 0 : !end.names.has(name))) {
      await new Promise<void>((resolve, reject) => {
        const each = {
          name,
          provided: () => {
            end.awaited.delete(each)
            resolve()
          },
        }
        end.awaited.add(each)
        signal.addEventListener(
          'abort',
          () => {
            end.awaited.delete(each)
            reject(signal.reason)
          },
          { once: true },
        )
      })
    }
    return { ...end.identity, device: await device() }
  }

  const unprovide = (connection: RpcConnection, params: unknown) => {
    const name = isObject(params) ? params['interface'] : undefined
    for (const end of ends.values()) if (end.connection === connection && typeof name === 'string' && end.names.delete(name)) void changed(name, undefined)
    if (name === devicesInterface) followDevices()
    return {}
  }

  const filling = new WeakMap<object, Promise<unknown>>()
  const filledOf = (payload: unknown, listening: Omit<Listening, 'id'>, link: Pick<Peer, 'request'>): Promise<unknown> => {
    if (listening.interface !== sessionsInterface || listening.event !== 'Change' || !isObject(payload)) return Promise.resolve(payload)
    const { session, part } = payload
    if (typeof session !== 'string' || !payloadParts.includes(part as SessionPart) || payload['data'] !== undefined || payload['status'] !== undefined || !wantsPart(listening, part as SessionPart)) return Promise.resolve(payload)
    const known = filling.get(payload)
    if (known !== undefined) return known
    const read = link.request<unknown>(methodName(sessionsInterface, 'session'), [session]).then(
      (data) => (!isObject(data) ? payload : part === 'status' ? { ...payload, status: statusDataOf(data as SessionStatusData) } : { ...payload, data }),
      (error: unknown) => {
        if (!isNotHeld(error)) report(error)
        return payload
      },
    )
    filling.set(payload, read)
    return read
  }

  const listen = async (caller: RpcConnection, { id, provider, ...listening }: Listening, signal: AbortSignal) => {
    const target = await targetOf(listening.interface, provider)
    if (target === undefined) return own(caller)(listenMethod, { ...listening, id }, signal)
    const mine = forwarded.get(caller) ?? new Map<string, Subscription>()
    mine.get(id)?.remove()
    const sent = target.provider === undefined ? listening : { ...listening, provider: target.provider }
    let relayed = Promise.resolve()
    const relay = (payload: unknown) => {
      const filled = filledOf(payload, sent, target.link)
      relayed = relayed
        .then(async () => caller.notify(onMethod, { id, payload: await filled } satisfies Heard))
        .catch((error: unknown) => {
          if (!isConnectionGone(error)) report(error)
        })
      return relayed
    }
    const label = `${beforeMethod} ${listening.interface}.${listening.event}`
    const registering = target.listeners.listen(target.link, sent, (payload, heard) => (listening.kind === 'on' ? relay(payload) : timed(label, () => caller.request(beforeMethod, { id, payload } satisfies Heard, heard))))
    mine.set(id, registering)
    forwarded.set(caller, mine)
    if (target.provider !== undefined) {
      await new Promise<void>((resolve) => {
        const done = () => {
          timer.cancel()
          signal.removeEventListener('abort', done)
          resolve()
        }
        const timer = after(providerHoldMs, done)
        if (signal.aborted) return done()
        signal.addEventListener('abort', done, { once: true })
        void registering.ready.finally(done)
      })
    } else {
      await registering.ready
    }
    return {}
  }

  const call = async (caller: RpcConnection | undefined, { interface: name, method, args, ...asked }: ProvidedCall, signal: AbortSignal | undefined) => {
    const isElsewhere = name === sessionsInterface && asked.mod !== undefined && asked.device !== undefined && asked.device.id !== (await device()).id
    const [given] = Array.isArray(args) ? args : []
    if (isElsewhere && method === 'sessions' && asked.mod !== undefined && asked.device !== undefined) {
      let copy = copyOf({ ...asked, mod: asked.mod, device: asked.device })
      const key = copyKeyOf({ ...asked, mod: asked.mod })
      const { name: deviceName } = asked.device
      if (!copy.isFilled) {
        if ((restingUntil.get(key) ?? 0) > now()) throw new RpcError(rpcCodes.unreached, `${asked.device.name} did not answer its last read, so its sessions are left out.`)
        if (restingUntil.has(key)) {
          sessionsCopies.delete(key)
          copy.listening?.remove()
          copy = copyOf({ ...asked, mod: asked.mod, device: asked.device })
        }
        const silent = new Promise<never>((_, reject) => after(deviceWaitMs, () => reject(new RpcError(rpcCodes.unreached, `${deviceName} did not answer within ${deviceWaitMs / 1000} s, so its sessions are left out.`))))
        await Promise.race([copy.filled, silent]).catch((error: unknown) => {
          restingUntil.set(key, now() + deviceRestMs)
          throw error
        })
      }
      return sessionsInScope(copy.rows.values(), given)
    }
    const copied = isElsewhere && method === 'session' ? sessionsCopies.get(copyKeyOf({ ...asked, mod: String(asked.mod) })) : undefined
    const found = copied?.rows.get(String(given)) ?? [...(copied?.rows.values() ?? [])].find((row) => row.agent === given)
    if (found !== undefined) return found
    const target = await targetOf(name, asked.mod === undefined ? undefined : { ...asked, mod: asked.mod })
    const sent = Array.isArray(args) ? args : []
    if (target !== undefined && name === harnessInterface) {
      return beforeDeadline({ after }, providerDeadline(name, method), methodName(name, method), (passed) => target.link.request(methodName(name, method), sent, signal === undefined ? passed : AbortSignal.any([signal, passed])))
    }
    if (target !== undefined) return target.link.request(methodName(name, method), sent, signal)
    if (caller === undefined) throw new Error(`cmod serve answers its own ${name} on a connection.`)
    return own(caller)(methodName(name, method), sent, signal ?? caller.signal)
  }

  return {
    providerOn: (connection) => [...ends.values()].find((end) => end.connection === connection)?.identity,
    linksDevice: (connection) => [...devices.values()].some((each) => isLinked(each) && each.link === connection),
    beforeWork: () => {
      const work = [...beforeTimes].map(([method, each]) => ({ method, ...each }))
      beforeTimes.clear()
      return work
    },
    carryWork: () => {
      const counted = [...carried].map(([key, count]) => ({ key, count })).sort((first, second) => second.count - first.count)
      carried.clear()
      return counted
    },
    handler(connection, method, params, signal) {
      if (method === providerActs.provide) return new Promise((resolve) => resolve(provide(connection, params)))
      if (method === providerActs.unprovide) return Promise.resolve(unprovide(connection, params))
      if (method === providerActs.provider) return provider(params, signal)
      if (method === providerActs.providers) return listed(isObject(params) ? String(params['interface']) : '', isObject(params) && typeof params['device'] === 'string' ? params['device'] : undefined, isObject(params) && typeof params['session'] === 'string' ? params['session'] : undefined)
      if (method === providerActs.call) return call(connection, (isObject(params) ? params : {}) as ProvidedCall, signal)
      if (method === onMethod || method === beforeMethod) {
        const end = [...ends.values()].find((each) => each.connection === connection)
        if (end !== undefined) return heardBy(end.listeners, named(end.identity))(method, params, signal)
        const linked = [...devices.values()].find((each) => isLinked(each) && each.link === connection)
        return linked === undefined ? undefined : heardBy(linked.listeners, `the cmod serve of ${linked.name}`)(method, params, signal)
      }
      if (method === listenMethod) {
        if (!isObject(params) || typeof params['interface'] !== 'string') return undefined
        return params['provider'] === undefined && isOwn(params['interface']) ? undefined : listen(connection, params as Listening, signal)
      }
      if (method === unlistenMethod) {
        const id = isObject(params) ? params['id'] : undefined
        const mine = forwarded.get(connection)
        const listener = typeof id === 'string' ? mine?.get(id) : undefined
        if (listener === undefined) return undefined
        listener.remove()
        mine?.delete(String(id))
        return Promise.resolve({})
      }
      const dot = method.lastIndexOf('.')
      if (method.startsWith('$/') || dot === -1 || isOwn(method.slice(0, dot))) return undefined
      return call(connection, { interface: method.slice(0, dot), method: method.slice(dot + 1), args: Array.isArray(params) ? params : [] }, signal)
    },
    list: (name, device) => listed(name, device),
    call: (called, signal) => call(undefined, called, signal),
    decide,
    async hear(listening, provider, heard) {
      const target = await targetOf(listening.interface, provider)
      if (target === undefined) throw new Error(`cmod serve hears its own ${listening.interface} on a connection.`)
      const registering = target.listeners.listen(target.link, { ...listening, ...(target.provider === undefined ? {} : { provider: target.provider }) }, (payload) => heard(payload))
      await registering.ready
      return registering
    },
    unpolled(connection) {
      const end = [...ends.values()].find((each) => each.connection === connection)
      if (end !== undefined) void closeIfExited(end, connection).catch(report)
    },
    async programChanged(mod, program) {
      const key = keyOf({ mod, program })
      await instanceNamesOf(mod, program).then((named) => {
        for (const name of new Set([...(instanceNames.get(key) ?? []), ...named])) void changed(name, undefined)
        if (named.length === 0) instanceNames.delete(key)
        else instanceNames.set(key, named)
      }, report)
      await Promise.all([...ends.values()].flatMap((end) => (end.connection !== undefined && end.identity.mod === mod && (end.identity.program ?? mod) === program ? [closeIfExited(end, end.connection)] : [])))
    },
    closed(connection) {
      let listedDevices = false
      const stopped = new Set<ProviderEnd>()
      for (const end of ends.values()) {
        if (end.connection !== connection) continue
        listedDevices ||= end.names.has(devicesInterface)
        for (const name of end.names) void changed(name, undefined)
        end.connection = undefined
        end.names = new Set()
        stopped.add(end)
      }
      for (const [id, each] of devices) if (isLinked(each) && stopped.has(each.carrier)) void drop(id, each)
      for (const listener of forwarded.get(connection)?.values() ?? []) listener.remove()
      forwarded.delete(connection)
      if (listedDevices) followDevices()
    },
    async close() {
      await Promise.all([...[...ends.values()].map((end) => end.older?.client.close()), ...[...devices.entries()].map(([id, each]) => drop(id, each))])
    },
  }
}

export type ProviderList = { readonly mods: readonly string[]; readonly programs: readonly ProviderIdentity[]; readonly device?: Pick<Device, 'id' | 'name'> }

export type ProvidedListen = Omit<Listening, 'id' | 'args' | 'after' | 'provider'> & ProviderIdentity & { readonly id: string; readonly load?: string }

export type ProvidedHeard = { readonly id: string; readonly payload: unknown; readonly replyTo?: string }

export type ProvidedAskOptions = { readonly first?: boolean }

export type ProvidedEvent = { readonly interface: string; readonly event: string }

export type ProvidedTell = ProvidedEvent & { readonly payload: unknown; readonly first?: boolean; readonly takesUnheard?: true }

type Asked = Pick<Listening, 'event' | 'timeoutMs' | 'onFailure'> & { readonly listener?: string; ask(signal: AbortSignal): Promise<unknown> }

export function askListeners(server: Pick<InterfaceServer, 'listeners'>, name: string, event: string, payload: unknown, after: ModSession['clock']['after'], report: (error: unknown) => void, isFirst = false): Promise<unknown[]> {
  return askInTurn(
    server.listeners(name, event).filter((listening) => listening.kind === 'before' && isHeardAt(listening, [], payload)).map((listening) => ({ ...listening, ask: (signal: AbortSignal) => listening.connection.request(beforeMethod, { id: listening.id, payload } satisfies Heard, signal) })),
    after,
    report,
    isFirst,
  )
}

async function askInTurn(asked: readonly Asked[], after: ModSession['clock']['after'], report: (error: unknown) => void, isFirst = false): Promise<unknown[]> {
  const answers: unknown[] = []
  for (const { event, timeoutMs = listenerMs, onFailure, listener, ask } of asked) {
    const passed = new AbortController()
    let timer: ReturnType<typeof after> | undefined
    const answer = await new Promise<unknown>((resolve, reject) => {
      timer = after(timeoutMs, () => {
        passed.abort()
        reject(new Error(`before${event} passed its ${timeoutMs / 1000} s timeout`))
      })
      ask(passed.signal).then(resolve, reject)
    }).catch((error: unknown) => {
      const failed = new Error(listener === undefined ? messageOf(error) : `${listener}: ${messageOf(error)}`)
      if (!isConnectionGone(error)) report(failed)
      return onFailure === 'refuse' ? { refuse: failed.message } : null
    })
    timer?.cancel()
    if (answer === null || answer === undefined) continue
    answers.push(answer)
    if (isFirst || (isObject(answer) && typeof answer['refuse'] === 'string')) break
  }
  return answers
}

type SessionCodeListeners = {
  listen(caller: string, listening: ProvidedListen): null
  unlisten(caller: string, id: string): null
  tell(provider: string, told: ProvidedTell): null
  hears(provider: string, asked: ProvidedEvent): boolean
  ask(provider: string, asked: ProvidedTell): Promise<unknown[]>
}

function sessionCodeListeners(hear: (caller: string, heard: ProvidedHeard, signal: AbortSignal) => Promise<unknown>, after: ModSession['clock']['after'], report: (error: unknown) => void): SessionCodeListeners {
  const held = new Map<string, { readonly caller: string; readonly listening: ProvidedListen }>()
  const heldFor = (provider: string, { interface: named, event, payload }: ProvidedTell, kind: ListenKind) =>
    [...held.values()].filter(({ listening }) => listening.mod === provider && listening.interface === named && listening.event === event && listening.kind === kind && isHeardAt(listening, [], payload))
  return {
    listen(caller, listening) {
      held.set(`${caller}\n${listening.id}`, { caller, listening })
      return null
    },
    unlisten(caller, id) {
      held.delete(`${caller}\n${id}`)
      return null
    },
    tell(provider, told) {
      for (const { caller, listening } of heldFor(provider, told, 'on')) void hear(caller, { id: listening.id, payload: told.payload }, unaborted).catch(report)
      return null
    },
    hears: (provider, { interface: named, event }) => [...held.values()].some(({ listening }) => listening.mod === provider && listening.interface === named && listening.event === event && listening.kind === 'before'),
    ask: (provider, asked) => askInTurn(heldFor(provider, asked, 'before').map(({ caller, listening }) => ({ ...listening, listener: caller, ask: (signal: AbortSignal) => hear(caller, { id: listening.id, payload: asked.payload }, signal) })), after, report, asked.first === true),
  }
}

export type Provided = Subscription & { readonly ready: Promise<void>; tell(event: string, payload: unknown): void; ask(event: string, payload: unknown, options?: ProvidedAskOptions): Promise<unknown[]> }

export type Providers = {
  provided(): readonly string[]
  provide(name: string, methods: Implementation): Provided
  started(error?: string): Promise<void>
  providers(name: string): Promise<Readonly<Record<string, unknown>>[]>
  serveProvider(name: string, at?: ProviderIdentity): Readonly<Record<string, unknown>>
  answer(method: string, input: unknown, caller: string, signal: AbortSignal): Promise<unknown> | undefined
  cancel(replyTo: string): void
}

type SessionReference = { readonly $mid: 'Session'; readonly id: string }

const isSessionReference = (value: unknown): value is SessionReference => isObject(value) && value['$mid'] === 'Session' && typeof value['id'] === 'string'

function marshalled(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(marshalled)
  if (typeof value !== 'object' || value === null) return value
  if ((value as { readonly [sessionMark]?: true })[sessionMark] === true) return { $mid: 'Session', id: (value as { readonly id: string }).id }
  if (Object.getPrototypeOf(value) !== Object.prototype) return value
  return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, marshalled(item)]))
}

async function revived(value: unknown, sessionOf: (id: SessionId) => Promise<unknown>): Promise<unknown> {
  if (isSessionReference(value)) return sessionOf(SessionId.parse(value.id))
  if (Array.isArray(value)) return Promise.all(value.map((item) => revived(item, sessionOf)))
  if (!isObject(value)) return value
  return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([field, item]) => [field, await revived(item, sessionOf)] as const)))
}

export function createProviders({ name, call, changed, after, report, held, sessionOf }: { readonly sessionOf: (id: SessionId) => Promise<unknown>; readonly held: <Value>(label: string, run: () => Value) => Value; readonly name: string; readonly call: (to: string, method: string, input: unknown) => Promise<unknown>; readonly changed: () => Promise<void> | undefined; readonly after: ModSession['clock']['after']; readonly report: (error: unknown) => void }): Providers {
  const provided = new Map<string, Implementation>()
  const heard = new Map<string, Listener>()
  let nextListener = 0
  const toCmod = (method: string, input: unknown): Promise<unknown> => whileCmodInstalls(() => call(cmodPluginName, method, input), after, callDeadline.ms)
  const run = async ({ interface: named, method, args }: ProvidedCall) => {
    const runs = provided.get(named)?.[method] as ((...each: readonly unknown[]) => unknown) | undefined
    if (runs === undefined) throw new Error(`${name} provides no ${named}.${method}.`)
    const given = (await revived(args, sessionOf)) as readonly unknown[]
    return passable(`${named}.${method}`, marshalled((await held(`its ${named} provider's ${method}`, () => runs(...given))) ?? null), '')
  }
  const unheard = new Set<string>()
  const listenedSince = new Map<string, number>()
  const load = globalThis.crypto.randomUUID()
  const replyingTo = new Map<string, AbortController>()
  const replying = async (replyTo: string, run: (signal: AbortSignal) => Promise<unknown>) => {
    const cancel = new AbortController()
    replyingTo.set(replyTo, cancel)
    await new Promise<void>((resolve) => after(0, resolve))
    const reply = await run(cancel.signal).then(
      (value) => ({ replyTo, value }),
      (error: unknown) => ({ replyTo, error: messageOf(error) }),
    )
    replyingTo.delete(replyTo)
    if (!cancel.signal.aborted) await toCmod(conversationMethods.reply, reply).catch(report)
  }
  const answer = (method: string, asked: ProvidedCall & ProvidedHeard, caller: string, signal: AbortSignal): Promise<unknown> | undefined => {
    const answering = (run: (within: AbortSignal) => Promise<unknown>) => {
      if (asked.replyTo === undefined || caller !== cmodPluginName) return run(signal)
      void replying(asked.replyTo, run)
      return Promise.resolve({ isReplying: true })
    }
    if (method === interfaceMethods.listened && caller === cmodPluginName) {
      const { interface: named, event } = asked as unknown as ProvidedEvent
      const key = `${named}\n${event}`
      listenedSince.set(key, (listenedSince.get(key) ?? 0) + 1)
      unheard.delete(key)
      return Promise.resolve(null)
    }
    if (method === interfaceMethods.heard && caller === cmodPluginName) return answering(async (within) => (await held(`a listener of ${asked.id.split('#')[0] ?? ''}`, () => heard.get(asked.id)?.(asked.payload as never, within))) ?? null)
    return method === interfaceMethods.provided && asked.program === undefined ? answering(() => run(asked)) : undefined
  }
  const listening = new Map<string, Set<Promise<void>>>()
  const listeningKey = (named: string, identity: ProviderIdentity) => `${named}\n${identity.mod}\n${identity.program ?? ''}\n${identity.session ?? ''}\n${identity.device?.id ?? ''}`
  const client = (named: string, identity: ProviderIdentity) =>
    providerClient(
      named,
      identity,
      (method, args) => {
        const asked: ProvidedCall = { interface: named, method, args: marshalled(args) as readonly unknown[], ...identity }
        return beforeDeadline({ after }, providerDeadline(named, method), methodName(named, method), async () => {
          await Promise.all(listening.get(listeningKey(named, identity)) ?? [])
          return revived(await (identity.mod === name && identity.program === undefined ? run(asked) : call(identity.program === undefined ? identity.mod : cmodPluginName, interfaceMethods.provided, asked)), sessionOf)
        })
      },
      (kind, event, matcher, listener, options) => {
        const id = `${named}#${(nextListener += 1)}`
        heard.set(id, listener)
        const ready = toCmod(interfaceMethods.listen, { id, interface: named, kind, event, ...identity, load, ...(matcher === undefined ? {} : { matcher: sentMatcher(matcher) }), ...options } satisfies ProvidedListen).then(
          () => undefined,
          (error: unknown) => {
            heard.delete(id)
            report(error)
          },
        )
        const key = listeningKey(named, identity)
        const pending = listening.get(key) ?? new Set<Promise<void>>()
        pending.add(ready)
        listening.set(key, pending)
        void ready.then(() => pending.delete(ready))
        return {
          ready,
          remove() {
            if (heard.delete(id)) void toCmod(interfaceMethods.unlisten, { id }).catch(report)
          },
        }
      },
    )
  return {
    provided: () => [...provided.keys()],
    async started(error) {
      await Promise.allSettled([...listening.values()].flatMap((pending) => [...pending]))
      await toCmod(interfaceMethods.started, { load, ...(error === undefined ? {} : { error }) }).catch((failure: unknown) => {
        if (!isNoMethod(cmodPluginName, interfaceMethods.started, failure)) report(failure)
      })
    },
    cancel: (replyTo) => replyingTo.get(replyTo)?.abort(new Error(`${name}: the cmod plugin cancelled this listener.`)),
    provide(named, methods) {
      checkInterfaceName(named)
      provided.set(named, methods)
      const ready = Promise.resolve(changed())
      const send = (method: string, event: string, payload: unknown, options?: ProvidedAskOptions & { readonly takesUnheard?: true }) => toCmod(method, { interface: named, event, payload, ...(options?.first === true ? { first: true } : {}), ...(options?.takesUnheard === true ? { takesUnheard: true } : {}) } satisfies ProvidedTell)
      return {
        remove() {
          if (provided.get(named) === methods && provided.delete(named)) void changed()
        },
        tell: (event, payload) => void send(interfaceMethods.tell, event, payload).catch(report),
        async ask(event, payload, options) {
          const key = `${named}\n${event}`
          if (unheard.has(key)) return []
          const since = listenedSince.get(key)
          const answered = await send(interfaceMethods.ask, event, payload, { ...options, takesUnheard: true })
          if (!isObject(answered) || answered['isUnheard'] !== true) return answered as unknown[]
          if (listenedSince.get(key) === since) unheard.add(key)
          return []
        },
        ready,
      }
    },
    async providers(named) {
      const listed = (await toCmod(interfaceMethods.providers, { name: named })) as ProviderList
      return [...listed.mods.map((mod) => client(named, { mod, device: listed.device })), ...listed.programs.map((identity) => client(named, identity))]
    },
    serveProvider: (named, at) => client(named, at ?? { mod: cmodPluginName, program: cmodPluginName }),
    answer,
  }
}

export type KeptListen = { readonly caller: string; readonly listen: ProvidedListen }

export type ServedProviders = {
  listened(): readonly KeptListen[]
  restore(caller: string, listening: ProvidedListen): Promise<unknown> | undefined
  providersChanged(name: string): Promise<void>
  forget(caller: string): void
  answer(method: string, input: unknown, caller: string | undefined): Promise<unknown> | undefined
  provide(name: string, methods: Implementation): Provided
  tell(name: string, event: string, payload: unknown): void
  ask(name: string, event: string, payload: unknown, options?: ProvidedAskOptions): Promise<unknown[]>
  handler(method: string, params: unknown, signal: AbortSignal): Promise<unknown> | undefined
  replay(): Promise<void>
}

export function serveProviders({
  serve,
  listeners,
  provider,
  tell,
  listened = async () => null,
  sessionCode,
  device,
  session,
  after,
  report,
  changed = () => undefined,
}: {
  readonly serve: Pick<Peer, 'request' | 'notify'>
  readonly changed?: () => void
  readonly listeners: InterfaceListeners
  readonly provider?: ProviderIdentity
  readonly tell: (caller: string, heard: ProvidedHeard, signal: AbortSignal) => Promise<unknown>
  readonly listened?: (mod: string, event: ProvidedEvent) => Promise<unknown>
  readonly sessionCode: (name: string) => readonly string[]
  readonly device?: () => Promise<Pick<Device, 'id' | 'name'>>
  readonly session?: () => string | undefined
  readonly after: ModSession['clock']['after']
  readonly report: (error: unknown) => void
}): ServedProviders {
  const implementations: Record<string, Implementation> = {}
  const server = interfaceServer({ implementations })
  const handle = server.handler(serve)
  const held = new Map<string, { readonly subscription: Registering; readonly sent: string }>()
  const reported = (error: unknown) => {
    if (!isConnectionGone(error)) report(error)
  }
  const announce = (name: string) => serve.request(providerActs.provide, { interface: name, ...provider }).catch(reported)
  const listen = (caller: string | undefined, { id, interface: named, kind, event, matcher, timeoutMs, onFailure, decider, mod, program, session: providerSession, device: providerDevice }: ProvidedListen) => {
    if (caller === undefined) throw new Error('cmod hears no caller for this listener.')
    const key = `${caller}\n${id}`
    const listening = { interface: named, kind, event, ...(kind === 'before' ? { caller } : {}), ...(matcher === undefined ? {} : { matcher }), ...(timeoutMs === undefined ? {} : { timeoutMs }), ...(onFailure === undefined ? {} : { onFailure }), ...(decider === undefined ? {} : { decider }), provider: { mod, ...(program === undefined ? {} : { program }), ...(providerSession === undefined ? {} : { session: providerSession }), ...(providerDevice === undefined ? {} : { device: providerDevice }) } }
    const sent = JSON.stringify(listening)
    const known = held.get(key)
    if (known?.sent === sent) return known.subscription.ready.then(() => null)
    known?.subscription.remove()
    const subscription = listeners.listen(serve, listening, (payload: unknown, signal) => tell(caller, { id, payload }, signal))
    held.set(key, { subscription, sent })
    return subscription.ready.then(() => null)
  }
  const unlisten = (caller: string | undefined, id: string) => {
    const key = `${caller}\n${id}`
    held.get(key)?.subscription.remove()
    held.delete(key)
    return null
  }
  const sessionListeners = sessionCodeListeners(tell, after, report)
  const kept = new Map<string, KeptListen>()
  const tellListened = ({ mod, interface: named, event }: ProvidedListen) =>
    listened(mod, { interface: named, event }).then(
      () => null,
      (error: unknown) => {
        if (!isNotInstalled(mod, error) && !isNoMethod(mod, interfaceMethods.listened, error)) reported(error)
        return null
      },
    )
  const listenFor = (caller: string | undefined, listening: ProvidedListen) => {
    const answer = listening.program === undefined ? sessionListeners.listen(String(caller), listening) : listen(caller, listening)
    kept.set(`${caller}\n${listening.id}`, { caller: String(caller), listen: listening })
    changed()
    return listening.program === undefined && listening.kind === 'before' ? tellListened(listening) : answer
  }
  const stopListening = (caller: string | undefined, id: string) => {
    sessionListeners.unlisten(String(caller), id)
    unlisten(caller, id)
    if (kept.delete(`${caller}\n${id}`)) changed()
    return null
  }
  // A listener is the code of one load of its mod, as VS Code drops what an extension host registered when that host ends.
  const loads = new Map<string, string>()
  const replacedLoads = new Set<string>()
  const isCurrentLoad = (caller: string | undefined, load: unknown): boolean => {
    if (typeof load !== 'string') return true
    if (replacedLoads.has(load)) return false
    const newest = loads.get(String(caller))
    if (newest === load) return true
    if (newest !== undefined) replacedLoads.add(newest)
    loads.set(String(caller), load)
    for (const each of kept.values()) if (each.caller === caller && each.listen.load !== load) stopListening(caller, each.listen.id)
    return true
  }
  const ask = (name: string, event: string, payload: unknown, options?: ProvidedAskOptions) => askListeners(server, name, event, payload, after, report, options?.first === true)
  const listed = async (named: string): Promise<ProviderList> => {
    const mods = sessionCode(named)
    const asking = session?.()
    const programs = await serve.request<ProviderIdentity[]>(providerActs.providers, { interface: named, ...(asking === undefined ? {} : { session: asking }) })
    return { mods, programs, ...(mods.length === 0 || device === undefined ? {} : { device: await device() }) }
  }
  const waitForProvider = async ({ interface: named, mod, program, session: waited }: Readonly<Record<string, unknown>>): Promise<ProviderIdentity | null> => {
    const held = new AbortController()
    const timer = after(providerHoldMs, () => held.abort())
    try {
      return await serve.request<ProviderIdentity>(providerActs.provider, { interface: named, mod, program, ...(typeof waited === 'string' ? { session: waited } : {}) }, held.signal)
    } catch (error) {
      if (!held.signal.aborted && !isConnectionGone(error)) throw error
      await new Promise<void>((resolve) => (held.signal.aborted ? resolve() : held.signal.addEventListener('abort', () => resolve(), { once: true })))
      return null
    } finally {
      timer.cancel()
    }
  }
  return {
    answer(method, input, caller) {
      const asked = isObject(input) ? input : {}
      if (method === interfaceMethods.providers) return listed(String(asked['name']))
      if (method === interfaceMethods.provider) return waitForProvider(asked)
      if (method === interfaceMethods.listen) {
        return new Promise((resolve) => {
          resolve(isCurrentLoad(caller, asked['load']) ? listenFor(caller, input as ProvidedListen) : null)
        })
      }
      if (method === interfaceMethods.started) {
        if (!isCurrentLoad(caller, asked['load'])) return Promise.resolve(null)
        return listeners.started(serve, String(caller), typeof asked['error'] === 'string' ? asked['error'] : undefined).then(() => null)
      }
      if (method === interfaceMethods.unlisten) return Promise.resolve(stopListening(caller, String(asked['id'])))
      if (method === interfaceMethods.tell) return Promise.resolve(sessionListeners.tell(String(caller), input as ProvidedTell))
      if (method === interfaceMethods.ask) {
        const told = input as ProvidedTell
        return told.takesUnheard === true && !sessionListeners.hears(String(caller), told) ? Promise.resolve({ isUnheard: true }) : sessionListeners.ask(String(caller), told)
      }
      const call = asked as Partial<ProvidedCall>
      if (method !== interfaceMethods.provided || call.program === undefined || call.mod === undefined) return undefined
      if (call.interface === programsInterface && call.method !== 'changed' && caller !== undefined && caller !== cmodPluginName && Array.isArray(call.args) && call.args[0] !== caller) return Promise.reject(new RpcError(rpcCodes.invalidParams, `${caller} reaches only its own programs, so it cannot reach ${String(call.args[0])}'s.`))
      if (call.interface === agentsInterface && (call.method === 'changed' || call.method?.startsWith('register') === true) && caller !== undefined && Array.isArray(call.args) && call.args[0] !== caller) return Promise.reject(new RpcError(rpcCodes.invalidParams, `${caller} registers only what it adds itself, so it cannot register for ${String(call.args[0])}.`))
      return beforeDeadline({ after }, providerDeadline(String(call.interface), String(call.method)), methodName(String(call.interface), String(call.method)), (signal) => serve.request(providerActs.call, call, signal))
    },
    provide(name, methods) {
      checkInterfaceName(name)
      if (provider === undefined) throw new Error(`${name}: this connection to cmod serve provides nothing.`)
      implementations[name] = methods
      const ready = serve.request(providerActs.provide, { interface: name, ...provider }).then(() => undefined)
      ready.catch(reported)
      return {
        remove() {
          if (implementations[name] !== methods) return
          delete implementations[name]
          void serve.request(providerActs.unprovide, { interface: name }).catch(reported)
        },
        tell: (event, payload) => server.emit(name, event, payload),
        ask: (event, payload, options) => ask(name, event, payload, options),
        ready,
      }
    },
    tell: (name, event, payload) => server.emit(name, event, payload),
    ask,
    listened: () => [...kept.values()],
    restore(caller, listening) {
      const newest = loads.get(caller)
      if (newest !== undefined && newest !== listening.load) return undefined
      return new Promise((resolve) => resolve(listenFor(caller, listening)))
    },
    async providersChanged(name) {
      if (device === undefined) return
      const here = await device()
      const payload = { interface: name, device: here } satisfies ProvidersChange
      const isHere = (listened: ProvidedListen) => listened.mod === cmodPluginName && listened.program === cmodPluginName && (listened.device === undefined || listened.device.id === here.id)
      for (const { caller, listen } of kept.values()) {
        if (listen.interface === providersInterface && listen.event === 'Change' && listen.kind === 'on' && isHere(listen) && isHeardAt(listen, [], payload)) void tell(caller, { id: listen.id, payload }, unaborted).catch(reported)
      }
    },
    forget(caller) {
      for (const each of [...kept.values()].filter((listened) => listened.caller === caller)) stopListening(caller, each.listen.id)
    },
    handler(method, params, signal) {
      const isProvided = method === listenMethod || method === unlistenMethod || (!method.startsWith('$/') && method.includes('.'))
      return isProvided ? Promise.resolve(handle(method, params, signal)) : undefined
    },
    async replay() {
      server.closed(serve)
      await Promise.all(Object.keys(implementations).map(announce))
    },
  }
}

export type ConnectionListen = Synced & { readonly matcher?: Readonly<Record<string, unknown>>; readonly initial?: Readonly<Record<string, unknown>> }

export type Connection = {
  call(name: string, method: string, params: readonly unknown[]): Promise<unknown>
  listen(name: string, event: string, listener: (payload: unknown, signal: AbortSignal) => unknown, options?: ConnectionListen): Subscription
  tell(name: string, event: string, payload: unknown): void
  ask(name: string, event: string, payload: unknown, options?: ProvidedAskOptions): Promise<unknown[]>
  close(): Promise<void>
}

export function programConnection({ client, listeners, served, after }: { readonly client: RpcClient; readonly listeners: InterfaceListeners; readonly served: ServedProviders; readonly after: ModSession['clock']['after'] }): Connection {
  return {
    call: (name, method, params) => {
      const called = methodName(name, method)
      return beforeDeadline({ after }, providerDeadline(name, method), called, (signal) => client.request(called, params, signal))
    },
    listen: (name, event, listener, { matcher, initial, onMissed, onSynced } = {}) => listeners.listen(client, { ...listeningOf(name, 'on', event, [], matcher), ...(initial === undefined ? {} : { initial }) }, listener, { ...(onMissed === undefined ? {} : { onMissed }), ...(onSynced === undefined ? {} : { onSynced }) }),
    tell: (name, event, payload) => served.tell(name, event, payload),
    ask: (name, event, payload, options) => served.ask(name, event, payload, options),
    close: () => client.close(),
  }
}
