import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { appendFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { cmod, deleteTemporaryHomes, procStartOf, serveChanges, spawned, spawningTestLimitMs, startCmod, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const work = (home: string) => join(home, 'work')

const transcriptOf = (home: string) => join(home, `.claude/projects/${work(home).replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`)

const row = (home: string, fields: Readonly<Record<string, unknown>>) => `${JSON.stringify({ cwd: work(home), sessionId: 'worker', timestamp: '2026-12-15T10:00:00.000Z', ...fields })}\n`

const turnOn = (home: string, model: string, uuid: string) => row(home, { type: 'assistant', uuid, message: { role: 'assistant', model, content: [{ type: 'text', text: 'Working on it.' }] } })

const personChose = (home: string, command: string, args: string) => row(home, { type: 'user', uuid: `${command}-${args}`, message: { role: 'user', content: `<command-name>/${command}</command-name>\n            <command-message>${command}</command-message>\n            <command-args>${args}</command-args>` } })

const recordOf = async (home: string, pid: number, status: string) => JSON.stringify({ pid, sessionId: 'worker', cwd: work(home), procStart: await procStartOf(pid), kind: 'interactive', entrypoint: 'cli', status, startedAt: Date.now() - 5_000, statusUpdatedAt: Date.now() })

const hcResuming = async (home: string, next: number) => `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run)
    printf '%s\\n' "$@" >> "$HOME/hc-args"
    printf '%s' '${await recordOf(home, next, 'idle')}' > "$HOME/.claude/sessions/2.json"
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

async function worker(status: 'idle' | 'busy' | 'ended', { isOwned }: { readonly isOwned: boolean }) {
  const home = await temporaryHome()
  const [current, next] = [spawned(['sleep', '60']), spawned(['sleep', '60'])]
  await writeFiles(home, {
    'work/.keep': '',
    'bin/hc': await hcResuming(home, next.pid),
    ...(isOwned ? { '.local/share/cmod/processes.json': JSON.stringify({ worker: { openedAt: new Date(Date.now() - 10_000).toISOString() } }) } : {}),
    ...(status === 'ended' ? {} : { '.claude/sessions/1.json': await recordOf(home, current.pid, status) }),
  })
  await writeFiles(home, { [transcriptOf(home).slice(home.length + 1)]: row(home, { type: 'user', uuid: 'u1', origin: { kind: 'human' }, message: { role: 'user', content: 'Port the parser' } }) + turnOn(home, 'claude-opus-5-5', 'a1') })
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  await startCmod(home, 'serve').waitForOutput('unix:')
  await cmod(home, 'sessions', 'list', '--running', '--json')
  return { home, current, resumed: await resumes(home) }
}

const endProcess = async (home: string, current: ReturnType<typeof spawned>) => {
  const ended = await serveChanges(home).listen('cmod/Sessions', { session: 'worker', part: 'running' })
  current.kill()
  await current.exited
  await rm(join(home, '.claude/sessions/1.json'))
  await ended()
}

test.concurrent('an update of an idle session cmod opened reopens it at once on the same conversation with the new model and effort', async () => {
  const { home, current, resumed } = await worker('idle', { isOwned: true })

  const updated = await cmod(home, 'sessions', 'update', 'worker', '--model', 'sonnet', '--effort', 'medium')
  const args = await resumed()

  expect(updated).toEqual({ exitCode: 0, stdout: 'Updated session worker.\n', stderr: '' })
  expect(current.signalCode).toBe('SIGTERM')
  expect(args.slice(0, 6)).toEqual(['--resume', 'worker', '--model', 'sonnet', '--effort', 'medium'])
})

test.concurrent('an update of a session cmod opened in the middle of a turn reopens it with the new model once the turn ends, though the turn wrote rows on the old model after the update', async () => {
  const { home, current, resumed } = await worker('busy', { isOwned: true })

  const updated = await cmod(home, 'sessions', 'update', 'worker', '--model', 'sonnet')
  const isRunningAfterUpdate = current.exitCode === null && !existsSync(join(home, 'hc-args'))
  await appendFile(transcriptOf(home), turnOn(home, 'claude-opus-5-5', 'a2') + turnOn(home, 'claude-opus-5-5', 'a3'))
  await writeFile(join(home, '.claude/sessions/1.json'), await recordOf(home, current.pid, 'idle'))
  const args = await resumed()

  expect(updated.exitCode).toBe(0)
  expect(isRunningAfterUpdate).toBe(true)
  expect(args).toEqual(['--resume', 'worker', '--model', 'sonnet'])
})

test.concurrent('an update of a session running in a terminal the person opened leaves it running, says when the model applies, and the next open takes it though the person ran a turn on the old model', async () => {
  const { home, current, resumed } = await worker('idle', { isOwned: false })

  const updated = await cmod(home, 'sessions', 'update', 'worker', '--model', 'sonnet', '--title', 'Parser port')
  const isRunningAfterUpdate = current.exitCode === null
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--json', '--every-project')).stdout) as { id: string; title: string }[]
  await appendFile(transcriptOf(home), turnOn(home, 'claude-opus-5-5', 'a2'))
  await endProcess(home, current)
  const opened = await cmod(home, 'sessions', 'open', 'worker')
  const args = await resumed()

  expect(updated).toEqual({ exitCode: 0, stdout: 'Updated session worker. It runs in a terminal you opened, so cmod leaves it running, and it takes model sonnet the next time cmod resumes it.\n', stderr: '' })
  expect(isRunningAfterUpdate).toBe(true)
  expect(listed.map(({ id, title }) => [id, title])).toEqual([['worker', 'Parser port']])
  expect(opened.exitCode).toBe(0)
  expect(args.slice(0, 4)).toEqual(['--resume', 'worker', '--model', 'sonnet'])
})

test.concurrent("a person's /model and /effort in the session after an update win at the next open, as the newer choice", async () => {
  const { home, current, resumed } = await worker('idle', { isOwned: false })

  await cmod(home, 'sessions', 'update', 'worker', '--model', 'sonnet', '--effort', 'low')
  await appendFile(transcriptOf(home), personChose(home, 'model', 'opus') + personChose(home, 'effort', 'high') + turnOn(home, 'claude-opus-5-5', 'a2'))
  await endProcess(home, current)
  await cmod(home, 'sessions', 'open', 'worker')
  const args = await resumed()

  expect(args.slice(0, 6)).toEqual(['--resume', 'worker', '--model', 'opus', '--effort', 'high'])
})

test.concurrent('an update of an ended session writes its model and effort, and the next open resumes it on them', async () => {
  const { home, resumed } = await worker('ended', { isOwned: false })

  const updated = await cmod(home, 'sessions', 'update', 'worker', '--model', 'sonnet', '--effort', 'medium')
  await cmod(home, 'sessions', 'open', 'worker')
  const args = await resumed()

  expect(updated).toEqual({ exitCode: 0, stdout: 'Updated session worker.\n', stderr: '' })
  expect(args.slice(0, 6)).toEqual(['--resume', 'worker', '--model', 'sonnet', '--effort', 'medium'])
})
