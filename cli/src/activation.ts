import { dlopen, FFIType, ptr, read } from 'bun:ffi'
import { once } from 'node:events'
import { connect } from 'node:net'

const inheritedFd = 3

const launchdSocketName = 'Listeners'

const noSuchProcess = 3

const probeMs = 1000

export function isActivatedFor(owner: number): boolean {
  const { LISTEN_FDS: fds, LISTEN_PID: pid } = process.env
  delete process.env['LISTEN_FDS']
  delete process.env['LISTEN_PID']
  return fds === '1' && pid === String(owner)
}

export function takeSocket(): number | undefined {
  const isInherited = isActivatedFor(process.pid)
  const launchd = process.platform === 'darwin' ? launchdSocket() : undefined
  return launchd ?? (isInherited ? inheritedFd : undefined)
}

function launchdSocket(): number | undefined {
  const { symbols } = dlopen('/usr/lib/libSystem.B.dylib', { launch_activate_socket: { args: [FFIType.cstring, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 } })
  const fds = new BigUint64Array(1)
  const count = new BigUint64Array(1)
  const name = Buffer.from(`${launchdSocketName}\0`)
  const error = symbols.launch_activate_socket(ptr(name), ptr(fds), ptr(count))
  if (error === noSuchProcess) return undefined
  if (error !== 0 || count[0] !== 1n) throw new Error(`launch_activate_socket("${launchdSocketName}") returned ${error} with ${count[0]} sockets, and the plist's Sockets key names one.`)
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
