import { Database } from 'bun:sqlite'
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ModSession } from '@cmodjs/core/src/harness.js'
import { logEntriesOf, mailLineOf } from '@cmodjs/core/src/records.js'
import { bunClock } from '@cmodjs/core/src/runtime/bun.js'
import { heldMail } from '@cmodjs/core/src/runtime/held-mail.js'
import { RpcError, rpcCodes, type RpcClient } from '@cmodjs/core/src/runtime/rpc.js'
import type { Mail } from '@cmodjs/core/src/session/session.js'
import { serveChanges, spawningTestLimitMs, startCmod, temporaryHome, until, writeFiles } from './cmod.js'
import { closeClients, connected } from './serving.js'

setDefaultTimeout(spawningTestLimitMs)
const serving: ReturnType<typeof startCmod>[] = []

afterAll(async () => {
  for (const each of serving.splice(0)) each.child.kill()
  await closeClients()
})

const project = (home: string) => join(home, 'work/app')
const sessionOf = (index: number) => `a0000000-0000-4000-8000-${String(index).padStart(12, '0')}`
const database = (home: string) => join(home, '.local/share/cmod/mail.sqlite')

async function homeWith(sessions: number): Promise<string> {
  const home = await temporaryHome()
  const folder = `.claude/projects/${project(home).replace(/[^A-Za-z0-9]/g, '-')}`
  const files: Record<string, string> = { 'work/app/.keep': '' }
  for (let index = 0; index < sessions; index += 1) {
    const sessionId = sessionOf(index)
    files[`${folder}/${sessionId}.jsonl`] = `${JSON.stringify({ type: 'user', uuid: `u${index}`, sessionId, timestamp: '2026-11-19T10:00:00.000Z', cwd: project(home), message: { role: 'user', content: 'Fix the login test' } })}\n`
    files[`.claude/sessions/${index + 1}.json`] = JSON.stringify({ pid: process.pid, sessionId, cwd: project(home), kind: 'interactive', entrypoint: 'cli' })
  }
  await writeFiles(home, files)
  return home
}

async function serve(home: string) {
  const started = startCmod(home, 'serve')
  serving.push(started)
  await started.waitForOutput('unix:')
  const kill = async () => {
    started.child.kill('SIGKILL')
    await started.done
  }
  return { ...started, kill }
}

function person(home: string) {
  const client = connected(home, async () => null)
  const write = async (method: 'post' | 'reply', target: string, text: string) => ((await client.request(`cmod/Board.${method}`, [{ account: 'person', by: 'press' }, target, { text }])) as { readonly id: string }).id
  return { client, post: (text: string) => write('post', 'work', text), reply: (thread: string, text: string) => write('reply', thread, text) }
}

function signal() {
  let fire = () => undefined as void
  const fired = new Promise<void>((resolve) => (fire = resolve))
  return { fire, fired }
}

type Entering = (text: string, say: () => void) => Promise<unknown>

const atOnce: Entering = async (_text, say) => say()
const never: Entering = () => new Promise(() => undefined)

function agentSession(home: string, index: number) {
  const session = sessionOf(index)
  const transcript = `/transcripts/${session}.jsonl`
  let conversation = ''
  let written = 0
  const files = new Map<string, string>()
  const watchers = new Set<() => void>()
  const claude = {
    fs: {
      read: async (path: string, range?: { readonly offset: number; readonly length: number }) => {
        if (range !== undefined) return { base64: Buffer.from(conversation).subarray(range.offset, range.offset + range.length).toString('base64') }
        const text = files.get(path)
        if (text === undefined) throw Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' })
        return text
      },
      write: async (path: string, text: string) => void files.set(path, text),
      stat: async () => ({ size: Buffer.byteLength(conversation) }),
    },
    session: { info: async () => ({ transcriptPath: transcript }) },
    clock: bunClock,
    ui: { warn: () => undefined },
  } as unknown as ModSession
  const said: string[] = []
  const markers = () => said.map((text) => Number(/marker-(\d+)\b/.exec(text)?.[1]))
  const say = (text: string) => {
    said.push(text)
    written += 1
    const content = mailLineOf(text) === undefined ? text : `The cmod plugin sent a message:\n${mailLineOf(text)}`
    conversation += `${JSON.stringify({ uuid: `00000000-0000-4000-8000-${String(written).padStart(12, '0')}`, timestamp: new Date().toISOString(), type: 'user', message: { role: 'user', content } })}\n`
    for (const watcher of watchers) watcher()
  }
  let client: RpcClient | undefined
  let processes = 0
  let mail: ReturnType<typeof heldMail>
  let entering = atOnce
  const connect = async () => {
    await client?.close()
    client = connected(home, async (method, params) => {
      if (method !== '$/act') return null
      const { action, input, mail: id } = params as { readonly action: string; readonly input: { readonly text: string; readonly mails: Parameters<typeof mail.answer>[0] }; readonly mail?: number }
      if (action === 'askHeld') return mail.answer(input.mails)
      if (action !== 'send' || id === undefined) return null
      await mail.enter(id, input.text, () => entering(input.text, () => say(input.text)))
      await mail.check()
      return null
    })
    await client.request('$/registerSession', { session, project: project(home), cwd: project(home), acceptsMail: true, tellsTook: true, tellsHeld: true })
  }
  const start = async (enters: Entering = atOnce) => {
    processes += 1
    entering = enters
    const pid = processes
    mail = heldMail(claude, '/mail', async () => pid, (id, ids) => void client?.request('$/took', { session: id, ids }).catch((error: unknown) => {
      if (!(error instanceof RpcError && error.code === rpcCodes.closed)) throw error
    }))
    await mail.start(session)
    await connect()
  }
  const restart = async () => {
    await client?.close()
    await start()
  }
  const entered = (count: number) =>
    new Promise<void>((resolve) => {
      const watcher = () => {
        if (markers().length < count) return
        watchers.delete(watcher)
        resolve()
      }
      watchers.add(watcher)
      watcher()
    })
  const working = (status: 'busy' | 'idle') => client?.request('$/status', { session, status })
  return { session, mention: `@[person+${session}]`, markers, start, connect, restart, entered, working }
}

const statesOf = async (client: RpcClient, session: string) => ((await client.request('cmod/Sessions.read', [session, 'mail', {}])) as readonly { readonly state: string }[]).map((each) => each.state)

async function takenStates(home: string, session: string, count: number) {
  const changed = await serveChanges(home).listen('cmod/Sessions', { session, part: 'mail' })
  const { client } = person(home)
  for (;;) {
    const states = await statesOf(client, session)
    if (states.filter((state) => state === 'taken').length >= count) return states
    await changed()
  }
}

function locked(home: string) {
  const other = new Database(database(home))
  other.run('begin immediate')
  return () => {
    other.run('rollback')
    other.close()
  }
}

test.concurrent("a person's post stored while the mail database is locked reaches its session once, after cmod serve is killed before it queued it", async () => {
  const home = await homeWith(1)
  const first = await serve(home)
  const agent = agentSession(home, 0)
  await agent.start()
  const jordan = person(home)
  const thread = await jordan.post(`${agent.mention} marker-1`)
  await takenStates(home, agent.session, 1)

  const unlock = locked(home)
  await jordan.reply(thread, `${agent.mention} marker-2`)
  await first.kill()
  unlock()
  await serve(home)
  await agent.connect()
  await agent.entered(2)

  expect(await takenStates(home, agent.session, 2)).toEqual(['taken', 'taken'])
  expect(agent.markers()).toEqual([1, 2])
})

test.concurrent("a person's post reaches its session when the mail database stays locked past the wait, without a restart", async () => {
  const home = await homeWith(1)
  const running = await serve(home)
  const agent = agentSession(home, 0)
  await agent.start()
  const jordan = person(home)
  const thread = await jordan.post(`${agent.mention} marker-1`)
  await takenStates(home, agent.session, 1)

  const unlock = locked(home)
  const replied = jordan.reply(thread, `${agent.mention} marker-2`)
  await running.waitForOutput('locked')
  unlock()
  await replied
  await agent.entered(2)

  expect(agent.markers()).toEqual([1, 2])
})

test.concurrent('a message its session holds reaches it once when cmod serve is killed before the session answered', async () => {
  const home = await homeWith(1)
  const first = await serve(home)
  const agent = agentSession(home, 0)
  await agent.start((_text, say) => {
    say()
    return never('', say)
  })
  await person(home).post(`${agent.mention} marker-1`)
  await agent.entered(1)

  await first.kill()
  await serve(home)
  await agent.connect()

  expect(await takenStates(home, agent.session, 1)).toEqual(['taken'])
  expect(agent.markers()).toEqual([1])
})

test.concurrent('a post queued while no session holds it enters once after cmod serve is killed before it kept the post as queued', async () => {
  const home = await homeWith(1)
  const first = await serve(home)
  const agent = agentSession(home, 0)
  const queued = await serveChanges(home).listen('cmod/Sessions', { session: agent.session, part: 'mail' })
  await person(home).post(`${agent.mention} marker-1`)
  await queued()

  await first.kill()
  const stored = new Database(join(home, '.local/share/cmod/cmod.sqlite'))
  stored.run("update locals set body = '0' where database = 'board' and name = 'board-queued'")
  stored.close()
  await serve(home)
  await agent.start()
  await agent.entered(1)

  expect(await takenStates(home, agent.session, 1)).toEqual(['taken'])
  expect(agent.markers()).toEqual([1])
})

test.each(['a post', "a person's message"])('%s a session recorded and lost before it entered the conversation enters it once', async (kind) => {
  const home = await homeWith(1)
  await serve(home)
  const agent = agentSession(home, 0)
  const recorded = signal()
  await agent.start((text, say) => {
    recorded.fire()
    return never(text, say)
  })
  const jordan = person(home)
  if (kind === 'a post') await jordan.post(`${agent.mention} marker-1`)
  else await jordan.client.request('cmod/Sessions.send', [agent.session, { type: 'prompt', text: 'marker-1', as: { account: 'person', by: 'type' } }, { project: project(home) }])
  await recorded.fired

  await agent.restart()
  await agent.entered(1)

  expect(await takenStates(home, agent.session, 1)).toEqual(['taken'])
  expect(agent.markers()).toEqual([1])
})

test.concurrent('one post to three agents reaches the other two while the first still runs a command', async () => {
  const home = await homeWith(3)
  await serve(home)
  const agents = [agentSession(home, 0), agentSession(home, 1), agentSession(home, 2)] as const
  await agents[0].start(never)
  await agents[1].start()
  await agents[2].start()

  await person(home).post(`${agents.map((agent) => agent.mention).join(' ')} marker-1`)
  await Promise.all([agents[1].entered(1), agents[2].entered(1)])

  expect(agents.map((agent) => agent.markers())).toEqual([[], [1], [1]])
})

const statusesOf = async (client: RpcClient, thread: string) => ((await client.request('cmod/Board.thread', [{ account: 'app+probe' }, thread])) as { readonly statuses: readonly { readonly actor: string; readonly status: string }[] }).statuses.map(({ actor, status }) => `${actor} ${status}`)

// The first moment a thread shows what it should, polled as a client of the web app polls it.
async function showsAt(client: RpcClient, thread: string, shown: readonly string[]): Promise<number> {
  const started = Date.now()
  while (JSON.stringify(await statusesOf(client, thread)) !== JSON.stringify(shown)) {
    if (Date.now() - started > 10_000) throw new Error(`${thread} shows ${JSON.stringify(await statusesOf(client, thread))}, not ${JSON.stringify(shown)}`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return Date.now() - started
}

test.concurrent('a thread shows the agent from the moment its post is taken into a running turn, until the agent answers the post', async () => {
  const home = await homeWith(1)
  await serve(home)
  const agent = agentSession(home, 0)
  await agent.start()
  const jordan = person(home)
  const { agent: agentId } = (await jordan.client.request('cmod/Sessions.session', [agent.session])) as { readonly agent: string }
  const thinking = [`person+${agentId} thinking`]
  const thread = await jordan.post(`${agent.mention} marker-1`)
  await agent.entered(1)
  await agent.working('busy')

  const shown = await showsAt(jordan.client, thread, thinking)
  const stillShown = await statusesOf(jordan.client, thread)
  await jordan.client.request('cmod/Board.reply', [agent.session, thread, { text: 'on it' }])
  await showsAt(jordan.client, thread, [])

  expect([shown < 1_000, stillShown]).toEqual([true, thinking])
})

test.concurrent("a thread keeps showing the agent through its eyes reaction and a turn that ends while other mail waits for it, until it answers", async () => {
  const home = await homeWith(1)
  await serve(home)
  const agent = agentSession(home, 0)
  await agent.start(async (text, say) => (text.includes('marker-1') ? say() : never(text, say)))
  const jordan = person(home)
  const { agent: agentId } = (await jordan.client.request('cmod/Sessions.session', [agent.session])) as { readonly agent: string }
  const thinking = [`person+${agentId} thinking`]
  const thread = await jordan.post(`${agent.mention} marker-1`)
  await agent.entered(1)
  await agent.working('busy')
  await showsAt(jordan.client, thread, thinking)
  await jordan.post(`${agent.mention} marker-2`)

  await jordan.client.request('cmod/Board.react', [agent.session, thread, 'eyes'])
  const afterEyes = await statusesOf(jordan.client, thread)
  await agent.working('idle')
  const afterTurn = await statusesOf(jordan.client, thread)
  await jordan.client.request('cmod/Board.reply', [agent.session, thread, { text: 'on it' }])
  await showsAt(jordan.client, thread, [])

  expect([afterEyes, afterTurn]).toEqual([thinking, thinking])
})

test.concurrent('a message stored twice under one key, as a second send from another computer is, enters once', async () => {
  const home = await homeWith(1)
  await serve(home)
  const agent = agentSession(home, 0)
  await agent.start()
  const { client } = person(home)
  const send = () => client.request('cmod/Sessions.send', [agent.session, { type: 'prompt', text: 'marker-1', key: 'mac/7' }, { project: project(home), as: { account: 'app+probe' } }]) as Promise<{ readonly id: number }>

  const first = await send()
  await agent.entered(1)
  const second = await send()

  expect(second.id).toBe(first.id)
  expect(await takenStates(home, agent.session, 1)).toEqual(['taken'])
  expect(agent.markers()).toEqual([1])
})

test.concurrent("a person's message no session has had for an hour puts one failure in cmod's Log that names it, its writer, and its reader, once, and no thread on the Board", async () => {
  const home = await homeWith(0)
  const first = await serve(home)
  await first.kill()
  const stuck = (session: string) => {
    const mail = new Database(database(home))
    mail.query("insert into queue (session, type, text, asUser, sentAt) values (?1, 'prompt', 'Did this reach you?', 1, ?2)").run(session, new Date(Date.now() - 4_200_000).toISOString())
    mail.close()
  }
  const failures = () => logEntriesOf(existsSync(log) ? readFileSync(log, 'utf8') : undefined).filter((entry) => entry.message === 'cmod serve delivered no message for an hour')
  const log = join(home, '.local/share/cmod/data/cmod/log/cmod-serve.json')

  stuck(sessionOf(1))
  const second = await serve(home)
  await until(() => failures().length === 1)
  await second.kill()
  stuck(sessionOf(2))
  await serve(home)
  await until(() => failures().length === 2)
  const { threads } = (await person(home).client.request('cmod/Board.threads', [{ account: 'app+probe' }, {}])) as { readonly threads: readonly unknown[] }

  expect(failures().map(({ details, count }) => [details.split(' has been')[0], count])).toEqual([
    [`Message 2 from you to session ${sessionOf(2)}`, 1],
    [`Message 1 from you to session ${sessionOf(1)}`, 1],
  ])
  expect(threads).toEqual([])
})

test.concurrent('500 posts to 10 agents each enter once and in order while cmod serve and sessions are killed', async () => {
  const home = await homeWith(10)
  let running = await serve(home)
  const agents = Array.from({ length: 10 }, (_, index) => agentSession(home, index))
  for (const agent of agents) await agent.start()
  let jordan = person(home)
  const threads: string[] = []
  for (const agent of agents) threads.push(await jordan.post(`${agent.mention} marker-0`))

  for (let post = 10; post < 500; post += 1) {
    const index = post % 10
    await jordan.reply(threads[index]!, `${agents[index]!.mention} marker-${Math.floor(post / 10)}`)
    if (post % 37 === 0) await agents[(post * 7) % 10]!.restart()
    if (post % 83 === 0) {
      await running.kill()
      running = await serve(home)
      jordan = person(home)
      for (const agent of agents) await agent.connect()
    }
  }
  await Promise.all(agents.map((agent) => agent.entered(50)))

  const expected = Array.from({ length: 50 }, (_, marker) => marker)
  expect(agents.map((agent) => agent.markers())).toEqual(agents.map(() => expected))
}, 600_000)

test.concurrent('a session with no conversation yet answers with the agent it registered as and its roles', async () => {
  const home = await homeWith(0)
  await writeFiles(home, {
    'work/app/.agents/roles/builder.md': '---\ndescription: Builds\n---\nBuild it.\n',
    'work/app/.agents/agents/maker.md': '---\ndescription: Makes\nroles: [builder]\n---\nMake it.\n',
  })
  await serve(home)
  const session = sessionOf(0)
  await connected(home, async () => null).request('$/registerSession', { session, project: project(home), cwd: project(home), agentType: 'maker' })

  const found = (await person(home).client.request('cmod/Sessions.session', [session])) as { readonly agentType?: string; readonly roles?: readonly { readonly name: string }[] }

  expect([found.agentType, found.roles?.map((role) => role.name)]).toEqual(['maker', ['builder']])
})

test.concurrent('a post that entered keeps when cmod serve asked its session and each stretch the session answered, after cmod serve restarts', async () => {
  const home = await homeWith(1)
  const first = await serve(home)
  const session = sessionOf(0)
  const times = { heardAt: '2026-12-11T10:00:00.050Z', beforeMail: [{ mod: 'totalrecall', ms: 40 }], turnAt: '2026-12-11T10:00:00.090Z' }
  const asked = connected(home, async (method, params) => (method === '$/act' && (params as { readonly action: string }).action === 'askMail' ? { sent: true, times } : null))
  await asked.request('$/registerSession', { session, project: project(home), cwd: project(home), acceptsMail: true, asksMail: true })
  await person(home).post(`@[person+${session}] marker-1`)
  await takenStates(home, session, 1)
  await first.kill()
  await serve(home)

  const [kept] = (await person(home).client.request('cmod/Sessions.read', [session, 'mail', {}])) as readonly Mail[]

  expect([kept?.heardAt, kept?.beforeMail, kept?.turnAt]).toEqual([times.heardAt, times.beforeMail, times.turnAt])
  expect(Date.parse(kept?.askedAt ?? '')).toBeGreaterThanOrEqual(Date.parse(kept?.sentAt ?? ''))
})
