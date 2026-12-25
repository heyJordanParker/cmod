import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { methodName, sessionsInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { capture } from '../src/process.js'
import { cmodWith, endOf, serveChanges, spawned, spawningTestLimitMs, temporaryHome, writeFiles } from './cmod.js'
import { closeClients, project, servedFiles, servedHome } from './serving.js'

setDefaultTimeout(spawningTestLimitMs)

afterAll(closeClients)

const runsItsSession = (pid: number) => `id=""; while [ $# -gt 0 ]; do if [ "$1" = "--resume" ]; then id="$2"; fi; shift; done
printf '{"pid":%s,"sessionId":"%s","cwd":"%s","kind":"interactive","status":"idle","startedAt":%s}' ${pid} "$id" "$HOME/work/app" "$(date +%s)000" > "$HOME/.claude/sessions/4.json"
`

type Row = { readonly id: string; readonly title: string; readonly isRunning: boolean; readonly process?: { readonly pid: number } }

async function copying() {
  const home = await servedFiles(await temporaryHome())
  await writeFiles(home, { 'hc-run-effect': runsItsSession(spawned(['sleep', '300']).pid) })
  await capture(['mkfifo', join(home, 'fork-held')])
  const served = await servedHome({}, home)
  const start = (task: object = {}) => served.client.request(methodName(sessionsInterface, 'start'), [{ as: { account: 'app+probe' }, cwd: project(home), prompt: 'Try the other parser.', title: 'Copy', startedBy: 'older', fork: { source: 'ended' }, ...task }]) as Promise<{ readonly id: string }>
  const listed = async () => JSON.parse((await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--every-project', '--json')).stdout) as readonly Row[]
  const row = async (id: string) => (await listed()).find((each) => each.id === id)
  const line = async (id: string) => (await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'list', '--every-project')).stdout.split('\n').find((each) => each.includes(id))
  const changes = (session?: string) => serveChanges(home).listen(sessionsInterface, { ...(session === undefined ? {} : { session }), part: 'running' })
  const launched = () => (existsSync(join(home, 'launches')) ? readFileSync(join(home, 'launches'), 'utf8').split('\n').filter((each) => each.startsWith('resume ')) : [])
  const copies = (refusal = '') => writeFile(join(home, 'fork-held'), refusal)
  // A fork of a conversation the index lacks is copied before its start is answered, so these wait for the index.
  const indexed = await serveChanges(home).listen(sessionsInterface, { part: 'indexed' })
  while ((await row('ended')) === undefined) await indexed()
  return { ...served, start, listed, row, line, changes, launched, copies }
}

test.concurrent('a fork answers with its id before the conversation is copied, shows as starting, and runs once the copy is there', async () => {
  const { home, start, row, line, changes, launched, copies, stop } = await copying()

  const started = await start()
  const whileCopying = await line(started.id)
  const launchedWhileCopying = launched()
  const changed = await changes(started.id)
  await copies()
  let running = await row(started.id)
  while (running?.process === undefined) {
    await changed()
    running = await row(started.id)
  }
  stop()

  expect(whileCopying).toContain('  Copy  (forked from ended)  starting  on ')
  expect(launchedWhileCopying).toEqual([])
  expect(launched()).toEqual([`resume ${started.id} usual`])
  expect(readFileSync(join(home, 'hc-args'), 'utf8').split('\n').filter((arg) => arg === 'Try the other parser.')).toHaveLength(1)
})

test.concurrent('a fork whose copy fails after its answer tells the session that asked for it once, with the reason, and ends as lost', async () => {
  const { home, start, row, launched, copies, mailChanges, stop } = await copying()
  const told = await mailChanges('older')

  const started = await start()
  await copies('the disk is full')
  await told()
  const ended = await row(started.id)
  const mail = JSON.parse((await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'read', 'mail', 'older', '--json')).stdout) as readonly { readonly type: string; readonly text: string }[]
  stop()

  expect(mail.map(({ type, text }) => [type, text])).toEqual([['note', `Session ${started.id} did not start. the disk is full`]])
  expect([endOf(home, started.id), ended, launched()]).toEqual([expect.objectContaining({ endReason: 'lost' }), undefined, []])
})

test.concurrent('a start cmod can refuse is refused at once, and leaves no session behind', async () => {
  const { home, start, listed, stop } = await copying()
  const before = (await listed()).map(({ id }) => id)

  const gone = await start({ cwd: join(home, 'gone'), fork: undefined }).catch((error: unknown) => String(error))
  const profile = await start({ fork: undefined, profile: '.claude/profiles/gone' }).catch((error: unknown) => String(error))
  const after = (await listed()).map(({ id }) => id)
  stop()

  expect([gone, profile]).toEqual([expect.stringContaining('has no folder'), expect.stringContaining('has no profile .claude/profiles/gone')])
  expect(after).toEqual(before)
})

test.concurrent('a session ended while its conversation is still being copied never starts', async () => {
  const { home, start, changes, launched, copies, act, stop } = await copying()

  const started = await start()
  await act('end', started.id)
  const settled = await changes(started.id)
  await copies()
  await settled()
  stop()

  expect([endOf(home, started.id), launched(), existsSync(join(home, 'hc-args'))]).toEqual([expect.objectContaining({ endReason: 'end' }), [], false])
})

test.concurrent('a session ended while herdr-core opens its terminal has that terminal killed', async () => {
  const { home, start, changes, copies, act, stop } = await copying()
  await writeFiles(home, {
    'hc-run-effect': 'echo > "$HOME/terminal-opening"; cat "$HOME/terminal-held"\n',
    'hc-kill-answer': `printf '%s\\n' "$1" >> "$HOME/hc-kill"; echo '{"jsonrpc":"2.0","id":1,"result":{}}'\n`,
  })
  await capture(['mkfifo', join(home, 'terminal-opening'), join(home, 'terminal-held')])

  const started = await start()
  await copies()
  await readFile(join(home, 'terminal-opening'))
  await act('end', started.id)
  const settled = await changes(started.id)
  await writeFile(join(home, 'terminal-held'), '')
  await settled()
  stop()

  expect((JSON.parse(readFileSync(join(home, 'hc-kill'), 'utf8')) as { readonly params: unknown }).params).toEqual({ terminal: 't9' })
})

test.concurrent('a start cmod serve stops in the middle of tells the session that asked for it once the next cmod serve runs', async () => {
  const { home, start, stop, exited } = await copying()
  const started = await start()
  stop('SIGKILL')
  await exited

  const next = await servedHome({}, home)
  const told = await next.mailChanges('older')
  const notes = async () => (JSON.parse((await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'read', 'mail', 'older', '--json')).stdout) as readonly { readonly text: string }[]).map(({ text }) => text)
  let mail = await notes()
  while (mail.length === 0) {
    await told()
    mail = await notes()
  }
  next.stop()

  expect(mail).toEqual([`Session ${started.id} did not start. cmod serve stopped before its program started, so start it again.`])
})
