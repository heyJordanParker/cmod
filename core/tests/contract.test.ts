import { expect, test } from 'bun:test'
import type { CmodInterfaces, JsonValue } from 'claude-code'
import { defineMod, NativeId, provide } from '../src/mod.js'
import { formatEvent, parseEvent, scriptsSha256, type RunnerEvent, type Steps } from '../src/records.js'
import { testMod } from '../src/testing.js'
import { claudeCodeOf } from '../src/testing/claude-code.js'

const linesSince400: readonly (readonly [RunnerEvent, string])[] = [
  [{ type: 'progress', done: 1, total: 4, label: 'Installing trash' }, 'progress 1 4 Installing trash'],
  [{ type: 'log', text: 'Bound shift+tab to Switch mode' }, 'log Bound shift+tab to Switch mode'],
  [
    { type: 'needs-consent', sha256: 'abc123', install: './setup/install.sh', uninstall: './setup/uninstall.sh', hotkeys: 'shift+tab to Switch mode', permissions: ['network:api.github.com', 'model'] },
    'needs-consent abc123\t./setup/install.sh\t./setup/uninstall.sh\tshift+tab to Switch mode\tnetwork:api.github.com\tmodel',
  ],
  [{ type: 'needs-consent', sha256: 'abc123', install: '', uninstall: '', hotkeys: '', permissions: [] }, 'needs-consent abc123\t\t\t'],
  [{ type: 'done', name: 'demo', version: '0.2.0' }, 'done demo 0.2.0'],
  [{ type: 'missing', name: 'demo' }, 'missing demo'],
  [{ type: 'failed', code: 2, message: 'The install step of demo exited 2: no Homebrew.' }, 'failed 2\tThe install step of demo exited 2: no Homebrew.'],
  [{ type: 'retries', when: 'later' }, 'retries later'],
]

test('each event line keeps the shape @cmodjs/core 4.0.0 reads, because a newer cmod program sets up every older mod', () => {
  for (const [event, line] of linesSince400) {
    expect(formatEvent(event)).toBe(line)
    expect(parseEvent(line)).toEqual(event)
  }
})

test('a line type a newer cmod adds reads as a log line, so an older mod skips it', () => {
  expect(parseEvent('restarts soon')).toEqual({ type: 'log', text: 'restarts soon' })
})

test('the consent hash of the same steps and scripts stays what @cmodjs/core 4.0.0 computes, so an update never asks again for what the person approved', async () => {
  const scripts: Record<string, string> = { 'setup/install.sh': 'brew install trash\n', 'setup/uninstall.sh': 'brew uninstall trash\n' }
  const steps: Steps = { install: './setup/install.sh', uninstall: './setup/uninstall.sh', program: 'trash', hotkeys: { cycle: { title: 'Switch mode', default: 'shift+tab' } }, permissions: ['prompt', 'network:api.github.com'] }
  const files = { read: async (path: string) => scripts[path.replace(/^\.\//, '')], list: async (folder: string) => Object.keys(scripts).filter((path) => path.startsWith(`${folder.replace(/^\.\//, '')}/`)).map((path) => path.slice(path.lastIndexOf('/') + 1)) }

  expect(await scriptsSha256(steps, files)).toBe('96f736d098a5ad1de83771adb885122f09b9dffd27ece7de603d86d1b0769934')
  scripts['setup/install.sh'] = 'brew install trash-cli\n'
  expect(await scriptsSha256(steps, files)).not.toBe('96f736d098a5ad1de83771adb885122f09b9dffd27ece7de603d86d1b0769934')
})

test('a mod answers every method the cmod plugin of @cmodjs/core 4.0.0, 4.1.0, and 4.1.1 calls on it', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  const methods = ['cmod:changed', 'cmod:before', 'cmod:parts', 'cmod:draw', 'cmod:press', 'cmod:shown', 'cmod:pendingSteps', 'cmod:finishSteps', 'cmod:markdownStylers', 'cmod:sessionColor', 'cmod:sessionMetadata']

  const refusal = async (method: string) => {
    const answer = await claudeCodeOf(tested)
      .fire('cmod.call', { to: 'demo', method, input: {}, caller: 'cmod' } as never)
      .catch((error: unknown) => ({ deny: String(error) }))
    return (answer as { deny?: string }).deny ?? ''
  }

  expect(await refusal('cmod:unheard')).toContain('has no method')
  for (const method of methods) expect(await refusal(method)).not.toContain('has no method')
})

test('a mod answers every method the cmod plugin of @cmodjs/core 7.0.0 added', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  const refusal = async (method: string) => {
    const answer = await claudeCodeOf(tested)
      .fire('cmod.call', { to: 'demo', method, input: {}, caller: 'cmod' } as never)
      .catch((error: unknown) => ({ deny: String(error) }))
    return (answer as { deny?: string }).deny ?? ''
  }

  for (const method of ['cmod:provided', 'cmod:heard']) expect(await refusal(method)).not.toContain('has no method')
})

test('a mod answers cmod:cancel, which the cmod plugin of @cmodjs/core 20.3.0 sends to cancel a listener it asked with replyTo', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()

  const answer = await claudeCodeOf(tested).fire('cmod.call', { to: 'demo', method: 'cmod:cancel', input: { replyTo: 'no-such-ask' }, caller: 'cmod' } as never)

  expect(answer).toEqual({ value: null })
})

test("a harness's mod answers the cmod plugin at once and sends the act's outcome in a reply, so a compaction outlasts one Claude Code call", async () => {
  let compacted = () => {}
  const mod = defineMod({
    name: 'demo',
    setup() {
      provide('cmod/HarnessSession', {
        prompt: () => undefined,
        abort: () => undefined,
        compact: () => new Promise<void>((resolve) => (compacted = resolve)) as never,
        reload: () => undefined,
        callTool: () => null,
      })
    },
  })
  const tested = testMod(mod)
  const replies: unknown[] = []
  tested.fakes.cmod.call = async (input) => (input.method === 'cmod:reply' && replies.push(input.input), null)
  await tested.start()

  const answered = await claudeCodeOf(tested).fire('cmod.call', { to: 'demo', method: 'cmod:provided', input: { interface: 'cmod/HarnessSession', method: 'compact', args: [{ keep: 'the parser plan' }], mod: 'demo', replyTo: 'act-1' }, caller: 'cmod' } as never)
  await tested.settle()
  const whileCompacting = [...replies]
  compacted()
  await tested.settle()

  expect(answered).toEqual({ value: { isReplying: true } })
  expect(whileCompacting).toEqual([])
  expect(replies).toEqual([{ replyTo: 'act-1', value: null }])
})

test('a sessions provider and a harness provider typed by the published contract answer the harness, parent, headless run, launch, and metadata cmod serve routes to them', () => {
  type Provided = CmodInterfaces['cmod/Sessions']['methods']
  const described: Record<string, Record<string, JsonValue>> = {}
  const harness: Pick<CmodInterfaces['cmod/Harness']['methods'], 'capabilities' | 'launch'> = {
    capabilities: () => ({ harness: 'codex', canFork: false, canResume: true }),
    launch: (intent) => ({ program: 'codex', args: [...(intent.model === undefined ? [] : ['--model', intent.model]), intent.prompt ?? ''], env: {}, cwd: intent.cwd }),
  }
  const provider: Pick<Provided, 'update' | 'session' | 'startTask'> = {
    update: (session, { metadata }, context) => void (described[session] = { ...described[session], [context?.caller ?? '']: metadata ?? null }),
    session: (id) => ({ id, title: 'Port the parser', project: '/work/app', cwd: '/work/app', model: 'gpt-5', startedAt: '2026-12-05T10:00:00.000Z', lastAt: '2026-12-05T10:05:00.000Z', harness: 'codex', parent: 'orchestrator', isHeadless: true, metadata: described[id] ?? {}, isRunning: false }),
    startTask: (_session, task) => ({ id: 'worker', title: task.title, openedBy: 'orchestrator', openedAt: '2026-12-05T10:00:00.000Z', ...(task.effort === undefined ? {} : { isBackground: true }) }),
  }

  provider.update('worker', { metadata: { effort: 'xhigh' } }, { caller: 'anyhost' })

  expect(harness.capabilities().harness).toBe('codex')
  expect(harness.launch({ kind: 'start', native: NativeId.parse('worker'), cwd: '/work/app', prompt: 'Port it.', model: 'gpt-5' })).toEqual({ program: 'codex', args: ['--model', 'gpt-5', 'Port it.'], env: {}, cwd: '/work/app' })
  expect(provider.session('worker')).toMatchObject({ harness: 'codex', parent: 'orchestrator', isHeadless: true, metadata: { anyhost: { effort: 'xhigh' } } })
  expect(provider.startTask('orchestrator', { prompt: 'Port it.', title: 'Port the parser', harness: 'claude-code', effort: 'low', metadata: { anyhost: { effort: 'low' } } })).toMatchObject({ isBackground: true })
})

test('a harness provider typed by the published contract ends a session and names a request in GenAI terms, and its mod in a session prompts, stops, compacts, reloads, and calls a tool', () => {
  type Provided = CmodInterfaces['cmod/Harness']['methods']
  const asked: string[] = []
  const harness: Pick<Provided, 'end' | 'translate'> = {
    end: (session) => (asked.push(`end ${session.id}`), { isEnded: session.isRunning }),
    translate: (record) => (record['event.name'] === 'request' ? { model: String(record['slug']), kind: 'turn', input: 1200, output: 80, cacheRead: 900, cacheCreation: 0, costUsd: 0.02, durationMs: 1400 } : null),
  }
  const inSession: CmodInterfaces['cmod/HarnessSession']['methods'] = {
    prompt: (message) => void asked.push(`prompt ${message.text}`),
    abort: () => void asked.push('abort'),
    compact: (options) => void asked.push(`compact ${options?.keep ?? ''}`),
    reload: () => void asked.push('reload'),
    callTool: (tool, input) => `${tool.name} ${JSON.stringify(input)}`,
  }
  const worker = { id: 'worker', title: 'Port the parser', project: '/work/app', cwd: '/work/app', model: 'gpt-5', startedAt: '2026-12-05T10:00:00.000Z', lastAt: '2026-12-05T10:05:00.000Z', harness: 'codex', isHeadless: false, metadata: {}, isRunning: true }

  inSession.prompt({ type: 'prompt', text: 'Port it.' })
  inSession.abort()
  inSession.compact({ keep: 'the parser plan' })
  inSession.reload()

  expect(harness.end(worker)).toEqual({ isEnded: true })
  expect(asked).toEqual(['prompt Port it.', 'abort', 'compact the parser plan', 'reload', 'end worker'])
  expect(inSession.callTool({ name: 'Read' }, { path: 'a.ts' })).toBe('Read {"path":"a.ts"}')
  expect(harness.translate({ 'event.name': 'request', slug: 'gpt-5' })).toEqual({ model: 'gpt-5', kind: 'turn', input: 1200, output: 80, cacheRead: 900, cacheCreation: 0, costUsd: 0.02, durationMs: 1400 })
  expect(harness.translate({ 'event.name': 'heartbeat' })).toBeNull()
})

test("a mod answers cmod:hookTimes with the milliseconds its own handlers ran, which cmod sessions read hooks asks of every mod", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()

  const answer = await claudeCodeOf(tested).fire('cmod.call', { to: 'demo', method: 'cmod:hookTimes', input: null, caller: 'cmod' } as never)

  expect(answer).toEqual({ value: expect.any(Object) })
})

test("cmod/Sessions' Change types a status with every field cmod serve sends in it, activity included", () => {
  type Status = NonNullable<CmodInterfaces['cmod/Sessions']['events']['Change']['status']>
  const status: Status = { activity: 'Running the suite', contextPercent: 40 }

  expect(status.activity).toBe('Running the suite')
})
