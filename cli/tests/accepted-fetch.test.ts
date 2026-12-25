import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acceptedFetch, tellServe } from '@cmodjs/core/src/runtime/bun.js'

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

test('a tell that a stopping cmod serve does not take ends at once, and waits for no cmod serve to come back', async () => {
  const dataHome = await mkdtemp(join(tmpdir(), 'cmod-tell-'))
  await mkdir(join(dataHome, 'cmod'))
  const stopping = Bun.serve({
    unix: join(dataHome, 'cmod', 'serve.sock'),
    fetch: (request) => {
      if (request.url.endsWith('/connect')) return Response.json({ connection: 'last' })
      if (request.method !== 'POST') return new Promise<Response>(() => {})
      void stopping.stop()
      return new Response('cmod serve stops.', { status: 410 })
    },
  })
  const previous = process.env['XDG_DATA_HOME']
  process.env['XDG_DATA_HOME'] = dataHome
  try {
    expect(await tellServe('cmod/Store.changed', ['mods'])).toBeUndefined()
  } finally {
    if (previous === undefined) delete process.env['XDG_DATA_HOME']
    else process.env['XDG_DATA_HOME'] = previous
    await stopping.stop(true)
    await rm(dataHome, { recursive: true })
  }
}, 5000)
