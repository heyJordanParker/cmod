import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { readFile, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { ifMissing } from '../src/files.js'
import { cmodWith, fakeOnly, fakeSession, serveChanges, spawned, spawningTestLimitMs, startCmodWith, temporaryHome, writeFiles } from './cmod.js'
import { closeClients, connected } from './serving.js'

const someApp = { account: 'app+probe' }

setDefaultTimeout(spawningTestLimitMs)

afterAll(closeClients)

const asked = { text: 'Allow external CLAUDE.md file imports?', choices: [{ label: 'Yes, allow', keys: '1\r' }, { label: 'No, disable', keys: '2\r' }], decline: '\u001b' }

const labels = asked.choices.map(({ label }) => label)

const stoppedAt = (session: string) => `It is stopped at a question, and goes on once that is answered:\n\n${asked.text}\n1. Yes, allow\n2. No, disable\n\nAnswer with cmod sessions answer ${session} <number>, or with your own words, which decline it.`

const answered = (result: unknown) => `${JSON.stringify({ jsonrpc: '2.0', id: 1, result })}\n`

const terminalOf = (pid: number) => ({ 'work/.keep': '', 'hc-screen': answered({ text: JSON.stringify(asked) }), 'hc-terminals.json': answered({ terminals: [{ address: 't9', pid }] }) })

async function typedIn(home: string) {
  const lines = await readFile(join(home, 'hc-keys'), 'utf8').catch(ifMissing(''))
  return lines.split('\n').filter(Boolean).map((line) => {
    const { terminal, keys } = (JSON.parse(line) as { readonly params: { readonly terminal: string; readonly keys: readonly string[] } }).params
    return [terminal, keys]
  })
}

const exitingAfterSigterm = ['sh', '-c', "trap 'sleep 1; kill $!; exit' TERM; sleep 60 & echo listens; wait"]

async function served(command = ['sleep', '60']) {
  const running = spawned(command)
  const home = await temporaryHome()
  await writeFiles(home, terminalOf(running.pid))
  const serving = startCmodWith(home, fakeOnly, 'serve')
  await serving.waitForOutput('unix:')
  const stop = () => {
    running.kill()
    serving.child.kill()
  }
  const typed = () => typedIn(home)
  return { home, cwd: join(home, 'work'), running, pid: running.pid, typed, stop, ...serveChanges(home) }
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

  const refused = await request('cmod/Sessions.answer', ['worker', { question: 'Delete every file?', choice: 0 }, { as: someApp }]).then(() => 'pressed', (error: Error) => error.message)
  await request('cmod/Sessions.answer', ['worker', { question: asked.text, choice: 1 }, { as: someApp }])
  const keys = await typed()
  stop()

  expect(refused).toContain('another question')
  expect(keys).toEqual([['t9', ['2', 'enter']]])
})

test.concurrent('answer in words declines the question, and the session gets the words as a message once', async () => {
  const { request, typed, stop } = await waitingSession()

  await request('cmod/Sessions.answer', ['worker', { question: asked.text, text: 'Not from that folder.' }, { as: someApp }])
  const [keys, mail] = [await typed(), await mailOf(request, 'worker')]
  stop()

  expect(keys).toEqual([['t9', ['esc']]])
  expect(mail).toEqual(['Not from that folder.'])
})

test.concurrent('end stops a session at a question at once, and a message another session handed on to it goes back to that session', async () => {
  const { home, cwd, running, pid, request, listen, stop } = await served(exitingAfterSigterm)
  await running.stdout.getReader().read()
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
  await request('cmod/Sessions.send', ['lead', { type: 'prompt', text: 'Check the logs' }, { as: someApp }])
  while (!((await request('cmod/Sessions.read', ['worker', 'mail'])) as readonly { readonly state: string }[]).some(({ state }) => state === 'held')) await handed()
  const taken = await listen('cmod/Sessions', { session: 'lead', part: 'mail' })

  const askedAt = Date.now()
  const ended = await request('cmod/Sessions.end', ['worker', null, { as: someApp }])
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

  await request('cmod/Sessions.start', [{ as: someApp, id: child, cwd, harness: 'fake', parent: 'planner', title: 'Check' }])
  while (((await status()) as { readonly status?: { readonly process?: { readonly status?: string } } }).status?.process?.status !== 'waiting');
  const session = await request('cmod/Sessions.session', [child])
  await told()
  const mail = await mailOf(request, 'planner')
  await request('cmod/Sessions.answer', [child, { question: asked.text, choice: 0 }, { as: someApp }])
  const keys = await typed()
  stop()

  expect(session).toMatchObject({ process: { status: 'waiting' }, waitingFor: { dialog: 'a question at its start', question: asked.text, choices: labels } })
  expect(mail).toEqual([`Task ${child} (Check) [waiting]:\n${stoppedAt(child)}`])
  expect(keys).toEqual([['t9', ['1', 'enter']]])
})

test.concurrent('a session that asks before its first turn, answered in words, has the question declined and gets the words', async () => {
  const { cwd, request, listen, typed, stop } = await served()
  const child = '22222222-2222-4222-8222-222222222222'
  const status = await listen('cmod/Sessions', { session: child, part: 'status' })

  await request('cmod/Sessions.start', [{ as: someApp, id: child, cwd, harness: 'fake', title: 'Check' }])
  while (((await status()) as { readonly status?: { readonly process?: { readonly status?: string } } }).status?.process?.status !== 'waiting');
  await request('cmod/Sessions.answer', [child, { question: asked.text, text: 'Not from that folder.' }, { as: someApp }])
  const [keys, mail] = [await typed(), await mailOf(request, child)]
  stop()

  expect(keys).toEqual([['t9', ['esc']]])
  expect(mail).toEqual(['Not from that folder.'])
})

test.concurrent('cmod sessions answer with a number presses that choice once, and prints the question it answered', async () => {
  const { home, typed, stop } = await waitingSession()

  const answered = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'answer', 'worker', '1')
  const keys = await typed()
  stop()

  expect(answered).toEqual({ exitCode: 0, stdout: `Answered session worker:\n${asked.text}\nChose 1. Yes, allow\n`, stderr: '' })
  expect(keys).toEqual([['t9', ['1', 'enter']]])
})

test.concurrent('cmod sessions answer with words declines the question, and the session gets the words once, from the agent that wrote them', async () => {
  const { home, request, typed, stop } = await waitingSession()
  await fakeSession(home, 'lead', { status: 'ready', title: 'Lead' })

  const answered = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'lead' }, 'sessions', 'answer', 'worker', 'Not from that folder.')
  const [keys, mail] = [await typed(), (await request('cmod/Sessions.read', ['worker', 'mail'])) as readonly { readonly text: string; readonly from?: string }[]]
  stop()

  expect(answered).toEqual({ exitCode: 0, stdout: `Answered session worker:\n${asked.text}\nDeclined it with: Not from that folder.\n`, stderr: '' })
  expect(keys).toEqual([['t9', ['esc']]])
  expect(mail.map(({ text, from }) => [from, text])).toEqual([['lead', 'Not from that folder.']])
})

test.concurrent('cmod sessions answer presses no key for a session whose screen shows no question', async () => {
  const { home, cwd, pid, listen, typed, stop } = await served()
  const listed = await listen('cmod/Sessions', { session: 'worker', part: 'running' })
  await fakeSession(home, 'worker', { status: 'running', pid, cwd })
  await listed()

  const answered = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'answer', 'worker', '1')
  const keys = await typed()
  stop()

  expect([answered.exitCode, answered.stderr]).toEqual([1, 'cmod sessions: Session worker shows no question, so cmod pressed no key.\n'])
  expect(keys).toEqual([])
})

test.concurrent('cmod sessions answer presses no key for a number the question does not show', async () => {
  const { home, typed, stop } = await waitingSession()

  const answered = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'answer', 'worker', '3')
  const keys = await typed()
  stop()

  expect([answered.exitCode, answered.stderr]).toEqual([1, 'cmod sessions: The question of session worker has the choices 1 to 2, so cmod pressed no key.\n'])
  expect(keys).toEqual([])
})

test.concurrent('a question a session has stood at for two minutes puts no thread on the Board', async () => {
  const running = spawned(['sleep', '60'])
  const home = await temporaryHome()
  await writeFiles(home, terminalOf(running.pid))
  await fakeSession(home, 'worker', { status: 'waiting', waitingFor: 'permission prompt', pid: running.pid, cwd: join(home, 'work') })
  const since = new Date(Date.now() - 120_000)
  await utimes(join(home, '.local/share/cmod/harness-fake/worker.json'), since, since)
  const serving = startCmodWith(home, fakeOnly, 'serve')
  await serving.waitForOutput('unix:')
  const { request } = serveChanges(home)

  await request('cmod/Sessions.answer', ['worker', { question: asked.text, choice: 0 }, { as: someApp }])
  const { threads } = (await request('cmod/Board.threads', [someApp, {}])) as { readonly threads: readonly unknown[] }
  running.kill()
  serving.child.kill()

  expect(threads).toEqual([])
})
