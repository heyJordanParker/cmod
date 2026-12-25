import { serveSocketPath, storeFolder } from '../records.js'
import { callDeadline } from './deadline.js'
import { interfaceListeners, onMethod, type Listening } from './interfaces.js'
import type { Yaml } from '../utils/metadata.js'
import { addressCall, connectRpc, createPeer, isConnectionGone, longestPollMs, RpcError, rpcCodes, type RpcClient, type RpcClock, type RpcHandler } from './rpc.js'

declare const process: { readonly env: Readonly<Record<string, string | undefined>>; readonly stdin: AsyncIterable<string> & { setEncoding(encoding: 'utf8'): void; destroy(): void }; readonly stdout: { write(text: string): unknown } }

declare function fetch(url: string, init: { readonly method?: string; readonly body?: string; readonly headers?: Readonly<Record<string, string>>; readonly unix?: string }): Promise<{ readonly status: number; readonly ok: boolean; readonly headers: Iterable<[string, string]>; text(): Promise<string> }>

declare function setTimeout(run: () => void, ms: number): { unref(): unknown }

declare function clearTimeout(timer: unknown): void

declare const Bun: { readonly YAML: { parse(text: string): unknown; stringify(value: unknown, replacer: null, space: number): string } }

export const bunYaml: Yaml = { parse: (text) => Bun.YAML.parse(text), stringify: (value) => Bun.YAML.stringify(value, null, 2) }

export function bunClock(keepsAlive: boolean): RpcClock {
  return {
    after: (ms, run) => {
      const timer = setTimeout(run, ms)
      if (!keepsAlive) timer.unref()
      return { cancel: () => clearTimeout(timer) }
    },
  }
}

export type BunInit = { readonly method?: string; readonly body?: string; readonly headers?: Readonly<Record<string, string>>; readonly socketPath?: string; readonly signal?: AbortSignal }

export async function bunFetch(url: string, init: BunInit = {}): Promise<{ readonly status: number; readonly ok: boolean; readonly headers: Readonly<Record<string, string>>; readonly text: string }> {
  const answer = await fetch(url, { ...(init.method === undefined ? {} : { method: init.method }), ...(init.body === undefined ? {} : { body: init.body }), ...(init.headers === undefined ? {} : { headers: init.headers }), ...(init.socketPath === undefined ? {} : { unix: init.socketPath }), ...(init.signal === undefined ? {} : { signal: init.signal }) })
  return { status: answer.status, ok: answer.ok, headers: Object.fromEntries(answer.headers), text: await answer.text() }
}

const refusedRetryMs = 100

// A refused address may be a cmod serve that has not started yet, so a call retries it until its deadline. A call whose caller gave up, or a goodbye (DELETE) to a serve that is gone, has nothing to wait for, so neither retries, and a program never stays alive to retry what nobody waits on.
export async function acceptedFetch(url: string, init: BunInit) {
  for (const until = performance.now() + callDeadline.ms; ; await new Promise<void>((resolve) => void setTimeout(resolve, refusedRetryMs))) {
    try {
      return await bunFetch(url, init)
    } catch (error) {
      if ((error as { readonly code?: string }).code !== 'ECONNREFUSED' || performance.now() >= until || init.signal?.aborted === true || init.method === 'DELETE') throw error
    }
  }
}

export function connectServe({
  handle,
  onConnect,
  onError,
  onLost,
  keepsConnecting = false,
  waitsForServe = true,
}: {
  readonly handle: RpcHandler
  readonly onConnect?: (client: RpcClient) => unknown
  readonly onError?: (error: unknown) => void
  readonly onLost?: () => void
  readonly keepsConnecting?: boolean
  readonly waitsForServe?: boolean
}): RpcClient {
  return connectRpc({
    call: addressCall(waitsForServe && onLost === undefined ? acceptedFetch : bunFetch, `unix:${serveSocketPath(storeFolder(process.env))}`),
    pollWaitMs: longestPollMs,
    handle,
    ...(onConnect === undefined ? {} : { onConnect }),
    ...(onError === undefined ? {} : { onError }),
    ...(onLost === undefined ? {} : { onLost }),
    clock: bunClock(keepsConnecting),
    keepsConnecting,
    resends: waitsForServe,
  })
}

export function connectParent({ handle }: { readonly handle: RpcHandler }): RpcClient {
  const peer = createPeer({ send: (message) => void process.stdout.write(`${JSON.stringify(message)}\n`), handle })
  const read = async () => {
    process.stdin.setEncoding('utf8')
    let pending = ''
    for await (const chunk of process.stdin) {
      const lines = (pending + chunk).split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) if (line.trim() !== '') peer.receive(JSON.parse(line))
    }
  }
  void read().finally(() => peer.close(new Error('the parent closed the standard input')))
  return {
    request: peer.request,
    notify: peer.notify,
    get isConnected() {
      return !peer.signal.aborted
    },
    close: async () => {
      peer.close(new Error('the program closed the connection'))
      process.stdin.destroy()
    },
  }
}

export async function tellServe(method: string, args: readonly unknown[], signal?: AbortSignal): Promise<void> {
  const serve = connectServe({ waitsForServe: false, handle: (asked) => Promise.reject(new RpcError(rpcCodes.methodNotFound, `This connection only tells cmod serve, so it answers no ${asked}.`)) })
  try {
    await serve.request(method, args, signal)
  } catch (error) {
    if (!isConnectionGone(error) && !(error instanceof RpcError && error.code === rpcCodes.methodNotFound)) throw error
  } finally {
    await serve.close()
  }
}

export function hearServe<Payload>(listened: readonly Omit<Listening, 'id'>[], heard: (payload: Payload | undefined) => void, report: (error: unknown) => void): RpcClient {
  const listeners = interfaceListeners({ report })
  let isListening = false
  let hasRead = false
  const read = () => {
    hasRead = true
    heard(undefined)
  }
  return connectServe({
    handle: async (method, params, signal) => {
      const answered = await listeners.handler(method, params, signal)
      if (answered !== undefined) return answered.result
      if (method === onMethod) return null
      throw new RpcError(rpcCodes.methodNotFound, `This connection only hears cmod serve, so it answers no ${method}.`)
    },
    onConnect: async (client) => {
      if (!isListening) for (const listening of listened) listeners.listen(client, listening, (payload: Payload) => heard(payload))
      isListening = true
      await listeners.replay(client)
      read()
    },
    onError: () => {
      if (!hasRead) read()
    },
    onLost: read,
    keepsConnecting: true,
  })
}
