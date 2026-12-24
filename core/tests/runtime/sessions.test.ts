import { expect, test } from 'bun:test'
import type { Args, Frozen } from 'claude-code'
import { defineMod, DeviceId, process, Prompt, providers, Reply, sessions } from '../../src/mod.js'
import { ProcessId, SessionId } from '../../src/ids.js'
import { engineOf } from '../../src/runtime/engine.js'
import { createLifecycle } from '../../src/runtime/lifecycle.js'
import { conversationMethods } from '../../src/runtime/sessions.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/claude-code/testing/claude-code.js'
import { fakeClaude } from '../../src/claude-code/testing/fake-claude.js'

function titles() {
  const seen: { current: string; listed: string }[] = []
  const mod = defineMod({
    name: 'demo',
    setup(mod) {
      engineOf(mod).router.add('classic.UserPromptSubmit', async (e, next) => {
        const current = sessions.current.title
        const listed = (await sessions.list()).find((session) => session.id === sessions.current.id)?.title ?? 'missing'
        seen.push({ current, listed })
        return next(e)
      })
    },
  })
  return { tested: testMod(mod), seen }
}

test("a new session's title is the first line of its first prompt, in sessions.current and in sessions.list()", async () => {
  const { tested, seen } = titles()
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tested.add({ type: 'prompt', text: 'Fix the login bug\nIt fails on Safari.' })
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Fix the login bug\nIt fails on Safari.' })
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Now add a test' })
  expect(seen).toEqual([
    { current: 'Fix the login bug', listed: 'Fix the login bug' },
    { current: 'Fix the login bug', listed: 'Fix the login bug' },
  ])
})

test("a later prompt enters without waiting for the model and the usage of its session, and a mod's hook still sees its title", async () => {
  const { tested, seen } = titles()
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Fix the login bug' })
  tested.fakes.session.usage = () => new Promise(() => {})

  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Now add a test', session_title: 'Login fix' })

  expect(seen.at(-1)?.current).toBe('Login fix')
})

test('the name Claude Code gives a session is its title', async () => {
  const { tested, seen } = titles()
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Fix the login bug', session_title: 'Login fix' })

  expect(seen[0]?.current).toBe('Login fix')
})

test("a mod's Session has effort, contextPercent, and reload, and no transcriptPath or settings", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: 'worker', effort: 'high', contextPercent: 40 }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  const worker = await sessions.get(SessionId.parse('worker'))

  expect({ effort: worker.effort, contextPercent: worker.contextPercent, reload: typeof worker.reload, keys: Object.keys(worker).filter((key) => key === 'transcriptPath'), settings: typeof worker.settings }).toEqual({ effort: 'high', contextPercent: 40, reload: 'function', keys: [], settings: 'function' })
})

function colors(isListing: boolean) {
  const seen: { readonly current: string | undefined; readonly listed?: Readonly<Record<string, string | undefined>> }[] = []
  const mod = defineMod({
    name: 'demo',
    setup(mod) {
      engineOf(mod).router.add('classic.UserPromptSubmit', async (e, next) => {
        const current = sessions.current.color
        seen.push(isListing ? { current, listed: Object.fromEntries((await sessions.list()).map((session) => [session.id, session.color])) } : { current })
        return next(e)
      })
    },
  })
  return { mod, seen }
}

test('sessions.current.color follows /color, and /color default clears it', async () => {
  const { mod, seen } = colors(false)
  const tested = testMod(mod)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Fix the login bug' })
  await tested.type('/color cyan')
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Now add a test' })
  await tested.type('/color default')
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Ship it' })

  expect(seen).toEqual([{ current: undefined }, { current: 'cyan' }, { current: undefined }])
})

test("the color a session already has reaches sessions.current when the mod starts, and each listed session carries its own", async () => {
  const { mod, seen } = colors(true)
  const tested = testMod(mod, { sessions: [{ id: 'test-session', color: 'cyan' }, { id: 'plain', title: 'No color picked' }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume' })
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Fix the login bug' })

  expect(seen).toEqual([{ current: 'cyan', listed: { 'test-session': 'cyan', plain: undefined } }])
})

test('/color with no color names the color to give in a test, because Claude Code picks one at random', async () => {
  const tested = testMod(colors(false).mod)

  await expect(tested.type('/color')).rejects.toThrow("tested.type('/color cyan')")
})

test("a listener under a subagent still hears that subagent's subagents start after /clear moves it to the new session", async () => {
  const heard: string[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  const parent = await tested.startSubagent({ title: 'Find the pane' })
  const [task] = await sessions.current.subagents()
  task!.onSubagentStart((started) => void heard.push(started.title))
  await tested.settle()
  await tested.startSession({ source: 'clear', id: 'after-clear' })
  await tested.settle()

  await tested.startSubagent({ title: 'Read tree.ts', parent })

  expect(heard).toEqual(['Read tree.ts'])
})

test('a mod that starts after the first prompt takes the title from the index, never from the prompt it first hears', async () => {
  const { tested, seen } = titles()
  await tested.add({ type: 'prompt', text: 'Fix the login bug' })
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Now add a test' })
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Ship it' })

  expect(seen).toEqual([
    { current: '', listed: 'Fix the login bug' },
    { current: 'Fix the login bug', listed: 'Fix the login bug' },
  ])
})

async function installedMod(setup: () => void) {
  const fake = fakeClaude({ name: 'demo', root: '/plugins/demo' })
  fake.store.set('cmod:announced', { version: '1.0.0', added: [] })
  fake.fakes.cmod.call = async (call) => (call.method === 'cmod:failed' ? { showsToast: true } : null)
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup }))
  await lifecycle.start(fake.claude, async () => ({ name: 'demo', root: '/plugins/demo', version: '1.0.0', store: '/home/.local/share/cmod', isInstalled: true, shouldRecord: false, steps: {} }))
  await fake.settle()
  return { fake, lifecycle }
}

test('a mod listens on its own session, with nothing declared in package.json "cmod"', async () => {
  const { fake, lifecycle } = await installedMod(() => void sessions.current.onPrompt(() => undefined))

  expect(lifecycle.toasts).toEqual([])
  expect(fake.calls.flatMap(({ call, args: [input] }) => (call === 'cmod.call' && (input as { method: string }).method === conversationMethods.subscribe ? [(input as { input: unknown }).input] : []))).toEqual([{ session: 'test-session', subscriptions: [{ event: 'prompt', matcher: undefined, scope: { session: 'test-session', isAgent: true } }] }])
})

test("a mod's note before a tool call reaches the cmod plugin, with nothing declared in package.json \"cmod\"", async () => {
  const { fake, lifecycle } = await installedMod(() => void sessions.current.beforeToolCall({ name: 'Bash' }, () => ({ note: 'Run it from the project root.' })))
  await lifecycle.route('classic.SessionStart', { session_id: 'test-session', transcript_path: '/t', cwd: '/work', hook_event_name: 'SessionStart', source: 'startup' } as unknown as Frozen<Args<'classic.SessionStart'>>, async () => ({}))
  const ask = { to: 'demo', caller: 'cmod', method: conversationMethods.before, input: { session: 'test-session', event: 'toolCall', change: { type: 'message', message: { id: 't1', at: '', type: 'toolCall', session: 'test-session', context: 1, callId: 't1', name: 'Bash', input: {}, cwd: '/work', files: { read: [], changed: [] } } } } }

  const answer = await lifecycle.route('cmod.call', ask, async () => ({ deny: 'unanswered' }))
  await fake.settle()

  expect(answer).toEqual({ value: { note: '<demo_mod>\nRun it from the project root.\n</demo_mod>' } })
  expect(lifecycle.toasts).toEqual([])
})

const startSession = { session_id: 'test-session', transcript_path: '/t', cwd: '/work', hook_event_name: 'SessionStart', source: 'startup' } as unknown as Frozen<Args<'classic.SessionStart'>>

const askAbout = (event: 'toolCall' | 'toolResult') => {
  const message = { id: 't1', at: '', type: event, session: 'test-session', context: 1, callId: 't1', name: 'Bash', input: { command: 'make test' }, cwd: '/work', files: { read: [], changed: [] }, ...(event === 'toolResult' ? { output: 'Interrupted by user', isError: true } : {}) }
  return { to: 'demo', caller: 'cmod', method: conversationMethods.before, input: { session: 'test-session', event, change: { type: 'message', message } } } as unknown as Frozen<Args<'cmod.call'>>
}

type RunsTrace = (time: { readonly signal: AbortSignal }) => Promise<undefined>

const listeners: readonly (readonly ['beforeToolCall' | 'beforeToolResult', 'toolCall' | 'toolResult', (listener: RunsTrace) => void])[] = [
  ['beforeToolCall', 'toolCall', (listener) => void sessions.current.beforeToolCall((_call, time) => listener(time))],
  ['beforeToolResult', 'toolResult', (listener) => void sessions.current.beforeToolResult((_result, time) => listener(time))],
]

for (const [method, event, listen] of listeners) {
  test(`a ${method} listener whose process.run Claude Code kills when the person presses Esc shows no toast, and its signal aborts`, async () => {
    const pressedEsc = new AbortController()
    const signals: AbortSignal[] = []
    const { fake, lifecycle } = await installedMod(() =>
      listen(async ({ signal }) => {
        signals.push(signal)
        await process.run(['trace', 'hook', 'PostToolUseFailure'])
        return undefined
      }),
    )
    fake.fakes.process.run = () => new Promise((_resolve, reject) => pressedEsc.signal.addEventListener('abort', () => reject(new Error('demo: $.process.run(/home/.local/share/cmod/programs/trace) aborted'))))
    await lifecycle.route('classic.SessionStart', startSession, async () => ({}))

    const answer = lifecycle.route('cmod.call', askAbout(event), async () => ({ deny: 'unanswered' }), pressedEsc.signal)
    await fake.settle()
    pressedEsc.abort()

    expect(await answer).toEqual({ value: null })
    await fake.settle()
    expect(lifecycle.toasts).toEqual([])
    expect(signals.map((signal) => signal.aborted)).toEqual([true])
  })
}

test('a beforeToolCall listener that passes its timeoutMs still shows its toast, though Claude Code gave the ask a signal', async () => {
  const { fake, lifecycle } = await installedMod(() => void sessions.current.beforeToolCall(() => new Promise<undefined>(() => undefined), { timeoutMs: 20 }))
  await lifecycle.route('classic.SessionStart', startSession, async () => ({}))

  const answer = await lifecycle.route('cmod.call', askAbout('toolCall'), async () => ({ deny: 'unanswered' }), new AbortController().signal)
  await fake.settle()

  expect(answer).toEqual({ value: null })
  expect(lifecycle.toasts).toEqual([{ type: 'error', message: 'The beforeToolCall listener failed', description: 'beforeToolCall passed its 0.02 s timeout' }])
})

test('sessions.current names its device once sessions.list() reads it from the session store', async () => {
  let current: typeof sessions.current | undefined
  const tested = testMod(defineMod({ name: 'demo', setup: () => void (current = sessions.current) }))
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const atStart = current?.device
  await sessions.list()

  expect(atStart).toBeUndefined()
  expect(current?.device).toEqual({ id: DeviceId.parse('5f0e8c2a9b7d4e31a6c4d2b0e8f71a93'), name: 'test-computer' })
})

const processStart = '2026-12-07T10:00:00.000Z'

async function listedSession(given: object) {
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }), { sessions: [{ id: 'worker', ...given }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  return sessions.get(SessionId.parse('worker'))
}

test('a session reads the running, ready, and waiting process status its provider answers, and starting for a process that names none', async () => {
  const statuses: (string | undefined)[] = []
  for (const status of ['running', 'ready', 'waiting', undefined] as const) statuses.push((await listedSession({ process: { pid: 7, startedAt: processStart, ...(status === undefined ? {} : { status }) } })).process?.status)

  expect(statuses).toEqual(['running', 'ready', 'waiting', 'starting'])
})

test('a session whose process says its status and background work reads them as they are', async () => {
  const session = await listedSession({ process: { pid: 7, startedAt: processStart, status: 'ready', hasBackgroundWork: true } })

  expect(session.process).toEqual({ id: ProcessId.of(7, processStart), pid: 7, startedAt: processStart, status: 'ready', jobs: [], hasBackgroundWork: true, runner: { kind: 'detached' }, isOwned: false })
})

test("a session's process reads the id, runner, and ownership its provider sends", async () => {
  const session = await listedSession({ status: 'idle', process: { id: ProcessId.of(7, processStart), pid: 7, startedAt: processStart, runner: { kind: 'terminal', terminal: 't9' }, isOwned: true } })

  expect([session.process?.id, session.process?.runner, session.process?.isOwned]).toEqual([ProcessId.of(7, processStart), { kind: 'terminal', terminal: 't9' }, true])
})

test("a session's release policy is the policy cmod serve read for it, and the default when serve sent none", async () => {
  const given = { idleAfterMs: 'never' as const, holdWhileShownMs: false as const, maxBackgroundHoldMs: 1_000, restingAfterMs: 2_000 }

  expect((await listedSession({ release: given })).releasePolicy).toEqual(given)
  expect((await listedSession({})).releasePolicy).toEqual({ idleAfterMs: 86_400_000, holdWhileShownMs: 90_000, maxBackgroundHoldMs: 14_400_000, restingAfterMs: 300_000 })
})

test('open() resumes an ended session and answers its owned process, and release() ends it', async () => {
  const session = await listedSession({ isRunning: false })

  const process = await session.open()
  expect([process.isOwned, process.status, (await sessions.get(session.id)).isRunning]).toEqual([true, 'ready', true])

  await session.release()
  expect((await sessions.get(session.id)).isRunning).toBe(false)
})

test('the test kit refuses a session act it has no case for', async () => {
  const session = await listedSession({ isRunning: true })

  await expect(session.move({ to: { id: DeviceId.parse('5f0e8c2a9b7d4e31a6c4d2b0e8f71a93'), name: 'studio' } })).rejects.toThrow('the test kit answers no move for a session.')
})

test("a session reads the marks and the repository cmod serve sent for it, as typed fields", async () => {
  const session = await listedSession({ pinned: true, resting: false, repository: 'github.com/acme/app', repositoryUrl: 'git@github.com:acme/app.git', root: '/work/app' })

  const { pinned, resting, repository, repositoryUrl, root } = session
  expect({ pinned, resting, repository, repositoryUrl, root }).toEqual({ pinned: true, resting: false, repository: 'github.com/acme/app', repositoryUrl: 'git@github.com:acme/app.git', root: '/work/app' })
})

test('update refuses a mark that is no boolean', async () => {
  const session = await listedSession({})

  await expect(session.update({ pinned: 'yes' as never })).rejects.toThrow('update takes pinned as true or false')
})

test("a session started with effort high reads its effort, and one nobody launched reads none", async () => {
  const launched = await listedSession({ effort: 'high' })
  const unlaunched = await listedSession({})

  expect([launched.effort, unlaunched.effort]).toEqual(['high', undefined])
})

const arrived = { id: 7, session: 'test-session', from: '4b1e9c2a-7d3f-4e15-9a0b-2c6d8e1f3a57', type: 'prompt', text: 'Rerun the deploy', asUser: false, sentAt: '2026-12-11T10:00:00.000Z', via: [] }

const askedMail = (event: 'mail', method: string) => ({ to: 'demo', caller: 'cmod', method, input: { session: 'test-session', event, change: { type: 'mail', mail: arrived } } }) as unknown as Frozen<Args<'cmod.call'>>

test('a beforeMail listener answers a refusal or a new text, and an onMail listener hears the mail the cmod plugin tells it', async () => {
  const heard: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeMail({ text: /deploy/ }, () => ({ refuse: 'No deploys today.' }))
        sessions.current.onMail((mail) => void heard.push(mail))
      },
    }),
  )
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tested.settle()

  const answer = await claudeCodeOf(tested).fire('cmod.call', askedMail('mail', conversationMethods.before))
  await claudeCodeOf(tested).fire('cmod.call', { ...askedMail('mail', conversationMethods.changed), input: { session: 'test-session', change: { type: 'mail', mail: { ...arrived, deliveredAt: '2026-12-11T10:00:01.000Z' } } } } as never)

  expect(answer).toEqual({ value: { refuse: 'No deploys today.' } })
  expect(heard).toEqual([{ ...arrived, deliveredAt: '2026-12-11T10:00:01.000Z' }])
})

test('a session sessions.start started in a folder reads the agent type it was started as, before its transcript holds it', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }))
  await tested.start()

  const started = await sessions.start({ cwd: '/work/app', title: 'Review the release', agent: { name: 'cto', description: '', roles: [], instructions: '', model: null, effort: null, color: null, tools: null, project: null, settings: {} } })

  expect((await sessions.get(started.id)).agentType).toBe('cto')
})

test('a fork sessions.start starts as an agent type with a model reads both back, as a live fork does', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }))
  await tested.start()

  const started = await sessions.start({ fork: { source: sessions.current.id }, title: 'Answer the probe', agent: { name: 'recallprobe', description: '', roles: [], instructions: '', model: null, effort: null, color: null, tools: null, project: null, settings: {} }, model: 'claude-haiku-5-5' })
  const read = await sessions.get(started.id)

  expect({ agentType: read.agentType, model: read.model, forkedFrom: read.forkedFrom }).toEqual({ agentType: 'recallprobe', model: 'claude-haiku-5-5', forkedFrom: sessions.current.id })
})

test('a fork sessions.start with an id and the session as its parent starts under that id, so a mod names the fork before it runs', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }))
  await tested.start()

  const started = await sessions.start({ fork: { source: sessions.current.id }, parent: sessions.current.id, id: SessionId.parse('86d72aff-e50c-4788-84cb-17c40c607621'), title: 'Handles the mail' })
  const read = await sessions.get(started.id)

  expect({ started: started.id, forkedFrom: read.forkedFrom }).toEqual({ started: SessionId.parse('86d72aff-e50c-4788-84cb-17c40c607621'), forkedFrom: sessions.current.id })
})

test('a beforeMail listener awaits sessions.start for a fork and redirects the mail to it', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeMail(async () => {
          const fork = await sessions.start({ fork: { source: sessions.current.id }, title: 'Handles the mail' })
          return { session: fork.id }
        })
      },
    }),
  )
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  const answer = await tested.raise.beforeMail({ text: 'Rerun the deploy' })

  const redirected = answer !== undefined && 'session' in answer ? answer.session : undefined
  expect((await sessions.list()).map((session) => session.id)).toContain(redirected as SessionId)
  expect(redirected).not.toBe('test-session')
})

test("a mod's provider listener awaits a sessions read and a provider call, as a board.onEvent listener does", async () => {
  const seen: unknown[] = []
  let isSeen: () => void = () => undefined
  const heard = new Promise<void>((resolve) => void (isSeen = resolve))
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup() {
        const [echo] = await providers('demo/Echo')
        echo?.onChange(async () => {
          try {
            const here = await sessions.get(sessions.current.id)
            const answered = await echo.echo('seen')
            seen.push([here.id, answered])
          } catch (error) {
            seen.push(error instanceof Error ? error.message : String(error))
          }
          isSeen()
        })
      },
    }),
    { providers: [{ name: 'demo/Echo', mod: 'echo', methods: { echo: (text: string) => `heard ${text}` } }] },
  )
  await tested.start()
  await tested.settle()

  tested.providers[0].tell('Change', { text: 'eu-1' })
  await heard

  expect(seen).toEqual([['test-session', 'heard seen']])
})

test('sessions.current.process reads running inside beforeMail for the mail right behind a delivered Prompt', async () => {
  const read: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeMail(() => {
          read.push(sessions.current.process?.status)
          return undefined
        })
      },
    }),
    { sessions: [{ id: 'test-session', process: { pid: 7, startedAt: processStart, status: 'running' } }] },
  )
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  await tested.raise.beforeMail({ text: 'Rerun the deploy' })

  expect(read).toEqual(['running'])
})

test('sessions.current.agentType reads the session agent type at the mod start, with no SessionStart', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  tested.fakes.session.info = async () => ({ transcriptPath: '/test/transcripts/test-session.jsonl', agentType: 'reviewer' })

  await tested.start()

  expect(sessions.current.agentType).toBe('reviewer')
})

test('sessions.current.agentType keeps the agent type the mod read at its start through a resume whose SessionStart names none', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  tested.fakes.session.info = async () => ({ transcriptPath: '/test/transcripts/test-session.jsonl', agentType: 'reviewer' })
  await tested.start()

  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume' })
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Carry on.' })

  expect(sessions.current.agentType).toBe('reviewer')
})

test('a beforeToolCall listener may await a sessions call, because the cmod plugin asks it outside its own call and takes the answer as a reply', async () => {
  const outcomes: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeToolCall(async () => {
          outcomes.push(await sessions.get(sessions.current.id).then(() => 'answered', (error: unknown) => (error instanceof Error ? error.message : String(error))))
          return undefined
        })
      },
    }),
  )
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  await tested.raise.beforeToolCall({ name: 'Bash', input: { command: 'ls' }, callId: 'toolu_1' })

  expect(outcomes).toEqual(['answered'])
})

test("a beforeTurnEnd listener may await the turn's messages and refuse on what the reply says", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeTurnEnd(async (turn) => ((await turn.messages()).some((message) => message.type === Reply && message.text.includes('TODO')) ? { refuse: 'Finish the TODO first.' } : undefined))
      },
    }),
  )
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the pane' })
  await tested.add({ type: Reply, text: 'Renamed it. TODO: tests.' })

  expect(await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false, last_assistant_message: 'Renamed it. TODO: tests.' } as never)).toEqual({ block: 'Finish the TODO first.' })
})

test("testMod's sessions option gives sessions.current its process", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: 'test-session', process: { pid: 7, startedAt: processStart, status: 'running' } }] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  const here = await sessions.get(sessions.current.id)

  expect([here.process?.status, sessions.current.process?.status]).toEqual(['running', 'running'])
})

test("a branch reads its own parent, forkedFrom, and agent from sessions.get(sessions.current.id) after a plugin reload, when cmod serve holds them and the new plugin copy never saw the fork", async () => {
  const read: unknown[] = []
  const { fake, lifecycle } = await installedMod(() => {
    sessions.current.onPrompt(() => undefined)
  })
  fake.fakes.cmod.call = async (call) => {
    if (call.method === conversationMethods.session)
      return { id: 'test-session', title: 'Branch', project: '/work', cwd: '/work', model: 'm', harness: 'claude-code', isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, parent: 'main', forkedFrom: 'main', agent: 'ag_abcdefghijkl' }
    return null
  }
  await lifecycle.route('classic.SessionStart', { session_id: 'test-session', transcript_path: '/t', cwd: '/work', hook_event_name: 'SessionStart', source: 'resume' } as unknown as Frozen<Args<'classic.SessionStart'>>, async () => ({}))
  await fake.settle()

  const own = await sessions.get(sessions.current.id)
  read.push(own.parent, own.forkedFrom, own.agent, sessions.current.parent, sessions.current.forkedFrom, sessions.current.agent)

  expect(read).toEqual(['main', 'main', 'ag_abcdefghijkl', 'main', 'main', 'ag_abcdefghijkl'])
})
