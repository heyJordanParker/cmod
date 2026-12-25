import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Sessions } from '@cmodjs/core/src/mod.js'
import { sessionWithProcess } from '../src/attach.js'
import { cmod, cmodWith, deleteTemporaryHomes, fakeHarness, fakeSession, spawningTestLimitMs, startCmod, startCmodTyping, startCmodWith, temporaryHome, waitFor, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const outside = { CLAUDE_CODE_SESSION_ID: '', CMOD_AS: 'app+probe' }

const recordOf = (home: string, session: string, pid: number) => JSON.stringify({ pid, sessionId: session, cwd: join(home, 'work'), kind: 'interactive', entrypoint: 'cli', status: 'idle', startedAt: Date.now() - 5_000, statusUpdatedAt: Date.now() })

const terminalsOf = (address: string, pid: number) => `${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { terminals: [{ address, pid }] } })}\n`

const transcriptOf = (home: string) =>
  [
    { type: 'user', cwd: join(home, 'work'), sessionId: 'owned', timestamp: '2026-12-07T09:00:00.000Z', uuid: 'row-1', message: { role: 'user', content: 'Fix the login test' } },
    { type: 'assistant', cwd: join(home, 'work'), sessionId: 'owned', timestamp: '2026-12-07T09:00:05.000Z', uuid: 'row-2', message: { role: 'assistant', content: [{ type: 'text', text: 'Login test fixed.' }] } },
    { type: 'system', subtype: 'turn_duration', cwd: join(home, 'work'), sessionId: 'owned', timestamp: '2026-12-07T09:00:06.000Z', uuid: 'row-3', durationMs: 6000 },
  ]
    .map((row) => JSON.stringify(row))
    .join('\n')

const transcriptPath = (home: string) => `.claude/projects/${join(home, 'work').replace(/[^A-Za-z0-9]/g, '-')}/owned.jsonl`

const servings = new Map<string, ReturnType<typeof startCmod>>()

async function runningInTerminal(pid = process.pid) {
  const home = await temporaryHome()
  await writeFiles(home, {
    'work/.keep': '',
    [transcriptPath(home)]: `${transcriptOf(home)}\n`,
    '.claude/sessions/1.json': recordOf(home, 'owned', pid),
    'hc-terminals.json': terminalsOf('t7', pid),
    '.local/share/cmod/processes.json': JSON.stringify({ owned: { openedAt: new Date(Date.now() - 10_000).toISOString() } }),
  })
  const serving = startCmod(home, 'serve')
  servings.set(home, serving)
  await serving.waitForOutput('unix:')
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  return home
}

async function fakeRunningInTerminal() {
  const home = await temporaryHome()
  await fakeSession(home, 'owned', { pid: process.pid, cwd: join(home, 'work'), startedAt: new Date(Date.now() - 5_000).toISOString() })
  await writeFiles(home, {
    'work/.keep': '',
    'hc-terminals.json': terminalsOf('t7', process.pid),
    '.local/share/cmod/processes.json': JSON.stringify({ owned: { openedAt: new Date(Date.now() - 10_000).toISOString() } }),
  })
  await startCmodWith(home, fakeHarness, 'serve').waitForOutput('unix:')
  return home
}

async function releasedInTerminal() {
  const running = Bun.spawn(['/bin/sleep', '300'])
  const home = await runningInTerminal(running.pid)
  await writeFiles(home, {
    'hc-attach-effect-t7': `kill -9 ${running.pid}; rm "$HOME/.claude/sessions/1.json"; touch "$HOME/hc-finished-t7"`,
    'hc-run-effect': `printf '%s' '${recordOf(home, 'owned', process.ppid)}' > "$HOME/.claude/sessions/777.json"; cp "$HOME/hc-terminals-t9.json" "$HOME/hc-terminals.json"`,
    'hc-terminals-t9.json': terminalsOf('t9', process.ppid),
  })
  return home
}

const attached = async (home: string) => (await readFile(join(home, 'hc-attached'), 'utf8')).trim().split('\n')

test.concurrent('cmod sessions attach on a session whose process runs in a terminal runs hc attach on that terminal', async () => {
  const home = await fakeRunningInTerminal()

  const attaching = await cmodWith(home, outside, 'sessions', 'attach', 'owned')

  expect(attaching.stderr).toBe('')
  expect(await attached(home)).toEqual(['t7'])
})

test.concurrent('cmod sessions attach labels its own herdr-core terminal with the session while it runs, so a Herdr dock shows that session, and takes the label off when it exits', async () => {
  const home = await fakeRunningInTerminal()

  const attaching = await startCmodWith(home, { HC_TERMINAL_ID: 't3', CMOD_AS: 'app+probe' }, 'sessions', 'attach', 'owned').done

  expect(attaching.exitCode).toBe(0)
  expect((await readFile(join(home, 'hc-labels'), 'utf8')).trim().split('\n')).toEqual(['t3 cmod.session=owned', 't3 cmod.session='])
})

test.concurrent('cmod sessions start --attach outside Claude Code opens an empty session in a terminal cmod owns and attaches this terminal to it, as a terminal app runs it for its claude command', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'work/.keep': '',
    'hc-run-effect': `id=; previous=; for word; do [ "$previous" = --session-id ] && id=$word; previous=$word; done
printf '{"pid":${process.pid},"sessionId":"%s","cwd":"${join(home, 'work')}","kind":"interactive","entrypoint":"cli","status":"idle","startedAt":${Date.now()},"statusUpdatedAt":${Date.now()}}' "$id" > "$HOME/.claude/sessions/1.json"
cp "$HOME/hc-terminals-t9.json" "$HOME/hc-terminals.json"`,
    'hc-terminals-t9.json': terminalsOf('t9', process.pid),
  })
  await startCmod(home, 'serve').waitForOutput('unix:')

  const attaching = await cmodWith(home, outside, 'sessions', 'start', '--attach', '--cwd', join(home, 'work'))
  const args = (await readFile(join(home, 'hc-args'), 'utf8')).trim().split('\n')

  expect([attaching.exitCode, attaching.stderr]).toEqual([0, ''])
  expect(await attached(home)).toEqual(['t9'])
  expect(args.filter((arg) => arg === '--name')).toEqual([])
})

test.concurrent('hc attach returning while the process still runs makes attach exit 0 and attach nothing again', async () => {
  const home = await fakeRunningInTerminal()

  const attaching = await cmodWith(home, outside, 'sessions', 'attach', 'owned')

  expect(attaching.exitCode).toBe(0)
  expect(attaching.stdout).toBe('')
  expect(await attached(home)).toEqual(['t7'])
})

test.concurrent('attach started while cmod serve is down waits for it, then shows its session', async () => {
  const home = await releasedInTerminal()
  servings.get(home)?.child.kill()
  await servings.get(home)?.done

  const attaching = startCmodTyping(home, outside, 'sessions', 'attach', 'owned')
  await attaching.waitForOutput('Waiting for cmod')
  await startCmod(home, 'serve').waitForOutput('unix:')
  await attaching.waitForOutput('enter: open')
  void attaching.child.stdin.write('q')
  await attaching.child.stdin.flush()
  const finished = await attaching.done

  expect([finished.exitCode, finished.stderr]).toEqual([0, ''])
})

test.concurrent('after the process ends, attach draws the session title and last reply, and enter opens it and runs hc attach on the new terminal', async () => {
  const home = await releasedInTerminal()
  const attaching = startCmodTyping(home, outside, 'sessions', 'attach', 'owned')

  await attaching.waitForOutput('enter: open')
  void attaching.child.stdin.write('\r')
  await attaching.child.stdin.flush()
  const finished = await attaching.done

  expect(finished.stdout).toContain('Fix the login test')
  expect(finished.stdout).toContain('Released')
  expect(finished.stdout).toContain('Login test fixed.')
  expect(finished.stdout).toContain('enter: open · q: detach')
  expect(finished.exitCode).toBe(0)
  expect(await attached(home)).toEqual(['t7', 't9'])
  expect(await readFile(join(home, 'hc-args'), 'utf8')).toContain('--resume\nowned')
})

test.concurrent('attach on a session with no process opens it and attaches to its new terminal with no key pressed, as a click on a sleeping session does', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'work/.keep': '',
    [transcriptPath(home)]: `${transcriptOf(home)}\n`,
    'hc-run-effect': `printf '%s' '${recordOf(home, 'owned', process.ppid)}' > "$HOME/.claude/sessions/777.json"; cp "$HOME/hc-terminals-t9.json" "$HOME/hc-terminals.json"`,
    'hc-terminals-t9.json': terminalsOf('t9', process.ppid),
  })
  await startCmod(home, 'serve').waitForOutput('unix:')
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)

  const attaching = await cmodWith(home, outside, 'sessions', 'attach', 'owned')

  expect([attaching.exitCode, attaching.stderr]).toEqual([0, ''])
  expect(attaching.stdout).not.toContain('enter: open')
  expect(await attached(home)).toEqual(['t9'])
  expect(await readFile(join(home, 'hc-args'), 'utf8')).toContain('--resume\nowned')
  await rm(join(home, '.claude/sessions/777.json'), { force: true })
})

test.concurrent('a process another client opens while attach draws the session is attached in the same run', async () => {
  const home = await releasedInTerminal()
  const attaching = startCmodTyping(home, outside, 'sessions', 'attach', 'owned')
  await attaching.waitForOutput('enter: open')

  const opened = await cmodWith(home, outside, 'sessions', 'open', 'owned')
  const finished = await attaching.done

  expect(opened.exitCode).toBe(0)
  expect(finished.exitCode).toBe(0)
  expect(await attached(home)).toEqual(['t7', 't9'])
  await rm(join(home, '.claude/sessions/777.json'), { force: true })
})

test.concurrent('a restart that lists the new process before the old terminal ends leaves the pane attached to the new terminal', async () => {
  const home = await runningInTerminal()
  await writeFiles(home, { 'hc-attach-effect-t7': 'until [ -e "$HOME/hc-go" ]; do /bin/sleep 0.05; done; rm "$HOME/.claude/sessions/1.json"; touch "$HOME/hc-finished-t7"' })
  const attaching = startCmodTyping(home, outside, 'sessions', 'attach', 'owned')
  await waitFor(join(home, 'hc-attached'))

  await writeFiles(home, {
    '.claude/sessions/777.json': recordOf(home, 'owned', process.ppid),
    'hc-terminals.json': `${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { terminals: [{ address: 't7', pid: process.pid }, { address: 't9', pid: process.ppid }] } })}\n`,
  })
  for (;;) {
    const listed = JSON.parse((await cmod(home, 'sessions', 'list', '--running', '--json')).stdout) as { process?: { pid: number } }[]
    if (listed.some((session) => session.process?.pid === process.ppid)) break
    await Bun.sleep(100)
  }
  await writeFiles(home, { 'hc-go': '' })
  const deadline = Date.now() + 10_000
  while (!(await attached(home)).includes('t9') && Date.now() < deadline) await Bun.sleep(100)
  await Promise.resolve()
    .then(() => (attaching.child.stdin.write('q'), attaching.child.stdin.flush()))
    .catch((error: unknown) => {
      if ((error as { code?: string }).code !== 'EPIPE') throw error
    })
  await attaching.done

  expect(await attached(home)).toEqual(['t7', 't9'])
  await rm(join(home, '.claude/sessions/777.json'), { force: true })
})

test.concurrent('an open attach pane stays through a restart of cmod serve, and the next open of its session attaches there', async () => {
  const home = await releasedInTerminal()
  const attaching = startCmodTyping(home, outside, 'sessions', 'attach', 'owned')
  await attaching.waitForOutput('enter: open')

  servings.get(home)?.child.kill()
  await servings.get(home)?.done
  await startCmod(home, 'serve').waitForOutput('unix:')
  const opened = await cmodWith(home, outside, 'sessions', 'open', 'owned')
  const finished = await attaching.done

  expect([opened.exitCode, finished.exitCode, finished.stderr]).toEqual([0, 0, ''])
  expect(await attached(home)).toEqual(['t7', 't9'])
  await rm(join(home, '.claude/sessions/777.json'), { force: true })
})

test.concurrent('after a session opens on another device, attach waits for that device\'s copy to show its process before it draws the follow screen', async () => {
  let reads = 0
  const sessions = { get: async () => ({ id: 'owned', process: ++reads < 4 ? undefined : { id: 'p1' } }) } as unknown as Sessions
  expect((await sessionWithProcess(sessions, 'owned' as never)).process?.id).toBe('p1' as never)
  expect(reads).toBe(4)
})
