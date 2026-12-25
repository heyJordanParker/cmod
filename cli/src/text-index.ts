import { SHARE_ENV } from 'node:worker_threads'

export type TextIndexStart = { readonly path: string; readonly database: string }

export function indexInWorker(path: string, database: string, stop: AbortSignal): Promise<void> {
  if (path === ':memory:' || stop.aborted) return Promise.resolve()
  const worker = new Worker(new URL('./text-index-worker.ts', import.meta.url).href, { env: SHARE_ENV, workerData: { path, database } satisfies TextIndexStart } as never)
  return new Promise((resolve, reject) => {
    let failure: Error | undefined
    worker.onerror = (event) => void (failure = new Error(`The posts were not indexed: ${event.message}`))
    worker.addEventListener('close', () => (failure === undefined ? resolve() : reject(failure)))
    stop.addEventListener('abort', () => worker.terminate(), { once: true })
  })
}
