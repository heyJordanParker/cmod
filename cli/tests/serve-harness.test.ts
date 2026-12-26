import { Database } from 'bun:sqlite'
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { appendFile, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../src/database.js'
import { claudeCodeHarness, sessionMetadataOf, settingsRow } from '@cmodjs/core/src/records.js'
import { agentIdOfName } from '@cmodjs/core/src/ids.js'
import { bunClock, bunFetch } from '@cmodjs/core/src/runtime/bun.js'
import { addressCall, connectRpc } from '@cmodjs/core/src/runtime/rpc.js'
import { capture } from '../src/process.js'
import { cmodInTerminal, cmod, cmodWith, environment, fakeHarness, fakeSession, serveChanges, spawned, spawningTestLimitMs, startCmod, startCmodWith, temporaryHome, until, writeFiles } from './cmod.js'
import { clients, closeClients, connected, coreSource, project, projectFolder, servedFiles, servedHome, transcript, woken } from './serving.js'

const someApp = { account: 'app+probe' }

setDefaultTimeout(spawningTestLimitMs)

afterAll(closeClients)

test.concurrent('a failure cmod serve reports reaches the Log from its own file, counted on each repeat, and still reaches standard error', async () => {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { '.local/share/cmod/visited.json': '{ not json' })
  const { client, stopped } = await servedHome({}, home)

  await client.request('cmod/Sessions.sessions', [{ project: project(home), everyProject: true }])
  const { stderr } = await stopped()
  const logged = JSON.parse((await cmod(home, 'log', '--json')).stdout) as readonly { readonly mod: string; readonly level: string; readonly message: string; readonly count: number }[]
  const file = JSON.parse(readFileSync(join(home, '.local/share/cmod/data/cmod/log/cmod-serve.json'), 'utf8')) as readonly unknown[]

  expect(stderr).toContain('cmod serve: starts with no visits')
  expect(logged).toEqual([expect.objectContaining({ mod: 'cmod', level: 'error', message: expect.stringContaining('cmod serve starts with no visits'), count: 1 })])
  expect(file).toEqual(logged)
})

type Logged = { readonly mod: string; readonly id: string; readonly level: string; readonly message: string; readonly at: string; readonly firstAt?: string; readonly count?: number; readonly session?: string; readonly versions?: { readonly program?: string }; readonly contact?: unknown }

const logAdd = (override: object = {}) => ({ mod: 'cmod-herdr-ui', id: 'open:s1', level: 'error', message: 'Herdr could not open a session', details: 'ENOENT: no such session', at: '2026-12-23T10:00:00.000Z', ...override })

const loggedOf = async (home: string, ...args: string[]) => JSON.parse((await cmod(home, 'log', ...args, '--json')).stdout) as Logged[]

test.concurrent("a program adds a failure to the Log over cmod serve, and cmod log prints its message, details, and versions, and --json holds its session and contact", async () => {
  const { home, client, stopped } = await servedHome()

  await client.request('cmod/Log.add', [logAdd({ version: '0.4.1', session: '6b0c2a0e-3f43-4d6c-9a43-3a1f5d2f1111', contact: { kind: 'github', repository: 'heyJordanParker/cmod-herdr-ui' } })])
  await stopped()
  const printed = (await cmod(home, 'log', 'cmod-herdr-ui')).stdout

  expect(printed).toContain('Herdr could not open a session')
  expect(printed).toContain('ENOENT: no such session')
  expect(printed).toContain('cmod program 0.4.1')
  expect(printed).not.toContain('Claude Code')
  expect(await loggedOf(home, 'cmod-herdr-ui')).toEqual([expect.objectContaining({ mod: 'cmod-herdr-ui', level: 'error', session: '6b0c2a0e-3f43-4d6c-9a43-3a1f5d2f1111', count: 1, contact: { kind: 'github', repository: 'heyJordanParker/cmod-herdr-ui' }, versions: expect.objectContaining({ program: '0.4.1' }) })])
})

test.concurrent('a program adds the same failure at two times, and the Log counts 2, and an add of either time again counts nothing', async () => {
  const { home, client, stopped } = await servedHome()

  for (const at of ['2026-12-23T10:00:00.000Z', '2026-12-23T11:00:00.000Z', '2026-12-23T10:00:00.000Z', '2026-12-23T11:00:00.000Z']) await client.request('cmod/Log.add', [logAdd({ at })])
  const counted = await Promise.resolve(cmod(home, 'log', '--json')).then(({ stdout }) => JSON.parse(stdout) as Logged[])
  await client.request('cmod/Log.add', [logAdd({ at: '2026-12-23T09:00:00.000Z' })])
  await stopped()

  expect(counted).toEqual([expect.objectContaining({ count: 2, firstAt: '2026-12-23T10:00:00.000Z', at: '2026-12-23T11:00:00.000Z' })])
  expect(await loggedOf(home)).toEqual([expect.objectContaining({ count: 3, firstAt: '2026-12-23T09:00:00.000Z', at: '2026-12-23T11:00:00.000Z' })])
})

test.concurrent('a program adds a failure after cmod serve started again, and the entry says when the failure happened', async () => {
  const first = await servedHome()
  await first.stopped()
  const { client, stopped } = await servedHome({}, first.home)

  await client.request('cmod/Log.add', [logAdd({ at: new Date(Date.now() - 3_600_000).toISOString() })])
  await stopped()

  const [entry] = await loggedOf(first.home)

  expect(Date.now() - Date.parse(entry?.at ?? '')).toBeGreaterThan(3_500_000)
})

test.concurrent('two failures a program adds at the same moment are both in the Log', async () => {
  const { home, client, stopped } = await servedHome()

  await Promise.all([client.request('cmod/Log.add', [logAdd({ id: 'open:s1' })]), client.request('cmod/Log.add', [logAdd({ id: 'open:s2', message: 'Herdr could not open another session' })])])
  await stopped()

  expect((await loggedOf(home, 'cmod-herdr-ui')).map((entry) => entry.id).toSorted()).toEqual(['open:s1', 'open:s2'])
})

test.concurrent('cmod serve refuses an add with a level that is neither error nor warning, with no mod, or with no time, and says what is missing', async () => {
  const { client, stopped } = await servedHome()

  const refused = await Promise.all([logAdd({ level: 'info' }), logAdd({ mod: undefined }), logAdd({ at: undefined })].map((entry) => client.request('cmod/Log.add', [entry]).catch((error: unknown) => (error as Error).message)))
  await stopped()

  expect(refused).toEqual([expect.stringContaining('Its level is neither'), expect.stringContaining('It got no mod'), expect.stringContaining('It got no at')])
})

test.concurrent("on a real cmod serve, cmod board tasks block <thread> --by an agent's short id waits for it, and its next post in the thread makes the thread ready", async () => {
  const { home, client, stopped } = await servedHome()
  const agent = 'ag_testagentone'
  await client.request('cmod/Board.post', [agent, 'work', 'hello'])
  const { task } = await client.request<{ task: { id: string } }>('cmod/Board.tasksCreate', [{ account: 'person', by: 'press' }, 'work', { text: 'wait for the review' }])

  const blocked = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'board', 'tasks', 'block', task.id, '--by', 'ag_testa')
  const waiting = await client.request<{ message: { labels: Record<string, string> } }>('cmod/Board.thread', [someApp, task.id])
  await client.request('cmod/Board.reply', [agent, task.id, 'it holds'])
  const ready = await client.request<{ message: { labels: Record<string, string> } }>('cmod/Board.thread', [someApp, task.id])
  const refused = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'board', 'tasks', 'block', task.id, '--by', 'nobody-has-this-name')
  await stopped()

  expect([blocked.exitCode, waiting.message.labels['board.task'], ready.message.labels['board.task'], refused.exitCode]).toEqual([0, 'waiting', 'ready', 1])
  expect(refused.stderr).toContain('no agent of that id, short id, or name has posted on the Board')
})

test.concurrent('cmod serve sets aside a Log file a cut write left unreadable at its start, and leaves one still being written, so the Log reads every other file with no skip', async () => {
  const home = await servedFiles(await temporaryHome())
  const log = join(home, '.local/share/cmod/data/cmod/log')
  const failure = { mod: 'demo', id: 'timer', message: 'The every 1000 ms timer failed', details: 'demo 1.0.0', at: '2026-10-25T08:00:00.000Z' }
  const cut = `${JSON.stringify([failure], null, 2)}\n    "count": 4\n  }\n]\n`
  await writeFiles(home, { '.local/share/cmod/data/cmod/log/cut-session.json': cut, '.local/share/cmod/data/cmod/log/writing-session.json': '[\n  {', '.local/share/cmod/data/cmod/log/whole-session.json': JSON.stringify([failure]) })
  const hourAgo = new Date(Date.now() - 3_600_000)
  await utimes(join(log, 'cut-session.json'), hourAgo, hourAgo)
  const { stopped } = await servedHome({}, home)

  await stopped()
  const { stdout, stderr } = await cmod(home, 'log', '--json')

  expect(stderr).toBe('')
  expect((JSON.parse(stdout) as readonly { readonly message: string }[]).map((entry) => entry.message)).toEqual(expect.arrayContaining(['The every 1000 ms timer failed', expect.stringContaining('set aside the unreadable Log file cut-session.json')]))
  expect([readFileSync(join(log, 'cut-session.json~'), 'utf8'), readFileSync(join(log, 'writing-session.json'), 'utf8')]).toEqual([cut, '[\n  {'])
})

test.concurrent("a session's record in the sessions database keeps the agent an update chose, which its list answers", async () => {
  const { client, act, stopped } = await servedHome()

  await act('update', 'older', { agentType: 'reviewer' })
  const record = await client.request<{ readonly body: unknown } | null>('cmod/Database.get', ['sessions', 'older'])
  const listed = await client.request<{ readonly agentType?: string }>('cmod/Sessions.session', ['older'])
  await stopped()

  expect([record?.body, listed.agentType]).toMatchObject([{ agentType: 'reviewer' }, 'reviewer'])
})

test.concurrent('two messages sent long ago still wait in the mail after a cmod serve start, and nothing reaches the Log', async () => {
  const first = await servedHome()
  await first.act('send', 'older', { type: 'prompt', text: 'Go on' })
  await first.act('send', 'older', { type: 'prompt', text: 'Stop there' })
  await first.stopped()
  const mail = new Database(join(first.home, '.local/share/cmod/mail.sqlite'))
  mail.run("update queue set sentAt = '2026-01-01T00:00:00.000Z'")
  mail.close()

  const { client, stopped } = await servedHome({}, first.home)
  const states = await client.request<readonly { readonly id: number; readonly failure?: string }[]>('cmod/Sessions.read', ['older', 'mail', {}])
  await stopped()
  const logged = JSON.parse((await cmod(first.home, 'log', '--json')).stdout) as readonly { readonly level: string; readonly details: string; readonly count: number }[]

  expect(states.map((each) => [each.id, each.failure === undefined ? 'queued' : 'failed'])).toEqual([[1, 'queued'], [2, 'queued']])
  expect(logged.filter((each) => each.details.includes('Mail '))).toEqual([])
})

test.concurrent('cmod serve keeps the replies cmod web serve before 7.0.0 marked read as the visits of their sessions', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { '.local/share/cmod/web-read.json': JSON.stringify({ s1: '2026-11-18T09:00:00.000Z' }) })
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')
  serving.child.kill()

  expect(JSON.parse(readFileSync(join(home, '.local/share/cmod/visited.json'), 'utf8'))).toEqual({ s1: '2026-11-18T09:00:00.000Z' })
  expect(existsSync(join(home, '.local/share/cmod/web-read.json'))).toBe(false)
})

test.concurrent('ending a session whose program still waits on a startup dialog ends that program', async () => {
  const { home, client, act, stop } = await servedHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo "$line" >> "$HOME/hc-asked"; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const id = '7d8e9f00-0000-4000-8000-000000000010'
  await client.request('cmod/Sessions.start', [{ as: someApp, id, cwd: project(home) }])

  const ended = await act('end', id)
  stop()

  expect(ended).toMatchObject({ ends: 'now' })
  expect(readFileSync(join(home, 'hc-asked'), 'utf8').split('\n').filter((line) => line.includes('terminal.kill'))).toEqual([expect.stringContaining('"terminal":"t9"')])
})

test.concurrent('openDirect with an agent type starts it with no prompt, names it after the type, and answers the direct message of its agent, a post there reaches its session, and a single-instance type answers the agent of its name', async () => {
  const { home, client, stop } = await servedHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
    'work/app/.git/HEAD': 'ref: refs/heads/main\n',
    'work/app/.agents/agents/planner.md': '---\ndescription: Plans\n---\nPlan it.\n',
    'work/app/.agents/agents/watcher.md': '---\ndescription: Watches\nsingleInstance: true\n---\nWatch it.\n',
  })

  const planner = await client.request<{ readonly path: string }>('cmod/Board.openDirect', [{ account: 'person', by: 'press' }, { agentType: 'planner', cwd: project(home) }])
  const watcher = await client.request<{ readonly path: string }>('cmod/Board.openDirect', [{ account: 'person', by: 'press' }, { agentType: 'watcher', cwd: project(home) }])
  const again = await client.request<{ readonly path: string }>('cmod/Board.openDirect', [{ account: 'person', by: 'press' }, { agentType: 'watcher', cwd: project(home) }])
  const listed = await client.request<{ readonly channels: readonly { readonly path: string }[] }>('cmod/Board.channels', [{ account: 'person', by: 'press' }])
  const changed = await serveChanges(home).listen('cmod/Sessions', { part: 'mail' })
  await cmodInTerminal(home, 'board', 'post', planner.path, 'start with the plan')
  const readMail = async () => JSON.parse((await cmodWith(home, {}, 'sessions', 'read', 'mail', planner.path.slice('dm/'.length), '--json')).stdout) as readonly unknown[]
  let mail = await readMail()
  while (mail.length === 0) {
    await changed()
    mail = await readMail()
  }
  const sessions = await cmodWith(home, {}, 'sessions', 'list', '--every-project', '--json')
  stop()

  expect([...new Set((JSON.parse(sessions.stdout) as readonly { readonly title: string; readonly agentType?: string }[]).flatMap((each) => (each.agentType === undefined ? [] : [`${each.agentType}: ${each.title}`])))].sort()).toEqual(['planner: planner', 'watcher: watcher'])
  expect([planner.path, watcher.path === `dm/${agentIdOfName('watcher')}`, again.path === watcher.path, listed.channels.map((each) => each.path).sort()]).toEqual([expect.stringMatching(/^dm\/ag_[a-z2-7]{12}$/), true, true, [planner.path, watcher.path].sort()])
  expect(mail).toMatchObject([{ type: 'prompt', text: expect.stringContaining('start with the plan') }])
})

test.concurrent('a restart or a reload of a session whose program still waits on a startup dialog is refused with its terminal and the dialog, never answered as asleep', async () => {
  const { home, client, act: first, stopped } = await servedHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; case "$line" in
    *terminal.read*) printf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{"text":"\\nAllow external CLAUDE.md file imports?\\n\\n1. Yes   \\n2. No\\n"}}' ;;
    *) echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  esac ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const id = '7d8e9f00-0000-4000-8000-000000000009'
  await client.request('cmod/Sessions.start', [{ as: someApp, id, cwd: project(home) }])
  // A restart of a session that still opens waits until its terminal is recorded.
  await first('restart', id).catch((error: unknown) => (error as Error).message)
  await stopped()
  const { act, stop } = await servedHome({}, home)

  const refused = await Promise.all(['restart', 'reload'].map((action) => act(action, id).catch((error: unknown) => (error as Error).message)))
  stop()

  expect(refused).toEqual(['restart', 'reload'].map((action) => `Session ${id} still starts in the herdr-core terminal t9, so it takes no ${action} yet. Answer what its screen asks there with hc attach t9. Its screen shows:\n\nAllow external CLAUDE.md file imports?\n1. Yes\n2. No`))
})

test.concurrent('cmod serve refuses an action on a session no transcript names, on a session an older cmod plugin runs, the delete of a running session, and the visit of a session another device serves', async () => {
  const { act, stop } = await servedHome()

  const unknown = await act('abort', 'gone').catch((error: unknown) => (error as Error).message)
  const older = await act('send', 'older', { type: 'prompt', text: 'Go on' })
  const running = await act('delete', 'older').catch((error: unknown) => (error as Error).message)
  const ended = await act('abort', 'ended').catch((error: unknown) => (error as Error).message)
  const asleep = [await act('reload', 'ended'), await act('restart', 'ended')]
  const elsewhere = await act('visit', 'gone', '2026-11-19T11:00:00.000Z').catch((error: unknown) => (error as Error).message)
  stop()

  expect(unknown).toBe('No session gone on this computer.')
  expect(older).toEqual({ id: 1, state: 'queued', isConnected: false, isHeld: false })
  expect(running).toBe('session older runs, so it stays. End it first.')
  expect(ended).toBe('session ended has ended, so it takes no abort. Message it to resume it.')
  expect(asleep).toEqual([{ runs: 'atWake' }, { runs: 'atWake' }])
  expect(elsewhere).toBe('No session gone on this computer.')
})

test.concurrent("cmod serve answers every connection and every call outside the conversation index while another process holds the index's write lock, and answers the index read once the lock is free", async () => {
  const { home, folder, client, stop } = await servedHome()
  const read = () => client.request<readonly { readonly id: string; readonly text?: string }[]>('cmod/Sessions.read', ['ended', 'messages', { project: project(home) }])
  const before = await read()
  const holder = new Database(join(home, '.local/share/cmod/history.sqlite'))
  holder.exec('begin immediate')
  await appendFile(join(home, folder, 'ended.jsonl'), `${JSON.stringify({ type: 'assistant', uuid: 'ended-b', sessionId: 'ended', timestamp: '2026-11-19T10:00:04.000Z', cwd: project(home), message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Ran it again.' }] } })}\n`)
  const reading = read()
  const connect = () => fetch('http://localhost/rpc/connect', { method: 'POST', unix: join(home, '.local/share/cmod/serve.sock') } as RequestInit).then((answer) => answer.status)
  const connected = [await connect(), await connect()]
  const usage = await client.request('cmod/Sessions.read', ['ended', 'usage', { project: project(home) }])
  const isWaiting = await Promise.race([reading.then(() => false), Promise.resolve(true)])
  holder.exec('commit')
  holder.close()
  await reading
  const after = await read()
  stop()

  expect(connected).toEqual([200, 200])
  expect(usage).toEqual({ model: '', contextWindow: {} })
  expect(isWaiting).toBe(true)
  expect(after.length).toBe(before.length + 1)
  expect(after.at(-1)?.text).toBe('Ran it again.')
})

test.concurrent('cmod serve finds one session while a search of every project waits on the conversation index, so a lookup never queues behind a whole-index read', async () => {
  const { home, folder, client, stop } = await servedHome()
  await client.request('cmod/Sessions.session', ['older'])
  const holder = new Database(join(home, '.local/share/cmod/history.sqlite'))
  holder.exec('begin immediate')
  await appendFile(join(home, folder, 'ended.jsonl'), `${JSON.stringify({ type: 'assistant', uuid: 'ended-b', sessionId: 'ended', timestamp: '2026-11-19T10:00:04.000Z', cwd: project(home), message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Ran it again.' }] } })}\n`)
  const searching = client.request('cmod/Sessions.search', ['again', { everyProject: true }])

  const found = await client.request<{ readonly id: string }>('cmod/Sessions.session', ['older'])
  const isSearchWaiting = await Promise.race([searching.then(() => false), Promise.resolve(true)])
  holder.exec('commit')
  holder.close()
  await searching
  stop()

  expect([found.id, isSearchWaiting]).toEqual(['older', true])
})

test.concurrent("cmod serve lists every session while a write to the conversation index is held, with the newest branch of an agent whose own session the index does not hold, whether an adapter holds it or not", async () => {
  const home = await servedFiles(await temporaryHome())
  const first = await servedHome({}, home)
  await first.stopped()
  const database = new Database(join(home, '.local/share/cmod/mail.sqlite'))
  database.query("insert into agents (id, createdAt) values ('ag_jarvisagent4', '2026-12-22T10:00:00.000Z'), ('ag_jarvisagent5', '2026-12-22T10:00:00.000Z')").run()
  database.query("insert into agent_sessions (session, agent, at, isBranch) values ('gone', 'ag_jarvisagent4', '2026-12-22T10:00:00.000Z', 0), ('ended', 'ag_jarvisagent4', '2026-12-22T10:00:01.000Z', 1), ('just', 'ag_jarvisagent5', '2026-12-22T10:00:00.000Z', 0), ('older', 'ag_jarvisagent5', '2026-12-22T10:00:01.000Z', 1)").run()
  database.close()
  const { folder, client, stop } = await servedHome({}, home)
  const holder = new Database(join(home, '.local/share/cmod/history.sqlite'))
  holder.exec('begin immediate')
  await writeFile(join(home, folder, 'just.jsonl'), transcript('just', project(home)))

  const listed = await client.request<readonly { readonly id: string }[]>('cmod/Sessions.sessions', [{ everyProject: true }])
  holder.exec('commit')
  holder.close()
  stop()

  expect(listed.map(({ id }) => id).sort()).toEqual(['ended', 'older'])
})

test.concurrent('a cmod command that changes the set of mods tells every listener of cmod/Store that the plugins changed, after it wrote plugins-changed', async () => {
  const { home, client, nextHeard, stop } = await servedHome()
  await client.request('$/listen', { id: 'store', interface: 'cmod/Store', event: 'Change', kind: 'on' })
  const heard = nextHeard()

  await cmod(home, 'remove', 'ghost')
  const told = await heard
  stop()

  expect(told).toEqual({ id: 'store', payload: { part: 'plugins' }, cursor: expect.any(String), prior: expect.any(String) })
  expect(existsSync(join(home, '.local/share/cmod/plugins-changed'))).toBe(true)
})


const codexProgram = `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Harness', {
  capabilities: () => ({ harness: 'codex', canFork: false, canResume: true }),
  launch: (intent) => ({ program: '/bin/sh', args: ['-c', 'echo codex-1'], env: {}, cwd: intent.cwd, isDetached: true }),
})
`

test.concurrent("cmod/Sessions.harnesses answers the harness of cmod serve's own claude-code adapter and of every other cmod/Harness provider", async () => {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { 'codex.ts': codexProgram, 'bin/codex-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/codex.ts"\n` })
  const { client, stop } = await servedHome({}, home)
  expect(await startCmod(home, 'program', 'codex', '--no-wait', '--', 'codex-provider').firstLine()).toBe('provided')

  const harnesses = await client.request('cmod/Sessions.harnesses', [])
  stop()

  expect(harnesses).toEqual(['claude-code', 'codex'])
})

test.concurrent('cmod serve runs the adapter of each record that names a harness and prints its address only once every one provides cmod/Harness, so cmod sessions harnesses lists each at once', async () => {
  const home = await temporaryHome()
  const serving = startCmodWith(home, fakeHarness, 'serve')

  expect(await serving.firstLine()).toBe(`unix:${join(home, '.local/share/cmod/serve.sock')}`)
  const harnesses = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'harnesses', '--json')
  serving.child.kill()

  expect([harnesses.exitCode, harnesses.stderr, JSON.parse(harnesses.stdout)]).toEqual([0, '', ['claude-code', 'fake']])
})

const adapterProgram = (harness: string) => `import { connect } from '${join(import.meta.dir, '..', '..', 'core', 'src')}/rpc.ts'
import { provide } from '${join(import.meta.dir, '..', '..', 'core', 'src')}/mod.ts'
await connect()
provide('cmod/Harness', { capabilities: () => ({ harness: '${harness}', canFork: false, canResume: true }), list: () => [] })
await new Promise(() => undefined)
`

test.concurrent('cmod serve runs the program of each mod whose record names a harness, starts one set up while it runs, and stops one removed', async () => {
  const home = await temporaryHome()
  const store = join(home, '.local/share/cmod')
  const record = (name: string, harness: string) => JSON.stringify({ name, version: '0.1.0', root: join(home, 'dev', name), installedAt: '2026-12-22T10:00:00.000Z', scriptsSha256: '', uninstall: null, program: name, harness })
  const programOf = (name: string) => `#!/bin/sh\nexec "${process.execPath}" "${join(home, `${name}.ts`)}"\n`
  await writeFiles(home, {
    'one-adapter.ts': adapterProgram('one'),
    'two-adapter.ts': adapterProgram('two'),
    '.local/share/cmod/programs/one-adapter': programOf('one-adapter'),
    '.local/share/cmod/programs/two-adapter': programOf('two-adapter'),
    '.local/share/cmod/records/one-adapter.json': record('one-adapter', 'one'),
  })
  const serving = startCmod(home, 'serve')
  await serving.firstLine()
  const changes = serveChanges(home)
  const providersChange = await changes.listen('cmod/Providers', { interface: 'cmod/Harness' })
  const harnesses = async () => ((await changes.request('$/providers', { interface: 'cmod/Harness' })) as readonly { readonly mod: string }[]).map(({ mod }) => mod).sort()
  const became = async (expected: readonly string[]) => {
    while (JSON.stringify(await harnesses()) !== JSON.stringify(expected)) await providersChange()
    return harnesses()
  }

  const atStart = await became(['cmod-claude-code', 'one-adapter'])
  await writeFiles(store, { 'records/two-adapter.json': record('two-adapter', 'two') })
  const afterSetup = await became(['cmod-claude-code', 'one-adapter', 'two-adapter'])
  await rm(join(store, 'records/one-adapter.json'))
  const afterRemoval = await became(['cmod-claude-code', 'two-adapter'])
  serving.child.kill()

  expect([atStart, afterSetup, afterRemoval]).toEqual([['cmod-claude-code', 'one-adapter'], ['cmod-claude-code', 'one-adapter', 'two-adapter'], ['cmod-claude-code', 'two-adapter']])
})

test.concurrent('a harness that stops answering holds no read back: a session reads as the harness listed it last', async () => {
  const home = await temporaryHome()
  await fakeSession(home, 'worker', { status: 'running', pid: process.pid, cwd: project(home) })
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.firstLine()
  const socket = join(home, '.local/share/cmod/serve.sock')
  const client = connectRpc({ call: addressCall(bunFetch, `unix:${socket}`), handle: () => Promise.resolve(null), clock: bunClock(true), keepsConnecting: true })
  clients.push(client)
  const read = async () => {
    const startedAt = performance.now()
    const { id, isRunning } = await client.request<{ readonly id: string; readonly isRunning: boolean }>('cmod/Sessions.session', ['worker'])
    return { id, isRunning, isQuick: performance.now() - startedAt < 5000 }
  }
  const before = await read()
  const table = (await capture(['ps', '-axo', 'pid=,ppid=,command='])).stdout.split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).flatMap((found) => (found === null ? [] : [{ pid: Number(found[1]), parent: Number(found[2]), command: found[3] ?? '' }]))
  const below = (pid: number): number[] => table.filter((each) => each.parent === pid).flatMap((each) => [each.pid, ...below(each.pid)])
  const adapter = below(serving.child.pid).find((pid) => table.find((each) => each.pid === pid)?.command.endsWith('harness fake')) ?? 0
  expect(adapter).toBeGreaterThan(0)
  process.kill(adapter, 'SIGSTOP')

  const stalled = [await read(), await read()]
  process.kill(adapter, 'SIGCONT')
  serving.child.kill()

  expect([before, ...stalled]).toEqual(Array.from({ length: 3 }, () => ({ id: 'worker', isRunning: true, isQuick: true })))
})

test.concurrent('a program whose cmod/Harness provider fails to say which harness it runs leaves the registered adapters serving their harnesses', async () => {
  const home = await temporaryHome()
  const worker = spawned(['sleep', '60'])
  await fakeSession(home, 'running', { pid: worker.pid, cwd: project(home) })
  await writeFiles(home, {
    'work/app/.keep': '',
    'broken-harness.ts': `import { connect } from '${join(import.meta.dir, '..', '..', 'core', 'src')}/rpc.ts'
import { provide } from '${join(import.meta.dir, '..', '..', 'core', 'src')}/mod.ts'
await connect()
provide('cmod/Harness', {
  capabilities: () => {
    throw new Error('not ready')
  },
})
await new Promise(() => undefined)
`,
  })
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.firstLine()
  const changes = serveChanges(home)
  const providersChange = await changes.listen('cmod/Providers', { interface: 'cmod/Harness' })
  const providing = async () => ((await changes.request('$/providers', { interface: 'cmod/Harness' })) as readonly { readonly mod: string; readonly program: string }[]).map(({ mod, program }) => `${mod} ${program}`).sort()
  spawned([process.execPath, join(home, 'broken-harness.ts')], { cwd: home, env: { ...environment(home), CMOD_MOD: 'broken-host', CMOD_PROGRAM: 'harness' } })
  while (!(await providing()).includes('broken-host harness')) await providersChange()

  const ended = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'end', 'running')
  const provided = await providing()
  serving.child.kill()

  expect([ended.exitCode, ended.stderr]).toEqual([0, ''])
  expect(provided).toEqual(['broken-host harness', 'cmod-claude-code cmod-claude-code', 'cmod-fake cmod-fake'])
  expect([await worker.exited, worker.signalCode]).toEqual([143, 'SIGTERM'])
})

test.concurrent('a cmod/Harness provider that never says which harness it runs holds no session list', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'work/app/.keep': '',
    'hung-harness.ts': `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Harness', {
  capabilities: () => new Promise(() => undefined),
})
await new Promise(() => undefined)
`,
  })
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.firstLine()
  const changes = serveChanges(home)
  const providersChange = await changes.listen('cmod/Providers', { interface: 'cmod/Harness' })
  const providing = async () => ((await changes.request('$/providers', { interface: 'cmod/Harness' })) as readonly { readonly mod: string }[]).map(({ mod }) => mod)
  spawned([process.execPath, join(home, 'hung-harness.ts')], { cwd: home, env: { ...environment(home), CMOD_MOD: 'hung-host', CMOD_PROGRAM: 'harness' } })
  while (!(await providing()).includes('hung-host')) await providersChange()

  const started = performance.now()
  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--json')
  const elapsed = performance.now() - started
  serving.child.kill()

  expect({ exitCode: listed.exitCode, isWithinASecond: elapsed < 1000 }).toEqual({ exitCode: 0, isWithinASecond: true })
})

type ReadRow = { readonly id: string; readonly title: string; readonly isRunning: boolean; readonly process?: { readonly pid: number; readonly status?: string } }

const timed = async <Answer>(ask: () => Promise<Answer>): Promise<{ readonly answer: Answer; readonly isInTime: boolean }> => {
  const startedAt = performance.now()
  const answer = await ask()
  return { answer, isInTime: performance.now() - startedAt < 1500 }
}

test('right after a start, a list and one session answer within 1.5 s beside an adapter that lists nothing yet, each running as cmod last saw it, and the adapter answer corrects them', async () => {
  const home = await servedFiles(await temporaryHome(), { status: 'idle' })
  const gone = spawned(['sleep', '60'])
  await writeFiles(home, { '.claude/sessions/2.json': JSON.stringify({ pid: gone.pid, sessionId: 'ended', cwd: project(home), kind: 'interactive', entrypoint: 'cli' }) })
  const read = (client: ReturnType<typeof connected>) => async () => {
    const rows = await client.request<readonly ReadRow[]>('cmod/Sessions.sessions', [{ project: project(home) }])
    return rows.map(({ id, title, isRunning, process: held }) => ({ id, title, isRunning, pid: held?.pid, status: held?.status })).toSorted((one, other) => one.id.localeCompare(other.id))
  }
  const first = await servedHome({}, home)
  const before = await read(first.client)()
  await first.stopped()
  gone.kill()
  await gone.exited
  await capture(['mkfifo', join(home, 'list-held')])
  startCmod(home, 'serve')
  await until(() => existsSync(join(home, '.local/share/cmod/serve.sock')))
  const client = connected(home, async () => null)

  const list = await timed(read(client))
  const one = await timed(() => client.request<ReadRow>('cmod/Sessions.session', ['older']))
  const corrected = await serveChanges(home).listen('cmod/Sessions', { session: 'older', part: 'running' })
  await writeFile(join(home, 'list-held'), '')
  await rm(join(home, 'list-held'))
  await corrected()
  const after = await read(client)()

  expect([before.map(({ id, isRunning }) => [id, isRunning]), list.isInTime, one.isInTime]).toEqual([[['ended', true], ['older', true]], true, true])
  expect(list.answer).toEqual(before.map((row) => (row.id === 'older' ? { ...row, status: undefined } : { ...row, isRunning: false, pid: undefined, status: undefined })))
  expect(one.answer).toMatchObject({ isRunning: true, title: before.find(({ id }) => id === 'older')?.title ?? '', process: { pid: process.pid } })
  expect(after.find(({ id }) => id === 'older')).toMatchObject({ isRunning: true, status: 'ready' })
})

const scriptedProgram = (home: string, running: { readonly isHosted: boolean; readonly pid: number }) => `import { existsSync, writeFileSync } from 'node:fs'
import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
const stopped = '${home}/scripted-stopped'
const provided = provide('cmod/Harness', {
  capabilities: () => ({ harness: 'scripted', canFork: false, canResume: false }),
  launch: (intent) => ({ program: '/bin/true', args: [], env: {}, cwd: intent.cwd }),
  end: (session) => {
    writeFileSync(stopped, session.id + ' ' + session.title)
    provided.tell('Change', { harness: 'scripted', native: session.id, part: 'ended' })
    return { isEnded: true }
  },
  list: () => existsSync(stopped) ? [] : [{ native: { harness: 'scripted', id: 'scripted-1' }, pid: ${running.pid}, startedAt: '2026-12-09T10:00:00.000Z', status: 'waiting', hasBackgroundWork: false, waitingFor: { dialog: 'permission prompt' }, cwd: '${home}/work/app', title: 'Scripted', isHosted: ${running.isHosted} }],
})
`

type ListedRow = { readonly id: string; readonly harness: string; readonly isRunning: boolean; readonly title: string; readonly waitingFor?: unknown; readonly process?: { readonly status: string; readonly pid: number } }

test.concurrent('a session row holds no status, statusSince, transcriptPath, or settings, and a Claude Code record that says idle lists as process.status ready', async () => {
  const { home, client, stop } = await servedHome({ status: 'idle', startedAt: Date.now() - 60_000 })

  const [row] = await client.request<readonly Record<string, unknown>[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  stop()

  expect(Object.keys(row ?? {}).filter((key) => ['status', 'statusSince', 'transcriptPath', 'settings'].includes(key))).toEqual([])
  expect(row?.['process']).toMatchObject({ status: 'ready' })
})

test.concurrent('a second cmod/Harness provider whose list() names a session makes cmod sessions list --running --json list it running with its status, with no Claude Code record for it', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'work/app/.keep': '', 'scripted.ts': scriptedProgram(home, { isHosted: false, pid: process.pid }), 'bin/scripted-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/scripted.ts"\n` })
  const { stop } = await servedHome({}, home)
  const isRunning = await serveChanges(home).listen('cmod/Sessions', { session: 'scripted-1', part: 'running' })
  expect(await startCmod(home, 'program', 'scripted', '--no-wait', '--', 'scripted-provider').firstLine()).toBe('provided')
  await isRunning()

  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--running', '--json')
  stop()

  expect(listed.exitCode).toBe(0)
  const rows = JSON.parse(listed.stdout) as readonly ListedRow[]
  expect(rows.map(({ id, harness, isRunning, title, waitingFor, process: running }) => ({ id, harness, isRunning, title, waitingFor, status: running?.status, pid: running?.pid }))).toEqual([{ id: 'scripted-1', harness: 'scripted', isRunning: true, title: 'Scripted', waitingFor: { dialog: 'permission prompt' }, status: 'waiting', pid: process.pid }])
})

test.concurrent("cmod sessions end of a session whose listed process the harness hosts runs the harness's stop and signals no process", async () => {
  const home = await temporaryHome()
  const hosted = Bun.spawn([process.execPath, '-e', 'setInterval(() => undefined, 1000)'], { stdout: 'ignore', stderr: 'ignore' })
  await writeFiles(home, { 'work/app/.keep': '', 'scripted.ts': scriptedProgram(home, { isHosted: true, pid: hosted.pid }), 'bin/scripted-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/scripted.ts"\n` })
  const { stop } = await servedHome({}, home)
  const isRunning = await serveChanges(home).listen('cmod/Sessions', { session: 'scripted-1', part: 'running' })
  expect(await startCmod(home, 'program', 'scripted', '--no-wait', '--', 'scripted-provider').firstLine()).toBe('provided')
  await isRunning()

  const ended = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'end', 'scripted-1')
  const isAlive = hosted.exitCode === null
  hosted.kill()
  stop()

  expect([ended.exitCode, ended.stderr, ended.stdout]).toEqual([0, '', 'Session scripted-1 ended.\n'])
  expect(readFileSync(join(home, 'scripted-stopped'), 'utf8')).toBe('scripted-1 Scripted')
  expect(isAlive).toBe(true)
})

test.concurrent('cmod sessions end of a session whose process no harness hosts ends the process though its harness answers no end', async () => {
  const home = await temporaryHome()
  const worker = spawned(['sleep', '60'])
  const answering = scriptedProgram(home, { isHosted: false, pid: worker.pid })
  await writeFiles(home, { 'work/app/.keep': '', 'scripted.ts': answering.replace('  end: (session) => {\n', "  end: (session) => {\n    throw new Error('the harness restarts')\n"), 'bin/scripted-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/scripted.ts"\n` })
  const { stop } = await servedHome({}, home)
  const isRunning = await serveChanges(home).listen('cmod/Sessions', { session: 'scripted-1', part: 'running' })
  expect(await startCmod(home, 'program', 'scripted', '--no-wait', '--', 'scripted-provider').firstLine()).toBe('provided')
  await isRunning()

  await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'end', 'scripted-1')
  const signalled = worker.signalCode
  worker.kill()
  stop()

  expect(signalled).toBe('SIGTERM')
})

test.concurrent('the claude-code adapter keeps its connection under a burst of calls on a computer where cmod serve runs as a cmod program, whose instances/cmod folder holds no instance of the adapter', async () => {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { '.local/share/cmod/instances/cmod/.keep': '' })
  const { client, stop } = await servedHome({}, home)

  const answers = await Promise.all(Array.from({ length: 30 }, () => client.request('cmod/Sessions.harnesses', [])))
  const after = await client.request('cmod/Sessions.harnesses', [])
  stop()

  expect([...new Set(answers.map((each) => JSON.stringify(each))), JSON.stringify(after)]).toEqual(['["claude-code"]', '["claude-code"]'])
})

test.concurrent("update on a session a cmod plugin holds reaches that plugin as the $/act action update with its changes and the caller's name", async () => {
  const { home, client, act, heardAll, stop } = await servedHome()
  await client.request('$/registerSession', { session: 'older', project: project(home), cwd: project(home) })

  await act('update', 'older', { metadata: { effort: 'xhigh' } }, { caller: 'anyhost' })
  stop()

  expect(heardAll).toContainEqual({ action: 'update', input: { metadata: { effort: 'xhigh' } }, project: project(home), caller: 'anyhost', as: someApp })
})

test.concurrent("update of metadata on an ended Claude Code session appends one metadata row chained after its last row under the caller's name, tells a metadata Change once the index reads it, and refuses a call with no caller", async () => {
  const { home, folder, client, act, stop } = await servedHome()
  const changed = await serveChanges(home).listen('cmod/Sessions', { session: 'ended', part: 'metadata' })

  await act('update', 'ended', { metadata: { effort: 'xhigh' } }, { caller: 'anyhost' })
  await changed()
  const described = await client.request<readonly { readonly id: string; readonly metadata: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home), metadata: { anyhost: { effort: 'xhigh' } } }])
  const refused = await act('update', 'ended', { metadata: 1 }).catch((error: unknown) => (error as Error).message)
  const rows = readFileSync(join(home, folder, 'ended.jsonl'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
  stop()

  expect(rows.length).toBe(3)
  expect(rows[2]).toMatchObject({ type: 'system', parentUuid: 'ended-a', isSidechain: false, sessionId: 'ended', cwd: project(home) })
  expect(sessionMetadataOf(String(rows[2]?.['content']))).toEqual({ harness: claudeCodeHarness, isHeadless: false, metadata: { anyhost: { effort: 'xhigh' } } })
  expect(described.map(({ id, metadata }) => ({ id, metadata }))).toEqual([{ id: 'ended', metadata: { anyhost: { effort: 'xhigh' } } }])
  expect(refused).toBe('cmod/Sessions.update takes the calling mod as context.caller, the name of the metadata entry it sets.')
})

test.concurrent('cmod sessions update --metadata on an ended session appends a row, read metadata shows the entry, and list --metadata keeps that session and no other', async () => {
  const { home, folder, indexChanges, stop } = await servedHome()
  const outside = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }
  const indexed = await indexChanges()

  const set = await cmodWith(home, outside, 'sessions', 'update', 'ended', '--metadata', 'anyhost={"effort":"xhigh"}')
  await indexed()
  const read = await cmodWith(home, outside, 'sessions', 'read', 'metadata', 'ended', '--json')
  const listed = await cmodWith(home, outside, 'sessions', 'list', '--every-project', '--metadata', 'anyhost.effort=xhigh', '--json')
  const rows = readFileSync(join(home, folder, 'ended.jsonl'), 'utf8').trimEnd().split('\n')
  stop()

  expect(set).toEqual({ exitCode: 0, stdout: 'Updated session ended.\n', stderr: '' })
  expect(rows).toHaveLength(3)
  expect(JSON.parse(read.stdout)).toEqual({ anyhost: { effort: 'xhigh' } })
  expect((JSON.parse(listed.stdout) as { readonly id: string }[]).map(({ id }) => id)).toEqual(['ended'])
})

test.concurrent('cmod sessions update of a registered session with no transcript answers at once and reads the new title and agent, then its transcript, created later, gets each row once', async () => {
  const { home, folder, client, stop } = await servedHome()
  const outside = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }
  await client.request('$/registerSession', { session: 'fresh', project: project(home), cwd: project(home) })

  const renamed = await cmodWith(home, outside, 'sessions', 'update', 'fresh', '--title', 'Port the parser', '--agent-type', 'engineer')
  const fresh = await client.request<{ readonly title: string; readonly agentType?: string }>('cmod/Sessions.session', ['fresh'])
  writeFileSync(join(home, folder, 'fresh.jsonl'), `${JSON.stringify({ type: 'user', sessionId: 'fresh', cwd: project(home), message: { role: 'user', content: 'hi' }, uuid: 'u1', timestamp: new Date().toISOString() })}\n`)
  const rows = async () => {
    for (let tries = 0; tries < 100; tries += 1) {
      const read = readFileSync(join(home, folder, 'fresh.jsonl'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
      if (read.length > 1) return read
      await Bun.sleep(100)
    }
    return []
  }
  const written = await rows()
  stop()

  expect(renamed).toEqual({ exitCode: 0, stdout: 'Updated session fresh.\n', stderr: '' })
  expect({ title: fresh.title, agentType: fresh.agentType }).toEqual({ title: 'Port the parser', agentType: 'engineer' })
  expect(written.slice(1)).toEqual([{ type: 'custom-title', customTitle: 'Port the parser', sessionId: 'fresh' }, { type: settingsRow, agentType: 'engineer', sessionId: 'fresh' }])
})

test.concurrent('cmod sessions update --title on an ended session appends a custom-title row the list shows, and --color there is refused, because it changes only a running session', async () => {
  const { home, folder, indexChanges, stop } = await servedHome()
  const outside = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }
  const indexed = await indexChanges()

  const renamed = await cmodWith(home, outside, 'sessions', 'update', 'ended', '--title', 'Port the parser')
  await indexed()
  const listed = await cmodWith(home, outside, 'sessions', 'list', '--every-project', '--json')
  const refused = await cmodWith(home, outside, 'sessions', 'update', 'ended', '--color', 'blue')
  const rows = readFileSync(join(home, folder, 'ended.jsonl'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
  stop()

  expect(renamed).toEqual({ exitCode: 0, stdout: 'Updated session ended.\n', stderr: '' })
  expect(rows.at(-1)).toEqual({ type: 'custom-title', customTitle: 'Port the parser', sessionId: 'ended' })
  expect((JSON.parse(listed.stdout) as { readonly id: string; readonly title: string }[]).find(({ id }) => id === 'ended')?.title).toBe('Port the parser')
  expect([refused.exitCode, refused.stderr]).toEqual([1, 'cmod sessions: ended is not running, so its color changes when it runs again. Resume it, then update it.\n'])
})

test.concurrent("a Board post by a running session shows the session's current title, the one the list shows, and not the name its harness record kept", async () => {
  const { home, indexChanges, stop } = await servedHome({ name: 'Harness name' })
  const inside = { CLAUDE_CODE_SESSION_ID: 'older' }
  const indexed = await indexChanges()

  await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'update', 'older', '--title', 'Current title')
  await indexed()
  const posted = await cmodWith(home, inside, 'board', 'post', 'dev', 'hello', '--json')
  const read = await cmodWith(home, inside, 'board', 'read', (JSON.parse(posted.stdout) as { readonly id: string }).id, '--json')
  stop()

  expect((JSON.parse(read.stdout) as { readonly message: { readonly author: { readonly name: string } } }).message.author.name).toBe('Current title')
})

test.concurrent('cmod board profile --name makes the Board show that name for each post of the person, and refuses an empty one', async () => {
  const { home, stop } = await servedHome()
  const named = await cmodInTerminal(home, 'board', 'profile', '--name', 'Jordan')
  const refused = await cmodInTerminal(home, 'board', 'profile', '--name', ' ')
  const posted = await cmodInTerminal(home, 'board', 'post', 'dev', 'hello', '--json')
  const read = await cmodInTerminal(home, 'board', 'read', (JSON.parse(posted.output.slice(posted.output.indexOf('{'))) as { readonly id: string }).id, '--json')
  stop()

  expect([named.output, named.exitCode]).toEqual([expect.stringContaining('named Jordan'), 0])
  expect(refused.output).toContain('name: 1 to 64 characters')
  expect((JSON.parse(read.output.slice(read.output.indexOf('{'))) as { readonly message: { readonly author: { readonly name: string } } }).message.author.name).toBe('Jordan')
})

test.concurrent('cmod artifacts publishes a page twice, reads both versions, refuses a stale publish, and a post that places it is found by a word of the page', async () => {
  const { home, stop } = await servedHome()
  const inside = { CLAUDE_CODE_SESSION_ID: 'older' }
  const folder = await mkdtemp(join(tmpdir(), 'artifacts-'))
  const page = join(folder, 'tests.html')
  await writeFile(page, '<h1>Deploy latency</h1>')

  const first = JSON.parse((await cmodWith(home, inside, 'artifacts', 'publish', page, '--title', 'Latency', '--json')).stdout) as { readonly id: string; readonly version: number }
  await writeFile(page, '<h1>Deploy latency is down</h1>')
  const second = JSON.parse((await cmodWith(home, inside, 'artifacts', 'publish', page, '--to', first.id, '--from', '1', '--json')).stdout) as { readonly version: number }
  const stale = await cmodWith(home, inside, 'artifacts', 'publish', page, '--to', first.id, '--from', '1')
  const old = await cmodWith(home, inside, 'artifacts', 'read', first.id, '--version', '1')
  const newest = await cmodWith(home, inside, 'artifacts', 'read', first.id)
  await cmodWith(home, inside, 'board', 'post', 'dev', `Numbers:\n![Latency](artifact:${first.id})`)
  const found = await cmodWith(home, inside, 'board', 'read', '--text', 'down', '--json')
  stop()
  await rm(folder, { recursive: true, force: true })

  expect([first.version, second.version]).toEqual([1, 2])
  expect(stale.stderr).toContain('is at version 2')
  expect(old.stdout).toBe('<h1>Deploy latency</h1>\n')
  expect(newest.stdout).toBe('<h1>Deploy latency is down</h1>\n')
  expect((JSON.parse(found.stdout) as { readonly threads: unknown[] }).threads).toHaveLength(1)
})

test.concurrent('cmod artifacts checks and publishes a file of options, and the answer a person gives prints under its post and with the artifact', async () => {
  const { home, client, stop } = await servedHome()
  const inside = { CLAUDE_CODE_SESSION_ID: 'older' }
  const folder = await mkdtemp(join(tmpdir(), 'options-'))
  const file = join(folder, 'options.json')
  await writeFile(file, '{"questions":[{"question":"Which chart?","header":"Chart","options":[{"label":"The flow"}]}]}')
  await writeFile(join(folder, 'broken.json'), '{"questions":[{"question":"Which chart?","options":[{"label":"The flow"}]}]}')

  const previewed = await cmodWith(home, inside, 'artifacts', 'preview', file)
  const broken = await cmodWith(home, inside, 'artifacts', 'preview', join(folder, 'broken.json'))
  const refused = await cmodWith(home, inside, 'artifacts', 'publish', join(folder, 'broken.json'))
  const { id } = JSON.parse((await cmodWith(home, inside, 'artifacts', 'publish', file, '--json')).stdout) as { readonly id: string }
  const post = JSON.parse((await cmodWith(home, inside, 'board', 'post', 'dev', `Pick:\n![options](artifact:${id})`, '--json')).stdout) as { readonly id: string }
  const mailed = Promise.withResolvers<string>()
  const plugin = connected(home, async (method, params) => {
    const { action, input } = params as { readonly action: string; readonly input: { readonly text: string } }
    if (method === '$/act' && action === 'send') mailed.resolve(input.text)
    return null
  })
  await plugin.request('$/registerSession', { session: 'older', project: project(home), cwd: project(home), acceptsMail: true })
  await client.request('cmod/Board.artifactAnswer', [{ account: 'person', by: 'press' }, id, { id: 'first', version: 1, text: '**Which chart?**\n- Picked: The flow', items: { 'pick 0 0': '1' }, on: { post: post.id } }])
  const read = await cmodWith(home, inside, 'artifacts', 'read', id)
  const json = await cmodWith(home, inside, 'artifacts', 'read', id, '--json')
  const thread = await cmodWith(home, inside, 'board', 'read', post.id)
  const help = await cmodWith(home, inside, 'artifacts', 'help')
  const heard = await mailed.promise
  stop()
  await rm(folder, { recursive: true, force: true })

  expect(heard).toContain('"type":"artifact.answered"')
  expect(heard).toContain('"text":"**Which chart?**\\n- Picked: The flow"')
  expect([previewed.exitCode, previewed.stdout]).toEqual([0, 'options.json is a file of options: a client draws its questions, so it has no picture.\n'])
  expect([broken.stderr, refused.stderr]).toEqual([expect.stringContaining('questions[0].header'), expect.stringContaining('questions[0].header')])
  expect(read.stdout).toMatch(new RegExp(`^\\{"questions".*\\}\n\nanswered  version 1 · [^\\n]+ · [^\\n]+ · on #${post.id}\n\\*\\*Which chart\\?\\*\\*\n- Picked: The flow\n$`))
  expect((JSON.parse(json.stdout) as { readonly answers: readonly { readonly items: unknown }[] }).answers.map((each) => each.items)).toEqual([{ 'pick 0 0': '1' }])
  expect(thread.stdout).toMatch(/\n      answered  ar_[a-z2-7]{12} version 1 · [^\n]+ · [^\n]+\n      \*\*Which chart\?\*\*\n      - Picked: The flow/)
  expect(help.stdout).toContain('"questions"')
})

test.concurrent('cmod board schedule edit changes the text and the repeat of a schedule through cmod serve, and schedules shows them', async () => {
  const home = await servedFiles(await temporaryHome())
  const { stop } = await servedHome({}, home)
  const inside = { CLAUDE_CODE_SESSION_ID: 'older' }
  const made = JSON.parse((await cmodWith(home, inside, 'board', 'schedule', 'dev', 'tick', '--every', '30m', '--json')).stdout) as { readonly id: string }

  const edited = await cmodWith(home, inside, 'board', 'schedule', 'edit', made.id, 'tock', '--every', '2h', '--json')
  const listed = await cmodWith(home, inside, 'board', 'schedules', '--json')
  stop()

  expect([edited.exitCode, edited.stderr]).toEqual([0, ''])
  expect(JSON.parse(listed.stdout)).toMatchObject([{ id: made.id, text: 'tock', every: 7_200_000, cron: null, sent: 0 }])
})

test.concurrent('a mention reaches the session it names when the inbox holds a reader whose id no session has', async () => {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { '.local/share/cmod/inbox/person+d7522ce2 copium.jsonl': '{"type":"item.arrived","thread":"th_old","message":null,"reasons":["task"],"task":"assigned","at":"2026-12-17T10:26:09.555Z"}\n' })
  const named = 'a1b2c3d4-0000-4000-8000-000000000001'
  const { stop } = await servedHome({}, home)

  const posted = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'older' }, 'board', 'post', 'dev', `Nine builds are past due, @[person+${named}], and a @mention beside it.`, '--json')
  const id = (JSON.parse(posted.stdout) as { readonly id: string }).id
  stop()
  const store = openStore(join(home, '.local/share/cmod/cmod.sqlite'))
  const lines = store.open('board').all({ prefix: 'r/' }).map((document) => document.body)
  store.close()

  expect(lines).toContainEqual(expect.objectContaining({ actor: `person+${named}`, message: id, reasons: ['mention'] }))
})

test.concurrent('mail to an ended headless session waits and wakes nothing, while mail to an ended session with a terminal still wakes it', async () => {
  const home = await servedFiles(await temporaryHome())
  const headless = transcript('headless', project(home))
    .trimEnd()
    .split('\n')
    .map((line) => `${JSON.stringify({ ...(JSON.parse(line) as object), entrypoint: 'sdk-cli' })}\n`)
    .join('')
  await writeFiles(home, { [`${projectFolder(home)}/headless.jsonl`]: headless })
  const { act, mailChanges, stopped } = await servedHome({}, home)
  const nextHeadlessChange = await mailChanges('headless')
  const nextEndedChange = await mailChanges('ended')

  await act('send', 'headless', { type: 'prompt', text: 'Run it again' })
  await nextHeadlessChange()
  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextEndedChange()
  await nextEndedChange()
  await stopped()
  const logged = JSON.parse((await cmod(home, 'log', '--json')).stdout) as readonly { readonly level: string; readonly details: string }[]

  expect(logged.filter((each) => each.details.includes('Mail '))).toEqual([])
  expect(woken(home).claude).toEqual(['--resume', 'ended', '--model', 'claude-opus-5-5', '--', '<cmod-message id="2">', 'Run it again', '</cmod-message>'])
  expect(readFileSync(join(home, 'hc-args'), 'utf8')).not.toContain('headless')
})

for (const [name, call, args, line] of [
  ['a list of sessions', 'cmod/Sessions.sessions', [{ everyProject: true }], 'list of sessions'],
  ['a read of one session', 'cmod/Sessions.session', ['older'], 'read of session older'],
] as const) {
  test.concurrent(`${name} that took over the limit writes one line, which gives the held terminal read its time`, async () => {
    const { home, client, stopped } = await servedHome({}, undefined, { CMOD_SLOW_CALL_MS: '1' })
    await capture(['mkfifo', join(home, 'hc-held')])
    await writeFiles(home, {
      'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; case "$line" in *terminal.list*) echo held >> "$HOME/hc-asked"; read -r go < "$HOME/hc-held" ;; esac; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  *) exit 2 ;;
esac
`,
    })

    const answered = client.request(call, [...args])
    await until(() => existsSync(join(home, 'hc-asked')))
    await client.request('$/status', [])
    await writeFile(join(home, 'hc-held'), 'go\n')
    await answered
    const { stderr } = await stopped()
    const written = stderr.split('\n').filter((each) => each.includes(`${line} took `))

    expect(written).toEqual([expect.stringMatching(/ took \d+ ms: .*\bterminals [1-9]\d* ms/)])
  })
}

test.concurrent('a fast list and a fast read of one session write no line', async () => {
  const { client, stopped } = await servedHome()

  await client.request('cmod/Sessions.sessions', [{ everyProject: true }])
  await client.request('cmod/Sessions.session', ['older'])
  const { stderr } = await stopped()

  expect(stderr).not.toContain(' took ')
})
