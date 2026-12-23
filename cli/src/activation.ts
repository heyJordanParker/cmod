import { dlopen, FFIType, ptr, read } from 'bun:ffi'
import { once } from 'node:events'
import { connect, type Socket } from 'node:net'

const firstFd = 3

export const listenersSocket = 'Listeners'

export const otlpSocket = 'otlp'

const socketNames = [listenersSocket, otlpSocket] as const

export type SocketName = (typeof socketNames)[number]

export type HeldSocket = { readonly name: SocketName; readonly fd: number }

export type SocketAddress = { readonly name: SocketName; readonly path: string } | { readonly name: SocketName; readonly port: number }

const noSuchName = 2

const noSuchProcess = 3

const probeMs = 1000

export function socketsPassedTo(owner: number): HeldSocket[] {
  const { LISTEN_FDS: count, LISTEN_PID: pid, LISTEN_FDNAMES: listed } = process.env
  delete process.env['LISTEN_FDS']
  delete process.env['LISTEN_PID']
  delete process.env['LISTEN_FDNAMES']
  if (pid !== String(owner)) return []
  const given = listed?.split(':') ?? []
  const names = given.every((name) => (socketNames as readonly string[]).includes(name)) && given.length > 0 ? (given as SocketName[]) : socketNames
  return names.slice(0, Number(count)).map((name, at) => ({ name, fd: firstFd + at }))
}

export const passingSockets = (sockets: readonly HeldSocket[]): Record<string, string> => ({ LISTEN_FDS: String(sockets.length), LISTEN_PID: String(process.pid), LISTEN_FDNAMES: sockets.map(({ name }) => name).join(':') })

export function takeSockets(): HeldSocket[] {
  const passed = socketsPassedTo(process.pid)
  if (process.platform !== 'darwin') return passed
  const held = socketNames.flatMap((name) => {
    const fd = launchdSocket(name)
    return fd === undefined ? [] : [{ name, fd }]
  })
  return held.length > 0 ? held : passed
}

function launchdSocket(socket: SocketName): number | undefined {
  const { symbols } = dlopen('/usr/lib/libSystem.B.dylib', { launch_activate_socket: { args: [FFIType.cstring, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 } })
  const fds = new BigUint64Array(1)
  const count = new BigUint64Array(1)
  const name = Buffer.from(`${socket}\0`)
  const error = symbols.launch_activate_socket(ptr(name), ptr(fds), ptr(count))
  if (error === noSuchProcess || error === noSuchName) return undefined
  if (error !== 0 || count[0] !== 1n) throw new Error(`launch_activate_socket("${socket}") returned ${error} with ${count[0]} sockets, and the plist's Sockets key names one.`)
  return read.i32(Number(fds[0]), 0)
}

export async function namesSocket(path: string, held: number): Promise<boolean> {
  const client = connect(path)
  try {
    await once(client, 'connect', { signal: AbortSignal.timeout(probeMs) })
    return addressOf('getpeername', (client as unknown as { _handle: { fd: number } })._handle.fd) === addressOf('getsockname', held)
  } catch (error) {
    return (error as NodeJS.ErrnoException).name === 'TimeoutError' || (error as NodeJS.ErrnoException).code === 'ECONNREFUSED'
  } finally {
    client.destroy()
  }
}

function addressOf(call: 'getpeername' | 'getsockname', fd: number): string | undefined {
  const isMac = process.platform === 'darwin'
  const named = { args: [FFIType.i32, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 } as const
  const { symbols } = dlopen(isMac ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6', { getpeername: named, getsockname: named })
  const addressBytes = isMac ? 106 : 110
  const address = Buffer.alloc(addressBytes)
  const length = new Uint32Array([addressBytes])
  if (symbols[call](fd, ptr(address), ptr(length)) !== 0) return undefined
  return address.subarray(2, address.indexOf(0, 2)).toString()
}

type Resolvers = ReturnType<typeof Promise.withResolvers<void>>
type Passed = { upstream?: Socket; early: Uint8Array[] | undefined; pending: Uint8Array; isDone: boolean; isAsked: boolean; retry?: Timer; reached: Resolvers; closed: Resolvers }

const checkMs = 20
const quietMs = 200

export function passConnections(fd: number, to: string) {
  const passed = new Set<Bun.Socket<Passed>>()
  let trafficAt = 0
  const flush = (client: Bun.Socket<Passed>) => {
    const { data } = client
    if (data.pending.length > 0) data.pending = data.pending.subarray(client.write(data.pending))
    if (data.isDone && data.pending.length === 0) client.end()
  }
  const close = (client: Bun.Socket<Passed>) => {
    clearTimeout(client.data.retry)
    client.data.upstream?.destroy()
    client.data.reached.resolve()
    client.data.closed.resolve()
    passed.delete(client)
  }
  const reach = (client: Bun.Socket<Passed>) => {
    const upstream = connect(to)
    let isQueueFull = false
    client.data.upstream = upstream
    upstream.once('connect', () => {
      for (const chunk of client.data.early ?? []) upstream.write(chunk)
      client.data.early = undefined
      client.data.reached.resolve()
    })
    upstream.on('data', (chunk: Buffer) => {
      trafficAt = performance.now()
      client.data.isAsked = false
      client.data.pending = Buffer.concat([client.data.pending, chunk])
      flush(client)
    })
    upstream.on('error', (error: NodeJS.ErrnoException) => void (isQueueFull = client.data.early !== undefined && (error.code === 'ECONNREFUSED' || error.code === 'EAGAIN')))
    upstream.on('close', () => {
      if (isQueueFull && passed.has(client)) return void (client.data.retry = setTimeout(() => reach(client), checkMs))
      client.data.isDone = true
      client.data.reached.resolve()
      flush(client)
    })
  }
  const socket: Bun.SocketHandler<Passed> = {
    open(client) {
      client.data = { early: [], pending: new Uint8Array(), isDone: false, isAsked: false, reached: Promise.withResolvers(), closed: Promise.withResolvers() }
      passed.add(client)
      reach(client)
    },
    data(client, chunk) {
      trafficAt = performance.now()
      client.data.isAsked = true
      if (client.data.early === undefined) client.data.upstream?.write(chunk)
      else client.data.early.push(Buffer.from(chunk))
    },
    drain: flush,
    close,
    error: close,
  }
  const listener = Bun.listen<Passed>({ fd, socket } as never)
  const all = async (state: 'reached' | 'closed') => void (await Promise.all([...passed].map((client) => client.data[state].promise)))
  const quiet = async () => {
    while (passed.size > 0 && (performance.now() - trafficAt < quietMs || [...passed].some((client) => client.data.isAsked))) await Bun.sleep(checkMs)
  }
  return {
    stop: (closesPassed: boolean) => {
      listener.stop(closesPassed)
      return all('reached').then(quiet)
    },
    finished: () => all('closed'),
  }
}
