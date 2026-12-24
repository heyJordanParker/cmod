import { expect, test } from 'bun:test'
import { acceptedFetch } from '@cmodjs/core/src/runtime/bun.js'

const refusedUrl = () => {
  const listener = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } })
  const url = `http://127.0.0.1:${listener.port}/x`
  listener.stop(true)
  return url
}

test('a call to an address that refuses stops at once when its caller gives up, and a DELETE is not retried', async () => {
  const url = refusedUrl()
  const gone = new AbortController()
  const failure = (error: unknown) => ((error as Error).name === 'AbortError' ? 'AbortError' : (error as { readonly code?: string }).code)
  const aborted = acceptedFetch(url, { method: 'GET', signal: gone.signal }).then(() => 'answered', failure)
  gone.abort()

  expect([await aborted, await acceptedFetch(url, { method: 'DELETE' }).then(() => 'answered', failure)]).toEqual(['AbortError', 'ECONNREFUSED'])
}, 5000)
