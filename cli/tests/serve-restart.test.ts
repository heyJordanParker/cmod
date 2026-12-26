import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { appendFile, mkdir, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { bunClock, bunFetch } from '@cmodjs/core/src/runtime/bun.js'
import { addressCall, connectRpc, RpcError, rpcCodes } from '@cmodjs/core/src/runtime/rpc.js'
import { captured, cmod, cmodWith, environment, fakeHarness, fakeSession, recordedRunning, serveChanges, spawned, startCmod, startCmodWith, procStartOf, temporaryHome, until, writeFiles, spawningTestLimitMs } from './cmod.js'
import { cmodBinary } from './cmod-binary.js'
import { claudeAnswering, cmodPluginListed } from './fake-programs.js'
import { olderRecord, project, projectFolder, servedFiles, servedHome, transcript, woken, closeClients } from './serving.js'

setDefaultTimeout(spawningTestLimitMs)

afterAll(closeClients)

test.concurrent('cmod serve restarts a running session no cmod plugin reaches, as docker restart does: it ends the process and opens the session again in a terminal that carries every label of the old one', async () => {
  const home = await temporaryHome()
  const stuck = Bun.spawn(['/bin/sh', '-c', 'exec sleep 300'], { stdout: 'ignore', stderr: 'ignore' })
  await writeFiles(home, {
    '.claude/sessions/3.json': JSON.stringify({ pid: stuck.pid, sessionId: 'stuck', cwd: project(home), procStart: await procStartOf(stuck.pid), kind: 'interactive', status: 'idle' }),
    'work/app/.keep': '',
    [`${projectFolder(home)}/stuck.jsonl`]: transcript('stuck', project(home)),
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t1","pid":${stuck.pid},"labels":{"cmod.session":"stuck","herdr.tab":"main","tab.order":"3"}}]}}' ;;
  label) printf '%s\\n' "$@" >> "$HOME/hc-label" ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; printf '{"pid":${process.pid},"sessionId":"stuck","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/4.json"; echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, stop } = await servedHome({}, home)

  const restarted = await act('restart', 'stuck').then((answer) => answer, (error: unknown) => (error as Error).message)
  const exitCode = await stuck.exited
  stop()

  expect([restarted, exitCode === 0 ? 'ended' : 'killed']).toEqual([{ runs: 'now' }, 'killed'])
  expect(woken(home).claude.slice(0, 2)).toEqual(['--resume', 'stuck'])
  expect(readFileSync(join(home, 'hc-label'), 'utf8').trimEnd().split('\n')).toEqual(['label', 't9', 'cmod.session=stuck', 'herdr.tab=main', 'tab.order=3'])
})

const movedSession = async (home: string, how: 'ran cd in a shell command' | 'used /cd' | 'started in a git worktree' | 'was resumed from a git worktree before cmod kept its folder') => {
  const started = project(home)
  const file = join(home, projectFolder(home), 'moved.jsonl')
  const row = (uuid: string, cwd: string) => `${JSON.stringify({ type: 'user', uuid, sessionId: 'moved', timestamp: '2026-11-19T10:00:00.000Z', cwd, message: { role: 'user', content: 'Fix the login test' } })}\n`
  if (how === 'ran cd in a shell command') {
    const shell = join(started, 'sub')
    await writeFiles(home, { 'work/app/sub/.keep': '' })
    return { file, rows: transcript('moved', started), given: started, shell, registers: false, move: () => appendFile(file, row('shell', shell)) }
  }
  if (how === 'started in a git worktree' || how === 'was resumed from a git worktree before cmod kept its folder') {
    const given = join(home, 'work/app-worktree')
    const shell = join(given, 'sub')
    const git = (...args: string[]) => spawned(['git', '-C', started, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { stdout: 'ignore', stderr: 'ignore' }).exited
    await writeFiles(home, { 'work/app/.keep': '' })
    await git('init', '-q')
    await git('commit', '-q', '--allow-empty', '-m', 'first')
    await git('worktree', 'add', '-q', given)
    await writeFiles(home, { 'work/app-worktree/sub/.keep': '' })
    return { file, rows: transcript('moved', started), given, shell, registers: how === 'started in a git worktree', move: () => appendFile(file, row('shell', shell)) }
  }
  const given = join(home, 'work/other')
  const moved = join(home, '.claude/projects', given.replace(/[^A-Za-z0-9]/g, '-'), 'moved.jsonl')
  return {
    file,
    rows: transcript('moved', started),
    given,
    shell: started,
    registers: true,
    move: async () => {
      await writeFiles(home, { 'work/other/.keep': '' })
      await mkdir(dirname(moved), { recursive: true })
      await rename(file, moved)
      await appendFile(moved, `${JSON.stringify({ type: 'relocated', sessionId: 'moved', relocatedCwd: given })}\n${row('cd', given)}${row('shell', started)}`)
    },
  }
}

for (const how of ['ran cd in a shell command', 'used /cd', 'started in a git worktree', 'was resumed from a git worktree before cmod kept its folder'] as const)
  for (const way of ['send', 'open', 'restart'] as const)
    test.concurrent(`cmod sessions ${way} starts a session that ${how} in the folder it was last given`, async () => {
      const home = await servedFiles(await temporaryHome())
      const stuck = way === 'restart' ? Bun.spawn(['/bin/sh', '-c', 'exec sleep 300'], { stdout: 'ignore', stderr: 'ignore' }) : undefined
      const { file, rows, given, shell, registers, move } = await movedSession(home, how)
      await writeFiles(home, {
        [file.slice(home.length + 1)]: rows,
        'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t1","pid":${stuck?.pid ?? 0},"labels":{"cmod.session":"moved"}}]}}' ;;
  label) exit 0 ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; printf '{"pid":${process.pid},"sessionId":"moved","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/4.json"; echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
      })
      const { act, stop } = await servedHome({}, home)
      await move()
      if (registers) {
        const plugin = connectRpc({ call: addressCall(bunFetch, `unix:${join(home, '.local/share/cmod/serve.sock')}`), handle: async () => null, clock: bunClock(true) })
        await plugin.request('$/registerSession', { session: 'moved', project: given, cwd: shell })
        await plugin.close()
        while (((await act('session', 'moved')) as { readonly isRunning?: boolean }).isRunning === true) await Bun.sleep(20)
      }
      if (stuck !== undefined) await writeFiles(home, { '.claude/sessions/3.json': JSON.stringify({ pid: stuck.pid, sessionId: 'moved', cwd: shell, procStart: await procStartOf(stuck.pid), kind: 'interactive', status: 'idle' }) })
      // A read of the records that takes over a second leaves restart with the list from before this one, and it then only wakes the session.
      if (stuck !== undefined) while (((await act('session', 'moved')) as { readonly isRunning?: boolean }).isRunning !== true) await Bun.sleep(20)

      await act(way, 'moved', way === 'send' ? { type: 'prompt', text: 'Run it again' } : null)
      await until(() => existsSync(join(home, 'hc-args')) && readFileSync(join(home, 'hc-args'), 'utf8').includes('--cwd\n'))
      stop()
      stuck?.kill()

      const args = readFileSync(join(home, 'hc-args'), 'utf8').split('\n')
      expect(args[args.indexOf('--cwd') + 1]).toBe(given)
    })

test.concurrent('cmod serve restarts a session no one has prompted yet as the agent chosen for it, under its own id, because it has no conversation to resume', async () => {
  const home = await temporaryHome()
  const fresh = '6d2fb9fe-c045-453c-83d4-3d6ffa8ca17a'
  const running = Bun.spawn(['/bin/sh', '-c', 'exec sleep 300'], { stdout: 'ignore', stderr: 'ignore' })
  await writeFiles(home, {
    '.claude/sessions/3.json': JSON.stringify({ pid: running.pid, sessionId: fresh, cwd: project(home), procStart: await procStartOf(running.pid), kind: 'interactive', status: 'idle' }),
    'work/app/.claude/agents/designer.md': '---\nname: designer\ndescription: Designs\n---\nDesign.\n',
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t1","pid":${running.pid},"labels":{"cmod.session":"${fresh}","herdr.tab":"main"}}]}}' ;;
  label) printf '%s\\n' "$@" >> "$HOME/hc-label" ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; printf '{"pid":${process.pid},"sessionId":"${fresh}","cwd":"/work","kind":"interactive","status":"idle","startedAt":${Date.now()}}' > "$HOME/.claude/sessions/4.json"; echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, stop } = await servedHome({}, home)

  await act('update', fresh, { agentType: 'designer' })
  const restarted = await act('restart', fresh).then((answer) => answer, (error: unknown) => (error as Error).message)
  await running.exited
  stop()

  expect(restarted).toEqual({ runs: 'now' })
  const launched = readFileSync(join(home, 'hc-args'), 'utf8').split('\n')
  expect(launched.slice(launched.indexOf('--session-id')).slice(0, 4)).toEqual(['--session-id', fresh, '--agent', 'designer'])
})

test.concurrent('cmod serve restarts no running session that runs in no herdr-core terminal, and leaves it running with the reason', async () => {
  const home = await temporaryHome()
  const stuck = Bun.spawn(['/bin/sh', '-c', 'exec sleep 300'], { stdout: 'ignore', stderr: 'ignore' })
  await writeFiles(home, {
    '.claude/sessions/3.json': JSON.stringify({ pid: stuck.pid, sessionId: 'stuck', cwd: project(home), procStart: await procStartOf(stuck.pid), kind: 'interactive', status: 'idle' }),
    'work/app/.keep': '',
    [`${projectFolder(home)}/stuck.jsonl`]: transcript('stuck', project(home)),
    'bin/hc': `#!/bin/sh
case "$1" in
  connect) read -r line; echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[]}}' ;;
  run) printf '%s\\n' "$@" >> "$HOME/hc-args"; echo '{"address":"t9","state":"live"}' ;;
  *) exit 2 ;;
esac
`,
  })
  const { act, stop } = await servedHome({}, home)

  const refused = await act('restart', 'stuck').then(() => 'restarted', (error: unknown) => (error as Error).message)
  const isRunning = stuck.exitCode === null
  stuck.kill()
  stop()

  expect({ refused, isRunning, opened: existsSync(join(home, 'hc-args')) }).toEqual({ refused: 'No session stuck runs in a herdr-core terminal on this computer.', isRunning: true, opened: false })
})

test.concurrent('two messages that reach an ended session at once wake it once, and the later one stays queued for the woken session', async () => {
  const { home, client, act, mailChanges, stop } = await servedHome()
  const nextMailChange = await mailChanges('ended')

  const answers = (await Promise.all([act('send', 'ended', { type: 'prompt', text: 'Run it again' }), act('send', 'ended', { type: 'prompt', text: 'Run it again' })])) as readonly { readonly id: number; readonly state: string }[]
  for (let change = 0; change < 3; change += 1) await nextMailChange()
  const mail = await client.request<readonly { readonly id: number; readonly deliveredAt?: string }[]>('cmod/Sessions.read', ['ended', 'mail', {}])
  stop()

  expect(answers.map(({ id, state }) => [id, state]).toSorted()).toEqual([
    [1, 'queued'],
    [2, 'queued'],
  ])
  expect(mail.map((each) => [each.id, typeof each.deliveredAt])).toEqual([
    [1, 'undefined'],
    [2, 'undefined'],
  ])
  expect(woken(home).claude).toEqual(['--resume', 'ended', '--model', 'claude-opus-5-5', '--', '<cmod-message id="1">', 'Run it again', '</cmod-message>'])
})

test.concurrent("a message to a running session no cmod plugin holds survives a cmod serve restart in mail.sqlite, and its cmod plugin's $/hold after the restart delivers it once", async () => {
  const first = await servedHome()
  const queued = await first.act('send', 'older', { type: 'prompt', text: 'Go on', from: { session: '4b1e9c2a-7d3f-4e15-9a0b-2c6d8e1f3a57', title: 'Plan' } }, { caller: 'demo' })
  await first.stopped()

  const { home, client, act, mailChanges, heardAll, stop } = await servedHome({}, first.home)
  const nextMailChange = await mailChanges('older')
  const hold = () => client.request('$/registerSession', { session: 'older', project: project(home), cwd: project(home) })
  await hold()
  await nextMailChange()
  await hold()
  const after = await act('send', 'older', { type: 'note', text: 'Tests pass.' })
  await nextMailChange()
  await nextMailChange()
  const mail = await client.request<readonly { readonly id: number; readonly deliveredAt?: string }[]>('cmod/Sessions.read', ['older', 'mail', {}])
  stop()

  expect([queued, after]).toEqual([
    { id: 1, state: 'queued', isConnected: false, isHeld: false },
    { id: 2, state: 'queued', isConnected: true, isHeld: true },
  ])
  expect(heardAll.map((each) => [(each as { readonly input: unknown }).input, (each as { readonly caller?: unknown }).caller])).toEqual([
    [{ type: 'prompt', text: '<cmod-message from="4b1e9c2a-7d3f-4e15-9a0b-2c6d8e1f3a57" title="Plan" reply="cmod sessions send 4b1e9c2a --reply-to 1">\nGo on\n</cmod-message>' }, 'demo'],
    [{ type: 'note', text: 'Tests pass.' }, undefined],
  ])
  expect(mail.map((each) => [each.id, typeof each.deliveredAt])).toEqual([
    [1, 'string'],
    [2, 'string'],
  ])
})

test.concurrent('cmod sessions send --task counts the message to that Board task, whatever its text names, after a cmod serve restart too', async () => {
  const first = await servedHome()
  const sent = await cmodWith(first.home, { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }, 'sessions', 'send', 'older', 'Fix it as #th_qdrjymwpdks7 says.', '--task', 'th_gd2mg6oo5hsq')
  await first.stopped()

  const { client, stop } = await servedHome({}, first.home)
  const mail = await client.request<readonly { readonly context: { readonly tasks: readonly string[] } }[]>('cmod/Sessions.read', ['older', 'mail', {}])
  stop()

  expect(sent).toMatchObject({ exitCode: 0, stderr: '' })
  expect(mail.map(({ context }) => context.tasks)).toEqual([['th_gd2mg6oo5hsq']])
})

test.concurrent('cmod serve reads a session record Claude Code left with bytes after its JSON, so a running session lists as running, and finds one session by its id', async () => {
  const { home, client, stop } = await servedHome()
  await recordedRunning(home, { '.claude/sessions/1.json': `${olderRecord(home, { status: 'idle' })}}` }, 1, 'status')

  const running = await client.request<readonly { readonly id: string; readonly process?: { readonly status?: string } }[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  const found = await client.request<{ readonly id: string; readonly isRunning: boolean; readonly process?: { readonly status?: string } }>('cmod/Sessions.session', ['older'])
  const missing = await client.request('cmod/Sessions.session', ['gone']).catch((error: unknown) => (error as Error).message)
  stop()

  expect(running.map(({ id, process: each }) => ({ id, status: each?.status }))).toEqual([{ id: 'older', status: 'ready' }])
  expect({ id: found.id, isRunning: found.isRunning, status: found.process?.status }).toEqual({ id: 'older', isRunning: true, status: 'ready' })
  expect(missing).toBe('No session gone on this computer.')
})

const answeredTranscript = (session: string, folder: string) =>
  [
    { type: 'user', uuid: `${session}-deploy`, sessionId: session, timestamp: '2026-11-19T10:01:00.000Z', cwd: folder, message: { role: 'user', content: 'Deploy the app' } },
    { type: 'assistant', uuid: `${session}-deployed`, sessionId: session, timestamp: '2026-11-19T10:01:02.000Z', cwd: folder, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Deployed to production.\nDetails follow.' }] } },
    { type: 'system', subtype: 'turn_duration', uuid: `${session}-d`, sessionId: session, timestamp: '2026-11-19T10:01:03.000Z', cwd: folder, durationMs: 3000 },
  ]
    .map((row) => `${JSON.stringify(row)}\n`)
    .join('')

test.concurrent("cmod serve lists a running session no cmod plugin holds with the last turn its index holds, so an older cmod plugin's session still shows its reply", async () => {
  const { home, folder, client, indexChanges, stop } = await servedHome()
  const indexed = await indexChanges()
  await appendFile(join(home, folder, 'older.jsonl'), answeredTranscript('older', project(home)))
  await indexed()

  const [listed] = await client.request<readonly { readonly lastTurn?: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  const found = await client.request<{ readonly lastTurn?: unknown }>('cmod/Sessions.session', ['older'])
  stop()

  expect(listed?.lastTurn).toEqual({ reason: 'answered', at: '2026-11-19T10:01:03.000Z', reply: 'Deployed to production.' })
  expect(found.lastTurn).toEqual({ reason: 'answered', at: '2026-11-19T10:01:03.000Z', reply: 'Deployed to production.' })
})

test.concurrent('cmod serve lists the last turn a holding cmod plugin tells over the one its index holds', async () => {
  const { home, folder, client, stop } = await servedHome()
  await writeFiles(home, { [`${folder}/older.jsonl`]: answeredTranscript('older', project(home)) })
  await client.request('$/registerSession', { session: 'older', project: project(home), cwd: project(home) })
  await client.request('$/status', { session: 'older', status: 'idle', lastTurn: { reason: 'stopped', at: '2026-11-19T10:05:00.000Z' } })

  const [listed] = await client.request<readonly { readonly lastTurn?: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  stop()

  expect(listed?.lastTurn).toEqual({ reason: 'stopped', at: '2026-11-19T10:05:00.000Z' })
})

test.concurrent('cmod serve lists a running session a cmod plugin holds with no last turn from its index, and a running one no plugin holds with its index last turn', async () => {
  const { home, folder, client, indexChanges, stop } = await servedHome()
  const indexed = await indexChanges()
  await appendFile(join(home, folder, 'older.jsonl'), answeredTranscript('older', project(home)))
  await writeFiles(home, { [`${folder}/held.jsonl`]: answeredTranscript('held', project(home)) })
  const told = new Set<string>()
  while (!told.has('older') || !told.has('held')) told.add(((await indexed()) as { readonly session: string }).session)
  await client.request('$/registerSession', { session: 'held', project: project(home), cwd: project(home) })
  await client.request('$/status', { session: 'held', status: 'idle' })

  const listed = await client.request<readonly { readonly id: string; readonly lastTurn?: unknown }[]>('cmod/Sessions.sessions', [{ project: project(home), running: true }])
  const found = await client.request<{ readonly lastTurn?: unknown }>('cmod/Sessions.session', ['held'])
  stop()

  expect(Object.fromEntries(listed.map(({ id, lastTurn }) => [id, lastTurn]))).toEqual({ held: undefined, older: { reason: 'answered', at: '2026-11-19T10:01:03.000Z', reply: 'Deployed to production.' } })
  expect(found.lastTurn).toBeUndefined()
})

test.concurrent("cmod serve reads and types into the herdr-core terminal that runs a session's process, though no cmod plugin in the session reaches it, and answers not held for a session no terminal of this computer runs", async () => {
  const { home, client, stop } = await servedHome()
  await writeFiles(home, {
    'bin/hc': `#!/bin/sh
[ "$1" = connect ] || exit 2
read -r line
case "$line" in
  *terminal.list*) echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"mac-studio/t9","pid":${process.pid}},{"address":"t2","pid":1},{"address":"t4","pid":7,"foreground":{"pid":${process.pid}}}]}}' ;;
  *terminal.read*) echo '{"jsonrpc":"2.0","id":1,"result":{"text":"the screen"}}'; echo "$line" >> "$HOME/hc-calls" ;;
  *terminal.keys*) echo '{"jsonrpc":"2.0","id":1,"result":{}}'; echo "$line" >> "$HOME/hc-calls" ;;
esac
`,
  })

  const screen = await client.request('cmod/Terminal.screen', ['older'])
  await client.request('cmod/Terminal.press', ['older', '1\r'])
  const ended = await client.request('cmod/Terminal.screen', ['ended']).catch((error: unknown) => error as RpcError)
  stop()

  expect(screen).toBe('the screen')
  expect(readFileSync(join(home, 'hc-calls'), 'utf8').trimEnd().split('\n').map((line) => (JSON.parse(line) as { readonly params: unknown }).params)).toEqual([{ terminal: 't4' }, { terminal: 't4', keys: ['1', 'enter'] }])
  expect([(ended as RpcError).message, (ended as RpcError).code]).toEqual(['No session ended runs in a herdr-core terminal on this computer.', rpcCodes.notHeld])
})

test.concurrent("a running session cmod did not open names the herdr-core terminal that runs it, so an app can attach to it", async () => {
  const home = await temporaryHome()
  await fakeSession(home, 'older', { pid: process.pid, cwd: project(home), startedAt: '2026-12-08T09:00:00.000Z' })
  await writeFiles(home, {
    'work/app/.keep': '',
    'bin/hc': `#!/bin/sh
[ "$1" = connect ] || exit 2
read -r line
case "$line" in
  *terminal.list*) echo '{"jsonrpc":"2.0","id":1,"result":{"terminals":[{"address":"t4","pid":7,"foreground":{"pid":${process.pid}}}]}}' ;;
esac
`,
  })
  const serving = startCmodWith(home, fakeHarness, 'serve')
  await serving.waitForOutput('unix:')

  const found = (await serveChanges(home).tell('cmod/Sessions', 'session', ['older'])) as { readonly process?: { readonly runner?: unknown; readonly isOwned?: boolean } }
  serving.child.kill()

  expect([found.process?.runner, found.process?.isOwned]).toEqual([{ kind: 'terminal', terminal: 't4' }, false])
})

test.concurrent('a second cmod serve exits naming the process that serves the store, and the first keeps serving, as a second postgres refuses a data folder whose postmaster.pid is live', async () => {
  const { home, client, stop } = await servedHome()

  const second = await cmod(home, 'serve')
  const listed = (await client.request('cmod/Sessions.sessions', [{ project: project(home), everyProject: true }])) as readonly unknown[]
  stop()

  expect({ exitCode: second.exitCode, stderr: second.stderr.trim().replace(/process \d+/, 'process <pid>'), isServing: listed.length > 0 }).toEqual({ exitCode: 1, stderr: `cmod serve: process <pid> already serves ${join(home, '.local/share/cmod')}, and one cmod serve serves every session of this computer.`, isServing: true })
})

test.concurrent('cmod serve takes over the serve.sock a killed cmod serve left, since no process answers on it', async () => {
  const home = await temporaryHome()
  const killed = startCmod(home, 'serve')
  await killed.firstLine()
  killed.child.kill('SIGKILL')
  await killed.done
  const isLeft = existsSync(join(home, '.local/share/cmod/serve.sock'))

  const serving = startCmod(home, 'serve')
  const address = await serving.firstLine()
  serving.child.kill()

  expect({ isLeft, address }).toEqual({ isLeft: true, address: `unix:${join(home, '.local/share/cmod/serve.sock')}` })
})


const claudeRestartingServe = (asked: string) => `#!/bin/sh
case "$(pwd -P) $*" in
  ${asked}) mkdir "$HOME/restarted" 2>/dev/null && kill -9 $(ls "$HOME/.local/share/cmod/serve.lock") && { /bin/sh -c '"$@" & wait' cmod "${cmodBinary}" serve < /dev/null > /dev/null 2>&1 & } ;;
esac
exec "$HOME/bin/claude-real" "$@"
`

async function modHome(manifest: object = {}, listed: unknown[] = cmodPluginListed) {
  const home = await temporaryHome()
  await writeFiles(home, {
    'bin/claude-real': claudeAnswering(listed),
    '.local/share/cmod/tools/oxlint/1.86.0/node_modules/.bin/oxlint': 'process.exit(0)\n',
    'demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.1.0', ...manifest }),
    'demo/package.json': JSON.stringify({ name: 'demo', files: ['src'] }),
    'demo/src/count.ts': 'export const count = 1\n',
    'asked/.keep': '',
  })
  const calls = (start: string) => readFileSync(join(home, 'claude-calls'), 'utf8').split('\n').filter((call) => call.startsWith(start))
  return { home, calls }
}

test.concurrent('cmod check passes a correct mod while cmod serve starts again during a validation', async () => {
  const { home } = await modHome()
  await writeFiles(home, { 'bin/claude': claudeRestartingServe('*" plugin validate "*') })

  const checked = await cmod(home, 'check', join(home, 'demo'))

  expect(existsSync(join(home, 'restarted'))).toBe(true)
  expect(checked.stdout).toContain('✔ Built the release as cmod publish builds it, and claude plugin validate --strict passed on it\n')
  expect(checked.stdout).toContain('✔ Claude Code loads the checkout as cmod link and claude --plugin-dir load it\n')
  expect(checked.exitCode).toBe(0)
})

test.concurrent('cmod list lists the mods while cmod serve starts again as it lists them', async () => {
  const { home } = await modHome()
  await writeFiles(home, { 'bin/claude': claudeRestartingServe('*"/asked plugin list --json"') })
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')

  const listed = await captured([cmodBinary, 'list'], { cwd: join(home, 'asked'), env: environment(home) })

  expect(existsSync(join(home, 'restarted'))).toBe(true)
  expect([listed.exitCode, listed.stderr]).toEqual([0, ''])
})

test.concurrent('a change of a plugin goes to the adapter once when cmod serve ends during it, and the command fails', async () => {
  const { home, calls } = await modHome({}, [...cmodPluginListed, { id: 'demo@market', version: '0.1.0', scope: 'user', enabled: true, installPath: '/demo' }])
  await writeFiles(home, { 'bin/claude': claudeRestartingServe('*" plugin disable "*') })

  const disabled = await cmod(home, 'disable', 'demo')

  expect([disabled.exitCode, disabled.stderr]).toEqual([1, expect.stringContaining('The connection closed')])
  expect(calls('plugin disable')).toHaveLength(1)
})

test.concurrent('a mod the adapter refuses is asked about once for each way Claude Code loads it, and cmod check names the refusal', async () => {
  const { home, calls } = await modHome({ skills: './missing' })
  await writeFiles(home, { 'bin/claude': claudeRestartingServe('never') })

  const checked = await cmod(home, 'check', join(home, 'demo'))

  expect(checked.stdout).toContain('Path not found: ./missing')
  expect(checked.exitCode).toBe(1)
  expect(calls('plugin validate').filter((call) => !call.endsWith('--json'))).toHaveLength(2)
})
