import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ifMissing } from '../src/files.js'
import { fakeOnly, fakeSession, serveChanges, spawned, spawningTestLimitMs, startCmodWith, temporaryHome, writeFiles } from './cmod.js'
import { closeClients, connected } from './serving.js'

setDefaultTimeout(spawningTestLimitMs)

afterAll(closeClients)

const asked = { text: 'Allow external CLAUDE.md file imports?', choices: [{ label: 'Yes, allow', keys: '1\r' }, { label: 'No, disable', keys: '2\r' }], decline: '\u001b' }

const labels = asked.choices.map(({ label }) => label)

const answered = (result: unknown) => `${JSON.stringify({ jsonrpc: '2.0', id: 1, result })}\n`

async function served() {
  const running = spawned(['sleep', '60'])
  const home = await temporaryHome()
  await writeFiles(home, {
    'work/.keep': '',
    'hc-screen': answered({ text: JSON.stringify(asked) }),
    'hc-terminals.json': answered({ terminals: [{ address: 't9', pid: running.pid }] }),
  })
  const serving = startCmodWith(home, fakeOnly, 'serve')
  await serving.waitForOutput('unix:')
  const stop = () => {
    running.kill()
    serving.child.kill()
  }
  const typed = async () => {
    const lines = await readFile(join(home, 'hc-keys'), 'utf8').catch(ifMissing(''))
    return lines.split('\n').filter(Boolean).map((line) => {
      const { terminal, keys } = (JSON.parse(line) as { readonly params: { readonly terminal: string; readonly keys: readonly string[] } }).params
      return [terminal, keys]
    })
  }
  return { home, cwd: join(home, 'work'), pid: running.pid, typed, stop, ...serveChanges(home) }
}

async function waitingSession() {
  const serving = await served()
  const status = await serving.listen('cmod/Sessions', { session: 'worker', part: 'running' })
  await fakeSession(serving.home, 'worker', { status: 'waiting', waitingFor: 'permission prompt', pid: serving.pid, cwd: serving.cwd })
  await status()
  return serving
}

const mailOf = async (request: (method: string, params: unknown) => Promise<unknown>, session: string) => ((await request('cmod/Sessions.read', [session, 'mail'])) as readonly { readonly text: string }[]).map(({ text }) => text)

test.concurrent('a session that waits at a dialog reads with the question and the choices on its screen', async () => {
  const { request, stop } = await waitingSession()

  const session = await request('cmod/Sessions.session', ['worker'])
  stop()

  expect(session).toMatchObject({ process: { status: 'waiting' }, waitingFor: { dialog: 'permission prompt', question: asked.text, choices: labels } })
})

test.concurrent('answer presses the keys of the choice it names, and presses none for a question the screen no longer shows', async () => {
  const { request, typed, stop } = await waitingSession()

  const refused = await request('cmod/Sessions.answer', ['worker', { question: 'Delete every file?', choice: 0 }]).then(() => 'pressed', (error: Error) => error.message)
  await request('cmod/Sessions.answer', ['worker', { question: asked.text, choice: 1 }])
  const keys = await typed()
  stop()

  expect(refused).toContain('another question')
  expect(keys).toEqual([['t9', ['2', 'enter']]])
})

test.concurrent('answer in words declines the question, and the session gets the words as a message once', async () => {
  const { request, typed, stop } = await waitingSession()

  await request('cmod/Sessions.answer', ['worker', { question: asked.text, text: 'Not from that folder.' }])
  const [keys, mail] = [await typed(), await mailOf(request, 'worker')]
  stop()

  expect(keys).toEqual([['t9', ['esc']]])
  expect(mail).toEqual(['Not from that folder.'])
})

test.concurrent('end stops a session at a question at once, and a message another session handed on to it goes back to that session', async () => {
  const { home, cwd, pid, request, listen, stop } = await served()
  const plugin = async (session: string, settings: object, act: (action: string, input: unknown) => unknown) => {
    const client = connected(home, async (method, params) => (method === '$/act' ? act((params as { readonly action: string }).action, (params as { readonly input: unknown }).input) : null))
    await client.request('$/registerSession', { session, project: home, cwd, acceptsMail: true, ...settings })
    return client
  }
  const stillHeld = (input: unknown) => Object.fromEntries((input as { readonly mails: readonly { readonly id: number }[] }).mails.map(({ id }) => [id, 'held']))
  await fakeSession(home, 'worker', { status: 'waiting', waitingFor: 'permission prompt', pid, cwd })
  const worker = await plugin('worker', { tellsTook: true, tellsHeld: true }, (action, input) => (action === 'end' ? { ends: 'afterTurn' } : action === 'askHeld' ? stillHeld(input) : null))
  await worker.request('$/status', { session: 'worker', status: 'waiting' })
  await plugin('lead', { asksMail: true }, (action) => (action === 'askMail' ? { session: 'worker' } : null))
  const handed = await listen('cmod/Sessions', { session: 'worker', part: 'mail' })
  await request('cmod/Sessions.send', ['lead', { type: 'prompt', text: 'Check the logs' }])
  while (!((await request('cmod/Sessions.read', ['worker', 'mail'])) as readonly { readonly state: string }[]).some(({ state }) => state === 'held')) await handed()
  const taken = await listen('cmod/Sessions', { session: 'lead', part: 'mail' })

  const askedAt = Date.now()
  const ended = await request('cmod/Sessions.end', ['worker', null])
  const tookMs = Date.now() - askedAt
  let leads = (await request('cmod/Sessions.read', ['lead', 'mail'])) as readonly { readonly state: string }[]
  while (leads[0]?.state !== 'taken') {
    await taken()
    leads = (await request('cmod/Sessions.read', ['lead', 'mail'])) as readonly { readonly state: string }[]
  }
  stop()

  expect(ended).toMatchObject({ ends: 'now', isRunning: false })
  expect(tookMs).toBeLessThan(5000)
  expect(leads).toEqual([expect.objectContaining({ session: 'lead', via: ['lead', 'worker'], text: 'Check the logs' })])
})

test.concurrent('a session that asks before its first turn waits at its question, and the session that started it hears it once', async () => {
  const { cwd, request, listen, typed, stop } = await served()
  const child = '11111111-1111-4111-8111-111111111111'
  const status = await listen('cmod/Sessions', { session: child, part: 'status' })
  const told = await listen('cmod/Sessions', { session: 'planner', part: 'mail' })

  await request('cmod/Sessions.start', [{ id: child, cwd, harness: 'fake', parent: 'planner', title: 'Check' }])
  while (((await status()) as { readonly status?: { readonly process?: { readonly status?: string } } }).status?.process?.status !== 'waiting');
  const session = await request('cmod/Sessions.session', [child])
  await told()
  const mail = await mailOf(request, 'planner')
  await request('cmod/Sessions.answer', [child, { question: asked.text, choice: 0 }])
  const keys = await typed()
  stop()

  expect(session).toMatchObject({ process: { status: 'waiting' }, waitingFor: { dialog: 'a question at its start', question: asked.text, choices: labels } })
  expect(mail).toEqual([expect.stringContaining(`It asks the person: ${asked.text}`)])
  expect(keys).toEqual([['t9', ['1', 'enter']]])
})

test.concurrent('a session that asks before its first turn, answered in words, has the question declined and gets the words', async () => {
  const { cwd, request, listen, typed, stop } = await served()
  const child = '22222222-2222-4222-8222-222222222222'
  const status = await listen('cmod/Sessions', { session: child, part: 'status' })

  await request('cmod/Sessions.start', [{ id: child, cwd, harness: 'fake', title: 'Check' }])
  while (((await status()) as { readonly status?: { readonly process?: { readonly status?: string } } }).status?.process?.status !== 'waiting');
  await request('cmod/Sessions.answer', [child, { question: asked.text, text: 'Not from that folder.' }])
  const [keys, mail] = [await typed(), await mailOf(request, child)]
  stop()

  expect(keys).toEqual([['t9', ['esc']]])
  expect(mail).toEqual(['Not from that folder.'])
})
