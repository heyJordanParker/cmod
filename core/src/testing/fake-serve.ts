import { MailId } from '../ids.js'
import type { HttpInit, HttpResponse } from 'claude-code'
import type { Claude } from '../runtime/claude.js'
import { callDeadline } from '../runtime/deadline.js'
import { devicesInterface, interfaceListeners, providerActs, routeSessions, serveProviders, type Implementation, type Mail, type ProgramReach, type Provided, type ProvidedHeard, type ProviderIdentity, type ServedProviders, type SessionTerminals, type SessionComputer, type SessionRouting } from '../runtime/interfaces.js'
import { addressCall, connectRpc, RpcError, rpcCodes, type RpcClient, type RpcClock } from '../runtime/rpc.js'
import type { Device } from '../session/context/turn/device.js'

type Here = Pick<Device, 'id' | 'name'>

export type ServeConnection = {
  readonly provider?: ProviderIdentity
  readonly tell?: (caller: string, heard: ProvidedHeard, signal: AbortSignal) => Promise<unknown>
  readonly sessionCode?: (name: string) => readonly string[]
  readonly device?: () => Promise<Here>
  readonly after: Claude['clock']['after']
  readonly report: (error: unknown) => void
}

export type FakeProgram = { readonly name: string; readonly mod: string; readonly program: string; readonly device?: Here; readonly methods: Implementation }

export type FakeServe = {
  readonly routing: SessionRouting
  readonly requests: number
  fetch(url: string, init?: HttpInit): Promise<HttpResponse>
  connect(connection: ServeConnection): ServedProviders
  provide(programs: readonly FakeProgram[], connection: Pick<ServeConnection, 'after' | 'report'>): Promise<Provided[]>
  close(): void
}

export type ServeClock = { now(): number; after(ms: number, run: () => void): unknown }

declare function setTimeout(run: () => void, ms: number): { unref(): unknown }

const realClock: ServeClock = { now: () => Date.now(), after: (ms, run) => setTimeout(run, ms).unref() }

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

export type Mailbox = Pick<SessionComputer, 'queue' | 'queued' | 'queuedSessions' | 'delivered' | 'failed' | 'mail'>

export function memoryMail(): Mailbox {
  const kept: Mail[] = []
  const change = (id: number, fields: Partial<Mail>) => {
    const mail = kept[id - 1]
    if (mail !== undefined) kept[id - 1] = { ...mail, ...fields }
  }
  const isQueued = (mail: Mail) => mail.deliveredAt === undefined && mail.failure === undefined
  return {
    queue: async (mail) => MailId.parse(kept.push({ ...mail, id: MailId.parse(kept.length + 1) })),
    queued: async (session) => kept.filter((mail) => mail.session === session && isQueued(mail)),
    queuedSessions: async () => [...new Set(kept.filter(isQueued).map((mail) => mail.session))],
    delivered: async (id, deliveredAt) => change(id, { deliveredAt }),
    failed: async (id, failure) => change(id, { failure }),
    mail: async (session, { last }) => {
      const rows = kept.filter((mail) => mail.session === session || mail.from === session)
      return last === undefined ? rows : rows.slice(-last)
    },
  }
}

const unfaked: Omit<SessionComputer, keyof Mailbox> = {
  olderProcess: () => undefined,
  sessions: () => [],
  session: () => undefined,
  search: () => [],
  read: (_session, part) => (part === 'goal' ? { text: '' } : part === 'state' ? null : []),
  unheld: (session) => Promise.reject(notHere(session)),
  visit: async () => undefined,
  remove: async () => undefined,
  stop: async () => false,
  open: (session) => Promise.reject(notHere(session)),
  release: (session) => Promise.reject(notHere(session)),
  keepRelease: (session) => Promise.reject(notHere(session)),
  start: () => Promise.reject(new Error('This fake computer starts no session.')),
  ended: async () => ({ isRunning: false }),
}

const deviceLink: ProviderIdentity = { mod: 'testMod', program: 'devices' }

const socketOf = (device: string) => `/test/devices/${device}/serve.sock`

export function fakeServe(
  fakes: () => Partial<SessionComputer>,
  { device, programs, clock = realClock, terminals }: { readonly device: () => Promise<Here>; readonly programs?: Partial<ProgramReach>; readonly clock?: ServeClock; readonly terminals?: SessionTerminals },
): FakeServe {
  const kept: SessionComputer = { ...unfaked, ...memoryMail() }
  const answer = <Key extends keyof SessionComputer>(key: Key): SessionComputer[Key] => fakes()[key] ?? kept[key]
  const linked = new Map<string, FakeServe>()
  const reached = new Map<string, Here>()
  let devices: Provided | undefined
  let requests = 0
  const routing = routeSessions({
    device,
    ...(terminals === undefined ? {} : { terminals }),
    programs: {
      store: programs?.store ?? '/test/store',
      files: programs?.files ?? { list: async () => [], read: async () => undefined },
      fetch: (url, init) => linked.get(init.socketPath ?? '')?.fetch(url, init) ?? programs?.fetch?.(url, init) ?? Promise.resolve({ status: 404, text: '' }),
      clock: programs?.clock ?? timers,
      hasExited: programs?.hasExited ?? (async () => false),
    },
    now: () => clock.now(),
    after: (ms, run) => clock.after(ms, run),
    report: (error) => {
      throw error
    },
    computer: {
      olderProcess: (...args) => answer('olderProcess')(...args),
      sessions: (...args) => answer('sessions')(...args),
      session: async (session, registeredSession, told) => {
        const own = fakes().session
        if (own !== undefined) return own(session, registeredSession, told)
        return (await answer('sessions')({ everyProject: true }, registeredSession, told)).find((each) => each.id === session)
      },
      search: (...args) => answer('search')(...args),
      read: (...args) => answer('read')(...args),
      unheld: (...args) => answer('unheld')(...args),
      keepRelease: (...args) => answer('keepRelease')(...args),
      visit: (...args) => answer('visit')(...args),
      remove: (...args) => answer('remove')(...args),
      stop: (...args) => answer('stop')(...args),
      open: (...args) => answer('open')(...args),
      release: (...args) => answer('release')(...args),
      start: (...args) => answer('start')(...args),
      ended: (...args) => answer('ended')(...args),
      queue: (...args) => answer('queue')(...args),
      queued: (...args) => answer('queued')(...args),
      queuedSessions: (...args) => answer('queuedSessions')(...args),
      delivered: (...args) => answer('delivered')(...args),
      failed: (...args) => answer('failed')(...args),
      mail: (...args) => answer('mail')(...args),
    },
  })
  const serve: FakeServe = {
    routing,
    get requests() {
      return requests + [...linked.values()].reduce((sum, each) => sum + each.requests, 0)
    },
    async fetch(url, init = {}) {
      requests += 1
      const answered = await routing.routes.route({ method: init.method ?? 'GET', path: `${new URL(url).pathname}${new URL(url).search}`, signal: new AbortController().signal, json: async () => JSON.parse(String(init.body)) as unknown })
      if (answered === undefined) return { status: 404, ok: false, headers: {}, text: '' }
      return { status: answered.status, ok: answered.status >= 200 && answered.status < 300, headers: {}, text: answered.json === undefined ? '' : JSON.stringify(answered.json) }
    },
    connect: (connection) => connectTo(serve, connection).served,
    async provide(given, connection) {
      if (given.length === 0) return []
      const here = await device()
      const added = new Map(given.flatMap(({ device: on }) => (on === undefined || on.id === here.id || reached.has(on.id) ? [] : [[on.id, on] as const])))
      for (const on of added.values()) {
        reached.set(on.id, on)
        linked.set(socketOf(on.id), fakeServe(() => ({}), { device: async () => on, clock }))
      }
      const provided = await Promise.all(
        given.map(async ({ name, mod, program, device: on, methods }) => {
          const { client, served } = connectTo((on === undefined ? undefined : linked.get(socketOf(on.id))) ?? serve, { ...connection, provider: { mod, program } })
          const each = served.provide(name, methods)
          await client.request(providerActs.providers, { interface: name })
          return each
        }),
      )
      if (added.size === 0) return provided
      if (devices !== undefined) {
        for (const on of added.keys()) devices.tell('Change', { device: on })
        return provided
      }
      const { client, served } = connectTo(serve, { ...connection, provider: deviceLink })
      devices = served.provide(devicesInterface, {
        devices: () => [...reached.values()].map(({ id, name }) => ({ id, name, address: socketOf(id) })),
        send: (to: string) => {
          throw new Error(`The test kit reaches device ${to} at its address, so it carries no message.`)
        },
      })
      await client.request(providerActs.providers, { interface: devicesInterface })
      return provided
    },
    close: () => {
      routing.close()
      for (const each of linked.values()) each.close()
    },
  }
  return serve
}

function connectTo(serve: Pick<FakeServe, 'fetch'>, { provider, tell = async () => null, sessionCode = () => [], device, after, report }: ServeConnection): { readonly client: RpcClient; readonly served: ServedProviders } {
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
  const served = serveProviders({ serve: client, listeners, ...(provider === undefined ? {} : { provider }), tell, sessionCode, ...(device === undefined ? {} : { device }), after, report })
  return { client, served }
}
