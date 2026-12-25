import { SessionId } from '@cmodjs/core/src/ids.js'
import { openStore } from '../src/database.js'
import { sessionRecords, sessionsDatabase } from '../src/session-records.js'
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { appendFile, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { capture } from '../src/process.js'
import { cmod, cmodWith, procStartOf, serveChanges, spawned, spawningTestLimitMs, startCmod, temporaryHome, writeFiles } from './cmod.js'
import { closeClients, connected } from './serving.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(closeClients)

const work = (home: string) => join(home, 'work')

const transcriptOf = (home: string) => join(home, `.claude/projects/${work(home).replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`)

const row = (home: string, fields: Readonly<Record<string, unknown>>) => `${JSON.stringify({ cwd: work(home), sessionId: 'worker', timestamp: '2026-12-15T10:00:00.000Z', ...fields })}\n`

const turnOn = (home: string, model: string, uuid: string) => row(home, { type: 'assistant', uuid, message: { role: 'assistant', model, content: [{ type: 'text', text: 'Working on it.' }] } })

const personChose = (home: string, command: string, args: string) => row(home, { type: 'user', uuid: `${command}-${args}`, message: { role: 'user', content: `<command-name>/${command}</command-name>\n            <command-message>${command}</command-message>\n            <command-args>${args}</command-args>` } })

const recordOf = async (home: string, pid: number, status: string) => JSON.stringify({ pid, sessionId: 'worker', cwd: work(home), procStart: await procStartOf(pid), kind: 'interactive', entrypoint: 'cli', status, startedAt: Date.now() - 5_000, statusUpdatedAt: Date.now() })

const hcResuming = async (home: string, next: number, terminal?: { readonly pid: number; readonly labels: Readonly<Record<string, string>> }) => `#!/bin/sh
case "$1" in
  connect) read -r line; case "$line" in *terminal.kill*) printf '%s\\n' "$line" >> "$HOME/hc-kill" ;; esac; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":${terminal === undefined ? '[]' : `[{"address":"t1","pid":${terminal.pid},"labels":${JSON.stringify(terminal.labels)}},{"address":"t9","pid":${next},"labels":{}}]`}}}' ;;
  label) printf '%s\\n' "$@" >> "$HOME/hc-label" ;;
  run)
    printf '%s\\n' "$@" >> "$HOME/hc-args"
    printf '%s' '${await recordOf(home, next, 'idle')}' > "$HOME/.claude/sessions/2.json"
    if [ -p "$HOME/hc-run-held" ]; then echo run > "$HOME/hc-run-reached"; read -r _ < "$HOME/hc-run-held"; rm "$HOME/hc-run-held"; fi
    echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`

async function resumes(home: string): Promise<() => Promise<readonly string[]>> {
  const changes = await serveChanges(home).listen('cmod/Sessions', { session: 'worker', part: 'running' })
  return async () => {
    while (!existsSync(join(home, 'hc-args'))) await changes()
    const args = readFileSync(join(home, 'hc-args'), 'utf8').trimEnd().split('\n')
    return args.slice(args.indexOf('--resume'))
  }
}

const daemonless = `#!/bin/sh
case "$1" in
  agents) echo '[]' ;;
  *) exit 1 ;;
esac
`

const outside = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }

async function worker(status: 'idle' | 'busy' | 'ended', { isOwned, labels, exitRow, chosenAgent }: { readonly chosenAgent?: string; readonly isOwned: boolean; readonly labels?: Readonly<Record<string, string>>; readonly exitRow?: Readonly<Record<string, unknown>> }) {
  const home = await temporaryHome()
  const [current, next] = [exitRow === undefined ? spawned(['sleep', '60']) : spawned(['/bin/sh', '-c', `trap 'printf "%s\\n" '"'"'${row(home, exitRow).trimEnd()}'"'"' >> '"'"'${transcriptOf(home)}'"'"'; exit 0' TERM; while :; do sleep 1; done`]), spawned(['sleep', '60'])]
  await writeFiles(home, {
    'work/.keep': '',
    'bin/hc': await hcResuming(home, next.pid, labels === undefined ? undefined : { pid: current.pid, labels }),
    'bin/claude': daemonless,
    ...(isOwned ? { '.local/share/cmod/processes.json': JSON.stringify({ worker: { openedAt: new Date(Date.now() - 10_000).toISOString() } }) } : {}),
    ...(status === 'ended' ? {} : { '.claude/sessions/1.json': await recordOf(home, current.pid, status) }),
  })
  await writeFiles(home, { [transcriptOf(home).slice(home.length + 1)]: row(home, { type: 'user', uuid: 'u1', origin: { kind: 'human' }, message: { role: 'user', content: 'Port the parser' } }) + turnOn(home, 'claude-opus-5-5', 'a1') })
  if (chosenAgent !== undefined) {
    const store = openStore(join(home, '.local/share/cmod/cmod.sqlite'))
    sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined).choose(SessionId.parse('worker'), { agentType: chosenAgent })
    store.close()
  }
  await startCmod(home, 'serve').waitForOutput('unix:')
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  await cmod(home, 'sessions', 'list', '--running', '--json')
  return { home, current, next, resumed: await resumes(home) }
}

const endProcess = async (home: string, current: ReturnType<typeof spawned>) => {
  const ended = await serveChanges(home).listen('cmod/Sessions', { session: 'worker', part: 'running' })
  current.kill()
  await current.exited
  await rm(join(home, '.claude/sessions/1.json'))
  await ended()
}

test.concurrent('an open that comes while cmod reopens a session for its new model answers with the new process, so a client that opens and then waits never sees the old one end', async () => {
  const { home, next, resumed } = await worker('idle', { isOwned: true })

  await cmodWith(home, outside, 'sessions', 'update', 'worker', '--model', 'sonnet')
  const opened = await cmodWith(home, outside, 'sessions', 'open', 'worker')
  const waited = await cmodWith(home, outside, 'sessions', 'wait', 'worker', '--condition', 'starting,ready,running,waiting', '--timeout', '10s')
  const args = await resumed()

  expect([opened.exitCode, waited.exitCode, waited.stderr]).toEqual([0, 0, ''])
  expect(args.slice(0, 4)).toEqual(['--resume', 'worker', '--model', 'sonnet'])
  expect(next.exitCode).toBe(null)
})

test.concurrent('an update of an idle session cmod opened reopens it at once on the same conversation with the new model and effort', async () => {
  const { home, current, resumed } = await worker('idle', { isOwned: true })

  const updated = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--model', 'sonnet', '--effort', 'medium')
  const args = await resumed()

  expect(updated).toEqual({ exitCode: 0, stdout: 'Updated session worker.\n', stderr: '' })
  expect(current.signalCode).toBe('SIGTERM')
  expect(args.slice(0, 6)).toEqual(['--resume', 'worker', '--model', 'sonnet', '--effort', 'medium'])
})

test.concurrent("an update of an idle session's agent type reopens it at once on the same conversation as that agent", async () => {
  const { home, current, resumed } = await worker('idle', { isOwned: true })

  const updated = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--agent-type', 'jarvis')
  const args = await resumed()

  expect(updated).toEqual({ exitCode: 0, stdout: 'Updated session worker.\n', stderr: '' })
  expect(current.signalCode).toBe('SIGTERM')
  expect(args.slice(0, 4)).toEqual(['--resume', 'worker', '--agent', 'jarvis'])
})

test.concurrent("an update of an ended session's agent type writes it, and the next message resumes it as that agent though it launched as another", async () => {
  const { home, resumed } = await worker('ended', { isOwned: false })
  await appendFile(transcriptOf(home), row(home, { type: 'agent-setting', agentSetting: 'cto' }))

  const updated = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--agent-type', 'jarvis')
  await cmodWith(home, outside, 'sessions', 'send', 'worker', 'Go on')
  const args = await resumed()

  expect(updated).toEqual({ exitCode: 0, stdout: 'Updated session worker.\n', stderr: '' })
  expect(args.slice(0, 4)).toEqual(['--resume', 'worker', '--agent', 'jarvis'])
})

test.concurrent("an open of a session whose chosen agent the transcript does not hold yet runs the chosen agent", async () => {
  const { home, resumed } = await worker('ended', { isOwned: false, chosenAgent: 'jarvis' })
  await appendFile(transcriptOf(home), row(home, { type: 'agent-setting', agentSetting: 'cto' }))

  const opened = await cmodWith(home, outside, 'sessions', 'open', 'worker')
  const args = await resumed()

  expect(opened.exitCode).toBe(0)
  expect(args.slice(0, 4)).toEqual(['--resume', 'worker', '--agent', 'jarvis'])
})

test.concurrent("the list and the next message's resume both take a kept agent choice the transcript does not hold yet", async () => {
  const { home, resumed } = await worker('ended', { isOwned: false, chosenAgent: 'jarvis' })
  await appendFile(transcriptOf(home), row(home, { type: 'agent-setting', agentSetting: 'cto' }))

  const listed = JSON.parse((await cmodWith(home, outside, 'sessions', 'list', '--every-project', '--json')).stdout) as readonly { readonly id: string; readonly agentType?: string }[]
  await cmodWith(home, outside, 'sessions', 'send', 'worker', 'Go on')
  const args = await resumed()

  expect(listed.find(({ id }) => id === 'worker')?.agentType).toBe('jarvis')
  expect(args.slice(0, 4)).toEqual(['--resume', 'worker', '--agent', 'jarvis'])
})

test.concurrent("a session resumes as the agent an update chose, though Claude Code wrote its launch agent after the update", async () => {
  const { home, resumed } = await worker('ended', { isOwned: false })

  await cmodWith(home, outside, 'sessions', 'update', 'worker', '--agent-type', 'jarvis')
  await appendFile(transcriptOf(home), row(home, { type: 'agent-setting', agentSetting: 'cto' }))
  await cmod(home, 'sessions', 'index')
  await cmodWith(home, outside, 'sessions', 'send', 'worker', 'Go on')
  const args = await resumed()

  expect(args.slice(0, 4)).toEqual(['--resume', 'worker', '--agent', 'jarvis'])
})

test.concurrent("a restart of a session the person opened in a herdr-core terminal ends it and resumes it as the agent an update named, though Claude Code writes its old agent as it exits, in a new terminal that carries every label of the old one", async () => {
  const { home, current, resumed } = await worker('idle', { isOwned: false, labels: { 'herdr.tab': 'main' }, exitRow: { type: 'agent-setting', agentSetting: 'engineer' } })

  const updated = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--agent-type', 'jarvis')
  const restarted = await cmodWith(home, outside, 'sessions', 'restart', 'worker')
  const args = await resumed()

  expect([updated.exitCode, restarted.exitCode, restarted.stderr]).toEqual([0, 0, ''])
  expect(await current.exited).toBe(0)
  expect(args.slice(0, 4)).toEqual(['--resume', 'worker', '--agent', 'jarvis'])
  expect(readFileSync(join(home, 'hc-label'), 'utf8').trimEnd().split('\n')).toEqual(['label', 't9', 'herdr.tab=main'])
  expect(readFileSync(join(home, 'hc-kill'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line).params)).toEqual([{ terminal: 't1' }])
})

test.concurrent('a restart asked while an update reopens a session cmod opened joins that reopen, which starts it once, in a new terminal that carries every label of the old one', async () => {
  const { home, current, resumed } = await worker('idle', { isOwned: true, labels: { 'cmod.session': 'worker', 'herdr.tab': 'main' } })
  await capture(['mkfifo', join(home, 'hc-run-reached'), join(home, 'hc-run-held')])
  const client = connected(home, async () => null)

  const updated = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--agent-type', 'jarvis')
  await readFile(join(home, 'hc-run-reached'))
  const restarted = client.request('$/restart', { session: 'worker' }).then(() => 'restarted', (error: Error) => error.message)
  await client.request('cmod/Store.changed', ['mods'])
  await writeFile(join(home, 'hc-run-held'), 'run\n')

  expect([updated.exitCode, await restarted]).toEqual([0, 'restarted'])
  expect(await current.exited).toBe(143)
  expect((await resumed()).slice(0, 4)).toEqual(['--resume', 'worker', '--agent', 'jarvis'])
  expect(readFileSync(join(home, 'hc-args'), 'utf8').split('\n').filter((line) => line === '--resume')).toHaveLength(1)
  expect(readFileSync(join(home, 'hc-label'), 'utf8').trimEnd().split('\n')).toEqual(['label', 't9', 'cmod.session=worker', 'herdr.tab=main'])
  expect(readFileSync(join(home, 'hc-kill'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line).params)).toEqual([{ terminal: 't1' }])
})

test.concurrent("a session's list answers the agent type, model, and effort its record holds as soon as an update writes them, before its process restarts", async () => {
  const { home } = await worker('idle', { isOwned: false })

  await cmodWith(home, outside, 'sessions', 'update', 'worker', '--agent-type', 'jarvis', '--model', 'sonnet', '--effort', 'medium')
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--json', '--every-project')).stdout) as readonly Record<string, unknown>[]

  expect(listed.map(({ id, agentType, model, effort }) => ({ id, agentType, model, effort }))).toEqual([{ id: 'worker', agentType: 'jarvis', model: 'sonnet', effort: 'medium' }])
})

test.concurrent('an update of a session cmod opened in the middle of a turn reopens it with the new model once the turn ends, though the turn wrote rows on the old model after the update', async () => {
  const { home, current, resumed } = await worker('busy', { isOwned: true })

  const updated = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--model', 'sonnet')
  const isRunningAfterUpdate = current.exitCode === null && !existsSync(join(home, 'hc-args'))
  await appendFile(transcriptOf(home), turnOn(home, 'claude-opus-5-5', 'a2') + turnOn(home, 'claude-opus-5-5', 'a3'))
  await writeFile(join(home, '.claude/sessions/1.json'), await recordOf(home, current.pid, 'idle'))
  const args = await resumed()

  expect(updated.exitCode).toBe(0)
  expect(isRunningAfterUpdate).toBe(true)
  expect(args).toEqual(['--resume', 'worker', '--model', 'sonnet'])
})

test.concurrent('an update of a session running in a terminal the person opened leaves it running, says when the model applies, and the next message resumes it on that model though the person ran a turn on the old model', async () => {
  const { home, current, resumed } = await worker('idle', { isOwned: false })

  const updated = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--model', 'sonnet', '--title', 'Parser port')
  const isRunningAfterUpdate = current.exitCode === null
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--json', '--every-project')).stdout) as { id: string; title: string }[]
  await appendFile(transcriptOf(home), turnOn(home, 'claude-opus-5-5', 'a2'))
  await endProcess(home, current)
  const sent = await cmodWith(home, outside, 'sessions', 'send', 'worker', 'Go on')
  const args = await resumed()

  expect(updated).toEqual({ exitCode: 0, stdout: 'Updated session worker. It runs in a terminal you opened, so cmod leaves it running, and it takes model sonnet the next time cmod resumes it.\n', stderr: '' })
  expect(isRunningAfterUpdate).toBe(true)
  expect(listed.map(({ id, title }) => [id, title])).toEqual([['worker', 'Parser port']])
  expect(sent.exitCode).toBe(0)
  expect(args.slice(0, 4)).toEqual(['--resume', 'worker', '--model', 'sonnet'])
})

test.concurrent("a person's /model and /effort in the session after an update win at the next resume, as the newer choice", async () => {
  const { home, current, resumed } = await worker('idle', { isOwned: false })

  await cmodWith(home, outside, 'sessions', 'update', 'worker', '--model', 'sonnet', '--effort', 'low')
  await appendFile(transcriptOf(home), personChose(home, 'model', 'opus') + personChose(home, 'effort', 'high') + turnOn(home, 'claude-opus-5-5', 'a2'))
  await endProcess(home, current)
  await cmodWith(home, outside, 'sessions', 'send', 'worker', 'Go on')
  const args = await resumed()

  expect(args.slice(0, 6)).toEqual(['--resume', 'worker', '--model', 'opus', '--effort', 'high'])
})

test.concurrent('an update of an ended session writes its model and effort, and the next message resumes it on them', async () => {
  const { home, resumed } = await worker('ended', { isOwned: false })

  const updated = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--model', 'sonnet', '--effort', 'medium')
  await cmodWith(home, outside, 'sessions', 'send', 'worker', 'Go on')
  const args = await resumed()

  expect(updated).toEqual({ exitCode: 0, stdout: 'Updated session worker.\n', stderr: '' })
  expect(args.slice(0, 6)).toEqual(['--resume', 'worker', '--model', 'sonnet', '--effort', 'medium'])
})

test.concurrent('a released session that restarts for its new model stays released, so it ends once the new process is ready', async () => {
  const { home, current, next } = await worker('busy', { isOwned: true })

  await cmodWith(home, outside, 'sessions', 'release', 'worker')
  await cmodWith(home, outside, 'sessions', 'update', 'worker', '--model', 'sonnet')
  await writeFile(join(home, '.claude/sessions/1.json'), await recordOf(home, current.pid, 'idle'))
  await next.exited

  expect([current.signalCode, next.signalCode]).toEqual(['SIGTERM', 'SIGTERM'])
})
