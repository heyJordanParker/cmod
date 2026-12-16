import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { claudeCode } from '../src/claude.js'
import type { HarnessChange } from '@cmodjs/core/src/session/session.js'
import { NativeId, SessionId } from '@cmodjs/core/src/ids.js'
import { agentType, exportSession, followClaudeCode, importSession, launch, type Roots } from '../src/harness/claude-code.js'
import * as fake from '../src/harness/fake.js'
import { cmodBinary } from './cmod-binary.js'
import { deleteTemporaryHomes, environment, fakeSession, goneProcessId, spawned, spawningTestLimitMs, procStartOf, temporaryHome, until, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const session = NativeId.parse('7c1f0a52-3d6e-4b8a-9f21-0e5d4c3b2a19')

const row = (uuid: string, cwd: string, text: string) => `${JSON.stringify({ type: 'user', uuid, sessionId: session, cwd, message: { role: 'user', content: text } })}\n`

async function rootsIn(home: string, { checkout = home, claudeTmp = '/tmp/claude-501' }: { checkout?: string; claudeTmp?: string } = {}): Promise<Roots> {
  const folder = await temporaryHome()
  return { claude: join(folder, 'claude'), claudeTmp, cmod: join(folder, 'cmod'), home, checkout }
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

  const whole = await exportSession(session, { path: join(exports, 'whole') }, source)
  importSession({ paths: [join(exports, 'whole')] }, target)
  const moved = join(target.claude, 'projects/-Users-ana-shop', `${session}.jsonl`)
  const afterWhole = readFileSync(moved, 'utf8')

  appendFileSync(transcript, `id":"u3","cwd":"/home/ana/shop","message":{"role":"user","content":"Deploy"}}\n${row('u4', '/home/ana/shop', 'Tag it').trimEnd()}`)
  const next = await exportSession(session, { path: join(exports, 'next'), since: whole.cursor }, source)
  importSession({ paths: [join(exports, 'next')] }, target)
  const refused = (() => {
    try {
      return importSession({ paths: [join(exports, 'next')] }, fresh)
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

test('a session exports every file it owns and imports onto another computer with every root rewritten', async () => {
  const source = await rootsIn('/home/ana', { checkout: '/home/ana/work/shop', claudeTmp: '/tmp/claude-1000' })
  const target = await rootsIn('/Users/ana')
  const cwd = '/home/ana/work/shop/cart'
  const edge = 8 * 1024 * 1024
  const marker = '/home/ana/work/shop/cart/edge.ts'
  const cart = (at: { readonly cwd: string; readonly claude: string; readonly tmp: string }) =>
    [
      row('u1', at.cwd, 'Fix the cart'),
      `${JSON.stringify({ type: 'user', uuid: 'r1', sessionId: session, cwd: at.cwd, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: `${at.cwd}/x.ts` }] } })}\n`,
      `${JSON.stringify({ type: 'attachment', uuid: 'a1', sessionId: session, cwd: at.cwd, attachment: { type: 'plan_file_reference', planFilePath: `${at.claude}/plans/cart-plan.md`, scratch: `${at.tmp}/out.txt` } })}\n`,
      `${JSON.stringify({ type: 'user', uuid: 'v1', sessionId: session, cwd: at.cwd, message: { role: 'user', content: '[Pasted text #1 +3 lines]', contentHash: 'c0ffee11' } })}\n`,
    ].join('')
  const big = (path: string, filler: number) => `${JSON.stringify({ type: 'user', uuid: 'big', sessionId: session, cwd: path.slice(0, path.lastIndexOf('/')), message: { role: 'user', content: `${'x'.repeat(filler)} ${path} end` } })}\n`
  const sourceTranscript = `projects/-home-ana-work-shop-cart/${session}.jsonl`
  await writeFiles(source.claude, {
    [`projects/-home-ana-work-shop-cart/${session}/subagents/agent-a1.jsonl`]: row('t1', cwd, 'Read the cart'),
    [`projects/-home-ana-work-shop-cart/${session}/subagents/agent-a1.meta.json`]: '{"agentType":"explorer","description":"Read /home/ana/work/shop/cart/x.ts"}',
    [`file-history/${session}/abc123@v1`]: 'export const path = "/home/ana/work/shop/cart/x.ts"\n',
    [`session-env/${session}/hook-1.sh`]: 'export CART=/home/ana/work/shop/cart\n',
    [`tasks/${session}/1.json`]: '{"id":"1","subject":"Fix /home/ana/work/shop/cart"}',
    [`tasks/${session}/.lock`]: '',
    [`tasks/session-7c1f0a52/2.json`]: '{"id":"2","subject":"Tag /home/ana/work/shop"}',
    'paste-cache/c0ffee11.txt': 'pasted from /home/ana/work/shop/cart\n',
    'paste-cache/dead0000.txt': 'pasted elsewhere\n',
    'plans/cart-plan.md': 'Plan for /home/ana/work/shop/cart\n',
    'plans/other-plan.md': 'Plan for another session\n',
    'history.jsonl': `${JSON.stringify({ display: 'fix the cart', project: cwd, sessionId: session })}\n${JSON.stringify({ display: 'something else', project: '/home/ana/other', sessionId: 'b0b0b0b0-0000-4000-8000-000000000000' })}\n`,
  })
  await writeFiles(source.cmod, { [`goals/${session}.txt`]: 'Ship the cart fix in /home/ana/work/shop' })
  const exports = await temporaryHome()
  const file = join(exports, 'cart')
  const exported = async (filler: number) => {
    await writeFiles(source.claude, { [sourceTranscript]: `${cart({ cwd, claude: source.claude, tmp: '/tmp/claude-1000/shop' })}${big(marker, filler)}` })
    await exportSession(session, { path: file }, source)
    return readFileSync(file).indexOf(marker)
  }
  const first = await exported(edge)
  const markedAt = edge - 10
  expect(await exported(edge + markedAt - first)).toBe(markedAt)

  importSession({ paths: [file], cwd: '/Users/ana/code/shop/cart' }, target)

  const project = join(target.claude, 'projects/-Users-ana-code-shop-cart')
  const moved = { cwd: '/Users/ana/code/shop/cart', claude: target.claude, tmp: '/tmp/claude-501/shop' }
  expect(readFileSync(join(project, `${session}.jsonl`), 'utf8')).toBe(`${cart(moved)}${big('/Users/ana/code/shop/cart/edge.ts', edge + markedAt - first)}`)
  expect(readFileSync(join(project, session, 'subagents/agent-a1.jsonl'), 'utf8')).toBe(row('t1', '/Users/ana/code/shop/cart', 'Read the cart'))
  expect(readFileSync(join(project, session, 'subagents/agent-a1.meta.json'), 'utf8')).toBe('{"agentType":"explorer","description":"Read /Users/ana/code/shop/cart/x.ts"}')
  expect(readFileSync(join(target.claude, `file-history/${session}/abc123@v1`), 'utf8')).toBe('export const path = "/home/ana/work/shop/cart/x.ts"\n')
  expect(readFileSync(join(target.claude, `session-env/${session}/hook-1.sh`), 'utf8')).toBe('export CART=/Users/ana/code/shop/cart\n')
  expect(readFileSync(join(target.claude, `tasks/${session}/1.json`), 'utf8')).toBe('{"id":"1","subject":"Fix /Users/ana/code/shop/cart"}')
  expect(readFileSync(join(target.claude, 'tasks/session-7c1f0a52/2.json'), 'utf8')).toBe('{"id":"2","subject":"Tag /Users/ana/code/shop"}')
  expect(readFileSync(join(target.claude, 'paste-cache/c0ffee11.txt'), 'utf8')).toBe('pasted from /Users/ana/code/shop/cart\n')
  expect(readFileSync(join(target.claude, 'plans/cart-plan.md'), 'utf8')).toBe('Plan for /Users/ana/code/shop/cart\n')
  expect(readFileSync(join(target.claude, 'history.jsonl'), 'utf8')).toBe(`${JSON.stringify({ display: 'fix the cart', project: '/Users/ana/code/shop/cart', sessionId: session })}\n`)
  expect(readFileSync(join(target.cmod, `goals/${session}.txt`), 'utf8')).toBe('Ship the cart fix in /Users/ana/code/shop')
  expect([existsSync(join(target.claude, `tasks/${session}/.lock`)), existsSync(join(target.claude, 'paste-cache/dead0000.txt')), existsSync(join(target.claude, 'plans/other-plan.md'))]).toEqual([false, false, false])
})

test('an export after a cursor where nothing changed writes only its header, though a transcript ends inside a line', async () => {
  const source = await rootsIn('/home/ana')
  await writeFiles(source.claude, {
    [`projects/-home-ana-shop/${session}.jsonl`]: `${row('u1', '/home/ana/shop', 'Follow cart-plan.md')}{"type":"user","uu`,
    [`file-history/${session}/abc@v1`]: 'first',
    'plans/cart-plan.md': 'Plan one',
  })
  await writeFiles(source.cmod, { [`goals/${session}.txt`]: 'Ship it' })
  await writeFiles(source.claude, { 'history.jsonl': `${JSON.stringify({ display: 'fix', project: '/home/ana/shop', sessionId: session })}\n` })
  const exports = await temporaryHome()
  const whole = await exportSession(session, { path: join(exports, 'whole') }, source)

  const next = await exportSession(session, { path: join(exports, 'next'), since: whole.cursor }, source)

  const lines = readFileSync(join(exports, 'next'), 'utf8').split('\n')
  expect([lines.length, JSON.parse(lines[0] as string).session, lines[1]]).toEqual([2, session, ''])
  expect(next.cursor).toBe(whole.cursor)
})

test('an export after a cursor names a file that went away, and import deletes it', async () => {
  const [source, target] = [await rootsIn('/home/ana'), await rootsIn('/Users/ana')]
  const cwd = '/home/ana/shop'
  const transcript = join(source.claude, 'projects/-home-ana-shop', `${session}.jsonl`)
  await writeFiles(source.claude, {
    [`projects/-home-ana-shop/${session}.jsonl`]: row('u1', cwd, 'Follow cart-plan.md'),
    [`file-history/${session}/abc@v1`]: 'first',
    [`file-history/${session}/def@v1`]: 'second',
    'plans/cart-plan.md': 'Plan one',
  })
  const exports = await temporaryHome()
  const whole = await exportSession(session, { path: join(exports, 'whole') }, source)
  importSession({ paths: [join(exports, 'whole')] }, target)

  await rm(join(source.claude, `file-history/${session}/abc@v1`))
  await writeFiles(source.claude, { 'plans/cart-plan.md': 'Plan two, edited' })
  appendFileSync(transcript, row('u2', cwd, 'Go on'))
  const next = await exportSession(session, { path: join(exports, 'next'), since: whole.cursor }, source)
  const afterEdit = readFileSync(join(exports, 'next'), 'utf8')
  importSession({ paths: [join(exports, 'next')] }, target)
  const afterRemoval = [existsSync(join(target.claude, `file-history/${session}/abc@v1`)), readFileSync(join(target.claude, `file-history/${session}/def@v1`), 'utf8'), readFileSync(join(target.claude, 'plans/cart-plan.md'), 'utf8')]

  await rm(join(source.claude, 'plans/cart-plan.md'))
  await exportSession(session, { path: join(exports, 'last'), since: next.cursor }, source)
  const afterPlan = readFileSync(join(exports, 'last'), 'utf8')
  importSession({ paths: [join(exports, 'last')] }, target)

  expect(afterEdit).toContain(`{"name":"claude/file-history/${session}/abc@v1","isRemoved":true}\n`)
  expect(afterEdit).toContain('"name":"claude/plans/cart-plan.md"')
  expect(afterEdit).toContain('Plan two, edited')
  expect(afterEdit).not.toContain('def@v1')
  expect(afterEdit).not.toContain('Follow cart-plan.md')
  expect(afterRemoval).toEqual([false, 'second', 'Plan two, edited'])
  expect(afterPlan).toContain('{"name":"claude/plans/cart-plan.md","isRemoved":true}\n')
  expect(existsSync(join(target.claude, 'plans/cart-plan.md'))).toBe(false)
})

test('an export that is aborted between chunks stops, deletes its partial file, and the next export of the same process completes', async () => {
  const source = await rootsIn('/home/ana')
  const chunk = 8 * 1024 * 1024
  await writeFiles(source.claude, { [`projects/-home-ana-shop/${session}.jsonl`]: `${row('u1', '/home/ana/shop', 'Fix the cart')}${row('u2', '/home/ana/shop', 'x'.repeat(chunk * 3))}` })
  const exports = await temporaryHome()
  const pipe = join(exports, 'pipe')
  await Bun.spawn(['mkfifo', pipe]).exited
  const cancel = new AbortController()
  const exporting = exportSession(session, { path: pipe }, source, cancel.signal).then(
    () => undefined,
    (error: unknown) => error,
  )
  const reader = spawned(['cat', pipe], { stdout: 'pipe' }).stdout.getReader()
  await reader.read()
  cancel.abort()
  while (!(await reader.read()).done);
  const stopped = await exporting

  const next = await exportSession(session, { path: join(exports, 'next') }, source)

  expect([(stopped as Error | undefined)?.name, existsSync(pipe)]).toEqual(['AbortError', false])
  expect(next.cursor).not.toBe('')
  expect(readFileSync(join(exports, 'next')).length).toBeGreaterThan(chunk * 3)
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

test('a launch passes the arguments after -- to Claude Code, and --disable-plugins turns off every installed plugin but cmod and the folders it loads, for that session only', async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    '.claude/plugins/installed_plugins.json': JSON.stringify({ plugins: { 'cmod@cmod': [], 'modes@modes': [], 'demo@market': [], 'inbox@linked': [] } }),
    'checkout/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '1.0.0' }),
  })
  const before = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    const { args } = launch({ kind: 'start', native: session, cwd: '/work/shop', prompt: 'Probe it', pluginDirs: [join(home, 'checkout')], disablesInstalledPlugins: true, args: ['--debug-file', '/tmp/probe.log'] })

    expect(args.slice(args.indexOf('--settings'))).toEqual(['--settings', JSON.stringify({ enabledPlugins: { 'modes@modes': false, 'inbox@linked': false } }), '--debug-file', '/tmp/probe.log', '--', 'Probe it'])
  } finally {
    if (before === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = before
  }
})

test("the Claude Code adapter reads an agent type's frontmatter by its name from the nearest project's agents, a folder's AGENT.md included, before the person's own", async () => {
  const home = await temporaryHome()
  await writeFiles(home, {
    'work/app/.claude/agents/jarvis/AGENT.md': '---\nname: jarvis\nsingle-instance: true\n---\nThe CTO.\n',
    'work/.claude/agents/cto.md': '---\nname: cto\n---\n',
    '.claude/agents/renamed.md': '---\nname: reviewer\nmodel: opus\n---\n',
    '.claude/agents/jarvis.md': '---\nname: jarvis\n---\n',
  })
  const before = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  try {
    const cwd = join(home, 'work/app/src')
    mkdirSync(cwd, { recursive: true })

    expect(await agentType('jarvis', cwd)).toEqual({ name: 'jarvis', 'single-instance': true })
    expect(await agentType('cto', cwd)).toEqual({ name: 'cto' })
    expect(await agentType('reviewer', cwd)).toEqual({ name: 'reviewer', model: 'opus' })
    expect(await agentType('nobody', cwd)).toBeNull()
  } finally {
    if (before === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = before
  }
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

test('the claude-code adapter tells when a session starts, when its status changes, when its transcript grows, naming the transcript, and when it ends', async () => {
  const home = await temporaryHome()
  const before = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const cwd = join(home, 'work')
  const record = (status: string) => JSON.stringify({ pid: process.pid, sessionId: session, cwd, procStart, kind: 'interactive', status })
  const procStart = await procStartOf(process.pid)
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
    const transcript = `.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}/${session}.jsonl`
    await writeFiles(home, { [transcript]: row('u1', cwd, 'Fix the cart') })
    await heard('messages')
    const grew = told.find((change) => change.part === 'messages')
    await rm(join(home, '.claude/sessions/1.json'))
    await heard('ended')

    expect([...new Set(told.map((change) => `${change.native} ${change.part}`))]).toEqual([`${session} discovered`, `${session} status`, `${session} messages`, `${session} ended`])
    expect(grew?.paths).toEqual([join(home, transcript)])
  } finally {
    following.close()
    if (before === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = before
  }
})

test("the claude-code adapter tells a status change written right after it started, before its first look at the records, as a watch set before the first read misses no write", async () => {
  const home = await temporaryHome()
  const before = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const cwd = join(home, 'work')
  const procStart = await procStartOf(process.pid)
  const record = (status: string) => JSON.stringify({ pid: process.pid, sessionId: session, cwd, procStart, kind: 'interactive', status })
  await writeFiles(home, { '.claude/sessions/1.json': record('busy') })
  const told: HarnessChange[] = []
  let heard: () => void = () => undefined
  const status = new Promise<void>((resolve) => void (heard = resolve))
  const following = followClaudeCode(
    (change) => {
      told.push(change)
      if (change.part === 'status') heard()
    },
    (error) => {
      throw error
    },
  )
  writeFileSync(join(home, '.claude/sessions/1.json'), record('waiting'))
  try {
    await Promise.race([status, Bun.sleep(5_000)])

    expect(told.map((change) => `${change.native} ${change.part}`)).toEqual([`${session} status`])
  } finally {
    following.close()
    if (before === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = before
  }
})

test('a session whose folder the account cannot list still gets its transcript rotated when it ends', async () => {
  const home = await temporaryHome()
  const before = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = join(home, '.claude')
  const cwd = join(home, 'sealed')
  mkdirSync(cwd)
  const record = JSON.stringify({ pid: process.pid, sessionId: session, cwd, procStart: await procStartOf(process.pid), kind: 'interactive', status: 'busy' })
  const at = (second: number) => `2026-11-03T09:00:0${second}.000Z`
  const rows = [
    { type: 'user', uuid: 'u1', sessionId: session, timestamp: at(0), cwd, origin: { kind: 'human' }, message: { role: 'user', content: 'Fix the cart' } },
    { type: 'assistant', uuid: 'a1', sessionId: session, timestamp: at(1), cwd, message: { role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: 'Done.' }] } },
    { type: 'system', subtype: 'compact_boundary', uuid: 'b1', sessionId: session, parentUuid: null, timestamp: at(2), compactMetadata: { trigger: 'manual', preservedMessages: { anchorUuid: 'b1-summary', uuids: [] } } },
    { type: 'user', uuid: 'b1-summary', sessionId: session, parentUuid: 'b1', isCompactSummary: true, timestamp: at(3), message: { role: 'user', content: 'Summary: the cart works.' } },
    { type: 'user', uuid: 'u2', sessionId: session, timestamp: at(4), cwd, origin: { kind: 'human' }, message: { role: 'user', content: 'Ship it' } },
  ]
  const folder = join(home, `.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}`)
  const transcript = join(folder, `${session}.jsonl`)
  await writeFiles(home, { [`.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}/${session}.jsonl`]: rows.map((each) => `${JSON.stringify(each)}\n`).join('') })
  let discovered = () => {}
  const isDiscovered = new Promise<void>((resolve) => (discovered = resolve))
  const following = followClaudeCode(
    (change) => change.part === 'discovered' && discovered(),
    (error) => {
      throw error
    },
  )
  chmodSync(cwd, 0o111)
  try {
    await writeFiles(home, { '.claude/sessions/1.json': record })
    await isDiscovered
    await rm(join(home, '.claude/sessions/1.json'))
    await until(() => !readFileSync(transcript, 'utf8').includes('Fix the cart'))

    expect(JSON.parse(readFileSync(join(folder, session, 'summarized.json'), 'utf8')).boundary).toBe('b1')
  } finally {
    following.close()
    chmodSync(cwd, 0o755)
    if (before === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = before
  }
})

async function inFakeStore<Result>(home: string, run: () => Promise<Result> | Result): Promise<Result> {
  const before = process.env['XDG_DATA_HOME']
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  try {
    return await run()
  } finally {
    if (before === undefined) delete process.env['XDG_DATA_HOME']
    else process.env['XDG_DATA_HOME'] = before
  }
}

function followingFake(home: string) {
  const told: HarnessChange[] = []
  const waiting: { part: HarnessChange['part']; heard: () => void }[] = []
  const before = process.env['XDG_DATA_HOME']
  process.env['XDG_DATA_HOME'] = join(home, '.local/share')
  const following = fake.followFake(
    (change) => {
      told.push(change)
      for (const each of waiting.filter((one) => one.part === change.part)) each.heard()
    },
    (error) => {
      throw error
    },
  )
  return {
    told: () => [...new Set(told.map((change) => `${change.native} ${change.part}`))],
    heard: (part: HarnessChange['part']) => (told.some((change) => change.part === part) ? Promise.resolve() : new Promise<void>((resolve) => waiting.push({ part, heard: resolve }))),
    close: () => {
      following.close()
      if (before === undefined) delete process.env['XDG_DATA_HOME']
      else process.env['XDG_DATA_HOME'] = before
    },
  }
}

test('the fake harness lists each session a test scripted with its status and what it waits on, and skips one whose pid ended', async () => {
  const home = await temporaryHome()
  await fakeSession(home, 'idle-one', { title: 'Idle one', startedAt: '2026-12-09T10:00:00.000Z' })
  await fakeSession(home, 'asking', { status: 'waiting', waitingFor: 'permission prompt', pid: process.pid, hasBackgroundWork: true })
  await fakeSession(home, 'dead', { pid: await goneProcessId() })

  const listed = await inFakeStore(home, () => fake.list())

  expect({ ...fake.capabilities, harness: String(fake.capabilities.harness) }).toEqual({ harness: 'fake', canFork: false, canResume: true })
  expect(listed.map(({ native, status, title, waitingFor, hasBackgroundWork, pid, cwd, startedAt }) => ({ harness: String(native.harness), id: String(native.id), status, title, waitingFor, hasBackgroundWork, pid, cwd, startedAt })).toSorted((one, other) => one.id.localeCompare(other.id))).toEqual([
    { harness: 'fake', id: 'asking', status: 'waiting', title: undefined, waitingFor: { dialog: 'permission prompt' }, hasBackgroundWork: true, pid: process.pid, cwd: join(home, 'work'), startedAt: expect.any(String) },
    { harness: 'fake', id: 'idle-one', status: 'ready', title: 'Idle one', waitingFor: undefined, hasBackgroundWork: false, pid: process.pid, cwd: join(home, 'work'), startedAt: '2026-12-09T10:00:00.000Z' },
  ])
})

test('the fake harness tells discovered when a scripted session appears, status when its file changes, and ended when it goes away', async () => {
  const home = await temporaryHome()
  const following = followingFake(home)
  try {
    await fakeSession(home, 'scripted', { status: 'running' })
    await following.heard('discovered')
    await fakeSession(home, 'scripted', { status: 'ready' })
    await following.heard('status')
    await rm(join(home, '.local/share/cmod/harness-fake/scripted.json'))
    await following.heard('ended')

    expect(following.told()).toEqual(['scripted discovered', 'scripted status', 'scripted ended'])
  } finally {
    following.close()
  }
})

test('a fake harness launch runs cmod harness fake run in the folder it names, that process lists its session as ready, and stop ends it and tells ended', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'work/.keep': '' })
  const native = NativeId.parse('launched')
  const file = join(home, '.local/share/cmod/harness-fake/launched.json')
  const following = followingFake(home)
  try {
    const spec = fake.launch({ kind: 'start', native, cwd: join(home, 'work'), title: 'Launched' })
    const running = spawned([cmodBinary, ...spec.args.slice(-4)], { cwd: spec.cwd, env: environment(home), stdout: 'ignore', stderr: 'inherit' })
    await following.heard('discovered')
    const listed = await inFakeStore(home, () => fake.list())
    const stopped = await inFakeStore(home, () => fake.stop(native))
    await following.heard('ended')
    await running.exited

    expect([spec.cwd, spec.args.slice(-4)]).toEqual([join(home, 'work'), ['harness', 'fake', 'run', 'launched']])
    expect(listed.map(({ native: each, status, pid, cwd }) => ({ id: String(each.id), status, pid, cwd }))).toEqual([{ id: 'launched', status: 'ready', pid: running.pid, cwd: join(home, 'work') }])
    expect([stopped, running.signalCode, existsSync(file)]).toEqual([{ isStopped: true }, null, false])
    expect(following.told()).toEqual(['launched discovered', 'launched ended'])
  } finally {
    following.close()
  }
})

test('the fake harness stops a session with SIGTERM to its pid, or by deleting its file when it names no pid, and answers that it stopped nothing for one it does not hold', async () => {
  const home = await temporaryHome()
  const worker = spawned(['sleep', '60'])
  await fakeSession(home, 'with-pid', { pid: worker.pid })
  await fakeSession(home, 'no-pid')

  const [withPid, noPid, unknown] = await inFakeStore(home, () => Promise.all([fake.stop(NativeId.parse('with-pid')), fake.stop(NativeId.parse('no-pid')), fake.stop(NativeId.parse('unknown'))]))
  await worker.exited

  expect([withPid, noPid, unknown, worker.signalCode]).toEqual([{ isStopped: true }, { isStopped: true }, { isStopped: false }, 'SIGTERM'])
  expect(existsSync(join(home, '.local/share/cmod/harness-fake/no-pid.json'))).toBe(false)
})

test('the fake harness does not fork, exports a session as its header and its file, imports it under another id and folder, and reads only its state from an export', async () => {
  const [source, target] = [await temporaryHome(), await temporaryHome()]
  await fakeSession(source, 'moved', { title: 'Moved', startedAt: '2026-12-09T10:00:00.000Z' })
  const path = join(source, 'moved.export')

  const exported = await inFakeStore(source, () => fake.exportSession(NativeId.parse('moved'), { path }))
  const [header, body] = readFileSync(path, 'utf8').trimEnd().split('\n')
  const imported = await inFakeStore(target, () => fake.importSession({ paths: [path], native: 'copy', title: 'Copy', cwd: '/elsewhere' }))
  const read = await inFakeStore(target, () => [fake.readExports([path], 'state'), fake.readExports([path], 'messages'), fake.readExports([path], 'tasks')])

  await expect(fake.fork()).rejects.toThrow('The fake harness does not fork.')
  expect(typeof exported.cursor).toBe('string')
  expect(JSON.parse(header as string)).toMatchObject({ format: 'cmod-export', harness: 'fake', session: 'moved' })
  expect(JSON.parse(body as string)).toMatchObject({ native: 'moved', title: 'Moved', status: 'ready' })
  expect(String(imported.native)).toBe('copy')
  expect(JSON.parse(readFileSync(join(target, '.local/share/cmod/harness-fake/copy.json'), 'utf8'))).toMatchObject({ native: 'copy', title: 'Copy', cwd: '/elsewhere', status: 'ready' })
  expect(read).toEqual([{ session: 'moved' }, [], []])
})
