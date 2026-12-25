import { existsSync } from 'node:fs'
import { commandAccount } from './process.js'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { coreVersion, serveSocketPath, storeFolder } from '@cmodjs/core/src/records.js'
import { isConnectionGone, RpcUnreached, type RpcClient, type RpcHandler } from '@cmodjs/core/src/runtime/rpc.js'
import { acceptedFetch, connectServe } from '@cmodjs/core/src/runtime/bun.js'
import type { ModSession } from '@cmodjs/core/src/harness.js'
import { serveConversations } from '@cmodjs/core/src/runtime/conversations.js'
import { cmodPluginName } from '@cmodjs/core/src/runtime/dependencies.js'
import { callDeadline } from '@cmodjs/core/src/runtime/deadline.js'
import { createProviders, interfaceMethods, sessionsInterface, type Registering, type SequencedChange } from '@cmodjs/core/src/runtime/interfaces.js'
import { createRouter } from '@cmodjs/core/src/runtime/router.js'
import { conversationMethods, createSessionsClient, type SessionsClient } from '@cmodjs/core/src/runtime/sessions.js'
import type { Imports } from '@cmodjs/core/src/mod.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import type { SessionId } from '@cmodjs/core/src/ids.js'

export type Script = {
  readonly sessions: SessionsClient['sessions']
  answer(method: string, input: unknown, caller?: string): Promise<unknown>
  provide: ReturnType<typeof serveConversations>['provide']
  readonly providers: Imports['providers']
  serve(named: string): unknown
  close(): Promise<void>
}

export function connectScript(name: string, project: string = process.cwd()): Script {
  const report = (_id: string, message: string, error: unknown) => process.stderr.write(`cmod ${name}: ${message}: ${messageOf(error)}\n`)
  const claude = scriptClaude(name, (call) => answer(call.method, call.input, call.to))
  const client = createSessionsClient({ name, claude, report, account: async () => commandAccount(), hearChanges: (session, provider, heard) => (provided.serveProvider(sessionsInterface, provider) as { onChange(matcher: unknown, listener: (change: SequencedChange) => void): Registering }).onChange({ session }, heard) })
  const conversations = serveConversations({
    claude,
    router: createRouter(),
    store: storeFolder(process.env),
    project: () => project,
    report,
    clear: () => undefined,
    keepsConnecting: false,
    initialize: { processId: process.pid, clientInfo: { name: `cmod ${process.argv.slice(2, 4).join(' ')}`, version: coreVersion } },
    provider: { mod: name, program: name },
    tell: async (_caller, heard, signal) => provided.answer(interfaceMethods.heard, heard, cmodPluginName, signal),
  })
  const provided = createProviders({ held: (_label, run) => run(), sessionOf: async (id) => id, name, call: (to, method, input) => answer(method, input, to), changed: () => undefined, after: (ms, then) => claude.clock.after(ms, then), report: (error) => report('providers', 'A provider listener failed', error) })
  const answer = async (method: string, input: unknown, to: string = cmodPluginName, caller = name): Promise<unknown> => {
    if (to !== cmodPluginName) throw new Error(`${to} is not installed. A cmod run script reaches only cmod serve.`)
    const answered = await conversations.answer({ to, method, input, caller })
    if (answered === undefined) throw new Error(`cmod ${name}: the script's sessions have no ${method}.`)
    if ('deny' in answered && typeof answered.deny === 'string') throw new Error(answered.deny)
    return 'value' in answered ? answered.value : undefined
  }
  return {
    sessions: client.sessions,
    answer: (method, input, caller) => answer(method, input, cmodPluginName, caller),
    provide: (named, methods) => conversations.provide(named, methods),
    providers: (named) => provided.providers(named) as never,
    serve: (named) => provided.serveProvider(named),
    close: () => conversations.close(),
  }
}

export function serveUnreached(name: string, reason: string): Error {
  return new Error(`cmod ${name} reaches no cmod serve at ${serveSocketPath(storeFolder(process.env))}: ${reason}. A Claude Code session with the cmod plugin starts it.`)
}

const refusalOf = (socket: string): Promise<string | undefined> =>
  fetch('http://localhost/', { unix: socket }).then(
    () => undefined,
    (error: Error & { readonly code?: string }) => error.code ?? error.message,
  )

const stopped = new Set(['ENOENT', 'ECONNREFUSED', 'FailedToOpenSocket', 'ConnectionRefused'])

export async function waitForServe(retryMs: number, onWait: () => void, forMs = Infinity): Promise<string | undefined> {
  const socket = serveSocketPath(storeFolder(process.env))
  const until = performance.now() + forMs
  for (let tries = 0; ; tries += 1) {
    const refused = await refusalOf(socket)
    if (!stopped.has(refused ?? '') || performance.now() >= until) return refused
    if (tries === 0) onWait()
    await new Promise((resolve) => setTimeout(resolve, retryMs))
  }
}

export async function reachServe(name: string): Promise<void> {
  const socket = serveSocketPath(storeFolder(process.env))
  let refused = await refusalOf(socket)
  if (refused !== undefined && existsSync(socket)) refused = await waitForServe(100, () => undefined, callDeadline.ms)
  if (refused === 'EPERM' || refused === 'EACCES') {
    throw new Error(`cmod ${name} may not open cmod serve's socket ${socket} (${refused}). In Claude Code's sandbox, list the socket in sandbox.network.allowUnixSockets on macOS, turn on sandbox.network.allowAllUnixSockets on Linux, or list cmod in sandbox.excludedCommands.`)
  }
  if (refused !== undefined) throw serveUnreached(name, refused === 'ENOENT' ? 'there is no socket' : refused)
}

export async function withServe<Answer>(name: string, ask: (client: RpcClient) => Promise<Answer>, handle: RpcHandler): Promise<Answer> {
  await reachServe(name)
  const client = connectServe({ handle })
  try {
    return await ask(client)
  } catch (error) {
    if (error instanceof RpcUnreached) throw serveUnreached(name, messageOf(error))
    throw error
  } finally {
    await client.close()
  }
}

export function starterOfThisCommand(script: Script): Promise<SessionId | undefined> {
  return script.answer(conversationMethods.starter, { pid: process.pid }) as Promise<SessionId | undefined>
}

export async function withScript<Value>(name: string, project: string, run: (script: Script) => Promise<Value>): Promise<Value> {
  await reachServe(name)
  const script = connectScript(name, project)
  try {
    return await run(script)
  } catch (error) {
    if (isConnectionGone(error)) throw serveUnreached(name, messageOf(error))
    throw error
  } finally {
    await script.close()
  }
}

function scriptClaude(name: string, call: (input: { readonly to: string; readonly method: string; readonly input?: unknown }) => Promise<unknown>): ModSession {
  const claude = {
    plugin: { name, root: process.cwd() },
    http: {
      fetch: acceptedFetch,
      async *stream(url: string, init: Parameters<typeof acceptedFetch>[1], options?: { readonly signal?: AbortSignal }) {
        const answer = await acceptedFetch(url, { ...init, ...options })
        yield { text: answer.text }
        return answer
      },
    },
    clock: {
      now: async () => Date.now(),
      after: (ms: number, fire: () => void) => {
        const timer = setTimeout(fire, ms)
        return { cancel: () => clearTimeout(timer) }
      },
      every: (ms: number, fire: () => void) => {
        const timer = setInterval(fire, ms)
        return { cancel: () => clearInterval(timer) }
      },
    },
    fs: {
      read: (path: string) => readFile(path, 'utf8'),
      write: async (path: string, text: string) => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, text)
      },
      list: async (path: string) =>
        Promise.all(
          (await readdir(path, { withFileTypes: true })).map(async (entry) => {
            const kind = entry.isFile() ? 'file' : entry.isDirectory() ? 'dir' : 'other'
            const info = kind === 'file' ? await stat(resolve(path, entry.name)) : undefined
            return { name: entry.name, kind, size: info?.size ?? 0, mtimeMs: info?.mtimeMs ?? 0 }
          }),
        ),
      exists: async (path: string) => existsSync(path),
    },
    ui: {
      warn: (id: string, text: string) => void (id === 'serve:connect' || process.stderr.write(`${text}\n`)),
      log: (text: string) => void process.stderr.write(`${text}\n`),
    },
    session: {
      id: async () => '',
      cwd: async () => process.cwd(),
      send: async () => ({ isDelivered: false }),
    },
    env: {
      home: async () => process.env['HOME'],
      dataHome: async () => process.env['XDG_DATA_HOME'],
      cacheHome: async () => process.env['XDG_CACHE_HOME'],
      configHome: async () => process.env['CLAUDE_CONFIG_DIR'],
    },
    settings: { read: async () => ({}) },
    agent: { list: async () => [] },
    cmod: { call },
  }
  return absentAs(claude, 'claude') as unknown as ModSession
}

function absentAs<Value extends object>(value: Value, path: string): Value {
  return new Proxy(value, {
    get: (target, key) => {
      const found = Reflect.get(target, key) as unknown
      if (typeof key === 'symbol' || key === 'then') return found
      if (found === undefined) return absentAs(() => undefined, `${path}.${key}`)
      return typeof found === 'object' && found !== null ? absentAs(found, `${path}.${key}`) : found
    },
    apply: () => {
      throw new Error(`a cmod run script has no ${path}, because it belongs to a Claude Code session.`)
    },
  })
}
