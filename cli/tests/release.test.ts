import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { readdir, readFile, rm, stat, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { claudeCodeHarness } from '@cmodjs/core/src/records.js'
import { HarnessId, nativeOf, SessionId } from '@cmodjs/core/src/ids.js'
import { releasePolicyOf } from '@cmodjs/core/src/runtime/release-policy.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import type { SessionEnd } from '@cmodjs/core/src/session/session.js'
import { markLost, releaseIdle, restartLost, rewriteLost, unreachedGraceMs, watchUnreached, openMail, type ReleaseWatch, type RestartWatch } from '../src/serve.js'
import { openStore } from '../src/database.js'
import { sessionRecords, sessionsDatabase, type Launch } from '../src/session-records.js'
import type { Running } from '../src/running.js'
import { connectRpc } from '@cmodjs/core/src/runtime/rpc.js'
import { bunClock } from '@cmodjs/core/src/runtime/bun.js'
import { stoppedClock } from '@cmodjs/core/src/testing/fake-serve.js'
import { cmod, cmodWith, deleteTemporaryHomes, endOf, fakeOnly, fakeSession, serveChanges, spawned, spawningTestLimitMs, startCmod, startCmodTyping, startCmodWith, procStartOf, temporaryHome, writeFiles } from './cmod.js'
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
    agentOf: () => undefined,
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

test.concurrent('releaseIdle ends a process cmod opened once it has been ready for releaseIdleAfter with the end reason idle, and leaves one cmod did not open running', async () => {
  const { watch, stopped, ends, advance } = watching({}, opened)

  advance(119_000)
  expect(await releaseIdle(watch)).toEqual([])
  advance(1_000)
  expect(await releaseIdle(watch)).toEqual([owned])

  expect(stopped).toEqual([owned])
  expect(ends).toEqual([{ reason: 'idle', at: new Date(readyAt + 120_000).toISOString(), exitCode: null, signal: null }])
})

test.concurrent('releaseIdle treats a session that mail started like every session: it stays until releaseIdleAfter, as every session does', async () => {
  const { watch, stopped, advance } = watching({ releaseIdleAfter: '24h' }, [launchOf(owned)])
  expect(await releaseIdle(watch)).toEqual([])
  advance(24 * 3_600_000)
  expect(await releaseIdle(watch)).toEqual([owned])
  expect(stopped).toEqual([owned])
})

test.concurrent('releaseIdle forgets the launch of a process that is gone, where a different process now runs the session', async () => {
  const gone = watching({}, opened)

  expect(await releaseIdle({ ...gone.watch, entries: () => [{ ...entryOf(owned), pid: 8 }] })).toEqual([])
  expect(gone.forgotten).toEqual([owned])
})

test.concurrent("releaseIdle keeps the launch of a process that still runs while Claude Code's record of it is missing", async () => {
  const { watch, forgotten } = watching({}, opened)

  await releaseIdle({ ...watch, entries: () => [], isAlive: (pid) => pid === 7 })

  expect(forgotten).toEqual([])
})

test.concurrent('releaseIdle releases a session cmod did not open once it has been idle for a day, and keeps it running before', async () => {
  const { watch, stopped, advance } = watching({ releaseIdleAfter: '24h' }, [])
  const inTerminal = { ...entryOf(person), pid: 8 }

  advance(24 * 3_600_000 - 1_000)
  expect(await releaseIdle({ ...watch, entries: () => [inTerminal] })).toEqual([])
  advance(1_000)
  expect(await releaseIdle({ ...watch, entries: () => [inTerminal] })).toEqual([person])
  expect(stopped).toEqual([person])
})

test.concurrent('releaseIdle never releases a pinned session, and releases a resting one five minutes after it was ready', async () => {
  const { watch, stopped, advance } = watching({ releaseIdleAfter: '24h' }, [])
  const pinned = { ...watch, entries: () => [entryOf(person)], read: async (session: SessionId) => ({ ...dataOf(session), pinned: true }) }
  const resting = { ...watch, entries: () => [entryOf(person)], read: async (session: SessionId) => ({ ...dataOf(session), resting: true }) }

  advance(30 * 24 * 3_600_000)
  expect(await releaseIdle(pinned)).toEqual([])
  expect(stopped).toEqual([])
  expect(await releaseIdle(resting)).toEqual([person])
})

test.concurrent('releaseIdle keeps a session whose prompt box holds typed text running, and releases it once the box is empty', async () => {
  const { watch, stopped, advance } = watching({}, opened)
  let isTyping = true
  const typing: ReleaseWatch = { ...watch, hasDraft: async () => isTyping }
  advance(120_000)

  expect(await releaseIdle(typing)).toEqual([])
  expect(stopped).toEqual([])
  isTyping = false
  expect(await releaseIdle(typing)).toEqual([owned])
})

test.concurrent('cmod options set cmod releaseIdleAfter never keeps an idle owned process, and the policy cmod serve reads is the one cmod options get prints', async () => {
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
  const serving = startCmodWith(home, fakeOnly, 'serve')
  await serving.waitForOutput('unix:')
  await cmod(home, 'sessions', 'list', '--running', '--json')
  return { home, endings: await serveChanges(home).listen('cmod/Sessions', { session: 'owned', part: 'running' }), statuses: await serveChanges(home).listen('cmod/Sessions', { session: 'owned', part: 'status' }) }
}

test.concurrent('cmod sessions release on a session cmod opened ends it once its status is ready, and refuses a session cmod did not open', async () => {
  const { home, endings } = await ownedHome()
  await fakeSession(home, 'person', { status: 'ready', pid: process.pid, startedAt: new Date(Date.now() - 5_000).toISOString() })

  const refused = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'person')
  const released = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'owned')

  expect(refused.stderr).toContain('runs in a process cmod did not open')
  expect(released.stdout).toContain('releases once it is ready')
  expect(existsSync(ownedFile(home))).toBe(true)

  await fakeSession(home, 'owned', { status: 'ready', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await endings()

  expect(existsSync(ownedFile(home))).toBe(false)
})

test.concurrent("cmod sessions release records the end reason release with the caller once the session's process is stopped, and not before", async () => {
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

async function startedSessions() {
  const { home } = await ownedHome()
  const socket = join(home, '.local/share/cmod/serve.sock')
  const asked: string[] = []
  const ends = new Map<string, () => void>()
  const askedToEnd = (session: string) => new Promise<void>((resolve) => (asked.includes(session) ? resolve() : ends.set(session, resolve)))
  const plugins: ReturnType<typeof connectRpc>[] = []
  const pluginOf = async (session: string) => {
    const plugin = connectRpc({
      call: async (path, init) => {
        const answer = await fetch(`http://localhost${path}`, { method: init.method, ...(init.body === undefined ? {} : { body: init.body, headers: { 'content-type': 'application/json' } }), unix: socket } as RequestInit)
        return { status: answer.status, text: await answer.text() }
      },
      handle: async (_method, params) => {
        if ((params as { readonly action?: string }).action !== 'end') return null
        asked.push(session)
        ends.get(session)?.()
        return null
      },
      clock: stoppedClock,
    })
    plugins.push(plugin)
    await plugin.request('$/registerSession', { session, project: home, cwd: join(home, 'work') })
    return plugin
  }
  const store = openStore(join(home, 'test.sqlite'))
  const mail = openMail(join(home, '.local/share/cmod/mail.sqlite'), join(home, 'tasks'), sessionRecords(store.create({ name: sessionsDatabase, isReplicated: true }), undefined)).computer
  const starts = (parent: string, child: string) => mail.keepTask({ child: SessionId.parse(child), parent: SessionId.parse(parent), title: child, openedAt: new Date().toISOString() })
  // Resolves once the check holds, looking again at each change to whether the session runs.
  const until = async (session: string, holds: () => Promise<boolean>) => {
    const changes = await serveChanges(home).listen('cmod/Sessions', { session, part: 'running' })
    const check = async (): Promise<void> => {
      if (await holds()) return
      await changes()
      return check()
    }
    return check()
  }
  const stopped = (session: string) => until(session, async () => !existsSync(join(home, `.local/share/cmod/harness-fake/${session}.json`)))
  const end = (session: string) => cmodWith(home, { CLAUDE_CODE_SESSION_ID: session }, 'sessions', 'end', session)
  const pausedWith = async (session: string) => (await mail.tasks({ child: SessionId.parse(session) }))[0]?.pausedWith
  return { home, mail, asked, askedToEnd, until, pluginOf, starts, stopped, end, pausedWith, close: () => Promise.all(plugins.map((plugin) => plugin.close())) }
}

test.concurrent('a session started by one that ends works on through its turn and its background command, and then ends with the reason release, as the ones it started do after it', async () => {
  const { home, asked, askedToEnd, pluginOf, starts, stopped, end, pausedWith, close } = await startedSessions()
  await pluginOf('planner')
  const owned = await pluginOf('owned')
  await pluginOf('deeper')
  await owned.request('$/status', { session: 'owned', status: 'busy' })
  await starts('planner', 'owned')
  await starts('owned', 'deeper')

  await end('planner')
  const inTurn = [existsSync(ownedFile(home)), [...asked]]
  // Told before the program records itself idle, so no pass reads it idle with no background work.
  await owned.request('$/status', { session: 'owned', status: 'idle', hasBackgroundWork: true })
  await fakeSession(home, 'owned', { status: 'ready', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await cmod(home, 'sessions', 'list', '--running', '--json')
  const inBackground = existsSync(ownedFile(home))
  // Its command finishing starts a turn of its own, which is no message to it.
  await owned.request('$/status', { session: 'owned', status: 'busy' })
  await owned.request('$/status', { session: 'owned', status: 'idle', hasBackgroundWork: false })
  await stopped('owned')
  await askedToEnd('deeper')
  await close()

  expect({ inTurn, inBackground }).toEqual({ inTurn: [true, ['planner']], inBackground: true })
  expect(endOf(home, 'owned')).toEqual({ endReason: 'release', endedBy: 'sessions', exitCode: null, exitSignal: null })
  expect([await pausedWith('owned'), await pausedWith('deeper')]).toEqual([SessionId.parse('planner'), SessionId.parse('owned')])
})

test.concurrent('a session started by one that ends never stops when its starter comes back while it still works', async () => {
  const { home, mail, until, pluginOf, starts, stopped, end, close } = await startedSessions()
  await fakeSession(home, 'other', { status: 'running', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await pluginOf('planner')
  await pluginOf('lead')
  const owned = await pluginOf('owned')
  const other = await pluginOf('other')
  await owned.request('$/status', { session: 'owned', status: 'busy' })
  await other.request('$/status', { session: 'other', status: 'busy' })
  await starts('planner', 'owned')
  await starts('lead', 'other')
  await end('planner')
  await end('lead')

  const resumed = until('owned', async () => (await mail.keptSessions(SessionId.parse('owned')))[0]?.pausedWith === undefined)
  await pluginOf('planner')
  await resumed
  await fakeSession(home, 'owned', { status: 'ready', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await owned.request('$/status', { session: 'owned', status: 'idle' })
  await fakeSession(home, 'other', { status: 'ready', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await other.request('$/status', { session: 'other', status: 'idle' })
  await stopped('other')
  await close()

  expect({ owned: existsSync(ownedFile(home)), end: endOf(home, 'owned') }).toEqual({ owned: true, end: { endReason: null, endedBy: null, exitCode: null, exitSignal: null } })
})

test.concurrent('cmod sessions release stops every copy of a session Claude Code runs in two processes with SIGTERM, never only the first', async () => {
  const home = await temporaryHome()
  const copies = [spawned(['sleep', '60']), spawned(['sleep', '60'])]
  await writeFiles(home, {
    'work/.keep': '',
    '.local/share/cmod/processes.json': JSON.stringify({ twin: { openedAt: new Date(Date.now() - 10_000).toISOString() } }),
    ...Object.fromEntries(await Promise.all(copies.map(async (copy, index) => [`.claude/sessions/${index + 1}.json`, JSON.stringify({ pid: copy.pid, sessionId: 'twin', cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now() - 5_000, statusUpdatedAt: Date.now() })]))),
  })
  await startCmod(home, 'serve').waitForOutput('unix:')
  await cmod(home, 'sessions', 'list', '--running', '--json')

  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'twin')
  await Promise.all(copies.map((copy) => copy.exited))

  expect(copies.map((copy) => copy.signalCode)).toEqual(['SIGTERM', 'SIGTERM'])
})

test.concurrent("cmod sessions release stops the process of a session that runs in a herdr-core terminal with SIGTERM and never kills the terminal", async () => {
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

  const releasedRemoved = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'removed')
  const releasedStuck = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'stuck')
  const releasedPlain = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'plain')
  await Promise.all([removed.exited, stuck.exited, plain.exited])

  expect([releasedRemoved.exitCode, releasedStuck.exitCode, releasedPlain.exitCode]).toEqual([0, 0, 0])
  expect([removed.signalCode, stuck.signalCode, plain.signalCode]).toEqual(['SIGTERM', 'SIGTERM', 'SIGTERM'])
})

async function releasableHome(copies: Readonly<Record<string, ReturnType<typeof spawned>>>) {
  const home = await temporaryHome()
  const openedAt = new Date(Date.now() - 10_000).toISOString()
  await writeFiles(home, {
    'work/.keep': '',
    '.local/share/cmod/processes.json': JSON.stringify(Object.fromEntries(Object.keys(copies).map((session) => [session, { openedAt }]))),
    ...Object.fromEntries(await Promise.all(Object.entries(copies).map(async ([session, copy], index) => [`.claude/sessions/${index + 1}.json`, JSON.stringify({ pid: copy.pid, sessionId: session, cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now() - 5_000, statusUpdatedAt: Date.now() })]))),
  })
  await startCmod(home, 'serve').waitForOutput('unix:')
  await cmod(home, 'sessions', 'list', '--running', '--json')
  return home
}

async function promptOf(home: string, session: string, draft: () => Promise<{ readonly isHeld: boolean }>) {
  const socket = join(home, '.local/share/cmod/serve.sock')
  const plugin = connectRpc({
    call: async (path, init) => {
      const answer = await fetch(`http://localhost${path}`, { method: init.method, ...(init.body === undefined ? {} : { body: init.body, headers: { 'content-type': 'application/json' } }), unix: socket } as RequestInit)
      return { status: answer.status, text: await answer.text() }
    },
    handle: draft,
    clock: stoppedClock,
  })
  await plugin.request('$/registerSession', { session, project: home, cwd: join(home, 'work') })
  return plugin
}

test.concurrent('cmod sessions release ends an idle session while another one owed its release still has to say whether it holds unsent text', async () => {
  const [slow, idle] = [spawned(['sleep', '60']), spawned(['sleep', '60'])]
  const home = await releasableHome({ slow, idle })
  const asked = Promise.withResolvers<void>()
  const answer = Promise.withResolvers<{ isHeld: boolean }>()
  const plugin = await promptOf(home, 'slow', () => {
    asked.resolve()
    return answer.promise
  })

  const releasing = cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'slow')
  await asked.promise
  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'idle')
  await idle.exited
  const stillRuns = slow.signalCode === null && slow.exitCode === null
  answer.resolve({ isHeld: false })
  await releasing
  await slow.exited
  await plugin.close()

  expect({ stillRuns, idle: idle.signalCode, slow: slow.signalCode }).toEqual({ stillRuns: true, idle: 'SIGTERM', slow: 'SIGTERM' })
})

test.concurrent('cmod sessions release keeps a session with unsent text open, and ends it once the text is sent', async () => {
  const [typed, idle] = [spawned(['sleep', '60']), spawned(['sleep', '60'])]
  const home = await releasableHome({ typed, idle })
  const asked = Promise.withResolvers<void>()
  let isHeld = true
  const plugin = await promptOf(home, 'typed', async () => {
    asked.resolve()
    return { isHeld }
  })

  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'typed')
  await asked.promise
  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'idle')
  await idle.exited
  const stillRuns = typed.signalCode === null && typed.exitCode === null
  isHeld = false
  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'typed')
  await typed.exited
  await plugin.close()

  expect({ stillRuns, typed: typed.signalCode }).toEqual({ stillRuns: true, typed: 'SIGTERM' })
})

test.concurrent('cmod sessions wait --condition ended returns as soon as a release stopped the process, though no file Claude Code keeps changed', async () => {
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
  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'lone')
  const waited = await waiting

  expect(waited).toEqual({ exitCode: 0, stdout: 'Session lone reached ended.\n', stderr: '' })
})

test.concurrent('cmod sessions wait --condition ended returns within seconds of a Claude Code process that died, though its record stays and no file changes', async () => {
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

test.concurrent('cmod sessions open on an ended session resumes it, and its process reads isOwned: true', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/hc': hcResuming(home), 'work/.keep': '', [transcriptPath(home)]: endedTranscript(home) })
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)

  const opening = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'open', 'ended')
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { id: string; process: { isOwned: boolean; id: string } }[]

  expect(opening.stdout).toContain('opened by cmod')
  expect(listed.map(({ id, process: running }) => [id, running.isOwned])).toEqual([['ended', true]])
  expect(listed[0]?.process.id).toMatch(/^\d+@\S+$/)
  expect(await readFile(join(home, 'hc-args'), 'utf8')).toContain('--resume\nended')
  await rm(join(home, '.claude/sessions/777.json'))
})

test.concurrent('cmod sessions open returns once herdr-core runs Claude Code, before Claude Code records itself, and the process keeps its id once Claude Code records it', async () => {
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
  await startCmod(home, 'serve').waitForOutput('unix:')
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)

  const opening = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'open', 'ended')
  const openedId = /process (\S+), starting/.exec(opening.stdout)?.[1] ?? 'none'
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: copy.pid, sessionId: 'ended', cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now(), statusUpdatedAt: Date.now() }) })
  await cmod(home, 'sessions', 'wait', 'ended', '--condition', 'ready', '--timeout', '5s')
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { id: string; process: { id: string } }[]

  expect(opening.exitCode).toBe(0)
  expect(openedId).toStartWith(`${copy.pid}@`)
  expect(listed.map(({ id, process: running }) => [id, running.id])).toEqual([['ended', openedId]])
})

test.concurrent('a session cmod sessions open resumed reads as ended once its process runs another session, as after /clear, and the process reads as that session', async () => {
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
  await startCmod(home, 'serve').waitForOutput('unix:')
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)

  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'open', 'ended')
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: copy.pid, sessionId: 'cleared', cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now(), statusUpdatedAt: Date.now() }) })
  await cmod(home, 'sessions', 'wait', 'cleared', '--condition', 'ready', '--timeout', '5s')
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { id: string }[]

  expect(listed.map(({ id }) => id)).toEqual(['cleared'])
})

test.concurrent('a wait right after cmod sessions open reads the process open started as starting, before Claude Code records itself', async () => {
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
  await startCmod(home, 'serve').waitForOutput('unix:')
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)

  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'open', 'ended')
  const waited = await cmod(home, 'sessions', 'wait', 'ended', '--condition', 'starting,ready,running,waiting', '--timeout', '5s')
  const read = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { id: string; process: { status: string } }[]

  expect([waited.exitCode, waited.stdout.trim()]).toEqual([0, 'Session ended reached starting.'])
  expect(read.map(({ id, process: running }) => [id, running.status])).toEqual([['ended', 'starting']])
})

test.concurrent('cmod sessions update --pinned and --resting keep the marks across a serve restart, list shows them, and false clears them', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'work/.keep': '', [transcriptPath(home)]: endedTranscript(home) })
  const first = startCmod(home, 'serve')
  await first.waitForOutput('unix:')
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  const marksOf = async () => {
    const [found] = JSON.parse((await cmod(home, 'sessions', 'list', '--every-project', '--json')).stdout) as { pinned: boolean; resting: boolean }[]
    return [found?.pinned, found?.resting]
  }

  const before = await marksOf()
  const updated = await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'update', 'ended', '--pinned', 'true', '--resting', 'true')
  first.child.kill()
  await first.done
  await startCmod(home, 'serve').waitForOutput('unix:')
  const kept = await marksOf()
  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'update', 'ended', '--pinned', 'false', '--resting', 'false')

  expect(updated.exitCode).toBe(0)
  expect([before, kept, await marksOf()]).toEqual([[false, false], [true, true], [false, false]])
})

test.concurrent("a session whose process runs but whose cmod plugin has reached no cmod serve for 2 minutes is lost at each check, and told once until its plugin came back and was lost again", () => {
  const unreached = watchUnreached(unreachedGraceMs)
  const reached = new Set<SessionId>()
  const at = (minutes: number) => unreached(readyAt + minutes * 60_000, [owned, person], (session) => reached.has(session))
  reached.add(person)

  const told = [at(0), at(1), at(2), at(3)]
  reached.add(owned)
  const back = at(4)
  reached.delete(owned)
  const lostAgain = [at(5), at(7)]

  expect(told).toEqual([{ lost: [], fresh: [] }, { lost: [], fresh: [] }, { lost: [owned], fresh: [owned] }, { lost: [owned], fresh: [] }])
  expect(back).toEqual({ lost: [], fresh: [] })
  expect(lostAgain).toEqual([{ lost: [], fresh: [] }, { lost: [owned], fresh: [owned] }])
})

test.concurrent('cmod serve keeps a file for each lost session, and removes it once that session is lost no more', async () => {
  const store = await temporaryHome()
  const marked = async () => (await readdir(join(store, 'lost'))).toSorted()

  await markLost(store, [owned, person])
  const both = await marked()
  await markLost(store, [person])
  const one = await marked()
  await markLost(store, [])

  expect([both, one, await marked()]).toEqual([[owned, person].toSorted(), [person], []])
})

test.concurrent('a handover to a session that is still lost writes its file again, and one to a session whose plugin is back writes none', async () => {
  const store = await temporaryHome()
  const before = new Date(readyAt)
  await markLost(store, [owned, person])
  await markLost(store, [owned])
  await utimes(join(store, 'lost', owned), before, before)

  await rewriteLost(store, owned)
  await rewriteLost(store, person)

  expect(await readdir(join(store, 'lost'))).toEqual([owned])
  expect((await stat(join(store, 'lost', owned))).mtimeMs).toBeGreaterThan(before.getTime())
})

test.concurrent("the cmod plugin runs no hook after a tool call, and its start hook watches the session's own lost file, in a folder it makes", async () => {
  const home = await temporaryHome()
  const root = join(import.meta.dir, '..', '..')
  const { hooks } = JSON.parse(await readFile(join(root, 'hooks/hooks.json'), 'utf8'))
  const [start] = hooks.SessionStart[0].hooks as { command: string }[]

  const ran = Bun.spawnSync(['sh', '-c', start!.command], { env: { HOME: home, PATH: '/usr/bin:/bin', CLAUDE_PLUGIN_ROOT: root, CLAUDE_CODE_SESSION_ID: owned } })

  expect(Object.keys(hooks)).not.toContain('PostToolUse')
  expect(JSON.parse(ran.stdout.toString())).toEqual({ hookSpecificOutput: { hookEventName: 'SessionStart', watchPaths: [join(home, '.local/share/cmod/lost', owned)] } })
  expect(existsSync(join(home, '.local/share/cmod/lost'))).toBe(true)
})

function restarting(options: { readonly isWaiting?: boolean; readonly status?: 'ready' | 'running' | 'waiting'; readonly shownAt?: number; readonly hasBackgroundWork?: boolean }) {
  const restarted: string[] = []
  const lines: string[] = []
  let now = readyAt
  const check = restartLost()
  const watch: RestartWatch = {
    now: () => now,
    policy: async () => releasePolicyOf({}),
    read: async (session) => {
      const data = dataOf(session)
      return { ...data, process: { ...data.process!, status: options.status ?? 'ready', hasBackgroundWork: options.hasBackgroundWork ?? false } }
    },
    shownAt: () => options.shownAt,
    isWaiting: async () => options.isWaiting ?? true,
    restart: async (session) => void restarted.push(session),
    report: (line) => void lines.push(line),
  }
  return { restarted, lines, advance: (ms: number) => void (now += ms), check: (lost: readonly SessionId[]) => check(watch, lost) }
}

test.concurrent('restartLost restarts an idle session no plugin reaches when a message waits for it, and gives its plugin a minute to connect again before it looks again', async () => {
  const { restarted, advance, check } = restarting({})

  const first = await check([owned])
  advance(30_000)
  const early = await check([owned])
  advance(30_000)

  expect([first, early, await check([owned]), restarted]).toEqual([[owned], [], [owned], [owned, owned]])
})

test.concurrent('restartLost leaves a session alone that has no message waiting, is in a turn, waits at a dialog, runs background work, or was shown in the last 90 seconds', async () => {
  const cases = [{ isWaiting: false }, { status: 'running' as const }, { status: 'waiting' as const }, { hasBackgroundWork: true }, { shownAt: readyAt - 30_000 }]
  const results = []
  for (const each of cases) {
    const { restarted, check } = restarting(each)
    results.push([await check([owned]), restarted])
  }

  expect(results).toEqual(cases.map(() => [[], []]))
})

test.concurrent('restartLost restarts a session at most 3 times in 5 minutes, says so once, and starts again once its plugin was back', async () => {
  const { restarted, lines, advance, check } = restarting({})

  for (let checks = 0; checks < 5; checks += 1) {
    await check([owned])
    advance(60_000)
  }
  await check([])
  advance(10 * 60_000)
  await check([owned])

  expect(restarted).toEqual([owned, owned, owned, owned])
  expect(lines.length).toBe(1)
})

test.concurrent('releaseIdle releases a process cmod launched once /branch or /clear gave it another session id, because cmod owns the process, not the id', async () => {
  const { watch, stopped, forgotten, advance } = watching({}, opened)
  const branched = SessionId.parse('branched')

  advance(120_000)
  const released = await releaseIdle({ ...watch, entries: () => [entryOf(branched)], isAlive: (pid) => pid === 7 })

  expect(released).toEqual([branched])
  expect(stopped).toEqual([branched])
  expect(forgotten).toEqual([])
})

test.concurrent('a process cmod sessions open launched stays owned after /clear gives it another session id', async () => {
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
  await startCmod(home, 'serve').waitForOutput('unix:')
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)

  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'open', 'ended')
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid: copy.pid, sessionId: 'cleared', cwd: join(home, 'work'), procStart: await procStartOf(copy.pid), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now(), statusUpdatedAt: Date.now() }) })
  await cmod(home, 'sessions', 'wait', 'cleared', '--condition', 'ready', '--timeout', '5s')
  const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { id: string; process: { isOwned: boolean } }[]
  copy.kill()

  expect(listed.map(({ id, process: running }) => [id, running.isOwned])).toEqual([['cleared', true]])
})

test.concurrent('releaseIdle releases an agent main session and its branch together, and neither while one of them is in a turn', async () => {
  const branch = SessionId.parse('branch')
  const { watch, stopped, advance } = watching({ releaseIdleAfter: '24h' }, [])
  const entries = [entryOf(person), entryOf(branch)].map((entry, at) => ({ ...entry, pid: 20 + at }))
  const busy = (session: SessionId) => ({ ...dataOf(session), process: { ...dataOf(session).process!, status: session === branch ? 'running' : 'ready' } }) as SessionData
  const agent = { ...watch, entries: () => entries, agentOf: () => 'ag_one' }

  advance(24 * 3_600_000)
  expect(await releaseIdle({ ...agent, read: async (session) => busy(session) })).toEqual([])
  expect(stopped).toEqual([])
  expect(await releaseIdle(agent)).toEqual([person, branch])
  expect(stopped).toEqual([person, branch])
})

const pluginOn = (home: string, handle: (method: string, params: unknown) => Promise<unknown> = async () => null) =>
  connectRpc({
    call: async (path, init) => {
      const answer = await fetch(`http://localhost${path}`, { method: init.method, ...(init.body === undefined ? {} : { body: init.body, headers: { 'content-type': 'application/json' } }), unix: join(home, '.local/share/cmod/serve.sock') } as RequestInit)
      return { status: answer.status, text: await answer.text() }
    },
    handle,
    clock: bunClock(true),
    keepsConnecting: true,
  })

async function ownedSessions() {
  const home = await temporaryHome()
  const agents = new Map(['owned', 'spare', 'third'].map((session) => [session, Bun.spawn(['/bin/sleep', '300'])]))
  const record = (session: string, status: string, title = '') => fakeSession(home, session, { status, title, pid: agents.get(session)?.pid, startedAt: new Date(Date.now() - 5_000).toISOString() })
  for (const session of agents.keys()) await record(session, 'running')
  await writeFiles(home, {
    'work/.keep': '',
    '.local/share/cmod/processes.json': JSON.stringify(Object.fromEntries([...agents.keys()].map((session) => [session, { openedAt: new Date(Date.now() - 10_000).toISOString() }]))),
  })
  const serve = async () => {
    const serving = startCmodWith(home, fakeOnly, 'serve')
    await serving.waitForOutput('unix:')
    await cmod(home, 'sessions', 'list', '--running', '--json')
    return serving
  }
  const releaseWhenReady = async (session: string) => {
    await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', session)
    await record(session, 'ready')
  }
  const ended = (session: string) => agents.get(session)?.exited
  const runs = (session: string) => agents.get(session)?.exitCode === null && agents.get(session)?.signalCode === null
  return { home, serve, releaseWhenReady, record, ended, runs }
}

test.concurrent('a released session a pane holds keeps running, also after cmod serve restarts, and ends once its pane closes', async () => {
  const { home, serve, releaseWhenReady, ended, runs } = await ownedSessions()
  const first = await serve()
  await pluginOn(home).request('cmod/Workspace.change', [{ id: 'one', app: 'herdr', operations: [
    { type: 'addSpace', space: { id: 'work', name: 'Work', order: 1, folder: home, computer: 'mac', mode: '' } },
    { type: 'addTab', tab: { id: 'front', space: 'work', order: 1, name: 'Front', tiling: '', root: { id: 'pane-other', session: 'other' } } },
    { type: 'addTab', tab: { id: 'behind', space: 'work', order: 2, name: 'Behind', tiling: '', root: { id: 'pane-focused', session: 'focused' } } },
    { type: 'split', pane: { id: 'pane-owned', session: 'owned' }, beside: 'pane-focused', direction: 'row', isBefore: false },
  ] }])

  await releaseWhenReady('owned')
  await releaseWhenReady('spare')
  await ended('spare')
  const heldWhileServed = runs('owned')
  first.child.kill()
  await first.done
  await serve()
  await releaseWhenReady('third')
  await ended('third')
  const heldAfterRestart = runs('owned')
  await cmod(home, 'workspace', 'close', 'pane-owned')
  await ended('owned')

  expect({ heldWhileServed, heldAfterRestart }).toEqual({ heldWhileServed: true, heldAfterRestart: true })
})

test.concurrent('a released session that holds text a person has not sent keeps running until the text is gone', async () => {
  const { home, serve, releaseWhenReady, record, ended, runs } = await ownedSessions()
  await serve()
  let isHeld = true
  const plugin = pluginOn(home, async () => ({ isHeld }))
  await plugin.request('$/registerSession', { session: 'owned', project: home, cwd: join(home, 'work') })

  await releaseWhenReady('owned')
  await releaseWhenReady('spare')
  await ended('spare')
  const heldWithText = runs('owned')
  isHeld = false
  await record('owned', 'ready', 'Sent')
  await ended('owned')
  await plugin.close()

  expect([heldWithText, endOf(home, 'owned')]).toMatchObject([true, { endReason: 'release' }])
})

test.concurrent('a prompt sent to a released session, or typed in it, drops the release', async () => {
  const { home, serve, releaseWhenReady, record, ended, runs } = await ownedSessions()
  await serve()
  const plugin = pluginOn(home)
  await plugin.request('$/registerSession', { session: 'third', project: home, cwd: join(home, 'work') })
  const told = (status: string) => plugin.request('$/status', { session: 'third', sentAt: Date.now(), status })

  await told('busy')
  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'owned')
  await cmodWith(home, { CMOD_AS: 'app+probe' }, 'sessions', 'release', 'third')
  expect((await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'send', 'owned', 'One more thing.')).exitCode).toBe(0)
  await told('idle')
  await told('busy')
  await told('idle')
  await record('owned', 'ready')
  await record('third', 'ready')
  await releaseWhenReady('spare')
  await ended('spare')
  await plugin.close()

  expect([runs('owned'), runs('third')]).toEqual([true, true])
})

test.concurrent('cmod sessions take ends with 0 and prints nothing with no cmod serve, and a newer take of a session ends the one that waits', async () => {
  const home = await temporaryHome()
  const take = () => {
    const taking = startCmodTyping(home, fakeOnly, 'sessions', 'take')
    void taking.child.stdin.write(JSON.stringify({ session_id: 'lost', hook_event_name: 'Stop' }))
    void taking.child.stdin.end()
    return taking
  }
  expect(await take().done).toEqual({ exitCode: 0, stdout: '', stderr: '' })
  const serving = startCmodWith(home, fakeOnly, 'serve')
  await serving.waitForOutput('unix:')

  const takes = [take(), take()]

  expect(await Promise.race(takes.map((each) => each.done))).toEqual({ exitCode: 0, stdout: '', stderr: '' })
  for (const each of [...takes, serving]) each.child.kill()
  await Promise.all(takes.map((each) => each.done))
}, spawningTestLimitMs)

test.concurrent('a session started by one that ends stays open once a person prompts it, and one nobody prompted still ends', async () => {
  const { home, pluginOf, starts, stopped, end, close } = await startedSessions()
  await fakeSession(home, 'other', { status: 'running', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await pluginOf('planner')
  await pluginOf('lead')
  const owned = await pluginOf('owned')
  const other = await pluginOf('other')
  await owned.request('$/status', { session: 'owned', status: 'busy' })
  await other.request('$/status', { session: 'other', status: 'busy' })
  await starts('planner', 'owned')
  await starts('lead', 'other')
  await end('planner')
  await end('lead')

  await owned.request('$/status', { session: 'owned', status: 'busy', askedTimes: 1 })
  await owned.request('$/status', { session: 'owned', status: 'idle', askedTimes: 1 })
  await fakeSession(home, 'owned', { status: 'ready', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await other.request('$/status', { session: 'other', status: 'idle' })
  await fakeSession(home, 'other', { status: 'ready', startedAt: new Date(Date.now() - 5_000).toISOString() })
  await stopped('other')
  await close()

  expect({ owned: existsSync(ownedFile(home)), end: endOf(home, 'owned') }).toEqual({ owned: true, end: { endReason: null, endedBy: null, exitCode: null, exitSignal: null } })
})
