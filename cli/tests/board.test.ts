import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { connectRpc, type RpcClient } from '@cmodjs/core/src/runtime/rpc.js'
import { stoppedClock } from '@cmodjs/core/src/testing/fake-serve.js'
import { cmodWith, deleteTemporaryHomes, serveChanges, spawningTestLimitMs, startCmod, startCmodWith, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
const clients: RpcClient[] = []

afterAll(async () => {
  for (const client of clients.splice(0)) await client.close()
  await deleteTemporaryHomes()
})

type Acted = readonly [session: string, action: string, input: unknown]

async function servedBoard(sessions: readonly string[]) {
  const home = await temporaryHome()
  const serving = startCmodWith(home, {}, 'serve')
  expect(await serving.firstLine()).toBe(`unix:${join(home, '.local/share/cmod/serve.sock')}`)
  const socket = join(home, '.local/share/cmod/serve.sock')
  const acted: Acted[] = []
  for (const session of sessions) {
    const plugin = connectRpc({
      call: async (path, init) => {
        const answer = await fetch(`http://localhost${path}`, { method: init.method, ...(init.body === undefined ? {} : { body: init.body, headers: { 'content-type': 'application/json' } }), unix: socket } as RequestInit)
        return { status: answer.status, text: await answer.text() }
      },
      handle: async (method, params) => {
        if (method !== '$/act') throw new Error(`The fake cmod plugin answers no ${method}.`)
        const { action, input } = params as { readonly action: string; readonly input: unknown }
        acted.push([session, action, input])
        return null
      },
      clock: stoppedClock,
    })
    clients.push(plugin)
    await plugin.request('$/registerSession', { session, project: home, cwd: home })
  }
  const as = (session: string, ...args: string[]) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: session }, 'board', ...args)
  return { home, acted, as, stop: () => serving.child.kill() }
}

test("a session's post shows it as author and its wake label wakes it", async () => {
  const { home, acted, as, stop } = await servedBoard(['4d5e6f70-0000-4000-8000-0000000000aa', 'session-b'])
  const nextMailChange = await serveChanges(home).listen('cmod/Sessions', { session: 'session-b', part: 'mail' })

  const posted = await as('4d5e6f70-0000-4000-8000-0000000000aa', 'post', 'general', 'hello')
  const id = posted.stdout.trim()
  const labeled = await as('4d5e6f70-0000-4000-8000-0000000000aa', 'label', id, 'wake=session-b')
  const replied = await as('4d5e6f70-0000-4000-8000-0000000000aa', 'reply', id, 'ping')
  await nextMailChange()
  await nextMailChange()
  const read = await as('4d5e6f70-0000-4000-8000-0000000000aa', 'read', 'general', '--json')
  stop()

  const woken = acted.filter(([session, action]) => session === 'session-b' && action === 'send')
  const read_ = JSON.parse(read.stdout) as { readonly threads: readonly { readonly message: { readonly by: { readonly actor: string } } }[] }
  expect([posted.exitCode, labeled.exitCode, replied.exitCode]).toEqual([0, 0, 0])
  expect(posted.stderr).toBe('')
  expect(read_.threads[0]?.message.by.actor).toBe('board:client:session-4d5e6f70-0000-4000-8000-0000000000aa')
  expect(woken).toHaveLength(1)
  const sent = woken[0]?.[2] as { readonly type: string; readonly text: string } | undefined
  expect(sent?.type).toBe('note')
  const event = JSON.parse((sent?.text ?? '').slice('<board-event>'.length, -'</board-event>'.length)) as { readonly type: string; readonly message: { readonly text: string; readonly re: string } }
  expect([event.type, event.message.text, event.message.re]).toEqual(['message.posted', 'ping', id])
})

test('two sessions that claim one task get the claim to one, and the other gets task_claimed', async () => {
  const { as, stop } = await servedBoard(['4d5e6f70-0000-4000-8000-0000000000aa', 'session-b'])

  const created = await as('4d5e6f70-0000-4000-8000-0000000000aa', 'tasks', 'create', 'work', 'fix the parser')
  const id = created.stdout.trim()
  const first = await as('4d5e6f70-0000-4000-8000-0000000000aa', 'tasks', 'claim', id)
  const second = await as('session-b', 'tasks', 'claim', id, '--json')
  stop()

  expect([created.exitCode, first.exitCode]).toEqual([0, 0])
  expect(second.exitCode).toBe(1)
  expect(second.stdout + second.stderr).toContain('task_claimed')
})

test("a session's call reaches the Board a cmod/BoardHost provider names, with the token it answers", async () => {
  const sent: (string | null)[] = []
  const hosted = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (request) => (sent.push(request.headers.get('authorization')), Response.json({ error: { code: 'down', message: 'down' } }, { status: 503 })) })
  const { home, as, stop } = await servedBoard(['4d5e6f70-0000-4000-8000-0000000000aa'])
  await writeFiles(home, {
    'host.ts': [
      "import { provide } from '@cmodjs/core/mod.js'",
      `provide('cmod/BoardHost', { host: async () => ({ url: 'http://127.0.0.1:${hosted.port}/v1/board', token: 'host-token' }) })`,
      "console.log('provided')",
      'await new Promise(() => undefined)',
    ].join('\n'),
  })
  const provider = startCmod(home, 'run', 'host.ts')
  expect(await provider.firstLine()).toBe('provided')

  await as('4d5e6f70-0000-4000-8000-0000000000aa', 'read', 'general')
  provider.child.kill()
  stop()
  await hosted.stop(true)

  expect(sent.length).toBeGreaterThan(0)
  expect(new Set(sent)).toEqual(new Set(['Bearer host-token']))
})
