import { MessageChannel, receiveMessageOnPort, type MessagePort } from 'node:worker_threads'
import type { Unplaced } from '@cmodjs/core/src/session/context/turn/message/message.js'
import type { ChangePage, HeldSession } from '@cmodjs/core/src/session/session.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'

// What the index reads from a harness's adapter: which sessions it holds, what happened in one after a cursor, and
// the messages at the places the adapter named, as `cmod/Harness` answers them.
export type Source = {
  sessions(): HeldSession[]
  changes(native: string, after: string | null): ChangePage
  messages(native: string, places: readonly string[]): (Unplaced | null)[]
}

export type AsyncSource = { readonly [Method in keyof Source]: (...args: Parameters<Source[Method]>) => Promise<ReturnType<Source[Method]>> }

// The index in cmod serve also asks whether an adapter holds one session.
export type HeldSource = AsyncSource & { holds(native: string): Promise<boolean> }

type Call = { readonly id: number; readonly method: string; readonly args: readonly unknown[] }

type Answer = { readonly id: number; readonly value?: unknown; readonly error?: string; readonly isNotHeld?: boolean; readonly isNotConnected?: boolean }

// No adapter holds the session now, as `docker inspect` finds no container.
export class NotHeld extends Error {}

// No adapter is connected to say whether one holds a session, so what the index holds stays as it is.
export class NotConnected extends Error {}

export type Bridge = { readonly port: MessagePort; readonly flag: SharedArrayBuffer }

// A worker thread reads synchronously and the adapter answers asynchronously in the thread that holds its connection, as a
// file read blocks a worker while the disk answers. The worker posts its call, sleeps on `flag`, and wakes to the answer.
export function bridgedCall(bridge: Bridge): (method: string, args: readonly unknown[]) => unknown {
  const cell = new Int32Array(bridge.flag)
  let last = 0
  return (method, args) => {
    last += 1
    Atomics.store(cell, 0, 0)
    bridge.port.postMessage({ id: last, method, args } satisfies Call)
    for (;;) {
      Atomics.wait(cell, 0, 0)
      const received = receiveMessageOnPort(bridge.port)
      if (received === undefined) continue
      const answer = received.message as Answer
      if (answer.id !== last) continue
      if (answer.error !== undefined) throw answer.isNotHeld === true ? new NotHeld(answer.error) : answer.isNotConnected === true ? new NotConnected(answer.error) : new Error(answer.error)
      return answer.value
    }
  }
}

export function bridgedSource(bridge: Bridge): Source {
  const ask = bridgedCall(bridge)
  return {
    sessions: () => ask('sessions', []) as HeldSession[],
    changes: (native, after) => ask('changes', [native, after]) as ChangePage,
    messages: (native, places) => ask('messages', [native, places]) as (Unplaced | null)[],
  }
}

// The thread that holds the adapter's connection answers each call a worker posts.
export function bridgeTo(target: object): { readonly worker: Bridge; close(): void } {
  const { port1, port2 } = new MessageChannel()
  const flag = new SharedArrayBuffer(4)
  const cell = new Int32Array(flag)
  port1.on('message', (call: Call) => {
    const run = (target as Readonly<Record<string, (...args: readonly unknown[]) => Promise<unknown>>>)[call.method] as (...args: readonly unknown[]) => Promise<unknown>
    void run(...call.args).then(
      (value) => ({ id: call.id, value }) satisfies Answer,
      (error: unknown) => ({ id: call.id, error: messageOf(error), ...(error instanceof NotHeld ? { isNotHeld: true } : {}), ...(error instanceof NotConnected ? { isNotConnected: true } : {}) }) satisfies Answer,
    ).then((answer) => {
      port1.postMessage(answer)
      Atomics.store(cell, 0, 1)
      Atomics.notify(cell, 0)
    })
  })
  port1.unref()
  return { worker: { port: port2, flag }, close: () => port1.close() }
}

// The adapter reads a session's next page while the index writes the one before it, so a read takes the longer of the two and not both. One page ahead is held, for the session read last.
export function readingAhead(source: HeldSource): HeldSource {
  type Settled = { readonly page: ChangePage } | { readonly error: unknown }
  let ahead: { readonly key: string; readonly settled: Promise<Settled> } | undefined
  return {
    ...source,
    async changes(native, after) {
      const early = ahead?.key === `${native}|${after}` ? await ahead.settled : undefined
      ahead = undefined
      // A page read ahead that failed is asked for again, so the index meets the error as a read of its own.
      const page = early !== undefined && 'page' in early ? early.page : await source.changes(native, after)
      // A page that starts the conversation again is written over the rows of the one before it, so what follows it is asked for after that write.
      if (!page.isLast && !page.isRestart) ahead = { key: `${native}|${page.cursor}`, settled: source.changes(native, page.cursor).then((next): Settled => ({ page: next }), (error: unknown): Settled => ({ error })) }
      return page
    },
  }
}

// The index opens before cmod serve knows its adapters, so its source answers through the one `use` gives it later.
export function lateSource(): { readonly source: HeldSource; use(source: HeldSource): void } {
  let used: HeldSource | undefined
  const current = (): HeldSource => {
    if (used === undefined) throw new Error('cmod serve has not connected to its adapters yet.')
    return used
  }
  return {
    source: { sessions: () => current().sessions(), changes: (native, after) => current().changes(native, after), messages: (native, places) => current().messages(native, places), holds: (native) => current().holds(native) },
    use: (source) => void (used = source),
  }
}
