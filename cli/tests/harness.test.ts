import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { appendFileSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { claudeCode } from '../src/claude.js'
import type { HarnessChange } from '@cmodjs/core/src/session/session.js'
import { NativeId, SessionId } from '@cmodjs/core/src/ids.js'
import { exportSession, followClaudeCode, importSession, launch, type Roots } from '../src/harness/claude-code.js'
import { deleteTemporaryHomes, spawningTestLimitMs, startOf, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const session = NativeId.parse('7c1f0a52-3d6e-4b8a-9f21-0e5d4c3b2a19')

const row = (uuid: string, cwd: string, text: string) => `${JSON.stringify({ type: 'user', uuid, sessionId: session, cwd, message: { role: 'user', content: text } })}\n`

async function rootsIn(home: string): Promise<Roots> {
  const folder = await temporaryHome()
  return { claude: join(folder, 'claude'), cmod: join(folder, 'cmod'), home }
}

test("a session exports whole, then only what changed after the cursor, and imports onto another computer under that computer's home", async () => {
  const [source, target, fresh] = [await rootsIn('/home/ana'), await rootsIn('/Users/ana'), await rootsIn('/Users/ana')]
  const transcript = join(source.claude, 'projects/-home-ana-shop', `${session}.jsonl`)
  await writeFiles(source.claude, {
    [`projects/-home-ana-shop/${session}.jsonl`]: `${row('u1', '/home/ana/shop', 'Fix the cart')}${row('u2', '/home/ana/shop/cart', 'Run the tests')}{"type":"user","uu`,
    [`projects/-home-ana-shop/${session}/subagents/agent-a1.jsonl`]: row('t1', '/home/ana/shop', 'Read the cart'),
  })
  await writeFiles(source.cmod, { [`goals/${session}.txt`]: 'Ship the cart fix' })
  const exports = await temporaryHome()

  const whole = exportSession(session, { path: join(exports, 'whole') }, source)
  importSession({ path: join(exports, 'whole') }, target)
  const moved = join(target.claude, 'projects/-Users-ana-shop', `${session}.jsonl`)
  const afterWhole = readFileSync(moved, 'utf8')

  appendFileSync(transcript, `id":"u3","cwd":"/home/ana/shop","message":{"role":"user","content":"Deploy"}}\n${row('u4', '/home/ana/shop', 'Tag it').trimEnd()}`)
  const next = exportSession(session, { path: join(exports, 'next'), since: whole.cursor }, source)
  importSession({ path: join(exports, 'next') }, target)
  const refused = (() => {
    try {
      return importSession({ path: join(exports, 'next') }, fresh)
    } catch (error) {
      return (error as Error).message
    }
  })()

  expect(afterWhole).toBe(`${row('u1', '/Users/ana/shop', 'Fix the cart')}${row('u2', '/Users/ana/shop/cart', 'Run the tests')}`)
  expect(readFileSync(moved, 'utf8')).toBe(`${row('u1', '/Users/ana/shop', 'Fix the cart')}${row('u2', '/Users/ana/shop/cart', 'Run the tests')}${JSON.stringify({ type: 'user', uuid: 'u3', cwd: '/Users/ana/shop', message: { role: 'user', content: 'Deploy' } })}\n`)
  expect(readFileSync(join(target.claude, 'projects/-Users-ana-shop', session, 'subagents/agent-a1.jsonl'), 'utf8')).toBe(row('t1', '/Users/ana/shop', 'Read the cart'))
  expect(readFileSync(join(target.cmod, `goals/${session}.txt`), 'utf8')).toBe('Ship the cart fix')
  expect(next.cursor).not.toBe(whole.cursor)
  expect(refused).toBe(`${join(exports, 'next')} continues claude/projects/-home-ana-shop/${session}.jsonl from byte ${Buffer.byteLength(`${row('u1', '/home/ana/shop', 'Fix the cart')}${row('u2', '/home/ana/shop/cart', 'Run the tests')}`)}, and this computer holds 0 bytes of it from earlier imports. Import the exports before it first.`)
})

test('a launch starts Claude Code on the id it names, with the model, effort, agent, title, and settings the start asked for', () => {
  const spec = launch({ kind: 'start', native: session, cwd: '/work/shop', prompt: 'Fix the cart', title: 'Cart fix', model: 'sonnet', effort: 'low', agentType: 'reviewer', parent: SessionId.parse('b0b0b0b0-0000-4000-8000-000000000000'), options: { compactAt: '120000' } }, new Date('2026-12-07T10:00:00.000Z'))

  expect(spec).toEqual({
    program: claudeCode(),
    args: [
      '--session-id', session, '--agent', 'reviewer', '--model', 'sonnet', '--effort', 'low', '--name', 'Cart fix',
      '--settings', JSON.stringify({ env: { CMOD_TASK: JSON.stringify({ session: 'b0b0b0b0-0000-4000-8000-000000000000', title: 'Cart fix', agentType: 'reviewer', model: 'sonnet', openedBy: '', openedAt: '2026-12-07T10:00:00.000Z', isBackground: true, settings: { effort: 'low', compactAt: 120000, agentType: 'reviewer' } }), CLAUDE_CODE_AUTO_COMPACT_WINDOW: '120000' } }),
      '--', 'Fix the cart',
    ],
    env: {},
    cwd: '/work/shop',
  })
})

test('a launch that asks for no setting puts none in CMOD_TASK, and one that asks for an effort puts it there', () => {
  const told = (intent: Parameters<typeof launch>[0]) => {
    const { args } = launch(intent, new Date('2026-12-07T10:00:00.000Z'))
    const settings = args[args.indexOf('--settings') + 1]
    return settings === undefined ? undefined : (JSON.parse(JSON.parse(settings).env.CMOD_TASK) as { settings?: unknown }).settings
  }

  expect([told({ kind: 'start', native: session, cwd: '/work/shop', parent: SessionId.parse('b0b0b0b0-0000-4000-8000-000000000000') }), told({ kind: 'start', native: session, cwd: '/work/shop', color: 'blue', effort: 'high' })]).toEqual([undefined, { effort: 'high' }])
})

test('a background launch resumes through cmod harness claude-code detach, which prints the id Claude Code picked', () => {
  const spec = launch({ kind: 'resume', native: session, cwd: '/work/shop', prompt: 'Go on', isBackground: true })

  expect([spec.isDetached, spec.args.filter((arg, at) => arg !== '--settings' && spec.args[at - 1] !== '--settings').slice(-7)]).toEqual([true, ['harness', 'claude-code', 'detach', '--', '--resume', session, '--', 'Go on'].slice(-7)])
})

test('a launch refuses a field Claude Code does not take, naming the ones it takes', () => {
  expect(() => launch({ kind: 'start', native: session, cwd: '/work/shop', options: { temperature: '0.2' } })).toThrow('Claude Code takes no field temperature. It takes model, effort, agentType, compactAt, and permissionMode.')
})

test('a launch with a permission mode starts Claude Code in it and keeps it in the task settings a resume reads back', () => {
  const { args } = launch({ kind: 'start', native: session, cwd: '/work/shop', parent: SessionId.parse('b0b0b0b0-0000-4000-8000-000000000000'), options: { permissionMode: 'plan' } }, new Date('2026-12-07T10:00:00.000Z'))
  const settings = JSON.parse(args[args.indexOf('--settings') + 1] as string) as { env: { CMOD_TASK: string } }

  expect([args[args.indexOf('--permission-mode') + 1], (JSON.parse(settings.env.CMOD_TASK) as { settings?: unknown }).settings]).toEqual(['plan', { permissionMode: 'plan' }])
})

test('a launch refuses a permission mode Claude Code does not have, naming the ones it has', () => {
  expect(() => launch({ kind: 'start', native: session, cwd: '/work/shop', options: { permissionMode: 'yolo' } })).toThrow('Claude Code takes permissionMode as one of default, acceptEdits, plan, auto, dontAsk, bypassPermissions, not yolo.')
})

test('the claude-code adapter tells when a session starts, when its status changes, when its transcript grows, and when it ends', async () => {
  const home = await temporaryHome()
  const before = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const cwd = join(home, 'work')
  const record = (status: string) => JSON.stringify({ pid: process.pid, sessionId: session, cwd, procStart, kind: 'interactive', status })
  const procStart = await startOf(process.pid)
  const told: HarnessChange[] = []
  const waiting: { part: HarnessChange['part']; heard: () => void }[] = []
  const following = followClaudeCode(
    (change) => {
      told.push(change)
      for (const each of waiting.filter((one) => one.part === change.part)) each.heard()
    },
    (error) => {
      throw error
    },
  )
  const heard = (part: HarnessChange['part']) => (told.some((change) => change.part === part) ? Promise.resolve() : new Promise<void>((resolve) => waiting.push({ part, heard: resolve })))
  try {
    await writeFiles(home, { '.claude/sessions/1.json': record('busy') })
    await heard('discovered')
    await writeFiles(home, { '.claude/sessions/1.json': record('waiting') })
    await heard('status')
    await writeFiles(home, { [`.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}/${session}.jsonl`]: row('u1', cwd, 'Fix the cart') })
    await heard('messages')
    await rm(join(home, '.claude/sessions/1.json'))
    await heard('ended')

    expect([...new Set(told.map((change) => `${change.native} ${change.part}`))]).toEqual([`${session} discovered`, `${session} status`, `${session} messages`, `${session} ended`])
  } finally {
    following.close()
    if (before === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = before
  }
})
