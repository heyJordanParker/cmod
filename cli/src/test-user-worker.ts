import { workerData } from 'node:worker_threads'
import { join } from 'node:path'
import { RpcError } from '@cmodjs/core/src/runtime/rpc.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { pullBoard } from './board/accounts.js'
import { person } from './board/identity.js'
import { openBoard, type BoardSessions } from './board/route.js'
import { boardDatabase } from './board/stream.js'
import { openStore } from './database.js'
import { bridgedCall } from './source.js'
import type { TestAnswer, TestCall, TestStart } from './test-user.js'

declare const self: Worker

const { real, user, sessions: names, bridge } = workerData as TestStart
const ask = bridgedCall(bridge)
const asynchronous: readonly string[] = ['folderOf', 'loadTitles', 'runs', 'works', 'projects']
const read = Object.fromEntries(names.map((name) => [name, asynchronous.includes(name) ? async (...args: unknown[]) => ask(name, args) : (...args: unknown[]) => ask(name, args)]))
const sessions = { ...read, wake: async () => undefined, replied: () => undefined, holds: async () => false, forbids: async () => null, reword: async () => false } as unknown as BoardSessions
const answer = (message: TestAnswer) => self.postMessage(message)

const opened = (async () => {
  const store = openStore(join(user.folder, 'cmod.sqlite'))
  const database = store.create({ name: boardDatabase, isReplicated: false })
  const source = user.isEmpty ? undefined : openStore(join(real, 'cmod.sqlite'))
  const pull = () => (source === undefined ? undefined : pullBoard(source.open(boardDatabase), database, user.copied))
  pull()
  const served = openBoard({
    store: user.folder,
    database,
    device: Promise.resolve(user.device),
    now: () => Date.now(),
    after: (ms, run) => void setTimeout(run, ms).unref(),
    report: (error) => answer({ report: messageOf(error) }),
    sessions,
    fetchFull: async (_device, id) => {
      const data = ask('fetchFull', [id]) as Uint8Array | undefined
      return data === undefined ? undefined : Buffer.from(data)
    },
  })
  await served.opened
  const close = async () => {
    await served.close()
    store.close()
    source?.close()
  }
  return { methods: served.implementation as Readonly<Record<string, (...args: unknown[]) => unknown>>, pull, close }
})()

self.onmessage = async ({ data: { id, method, args } }: MessageEvent<TestCall>) => {
  try {
    const board = await opened
    if (method === null) return answer({ id, value: await board.close() })
    board.pull()
    answer({ id, value: await board.methods[method]?.({ account: person, by: 'type' }, ...args) })
  } catch (error) {
    answer({ id, error: { message: messageOf(error), ...(error instanceof RpcError ? { code: error.code, data: error.data } : {}) } })
  }
}
