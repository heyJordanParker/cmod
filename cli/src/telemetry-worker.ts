import { workerData } from 'node:worker_threads'
import { messageOf } from '@cmodjs/core/src/utils/text.js'
import { openTelemetry, type StoredRequest, type TelemetryCall, type TelemetryReply } from './telemetry.js'

declare const self: Worker

const store = openTelemetry(workerData as string)

let asked = 0

const asking = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()

const askBack = <Value>(call: number, name: string, args: readonly unknown[]) =>
  new Promise<Value>((resolve, reject) => {
    asked += 1
    asking.set(asked, { resolve, reject })
    postMessage({ asked, call, name, args } satisfies TelemetryReply)
  })

const readings = new Map<number, AsyncGenerator<readonly StoredRequest[]>>()

const run = async (id: number, method: string, args: readonly unknown[]): Promise<unknown> => {
  if (method === 'translate') return store.translate((record) => askBack(id, 'translated', [record]))
  if (method === 'label') return store.label(args[0] as Parameters<typeof store.label>[0], (since) => (session, at) => askBack(id, 'turnAt', [since, session, at]))
  if (method === 'nextRequests') {
    const [reading, filter] = args as [number, Parameters<typeof store.requests>[0]]
    const pages = readings.get(reading) ?? store.requests(filter)
    const page = await pages.next()
    if (page.done) readings.delete(reading)
    else readings.set(reading, pages)
    return page
  }
  return (store[method as keyof typeof store] as (...args: readonly unknown[]) => unknown).apply(store, [...args])
}

self.onmessage = ({ data }: MessageEvent<TelemetryCall>) => {
  if ('asked' in data) {
    const waiting = asking.get(data.asked)
    asking.delete(data.asked)
    if (data.error === undefined) waiting?.resolve(data.value)
    else waiting?.reject(new Error(data.error))
    return
  }
  const { id, method, args } = data
  void run(id, method, args).then(
    (value) => postMessage({ id, value } satisfies TelemetryReply),
    (error: unknown) => postMessage({ id, error: messageOf(error) } satisfies TelemetryReply),
  )
}
