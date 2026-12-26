import { catalogOf, catalogPatterns, type CatalogFile, type Registered } from '../runtime/agents.js'
import { keptAs, registeredOn, serveAgents } from '../runtime/serve-agents.js'
import { agentIdOfName, MailId, mintAgentId, type SessionId } from '../ids.js'
import { Prompt } from '../session/context/turn/message/prompt.js'
import { withContext } from '../runtime/mail-context.js'
import type { BoardDecider, BoardListener } from '../runtime/board-calls.js'
import type { HttpInit, HttpResponse } from '../harness.js'
import type { ModSession } from '../harness.js'
import { callDeadline } from '../runtime/deadline.js'
import { agentsInterface, devicesInterface, filesInterface, interfaceListeners, openTasks, providerActs, routeSessions, serveProviders, settledTasks, type ProvidedEvent, type ForwardedRequest, type Implementation, type KeptClaim, type KeptSession, type KeptTask, type Mail, type ProgramReach, type Provided, type ProvidedHeard, type ProviderIdentity, type ServedProviders, type SessionTerminals, type SessionComputer, type SessionRouting } from '../runtime/interfaces.js'
import { bunYaml } from '../runtime/bun.js'
import { serveFiles, type FileSystem } from '../runtime/files.js'
import { changesByRoot, filesUnder, tooManyFiles, watchedRoots, type FilesChange } from '../runtime/watched-files.js'
import { addressCall, connectRpc, RpcError, rpcCodes, type RpcClient, type RpcClock } from '../runtime/rpc.js'
import type { Device } from '../session/context/turn/device.js'

type Here = Pick<Device, 'id' | 'name'>

export type ServeConnection = {
  readonly provider?: ProviderIdentity
  readonly tell?: (caller: string, heard: ProvidedHeard, signal: AbortSignal) => Promise<unknown>
  readonly listened?: (mod: string, event: ProvidedEvent) => Promise<unknown>
  readonly sessionCode?: (name: string) => readonly string[]
  readonly device?: () => Promise<Here>
  readonly after: ModSession['clock']['after']
  readonly report: (error: unknown) => void
}

export type FakeProgram = { readonly name: string; readonly mod: string; readonly program: string; readonly device?: Here; readonly methods: Implementation }

export type FakeServe = {
  readonly routing: SessionRouting
  readonly requests: number
  fetch(url: string, init?: HttpInit): Promise<HttpResponse>
  connect(connection: ServeConnection): ServedProviders
  provide(programs: readonly FakeProgram[], connection: Pick<ServeConnection, 'after' | 'report'>): Promise<Provided[]>
  run(programs: readonly FakeRunning[], connection: Pick<ServeConnection, 'after' | 'report'>): Promise<void>
  close(): void
}

export type FakeRunning = { readonly mod: string; readonly program: string; readonly device?: Here; readonly fetch: (request: ForwardedRequest) => { readonly status: number; readonly text: string } | Promise<{ readonly status: number; readonly text: string }> }

export const programSockets = '/test/programs/'

export const fakeHome = '/test/home'

export type ServeClock = { now(): number; after(ms: number, run: () => void): { cancel(): void } }

declare function setTimeout(run: () => void, ms: number): { unref(): unknown }

const realClock: ServeClock = {
  now: () => Date.now(),
  after: (ms, run) => {
    const timer = setTimeout(run, ms).unref()
    return { cancel: () => clearTimeout(timer) }
  },
}

declare function clearTimeout(timer: unknown): void

const timers: RpcClock = {
  after: (ms, run) => {
    const timer = setTimeout(run, ms)
    return { cancel: () => clearTimeout(timer) }
  },
}

export const retriesAtOnce: RpcClock = {
  after: (ms, run) => {
    let isCancelled = false
    if (ms < callDeadline.ms) void Promise.resolve().then(() => isCancelled || run())
    return { cancel: () => void (isCancelled = true) }
  },
}

export const stoppedClock: RpcClock = { after: () => ({ cancel: () => undefined }) }

const notHere = (session: string) => new RpcError(rpcCodes.notHeld, `No session ${session} on this computer.`)

export type Mailbox = Pick<SessionComputer, 'queue' | 'queuedAs' | 'amend' | 'queued' | 'queuedSessions' | 'stated' | 'delivered' | 'failed' | 'discarded' | 'mail' | 'keepTask' | 'keepStart' | 'moveTask' | 'startRound' | 'acknowledge' | 'cancelWake' | 'tasks' | 'pauseTask' | 'keepSession' | 'moveSession' | 'endSession' | 'keptSessions' | 'keepClaim' | 'claims' | 'agentOf' | 'joinAgent' | 'nameAgent' | 'adoptAgent' | 'joinBranch' | 'isBranch' | 'boardListeners' | 'keepBoardListeners' | 'boardDeciders' | 'keepBoardDeciders' | 'agentSessions'>

export function memoryMail(): Mailbox {
  const kept: Mail[] = []
  const agentSessions: { readonly session: SessionId; agent: string; isBranch?: true }[] = []
  const forks = new Set<string>()
  const boardListeners = new Map<SessionId, readonly BoardListener[]>()
  const boardDeciders = new Map<SessionId, readonly BoardDecider[]>()
  const agentOf = (session: SessionId, forkedFrom?: SessionId): string => {
    const known = agentSessions.find((each) => each.session === session)
    if (known !== undefined) return known.agent
    const agent = mintAgentId()
    if (forkedFrom !== undefined) forks.add(agent)
    agentSessions.unshift({ session, agent })
    return agent
  }
  const sessions = new Map<SessionId, KeptSession>()
  const claims = new Map<SessionId, KeptClaim>()
  const change =(id: number, fields: Partial<Mail>) => {
    const mail = kept[id - 1]
    if (mail !== undefined) kept[id - 1] = { ...mail, ...fields }
  }
  const isQueued = (mail: Mail) => mail.deliveredAt === undefined && mail.failure === undefined
  const isJoinable = (mail: Mail) => isQueued(mail) && (mail.state === undefined || mail.state === 'queued')
  const tasks = new Map<SessionId, KeptTask>()
  const queuedAs = (key: string) => kept.find((each) => each.key === key)?.id
  const queue = (mail: Parameters<SessionComputer['queue']>[0]) => {
    const known = mail.key === undefined ? undefined : queuedAs(mail.key)
    return known ?? MailId.parse(kept.push({ ...withContext(mail), to: mail.session, via: [], state: 'queued', id: MailId.parse(kept.length + 1) }))
  }
  const carried = (wake: MailId) => [...tasks.values()].filter((task) => task.wake === wake).toSorted((first, second) => first.at.localeCompare(second.at))
  const rendered = (wake: MailId) => {
    const texts = carried(wake).flatMap((task) => (task.wakeText === undefined ? [] : [task.wakeText]))
    if (texts.length > 0) change(wake, withContext({ text: texts.join('\n\n') }))
  }
  const withoutWake = ({ wake: _wake, wakeText: _wakeText, ...task }: KeptTask): KeptTask => task
  const cancel = (child: SessionId, reason: string) => {
    const task = tasks.get(child)
    const mail = task?.wake === undefined ? undefined : kept[task.wake - 1]
    if (task?.wake === undefined || mail === undefined || !isQueued(mail)) return false
    tasks.set(child, withoutWake(task))
    const [first] = carried(task.wake)
    if (first === undefined) change(mail.id, { failure: reason })
    else {
      change(mail.id, { task: first.child })
      rendered(mail.id)
    }
    return true
  }
  return {
    agentOf,
    joinAgent: (session, previous) => {
      const agent = agentOf(previous)
      const index = agentSessions.findIndex((each) => each.session === session)
      if (index !== -1) agentSessions.splice(index, 1)
      agentSessions.unshift({ session, agent })
      return agent
    },
    nameAgent: (session, name) => {
      const agent = agentIdOfName(name)
      const index = agentSessions.findIndex((each) => each.session === session)
      const known = agentSessions[index]
      if (known !== undefined && (known.agent === agent || known.isBranch === true || forks.has(known.agent))) return known.agent
      if (index !== -1) agentSessions.splice(index, 1)
      agentSessions.unshift({ session, agent })
      return agent
    },
    adoptAgent: (session, agent) => {
      const index = agentSessions.findIndex((each) => each.session === session)
      if (index !== -1) agentSessions.splice(index, 1)
      agentSessions.unshift({ session, agent })
    },
    joinBranch: (session, parent) => {
      const agent = agentOf(parent)
      const index = agentSessions.findIndex((each) => each.session === session)
      if (index !== -1) agentSessions.splice(index, 1)
      agentSessions.unshift({ session, agent, isBranch: true })
      return agent
    },
    isBranch: (session) => agentSessions.some((each) => each.session === session && each.isBranch === true),
    boardListeners: (session) => {
      const agent = agentSessions.find((each) => each.session === session)?.agent
      return agentSessions.flatMap((each) => (each.agent === agent && each.isBranch === true ? (boardListeners.get(each.session) ?? []) : []))
    },
    keepBoardListeners: (branch, listeners) => void boardListeners.set(branch, listeners),
    boardDeciders: (session) => boardDeciders.get(session) ?? [],
    keepBoardDeciders: (session, deciders) => void boardDeciders.set(session, deciders),
    agentSessions: (agent) => agentSessions.filter((each) => each.agent === agent && each.isBranch !== true).map((each) => each.session),
    queue: async (mail) => queue(mail),
    queuedAs: async (key) => queuedAs(key),
    amend: async (id, fields) => change(id, fields),
    stated: async (id, { at, state, ...rest }) => change(id, { ...rest, ...(kept[id - 1]?.askedAt === undefined ? {} : { askedAt: kept[id - 1]!.askedAt }), ...(state === undefined ? {} : { state }), ...(at === undefined || state === undefined ? {} : { stateAt: at }), ...(state === 'held' && kept[id - 1]?.handedAt === undefined && at !== undefined ? { handedAt: at } : {}) }),
    keepStart: async () => {},
    keepTask: async (task) => void tasks.set(task.child, { status: 'running', at: task.openedAt, round: 1, acknowledged: false, ...task }),
    moveTask: async (child, decide, sentAt) => {
      const task = tasks.get(child)
      const move = task === undefined ? undefined : decide(task)
      if (task === undefined || move === undefined) return task === undefined ? undefined : { task, isChanged: false }
      const own = task.wake === undefined ? undefined : kept[task.wake - 1]
      if (move.key !== undefined && move.key === task.key) {
        if (own !== undefined && move.wake !== undefined && isJoinable(own)) {
          tasks.set(child, { ...task, wakeText: move.wake })
          rendered(own.id)
        }
        return { task, isChanged: false }
      }
      if (move.wake === undefined) {
        const key = move.key ?? (task.key?.startsWith('waiting:') ? undefined : task.key)
        const { key: _key, ...rest } = task
        const moved: KeptTask = { ...rest, status: move.status, at: move.status === 'running' ? task.at : sentAt, ...(key === undefined ? {} : { key }), ...(move.held === undefined ? {} : { held: move.held }) }
        tasks.set(child, moved)
        return { task: moved, isChanged: moved.status !== task.status }
      }
      const open = kept.find((mail) => mail.session === task.parent && mail.task !== undefined && isJoinable(mail))
      const wake = open?.id ?? queue({ session: task.parent, from: task.child, fromTitle: task.title, ...(move.fromAgent === undefined ? {} : { fromAgent: move.fromAgent }), type: Prompt, text: move.wake, asUser: false, sentAt, task: task.child })
      const moved: KeptTask = { ...task, status: move.status, at: sentAt, wake, wakeText: move.wake, ...(move.key === undefined ? {} : { key: move.key }) }
      tasks.set(child, moved)
      if (open !== undefined) rendered(wake)
      return { task: moved, isChanged: moved.status !== task.status, mail: wake }
    },
    startRound: async (child, sentAt) => {
      const task = tasks.get(child)
      if (task === undefined || !settledTasks.includes(task.status)) return undefined
      const { key: _key, held: _held, ...rest } = withoutWake(task)
      const started: KeptTask = { ...rest, status: 'running', at: sentAt, round: task.round + 1, acknowledged: false }
      tasks.set(child, started)
      return started
    },
    acknowledge: async (child, reason) => {
      const task = tasks.get(child)
      if (task === undefined) return false
      tasks.set(child, { ...task, acknowledged: true })
      return cancel(child, reason)
    },
    cancelWake: async (child, reason) => cancel(child, reason),
    tasks: async (scope) => {
      if ('isOwed' in scope) {
        return [...tasks.values()].filter((task) => task.parent === scope.of).flatMap((task) => {
          const mail = task.wake === undefined ? undefined : kept[task.wake - 1]
          return mail !== undefined && mail.failure === undefined && settledTasks.includes(task.status) ? [{ ...task, ...(mail.deliveredAt === undefined ? {} : { wakeDeliveredAt: mail.deliveredAt }) }] : []
        })
      }
      return [...tasks.values()].filter((task) => ('parent' in scope ? task.parent === scope.parent : 'child' in scope ? task.child === scope.child : 'pausedWith' in scope ? task.pausedWith === scope.pausedWith : 'isOpen' in scope ? openTasks.includes(task.status) && task.parent === scope.of : task.device !== undefined && task.status !== 'ended'))
    },
    pauseTask: async (child, pausedWith) => {
      const task = tasks.get(child)
      if (task === undefined) return
      const { pausedWith: _pausedWith, ...rest } = task
      tasks.set(child, pausedWith === null ? rest : { ...rest, pausedWith })
    },
    keepSession: async (session, at) => {
      const { end: _end, ...row } = sessions.get(session) ?? { session, isTurnOpen: false, continuations: 0, at }
      sessions.set(session, row)
    },
    moveSession: async (session, change) => {
      const row = sessions.get(session)
      if (row === undefined) return
      const { pausedWith: _pausedWith, ...rest } = row
      const pausedWith = change.pausedWith === undefined ? row.pausedWith : (change.pausedWith ?? undefined)
      sessions.set(session, { ...rest, ...(change.isTurnOpen === undefined ? {} : { isTurnOpen: change.isTurnOpen }), ...(change.continuations === undefined ? {} : { continuations: change.continuations }), ...(change.continuedAt === undefined ? {} : { continuedAt: change.continuedAt }), ...(pausedWith === undefined ? {} : { pausedWith }) })
    },
    endSession: async (session, end) => {
      const row = sessions.get(session)
      if (row === undefined) return
      const first = row.end
      sessions.set(session, { ...row, end: { reason: first?.reason ?? end.reason, at: first?.at ?? end.at, ...((first?.by ?? end.by) === undefined ? {} : { by: first?.by ?? end.by }), exitCode: first?.exitCode ?? end.exitCode, signal: first?.signal ?? end.signal } })
    },
    keptSessions: async (session) => [...sessions.values()].filter((row) => session === undefined || row.session === session),
    keepClaim: async (kept) => void claims.set(kept.session, kept),
    claims: async () => [...claims.values()],
    queued: async (session) => kept.filter((mail) => mail.session === session && isQueued(mail)),
    queuedSessions: async () => [...new Set(kept.filter(isQueued).map((mail) => mail.session))],
    delivered: async (id, deliveredAt) => change(id, { deliveredAt, state: 'taken' }),
    failed: async (id, failure) => change(id, { failure, state: 'failed' }),
    discarded: async (id, reason, at) => change(id, { deliveredAt: at, discarded: reason, state: 'taken' }),
    mail: async (session, { last, id }) => {
      const rows = kept.filter((mail) => (mail.session === session || mail.to === session || mail.from === session || mail.sender === session) && (id === undefined || mail.id === id))
      return last === undefined ? rows : rows.slice(-last)
    },
  }
}

const unfaked: Omit<SessionComputer, keyof Mailbox> = {
  starter: async () => undefined,
  profileOf: () => undefined,
  keepProfile: async () => {},
  ranOn: () => undefined,
  newestElsewhere: () => undefined,
  ran: async () => undefined,
  sessions: () => [],
  session: () => undefined,
  status: () => ({}),
  asks: () => undefined,
  readQuestion: async () => undefined,
  answer: (session) => Promise.reject(notHere(session)),
  search: () => [],
  indexed: async () => undefined,
  read: (_session, part) => (part === 'goal' ? { text: '' } : part === 'state' ? null : []),
  export: (session) => Promise.reject(notHere(session)),
  import: () => Promise.reject(new Error('This fake computer imports no session.')),
  unheld: (session) => Promise.reject(notHere(session)),
  visit: async () => undefined,
  remove: async () => undefined,
  stop: async () => false,
  startedBy: async () => undefined,
  restart: (session) => Promise.reject(notHere(session)),
  open: (session) => Promise.reject(notHere(session)),
  release: (session) => Promise.reject(notHere(session)),
  restWithStarter: (session) => Promise.reject(notHere(session)),
  restsWith: () => undefined,
  keepMarks: (session) => Promise.reject(notHere(session)),
  choose: (session) => Promise.reject(notHere(session)),
  repository: async () => null,
  keepRepository: () => Promise.resolve(),
  forgetRepository: () => Promise.resolve(),
  forgetParent: () => Promise.resolve(),
  start: () => Promise.reject(new Error('This fake computer starts no session.')),
  ended: async () => ({ isRunning: false }),
  isSingleInstance: () => false,
  claimsOf: async () => [],
  dropClaims: async () => undefined,
}

const deviceLink: ProviderIdentity = { mod: 'testMod', program: 'devices' }

const socketOf = (device: string) => `/test/devices/${device}/serve.sock`

const programSocketOf = (device: string, mod: string, program: string) => `${programSockets}${device}/${mod}/${program}.sock`

const filesPollMs = 500

export function fakeServe(
  fakes: () => Partial<SessionComputer>,
  {
    device,
    programs,
    clock = realClock,
    terminals,
    files,
    filesEvery = () => ({ cancel: () => undefined }),
    board,
    mods = { list: () => [] },
    report = (error) => {
      throw error
    },
  }: { readonly device: () => Promise<Here>; readonly programs?: Partial<ProgramReach>; readonly clock?: ServeClock; readonly terminals?: SessionTerminals; readonly files?: FileSystem; readonly filesEvery?: ModSession['clock']['every']; readonly board?: Implementation; readonly mods?: Implementation; readonly report?: (error: unknown) => void },
): FakeServe {
  const registered = new Map<string, Registered>()
  const servedFiles = files === undefined ? undefined : serveFiles({ fs: files, yaml: bunYaml, warn: () => undefined })
  const kept: SessionComputer = { ...unfaked, ...memoryMail() }
  const answer = <Key extends keyof SessionComputer>(key: Key): SessionComputer[Key] => fakes()[key] ?? kept[key]
  const linked = new Map<string, FakeServe>()
  const running = new Map<string, FakeRunning>()
  const store = programs?.store ?? '/test/store'
  const instanceOf = async (path: string) => {
    const socket = [...running].find(([, { mod, program }]) => path === `${store}/instances/${mod}/${program}.json`)?.[0]
    return socket === undefined ? programs?.files?.read(path) : JSON.stringify({ pid: 1, started: '2026-12-17T00:00:00.000Z', address: `unix:${socket}` })
  }
  const answerProgram = async (url: string, init: HttpInit) => {
    const handler = running.get(init.socketPath ?? '')?.fetch
    if (handler === undefined) return undefined
    const answer = await handler({ method: init.method ?? 'GET', path: `${new URL(url).pathname}${new URL(url).search}`, headers: { ...init.headers }, ...(init.body === undefined ? {} : { body: String(init.body) }) })
    return { status: answer.status, ok: answer.status >= 200 && answer.status < 300, headers: {}, text: answer.text }
  }
  const reached = new Map<string, Here>()
  let devices: Provided | undefined
  let requests = 0
  let stamps = new Map<string, number>()
  let scannedRoots: readonly string[] = []
  let filesPoll: { cancel(): void } | undefined
  const scanFiles = async () => {
    if (files === undefined) return
    const roots = watchedRoots(routing.interfaces.listeners(filesInterface, 'Change'))
    const now = new Map<string, number>()
    for (const root of roots) {
      const { files: under, isCut } = await filesUnder(files, root)
      if (isCut && !scannedRoots.includes(root)) routing.interfaces.emit(filesInterface, 'Change', { root, error: tooManyFiles(root) } satisfies FilesChange)
      for (const path of under) now.set(path, (await files.stat(path)).mtimeMs)
    }
    const changed = new Map<string, { readonly isNew: boolean } | undefined>([...[...now].flatMap(([path, at]) => (stamps.get(path) === at ? [] : [[path, { isNew: !stamps.has(path) }] as const])), ...[...stamps.keys()].flatMap((path) => (now.has(path) ? [] : [[path, undefined] as const]))])
    const baselined = scannedRoots
    stamps = now
    scannedRoots = roots
    for (const change of changesByRoot(changed, baselined)) routing.interfaces.emit(filesInterface, 'Change', change)
  }
  const routing = routeSessions({
    device,
    onFilesWatched: () => {
      filesPoll ??= filesEvery(filesPollMs, () => void scanFiles().catch(report))
      return scanFiles().catch(report)
    },
    ...(terminals === undefined ? {} : { terminals }),
    ...(servedFiles === undefined ? {} : { files: servedFiles }),
    ...(board === undefined ? {} : { board }),
    mods: { implementation: mods, changed: async () => undefined },
    agents: serveAgents({
      async catalog(project, profile) {
        const find = servedFiles?.['find'] as ((patterns: string[]) => Promise<CatalogFile[]>) | undefined
        const home = profile === undefined ? fakeHome : `${fakeHome}/${profile}`
        const all = [...registered.values()]
        return catalogOf({ found: (await find?.(catalogPatterns(home, project))) ?? [], home, root: project, registered: profile === undefined ? all : registeredOn(all, keptAs(project, profile), project) })
      },
      keep(each) {
        const place = JSON.stringify([each.mod, each.kind, each.project])
        const isChanged = JSON.stringify(registered.get(place)?.items ?? []) !== JSON.stringify(each.items)
        registered.set(place, each)
        return isChanged
      },
      ask: (project, profile) => routing.ask(agentsInterface, 'List', { project, ...(profile === undefined ? {} : { profile }) }, timers.after),
      changed: () => routing.interfaces.emit(agentsInterface, 'Change', {}),
      now: () => Date.now(),
      report,
    }).implementation,
    programs: {
      store,
      files: { list: programs?.files?.list ?? (async () => []), read: instanceOf },
      fetch: async (url, init) => (await answerProgram(url, init)) ?? linked.get(init.socketPath ?? '')?.fetch(url, init) ?? programs?.fetch?.(url, init) ?? { status: 404, text: '' },
      clock: programs?.clock ?? timers,
      hasExited: programs?.hasExited ?? (async () => false),
    },
    now: () => clock.now(),
    after: (ms, run) => clock.after(ms, run),
    report,
    computer: {
      starter: (...args) => answer('starter')(...args),
      profileOf: (...args) => answer('profileOf')(...args),
      keepProfile: (...args) => answer('keepProfile')(...args),
      ranOn: (...args) => answer('ranOn')(...args),
      newestElsewhere: (...args) => answer('newestElsewhere')(...args),
      ran: (...args) => answer('ran')(...args),
      sessions: (...args) => answer('sessions')(...args),
      session: async (session, registeredSession, told) => {
        const own = fakes().session
        if (own !== undefined) return own(session, registeredSession, told)
        return (await answer('sessions')({ everyProject: true }, registeredSession, told)).find((each) => each.id === session)
      },
      status: async (session, told) => {
        const own = fakes().status
        if (own !== undefined) return own(session, told)
        const found = (await answer('sessions')({ everyProject: true }, () => undefined, told)).find((each) => each.id === session)
        return { ...(found?.process === undefined ? {} : { process: found.process }), ...(found?.waitingFor === undefined ? {} : { waitingFor: found.waitingFor }) }
      },
      asks: (...args) => answer('asks')(...args),
      readQuestion: (...args) => answer('readQuestion')(...args),
      answer: (...args) => answer('answer')(...args),
      search: (...args) => answer('search')(...args),
      indexed: (...args) => answer('indexed')(...args),
      read: (...args) => answer('read')(...args),
      export: (...args) => answer('export')(...args),
      import: (...args) => answer('import')(...args),
      unheld: (...args) => answer('unheld')(...args),
      keepMarks: (...args) => answer('keepMarks')(...args),
      choose: (...args) => answer('choose')(...args),
      repository: (...args) => answer('repository')(...args),
      keepRepository: (...args) => answer('keepRepository')(...args),
      forgetRepository: (...args) => answer('forgetRepository')(...args),
      forgetParent: (...args) => answer('forgetParent')(...args),
      visit: (...args) => answer('visit')(...args),
      remove: (...args) => answer('remove')(...args),
      stop: (...args) => answer('stop')(...args),
      startedBy: (...args) => answer('startedBy')(...args),
      restart: (...args) => answer('restart')(...args),
      open: (...args) => answer('open')(...args),
      release: (...args) => answer('release')(...args),
      restWithStarter: (...args) => answer('restWithStarter')(...args),
      restsWith: (session) => fakes().restsWith?.(session),
      start: (...args) => answer('start')(...args),
      ended: (...args) => answer('ended')(...args),
      queue: (...args) => answer('queue')(...args),
      queuedAs: (...args) => answer('queuedAs')(...args),
      amend: (...args) => answer('amend')(...args),
      queued: (...args) => answer('queued')(...args),
      queuedSessions: (...args) => answer('queuedSessions')(...args),
      stated: (...args) => answer('stated')(...args),
      delivered: (...args) => answer('delivered')(...args),
      failed: (...args) => answer('failed')(...args),
      discarded: (...args) => answer('discarded')(...args),
      mail: (...args) => answer('mail')(...args),
      keepTask: (...args) => answer('keepTask')(...args),
      keepStart: (...args) => answer('keepStart')(...args),
      moveTask: (...args) => answer('moveTask')(...args),
  startRound: (...args) => answer('startRound')(...args),
  acknowledge: (...args) => answer('acknowledge')(...args),
  cancelWake: (...args) => answer('cancelWake')(...args),
      tasks: (...args) => answer('tasks')(...args),
      pauseTask: (...args) => answer('pauseTask')(...args),
      keepSession: (...args) => answer('keepSession')(...args),
      moveSession: (...args) => answer('moveSession')(...args),
      endSession: (...args) => answer('endSession')(...args),
      keptSessions: (...args) => answer('keptSessions')(...args),
      keepClaim: (...args) => answer('keepClaim')(...args),
      claims: (...args) => answer('claims')(...args),
      claimsOf: (...args) => answer('claimsOf')(...args),
      dropClaims: (...args) => answer('dropClaims')(...args),
      agentOf: (...args) => answer('agentOf')(...args),
      joinAgent: (...args) => answer('joinAgent')(...args),
      agentSessions: (...args) => answer('agentSessions')(...args),
      nameAgent: (...args) => answer('nameAgent')(...args),
      adoptAgent: (...args) => answer('adoptAgent')(...args),
      joinBranch: (...args) => answer('joinBranch')(...args),
      isBranch: (...args) => answer('isBranch')(...args),
      boardListeners: (...args) => answer('boardListeners')(...args),
      keepBoardListeners: (...args) => answer('keepBoardListeners')(...args),
      boardDeciders: (...args) => answer('boardDeciders')(...args),
      keepBoardDeciders: (...args) => answer('keepBoardDeciders')(...args),
      isSingleInstance: (...args) => answer('isSingleInstance')(...args),
    },
  })
  const linkDevices = (here: Here, given: readonly { readonly device?: Here | undefined }[]) => {
    const added = new Map(given.flatMap(({ device: on }) => (on === undefined || on.id === here.id || reached.has(on.id) ? [] : [[on.id, on] as const])))
    for (const on of added.values()) {
      reached.set(on.id, on)
      linked.set(socketOf(on.id), fakeServe(() => ({}), { device: async () => on, clock }))
    }
    return added
  }
  const announceDevices = async (added: ReadonlyMap<string, Here>, connection: Pick<ServeConnection, 'after' | 'report'>) => {
    if (added.size === 0) return
    if (devices !== undefined) {
      for (const on of added.keys()) devices.tell('Change', { device: on })
      return
    }
    const { client, served } = connectTo(serve, { ...connection, provider: deviceLink })
    devices = served.provide(devicesInterface, {
      devices: () => [...reached.values()].map(({ id, name }) => ({ id, name, address: socketOf(id) })),
      send: (to: string) => {
        throw new Error(`The test kit reaches device ${to} at its address, so it carries no message.`)
      },
    })
    await client.request(providerActs.providers, { interface: devicesInterface })
  }
  const serve: FakeServe = {
    routing,
    get requests() {
      return requests + [...linked.values()].reduce((sum, each) => sum + each.requests, 0)
    },
    async fetch(url, init = {}) {
      if (init.socketPath?.startsWith(programSockets) === true) return (await answerProgram(url, init)) ?? [...linked.values()].reduce<Promise<HttpResponse | undefined>>(async (found, each) => (await found) ?? (await each.fetch(url, init)), Promise.resolve(undefined)).then((found) => found ?? { status: 404, ok: false, headers: {}, text: '' })
      requests += 1
      const answered = await routing.routes.route({ method: init.method ?? 'GET', path: `${new URL(url).pathname}${new URL(url).search}`, headers: { ...init.headers }, signal: new AbortController().signal, text: async () => String(init.body) })
      if (answered === undefined) return { status: 404, ok: false, headers: {}, text: '' }
      return { status: answered.status, ok: answered.status >= 200 && answered.status < 300, headers: {}, text: answered.body ?? (answered.json === undefined ? '' : JSON.stringify(answered.json)) }
    },
    connect: (connection) => connectTo(serve, connection).served,
    async run(given, connection) {
      if (given.length === 0) return
      const here = await device()
      const added = linkDevices(here, given)
      for (const { mod, program, device: on, fetch } of given) {
        if (on === undefined || on.id === here.id) running.set(programSocketOf(here.id, mod, program), { mod, program, fetch })
        else await linked.get(socketOf(on.id))?.run([{ mod, program, fetch }], connection)
      }
      await announceDevices(added, connection)
    },
    async provide(given, connection) {
      if (given.length === 0) return []
      const here = await device()
      const added = linkDevices(here, given)
      const provided = await Promise.all(
        given.map(async ({ name, mod, program, device: on, methods }) => {
          const { client, served } = connectTo((on === undefined ? undefined : linked.get(socketOf(on.id))) ?? serve, { ...connection, provider: { mod, program } })
          const each = served.provide(name, methods)
          await client.request(providerActs.providers, { interface: name })
          return each
        }),
      )
      await announceDevices(added, connection)
      return provided
    },
    close: () => {
      filesPoll?.cancel()
      routing.close()
      for (const each of linked.values()) each.close()
    },
  }
  return serve
}

function connectTo(serve: Pick<FakeServe, 'fetch'>, { provider, tell = async () => null, listened, sessionCode = () => [], device, after, report }: ServeConnection): { readonly client: RpcClient; readonly served: ServedProviders } {
  const listeners = interfaceListeners({ report })
  const client = connectRpc({
    call: addressCall((url, init) => serve.fetch(url, init), 'unix:/test/serve.sock'),
    handle: async (method, params, signal) => {
      const answered = await listeners.handler(method, params, signal)
      if (answered !== undefined) return answered.result
      const provided = served.handler(method, params, signal)
      if (provided !== undefined) return provided
      throw new RpcError(rpcCodes.methodNotFound, `This connection to cmod serve answers no ${method}.`)
    },
    onConnect: async (connected) => {
      await served.replay()
      await listeners.replay(connected)
    },
    clock: timers,
  })
  const served = serveProviders({ serve: client, listeners, ...(provider === undefined ? {} : { provider }), tell, ...(listened === undefined ? {} : { listened }), sessionCode, ...(device === undefined ? {} : { device }), after, report })
  return { client, served }
}
