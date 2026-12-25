import { SHARE_ENV } from 'node:worker_threads'
import { RpcError } from '@cmodjs/core/src/runtime/rpc.js'
import type { TestUser } from './board/accounts.js'
import type { BoardSessions } from './board/route.js'
import { bridgeTo, type Bridge } from './source.js'

export type TestStart = { readonly real: string; readonly user: TestUser; readonly sessions: readonly string[]; readonly bridge: Bridge }

export type TestCall = { readonly id: number; readonly method: string | null; readonly args: readonly unknown[] }

export type TestAnswer = { readonly id?: number; readonly value?: unknown; readonly error?: { readonly message: string; readonly code?: number; readonly data?: unknown }; readonly report?: string }

export type TestBoard = { ask(method: string, args: readonly unknown[]): Promise<unknown>; close(): Promise<void> }

export function startTestBoard(options: { readonly real: string; readonly user: TestUser; readonly sessions: BoardSessions; readonly fetchFull: (id: string) => Promise<Buffer | undefined>; readonly report: (error: unknown) => void }): TestBoard {
  const asked = Object.entries(options.sessions).flatMap(([name, run]) => (typeof run === 'function' ? [[name, async (...args: unknown[]) => (run as (...given: unknown[]) => unknown)(...args)] as const] : []))
  const bridge = bridgeTo({ ...Object.fromEntries(asked), fetchFull: options.fetchFull })
  const start: TestStart = { real: options.real, user: options.user, sessions: asked.map(([name]) => name), bridge: bridge.worker }
  const worker = new Worker(new URL('./test-user-worker.ts', import.meta.url).href, { env: SHARE_ENV, workerData: start, transferList: [bridge.worker.port] } as WorkerOptions)
  const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
  let last = 0
  let failure: Error | undefined
  const fail = (error: Error) => {
    failure = error
    for (const each of waiting.values()) each.reject(error)
    waiting.clear()
  }
  worker.onmessage = ({ data: { id, value, error, report } }: MessageEvent<TestAnswer>) => {
    if (report !== undefined) return options.report(new Error(report))
    const each = waiting.get(id as number)
    waiting.delete(id as number)
    if (error === undefined) each?.resolve(value)
    else each?.reject(error.code === undefined ? new Error(error.message) : new RpcError(error.code, error.message, error.data))
  }
  worker.onerror = (event) => fail(new Error(`The test user's Board stopped: ${event.message}`))
  const ended = new Promise<void>((resolve) => {
    worker.addEventListener('close', () => resolve())
  })
  const call = (method: string | null, args: readonly unknown[]) =>
    new Promise<unknown>((resolve, reject) => {
      if (failure !== undefined) return reject(failure)
      last += 1
      waiting.set(last, { resolve, reject })
      worker.postMessage({ id: last, method, args } satisfies TestCall)
    })
  return {
    ask: call,
    close: async () => {
      if (failure === undefined) await call(null, []).catch(options.report)
      fail(new Error("The test user's Board closed."))
      worker.terminate()
      await ended
      bridge.close()
    },
  }
}
