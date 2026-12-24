import { expect, test } from 'bun:test'
import { connectRpc, type HttpCall } from '../../src/runtime/rpc.js'

const clock = { after: () => ({ cancel: () => undefined }) }

test('closing a client aborts the poll and the post in flight, so an address that refuses is not retried after it', async () => {
  const signals: Record<string, AbortSignal | undefined> = {}
  const hangsUntilAborted = (name: string, signal: AbortSignal | undefined) => {
    signals[name] = signal
    return new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))))
  }
  const call: HttpCall = (path, init) => {
    if (path.endsWith('/connect')) return Promise.resolve({ status: 200, text: JSON.stringify({ connection: 'c1' }) })
    if (init.method === 'GET') return hangsUntilAborted('poll', init.signal)
    if (init.method === 'POST') return hangsUntilAborted('post', init.signal)
    return Promise.resolve({ status: 204, text: '' })
  }
  const client = connectRpc({ call, handle: async () => null, clock, keepsConnecting: true })
  client.notify('ping')
  for (let turn = 0; turn < 100 && (signals['poll'] === undefined || signals['post'] === undefined); turn++) await Promise.resolve()

  await client.close()

  expect([signals['poll']?.aborted, signals['post']?.aborted]).toEqual([true, true])
})
