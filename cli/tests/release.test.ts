import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { claudeCodeHarness } from '@cmodjs/core/src/records.js'
import { HarnessId, nativeOf, SessionId } from '@cmodjs/core/src/ids.js'
import { releasePolicyOf } from '@cmodjs/core/src/runtime/release-policy.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import type { SessionEnd } from '@cmodjs/core/src/session/session.js'
import { releaseIdle, unreachedGraceMs, watchUnreached, type Launch, type ReleaseWatch } from '../src/serve.js'
import type { Running } from '../src/running.js'
import { connectRpc } from '@cmodjs/core/src/runtime/rpc.js'
import { stoppedClock } from '@cmodjs/core/src/testing/fake-serve.js'
import { cmod, cmodWith, deleteTemporaryHomes, endOf, fakeHarness, fakeSession, serveChanges, spawned, spawningTestLimitMs, startCmod, startCmodWith, procStartOf, temporaryHome, writeFiles } from './cmod.js'
import { claudeAnswering, cmodPluginListed } from './fake-programs.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const readyAt = Date.parse('2026-12-07T10:00:00.000Z')
const startedAt = readyAt - 3_600_000
const [owned, person] = [SessionId.parse('owned'), SessionId.parse('person')]

const entryOf = (session: SessionId): Running => ({ session, native: nativeOf(HarnessId.parse(claudeCodeHarness), session), cwd: '/work', pid: 7, startedAt: new Date(startedAt).toISOString(), status: 'ready', hasBackgroundWork: false, isHosted: false })

const dataOf = (session: SessionId): SessionData => ({
  id: session,
  title: '',
  project: '/work',
  cwd: '/work',
  model: '',
  harness: claudeCodeHarness,
  isHeadless: false,
  metadata: {},
  startedAt: '',
  lastAt: '',
  isRunning: true,
  process: { pid: 7, startedAt: new Date(startedAt).toISOString(), status: 'ready', statusSince: new Date(readyAt).toISOString(), hasBackgroundWork: false },
})

function watching(options: Record<string, unknown>, launches: readonly Launch[]) {
  const stopped: string[] = []
  const forgotten: string[] = []
  const ends: SessionEnd[] = []
  let now = readyAt
  const watch: ReleaseWatch = {
    now: () => now,
    launches: () => launches,
    forget: (launch) => void forgotten.push(launch.session),
    entries: () => [owned, person].map(entryOf),
    isAlive: () => false,
    chosen: () => [],
    isBranch: () => false,
    policy: async () => releasePolicyOf({ releaseIdleAfter: '2m', ...options }),
    read: async (session) => dataOf(session),
    shownAt: () => undefined,
    touchedAt: () => undefined,
    hasDraft: async () => false,
    stop: async (session, end) => void (stopped.push(session), ends.push(end)),
  }
  return { watch, stopped, forgotten, ends, advance: (ms: number) => void (now += ms) }
}

const launchOf = (session: SessionId, fields: Partial<Launch> = {}): Launch => ({ session, openedAt: new Date(startedAt).toISOString(), harness: claudeCodeHarness, cwd: '/work', pid: 7, ...fields })

const opened = [launchOf(owned)]

test('releaseIdle ends a process cmod opened once it has been ready for releaseIdleAfter with the end reason idle, and leaves one cmod did not open running', async () => {
  const { watch, stopped, ends, advance } = watching({}, opened)

  advance(119_000)
  expect(await releaseIdle(watch)).toEqual([])
  advance(1_000)
  expect(await releaseIdle(watch)).toEqual([owned])

  expect(stopped).toEqual([owned])
  expect(ends).toEqual([{ reason: 'idle', at: new Date(readyAt + 120_000).toISOString(), exitCode: null, signal: null }])
})

test('releaseIdle ends a mail branch the moment its turn is over, though a consumer wrote a day-long release policy for it, and leaves a session of that policy running', async () => {
  const { watch, stopped } = watching({}, [launchOf(owned), launchOf(person, { pid: 7 })])
  const day = { idleAfterMs: 86_400_000, holdWhileShownMs: 90_000, maxBackgroundHoldMs: 14_400_000 }

  expect(await releaseIdle({ ...watch, isBranch: (session) => session === owned, read: async (session) => ({ ...dataOf(session), release: day }) })).toEqual([owned])
  expect(stopped).toEqual([owned])
})

test('releaseIdle forgets the launch of a process that is gone, where a different process now runs the session', async () => {
  const gone = watching({}, opened)

  expect(await releaseIdle({ ...gone.watch, entries: () => [{ ...entryOf(owned), pid: 8 }] })).toEqual([])
  expect(gone.forgotten).toEqual([owned])
})

test("releaseIdle keeps the launch of a process that still runs while Claude Code's record of it is missing", async () => {
  const { watch, forgotten } = watching({}, opened)

  await releaseIdle({ ...watch, entries: () => [], isAlive: (pid) => pid === 7 })

  expect(forgotten).toEqual([])
})

test('releaseIdle releases a session cmod did not open once it has been idle for a day, and keeps it running before', async () => {
  const { watch, stopped, advance } = watching({ releaseIdleAfter: '24h' }, [])
  const inTerminal = { ...entryOf(person), pid: 8 }

  advance(24 * 3_600_000 - 1_000)
  expect(await releaseIdle({ ...watch, entries: () => [inTerminal] })).toEqual([])
  advance(1_000)
  expect(await releaseIdle({ ...watch, entries: () => [inTerminal] })).toEqual([person])
  expect(stopped).toEqual([person])
})

test('releaseIdle never releases a pinned session, and releases a resting one five minutes after it was ready', async () => {
  const { watch, stopped, advance } = watching({ releaseIdleAfter: '24h' }, [])
  const pinned = { ...watch, entries: () => [entryOf(person)], read: async (session: SessionId) => ({ ...dataOf(session), pinned: true }) }
  const resting = { ...watch, entries: () => [entryOf(person)], read: async (session: SessionId) => ({ ...dataOf(session), resting: true }) }

  advance(30 * 24 * 3_600_000)
  expect(await releaseIdle(pinned)).toEqual([])
  expect(stopped).toEqual([])
  expect(await releaseIdle(resting)).toEqual([person])
})

test('releaseIdle keeps a session whose prompt box holds typed text running, and releases it once the box is empty', async () => {
  const { watch, stopped, advance } = watching({}, opened)
  let isTyping = true
  const typing: ReleaseWatch = { ...watch, hasDraft: async () => isTyping }
  advance(120_000)

  expect(await releaseIdle(typing)).toEqual([])
  expect(stopped).toEqual([])
  isTyping = false
  expect(await releaseIdle(typing)).toEqual([owned])
})

test('a session cmod did not open sleeps by the release policy set for it', async () => {
  const { watch, stopped, advance } = watching({}, [])
  const chosen = { ...watch, entries: () => [entryOf(person)], chosen: () => [person], read: async (session: SessionId) => ({ ...dataOf(session), release: releasePolicyOf({ releaseIdleAfter: '5m' }) }) }

  advance(299_000)
  expect(await releaseIdle(chosen)).toEqual([])
  advance(1_000)
  expect(await releaseIdle(chosen)).toEqual([person])

  expect(stopped).toEqual([person])
})

test('cmod options set cmod releaseIdleAfter never keeps an idle owned process, and the policy cmod serve reads is the one cmod options get prints', async () => {
  const home = await temporaryHome()
  const declared = (await Bun.file(join(import.meta.dir, '..', '..', '.claude-plugin', 'plugin.json')).json()) as { userConfig: Record<string, unknown> }
  const configuring = `#!/bin/sh
case "$*" in
  "plugin configure "*" --values-stdin --json") exec "${process.execPath}" -e '
    const path = process.env.HOME + "/.claude/settings.json"
    const settings = await Bun.file(path).json()
    const config = settings.pluginConfigs[process.argv.at(-1)]
    config.options = { ...config.options, ...JSON.parse(await Bun.stdin.text()) }
    await Bun.write(path, JSON.stringify(settings))
  ' "$3" ;;
  *) exec "$HOME/bin/claude-listing" "$@" ;;
esac
`
  await writeFiles(home, {
    'bin/claude': configuring,
    'bin/claude-listing': claudeAnswering([{ ...cmodPluginListed[0], installPath: join(home, 'plugins/cmod') }]),
    'plugins/cmod/.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod', version: '1.0.0', userConfig: declared.userConfig }),
    '.claude/settings.json': JSON.stringify({ pluginConfigs: { 'cmod@cmod': { options: {} } } }),
  })
  const before = JSON.parse((await cmod(home, 'options', 'get', 'cmod', '--json')).stdout) as { person: Record<string, unknown> }

  const set = await cmod(home, 'options', 'set', 'cmod', 'releaseIdleAfter', 'never')
  const after = JSON.parse((await cmod(home, 'options', 'get', 'cmod', '--json')).stdout) as { person: Record<string, unknown> }
  const { watch, stopped } = watching(after.person, opened)

  expect([Object.keys(declared.userConfig), before.person, set.exitCode, after.person]).toEqual([['releaseIdleAfter', 'releaseHoldWhileShown', 'releaseMaxBackgroundHold', 'releaseRestingAfter'], {}, 0, { releaseIdleAfter: 'never' }])
  expect(await releaseIdle({ ...watch, now: () => readyAt + 24 * 3_600_000 })).toEqual([])
  expect(stopped).toEqual([])
})

const ownedFile = (home: string) => join(home, '.local/share/cmod/harness-fake/owned.json')

async function ownedHome() {
  const home = await temporaryHome()
  await fakeSession(home, 'owned', { status: 'running', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await writeFiles(home, {
    'work/.keep': '',
    '.local/share/cmod/processes.json': JSON.stringify({ owned: { openedAt: new Date(Date.now() - 10_000).toISOString() } }),
  })
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.waitForOutput('unix:')
  await cmod(home, 'sessions', 'list', '--running', '--json')
  return { home, endings: await serveChanges(home).listen('cmod/Sessions', { session: 'owned', part: 'running' }), statuses: await serveChanges(home).listen('cmod/Sessions', { session: 'owned', part: 'status' }) }
}

test('cmod sessions release on a session cmod opened ends it once its status is ready, and refuses a session cmod did not open', async () => {
  const { home, endings } = await ownedHome()
  await fakeSession(home, 'person', { status: 'ready', pid: process.pid, startedAt: new Date(Date.now() - 5_000).toISOString() })

  const refused = await cmod(home, 'sessions', 'release', 'person')
  const released = await cmod(home, 'sessions', 'release', 'owned')

  expect(refused.stderr).toContain('runs in a process cmod did not open')
  expect(released.stdout).toContain('releases once it is ready')
  expect(existsSync(ownedFile(home))).toBe(true)

  await fakeSession(home, 'owned', { status: 'ready', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await endings()

  expect(existsSync(ownedFile(home))).toBe(false)
})

test("cmod sessions release records the end reason release with the caller once the session's process is stopped, and not before", async () => {
  const { home } = await ownedHome()
  const socket = join(home, '.local/share/cmod/serve.sock')
  const plugin = connectRpc({
    call: async (path, init) => {
      const answer = await fetch(`http://localhost${path}`, { method: init.method, ...(init.body === undefined ? {} : { body: init.body, headers: { 'content-type': 'application/json' } }), unix: socket } as RequestInit)
      return { status: answer.status, text: await answer.text() }
    },
    handle: async () => null,
    clock: stoppedClock,
  })
  await plugin.request('$/registerSession', { session: 'owned', project: home, cwd: join(home, 'work') })
  await plugin.request('$/status', { session: 'owned', status: 'busy' })
  const changes = await serveChanges(home).listen('cmod/Sessions', { session: 'owned', part: 'running' })
  const stopped = async (): Promise<void> => {
    await changes()
    if ((endOf(home, 'owned') as { readonly endReason: string | null }).endReason === null) return stopped()
  }

  await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'release', 'owned')
  const before = endOf(home, 'owned')
  await fakeSession(home, 'owned', { status: 'ready', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await stopped()
  const after = endOf(home, 'owned')
  await plugin.close()

  expect(before).toEqual({ endReason: null, endedBy: null, exitCode: null, exitSignal: null })
  expect(after).toEqual({ endReason: 'release', endedBy: 'sessions', exitCode: null, exitSignal: null })
})

test('cmod sessions release stops every copy of a session Claude Code runs in two processes with SIGTERM, never only the first', async () => {
  const home = await temporaryHome()
  const copies = [spawned(['sleep', '60']), spawned(['sleep', '60'])]
  await writeFiles(home, {
    'work/.keep': '',
    '.local/share/cmod/processes.json': JSON.stringify({ twin: { openedAt: new Date(Date.now() - 10_000).toISOString() } }),
    ...Object.fromEntries(await Promise.all(copies.map(async (copy, index) => [`.claude/sessions/${index + 1}.json`, JSON.stringify({ pid: copy.pid, sessionId: 'twin', cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now() - 5_000, statusUpdatedAt: Date.now() })]))),
  })
  await startCmod(home, 'serve').waitForOutput('unix:')
  await cmod(home, 'sessions', 'list', '--running', '--json')

  await cmod(home, 'sessions', 'release', 'twin')
  await Promise.all(copies.map((copy) => copy.exited))

  expect(copies.map((copy) => copy.signalCode)).toEqual(['SIGTERM', 'SIGTERM'])
})

test("cmod sessions release stops a session whose herdr-core terminal removes itself as its program ends, and a release that fails leaves the next one working", async () => {
  const home = await temporaryHome()
  const [removed, stuck, plain] = [spawned(['sleep', '60']), spawned(['sleep', '60']), spawned(['sleep', '60'])]
  const sessions = { removed, stuck, plain }
  const openedAt = new Date(Date.now() - 10_000).toISOString()
  await writeFiles(home, {
    'work/.keep': '',
    '.local/share/cmod/processes.json': JSON.stringify(Object.fromEntries(Object.keys(sessions).map((session) => [session, { openedAt }]))),
    'hc-terminals.json': JSON.stringify({ jsonrpc: '2.0', id: 1, result: { terminals: [{ address: 't1', pid: removed.pid }, { address: 't2', pid: stuck.pid }] } }),
    'hc-kill-answer': `case "$1" in *'"t1"'*) kill ${removed.pid}; echo '{"jsonrpc":"2.0","id":1,"error":{"code":-32000,"message":"t1 was removed","data":{"kind":"not_found"}}}' ;; *) echo '{"jsonrpc":"2.0","id":1,"error":{"code":-32000,"message":"t2 is busy","data":{"kind":"internal"}}}' ;; esac`,
    ...Object.fromEntries(await Promise.all(Object.entries(sessions).map(async ([session, copy], index) => [`.claude/sessions/${index + 1}.json`, JSON.stringify({ pid: copy.pid, sessionId: session, cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now() - 5_000, statusUpdatedAt: Date.now() })]))),
  })
  await startCmod(home, 'serve').waitForOutput('unix:')
  await cmod(home, 'sessions', 'list', '--running', '--json')

  const releasedRemoved = await cmod(home, 'sessions', 'release', 'removed')
  const releasedStuck = await cmod(home, 'sessions', 'release', 'stuck')
  const releasedPlain = await cmod(home, 'sessions', 'release', 'plain')
  await Promise.all([removed.exited, plain.exited])

  expect([releasedRemoved.exitCode, releasedStuck.exitCode, releasedPlain.exitCode]).toEqual([0, 1, 0])
  expect(releasedStuck.stderr).toBe("cmod sessions: herdr-core's terminal.kill: t2 is busy\n")
  expect([removed.signalCode, plain.signalCode]).toEqual(['SIGTERM', 'SIGTERM'])
})

test('cmod sessions wait --condition ended returns as soon as a release stopped the process, though no file Claude Code keeps changed', async () => {
  const home = await temporaryHome()
  const copy = spawned(['sleep', '60'])
  await writeFiles(home, {
    'work/.keep': '',
    '.local/share/cmod/processes.json': JSON.stringify({ lone: { openedAt: new Date(Date.now() - 10_000).toISOString() } }),
    [`.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}/lone.jsonl`]: `${JSON.stringify({ type: 'user', uuid: 'u1', timestamp: new Date().toISOString(), cwd: join(home, 'work'), message: { role: 'user', content: 'Wait for me' } })}\n`,
    '.claude/sessions/1.json': JSON.stringify({ pid: copy.pid, sessionId: 'lone', cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now() - 5_000, statusUpdatedAt: Date.now() }),
  })
  await startCmod(home, 'serve').waitForOutput('unix:')
  await cmod(home, 'sessions', 'list', '--running', '--json')

  const waiting = cmod(home, 'sessions', 'wait', 'lone', '--condition', 'ended', '--timeout', '5s')
  await cmod(home, 'sessions', 'wait', 'lone', '--condition', 'ready', '--timeout', '5s')
  await cmod(home, 'sessions', 'release', 'lone')
  const waited = await waiting

  expect(waited).toEqual({ exitCode: 0, stdout: 'Session lone reached ended.\n', stderr: '' })
})

test('cmod sessions wait --condition ended returns within seconds of a Claude Code process that died, though its record stays and no file changes', async () => {
  const home = await temporaryHome()
  const copy = spawned(['sleep', '60'])
  await writeFiles(home, {
    'work/.keep': '',
    [`.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}/killed.jsonl`]: `${JSON.stringify({ type: 'user', uuid: 'u1', timestamp: new Date().toISOString(), cwd: join(home, 'work'), message: { role: 'user', content: 'Wait for me' } })}\n`,
    '.claude/sessions/1.json': JSON.stringify({ pid: copy.pid, sessionId: 'killed', cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now() - 5_000, statusUpdatedAt: Date.now() }),
  })
  await startCmod(home, 'serve').waitForOutput('unix:')
  await cmod(home, 'sessions', 'wait', 'killed', '--condition', 'ready', '--timeout', '5s')

  const waiting = cmod(home, 'sessions', 'wait', 'killed', '--condition', 'ended', '--timeout', '4s')
  await cmod(home, 'sessions', 'wait', 'killed', '--condition', 'ready', '--timeout', '5s')
  process.kill(copy.pid, 'SIGKILL')

  expect(await waiting).toEqual({ exitCode: 0, stdout: 'Session killed reached ended.\n', stderr: '' })
  expect(existsSync(join(home, '.claude/sessions/1.json'))).toBe(true)
})

test('a prompt sent to a session after release asked for it runs first, and the release ends the process once the session is ready', async () => {
  const { home, endings } = await ownedHome()

  await cmod(home, 'sessions', 'release', 'owned')
  expect((await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'send', 'owned', 'One more thing.')).exitCode).toBe(0)
  expect(existsSync(ownedFile(home))).toBe(true)
  await fakeSession(home, 'owned', { status: 'ready', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await endings()

  expect(existsSync(ownedFile(home))).toBe(false)
  expect(endOf(home, 'owned')).toMatchObject({ endReason: 'release', endedBy: 'sessions' })
})

const hcResuming = (home: string) => `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run)
    printf '%s\\n' "$@" >> "$HOME/hc-args"
    previous=""
    for arg; do
      [ "$previous" = --resume ] && session="$arg"
      previous="$arg"
    done
    printf '{"pid":${process.pid},"sessionId":"%s","cwd":"${join(home, 'work')}","kind":"interactive","entrypoint":"cli","status":"idle","startedAt":%s}' "$session" "$(date +%s)000" > "$HOME/.claude/sessions/777.json"
    echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  get) echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`

const endedTranscript = (home: string) => `${JSON.stringify({ type: 'user', cwd: join(home, 'work'), sessionId: 'ended', timestamp: '2026-12-07T09:00:00.000Z', uuid: 'row-1', message: { role: 'user', content: 'Fix the login test' } })}\n`

const transcriptPath = (home: string) => `.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}/ended.jsonl`

test('cmod sessions open on an ended session resumes it, and its process reads isOwned: true', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/hc': hcResuming(home), 'work/.keep': '', [transcriptPath(home)]: endedTranscript(home) })
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')

  const opening = await cmod(home, 'sessions', 'open', 'ended')
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { id: string; process: { isOwned: boolean; id: string } }[]

  expect(opening.stdout).toContain('opened by cmod')
  expect(listed.map(({ id, process: running }) => [id, running.isOwned])).toEqual([['ended', true]])
  expect(listed[0]?.process.id).toMatch(/^\d+@\S+$/)
  expect(await readFile(join(home, 'hc-args'), 'utf8')).toContain('--resume\nended')
  await rm(join(home, '.claude/sessions/777.json'))
})

test('cmod sessions open returns once herdr-core runs Claude Code, before Claude Code records itself, and the process keeps its id once Claude Code records it', async () => {
  const home = await temporaryHome()
  const copy = spawned(['sleep', '60'])
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t9","pid":${copy.pid}}]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
    'work/.keep': '',
    [transcriptPath(home)]: endedTranscript(home),
  })
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  await startCmod(home, 'serve').waitForOutput('unix:')

  const opening = await cmod(home, 'sessions', 'open', 'ended')
  const openedId = /process (\S+), starting/.exec(opening.stdout)?.[1] ?? 'none'
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: copy.pid, sessionId: 'ended', cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now(), statusUpdatedAt: Date.now() }) })
  await cmod(home, 'sessions', 'wait', 'ended', '--condition', 'ready', '--timeout', '5s')
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { id: string; process: { id: string } }[]

  expect(opening.exitCode).toBe(0)
  expect(openedId).toStartWith(`${copy.pid}@`)
  expect(listed.map(({ id, process: running }) => [id, running.id])).toEqual([['ended', openedId]])
})

test('a session cmod sessions open resumed reads as ended once its process runs another session, as after /clear, and the process reads as that session', async () => {
  const home = await temporaryHome()
  const copy = spawned(['sleep', '60'])
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t9","pid":${copy.pid}}]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
    'work/.keep': '',
    [transcriptPath(home)]: endedTranscript(home),
  })
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  await startCmod(home, 'serve').waitForOutput('unix:')

  await cmod(home, 'sessions', 'open', 'ended')
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: copy.pid, sessionId: 'cleared', cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now(), statusUpdatedAt: Date.now() }) })
  await cmod(home, 'sessions', 'wait', 'cleared', '--condition', 'ready', '--timeout', '5s')
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { id: string }[]

  expect(listed.map(({ id }) => id)).toEqual(['cleared'])
})

test('a wait right after cmod sessions open reads the process open started as starting, before Claude Code records itself', async () => {
  const home = await temporaryHome()
  const copy = spawned(['sleep', '60'])
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t9","pid":${copy.pid}}]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
    'work/.keep': '',
    [transcriptPath(home)]: endedTranscript(home),
  })
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  await startCmod(home, 'serve').waitForOutput('unix:')

  await cmod(home, 'sessions', 'open', 'ended')
  const waited = await cmod(home, 'sessions', 'wait', 'ended', '--condition', 'starting,ready,running,waiting', '--timeout', '5s')
  const read = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { id: string; process: { status: string } }[]

  expect([waited.exitCode, waited.stdout.trim()]).toEqual([0, 'Session ended reached starting.'])
  expect(read.map(({ id, process: running }) => [id, running.status])).toEqual([['ended', 'starting']])
})

test('cmod sessions update --pinned and --resting keep the marks across a serve restart, list shows them, and false clears them', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'work/.keep': '', [transcriptPath(home)]: endedTranscript(home) })
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  const first = startCmod(home, 'serve')
  await first.waitForOutput('unix:')
  const marksOf = async () => {
    const [found] = JSON.parse((await cmod(home, 'sessions', 'list', '--every-project', '--json')).stdout) as { pinned: boolean; resting: boolean }[]
    return [found?.pinned, found?.resting]
  }

  const before = await marksOf()
  const updated = await cmod(home, 'sessions', 'update', 'ended', '--pinned', 'true', '--resting', 'true')
  first.child.kill()
  await first.done
  await startCmod(home, 'serve').waitForOutput('unix:')
  const kept = await marksOf()
  await cmod(home, 'sessions', 'update', 'ended', '--pinned', 'false', '--resting', 'false')

  expect(updated.exitCode).toBe(0)
  expect([before, kept, await marksOf()]).toEqual([[false, false], [true, true], [false, false]])
})

test('cmod sessions update --release keeps a policy in cmod serve across its restart and writes nothing into the transcript, list shows it merged over the global one, and null drops it', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'work/.keep': '', [transcriptPath(home)]: endedTranscript(home) })
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  const first = startCmod(home, 'serve')
  await first.waitForOutput('unix:')
  const releaseOf = async () => (JSON.parse((await cmod(home, 'sessions', 'list', '--every-project', '--json')).stdout) as { release: unknown }[])[0]?.release

  const updated = await cmod(home, 'sessions', 'update', 'ended', '--release', '{"idleAfterMs":"never"}')
  first.child.kill()
  await first.done
  await startCmod(home, 'serve').waitForOutput('unix:')
  const kept = await releaseOf()
  const transcript = await readFile(join(home, transcriptPath(home)), 'utf8')
  await cmod(home, 'sessions', 'update', 'ended', '--release', 'null')

  expect(updated.exitCode).toBe(0)
  expect(kept).toEqual({ idleAfterMs: 'never', holdWhileShownMs: 90_000, maxBackgroundHoldMs: 14_400_000, restingAfterMs: 300_000 })
  expect(transcript).toBe(endedTranscript(home))
  expect(await releaseOf()).toEqual({ idleAfterMs: 86_400_000, holdWhileShownMs: 90_000, maxBackgroundHoldMs: 14_400_000, restingAfterMs: 300_000 })
})

test("a session whose process runs but whose cmod plugin has reached no cmod serve for 5 minutes is told once, and again only after its plugin came back and was lost again", () => {
  const unreached = watchUnreached(unreachedGraceMs)
  const reached = new Set<SessionId>()
  const at = (minutes: number) => unreached(readyAt + minutes * 60_000, [owned, person], (session) => reached.has(session))
  reached.add(person)

  const told = [at(0), at(4), at(5), at(6)]
  reached.add(owned)
  const back = at(7)
  reached.delete(owned)
  const lostAgain = [at(8), at(13)]

  expect(told).toEqual([[], [], [owned], []])
  expect(back).toEqual([])
  expect(lostAgain).toEqual([[], [owned]])
})

test('a session cmod opened is released by its idle policy once its own turns stop, though mail keeps arriving for it', async () => {
  const home = await temporaryHome()
  const before = new Date(Date.now() - 3_600_000).toISOString()
  await fakeSession(home, 'owned', { status: 'ready', startedAt: before })
  await writeFiles(home, { 'work/.keep': '', '.local/share/cmod/processes.json': JSON.stringify({ owned: { openedAt: before } }) })
  await startCmodWith(home, fakeHarness, 'serve').waitForOutput('unix:')
  await cmod(home, 'sessions', 'list', '--running', '--json')
  await cmod(home, 'sessions', 'update', 'owned', '--release', '{"idleAfterMs":1000}')
  const endings = await serveChanges(home).listen('cmod/Sessions', { session: 'owned', part: 'running' })
  const released = endings().then(() => true)
  const sendEvent = () => cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'sessions', 'send', 'owned', '<board-event>{"type":"message.posted"}</board-event>', '--note').then(() => false)

  let sent = 0
  while (!(await Promise.race([released, sendEvent()]))) sent += 1

  expect(sent).toBeGreaterThan(1)
  expect(existsSync(ownedFile(home))).toBe(false)
})

test('releaseIdle releases a process cmod launched once /branch or /clear gave it another session id, because cmod owns the process, not the id', async () => {
  const { watch, stopped, forgotten, advance } = watching({}, opened)
  const branched = SessionId.parse('branched')

  advance(120_000)
  const released = await releaseIdle({ ...watch, entries: () => [entryOf(branched)], isAlive: (pid) => pid === 7 })

  expect(released).toEqual([branched])
  expect(stopped).toEqual([branched])
  expect(forgotten).toEqual([])
})

test('a process cmod sessions open launched stays owned after /clear gives it another session id', async () => {
  const home = await temporaryHome()
  const copy = spawned(['sleep', '60'])
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t9","pid":${copy.pid}}]}}' ;;
  run) echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
    'work/.keep': '',
    [transcriptPath(home)]: endedTranscript(home),
  })
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  await startCmod(home, 'serve').waitForOutput('unix:')

  await cmod(home, 'sessions', 'open', 'ended')
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: copy.pid, sessionId: 'cleared', cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now(), statusUpdatedAt: Date.now() }) })
  await cmod(home, 'sessions', 'wait', 'cleared', '--condition', 'ready', '--timeout', '5s')
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { id: string; process: { isOwned: boolean } }[]
  copy.kill()

  expect(listed.map(({ id, process: running }) => [id, running.isOwned])).toEqual([['cleared', true]])
})
