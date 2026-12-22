import { serveSocketPath, storeFolder } from './records.js'
import { bind, importsOnly } from './runtime/bound.js'
import { connectParent, connectServe } from './runtime/bun.js'
import { cmodPluginName } from './runtime/dependencies.js'
import { computerViews, type ComputerViews } from './runtime/computer.js'
import { createProviders, interfaceListeners, interfaceMethods, programConnection, serveProviders, type Connection as ServeConnection, type ConnectionListen } from './runtime/interfaces.js'
import { RpcError, rpcCodes, type RpcHandler } from './runtime/rpc.js'
import { messageOf } from './utils/text.js'

declare const process: { readonly env: Readonly<Record<string, string | undefined>>; readonly stderr: { write(text: string): unknown } }

declare function setTimeout(run: () => void, ms: number): unknown

declare function clearTimeout(timer: unknown): void

export type { ComputerView, ComputerViewInit, ComputerViewProps, ComputerViews } from './runtime/computer.js'

export type Connection = ServeConnection & { readonly views: ComputerViews }

export type { ConnectionListen }

export class NotHeld extends Error {
  constructor(id: string, kind = 'session') {
    super(`This provider holds no ${kind} ${id}.`)
  }
}

const modVariable = 'CMOD_MOD'

const programVariable = 'CMOD_PROGRAM'

const sessionVariable = 'CMOD_SESSION'

const serviceVariable = 'CMOD_SERVICE'

export async function connect({ stdio = false }: { readonly stdio?: boolean } = {}): Promise<Connection> {
  const mod = process.env[modVariable]
  if (mod === undefined || mod === '') throw new Error(`connect() names its mod by ${modVariable}, which cmod program sets for every program it starts, and ${modVariable} is not set. Start this program from a program job with singleInstance or isService.`)
  const report = (error: unknown) => void process.stderr.write(`${mod}: ${messageOf(error)}\n`)
  const socket = serveSocketPath(storeFolder(process.env))
  const developing = process.env[sessionVariable] ?? ''
  const listeners = interfaceListeners({ report })
  let isWaitTold = false
  let connected: () => void = () => undefined
  const isConnected = new Promise<void>((resolve) => {
    connected = resolve
  })
  const handle: RpcHandler = async (method, params, signal) => {
    const answered = await listeners.handler(method, params, signal)
    if (answered !== undefined) return answered.result
    const provided = served.handler(method, params, signal)
    if (provided !== undefined) return provided.catch((error: unknown) => Promise.reject(error instanceof NotHeld ? new RpcError(rpcCodes.notHeld, error.message) : error))
    throw new RpcError(rpcCodes.methodNotFound, `${mod} answers no ${method}.`)
  }
  const toServe = () =>
    connectServe({
      handle,
      onConnect: async (connection) => {
        await served.replay()
        await listeners.replay(connection)
        connected()
      },
      onError: (error) => {
        if (isWaitTold) return
        isWaitTold = true
        report(new Error(`waits for cmod serve at ${socket}: ${messageOf(error)}`))
      },
      keepsConnecting: true,
    })
  const client = stdio ? connectParent({ handle }) : toServe()
  if (!stdio) listeners.followProviders(client)
  const after = (ms: number, run: () => void) => {
    const timer = setTimeout(run, ms)
    return { cancel: () => clearTimeout(timer) }
  }
  const served = serveProviders({ serve: client, listeners, provider: { mod, program: process.env[programVariable] || mod, ...(developing === '' ? {} : { session: developing }) }, session: () => (developing === '' ? undefined : developing), tell: async (_caller, heard, signal) => provided.answer(interfaceMethods.heard, heard, cmodPluginName, signal), sessionCode: () => [], after, report })
  const provided = createProviders({ name: mod, sessionOf: async (id) => id, call: (_to, method, input) => served.answer(method, input, mod) ?? Promise.reject(new Error(`${mod}'s program reaches no ${method}.`)), changed: () => undefined, after, report, held: (_label, run) => run() })
  bind(importsOnly({ provide: (name, methods) => served.provide(name, methods), providers: (name) => provided.providers(name) as never }, `${mod}'s program`))
  if (!stdio) await isConnected
  return { ...programConnection({ client, listeners, served, after }), views: computerViews({ mod, isService: process.env[serviceVariable] === '1', provide: (name, methods) => served.provide(name, methods) }) }
}
