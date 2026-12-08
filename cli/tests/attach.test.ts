import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { cmod, deleteTemporaryHomes, spawningTestLimitMs, startCmod, startCmodTyping, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const outside = { CLAUDE_CODE_SESSION_ID: '' }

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

async function runningInTerminal() {
  const home = await temporaryHome()
  await writeFiles(home, {
    'work/.keep': '',
    [transcriptPath(home)]: `${transcriptOf(home)}\n`,
    '.claude/sessions/1.json': recordOf(home, 'owned', process.pid),
    'hc-terminals.json': terminalsOf('t7', process.pid),
    '.local/share/cmod/processes.json': JSON.stringify({ owned: { openedAt: new Date(Date.now() - 10_000).toISOString() } }),
  })
  expect((await cmod(home, 'sessions', 'index')).exitCode).toBe(0)
  const serving = startCmod(home, 'serve')
  await serving.waitForOutput('unix:')
  return home
}

async function releasedInTerminal() {
  const home = await runningInTerminal()
  await writeFiles(home, {
    'hc-attach-effect-t7': 'rm "$HOME/.claude/sessions/1.json"; touch "$HOME/hc-finished-t7"',
    'hc-run-effect': `printf '%s' '${recordOf(home, 'owned', process.ppid)}' > "$HOME/.claude/sessions/777.json"; cp "$HOME/hc-terminals-t9.json" "$HOME/hc-terminals.json"`,
    'hc-terminals-t9.json': terminalsOf('t9', process.ppid),
  })
  return home
}

const attached = async (home: string) => (await readFile(join(home, 'hc-attached'), 'utf8')).trim().split('\n')

test('cmod sessions attach on a session whose process runs in a terminal runs hc attach on that terminal', async () => {
  const home = await runningInTerminal()

  const attaching = await cmod(home, 'sessions', 'attach', 'owned')

  expect(attaching.stderr).toBe('')
  expect(await attached(home)).toEqual(['t7'])
})

test('hc attach returning while the process still runs makes attach exit 0 and attach nothing again', async () => {
  const home = await runningInTerminal()

  const attaching = await cmod(home, 'sessions', 'attach', 'owned')

  expect(attaching.exitCode).toBe(0)
  expect(attaching.stdout).toBe('')
  expect(await attached(home)).toEqual(['t7'])
})

test('after the process ends, attach draws the session title and last reply, and enter opens it and runs hc attach on the new terminal', async () => {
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

test('a process another client opens while attach draws the session is attached in the same run', async () => {
  const home = await releasedInTerminal()
  const attaching = startCmodTyping(home, outside, 'sessions', 'attach', 'owned')
  await attaching.waitForOutput('enter: open')

  const opened = await cmod(home, 'sessions', 'open', 'owned')
  const finished = await attaching.done

  expect(opened.exitCode).toBe(0)
  expect(finished.exitCode).toBe(0)
  expect(await attached(home)).toEqual(['t7', 't9'])
  await rm(join(home, '.claude/sessions/777.json'), { force: true })
})
