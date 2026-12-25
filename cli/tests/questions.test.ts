import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { readFile, rm, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import type { Document, RevisionsMissing } from '@cmodjs/core/src/store.js'
import { ifMissing } from '../src/files.js'
import { fakeHarness, fakeOnly, fakeSession, serveChanges, spawned, spawningTestLimitMs, startCmodWith, temporaryHome, writeFiles } from './cmod.js'
import { closeClients, connected, transcript } from './serving.js'
import { deviceHome } from './interfaces-kit.js'

setDefaultTimeout(spawningTestLimitMs)

afterAll(closeClients)

const asked = { text: 'Allow external CLAUDE.md file imports?', choices: [{ label: 'Yes, allow', keys: '1\r' }, { label: 'No, disable', keys: '2\r' }], decline: '\u001b' }

const labels = asked.choices.map(({ label }) => label)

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

async function served(command = ['sleep', '60'], adapters: typeof fakeOnly = fakeOnly) {
  const running = spawned(command)
  const home = await temporaryHome()
  await writeFiles(home, terminalOf(running.pid))
  let serving = startCmodWith(home, adapters, 'serve')
  await serving.waitForOutput('unix:')
  const restart = async (meanwhile: () => Promise<unknown>) => {
    serving.child.kill()
    await serving.child.exited
    await meanwhile()
    serving = startCmodWith(home, adapters, 'serve')
    await serving.waitForOutput('unix:')
    return serveChanges(home)
  }
  const stop = () => {
    running.kill()
    serving.child.kill()
  }
  const typed = () => typedIn(home)
  return { home, cwd: join(home, 'work'), running, pid: running.pid, typed, stop, restart, ...serveChanges(home) }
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

type Posted = { readonly id: string; readonly text: string; readonly author: { readonly name: string }; readonly task?: { readonly state: string; readonly result?: string } }

type Thread = { readonly message: Posted; readonly replies: readonly Posted[] }

async function onBoard<Value>({ listen, request }: ReturnType<typeof serveChanges>, method: string, params: unknown, isThere: (value: Value) => boolean): Promise<Value> {
  const changed = await listen('cmod/Board')
  for (;;) {
    const value = (await request(method, params)) as Value
    if (isThere(value)) return value
    await changed()
  }
}

const questionThreads = async (board: ReturnType<typeof serveChanges>) => (await onBoard<{ readonly threads: readonly { readonly message: Posted }[] }>(board, 'cmod/Board.threads', [null, { channel: 'questions' }], ({ threads }) => threads.length > 0)).threads.map(({ message }) => message)

const threadThat = (board: ReturnType<typeof serveChanges>, id: string, isThere: (thread: Thread) => boolean) => onBoard(board, 'cmod/Board.thread', [null, id], isThere)

const isCompleted = ({ message }: Thread) => message.task?.state === 'completed'

async function waited(home: string, native: string, seconds: number, fields: Readonly<Record<string, unknown>>) {
  await fakeSession(home, native, { status: 'waiting', waitingFor: 'permission prompt', ...fields })
  const since = new Date(Date.now() - seconds * 1000)
  await utimes(join(home, `.local/share/cmod/harness-fake/${native}.json`), since, since)
}

async function askedQuestion(adapters: typeof fakeOnly = fakeOnly) {
  const serving = await served(['sleep', '60'], adapters)
  const { home, cwd, pid, request } = serving
  const { task } = (await request('cmod/Board.tasksCreate', [null, 'cmod', 'Build the invoices'])) as { readonly task: Posted }
  await request('cmod/Board.tasksClaim', ['worker', task.id])
  const fields = { pid, cwd, title: 'Dent', startedAt: '2026-12-24T10:00:00.000Z' }
  const board = await serving.restart(async () => {
    await waited(home, 'young', 30, { pid, cwd, title: 'Young', startedAt: '2026-12-24T09:00:00.000Z' })
    await waited(home, 'worker', 120, fields)
  })
  const threads = await questionThreads(board)
  const [thread] = threads as [Posted]
  return { ...serving, board, fields, claimed: task.id, threads, thread }
}

test.concurrent('a question a session has stood at for a minute is asked once on the Board, and a reply with a choice answers it after cmod serve restarted', async () => {
  const { restart, typed, stop, claimed, threads, thread } = await askedQuestion()

  const board = await restart(async () => undefined)
  await board.request('cmod/Board.reply', [null, thread.id, '2'])
  const closed = await threadThat(board, thread.id, isCompleted)
  const all = await questionThreads(board)
  const [keys, mail] = [await typed(), await mailOf(board.request, 'worker')]
  stop()

  expect(threads).toHaveLength(1)
  expect(thread.text).toBe(`Claude Code asks before Dent can go on  #question @[person]\n\nDent's work on @${claimed} stands still until you answer.\n\n\`\`\`\`\n${asked.text}\n\`\`\`\`\n\n**Replies**\n1. **"Yes, allow"**\n2. **"No, disable"**`)
  expect(keys).toEqual([['t9', ['2', 'enter']]])
  expect(mail).toEqual([])
  expect(closed.replies).toHaveLength(1)
  expect(all).toHaveLength(1)
})

test.concurrent('a reply to the Board question in other words declines it, and the session gets the words once', async () => {
  const { board, typed, stop, thread } = await askedQuestion()

  await board.request('cmod/Board.reply', [null, thread.id, 'Not from that folder.'])
  await threadThat(board, thread.id, isCompleted)
  const [keys, mail] = [await typed(), await mailOf(board.request, 'worker')]
  stop()

  expect(keys).toEqual([['t9', ['esc']]])
  expect(mail).toEqual(['Not from that folder.'])
})

test.concurrent('a reply to a question the screen no longer shows presses no key, and the thread closes once the session goes on', async () => {
  const { home, restart, board, typed, stop, thread, fields } = await askedQuestion()

  await writeFiles(home, { 'hc-screen': answered({ text: JSON.stringify({ ...asked, text: 'Delete every file?' }) }) })
  await board.request('cmod/Board.reply', [null, thread.id, '1'])
  const refused = await threadThat(board, thread.id, ({ replies }) => replies.length > 1)
  const later = await restart(() => fakeSession(home, 'worker', { status: 'ready', ...fields }))
  const closed = await threadThat(later, thread.id, isCompleted)
  const keys = await typed()
  stop()

  expect(refused.replies.at(-1)?.text).toBe('This question no longer stands in the session.')
  expect(keys).toEqual([])
  expect(closed.message.task?.result).toBe('Answered in the session.')
})

test.concurrent('deleting a session that ended at its question closes the question on the Board', async () => {
  const { home, cwd, board, stop, thread } = await askedQuestion(fakeHarness)
  await writeFiles(home, { [`.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`]: transcript('worker', cwd) })
  const gone = await board.listen('cmod/Sessions', { session: 'worker', part: 'running' })

  await rm(join(home, '.local/share/cmod/harness-fake/worker.json'))
  await gone()
  await board.request('cmod/Sessions.delete', ['worker'])
  const closed = await threadThat(board, thread.id, isCompleted)
  stop()

  expect(closed.message.task?.result).toBe('The session ended with no answer.')
})

async function replicate(from: ReturnType<typeof serveChanges>, to: ReturnType<typeof serveChanges>) {
  const changes = (await from.request('cmod/Database.changes', ['board', { since: 0 }])) as readonly { readonly document: Document }[]
  const missing = (await to.request('cmod/Database.revsDiff', ['board', changes.map(({ document }) => ({ id: document.id, revisions: [document.revision] }))])) as readonly RevisionsMissing[]
  const documents = await from.request('cmod/Database.bulkGet', ['board', missing.flatMap(({ id, missing: revisions }) => revisions.map((revision) => ({ id, revision })))])
  await to.request('cmod/Database.bulkDocs', ['board', documents])
}

async function askedOnAnotherComputer() {
  const running = spawned(['sleep', '60'])
  const studio = await deviceHome('studio', '33333333-3333-3333-3333-333333333333', () => terminalOf(running.pid), fakeOnly)
  const mac = await deviceHome('mac', '11111111-1111-1111-1111-111111111111')
  let serving = studio.serving
  const restart = async (meanwhile: () => Promise<unknown>) => {
    serving.child.kill()
    await serving.child.exited
    await meanwhile()
    serving = startCmodWith(studio.home, fakeOnly, 'serve')
    await serving.waitForOutput('unix:')
    return serveChanges(studio.home)
  }
  const asking = await restart(() => waited(studio.home, 'worker', 120, { pid: running.pid, cwd: join(studio.home, 'work'), title: 'Dent' }))
  const [thread] = (await questionThreads(asking)) as [Posted]
  const elsewhere = serveChanges(mac.home)
  await replicate(asking, elsewhere)
  await elsewhere.request('cmod/Board.reply', [null, thread.id, '2'])
  const stop = () => {
    running.kill()
    serving.child.kill()
    mac.serving.child.kill()
  }
  return { home: studio.home, asking, elsewhere, thread, restart, stop, printed: () => serving.waitForOutput('asked no question on the Board') }
}

test.concurrent('a reply typed on another computer presses its choice once on the computer that asked', async () => {
  const { home, asking, elsewhere, thread, stop } = await askedOnAnotherComputer()

  await replicate(elsewhere, asking)
  await threadThat(asking, thread.id, isCompleted)
  const keys = await typedIn(home)
  stop()

  expect(keys).toEqual([['t9', ['2', 'enter']]])
})

test.concurrent('a reply cmod serve could not act on is acted on after its restart', async () => {
  const { home, asking, elsewhere, thread, restart, stop, printed } = await askedOnAnotherComputer()

  await writeFiles(home, { 'hc-screen': `${JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'the terminal is busy' } })}\n` })
  await replicate(elsewhere, asking)
  await printed()
  const later = await restart(() => writeFiles(home, { 'hc-screen': answered({ text: JSON.stringify(asked) }) }))
  await threadThat(later, thread.id, isCompleted)
  const keys = await typedIn(home)
  stop()

  expect(keys).toEqual([['t9', ['2', 'enter']]])
})
