import { Database } from 'bun:sqlite'
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { copyFile, mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { openStore } from '../src/database.js'
import { sessionRecords, sessionsDatabase } from '../src/session-records.js'
import { DeviceId, SessionId } from '@cmodjs/core/src/ids.js'
import type { Mail } from '@cmodjs/core/src/mod.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import { serveSocketPath, storeFolder } from '@cmodjs/core/src/records.js'
import { bunClock, bunFetch } from '@cmodjs/core/src/runtime/bun.js'
import { addressCall, connectRpc } from '@cmodjs/core/src/runtime/rpc.js'
import { cmodBinary } from './cmod-binary.js'
import { cmod, cmodWith, serveChanges, startCmod, startCmodWith, environment, spawned, temporaryHome, until, writeFiles, spawningTestLimitMs } from './cmod.js'
import { coreSource } from './interfaces-kit.js'
import { clients, connected, programPids, programServedHome, runningProgram, project, projectFolder, servedFiles, servedHome, closeClients } from './serving.js'

const someApp = { account: 'app+probe' }

setDefaultTimeout(spawningTestLimitMs)

afterAll(closeClients)

test('cmod serve runs a woken session straight in its herdr-core terminal, so no cmod program stands between them that a force quit could end', async () => {
  const { home, act, mailChanges, stop } = await servedHome()
  const nextMailChange = await mailChanges('ended')

  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  stop()
  const args = readFileSync(join(home, 'hc-args'), 'utf8').trimEnd().split('\n')

  expect(args).toContain('--resume')
  expect(args).not.toContain('sessions')
})

test('a message sent again with its id after cmod serve was killed is one message, and answers as the first did', async () => {
  const home = await servedFiles(await temporaryHome())
  const message = { type: 'note', text: 'Ship it.', id: 'draft-1' }
  const first = await servedHome({}, home)
  const sent = await first.act('send', 'ended', message)
  first.stop('SIGKILL')
  await first.exited
  const second = await servedHome({}, home)

  const again = await second.act('send', 'ended', message)
  const mail = await second.client.request('cmod/Sessions.read', ['ended', 'mail'])
  second.stop()

  expect(again).toEqual(sent)
  expect(mail).toHaveLength(1)
})

const programExitsAtOnce = `printf ',"reason":"exited","exit_code":1,"signal":null' > "$HOME/hc-finished-t9"\n`

const promptedStart = async (effect = '') => {
  const id = SessionId.parse('7d8e9f00-0000-4000-8000-000000000013')
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { 'hc-run-effect': effect })
  await writeFiles(home, { '.claude.json': JSON.stringify({ projects: { [realpathSync(project(home))]: { hasTrustDialogAccepted: true } } }) })
  const launched = () => (existsSync(join(home, 'hc-args')) ? readFileSync(join(home, 'hc-args'), 'utf8').split('\n') : [])
  const startsIn = async () => {
    const serving = await servedHome({}, home)
    const start = (asked: object = {}) => serving.client.request('cmod/Sessions.start', [{ as: someApp, id, cwd: project(home), title: 'Fix the login', prompt: 'Why does it loop?', model: 'haiku', ...asked }]) as Promise<SessionData>
    const read = () => serving.client.request('cmod/Sessions.session', [id]) as Promise<SessionData>
    const mail = async () => ((await serving.client.request('cmod/Sessions.read', [id, 'mail'])) as readonly Mail[]).map(({ text, state, failure }) => ({ text, state, failure }))
    const failed = async () => {
      const changed = await serving.mailChanges(id)
      while ((await mail())[0]?.state !== 'failed') await changed()
    }
    const launches = async () => {
      const changed = await serveChanges(home).listen('cmod/Sessions', { session: id, part: 'running' })
      while (launched().length === 0) await changed()
    }
    return { ...serving, start, read, mail, failed, launches }
  }
  return { id, startsIn, launched, ...(await startsIn()) }
}

test('a start whose program exits at once stays readable, with why, and its first message failed with the prompt', async () => {
  const { start, read, mail, failed, stop } = await promptedStart(programExitsAtOnce)

  await start()
  await failed()
  const session = await read()
  const kept = await mail()
  stop()

  expect([session.title, session.cwd.endsWith('work/app'), session.isRunning, session.end?.reason]).toEqual(['Fix the login', true, false, 'lost'])
  expect(session.end?.message).toContain('did not start')
  expect(kept).toEqual([{ text: 'Why does it loop?', state: 'failed', failure: session.end?.message }])
})

test('a start whose program is gone when cmod serve is back fails its first message with why', async () => {
  const first = await promptedStart()
  await first.start()
  await first.launches()
  first.stop('SIGKILL')
  await first.exited
  await writeFiles(first.home, { 'hc-finished-t9': ',"reason":"exited","exit_code":1,"signal":null' })

  const next = await first.startsIn()
  await next.failed()
  const session = await next.read()
  const kept = await next.mail()
  next.stop()

  expect(kept).toEqual([{ text: 'Why does it loop?', state: 'failed', failure: session.end?.message }])
})

test('a failed start sent again with another prompt and model starts with them, and its first message holds them', async () => {
  const { id, home, start, read, mail, launched, failed, launches, stop } = await promptedStart(programExitsAtOnce)
  await start()
  await failed()
  await rm(join(home, 'hc-args'))
  await rm(join(home, 'hc-finished-t9'))
  await writeFiles(home, { 'hc-run-effect': '' })

  const again = await start({ prompt: 'Try SQL instead.', model: 'opus' })
  await launches()
  const session = await read()
  const kept = await mail()
  stop()

  expect([again.id, session.end]).toEqual([id, undefined])
  expect([launched().includes('Try SQL instead.'), launched().includes('opus'), launched().includes('Why does it loop?')]).toEqual([true, true, false])
  expect(kept).toEqual([{ text: 'Try SQL instead.', state: 'sent', failure: undefined }])
})

test('a failed start sent again with no prompt starts with none, and shows nothing of the failed one', async () => {
  const { home, start, read, mail, failed, launches, stop } = await promptedStart(programExitsAtOnce)
  await start()
  await failed()
  await rm(join(home, 'hc-args'))
  await rm(join(home, 'hc-finished-t9'))
  await writeFiles(home, { 'hc-run-effect': '' })

  await start({ prompt: undefined })
  await launches()
  const session = await read()
  const kept = await mail()
  stop()

  expect([session.end, kept]).toEqual([undefined, []])
})

test('a start sent again while the session starts is that session, and one with another prompt is refused', async () => {
  const { id, start, mail, launched, launches, stop } = await promptedStart()

  const first = await start()
  await launches()
  const again = await start()
  const bare = await start({ prompt: undefined })
  const other = await start({ prompt: 'Try SQL instead.' }).catch((error: unknown) => error)
  const kept = await mail()
  stop()

  expect([first.id, again.id, bare.id]).toEqual([id, id, id])
  expect(String(other)).toContain(`session ${id} started with another first message, so this one was not sent. session.send sends it.`)
  expect(launched().filter((arg) => arg === 'Why does it loop?')).toHaveLength(1)
  expect(launched()).not.toContain('Try SQL instead.')
  expect(kept).toEqual([{ text: 'Why does it loop?', state: 'sent', failure: undefined }])
})

test('of two starts of one id sent at once with two prompts, one starts the session and the other is refused', async () => {
  const { id, start, mail, launched, launches, stop } = await promptedStart()

  const answers = await Promise.allSettled([start(), start({ prompt: 'Try SQL instead.' })])
  await launches()
  const kept = await mail()
  stop()

  expect(answers.map((each) => (each.status === 'rejected' ? (each.reason as Error).message.replace(/^.*?session/, 'session') : 'started')).toSorted()).toEqual([`session ${id} started with another first message, so this one was not sent. session.send sends it.`, 'started'])
  expect(launched().filter((arg) => arg === 'Why does it loop?' || arg === 'Try SQL instead.')).toEqual<string[]>(kept.map(({ text }) => text))
})

test('the first message is taken once the cmod plugin of the session reports its first turn, and is not sent to it', async () => {
  const { id, home, start, mail, stop } = await promptedStart()
  await start()
  const sent: unknown[] = []
  const plugin = connected(home, async (method, params) => void (method === '$/act' && sent.push(params)))

  await plugin.request('$/registerSession', { session: id, project: project(home), cwd: project(home) })
  await plugin.request('$/status', { session: id, status: 'busy' })
  const kept = await mail()
  stop()

  expect(kept).toEqual([{ text: 'Why does it loop?', state: 'taken', failure: undefined }])
  expect(JSON.stringify(sent)).not.toContain('Why does it loop?')
})

test('the first message of a session with no cmod plugin is taken once the index hears its first turn', async () => {
  const { id, home, start, mail, mailChanges, stop } = await promptedStart()
  await start()
  const changed = await mailChanges(id)

  await writeFiles(home, { [`${projectFolder(home)}/${id}.jsonl`]: `${JSON.stringify({ type: 'user', uuid: `${id}-u`, sessionId: id, timestamp: new Date().toISOString(), cwd: project(home), message: { role: 'user', content: 'Why does it loop?' } })}\n` })
  while ((await mail())[0]?.state !== 'taken') await changed()
  stop()
})

test('cmod serve starts a session again by itself after its program crashed, and leaves one the person quit asleep', async () => {
  const { home, end, endPrograms } = await programServedHome()
  const { act, stop } = await servedHome({}, home)
  await act('open', 'ended')
  const database = new Database(join(home, '.local/share/cmod/mail.sqlite'))
  database.query("insert into sessions (session, isTurnOpen, at) values ('ended', 1, ?1) on conflict (session) do update set isKept = 1, isTurnOpen = 1, endedAt = null, endReason = null").run(new Date().toISOString())
  await rm(join(home, 'hc-args'))

  await end(',"reason":"exited","exit_code":null,"signal":9')
  await until(() => programPids(home).length === 2)
  await until(() => existsSync(join(home, 'hc-removed')))
  const afterCrash = programPids(home).length
  const resumedWith = readFileSync(join(home, 'hc-args'), 'utf8')
  await rm(join(home, 'hc-removed'))
  const again = (await act('open', 'ended')) as { readonly pid: number }
  await end(',"reason":"exited","exit_code":0,"signal":null')
  await until(() => existsSync(join(home, 'hc-removed')))
  const slept = await act('session', 'ended')
  const lastEnd = database.query("select endReason from sessions where session = 'ended'").get()
  database.close()
  stop()
  await endPrograms()

  expect(afterCrash).toBe(2)
  expect(resumedWith).toMatch(/\n--\n[^\n]*(cut|interrupted|continue)/i)
  expect(lastEnd).toEqual({ endReason: 'quit' })
  expect(again.pid).toBe(programPids(home)[1] as number)
  expect(programPids(home).length).toBe(2)
  expect(slept).not.toHaveProperty('process')
})

test.skipIf(process.platform !== 'linux')('a cmod serve whose program file was replaced before it started its adapter still starts it, so cmod sessions list answers', async () => {
  const home = await servedFiles(await temporaryHome())
  const program = join(home, 'own', 'cmod')
  await mkdir(dirname(program))
  await Promise.all([copyFile(cmodBinary, program), copyFile(cmodBinary, `${program}.update`)])
  spawned(['/bin/sh', '-c', 'exec 3<"$0"; mv -f "$0.update" "$0"; exec /proc/self/fd/3 serve', program], { cwd: home, env: environment(home), stdout: 'ignore' })
  await until(() => existsSync(serveSocketPath(storeFolder(environment(home)))))

  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--every-project', '--json')).stdout) as readonly { readonly id: string }[]

  expect(listed.map((each) => each.id)).toContain('older')
})

test('a session the Agent tool started is listed and read with the call that opened it, and one started with a parent alone with none', async () => {
  const [opened, started] = ['7d8e9f00-0000-4000-8000-000000000021', '7d8e9f00-0000-4000-8000-000000000022']
  const { home, endPrograms } = await programServedHome(opened)
  const { client, stop } = await servedHome({}, home)

  await client.request('cmod/Sessions.start', [{ as: someApp, id: opened, cwd: project(home), title: 'Explore the tree', parent: 'ended', openedBy: 'toolu_1' }])
  await client.request('cmod/Sessions.start', [{ as: someApp, id: started, cwd: project(home), title: 'Build the tree', parent: 'ended' }])
  const read = [await client.request('cmod/Sessions.session', [opened]), await client.request('cmod/Sessions.session', [started])] as readonly { readonly parent?: string; readonly openedBy?: string }[]
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--every-project', '--json')).stdout) as readonly { readonly id: string; readonly openedBy?: string }[]
  stop()
  await endPrograms()

  expect(read.map((each) => [each.parent, each.openedBy])).toEqual([['ended', 'toolu_1'], ['ended', undefined]])
  expect([opened, started].map((id) => listed.find((each) => each.id === id)?.openedBy)).toEqual(['toolu_1', undefined])
})

test('a session that crashed before its first prompt starts again as it was started, with its title and metadata', async () => {
  const id = '7d8e9f00-0000-4000-8000-000000000011'
  const { home, end, endPrograms } = await programServedHome(id)
  const { client, act, stop } = await servedHome({}, home)
  await client.request('cmod/Sessions.start', [{ as: someApp, id, cwd: project(home), title: 'Fix the login', metadata: { board: { thread: 'th_1' } } }])
  await act('open', id)
  const startedWith = readFileSync(join(home, 'hc-args'), 'utf8')
  await rm(join(home, 'hc-args'))

  await end(',"reason":"exited","exit_code":1,"signal":null')
  await until(() => programPids(home).length === 2)
  const startedAgainWith = readFileSync(join(home, 'hc-args'), 'utf8')
  stop()
  await endPrograms()

  expect(startedWith).toContain('Fix the login')
  expect(startedWith).toContain('th_1')
  const withoutTimes = (text: string) => text.replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'at')
  expect(withoutTimes(startedAgainWith)).toBe(withoutTimes(startedWith))
})

const startedSession = async () => {
  const id = '7d8e9f00-0000-4000-8000-000000000012'
  const served = await programServedHome(id)
  await writeFiles(served.home, { 'hc-run-effect': `${runningProgram(id).replace('/work', project(served.home))}printf '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t9","pid":%s,"labels":{}}]}}' "$!" > "$HOME/hc-terminals.json"\n` })
  const serving = await servedHome({}, served.home)
  const argumentsOfRuns = () => readFileSync(join(served.home, 'hc-args'), 'utf8').replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'at')
  await serving.client.request('cmod/Sessions.start', [{ as: someApp, id, cwd: project(served.home), title: 'Fix the login', prompt: 'Why does it loop?', model: 'haiku', effort: 'low', options: { permissionMode: 'bypassPermissions' }, metadata: { board: { thread: 'th_1' } } }])
  await serving.act('open', id)
  const startedWith = argumentsOfRuns()
  await rm(join(served.home, 'hc-args'))
  const read = () => serving.client.request('cmod/Sessions.session', [id])
  return { ...served, ...serving, id, read, startedWith, argumentsOfRuns }
}

test.concurrent('a session restarted before its first answer starts again with its prompt and settings, and is answered for at every moment of the restart', async () => {
  const { id, act, read, startedWith, argumentsOfRuns, stop, endPrograms } = await startedSession()

  const restarting = act('restart', id).then(() => 'restarted')
  const answers: unknown[] = []
  while ((await Promise.race([restarting, Promise.resolve('running')])) === 'running') answers.push(await read())
  const startedAgainWith = argumentsOfRuns()
  stop()
  await endPrograms()

  expect(startedWith).toContain('Why does it loop?')
  expect(startedWith).toContain('haiku')
  expect(startedAgainWith).toBe(startedWith)
  expect(answers.filter((answer) => answer === undefined || answer === null)).toEqual([])
})

test.concurrent('a model chosen before a session is restarted with no conversation is the one its new process runs', async () => {
  const { id, act, argumentsOfRuns, stop, endPrograms } = await startedSession()

  await act('update', id, { model: 'sonnet' })
  await act('restart', id)
  const startedAgainWith = argumentsOfRuns()
  stop()
  await endPrograms()

  expect(startedAgainWith).toContain('sonnet')
  expect(startedAgainWith).not.toContain('haiku')
  expect(startedAgainWith).toContain('Why does it loop?')
})

test('a session that crashed before its first answer starts again with its prompt and settings, and one the person quit is answered for no longer', async () => {
  const { id, home, act, end, read, startedWith, argumentsOfRuns, stop, endPrograms } = await startedSession()

  await end(',"reason":"exited","exit_code":1,"signal":null')
  await until(() => programPids(home).length === 2)
  const startedAgainWith = argumentsOfRuns()
  await act('open', id)
  await rm(join(home, 'hc-removed'), { force: true })
  await end(',"reason":"exited","exit_code":0,"signal":null')
  await until(() => existsSync(join(home, 'hc-removed')))
  const quit = await read().then(() => 'answered', (error: unknown) => (error as Error).message)
  stop()
  await endPrograms()

  expect(startedAgainWith).toBe(startedWith)
  expect(quit).toContain('No session')
})

test('a session whose program crashed while cmod serve was down starts again once cmod serve runs', async () => {
  const { home, end, endPrograms } = await programServedHome()
  const first = await servedHome({}, home)
  await first.act('open', 'ended')
  await first.stopped()

  await end(',"reason":"exited","exit_code":1,"signal":null')
  const second = await servedHome({}, home)
  await Promise.race([until(() => programPids(home).length === 2), Bun.sleep(30_000)])
  const printed = second.printed()
  second.stop()
  await endPrograms()

  expect(programPids(home).length, printed).toBe(2)
})

test('a pane an older cmod opened shows its session through attach once the session wakes, so it keeps its place', async () => {
  const { home, act, mailChanges, stop } = await servedHome()
  const socket = join(home, '.local/share/cmod/supervisors/ended.sock')
  await mkdir(dirname(socket), { recursive: true })
  const woke: string[] = []
  const listener = Bun.listen({ unix: socket, socket: { data: (answering, data) => (woke.push(String(data)), void answering.write('{"terminal":"t8"}\n')) } })
  const nextMailChange = await mailChanges('ended')

  await act('send', 'ended', { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  stop()
  listener.stop(true)

  expect(woke.map((each) => (JSON.parse(each) as { readonly argv: readonly string[] }).argv.slice(-3))).toEqual([['sessions', 'attach', 'ended']])
  expect(readFileSync(join(home, 'hc-args'), 'utf8')).toContain('--resume')
})

test('cmod serve notes a reload of a released session with the running session whose command asked, and leaves it released', async () => {
  const { home, waitForOutput, printed, stop } = await servedHome()

  const reloaded = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'reload', 'ended')
  await waitForOutput('reload of session ended')
  const noted = printed()
  stop()

  expect([reloaded.exitCode, reloaded.stdout]).toEqual([0, 'Session ended is asleep and loads the current plugins and skills when it wakes, so a reload runs nothing now.\n'])
  expect(noted).toMatch(/reload of session ended, which sleeps, asked by session older \(process \d+\)/)
  expect(existsSync(join(home, 'hc-args'))).toBe(false)
})

test("cmod serve ends an open of a released session on the harness's change that names its process, with no poll of the harness every 100 ms", async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) (sleep 1.5; printf '{"pid":${process.pid},"sessionId":"ended","cwd":"/work","kind":"interactive","status":"idle","startedAt":%s}' "$(date +%s)000" > "$HOME/.claude/sessions/4.json") >/dev/null 2>&1 &
       echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, stop } = await servedHome({}, await servedFiles(home))
  const opened = await act('open', 'ended')
  const listed = existsSync(join(home, 'list-calls')) ? readFileSync(join(home, 'list-calls'), 'utf8').length : 0
  stop()

  expect(opened).toMatchObject({ status: 'ready', pid: process.pid })
  expect(listed).toBeLessThan(10)
})

test('cmod serve logs each step of an open of a released session once, with its milliseconds', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '{"pid":${process.pid},"sessionId":"ended","cwd":"/work","kind":"interactive","status":"idle","startedAt":%s}' "$(date +%s)000" > "$HOME/.claude/sessions/4.json"
       echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, printed, stop } = await servedHome({}, await servedFiles(home))
  await act('open', 'ended')
  const noted = printed()
  stop()

  const steps = [...noted.matchAll(/open of session ended: (.+?) (\d+) ms/g)].map((each) => each[1])
  expect(steps.filter((step) => step === 'launch spec')).toEqual(['launch spec'])
  expect(steps.filter((step) => step === 'hc run')).toEqual(['hc run'])
  expect(steps.filter((step) => step === 'process list')).toEqual(['process list'])
  expect(steps.filter((step) => step === 'open')).toEqual(['open'])
  expect(noted).toMatch(/open of session ended: hc terminal\.list \d+ ms, \d+ bytes/)
  expect(noted).toMatch(/open of session ended: index getSession \d+ ms, waited \d+ ms for the worker/)
})

test('cmod sessions list answers every session with no adapter connected, also one that is a branch of an agent whose own session the index does not hold', async () => {
  const home = await servedFiles(await temporaryHome())
  const first = await servedHome({}, home)
  await first.stopped()
  const database = new Database(join(home, '.local/share/cmod/mail.sqlite'))
  database.query("insert into agents (id, createdAt) values ('ag_jarvisagent4', '2026-12-22T10:00:00.000Z')").run()
  database.query("insert into agent_sessions (session, agent, at, isBranch) values ('jarvis', 'ag_jarvisagent4', '2026-12-22T10:00:00.000Z', 0), ('ended', 'ag_jarvisagent4', '2026-12-22T10:00:01.000Z', 1)").run()
  database.close()
  const serving = startCmodWith(home, { adapters: '' }, 'serve')
  await serving.waitForOutput('unix:')

  const listed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--every-project', '--json')
  serving.child.kill()

  expect([listed.exitCode, listed.stderr]).toEqual([0, ''])
  expect((JSON.parse(listed.stdout) as { readonly id: string }[]).map(({ id }) => id).sort()).toEqual(['ended', 'older'])
})

test("cmod serve started again still holds a running copy's Board call for its agent's own session, and the listener that comes back decides cmod board in the copy's shell", async () => {
  const home = await servedFiles(await temporaryHome())
  const stored = join(home, '.local/share/cmod')
  const first = await servedHome({}, home)
  await first.stopped()
  const database = new Database(join(stored, 'mail.sqlite'))
  database.query("insert into agents (id, createdAt) values ('ag_jarvisagent2', '2026-12-22T10:00:00.000Z')").run()
  database.query("insert into agent_sessions (session, agent, at, isBranch) values ('jarvis', 'ag_jarvisagent2', '2026-12-22T10:00:00.000Z', 0), ('copy', 'ag_jarvisagent2', '2026-12-22T10:00:01.000Z', 1)").run()
  database.close()
  const store = openStore(join(stored, 'cmod.sqlite'))
  sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined).keepBoardListeners(SessionId.parse('copy'), [{ caller: 'recall', matcher: { method: 'inbox.items' } }])
  store.close()
  const { client, stop } = await servedHome({}, home)
  let isSettled = false

  const reading = client.request('cmod/Board.inboxItems', ['copy', {}]).finally(() => void (isSettled = true))
  await client.request('cmod/Board.channels', ['copy'])
  const wasHeld = !isSettled
  const jarvis = connectRpc({ call: addressCall(bunFetch, `unix:${join(stored, 'serve.sock')}`), handle: async (method) => (method === '$/before' ? { result: { items: [], older: null, mentions: 0, unread: 7 } } : null), clock: bunClock(true), keepsConnecting: true })
  clients.push(jarvis)
  await jarvis.request('$/registerSession', { session: 'jarvis', project: project(home), cwd: project(home) })
  await jarvis.request('$/listen', { id: '1', interface: 'cmod/Board', event: 'Call', kind: 'before', caller: 'recall', matcher: { method: 'inbox.items' } })
  const read = await reading
  const printed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'copy' }, 'board', 'inbox', '--json')
  stop()

  expect([wasHeld, read]).toEqual([true, { items: [], older: null, mentions: 0, unread: 7 }])
  expect(JSON.parse(printed.stdout)).toMatchObject({ unread: 7 })
})

test("cmod serve answers cmod board inbox of 5 copies starting at once, each decided by the listener its own mod registers, while its agent's own session answers nothing", async () => {
  const home = await servedFiles(await temporaryHome())
  const stored = join(home, '.local/share/cmod')
  const first = await servedHome({}, home)
  await first.stopped()
  const copies = ['c1', 'c2', 'c3', 'c4', 'c5']
  const database = new Database(join(stored, 'mail.sqlite'))
  database.query("insert into agents (id, createdAt) values ('ag_jarvisagent3', '2026-12-22T10:00:00.000Z')").run()
  database.query("insert into agent_sessions (session, agent, at, isBranch) values ('jarvis', 'ag_jarvisagent3', '2026-12-22T10:00:00.000Z', 0)").run()
  for (const copy of copies) database.query(`insert into agent_sessions (session, agent, at, isBranch) values ('${copy}', 'ag_jarvisagent3', '2026-12-22T10:00:01.000Z', 1)`).run()
  database.close()
  const store = openStore(join(stored, 'cmod.sqlite'))
  const records = sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined)
  for (const copy of copies) records.keepBoardListeners(SessionId.parse(copy), [{ caller: 'recall', matcher: { method: 'inbox.items', session: copy } }])
  store.close()
  const { client, stop } = await servedHome({}, home)
  const socket = `unix:${join(stored, 'serve.sock')}`
  const mod = async (session: string, answers: boolean) => {
    const connection = connectRpc({ call: addressCall(bunFetch, socket), handle: async (method) => (method === '$/before' ? (answers ? { result: { items: [], older: null, mentions: 0, unread: copies.indexOf(session) + 1 } } : new Promise(() => undefined)) : null), clock: bunClock(true), keepsConnecting: true })
    clients.push(connection)
    await connection.request('$/registerSession', { session, project: project(home), cwd: project(home) })
    await connection.request('$/listen', { id: '1', interface: 'cmod/Board', event: 'Call', kind: 'before', caller: 'recall', matcher: { method: 'inbox.items', session } })
    await connection.request('$/started', { caller: 'recall' })
  }
  let isSettled = false
  const held = client.request('cmod/Board.inboxItems', ['c1', {}]).finally(() => void (isSettled = true))
  const reading = copies.map((copy) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: copy }, 'board', 'inbox', '--json'))
  await client.request('cmod/Board.channels', ['c1'])
  const wasHeld = !isSettled

  await mod('jarvis', false)
  await Promise.all(copies.map((copy) => mod(copy, true)))
  const printed = await Promise.all(reading)
  const read = await held
  stop()

  expect(wasHeld).toBe(true)
  expect(read).toMatchObject({ unread: 1 })
  expect(printed.map(({ stdout }) => (JSON.parse(stdout) as { unread: number }).unread)).toEqual([1, 2, 3, 4, 5])
  expect(printed.map(({ stderr }) => stderr)).toEqual(['', '', '', '', ''])
})

const macbook = { id: DeviceId.parse('33333333-3333-3333-3333-333333333333'), name: 'macbook' }

const movedHere = async () => {
  const { home, endPrograms } = await programServedHome()
  const here = (JSON.parse((await cmod(home, 'device', '--json')).stdout) as { readonly id: string }).id
  await writeFiles(home, {
    holds: here,
    'holder.ts': `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Sessions', { session: async (id) => ({ id, device: { id: await Bun.file(process.env.HOME + '/holds').text(), name: 'studio' } }) })
`,
    'bin/holder': `#!/bin/sh\nexec "${process.execPath}" "$HOME/holder.ts"\n`,
  })
  const { client, act, stopped, mailChanges } = await servedHome({}, home)
  const holding = startCmod(home, 'program', 'anyhost', '--no-wait', '--', 'holder')
  await holding.firstLine()
  const database = openStore(':memory:').create({ name: sessionsDatabase, isReplicated: true })
  const there = sessionRecords(database, macbook)
  const moved = SessionId.parse('ended')
  const replicate = () => client.request('cmod/Database.bulkDocs', [sessionsDatabase, database.bulkGet([{ id: moved, revision: database.get(moved)!.revision }])])
  there.claimLaunch(moved, { harness: 'claude-code', cwd: project(home) }, () => false)
  there.launched(moved, { pid: 1 })
  there.ran(moved, macbook, project(home))
  await replicate()

  const record = async () => (await client.request<{ readonly body: { readonly device?: { readonly id: string } } }>('cmod/Database.get', [sessionsDatabase, moved])).body.device?.id
  const endsOnTheOldComputer = async () => {
    for (const pid of [2, 3, 4, 5, 6, 7]) there.launched(moved, { pid })
    there.stopAsked(moved, { reason: 'end' })
    there.endLaunch(moved)
    await replicate()
  }
  const close = async () => {
    holding.child.kill()
    await holding.done
    await stopped()
    await endPrograms()
  }
  const holds = (device: string) => writeFiles(home, { holds: device })
  return { home, here, moved, client, act, mailChanges, holds, record, endsOnTheOldComputer, close }
}

test('a session moved here opens once the program that moves sessions says this computer holds it, and the start writes this computer into its record', async () => {
  const { here, act, moved, record, endsOnTheOldComputer, close } = await movedHere()
  await endsOnTheOldComputer()

  await act('open', moved)
  const after = await record()
  await close()

  expect(after).toBe(here)
})

test("a session moved here has this computer written into its record again when the old computer's end arrives after the open and wins, so release and mail reach it here", async () => {
  const { home, here, act, moved, client, mailChanges, record, endsOnTheOldComputer, close } = await movedHere()
  await act('open', moved)
  const written = await serveChanges(home).listen('cmod/Database', { database: sessionsDatabase })

  await endsOnTheOldComputer()
  let named = await record()
  while (named !== here) {
    await written()
    named = await record()
  }
  const resumes = () => readFileSync(join(home, 'hc-args'), 'utf8').split('\n').filter((each) => each === '--resume').length
  const running = await serveChanges(home).listen('cmod/Sessions', { session: moved, part: 'running' })
  await client.request('cmod/Sessions.release', [moved, null, { as: someApp }])
  while ((await client.request<{ readonly isRunning: boolean }>('cmod/Sessions.session', [moved])).isRunning) await running()
  const nextMailChange = await mailChanges(moved)
  await act('send', moved, { type: 'prompt', text: 'Run it again' })
  await nextMailChange()
  await nextMailChange()
  const woken = resumes()
  await close()

  expect(woken).toBe(2)
})

test('a session whose old end arrives and wins keeps the other computer in its record while the program that moves sessions says that one holds it', async () => {
  const { home, act, moved, holds, record, endsOnTheOldComputer, close } = await movedHere()
  await act('open', moved)
  await holds(macbook.id)
  const heard = await serveChanges(home).listen('cmod/Sessions', { session: moved, part: 'status' })

  await endsOnTheOldComputer()
  await writeFiles(home, { '.claude/sessions/4.json': JSON.stringify({ pid: programPids(home).at(-1), sessionId: moved, cwd: '/work', kind: 'interactive', status: 'busy', startedAt: Date.now() }) })
  await heard()
  const named = await record()
  await close()

  expect(named).toBe(macbook.id)
})
