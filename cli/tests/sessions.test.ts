import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { chmod, mkdir, readFile, realpath, symlink } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { connectRpc, type RpcClient } from '@cmodjs/core/src/runtime/rpc.js'
import { stoppedClock } from '@cmodjs/core/src/testing/fake-serve.js'
import { cmodBinary } from './cmod-binary.js'
import { cmodWith, deleteTemporaryHomes, environment, endOf, fakeHarness, fakeRunning, recordedRunning, serveChanges, spawned, spawningTestLimitMs, startCmod, startCmodWith, procStartOf, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
const clients: RpcClient[] = []

afterAll(async () => {
  for (const client of clients.splice(0)) await client.close()
  await deleteTemporaryHomes()
})

const terminalHolder = `
import os, pty, select, sys
pid, master = pty.fork()
if pid == 0:
    os.execvp('sh', ['sh', '-c', "sh -c 'echo $$; exec cat'; read line"])
while True:
    try:
        data = os.read(master, 1024)
    except OSError:
        data = b''
    if data:
        sys.stdout.buffer.write(data)
        sys.stdout.flush()
    else:
        select.select([], [], [], 0.05)
`

type Acted = readonly [session: string, action: string, input: unknown]

type Answers = Readonly<Record<string, (input: unknown) => unknown>>

const outside = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }

async function servedSessions(held: Readonly<Record<string, Answers>>, { isFake = false }: { readonly isFake?: boolean } = {}) {
  const home = await temporaryHome()
  const serving = startCmodWith(home, isFake ? fakeHarness : {}, 'serve')
  expect(await serving.firstLine()).toBe(`unix:${join(home, '.local/share/cmod/serve.sock')}`)
  const socket = join(home, '.local/share/cmod/serve.sock')
  const acted: Acted[] = []
  const callers: string[] = []
  const waiting: { readonly session: string; readonly count: number; readonly resolve: () => void }[] = []
  const actedOn = (session: string) => acted.filter((each) => each[0] === session).length
  const plugins: RpcClient[] = []
  for (const [session, answers] of Object.entries(held)) {
    const plugin = connectRpc({
      call: async (path, init) => {
        const answer = await fetch(`http://localhost${path}`, { method: init.method, ...(init.body === undefined ? {} : { body: init.body, headers: { 'content-type': 'application/json' } }), unix: socket } as RequestInit)
        return { status: answer.status, text: await answer.text() }
      },
      handle: async (method, params) => {
        if (method !== '$/act') throw new Error(`The fake cmod plugin answers no ${method}.`)
        const { action, input, caller } = params as { readonly action: string; readonly input: unknown; readonly caller?: string }
        acted.push([session, action, input])
        callers.push(caller ?? '')
        for (const each of waiting.filter((wait) => actedOn(wait.session) >= wait.count)) each.resolve()
        return answers[action]?.(input) ?? null
      },
      clock: stoppedClock,
    })
    clients.push(plugin)
    plugins.push(plugin)
    await plugin.request('$/registerSession', { session, project: home, cwd: home })
  }
  const actedTimes = (session: string, count: number) => new Promise<void>((resolve) => (actedOn(session) >= count ? resolve() : waiting.push({ session, count, resolve })))
  return { home, acted, callers, actedTimes, plugins, servePid: serving.child.pid, stop: () => serving.child.kill() }
}

test.concurrent('cmod sessions send, stop, end, compact, and delete reach the cmod plugin that holds the session, a send from inside Claude Code names that session as its sender, and read mail lists each mail with its state', async () => {
  const { home, acted, actedTimes, stop } = await servedSessions({
    worker: { end: () => ({ ends: 'afterTurn' }) },
    planner: {},
    stalled: {
      send: () => {
        throw new Error('Claude Code dropped the prompt: the session is closing')
      },
      end: () => ({ ends: 'now' }),
    },
  })
  await writeFiles(home, { [`.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}/old.jsonl`]: `${JSON.stringify({ type: 'user', uuid: 'u1', sessionId: 'old', timestamp: '2026-11-20T10:00:00.000Z', cwd: home, origin: { kind: 'human' }, message: { role: 'user', content: 'Rename the tree pane' } })}\n` })
  await writeFiles(home, { [`.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}/planner.jsonl`]: `${JSON.stringify({ type: 'agent-setting', agentSetting: 'cto', sessionId: 'planner' })}\n` })
  const nextMailChange = await serveChanges(home).listen('cmod/Sessions', { session: 'worker', part: 'mail' })
  const device = JSON.parse((await cmodWith(home, outside, 'device', '--json')).stdout) as { readonly name: string }

  const fromOutside = await cmodWith(home, outside, 'sessions', 'send', 'worker', 'Rerun the deploy')
  const fromPlanner = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'send', 'worker', 'Tests pass.', '--note')
  const answered = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'send', 'worker', 'Merged.', '--reply-to', '1')
  const queued = await cmodWith(home, outside, 'sessions', 'send', 'stalled', 'Go on')
  await actedTimes('stalled', 1)
  for (let change = 0; change < 6; change += 1) await nextMailChange()
  const mail = await cmodWith(home, outside, 'sessions', 'read', 'mail', 'worker')
  const stopped = await cmodWith(home, outside, 'sessions', 'stop', 'worker')
  const ended = await cmodWith(home, outside, 'sessions', 'end', 'worker')
  const endedNow = await cmodWith(home, outside, 'sessions', 'end', 'stalled')
  const compacted = await cmodWith(home, outside, 'sessions', 'compact', 'worker', '--keep', 'the parser plan')
  const compactedHere = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'compact')
  const running = await cmodWith(home, outside, 'sessions', 'delete', 'worker')
  const deleted = await cmodWith(home, outside, 'sessions', 'delete', 'old')
  stop()

  expect([fromOutside, fromPlanner, answered, queued, stopped, ended, endedNow, compacted, compactedHere, running, deleted]).toEqual([
    { exitCode: 0, stdout: `Sent message 1 to session worker in ${home} on ${device.name}. It arrives as soon as the session can take it. cmod sessions read mail worker shows when it arrives.\n`, stderr: '' },
    { exitCode: 0, stdout: `Sent message 2 to session worker in ${home} on ${device.name}. It arrives as soon as the session can take it. cmod sessions read mail worker shows when it arrives.\n`, stderr: '' },
    { exitCode: 0, stdout: `Sent message 3 to session worker in ${home} on ${device.name}. It arrives as soon as the session can take it. cmod sessions read mail worker shows when it arrives.\n`, stderr: '' },
    { exitCode: 0, stdout: `Sent message 4 to session stalled in ${home} on ${device.name}. It arrives as soon as the session can take it. cmod sessions read mail stalled shows when it arrives.\n`, stderr: '' },
    { exitCode: 0, stdout: 'Stopped the turn of session worker.\n', stderr: '' },
    { exitCode: 0, stdout: 'Session worker ends once its turn ends.\n', stderr: '' },
    { exitCode: 0, stdout: 'Session stalled ended.\n', stderr: '' },
    { exitCode: 0, stdout: 'Session worker compacts once its turn ends.\n', stderr: '' },
    { exitCode: 0, stdout: 'Session planner compacts once its turn ends.\n', stderr: '' },
    { exitCode: 1, stdout: '', stderr: 'cmod sessions: session worker runs, so it stays. End it first.\n' },
    { exitCode: 0, stdout: 'Deleted session old.\n', stderr: '' },
  ])
  expect([mail.exitCode, mail.stderr, mail.stdout.trimEnd().split('\n').map((line) => line.slice('2026-11-25 10:00  '.length))]).toEqual([
    0,
    '',
    ['1  taken  from outside a session to worker  prompt  Rerun the deploy', '2  taken  from planner to worker  note  Tests pass.', '3  taken  from planner to worker  prompt  Merged.'],
  ])
  expect(acted).toEqual([
    ['worker', 'send', { type: 'prompt', text: '<cmod-message id="1">\nRerun the deploy\n</cmod-message>' }],
    ['worker', 'send', { type: 'note', text: '<cmod-message from="planner" title="planner" agent="cto" reply="cmod sessions send planner --reply-to 2">\nTests pass.\n</cmod-message>' }],
    ['worker', 'send', { type: 'prompt', text: '<cmod-message from="planner" title="planner" agent="cto" reply="cmod sessions send planner --reply-to 3" reply-to="1">\nMerged.\n</cmod-message>' }],
    ['stalled', 'send', { type: 'prompt', text: '<cmod-message id="4">\nGo on\n</cmod-message>' }],
    ['worker', 'abort', {}],
    ['worker', 'end', null],
    ['stalled', 'end', null],
    ['worker', 'compact', { keep: 'the parser plan' }],
    ['planner', 'compact', {}],
  ])
})

test.concurrent('cmod sessions current prints the id of the session it runs in, that session with --json, and fails with a sentence outside any session', async () => {
  const { home, stop } = await servedSessions({ worker: {} })

  const id = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'worker' }, 'sessions', 'current')
  const data = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'worker' }, 'sessions', 'current', '--json')
  const none = await cmodWith(home, outside, 'sessions', 'current')
  stop()

  expect(id).toEqual({ exitCode: 0, stdout: 'worker\n', stderr: '' })
  expect(data.exitCode).toBe(0)
  expect(JSON.parse(data.stdout)).toMatchObject({ id: 'worker', isRunning: true })
  expect(none).toEqual({ exitCode: 1, stdout: '', stderr: 'cmod sessions: cmod sessions current prints the session that runs it, and this command runs in none. Run it inside a session.\n' })
})

test.concurrent('cmod sessions reload and restart reach the cmod plugin that holds the session as their actions, and say whether the command runs now or once the turn ends', async () => {
  const { home, acted, stop } = await servedSessions({ idle: { reload: () => ({ runs: 'now' }) }, working: { reload: () => ({ runs: 'afterTurn' }), restart: () => ({ runs: 'afterTurn' }) } })

  const idle = await cmodWith(home, outside, 'sessions', 'reload', 'idle')
  const working = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'working' }, 'sessions', 'reload')
  const restarted = await cmodWith(home, outside, 'sessions', 'restart', 'working')
  stop()

  expect([idle, working, restarted]).toEqual([
    { exitCode: 0, stdout: 'Session idle reloads its plugins and skills now.\n', stderr: '' },
    { exitCode: 0, stdout: 'Session working reloads its plugins and skills once its turn ends.\n', stderr: '' },
    { exitCode: 0, stdout: 'Session working runs /restart once its turn ends.\n', stderr: '' },
  ])
  expect(acted).toEqual([
    ['idle', 'reload', null],
    ['working', 'reload', null],
    ['working', 'restart', null],
  ])
})

test.concurrent('cmod sessions move refuses a move with no --device, and a session no device holds, and ends nothing', async () => {
  const { home, acted, stop } = await servedSessions({ worker: {} })

  const noDevice = await cmodWith(home, outside, 'sessions', 'move', 'worker')
  const unheld = await cmodWith(home, outside, 'sessions', 'move', 'ghost', '--device', 'devbox')
  stop()

  expect(noDevice).toEqual({ exitCode: 1, stdout: '', stderr: 'cmod sessions: cmod sessions move takes --device <name>, the device the session moves to. cmod device lists them.\n' })
  expect(unheld.exitCode).toBe(1)
  expect(unheld.stderr).toContain('ghost')
  expect(acted).toEqual([])
})

test.concurrent('cmod sessions start starts a background task of this session, and with --fork one of this session on a copy of the session it names, and refuse an outside fork of a session this computer holds no conversation of', async () => {
  const task = (id: string) => (input: unknown) => ({ id, title: (input as { readonly title: string }).title, owner: 'planner', openedBy: 'planner', openedAt: '2026-11-25T10:00:00.000Z', isBackground: true })
  const { home, acted, stop } = await servedSessions({ planner: { startBackgroundTask: task('bg-1'), forkSession: task('bg-2') }, worker: {} })

  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'start', 'Upgrade every dependency.', '--title', 'Upgrade', '--model', 'sonnet', '--device', 'devbox')
  const forked = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'start', 'Try the other parser.', '--title', 'Other parser', '--fork', 'worker', '--at', 'm3')
  const outsideFork = await cmodWith(home, outside, 'sessions', 'start', 'Try SQL.', '--title', 'SQL', '--fork', 'worker')
  const untitled = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'start', 'Upgrade.')
  stop()

  expect([started, forked]).toEqual([
    { exitCode: 0, stdout: 'bg-1  Upgrade\n', stderr: '' },
    { exitCode: 0, stdout: 'bg-2  Other parser\n', stderr: '' },
  ])
  expect([outsideFork.exitCode, outsideFork.stdout, outsideFork.stderr.startsWith('cmod sessions: ')]).toEqual([1, '', true])
  expect(outsideFork.stderr).toContain('worker')
  expect([untitled.exitCode, untitled.stderr]).toEqual([1, 'cmod sessions: cmod sessions start takes --title <title>, a few words that name the task.\n'])
  expect(acted).toEqual([
    ['planner', 'startBackgroundTask', { prompt: 'Upgrade every dependency.', title: 'Upgrade', isBackground: true, model: 'sonnet', device: 'devbox' }],
    ['planner', 'forkSession', { prompt: 'Try the other parser.', title: 'Other parser', isBackground: true, at: 'm3', source: 'worker' }],
  ])
})

const coreSource = join(import.meta.dir, '..', '..', 'core', 'src')

const codexProgram = `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Harness', {
  capabilities: () => ({ harness: 'codex', canFork: false, canResume: true }),
  launch: (intent) => ({ program: '/bin/sh', args: ['-c', 'echo codex-1'], env: {}, cwd: intent.cwd, isDetached: true }),
})
`

const silentProgram = `import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
provide('cmod/Sessions', {
  sessions: () => new Promise(() => undefined),
  search: () => new Promise(() => undefined),
})
`

test.concurrent('cmod sessions list and search with --timeout 1s leave out a sessions provider that does not answer, and name it on stderr, with --json as one line', async () => {
  const { home, stop } = await servedSessions({ planner: {} })
  await writeFiles(home, { 'silent.ts': silentProgram, 'bin/silent-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/silent.ts"\n` })
  expect(await startCmod(home, 'program', 'silent', '--no-wait', '--', 'silent-provider').firstLine()).toBe('provided')
  const device = JSON.parse((await cmodWith(home, outside, 'device', '--json')).stdout) as { readonly name: string }

  const started = Date.now()
  const listed = await cmodWith(home, outside, 'sessions', 'list', '--every-project', '--timeout', '1s')
  const searched = await cmodWith(home, outside, 'sessions', 'search', 'anything', '--every-project', '--timeout', '1s', '--json')
  const elapsed = Date.now() - started
  stop()

  expect(elapsed).toBeLessThan(3000 * 2)
  expect([listed.exitCode, listed.stderr]).toEqual([0, `cmod sessions: ${device.name} did not answer within 1s, so its sessions are left out.\n`])
  expect([searched.exitCode, searched.stderr]).toEqual([0, `${JSON.stringify({ skipped: [{ device: device.name, reason: 'timeout' }] })}\n`])
})

const printedPid = async (child: { readonly stdout: ReadableStream<Uint8Array> }) => Number(new TextDecoder().decode((await child.stdout.getReader().read()).value).trim())

const started = () => ({ id: 'bg-1', title: 'Walk', openedBy: '', openedAt: '2026-11-25T10:00:00.000Z', isBackground: true })

test.concurrent('a script under a session starts that session\'s background task with the session variable unset, so does a command that only carries the variable, and a command a person types into an interactive shell starts none', async () => {
  const { home, acted, stop } = await servedSessions({ planner: { startBackgroundTask: started } }, { isFake: true })
  const env = { ...environment(home), CLAUDE_CODE_SESSION_ID: '' }
  const agent = spawned(['sh', '-c', 'read go; "$0" sessions start "Walk." --title Walk; exit $?', cmodBinary], { cwd: home, env, stdin: 'pipe', stdout: 'pipe' })
  await fakeRunning(home, { planner: { pid: agent.pid } })
  void agent.stdin.write('go\n')
  void agent.stdin.end()
  const walked = [await agent.exited, await new Response(agent.stdout).text()]
  const carried = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '', CMOD_FAKE_SESSION: 'planner' }, 'sessions', 'start', 'Carried.', '--title', 'Carried')
  const person = spawned(['sh', '-i'], { cwd: home, env: { ...env, CMOD_FAKE_SESSION: 'planner' }, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })
  void person.stdin.write(`"${cmodBinary}" task start "Typed." --title Typed\nexit\n`)
  void person.stdin.end()
  const typed = await new Response(person.stderr).text()
  stop()

  expect([walked, carried.exitCode, carried.stderr]).toEqual([[0, 'bg-1  Walk\n'], 0, ''])
  expect(acted).toEqual([
    ['planner', 'startBackgroundTask', { prompt: 'Walk.', title: 'Walk', isBackground: true }],
    ['planner', 'startBackgroundTask', { prompt: 'Carried.', title: 'Carried', isBackground: true }],
  ])
  expect(typed).toContain('cmod task: cmod task start runs inside a session, whose task it starts, and cmod serve finds none that started this command.\n')
})

test.concurrent('a session cmod hears only from its harness lists under the session whose process is above its own, or under the one it carries unless a person typed it into an interactive shell', async () => {
  const { home, stop } = await servedSessions({}, { isFake: true })
  const env = environment(home)
  const agent = spawned(['sh', '-c', 'sleep 60 & echo $!; wait'], { env, stdout: 'pipe' })
  const tmuxed = spawned(['sleep', '60'])
  const person = spawned(['sh', '-i'], { env, stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' })
  void person.stdin.write("sh -c 'echo $$; exec sleep 60'\n")
  void person.stdin.flush()
  const [below, typed] = [await printedPid(agent), await printedPid(person)]
  await fakeRunning(home, { planner: { pid: agent.pid } })
  const carries = { harness: 'fake', id: 'planner' }
  await fakeRunning(home, { below: { pid: below }, typed: { pid: typed, carries }, carried: { pid: tmuxed.pid, carries } })
  const parents = async () => Object.fromEntries((JSON.parse((await cmodWith(home, outside, 'sessions', 'list', '--running', '--every-project', '--json')).stdout) as { readonly id: string; readonly parent?: string }[]).map((session) => [session.id, session.parent]))
  let listed = await parents()
  for (let asked = 0; asked < 40 && (listed['below'] === undefined || listed['carried'] === undefined); asked += 1) listed = await parents()
  stop()
  process.kill(below)
  process.kill(typed)

  expect(listed).toEqual({ planner: undefined, below: 'planner', typed: undefined, carried: 'planner' })
})

test.concurrent('cmod sessions start hands --harness, each --metadata entry, and every flag start does not know, in camelCase, to this session\'s background task, harnesses lists the harness of every cmod/Harness provider, and an entry name no mod could have starts nothing', async () => {
  const { home, acted, stop } = await servedSessions({ planner: { startBackgroundTask: () => ({ id: 'codex-1', title: 'Upgrade', openedBy: '', openedAt: '2026-11-25T10:00:00.000Z', isBackground: true }) } })
  await writeFiles(home, { 'codex.ts': codexProgram, 'bin/codex-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/codex.ts"\n` })
  expect(await startCmod(home, 'program', 'codex', '--no-wait', '--', 'codex-provider').firstLine()).toBe('provided')

  const started = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'start', 'Upgrade every dependency.', '--title', 'Upgrade', '--metadata', 'anyhost={"effort":"high"}', '--harness', 'codex', '--reasoning-effort', 'low', '--metadata', 'oneclaude=a@b.c')
  const harnesses = await cmodWith(home, outside, 'sessions', 'harnesses')
  const refused = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'start', 'Upgrade.', '--title', 'Upgrade', '--metadata', 'Any Host=1')
  const unvalued = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'start', 'Upgrade.', '--title', 'Upgrade', '--metadata', 'anyhost')
  stop()

  expect(started).toEqual({ exitCode: 0, stdout: 'codex-1  Upgrade\n', stderr: '' })
  expect(harnesses).toEqual({ exitCode: 0, stdout: 'claude-code\ncodex\n', stderr: '' })
  expect([refused.exitCode, refused.stderr]).toEqual([1, 'cmod sessions: "Any Host" is not a mod name: use lowercase letters, digits, and "-", starting with a letter.\n'])
  expect([unvalued.exitCode, unvalued.stderr]).toEqual([1, 'cmod sessions: cmod sessions start takes --metadata <name>=<json>, not anyhost.\n'])
  expect(acted).toEqual([['planner', 'startBackgroundTask', { prompt: 'Upgrade every dependency.', title: 'Upgrade', isBackground: true, harness: 'codex', metadata: { anyhost: { effort: 'high' }, oneclaude: 'a@b.c' }, reasoningEffort: 'low' }]])
})

test.concurrent('cmod sessions update sets and removes a metadata entry as that mod and changes the color through the cmod plugin that holds the session, refuses a name no mod could have, and fork hands its model, effort, and metadata to the fork', async () => {
  const task = (id: string) => (input: unknown) => ({ id, title: (input as { readonly title: string }).title, owner: 'planner', openedBy: 'planner', openedAt: '2026-11-25T10:00:00.000Z', isBackground: true })
  const { home, acted, callers, stop } = await servedSessions({ planner: { forkSession: task('bg-2') }, worker: { callTool: () => ({ content: 'ok' }), surfaces: () => ['terminal', 'browser'], commands: () => [{ name: 'deploy', description: 'Ship the app', source: 'user' }, { name: 'handoff', description: 'Hand the session off', source: 'plugin', plugin: 'relay' }] } })

  const set = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--metadata', 'anyhost={"effort":"xhigh"}')
  const removed = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--metadata', 'oneclaude=null')
  const refused = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--metadata', 'Any Host=1')
  const settings = await cmodWith(home, outside, 'sessions', 'update', 'worker', '--color', 'blue')
  const called = await cmodWith(home, outside, 'sessions', 'call-tool', 'worker', 'Read', '{"file_path":"/work/app/a.ts"}')
  const surfaces = await cmodWith(home, outside, 'sessions', 'read', 'surfaces', 'worker')
  const commands = await cmodWith(home, outside, 'sessions', 'read', 'commands', 'worker')
  const forked = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'start', 'Try the other parser.', '--title', 'Other parser', '--fork', 'worker', '--model', 'opus', '--effort', 'low', '--metadata', 'anyhost={"effort":"low"}')
  stop()

  expect(set).toEqual({ exitCode: 0, stdout: 'Updated session worker.\n', stderr: '' })
  expect(removed).toEqual({ exitCode: 0, stdout: 'Updated session worker.\n', stderr: '' })
  expect(settings).toEqual({ exitCode: 0, stdout: 'Updated session worker.\n', stderr: '' })
  expect([refused.exitCode, refused.stderr]).toEqual([1, 'cmod sessions: "Any Host" is not a mod name: use lowercase letters, digits, and "-", starting with a letter.\n'])
  expect(called).toEqual({ exitCode: 0, stdout: '{"content":"ok"}\n', stderr: '' })
  expect(surfaces).toEqual({ exitCode: 0, stdout: 'terminal\nbrowser\n', stderr: '' })
  expect(commands).toEqual({ exitCode: 0, stdout: '/deploy  Ship the app\n/handoff  Hand the session off\n', stderr: '' })
  expect(forked).toEqual({ exitCode: 0, stdout: 'bg-2  Other parser\n', stderr: '' })
  expect(acted).toEqual([
    ['worker', 'update', { metadata: { effort: 'xhigh' } }],
    ['worker', 'update', { metadata: null }],
    ['worker', 'update', { color: 'blue' }],
    ['worker', 'callTool', { name: 'Read', input: { file_path: '/work/app/a.ts' } }],
    ['worker', 'surfaces', null],
    ['worker', 'commands', null],
    ['planner', 'forkSession', { prompt: 'Try the other parser.', title: 'Other parser', isBackground: true, model: 'opus', effort: 'low', metadata: { anyhost: { effort: 'low' } }, source: 'worker' }],
  ])
  expect(callers.slice(0, 2)).toEqual(['anyhost', 'oneclaude'])
})

test.concurrent('cmod sessions list names the device each session runs on and whether it runs, and read messages starts each line with the message id', async () => {
  const { home, stop } = await servedSessions({ worker: {} })
  const transcript = (session: string, title: string, at: string) =>
    [
      { type: 'user', uuid: `${session}-u1`, sessionId: session, timestamp: at, cwd: home, origin: { kind: 'human' }, message: { role: 'user', content: 'Rename the tree pane' } },
      { type: 'custom-title', customTitle: title, sessionId: session },
    ]
      .map((row) => `${JSON.stringify(row)}\n`)
      .join('')
  const indexed = await serveChanges(home).listen('cmod/Sessions', { part: 'indexed' })
  await writeFiles(home, {
    [`.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`]: transcript('worker', 'Tree pane rename', '2026-11-25T10:00:00.000Z').replace('worker-u1', 'u1'),
  })
  await indexed()
  const device = JSON.parse((await cmodWith(home, outside, 'device', '--json')).stdout) as { readonly name: string }

  const listed = await cmodWith(home, { ...outside, TZ: 'UTC' }, 'sessions', 'list')
  const read = await cmodWith(home, { ...outside, TZ: 'UTC' }, 'sessions', 'read', 'messages', 'worker')
  stop()

  expect(listed).toEqual({ exitCode: 0, stdout: `2026-11-25 10:00  worker  Tree pane rename  running  on ${device.name}\n`, stderr: '' })
  expect(read).toEqual({ exitCode: 0, stdout: '10:00  u1  person   Rename the tree pane\n', stderr: '' })
})

test.concurrent('cmod sessions takes any unique start of a session id, refuses an ambiguous one by naming each match, and a send names the session it reached', async () => {
  const maintainer = '345d8519-d589-441b-947d-8f4fe33a0768'
  const fork = '345dfd97-1c2b-4d3e-8f40-516273849a0b'
  const { home, acted, actedTimes, stop } = await servedSessions({ [maintainer]: {}, [fork]: {} })
  const transcript = (session: string, title: string, at: string) =>
    [
      { type: 'user', uuid: `${session}-u1`, sessionId: session, timestamp: at, cwd: home, origin: { kind: 'human' }, message: { role: 'user', content: 'Port the parser' } },
      { type: 'custom-title', customTitle: title, sessionId: session },
    ]
      .map((row) => `${JSON.stringify(row)}\n`)
      .join('')
  const folder = `.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}`
  const indexed = await serveChanges(home).listen('cmod/Sessions', { part: 'indexed' })
  await writeFiles(home, { [`${folder}/${maintainer}.jsonl`]: transcript(maintainer, 'php#', '2026-11-25T10:00:00.000Z'), [`${folder}/${fork}.jsonl`]: transcript(fork, 'php# fork', '2026-11-25T11:00:00.000Z') })
  await indexed()
  await indexed()
  const device = JSON.parse((await cmodWith(home, outside, 'device', '--json')).stdout) as { readonly name: string }

  const sent = await cmodWith(home, outside, 'sessions', 'send', '345d85', 'Rerun the deploy')
  const ambiguous = await cmodWith(home, { ...outside, TZ: 'UTC' }, 'sessions', 'send', '345d', 'Rerun the deploy')
  const missing = await cmodWith(home, outside, 'sessions', 'send', 'abcdef12', 'Rerun the deploy')
  await actedTimes(maintainer, 1)
  stop()

  expect(sent).toEqual({ exitCode: 0, stdout: `Sent message 1 to session 345d8519 (php#) in ${home} on ${device.name}. It arrives as soon as the session can take it. cmod sessions read mail 345d8519 shows when it arrives.\n`, stderr: '' })
  expect(ambiguous).toEqual({ exitCode: 1, stdout: '', stderr: `cmod sessions: 2 sessions start with 345d. Give more of the id:\n2026-11-25 11:00  ${fork}  php# fork  running  on ${device.name}\n2026-11-25 10:00  ${maintainer}  php#  running  on ${device.name}\n` })
  expect(missing).toEqual({ exitCode: 1, stdout: '', stderr: 'cmod sessions: no session id starts with abcdef12. cmod sessions list --every-project lists the sessions.\n' })
  expect(acted).toEqual([[maintainer, 'send', { type: 'prompt', text: '<cmod-message id="1">\nRerun the deploy\n</cmod-message>' }]])
})

test.concurrent('a session Claude Code records as running before cmod indexed any transcript of it is listed with every project, and its id start reaches it', async () => {
  const started = 'b2349836-f62a-4c0c-9168-42dfcd23b400'
  const { home, acted, actedTimes, stop } = await servedSessions({ [started]: {} })
  await recordedRunning(home, { '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: started, cwd: home, procStart: await procStartOf(process.pid), name: 'Upgrade', status: 'busy', startedAt: Date.parse('2026-11-25T10:00:00.000Z') }) }, 1)
  const device = JSON.parse((await cmodWith(home, outside, 'device', '--json')).stdout) as { readonly name: string }

  const listed = await cmodWith(home, outside, 'sessions', 'list', '--every-project', '--json')
  const sent = await cmodWith(home, outside, 'sessions', 'send', 'b2349836', 'Rerun the deploy')
  await actedTimes(started, 1)
  stop()

  expect([listed.exitCode, listed.stderr, (JSON.parse(listed.stdout) as readonly { readonly id: string; readonly title: string; readonly cwd: string; readonly startedAt: string; readonly isRunning: boolean; readonly process?: { readonly status: string } }[]).map(({ id, title, cwd, startedAt, isRunning, process: running }) => ({ id, title, cwd, startedAt, isRunning, status: running?.status }))]).toEqual([0, '', [{ id: started, title: 'Upgrade', cwd: home, startedAt: '2026-11-25T10:00:00.000Z', isRunning: true, status: 'running' }]])
  expect(sent).toEqual({ exitCode: 0, stdout: `Sent message 1 to session b2349836 (Upgrade) in ${home} on ${device.name}. It is working, so it reads the message at its next tool call, or once its turn ends. cmod sessions read mail b2349836 shows when it arrives.\n`, stderr: '' })
  expect(acted).toEqual([[started, 'send', { type: 'prompt', text: '<cmod-message id="1">\nRerun the deploy\n</cmod-message>' }]])
})

test.concurrent('a send names the title, project, and device of the session it reached, and whether the message starts a turn now or waits in its mail', async () => {
  const { home, actedTimes, stop } = await servedSessions({ idle: {}, working: {}, asking: {} }, { isFake: true })
  const record = (session: string, status: string, extra: Readonly<Record<string, unknown>> = {}) => ({ pid: process.pid, cwd: home, title: `The ${session} one`, status, startedAt: '2026-11-25T10:00:00.000Z', ...extra })
  await fakeRunning(home, {
    idle: record('idle', 'ready'),
    working: record('working', 'running'),
    asking: record('asking', 'waiting', { waitingFor: 'permission prompt' }),
    unheld: record('unheld', 'ready'),
  })
  const device = JSON.parse((await cmodWith(home, outside, 'device', '--json')).stdout) as { readonly id: string; readonly name: string }

  const sent = [
    await cmodWith(home, outside, 'sessions', 'send', 'idle', 'Rerun the deploy'),
    await cmodWith(home, outside, 'sessions', 'send', 'idle', 'The deploy is green.', '--note'),
    await cmodWith(home, outside, 'sessions', 'send', 'working', 'Rerun the deploy'),
    await cmodWith(home, outside, 'sessions', 'send', 'asking', 'Rerun the deploy'),
    await cmodWith(home, outside, 'sessions', 'send', 'unheld', 'Rerun the deploy'),
  ]
  const json = await cmodWith(home, outside, 'sessions', 'send', 'idle', 'Rerun the deploy', '--json')
  await actedTimes('idle', 3)
  stop()

  const reached = (session: string) => `session ${session} (The ${session} one) in ${home} on ${device.name}`
  expect(sent).toEqual([
    { exitCode: 0, stdout: `Sent message 1 to ${reached('idle')}. It is idle, so the message starts a turn now. cmod sessions read mail idle shows when it arrives.\n`, stderr: '' },
    { exitCode: 0, stdout: `Sent message 2 to ${reached('idle')}. It is idle, so it reads the note with its next prompt. cmod sessions read mail idle shows when it arrives.\n`, stderr: '' },
    { exitCode: 0, stdout: `Sent message 3 to ${reached('working')}. It is working, so it reads the message at its next tool call, or once its turn ends. cmod sessions read mail working shows when it arrives.\n`, stderr: '' },
    { exitCode: 0, stdout: `Sent message 4 to ${reached('asking')}. It waits at permission prompt, so the message waits in its mail until that is answered. cmod sessions read mail asking shows when it arrives.\n`, stderr: '' },
    { exitCode: 0, stdout: `Sent message 5 to ${reached('unheld')}. No cmod plugin in it reaches cmod serve, so the message waits in its mail until one does, or until its turn ends while a command runs in its background. cmod sessions read mail unheld shows when it arrives.\n`, stderr: '' },
  ])
  expect([json.exitCode, json.stderr, JSON.parse(json.stdout)]).toEqual([0, '', { id: 6, state: 'queued', isConnected: true, session: { id: 'idle', title: 'The idle one', project: home, isRunning: true, device: { id: device.id, name: device.name }, process: { status: 'ready' } }, startsTurn: true }])
})

test.concurrent("a Claude Code record that goes away with its process while cmod reads the records fails nothing, and the other sessions still list", async () => {
  const { home, stop } = await servedSessions({})
  const procStart = await procStartOf(process.pid)
  await recordedRunning(home, { '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: 'staying', cwd: home, procStart, startedAt: Date.now() }) }, 1)
  await symlink(join(home, '.claude/sessions/gone.json'), join(home, '.claude/sessions/55681.json'))

  const listed = await cmodWith(home, outside, 'sessions', 'list', '--running', '--json')
  stop()

  expect([listed.exitCode, listed.stderr, (JSON.parse(listed.stdout) as { readonly id: string }[]).map((row) => row.id)]).toEqual([0, '', ['staying']])
})

test.concurrent("cmod sessions list --device lists only that device's sessions, by the name or id cmod device prints, and names a device cmod serve does not reach", async () => {
  const { home, stop } = await servedSessions({})
  const procStart = await procStartOf(process.pid)
  await recordedRunning(home, { '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: 'here', cwd: home, procStart, startedAt: Date.now() }) }, 1)
  const device = await cmodWith(home, outside, 'device', '--json')
  if (device.exitCode !== 0) throw new Error(device.stderr)
  const { id, name } = JSON.parse(device.stdout) as { readonly id: string; readonly name: string }

  const byName = await cmodWith(home, outside, 'sessions', 'list', '--running', '--device', name, '--json')
  const byId = await cmodWith(home, outside, 'sessions', 'list', '--running', '--device', id, '--json')
  const elsewhere = await cmodWith(home, outside, 'sessions', 'list', '--running', '--device', 'boat')
  stop()

  expect([byName.exitCode, byName.stderr, (JSON.parse(byName.stdout) as { readonly id: string }[]).map((row) => row.id)]).toEqual([0, '', ['here']])
  expect((JSON.parse(byId.stdout) as { readonly id: string }[]).map((row) => row.id)).toEqual(['here'])
  expect([elsewhere.exitCode, elsewhere.stderr]).toEqual([1, 'cmod sessions: cmod serve reaches no device boat. cmod sessions list lists each session\'s device.\n'])
})

test.concurrent('a running session lists its process and when its status last changed, from Claude Code\'s record or from what its cmod plugin told', async () => {
  const { home, plugins, stop } = await servedSessions({ told: {} })
  const procStart = await procStartOf(process.pid)
  const record = (session: string, extra: Readonly<Record<string, unknown>>) => JSON.stringify({ pid: process.pid, sessionId: session, cwd: home, procStart, startedAt: Date.parse('2026-12-07T09:00:00.000Z'), ...extra })
  await recordedRunning(home, {
    '.claude/sessions/1.json': record('recorded', { status: 'busy', statusUpdatedAt: Date.parse('2026-12-07T09:30:00.000Z') }),
    '.claude/sessions/2.json': record('told', {}),
  }, 2)
  const toldFrom = Date.now()
  await plugins[0]?.request('$/status', { session: 'told', status: 'waiting', waitingFor: { dialog: 'permission prompt' } })
  const toldTo = Date.now()

  const listed = await cmodWith(home, outside, 'sessions', 'list', '--running', '--json')
  stop()

  const rows = JSON.parse(listed.stdout) as { readonly id: string; readonly process?: { readonly statusSince?: string } }[]
  const told = rows.find((row) => row.id === 'told')
  expect(rows.find((row) => row.id === 'recorded')).toMatchObject({ process: { status: 'running', statusSince: '2026-12-07T09:30:00.000Z', pid: process.pid, startedAt: '2026-12-07T09:00:00.000Z' } })
  expect(told).toMatchObject({ process: { status: 'waiting', pid: process.pid, startedAt: '2026-12-07T09:00:00.000Z' } })
  expect(Date.parse(told?.process?.statusSince ?? '')).toBeGreaterThanOrEqual(toldFrom)
  expect(Date.parse(told?.process?.statusSince ?? '')).toBeLessThanOrEqual(toldTo)
})

test.concurrent("cmod serve stops the background session whose cmod plugin asks it to with claude stop and its job id, and any other session's Claude Code with SIGTERM, from its own process and outside the session's, and stops no other", async () => {
  const background = '515854d9-0c1a-4f2e-9d3b-6a7e8f901234'
  const { home, plugins: [stopping, other], servePid, stop } = await servedSessions({ [background]: {}, worker: {} })
  const worker = spawned(['sleep', '60'])
  await writeFiles(home, {
    'bin/claude': '#!/bin/sh\n[ "$1" = stop ] || exit 1\nholder=$(/bin/ps -o ppid= -p "$PPID" | tr -d \' \')\nprintf \'%s\\n\' "$(/bin/ps -o ppid= -p "$holder" | tr -d \' \')" "$@" > "$HOME/stopped"\necho "stopped $2"\n',
    '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: background, cwd: home, procStart: await procStartOf(process.pid), kind: 'bg', jobId: '515854d9' }),
    '.claude/sessions/2.json': JSON.stringify({ pid: worker.pid, sessionId: 'worker', cwd: home, procStart: await procStartOf(worker.pid), kind: 'interactive' }),
  })

  const stopped = await stopping?.request('$/stop', {})
  const isWorkerLeft = worker.exitCode === null && worker.signalCode === null
  const ended = await other?.request('$/stop', {})
  await worker.exited
  stop()

  expect([stopped, isWorkerLeft, ended, worker.signalCode]).toEqual([{ isStopped: true }, true, { isStopped: true }, 'SIGTERM'])
  expect((await readFile(join(home, 'stopped'), 'utf8')).trimEnd().split('\n')).toEqual([String(servePid), 'stop', '515854d9'])
  expect([endOf(home, background), endOf(home, 'worker')]).toEqual([
    { endReason: 'end', endedBy: null, exitCode: null, exitSignal: null },
    { endReason: 'end', endedBy: null, exitCode: null, exitSignal: 'SIGTERM' },
  ])
})

test.concurrent('cmod sessions refuses an empty session id, and a fork with no prompt, before it reaches any session', async () => {
  const { home, stop } = await servedSessions({})

  const ended = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: 'worker' }, 'sessions', 'end', '')
  const forked = await cmodWith(home, outside, 'sessions', 'start', '--fork', 'worker', '--attach')
  await stop()

  expect([ended.exitCode, ended.stderr, forked.exitCode, forked.stderr]).toEqual([
    1,
    'cmod sessions: cmod sessions end got an empty session id. Leave the id out for the session this command runs in.\n',
    1,
    'cmod sessions: cmod sessions start --fork takes the prompt the fork starts with, and no --attach. cmod sessions attach <session> shows it once it runs.\n',
  ])
})

test.concurrent("cmod sessions end stops a session no cmod plugin holds yet, a background one with claude stop and any other with SIGTERM to its Claude Code", async () => {
  const background = '515854d9-0c1a-4f2e-9d3b-6a7e8f901234'
  const { home, servePid, stop } = await servedSessions({})
  const [holder, worker] = [spawned(['sleep', '60']), spawned(['sleep', '60'])]
  await writeFiles(home, {
    'bin/claude': '#!/bin/sh\n[ "$1" = stop ] || exit 1\nholder=$(/bin/ps -o ppid= -p "$PPID" | tr -d \' \')\nprintf \'%s\\n\' "$(/bin/ps -o ppid= -p "$holder" | tr -d \' \')" "$@" > "$HOME/stopped"\nrm "$HOME/.claude/sessions/1.json"\necho "stopped $2"\n',
    '.claude/sessions/1.json': JSON.stringify({ pid: holder.pid, sessionId: background, cwd: home, procStart: await procStartOf(holder.pid), kind: 'bg', jobId: '515854d9' }),
    '.claude/sessions/2.json': JSON.stringify({ pid: worker.pid, sessionId: 'worker', cwd: home, procStart: await procStartOf(worker.pid), kind: 'interactive' }),
  })

  const ended = await cmodWith(home, outside, 'sessions', 'end', background)
  const endedWorker = await cmodWith(home, outside, 'sessions', 'end', 'worker')
  await worker.exited
  stop()

  expect(ended).toEqual({ exitCode: 0, stdout: `Session ${background} ended.\n`, stderr: '' })
  expect((await readFile(join(home, 'stopped'), 'utf8')).trimEnd().split('\n')).toEqual([String(servePid), 'stop', '515854d9'])
  expect([endedWorker, worker.signalCode]).toEqual([{ exitCode: 0, stdout: 'Session worker ended.\n', stderr: '' }, 'SIGTERM'])
  expect([endOf(home, background), endOf(home, 'worker')]).toEqual([
    { endReason: 'end', endedBy: 'sessions', exitCode: null, exitSignal: null },
    { endReason: 'end', endedBy: 'sessions', exitCode: null, exitSignal: 'SIGTERM' },
  ])
})

test.concurrent('cmod sessions end stops every copy of a session Claude Code runs in two processes with SIGTERM, never only the first', async () => {
  const { home, stop } = await servedSessions({})
  const copies = [spawned(['sleep', '60']), spawned(['sleep', '60'])]
  await writeFiles(home, Object.fromEntries(await Promise.all(copies.map(async (copy, index) => [`.claude/sessions/${index + 1}.json`, JSON.stringify({ pid: copy.pid, sessionId: 'twin', cwd: home, procStart: await procStartOf(copy.pid), kind: 'interactive' })]))))

  const ended = await cmodWith(home, outside, 'sessions', 'end', 'twin')
  await Promise.all(copies.map((copy) => copy.exited))
  stop()

  expect(ended.exitCode).toBe(0)
  expect(copies.map((copy) => copy.signalCode)).toEqual(['SIGTERM', 'SIGTERM'])
})

test.concurrent('cmod sessions wait --condition ready exits 0 and prints the session and ready once its process reaches ready, prints the session with --json, and exits 1 naming the status when the timeout passes first', async () => {
  const { home, stop } = await servedSessions({}, { isFake: true })
  const record = (status: string) => ({ pid: process.pid, cwd: home, status, startedAt: '2026-12-09T10:00:00.000Z' })
  await fakeRunning(home, { worker: record('running') })
  expect((await cmodWith(home, outside, 'sessions', 'wait', 'worker', '--condition', 'running', '--timeout', '30s')).exitCode).toBe(0)

  const timedOut = await cmodWith(home, outside, 'sessions', 'wait', 'worker', '--condition', 'ready', '--timeout', '1s')
  const waiting = startCmodWith(home, outside, 'sessions', 'wait', 'worker', '--condition', 'ready', '--timeout', '5s')
  await fakeRunning(home, { worker: record('ready') }, 'status')
  const reached = await waiting.done
  const json = await cmodWith(home, outside, 'sessions', 'wait', 'worker', '--condition', 'ready,waiting', '--json')
  stop()

  expect(timedOut).toEqual({ exitCode: 1, stdout: '', stderr: 'cmod sessions: session worker did not reach ready within 1000 ms, and its status is running.\n' })
  expect(reached).toEqual({ exitCode: 0, stdout: 'Session worker reached ready.\n', stderr: '' })
  expect([json.exitCode, json.stderr, JSON.parse(json.stdout)]).toMatchObject([0, '', { id: 'worker', isRunning: true, process: { status: 'ready' } }])
})

test.concurrent('cmod sessions wait returns as soon as the condition holds, with no timer of its listeners keeping the command alive', async () => {
  const { home, stop } = await servedSessions({}, { isFake: true })
  await fakeRunning(home, { worker: { pid: process.pid, cwd: home, status: 'running', startedAt: '2026-12-09T10:00:00.000Z' } })
  await cmodWith(home, outside, 'sessions', 'wait', 'worker', '--condition', 'running')

  const startedAt = performance.now()
  const waited = await cmodWith(home, outside, 'sessions', 'wait', 'worker', '--condition', 'running')
  const tookMs = performance.now() - startedAt
  stop()

  expect([waited.exitCode, waited.stderr]).toEqual([0, ''])
  expect(tookMs).toBeLessThan(1500)
})

test.concurrent('cmod sessions wait --notify returns at once, and cmod serve mails the calling session once the session reaches the condition', async () => {
  const { home, acted, actedTimes, stop } = await servedSessions({ planner: {} }, { isFake: true })
  const record = (status: string) => ({ pid: process.pid, cwd: home, status, startedAt: '2026-12-09T10:00:00.000Z' })
  await fakeRunning(home, { worker: record('running') })

  const armed = await cmodWith(home, { ...outside, CLAUDE_CODE_SESSION_ID: 'planner' }, 'sessions', 'wait', 'worker', '--condition', 'ready', '--notify')
  const before = acted.length
  await fakeRunning(home, { worker: record('ready') }, 'status')
  await actedTimes('planner', 1)
  stop()

  expect(armed).toEqual({ exitCode: 0, stdout: 'cmod serve mails this session when session worker reaches ready.\n', stderr: '' })
  expect(before).toBe(0)
  expect(acted).toMatchObject([['planner', 'send', { type: 'note', text: expect.stringContaining('Session worker reached ready.') }]])
})

test.concurrent('cmod sessions wait --notify outside Claude Code names the session it cannot mail', async () => {
  const { home, stop } = await servedSessions({}, { isFake: true })
  await fakeRunning(home, { worker: { pid: process.pid, cwd: home, status: 'running', startedAt: '2026-12-09T10:00:00.000Z' } })

  const refused = await cmodWith(home, outside, 'sessions', 'wait', 'worker', '--notify')
  stop()

  expect(refused).toEqual({ exitCode: 1, stdout: '', stderr: 'cmod sessions: wait --notify mails the session it runs in, and this command runs outside Claude Code.\n' })
})

test.concurrent('cmod sessions end --message records the message in the end of the session, and list --json shows it, and says its terminal closed with it when the process had none', async () => {
  const { home, stop } = await servedSessions({})
  const worker = spawned(['sleep', '60'])
  await writeFiles(home, {
    '.claude/sessions/1.json': JSON.stringify({ pid: worker.pid, sessionId: 'worker', cwd: home, procStart: await procStartOf(worker.pid), kind: 'interactive' }),
    [`.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}/worker.jsonl`]: `${JSON.stringify({ type: 'user', uuid: 'worker-u1', sessionId: 'worker', timestamp: '2026-12-03T00:00:00.000Z', cwd: home, origin: { kind: 'human' }, message: { role: 'user', content: 'Serve the docs' } })}\n`,
  })

  const ended = await cmodWith(home, outside, 'sessions', 'end', 'worker', '--message', 'Moved to devbox')
  await worker.exited
  await cmodWith(home, outside, 'sessions', 'index')
  const listed = JSON.parse((await cmodWith(home, outside, 'sessions', 'list', '--every-project', '--json')).stdout) as readonly { readonly id: string; readonly end?: unknown }[]
  stop()

  expect(ended).toEqual({ exitCode: 0, stdout: 'Ended worker. Its terminal closed with it, so the message is only in its end.\n', stderr: '' })
  expect(listed.find((each) => each.id === 'worker')?.end).toEqual({ reason: 'end', at: expect.any(String), by: 'sessions', message: 'Moved to devbox', exitCode: null, signal: 'SIGTERM' })
})

test.concurrent("cmod sessions end --message writes the message to the terminal of the session's process once the process ended, when that terminal outlives it", async () => {
  const { home, stop } = await servedSessions({})
  const terminal = spawned(['python3', '-I', '-c', terminalHolder], { stdout: 'pipe' })
  const reader = terminal.stdout.getReader()
  const decoder = new TextDecoder()
  let screen = ''
  const readUntil = async (done: () => boolean) => {
    while (!done()) {
      const { value, done: isClosed } = await reader.read()
      if (isClosed) throw new Error(`the pty holder closed before the screen showed what the test waits for: ${JSON.stringify(screen)}`)
      screen += decoder.decode(value)
    }
  }
  await readUntil(() => screen.includes('\n'))
  const pid = Number(screen.trim())
  screen = ''
  expect(Number.isInteger(pid)).toBe(true)
  await writeFiles(home, { '.claude/sessions/1.json': JSON.stringify({ pid, sessionId: 'worker', cwd: home, procStart: await procStartOf(pid), kind: 'interactive' }) })

  const ended = await cmodWith(home, outside, 'sessions', 'end', 'worker', '--message', 'Moved to devbox')
  await readUntil(() => screen.includes('Moved to devbox'))
  stop()

  expect(ended).toEqual({ exitCode: 0, stdout: 'Ended worker. Its terminal shows the message.\n', stderr: '' })
  expect(screen).toContain('\nMoved to devbox')
})

test.concurrent("cmod sessions end stops a session in a herdr-core terminal with terminal.kill, says it ended only once Claude Code's record is gone, and names the dialog a session it could not stop waits on", async () => {
  const asked: { stop: () => Promise<unknown>; stopped?: Promise<unknown> } = { stop: async () => undefined }
  const { home, plugins, servePid, stop } = await servedSessions({
    herdr: {
      end: () => {
        asked.stopped = asked.stop()
        return { ends: 'now' }
      },
    },
    plain: {
      end: () => {
        writeFileSync(join(home, '.claude/sessions/2.json'), record('plain', servePid, 'waiting', { waitingFor: 'dialog open', statusUpdatedAt: Date.now() }))
        return { ends: 'now' }
      },
    },
  })
  asked.stop = () => plugins[0]?.request('$/stop', {}) ?? Promise.resolve()
  const herdr = Bun.spawn(['/bin/sleep', '300'])
  const started = { [herdr.pid]: await procStartOf(herdr.pid), [servePid]: await procStartOf(servePid) }
  const record = (session: string, pid: number, status: string, extra: Readonly<Record<string, unknown>> = {}) => JSON.stringify({ pid, sessionId: session, cwd: home, procStart: started[pid], kind: 'interactive', status, statusUpdatedAt: Date.parse('2026-12-03T00:00:00.000Z'), ...extra })
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
[ "$1" = connect ] || exit 2
read -r line
case "$line" in
  *terminal.list*) echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t4","pid":${herdr.pid}}]}}' ;;
  *terminal.kill*) echo "$line" >> "$HOME/hc-calls"; kill -9 ${herdr.pid}; rm "$HOME/.claude/sessions/1.json"; echo '{"jsonrpc":"2.0","id":1,"result":{"address":"t4","state":"exited"}}' ;;
esac
`,
    '.claude/sessions/1.json': record('herdr', herdr.pid, 'idle'),
    '.claude/sessions/2.json': record('plain', servePid, 'idle'),
    ...Object.fromEntries(['herdr', 'plain'].map((session) => [`.claude/projects/${home.replace(/[^A-Za-z0-9]/g, '-')}/${session}.jsonl`, `${JSON.stringify({ type: 'user', uuid: `${session}-u1`, sessionId: session, timestamp: '2026-12-03T00:00:00.000Z', cwd: home, origin: { kind: 'human' }, message: { role: 'user', content: 'Serve the docs' } })}\n`])),
  })

  const ended = await cmodWith(home, outside, 'sessions', 'end', 'herdr')
  const stopAnswer = await asked.stopped?.catch((error: unknown) => error)
  const running = await cmodWith(home, outside, 'sessions', 'list', '--running', '--json')
  await plugins[0]?.close()
  await cmodWith(home, outside, 'sessions', 'index')
  const listed = JSON.parse((await cmodWith(home, outside, 'sessions', 'list', '--every-project', '--json')).stdout) as readonly { readonly id: string; readonly end?: unknown }[]
  const waiting = await cmodWith(home, outside, 'sessions', 'end', 'plain')
  stop()

  expect(ended).toEqual({ exitCode: 0, stdout: 'Session herdr ended.\n', stderr: '' })
  expect(stopAnswer).toEqual({ isStopped: true })
  expect((JSON.parse(running.stdout) as readonly { readonly id: string }[]).map(({ id }) => id)).toEqual(['plain'])
  expect(listed.find((each) => each.id === 'herdr')?.end).toEqual({ reason: 'end', at: expect.any(String), by: 'sessions', exitCode: null, signal: null })
  expect(readFileSync(join(home, 'hc-calls'), 'utf8').trimEnd().split('\n').map((line) => (JSON.parse(line) as { readonly method: string; readonly params: unknown }).params)).toEqual([{ terminal: 't4' }])
  expect(waiting).toEqual({ exitCode: 1, stdout: '', stderr: 'cmod sessions: session plain has not ended, because it waits at dialog open. cmod terminal screen plain shows it.\n' })
})

test.concurrent("cmod terminal reads, types into, and shows a session's terminal through the program that provides cmod/Terminal", async () => {
  const { home, stop } = await servedSessions({})
  await writeFiles(home, {
    'terminal.ts': [
      "import { provide } from '@cmodjs/core/mod.js'",
      'const typed: string[] = []',
      "await provide('cmod/Terminal', { screen: async (session: string) => `${session} screen, typed ${JSON.stringify(typed)}`, press: async (_session: string, keys: string) => void typed.push(keys), show: async () => undefined }).ready",
      "console.log('provided')",
      'await new Promise(() => undefined)',
    ].join('\n'),
  })
  const provider = startCmod(home, 'run', 'terminal.ts')
  expect(await provider.firstLine()).toBe('provided')

  const unnamed = await cmodWith(home, { CLAUDE_CODE_SESSION_ID: '' }, 'terminal', 'press', 'worker', '2\\r')
  const pressed = await cmodWith(home, outside, 'terminal', 'press', 'worker', '1\\r')
  const screen = await cmodWith(home, outside, 'terminal', 'screen', 'worker')
  const shown = await cmodWith(home, outside, 'terminal', 'show', 'worker', 'peek')
  const misplaced = await cmodWith(home, outside, 'terminal', 'show', 'worker', 'sideways')
  provider.child.kill()
  stop()

  expect([pressed, screen, shown]).toEqual([
    { exitCode: 0, stdout: 'Typed the keys into session worker.\n', stderr: '' },
    { exitCode: 0, stdout: 'worker screen, typed ["1\\r"]\n', stderr: '' },
    { exitCode: 0, stdout: 'Showed the terminal of session worker (peek).\n', stderr: '' },
  ])
  expect([misplaced.exitCode, misplaced.stderr]).toEqual([1, 'cmod terminal: cmod terminal show takes focus, peek, tab, right, down, hide, not sideways.\n'])
  expect([unnamed.exitCode, unnamed.stderr]).toEqual([1, expect.stringContaining('Say who does this')])
})

test.concurrent("cmod sessions export writes a session's files, read --exports reads them on another computer, and import puts the session there", async () => {
  const [source, target] = [await temporaryHome(), await temporaryHome()]
  const session = '7c1f0a52-3d6e-4b8a-9f21-0e5d4c3b2a19'
  const project = join(source, 'work/app')
  const at = (minute: number) => `2026-12-09T10:0${minute}:00.000Z`
  const rows = [
    { type: 'user', uuid: 'u1', timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Rename the tree pane' } },
    { type: 'assistant', uuid: 'a1', timestamp: at(1), cwd: project, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'I will find it first.' }] } },
  ]
  await writeFiles(source, { [`.claude/projects/${project.replace(/[^A-Za-z0-9]/g, '-')}/${session}.jsonl`]: rows.map((row) => `${JSON.stringify(row)}\n`).join('') })
  const [serving, receiving] = [startCmod(source, 'serve'), startCmod(target, 'serve')]
  await Promise.all([serving.firstLine(), receiving.firstLine()])
  const file = join(source, 'export')

  const exported = await cmodWith(source, outside, 'sessions', 'export', session, '--output', file, '--json')
  const read = await cmodWith(target, outside, 'sessions', 'read', 'messages', session, '--exports', file, '--json')
  const unimported = await cmodWith(target, outside, 'sessions', 'read', 'messages', session, '--json')
  const imported = await cmodWith(target, outside, 'sessions', 'import', file, '--json')
  const after = await cmodWith(target, outside, 'sessions', 'read', 'messages', session, '--json')
  serving.child.kill()
  receiving.child.kill()

  const messages = [
    { id: 'u1', type: 'prompt', at: at(0), session, context: 1, turn: 'u1', text: 'Rename the tree pane', from: { type: 'person' }, images: [] },
    { id: 'a1', type: 'reply', at: at(1), session, context: 1, turn: 'u1', text: 'I will find it first.' },
  ]
  expect([exported.exitCode, exported.stderr, (JSON.parse(exported.stdout) as { session: string }).session]).toEqual([0, '', session])
  expect([read.exitCode, read.stderr, JSON.parse(read.stdout)]).toEqual([0, '', messages])
  expect(unimported.exitCode).toBe(1)
  expect([imported.exitCode, imported.stderr, JSON.parse(imported.stdout)]).toEqual([0, '', { session }])
  expect([after.exitCode, after.stderr, JSON.parse(after.stdout)]).toEqual([0, '', messages])
})

test.concurrent("an import records where the conversation's last compaction starts as it writes, so the first open on that computer reads no whole transcript to find it", async () => {
  const [source, target] = [await temporaryHome(), await temporaryHome()]
  const session = '8d2e1b63-4e7f-4c9b-8a32-1f6e5d4c3b2a'
  const project = join(source, 'work/app')
  const at = (second: number) => `2026-12-09T10:00:0${second}.000Z`
  const rows = [
    { type: 'user', uuid: 'u1', timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Remember BLUE-HERON' } },
    { type: 'assistant', uuid: 'a1', timestamp: at(1), cwd: project, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Noted.' }] } },
    { type: 'system', subtype: 'compact_boundary', uuid: 'b1', parentUuid: null, timestamp: at(2), compactMetadata: { trigger: 'manual', preservedMessages: { anchorUuid: 'b1-summary', uuids: [] } } },
    { type: 'user', uuid: 'b1-summary', parentUuid: 'b1', isCompactSummary: true, timestamp: at(3), message: { role: 'user', content: 'Summary: the code word is BLUE-HERON.' } },
  ]
  await writeFiles(source, { [`.claude/projects/${project.replace(/[^A-Za-z0-9]/g, '-')}/${session}.jsonl`]: rows.map((row) => `${JSON.stringify(row)}\n`).join('') })
  const [serving, receiving] = [startCmod(source, 'serve'), startCmod(target, 'serve')]
  await Promise.all([serving.firstLine(), receiving.firstLine()])
  const file = join(source, 'export')

  await cmodWith(source, outside, 'sessions', 'export', session, '--output', file)
  const imported = await cmodWith(target, outside, 'sessions', 'import', file, '--json')
  serving.child.kill()
  receiving.child.kill()

  expect(imported.exitCode).toBe(0)
  expect((JSON.parse(await readFile(join(target, '.local/share/cmod/harness-claude-code/positions', `${session}.json`), 'utf8')) as { last?: { uuid?: string } }).last?.uuid).toBe('b1')
})

test.concurrent('while a large export waits for its reader, the harness process still exports another session', async () => {
  const home = await temporaryHome()
  const [large, small] = ['7c1f0a52-3d6e-4b8a-9f21-0e5d4c3b2a19', '8d2e1b63-4e7f-4c9b-8a32-1f6e5d4c3b2a']
  const project = join(home, 'work/app')
  const folder = project.replace(/[^A-Za-z0-9]/g, '-')
  const row = (session: string, text: string) => `${JSON.stringify({ type: 'user', uuid: 'u1', sessionId: session, timestamp: '2026-12-09T10:00:00.000Z', cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: text } })}\n`
  await writeFiles(home, {
    [`.claude/projects/${folder}/${large}.jsonl`]: `${row(large, 'Fix the cart')}${row(large, 'x'.repeat(24 * 1024 * 1024))}`,
    [`.claude/projects/${folder}/${small}.jsonl`]: row(small, 'Rename the tree pane'),
  })
  const serving = startCmod(home, 'serve')
  await serving.firstLine()
  const pipe = join(home, 'pipe')
  await Bun.spawn(['mkfifo', pipe]).exited
  const exporting = startCmodWith(home, outside, 'sessions', 'export', large, '--output', pipe)

  const exported = await cmodWith(home, outside, 'sessions', 'export', small, '--output', join(home, 'small'))
  const drain = spawned(['sh', '-c', `cat ${pipe} > /dev/null`])
  const finished = await exporting.done
  await drain.exited
  serving.child.kill()

  expect([exported.exitCode, exported.stderr]).toEqual([0, ''])
  expect([finished.exitCode, finished.stderr]).toEqual([0, ''])
})

test.concurrent('an import under a new id and title holds no row of the old id', async () => {
  const [source, target] = [await temporaryHome(), await temporaryHome()]
  const [old, renamed] = ['7c1f0a52-3d6e-4b8a-9f21-0e5d4c3b2a19', 'a1b2c3d4-0000-4000-8000-00000000abcd']
  const project = join(source, 'work/app')
  const folder = project.replace(/[^A-Za-z0-9]/g, '-')
  const at = (minute: number) => `2026-12-09T10:0${minute}:00.000Z`
  const rows = [
    { type: 'user', uuid: 'u1', sessionId: old, timestamp: at(0), cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: 'Rename the tree pane' } },
    { type: 'assistant', uuid: 'a1', sessionId: old, timestamp: at(1), cwd: project, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'I will find it first.' }] } },
  ]
  await writeFiles(source, {
    [`.claude/projects/${folder}/${old}.jsonl`]: rows.map((row) => `${JSON.stringify(row)}\n`).join(''),
    [`.claude/projects/${folder}/${old}/subagents/agent-a1.jsonl`]: `${JSON.stringify({ type: 'user', uuid: 'x1', sessionId: old, timestamp: at(2), message: { role: 'user', content: 'find the pane file' } })}\n`,
    [`.claude/file-history/${old}/abc@v1`]: 'first',
    [`.claude/tasks/session-${old.slice(0, 8)}/1.json`]: '{"id":"1"}',
  })
  const [serving, receiving] = [startCmod(source, 'serve'), startCmod(target, 'serve')]
  await Promise.all([serving.firstLine(), receiving.firstLine()])
  const file = join(source, 'export')

  await cmodWith(source, outside, 'sessions', 'export', old, '--output', file)
  const imported = await cmodWith(target, outside, 'sessions', 'import', file, '--id', renamed, '--title', 'Conflicted copy', '--json')
  const read = await cmodWith(target, outside, 'sessions', 'read', 'messages', renamed, '--json')
  const unmoved = await cmodWith(target, outside, 'sessions', 'read', 'messages', old, '--json')
  serving.child.kill()
  receiving.child.kill()

  const held = [...new Bun.Glob('**/*').scanSync({ cwd: join(target, '.claude'), onlyFiles: true, dot: true })]
  const transcript = held.filter((path) => path.endsWith(`${renamed}.jsonl`))
  const lines = readFileSync(join(target, '.claude', transcript[0] as string), 'utf8').trimEnd().split('\n')
  expect([imported.exitCode, imported.stderr, JSON.parse(imported.stdout)]).toEqual([0, '', { session: renamed }])
  expect([read.exitCode, read.stderr, (JSON.parse(read.stdout) as { id: string; session: string }[]).map((message) => [message.id, message.session])]).toEqual([0, '', [['u1', renamed], ['a1', renamed]]])
  expect(unmoved.exitCode).toBe(1)
  expect(held.filter((path) => path.includes(old) || path.includes(old.slice(0, 8))).concat(held.filter((path) => readFileSync(join(target, '.claude', path), 'utf8').includes(old)))).toEqual([])
  expect(JSON.parse(lines.at(-1) as string)).toEqual({ type: 'custom-title', customTitle: 'Conflicted copy', sessionId: renamed })
  expect(held.some((path) => path === `tasks/session-${renamed.slice(0, 8)}/1.json`)).toBe(true)
})

test.concurrent('cmod sessions names the fix when no cmod serve answers', async () => {
  const home = await temporaryHome()

  const sent = await cmodWith(home, outside, 'sessions', 'send', 'worker', 'Rerun the deploy')

  expect(sent.exitCode).toBe(1)
  expect(sent.stderr).toStartWith(`cmod sessions: cmod sessions reaches no cmod serve at ${join(home, '.local/share/cmod/serve.sock')}: `)
  expect(sent.stderr).toEndWith('. A Claude Code session with the cmod plugin starts it.\n')
})

test.concurrent("cmod sessions names Claude Code's sandbox settings when the process may not open cmod serve's socket", async () => {
  const home = await temporaryHome()
  const socket = join(home, '.local/share/cmod/serve.sock')
  await mkdir(join(home, '.local/share/cmod'), { recursive: true })
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(socket, resolve))
  await chmod(socket, 0o000)

  const listed = await cmodWith(home, outside, 'sessions', 'list')
  server.close()

  expect(listed.exitCode).toBe(1)
  expect(listed.stderr).toMatch(new RegExp(`^cmod sessions: cmod sessions may not open cmod serve's socket ${socket} \\((EACCES|EPERM)\\)\\. In Claude Code's sandbox, list the socket in sandbox\\.network\\.allowUnixSockets on macOS, turn on sandbox\\.network\\.allowAllUnixSockets on Linux, or list cmod in sandbox\\.excludedCommands\\.\n$`))
})

test('cmod sessions start --plugin-dir runs claude with the folder, writes development/<session>.json, and builds the folder\'s program under development/<session>/programs, leaving the computer\'s programs link as it was', async () => {
  const home = await temporaryHome()
  const folder = join(home, 'dev-mod')
  const store = join(home, '.local/share/cmod')
  await writeFiles(home, {
    'work/.keep': '',
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; id=; previous=; for word; do [ "$previous" = --session-id ] && id=$word; previous=$word; done; echo '{"address":"t9","agent":"claude-code","state":"live","turn":0}' ;;
  *) exit 2 ;;
esac
`,
    '.local/share/cmod/programs/hello': '#!/bin/sh\necho installed\n',
    'dev-mod/.claude-plugin/plugin.json': JSON.stringify({ name: 'dev-mod', version: '0.1.0' }),
    'dev-mod/package.json': JSON.stringify({ name: 'dev-mod' }),
    'dev-mod/cli/package.json': JSON.stringify({ name: 'hello', version: '0.1.0', bin: { hello: 'hello.sh' }, cmod: { build: `mkdir -p out && printf '#!/bin/sh\\necho developed\\n' > out/hello-${process.platform}-${process.arch} && chmod +x out/hello-${process.platform}-${process.arch}`, output: 'out' } }),
  })
  expect(await startCmodWith(home, {}, 'serve').firstLine()).toBe(`unix:${join(store, 'serve.sock')}`)

  const changed = await serveChanges(home).listen('cmod/Sessions', { part: 'running' })

  const started = await cmodWith(home, outside, 'sessions', 'start', 'hi', '--plugin-dir', folder, '--cwd', join(home, 'work'), '--json')
  const { id } = JSON.parse(started.stdout) as { readonly id: string }
  while (!existsSync(join(home, 'hc-args'))) await changed()
  const args = (await readFile(join(home, 'hc-args'), 'utf8')).trimEnd().split('\n')

  expect(started.stderr).toBe('')
  expect(args.slice(args.indexOf('--plugin-dir'), args.indexOf('--plugin-dir') + 2)).toEqual(['--plugin-dir', folder])
  expect(JSON.parse(await readFile(join(store, 'development', `${id}.json`), 'utf8'))).toEqual({ pluginDirs: [await realpath(folder)] })
  expect(await readFile(join(store, 'development', id, 'programs', 'hello'), 'utf8')).toBe('#!/bin/sh\necho developed\n')
  expect(await readFile(join(store, 'programs', 'hello'), 'utf8')).toBe('#!/bin/sh\necho installed\n')
})

test("an export its caller abandons stops copying within one chunk, so the harness writes no further chunk after the cancel", async () => {
  const home = await temporaryHome()
  const session = '7c1f0a52-3d6e-4b8a-9f21-0e5d4c3b2a19'
  const project = join(home, 'work/app')
  const folder = project.replace(/[^A-Za-z0-9]/g, '-')
  const size = 40 * 1024 * 1024
  const row = (text: string) => `${JSON.stringify({ type: 'user', uuid: 'u1', sessionId: session, timestamp: '2026-12-09T10:00:00.000Z', cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: text } })}\n`
  await writeFiles(home, { [`.claude/projects/${folder}/${session}.jsonl`]: `${row('Fix the cart')}${row('x'.repeat(size))}` })
  const serving = startCmod(home, 'serve')
  await serving.firstLine()
  const pipe = join(home, 'pipe')
  await Bun.spawn(['mkfifo', pipe]).exited
  const reading = Bun.spawn(['sh', '-c', `exec 3<${pipe}; head -c 1048576 <&3 > /dev/null; echo first; read go; cat <&3 | wc -c`], { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })
  const exporting = startCmodWith(home, outside, 'sessions', 'export', session, '--output', pipe)
  const lines = reading.stdout.pipeThrough(new TextDecoderStream()).getReader()
  await lines.read()

  exporting.child.kill()
  await exporting.child.exited
  await reading.stdin.write('go\n')
  await reading.stdin.end()
  const received = Number((await lines.read()).value?.trim())
  await reading.exited
  serving.child.kill()

  expect(received).toBeGreaterThan(0)
  expect(received).toBeLessThan(size / 2)
})

const exportToStdout = 'rm -f "$3"; mkfifo "$3"; { "$1" sessions export "$2" --output "$3" >&2 || { : 1<>"$3"; exit 1; }; } & cat "$3"; wait $!'

const endsWithin = (ms: number, done: Promise<unknown>) => Promise.race([done.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms))])

async function exportedSession(): Promise<{ home: string; session: string }> {
  const home = await temporaryHome()
  const session = '7c1f0a52-3d6e-4b8a-9f21-0e5d4c3b2a19'
  const project = join(home, 'work/app')
  const folder = project.replace(/[^A-Za-z0-9]/g, '-')
  const row = (text: string) => `${JSON.stringify({ type: 'user', uuid: 'u1', sessionId: session, timestamp: '2026-12-09T10:00:00.000Z', cwd: project, origin: { kind: 'human' }, message: { role: 'user', content: text } })}\n`
  await writeFiles(home, {
    [`.claude/projects/${folder}/${session}.jsonl`]: `${row('Fix the cart')}${row('x'.repeat(24 * 1024 * 1024))}`,
  })
  return { home, session }
}

async function exportInFlight(kill: (home: string, serving: ReturnType<typeof startCmod>) => Promise<void>): Promise<boolean> {
  const { home, session } = await exportedSession()
  const serving = startCmod(home, 'serve')
  await serving.firstLine()
  const exporting = Bun.spawn(['sh', '-c', exportToStdout, 'sh', cmodBinary, session, join(home, 'pipe')], { cwd: home, env: { ...environment(home), ...outside }, stdout: 'pipe', stderr: 'pipe' })
  const output = exporting.stdout.getReader()
  await output.read()

  await kill(home, serving)
  const drained = (async () => {
    while (!(await output.read()).done);
  })()
  const ended = await endsWithin(5000, Promise.all([drained, exporting.exited]))
  exporting.kill()
  return ended
}

test('an export ends within 5 s with its answer or an error when cmod serve is killed and starts again during it', async () => {
  let restarted: ReturnType<typeof startCmod> | undefined
  const ended = await exportInFlight(async (home, serving) => {
    serving.child.kill('SIGKILL')
    await serving.child.exited
    restarted = startCmod(home, 'serve')
    await restarted.firstLine()
  })
  restarted?.child.kill()

  expect(ended).toBe(true)
})

test('an export ends within 5 s with its answer or an error when the program that provides cmod/Harness is killed during it', async () => {
  let serving: ReturnType<typeof startCmod> | undefined
  const ended = await exportInFlight(async (home, served) => {
    serving = served
    const { pid } = JSON.parse(await readFile(join(home, '.local/share/cmod/instances/cmod-claude-code/cmod-claude-code.json'), 'utf8')) as { pid: number }
    process.kill(pid, 'SIGKILL')
  })
  serving?.child.kill()

  expect(ended).toBe(true)
})
