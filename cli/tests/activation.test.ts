import { dlopen, FFIType, ptr } from 'bun:ffi'
import { expect, test } from 'bun:test'
import { once } from 'node:events'
import { rm } from 'node:fs/promises'
import { connect, type Socket } from 'node:net'
import { join } from 'node:path'
import { passConnections } from '../src/activation.js'
import { temporaryHome } from './cmod.js'

const isMac = process.platform === 'darwin'
const { symbols } = dlopen(isMac ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6', {
  socket: { args: [FFIType.i32, FFIType.i32, FFIType.i32], returns: FFIType.i32 },
  bind: { args: [FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
  listen: { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 },
})

function listening(path: string, backlog: number): number {
  const address = Buffer.alloc(isMac ? 106 : 110)
  if (isMac) address[0] = address.length
  address[isMac ? 1 : 0] = 1
  address.write(path, 2)
  const fd = symbols.socket(1, 1, 0)
  expect([symbols.bind(fd, ptr(address), address.length), symbols.listen(fd, backlog)]).toEqual([0, 0])
  return fd
}

const isQueued = (path: string): Promise<boolean> =>
  once(connect(path), 'connect').then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED' || error.code === 'EAGAIN') return false
      throw error
    },
  )

async function oneMoreTurn(path: string): Promise<void> {
  const server = Bun.listen({ unix: path, socket: { data: (socket, chunk) => void socket.write(chunk) } })
  const client = connect(path)
  client.write('turn')
  await once(client, 'data')
  client.destroy()
  server.stop(true)
}

const answerTo = (client: Socket): Promise<string> =>
  new Promise((resolve) => {
    let answer = ''
    client.on('data', (chunk) => void (answer += chunk.toString()))
    client.on('close', () => resolve(answer))
  })

test('a connection passed to a socket with a full queue is answered, and stopping waits until it got there', async () => {
  const folder = await temporaryHome()
  const [front, back] = [join(folder, 'f'), join(folder, 'b')]
  const backFd = listening(back, 1)
  while (await isQueued(back));
  const passing = passConnections(listening(front, 16), back)
  const client = connect(front)
  const answer = answerTo(client)
  client.write('ask')
  await once(client, 'connect')
  await oneMoreTurn(join(folder, 't'))
  let hasReached = false
  const reached = passing.stop(false).then(() => void (hasReached = true))
  await oneMoreTurn(join(folder, 't2'))
  const hadReached = hasReached

  const accepting = Bun.listen({ fd: backFd, socket: { data: (socket: Bun.Socket, chunk: Buffer) => void (socket.write(`answer to ${chunk}`), socket.end()) } } as never)

  await reached
  expect([hadReached, await answer]).toEqual([false, 'answer to ask'])
  await passing.stop(true)
  accepting.stop(true)
  await rm(folder, { recursive: true })
})

test('stopping waits while a taken connection goes on asking, and finishes once it closed', async () => {
  const folder = await temporaryHome()
  const [front, back] = [join(folder, 'f'), join(folder, 'b')]
  let asked = Promise.withResolvers<Bun.Socket<undefined>>()
  const server = Bun.listen<undefined>({ unix: back, socket: { data: (socket) => asked.resolve(socket) } })
  const passing = passConnections(listening(front, 16), back)
  const client = connect(front)
  const answer = answerTo(client)
  client.write('a')
  const held = await asked.promise
  asked = Promise.withResolvers()

  let hasStopped = false
  const stopping = passing.stop(false).then(() => void (hasStopped = true))
  held.write('A')
  await once(client, 'data')
  client.write('b')
  await asked.promise
  const hadStopped = hasStopped
  held.write('B')
  await once(client, 'data')
  await stopping
  let isFinished = false
  const finished = passing.finished().then(() => void (isFinished = true))
  const wasFinished = isFinished
  held.end()

  expect(await answer).toBe('AB')
  client.end()
  await finished
  expect([hadStopped, wasFinished, isFinished]).toEqual([false, false, true])
  server.stop(true)
  await rm(folder, { recursive: true })
})
