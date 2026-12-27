import { noMethod } from '../../src/runtime/dependencies.js'
import { expect, spyOn, test } from 'bun:test'
import { engineOf } from '../../src/runtime/engine.js'
import { installRetryMs } from '../../src/runtime/dependencies.js'
import { deviceWaitMs } from '../../src/runtime/deadline.js'
import { inDispatch } from '../../src/testing/dispatch.js'
import type { Args, Caught, Frozen } from 'claude-code'
import { board, defineMod, notInstalled, Person, Prompt, sessions, type Mod, type ModDefinition, type Subscription, type Turn } from '../../src/mod.js'
import type { CurrentSession } from '../../src/session/session.js'
import { claudeCodeHarness, coreVersion, sessionMetadataOf, sessionMetadataText } from '../../src/records.js'
import { MailId, ProcessId, SessionId } from '../../src/ids.js'
import { serveCmodPlugin } from '../../src/register.js'
import type { ModSession } from '../../src/harness.js'
import { serveConversations } from '../../src/runtime/conversations.js'
import { harnessInterface, harnessSessionInterface, interfaceListeners, interfaceMethods, interfaceServer, listeningOf, listenMethod, methodName, onMethod, providerActs, sessionActs, sessionsInterface, uiInterface, type ProvidedCall, type SessionComputer } from '../../src/runtime/interfaces.js'
import { createLifecycle, type Lifecycle } from '../../src/runtime/lifecycle.js'
import { createRouter } from '../../src/runtime/router.js'
import { addressCall, connectRpc, RpcError, rpcCodes, rpcRoutes, type RpcConnection } from '../../src/runtime/rpc.js'
import { partMethods } from '../../src/runtime/ui.js'
import { conversationMethods, createSessionsClient } from '../../src/runtime/sessions.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/claude-code/testing/claude-code.js'
import { createConversation, emptyConversation, type ConversationState, type SessionData, type TaskData } from '../../src/session/conversation.js'
import { rowOfLine } from '../../src/session/context/turn/message/message.js'
import { calledAnswer, fakeAgent, fakeClaude, harnessMod, testDevice, type FakeClaude } from '../../src/claude-code/testing/fake-claude.js'
import { BelowPrompt, Dashboard, TurnEnd, Working } from '../../src/ui/areas.js'
import { Box, Button, Markdown, Text } from '../../src/ui/elements.js'
import { Heading } from '../../src/ui/markdown.js'
import { fakeFiles, ranged } from '../../src/testing/fake-files.js'
import { fakeServe, memoryMail, retriesAtOnce, type FakeServe } from '../../src/testing/fake-serve.js'
import { ifMissing } from '../../src/utils/paths.js'
import { messageOf } from '../../src/utils/text.js'
import { manualClock } from './manual-clock.js'

declare function setTimeout(run: () => void, ms: number): unknown
declare function clearTimeout(timer: unknown): void
const delivery = '<cross-session-message from="uds:/tmp/cc-socks/62955.sock" from-name="project-58">\n<cmod-relay>{"kind":"act","id":"other:1","from":"other","caller":"demo","action":"send","input":{"type":"prompt","text":"Rerun the deploy","as":"person"}}</cmod-relay>\n</cross-session-message>\n\nThis came from another Claude session.'

async function received(origin: unknown, text: string) {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const answer = await claudeCodeOf(tested).fire('session.receive', { origin, text } as never, { text } as never)
  await tested.settle()
  return { answer, submitted: tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0]) }
}

test("a mod's prompt relayed from another session reaches this session as the person's, and the answer goes back", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const answer = await claudeCodeOf(tested).fire('session.receive', { origin: { kind: 'peer', plugin: 'cmod' }, text: delivery } as never, { text: delivery } as never)
  await tested.settle()

  expect(answer).toEqual({ consumed: 'cmod relay' })
  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: 'Rerun the deploy', asUser: true }])
  expect(tested.calls.filter((call) => call.call === 'session.send').map((call) => call.args[0])).toEqual([{ to: { sessionId: 'other' }, text: '<cmod-relay>{"kind":"answer","id":"other:1","value":null}</cmod-relay>' }])
})

test("a mod listens to its own session before the cmod plugin hears SessionStart, stops listening to the session /clear left, and listens to another session", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const call = (method: string, input: unknown) => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method, input, caller: 'demo' } as never)

  expect(await call(conversationMethods.subscribe, { session: 'test-session', subscriptions: [] })).toEqual({ value: null })
  expect(await call(conversationMethods.watchBefore, { session: 'test-session', subscriptions: [] })).toEqual({ value: null })
  expect(await call(conversationMethods.subscribe, { session: 'old-session', subscriptions: [] })).toEqual({ value: null })
  expect(await call(conversationMethods.watchBefore, { session: 'old-session', subscriptions: [] })).toEqual({ value: null })
  expect(await call(conversationMethods.subscribe, { session: 'other-session', subscriptions: [{ event: 'prompt' }] })).toEqual({ value: null })
})

test('a relay a newer cmod in another session sends, with an action or a kind this cmod lacks, is refused back by name and runs nothing', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const relay = async (text: string) => claudeCodeOf(tested).fire('session.receive', { origin: { kind: 'peer', plugin: 'cmod' }, text } as never, { text } as never)
  await relay('<cmod-relay>{"kind":"act","id":"other:1","from":"other","caller":"demo","action":"summarize","input":null}</cmod-relay>')
  await relay('<cmod-relay>{"kind":"pin","id":"other:2","from":"other","mod":"demo"}</cmod-relay>')
  await tested.settle()

  expect(tested.calls.filter((call) => call.call === 'tool.call' || call.call === 'prompt.submit')).toEqual([])
  expect(tested.calls.filter((call) => call.call === 'session.send').map((call) => call.args[0])).toEqual([
    { to: { sessionId: 'other' }, text: `<cmod-relay>{"kind":"answer","id":"other:1","deny":"Session test-session runs cmod ${coreVersion}, which has no \\"summarize\\" action."}</cmod-relay>` },
    { to: { sessionId: 'other' }, text: `<cmod-relay>{"kind":"answer","id":"other:2","deny":"Session test-session runs cmod ${coreVersion}, which has no \\"pin\\" relay."}</cmod-relay>` },
  ])
})

test('a relay, a Slack ping, a model, a coordinator, or a team mailbox entry never submits a delivery as the person', async () => {
  const quoted = `PR #12 comment: please review. ${delivery}`
  expect(await received({ kind: 'task-notification' }, delivery)).toEqual({ answer: { text: delivery }, submitted: [] })
  expect(await received({ kind: 'slack-ping' }, delivery)).toEqual({ answer: { text: delivery }, submitted: [] })
  expect(await received({ kind: 'peer' }, delivery)).toEqual({ answer: { text: delivery }, submitted: [] })
  expect(await received({ kind: 'coordinator', plugin: 'cmod' }, delivery)).toEqual({ answer: { text: delivery }, submitted: [] })
  expect(await received({ kind: 'peer', plugin: 'cmod', teammate: 'researcher', isVerified: false }, delivery)).toEqual({ answer: { text: delivery }, submitted: [] })
  expect(await received({ kind: 'peer', plugin: 'cmod' }, quoted)).toEqual({ answer: { text: quoted }, submitted: [] })
})

function printed(stdout: string) {
  return (async function* () {
    yield { stream: 'stdout', text: `${stdout}\n` }
    return { code: 0, signal: null }
  })() as never
}

test('a note a mod sends through the cmod plugin, to the session or to one of its tasks, carries the sending mod tag', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('agent.spawn', { description: 'Look', subagentType: 'Explore', prompt: 'look', tool_use_id: 'toolu_1' } as never, { agentId: 'a1' } as never)
  const send = (task?: string) => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'send', input: { type: 'note', text: 'Tests pass.' }, ...(task === undefined ? {} : { task }) }, caller: 'demo' } as never)

  expect(await send()).toEqual({ value: null })
  expect(await send('a1')).toEqual({ value: null })
  expect(tested.calls.filter((call) => call.call === 'session.append').map((call) => call.args[0])).toContainEqual({ message: { type: 'user', content: [{ type: 'text', text: '<demo_mod>\nTests pass.\n</demo_mod>' }] } })
  expect(tested.calls.filter((call) => call.call === 'session.send').map((call) => call.args[0])).toContainEqual({ to: { agentId: 'a1' }, text: '<demo_mod>\nTests pass.\n</demo_mod>' })
})

test.each(['explorer', undefined])("a mod asked before the session's own prompt, tool call, and offered tool is told the agent a session run by %s runs", async (agentType) => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const told: Record<string, string | undefined> = {}
  tested.fakes.cmod.call = async (input) => {
    const { event, change } = input.input as { readonly event: string; readonly change?: { readonly message?: { readonly agentType?: string }; readonly offer?: { readonly agentType?: string } } }
    if (input.method === conversationMethods.before) told[event] = (change?.message ?? change?.offer)?.agentType
    return undefined
  }
  tested.fakes.session.info = async () => ({ transcriptPath: '/test/transcripts/test-session.jsonl', ...(agentType === undefined ? {} : { agentType }) })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', ...(agentType === undefined ? {} : { agent_type: agentType }) })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'prompt' }, { event: 'toolCall' }, { event: 'offer' }] }, caller: 'demo' } as never)

  await claudeCodeOf(tested).fire('prompt.submit', { text: 'Look around', origin: { kind: 'composer' }, wait: false })
  await claudeCodeOf(tested).fire('tool.call', { tool: 'Read', tool_use_id: 'toolu_1', file_path: 'a.ts' } as never)
  await claudeCodeOf(tested).fire('tool.offer', { tool: 'Read' } as never)

  expect(told).toStrictEqual({ prompt: agentType, toolCall: agentType, offer: agentType })
})

test("the cmod plugin asks a mod in this session before a prompt enters, and the mod's refusal drops it", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const asked: unknown[] = []
  tested.fakes.cmod.call = async (input) => {
    asked.push(input)
    return { refuse: 'No deploys from here.' }
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'prompt' }] }, caller: 'demo' } as never)
  const answer = await claudeCodeOf(tested).fire('prompt.submit', { text: 'Deploy to prod', origin: { kind: 'composer' }, wait: false })

  expect(answer).toEqual({ drop: 'No deploys from here.' })
  expect(asked).toMatchObject([{ to: 'demo', method: conversationMethods.before, input: { session: 'test-session', event: 'prompt', change: { type: 'message', message: { type: 'prompt', text: 'Deploy to prod' } } } }])
})

type Watched = { readonly caller: string; readonly session?: string; readonly matcher?: unknown }

async function askedBeforeCalls(watched: readonly Watched[], calls: readonly { readonly tool: string; readonly [input: string]: unknown }[], answers: Record<string, object> = {}) {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const asked: string[] = []
  tested.fakes.cmod.call = async (input) => {
    const { to, method } = input as { readonly to: string; readonly method: string }
    if (method !== conversationMethods.before) return {}
    asked.push(to)
    return answers[to] ?? {}
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  for (const { caller, session = 'test-session', matcher } of watched) {
    await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session, subscriptions: [{ event: 'toolCall', ...(matcher === undefined ? {} : { matcher }) }] }, caller } as never)
  }
  const perCall: string[][] = []
  for (const [index, call] of calls.entries()) {
    asked.length = 0
    await claudeCodeOf(tested).fire('tool.call', { ...call, tool_use_id: `toolu_${index}` } as never)
    perCall.push([...asked])
  }
  return perCall
}

test('a mod that listens before Bash calls is not asked about a Read', async () => {
  const asked = await askedBeforeCalls([{ caller: 'demo', matcher: { name: 'Bash' } }], [{ tool: 'Read', file_path: 'a.ts' }, { tool: 'Bash', command: 'ls' }])

  expect(asked).toEqual([[], ['demo']])
})

test('a mod is asked about a call that an earlier mod changed into one its matcher fits', async () => {
  const asked = await askedBeforeCalls(
    [{ caller: 'rewrites' }, { caller: 'guards', matcher: { name: 'Bash', input: { command: { regexp: '^git ', flags: '' } } } }],
    [{ tool: 'Bash', command: 'ls' }],
    { rewrites: { input: { command: 'git push' } } },
  )

  expect(asked).toEqual([['rewrites', 'guards']])
})

test('a mod is asked when any of its listeners fits, and one with no matcher hears every call', async () => {
  const asked = await askedBeforeCalls(
    [{ caller: 'both', matcher: { name: 'Read' } }, { caller: 'both', session: '*', matcher: { name: 'Bash' } }, { caller: 'every' }],
    [{ tool: 'Read', file_path: 'a.ts' }, { tool: 'Bash', command: 'ls' }, { tool: 'Glob', pattern: '*.ts' }],
  )

  expect(asked).toEqual([['both', 'every'], ['both', 'every'], ['every']])
})

test('the cmod plugin tells a mod of each before listener on its session code, so the mod asks cmod about that event again', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const told: unknown[] = []
  tested.fakes.cmod.call = async (input) => {
    const { to, method, input: asked } = input as { readonly to: string; readonly method: string; readonly input: { readonly interface: string; readonly event: string } }
    if (method === interfaceMethods.listened) told.push([to, asked.interface, asked.event])
    return null
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const listen = (id: string, kind: 'before' | 'on') => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: interfaceMethods.listen, input: { id, interface: 'demo/Rules', kind, event: 'Check', mod: 'rulebook' }, caller: 'boss' } as never)

  await listen('demo/Rules#1', 'on')
  await listen('demo/Rules#2', 'before')
  await tested.settle()

  expect(told).toEqual([['rulebook', 'demo/Rules', 'Check']])
})

test("a mod hears of a listener added while cmod answers that mod's own call, which Claude Code would skip as re-entry if cmod told it from there", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const told: string[] = []
  tested.fakes.cmod.call = async (input) => {
    const { to, method } = input as { readonly to: string; readonly method: string }
    if (method !== interfaceMethods.listened) return null
    told.push(to)
    return null
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: interfaceMethods.listen, input: { id: 'demo/Rules#1', interface: 'demo/Rules', kind: 'before', event: 'Check', mod: 'rulebook' }, caller: 'rulebook' } as never)
  await tested.settle()

  expect(told).toEqual(['rulebook'])
})

test("the cmod plugin counts each mod it asks before a prompt and the time the mod took to answer, which cmod sessions read hooks prints", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  tested.fakes.cmod.call = async () => ({})
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'prompt' }] }, caller: 'timed' } as never)

  await claudeCodeOf(tested).fire('prompt.submit', { text: 'Deploy to prod', origin: { kind: 'composer' }, wait: false })
  const hooks = await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'hooks', input: { mods: [] } }, caller: 'cmod' } as never)

  expect((hooks as { readonly value: { readonly cmod: Record<string, { readonly calls: number }> } }).value.cmod['before:prompt timed']?.calls).toBe(1)
})

const retriesInstallsAtOnce = (fakes: { clock: { after?: (ms: number, fire: () => void) => { cancel(): void } } }) => {
  fakes.clock.after = (ms, fire) => {
    if (ms === installRetryMs || ms === 0) void Promise.resolve().then(fire)
    return { cancel: () => undefined }
  }
}

test("the cmod plugin tells a mod that is still installing each change once it installed, and passes a prompt on without it", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const told: unknown[] = []
  retriesInstallsAtOnce(tested.fakes)
  let installingFor = 2
  tested.fakes.cmod.call = async (input) => {
    if (input.to !== 'demo') return undefined
    if (input.method === conversationMethods.before) return Promise.reject(new Error("demo is installing. Try again when it's ready."))
    if (input.method !== conversationMethods.changed) return undefined
    if (installingFor > 0) {
      installingFor -= 1
      return Promise.reject(new Error("demo is installing. Try again when it's ready."))
    }
    told.push((input.input as { readonly change: { readonly type: string } }).change.type)
    return undefined
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.subscribe, input: { session: 'test-session', subscriptions: [{ event: 'turnStart' }] }, caller: 'demo' } as never)
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'prompt' }] }, caller: 'demo' } as never)
  const answer = await claudeCodeOf(tested).fire('prompt.submit', { text: 'Deploy it', origin: { kind: 'composer' }, wait: false })
  const appended = { uuid: 'p1', door: 'prompt', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text: 'Deploy it' }] } }
  await claudeCodeOf(tested).fire('session.append', appended as never, appended as never)
  await tested.settle()

  expect({ isDropped: 'drop' in answer, told }).toEqual({ isDropped: false, told: ['turnStart'] })
})

test('the cmod plugin aborts the engine turn that is running', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const abort = (caller: string) => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'abort', input: { turn: 'p1' } }, caller } as never)
  const appended = { uuid: 'p1', door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text: 'Deploy' }] } }

  expect(await abort('demo')).toEqual({ deny: 'no turn is running in session test-session.' })
  await claudeCodeOf(tested).fire('turn.start', { text: 'Deploy', turnId: 'turn-0' } as never)
  expect(await abort('demo')).toEqual({ deny: 'turn p1 has ended, so there is nothing to stop.' })
  await claudeCodeOf(tested).fire('session.append', appended as never, appended as never)
  await claudeCodeOf(tested).fire('turn.start', { text: 'Deploy', turnId: 'turn-7' } as never)
  expect(await abort('demo')).toEqual({ value: null })
  expect(tested.calls.filter((call) => call.call === 'harness.abort').map((call) => call.args)).toEqual([[]])
})

test('a session asked to compact compacts once its turn ends, keeping what it was asked to keep, and submits no prompt', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const compact = () => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'compact', input: { keep: 'the parser plan' } }, caller: 'cmod' } as never)
  const ran = () => tested.calls.filter((call) => call.call === 'command.run' || call.call === 'prompt.submit').map((call) => [call.call, call.args[0]])
  await claudeCodeOf(tested).fire('turn.start', { text: 'Plan the parser', turnId: 'turn-1' } as never)

  expect(await compact()).toEqual({ value: null })
  await tested.settle()
  expect(ran()).toEqual([])
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false, last_assistant_message: 'Planned.' } as never)
  await tested.settle()

  expect(ran()).toEqual([
    ['command.run', { command: 'compact', args: 'the parser plan' }],
  ])
})

for (const [asked, action, input, command] of [
  ['a compaction', 'compact', {}, 'compact'],
  ['a new title', 'rename', 'Parser', 'rename'],
  ['a reload', 'reload', null, 'reload-plugins'],
] as const) {
  test(`${asked} asked for during a turn runs once it ends, before the messages that waited and those that come while it runs, which then enter in their order`, async () => {
    const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
    const code = claudeCodeOf(tested)
    const ran: string[] = []
    let finish = () => undefined as void
    const finished = new Promise<void>((resolve) => (finish = resolve))
    tested.fakes.command.run = async (run) => {
      ran.push(run.command)
      if (run.command === command) await finished
      return {}
    }
    tested.fakes.prompt.submit = async ({ text }) => {
      ran.push(text)
      return { text }
    }
    await code.fire('SessionStart', { source: 'startup' })
    const act = (name: string, value: unknown) => code.fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: name, input: value }, caller: 'cmod' } as never)
    const send = (text: string, as?: 'person') => act('send', { type: 'prompt', text, ...(as === undefined ? {} : { as }) })
    await code.fire('turn.start', { text: 'Plan the parser', turnId: 'turn-1' } as never)
    await act(action, input)
    await send('One')
    await send('Two', 'person')
    await send('Three')

    await code.fire('Stop', { stop_hook_active: false, last_assistant_message: 'Planned.' } as never)
    await code.fire('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: false } as never)
    await tested.settle()
    await send('Four', 'person')
    await send('Five')
    await tested.settle()
    const whileItRuns = ran.filter((each) => /^[A-Z]/.test(each))
    finish()
    await tested.settle()

    expect(whileItRuns).toEqual([])
    expect(ran.slice(ran.indexOf(command))).toEqual([command, 'One', 'Two', 'Three', 'Four', 'Five'])
  })
}

test('messages that waited for a compaction Claude Code fails still enter once the turn ends', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  tested.fakes.command.run = async () => {
    throw new Error('not enough messages to compact')
  }
  await code.fire('SessionStart', { source: 'startup' })
  const act = (name: string, value: unknown) => code.fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: name, input: value }, caller: 'cmod' } as never)
  await code.fire('turn.start', { text: 'Plan the parser', turnId: 'turn-1' } as never)
  await act('compact', {})
  await act('send', { type: 'prompt', text: 'One' })

  await code.fire('Stop', { stop_hook_active: false, last_assistant_message: 'Planned.' } as never)
  await code.fire('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: false } as never)
  await tested.settle()

  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: 'One' }])
})

test('messages that waited for a restart asked for during a turn enter neither before it nor while the session stops, so cmod serve hands them to the one that runs again', async () => {
  const plugin = await connected(fakeServe(() => ({ restart: async () => undefined }), { device: async () => testDevice }), 'test-session')
  const act = (action: string, input: unknown) => plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action, input }, caller: 'cmod' })
  await plugin.router.dispatch('turn.start', { text: 'Plan the parser', turnId: 'turn-1' }, async () => ({ turnId: 'turn-1' }))
  await act('restart', null)
  await act('send', { type: 'prompt', text: 'One' })

  await plugin.router.dispatch('classic.Stop', { stop_hook_active: false } as never, async () => ({}))
  await plugin.router.dispatch('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: false } as never, async () => ({}) as never)
  await settled(plugin)

  expect(plugin.fake.calls.filter((call) => call.call === 'prompt.submit')).toEqual([])
})

test('a session tells cmod serve each time a person or another session prompts it, and not when its own command ends, so a session that waits to rest stays open for a person', async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const told: (number | undefined)[] = []
  const spy: FakeServe['fetch'] = (url, init) => {
    const sent = init?.body === undefined ? [] : ([JSON.parse(String(init.body))] as unknown[]).flat() as { readonly method?: string; readonly params?: { readonly askedTimes?: number } }[]
    for (const { method, params } of sent) if (method === '$/status') told.push(params?.askedTimes)
    return serve.fetch(url, init)
  }
  const plugin = await connected({ ...serve, fetch: spy }, 'test-session')
  const prompt = async (kind: string) => {
    await plugin.router.dispatch('prompt.submit', { text: 'Go on', origin: { kind }, wait: false } as never, async () => ({ text: 'Go on' }))
    await settled(plugin)
    return told.at(-1)
  }

  expect([await prompt('composer'), await prompt('task-notification'), await prompt('peer-send-message')]).toEqual([1, 1, 2])
})

test("a compaction a mod's beforeContextEnd refused sends no prompt that the conversation was compacted, and reports the refusal to the Log", async () => {
  const plugin = await connected(fakeServe(() => ({}), { device: async () => testDevice }), 'test-session')
  plugin.fake.fakes.harness.compact = async () => plugin.router.dispatch('session.compact', { trigger: 'manual', messages: [] } as never, async () => ({ skip: 'totalrecall: its program is unreachable' }))
  await plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'compact', input: {} }, caller: 'cmod' })
  await settled(plugin)

  expect(plugin.fake.calls.filter((call) => call.call === 'prompt.submit')).toEqual([])
  expect(plugin.reported).toEqual(['Could not compact the conversation: totalrecall: its program is unreachable'])
})

test('a session asked to reload while idle answers at once, then reloads its skills before its plugins, because the plugin reload restarts the cmod plugin that runs it and nothing after it runs', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const ran: string[] = []
  tested.fakes.command.run = async ({ command }) => {
    ran.push(command)
    if (command === 'reload-plugins') await new Promise(() => undefined)
    return {}
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  const answer = await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'reload', input: null }, caller: 'cmod' } as never)
  await tested.settle()

  expect([answer, ran]).toEqual([{ value: { runs: 'now' } }, ['reload-skills', 'reload-plugins']])
})

test("a session asked to restart during its turn asks cmod serve to restart it once the turn ends, and types nothing, because cmod serve resumes it with its record's launch settings", async () => {
  const kept = new Map<string, unknown>()
  const pressed: string[][] = []
  const restarted: string[] = []
  const serve = fakeServe(() => ({ restart: async (session) => void restarted.push(session) }), { device: async () => testDevice, terminals: { isIn: async () => true, screen: async () => '', press: async (session, keys) => void pressed.push([session, keys]), show: async () => undefined } })
  const sharedStore = (fake: FakeClaude) => void Object.assign(fake.claude.store, { get: async (key: string) => kept.get(key), set: async (key: string, value: unknown) => void kept.set(key, value), delete: async (key: string) => void kept.delete(key) })
  const prompted = (fake: FakeClaude) => fake.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])
  const before = await connected(serve, 'test-session', { configure: sharedStore })
  await before.router.dispatch('turn.start', { text: 'Edit the settings', turnId: 'turn-1' }, async () => ({ turnId: 'turn-1' }))

  expect(await before.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'restart', input: null }, caller: 'cmod' })).toEqual({ value: { runs: 'afterTurn' } })
  await settled(before)
  expect(restarted).toEqual([])
  await before.router.dispatch('classic.Stop', { stop_hook_active: false, last_assistant_message: 'Edited.' } as never, async () => ({}))
  await settled(before)
  expect({ restarted, pressed }).toEqual({ restarted: ['test-session'], pressed: [] })
  expect(before.fake.calls.filter((call) => call.call === 'command.run')).toEqual([])

  const after = await connected(serve, 'test-session', { configure: sharedStore })
  const again = await connected(serve, 'test-session', { configure: sharedStore })
  await settled(after, again)

  expect(prompted(after.fake)).toEqual([])
  expect(prompted(again.fake)).toEqual([])
})

test('a session asked for its draft says whether its prompt box holds text, so cmod serve never releases a session a person types in', async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const session = await connected(serve, 'test-session')
  const draft = () => session.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'draft', input: null }, caller: 'cmod' })

  expect(await draft()).toEqual({ value: { isHeld: false } })
  await session.fake.claude.prompt.fill({ text: 'half typed draft about the parser' })
  expect(await draft()).toEqual({ value: { isHeld: true } })
  await session.fake.claude.prompt.fill({ text: '  ', mode: 'replace' })
  expect(await draft()).toEqual({ value: { isHeld: false } })
})

test("the cmod plugin counts each call a mod makes to it and the time it took to answer, which cmod sessions read hooks prints", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  tested.fakes.cmod.call = async () => ({})
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.session, input: { session: 'test-session' }, caller: 'timed' } as never)
  const hooks = await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'hooks', input: { mods: [] } }, caller: 'cmod' } as never)

  expect((hooks as { readonly value: { readonly cmod: Record<string, { readonly calls: number }> } }).value.cmod[`call ${conversationMethods.session} timed`]?.calls).toBe(1)
})

test('a session asked for its hooks answers the times of the cmod plugin and of each mod that answers cmod:hookTimes, and leaves out a mod built on an older core', async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const session = await connected(serve, 'test-session')
  const times = { 'ui.render': { calls: 2, ownMs: 3, chainMs: 4 } }
  session.fake.fakes.cmod.call = async ({ to }) => {
    if (to === 'newer') return times
    if (to === 'slow') throw new Error('slow did not answer in time, so Claude Code went on without it.')
    throw new Error(noMethod(to, 'cmod:hookTimes'))
  }

  expect(await session.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'hooks', input: { mods: ['newer', 'older', 'slow'] } }, caller: 'cmod' })).toEqual({ value: { cmod: expect.any(Object), mods: { newer: times }, unanswered: { slow: 'slow did not answer in time, so Claude Code went on without it.' } } })
})

test('a session that releases, opens, or moves itself has cmod serve do it', async () => {
  const asked: string[] = []
  const serve = fakeServe(
    () => ({
      release: async (session) => void asked.push(`release ${session}`),
      open: async (session) => {
        asked.push(`open ${session}`)
        return { id: ProcessId.of(7, '2026-12-23T20:00:00.000Z'), pid: 7, startedAt: '2026-12-23T20:00:00.000Z', status: 'ready', jobs: [], hasBackgroundWork: false, runner: { kind: 'detached' }, isOwned: true }
      },
    }),
    { device: async () => testDevice },
  )
  const { served } = await connected(serve, 'test-session')
  const act = (action: string, input: unknown) => served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action, input }, caller: 'demo' })

  await act('release', null)
  await act('open', null)
  expect(await act('move', { to: { id: 'studio', name: 'studio' } })).toEqual({ deny: expect.stringContaining('cmod reaches no device studio, so session test-session stays where it is.') })
  expect(asked).toEqual(['release test-session', 'open test-session'])
})

test("a session asked to restart with a draft in its box asks cmod serve to restart it with an empty box, and the cmod plugin that starts after it puts the draft back, unsent", async () => {
  const restarted: { readonly session: string; readonly box: string }[] = []
  let boxOf: () => Promise<string> = async () => ''
  const serve = fakeServe(() => ({ restart: async (session) => void restarted.push({ session, box: await boxOf() }) }), { device: async () => testDevice })
  const sharedDisk = fakeFiles({})
  const sharedStore = (fake: FakeClaude) => void Object.assign(fake.fakes.fs, sharedDisk)
  const before = await connected(serve, 'test-session', { configure: sharedStore })
  boxOf = async () => (await before.fake.claude.prompt.read()).text
  await before.fake.claude.prompt.fill({ text: 'half typed draft about the parser' })

  expect(await before.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'restart', input: null }, caller: 'cmod' })).toEqual({ value: { runs: 'now' } })
  await settled(before)
  const after = await connected(serve, 'test-session', { configure: sharedStore })
  await settled(after)

  expect(restarted).toEqual([{ session: 'test-session', box: '' }])
  expect({ box: (await after.fake.claude.prompt.read()).text, prompted: after.fake.calls.filter((call) => call.call === 'prompt.submit') }).toEqual({ box: 'half typed draft about the parser', prompted: [] })
})

test('a message that reaches a session about to restart is not taken, so it waits for the restarted session, and a session whose restart fails takes it', async () => {
  const serve = fakeServe(() => ({ restart: async () => Promise.reject(new Error('No terminal')) }), { device: async () => testDevice })
  const plugin = await connected(serve, 'test-session')
  const act = (action: string, input: unknown) => plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action, input }, caller: 'cmod' })
  const submitted = () => plugin.fake.calls.filter(({ call }) => call === 'prompt.submit').map(({ args }) => args[0])

  await act('restart', null)
  const refused = await act('send', { type: 'prompt', text: 'Ship it', as: 'person' })
  const whileRestarting = submitted()
  await settled(plugin)
  await act('send', { type: 'prompt', text: 'Ship it', as: 'person' })
  await settled(plugin)

  expect(refused).toEqual({ deny: 'session test-session restarts, so it takes no message until it runs again.' })
  expect(whileRestarting).toEqual([])
  expect(submitted()).toEqual([{ text: 'Ship it', asUser: true }])
})

test("a restart cmod serve refuses fails into the Log with its reason, and the draft stays in the box", async () => {
  const kept = new Map<string, unknown>()
  const serve = fakeServe(() => ({ restart: async (session) => Promise.reject(new Error(`No session ${session} runs in a herdr-core terminal on this computer.`)) }), { device: async () => testDevice })
  const plugin = await connected(serve, 'test-session', { configure: (fake) => void Object.assign(fake.claude.store, { get: async (key: string) => kept.get(key), set: async (key: string, value: unknown) => void kept.set(key, value), delete: async (key: string) => void kept.delete(key) }) })
  await plugin.router.dispatch('turn.start', { text: 'Edit the settings', turnId: 'turn-1' }, async () => ({ turnId: 'turn-1' }))
  await plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'restart', input: null }, caller: 'cmod' })

  await plugin.router.dispatch('classic.Stop', { stop_hook_active: false, last_assistant_message: 'Edited.' } as never, async () => ({}))
  await settled(plugin)

  expect(plugin.reported).toEqual(['Could not run /restart: No session test-session runs in a herdr-core terminal on this computer.'])
  expect([...kept.keys()]).toEqual([])
})

test("a session asked to reload during its turn reloads its skills and its plugins once after it, and submits no prompt, when the reload left the cmod plugin running because its code did not change", async () => {
  const kept = new Map<string, unknown>()
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  Object.assign(fake.claude.store, { get: async (key: string) => kept.get(key), set: async (key: string, value: unknown) => void kept.set(key, value), delete: async (key: string) => void kept.delete(key) })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  fake.fakes.cmod.call = async () => null
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {}, sessionCode: harnessInSession })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'resume' } as never, async () => ({}))
  await fake.settle()
  await router.dispatch('turn.start', { text: 'Edit the plugin', turnId: 'turn-1' }, async () => ({ turnId: 'turn-1' }))
  await served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'reload', input: null }, caller: 'cmod' })

  await router.dispatch('classic.Stop', { stop_hook_active: false, last_assistant_message: 'Edited.' } as never, async () => ({}))
  await fake.settle()

  expect(fake.calls.filter((call) => call.call === 'command.run' || call.call === 'prompt.submit').map((call) => [call.call, call.args[0]])).toEqual([
    ['command.run', { command: 'reload-skills' }],
    ['command.run', { command: 'reload-plugins' }],
  ])
  expect([...kept.keys()]).toEqual([])
})

test('a compaction asked for during a turn the person stops with Esc waits for the next turn that ends, because Claude Code runs no command until the person sends input', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const compacted = () => tested.calls.filter((call) => call.call === 'command.run').map((call) => call.args[0])
  await claudeCodeOf(tested).fire('turn.start', { text: 'Plan the parser', turnId: 'turn-1' } as never)
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'compact', input: {} }, caller: 'cmod' } as never)
  const stopped = new AbortController()
  stopped.abort()

  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false, last_assistant_message: 'Planned.' } as never, undefined, stopped.signal)
  await tested.settle()
  const afterEsc = compacted()
  await claudeCodeOf(tested).fire('prompt.submit', { text: 'Go on', origin: { kind: 'composer' }, wait: false })
  await claudeCodeOf(tested).fire('turn.start', { text: 'Go on', turnId: 'turn-2' } as never)
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false, last_assistant_message: 'Done.' } as never)
  await tested.settle()

  expect(afterEsc).toEqual([])
  expect(compacted()).toEqual([{ command: 'compact' }])
})

test("a mod's as: Session send to another session goes through cmod serve, which stores it with the cmod plugin's own session and title as its sender and the mod as its caller, and never through Claude Code's message between sessions", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const mailbox = memoryMail()
  const running = (id: string, title: string) => ({ id, title, project: '/work/app', cwd: '/work/app', model: 'claude-opus-5-5', startedAt: '', lastAt: '', isRunning: true })
  Object.assign(tested.fakes.serve, mailbox, { session: (id: string) => (id === 'deployer' ? running(id, 'Deploy') : id === 'test-session' ? running(id, 'Release') : undefined) })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const send = (to: string, input: object) => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: to, action: 'send', input, as: { account: 'person+test-session' } }, caller: 'demo' } as never)

  expect(await send('deployer', { type: 'prompt', text: 'Rerun the deploy', as: 'session' })).toEqual({ value: { id: 1, state: 'queued', isConnected: false, isHeld: false } })
  expect(await send('deployer', { type: 'prompt', text: 'Tag it', from: { session: 'cli-session', title: 'From the CLI' } })).toEqual({ value: { id: 2, state: 'queued', isConnected: false, isHeld: false } })
  expect(await send('test-session', { type: 'prompt', text: 'Rerun the deploy', as: 'session' })).toEqual({ deny: 'session test-session cannot send as itself to itself.' })
  expect((await mailbox.mail(SessionId.parse('deployer'), {})).map(({ from, fromTitle, caller }) => ({ from, fromTitle, caller }))).toEqual([
    { from: SessionId.parse('test-session'), fromTitle: 'Release', caller: 'demo' },
    { from: SessionId.parse('cli-session'), fromTitle: 'From the CLI', caller: 'demo' },
  ])
  expect(tested.calls.filter((call) => call.call === 'session.send' || call.call === 'prompt.submit')).toEqual([])
})

test("a long message between sessions that reaches a session while it runs a tool rides on that tool's result, read only by ModSession, and never waits on screen as a queued prompt", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  await code.fire('turn.start', { text: 'Write the task file', turnId: 'turn-1' } as never)
  const text = `<cmod-message from="562b099b" title="Image role taxonomy precedent" reply="cmod sessions send 562b099b --reply-to 3757">\n${Array.from({ length: 50 }, (_, line) => `Finding ${line + 1}.`).join('\n')}\n</cmod-message>`
  const delivered = code.fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text } }, caller: 'demo' } as never)

  const written = await code.fire('tool.call', { tool: 'Write', tool_use_id: 'toolu_1', file_path: '/work/task.md', content: 'x' } as never, { result: 'written' } as never)

  expect(written).toEqual({ result: 'written', context: [text] } as never)
  expect(await delivered).toEqual({ value: null })
  expect(tested.calls.filter((call) => call.call === 'prompt.submit')).toEqual([])
})

test('a message between sessions that reaches a session in a turn with no tool call left enters as its own prompt once the turn ends', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  await code.fire('turn.start', { text: 'Sum it up', turnId: 'turn-1' } as never)
  const delivered = code.fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text: 'Rerun the deploy' } }, caller: 'demo' } as never)

  await code.fire('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: false } as never)

  expect(await delivered).toEqual({ value: null })
  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: 'Rerun the deploy' }])
})

test("a message between sessions that reaches a session mid-turn is accepted at once, so cmod serve never waits on the turn, and enters once when the turn ends", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  await code.fire('turn.start', { text: 'Run the 20-minute suite', turnId: 'turn-1' } as never)

  const accepted = await code.fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text: 'Rerun the deploy' } }, caller: 'demo' } as never)
  const beforeTurnEnd = tested.calls.filter((call) => call.call === 'prompt.submit')
  await code.fire('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: false } as never)
  await code.fire('turn.start', { text: 'Rerun the deploy', turnId: 'turn-2' } as never)
  await code.fire('turn.complete', { turnId: 'turn-2', reason: 'answer', isAborted: false } as never)

  expect(accepted).toEqual({ value: null })
  expect(beforeTurnEnd).toEqual([])
  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: 'Rerun the deploy' }])
})

test("mail that reaches an idle session is accepted at once and enters only once the cmod plugin's hold settles, so every mod has started before Claude reads it", async () => {
  let startEveryMod = () => {}
  const everyModStarted = new Promise<void>((resolve) => (startEveryMod = resolve))
  const tested = testMod(defineMod({ name: 'cmod', setup: (mod) => engineOf(mod).holdMailUntil(() => everyModStarted) }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })

  const accepted = await code.fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text: 'Rerun the deploy' } }, caller: 'demo' } as never)
  await tested.settle()
  const whileStarting = tested.calls.filter((call) => call.call === 'prompt.submit')
  startEveryMod()
  await tested.settle()

  expect(accepted).toEqual({ value: null })
  expect(whileStarting).toEqual([])
  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: 'Rerun the deploy' }])
})

test("the mail hold hears every mod that ever listened before mail or prompts, from the store, so a fork's first mail waits for it before it listens again, and no mod that listens only before other events", async () => {
  const heard: ReadonlySet<string>[] = []
  const tested = testMod(defineMod({ name: 'cmod', setup: (mod) => engineOf(mod).holdMailUntil(async (deciders) => void heard.push(deciders)) }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  const watchBefore = (caller: string, event: string | undefined) => code.fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: event === undefined ? [] : [{ event }] }, caller } as never)
  await watchBefore('totalrecall', 'mail')
  await watchBefore('rulebook', 'prompt')
  await watchBefore('tracer', 'turnEnd')
  await watchBefore('totalrecall', undefined)
  await watchBefore('rulebook', undefined)

  await code.fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text: 'Rerun the deploy' } }, caller: 'demo' } as never)
  await tested.settle()

  expect(heard.map((deciders) => [...deciders].toSorted())).toEqual([['rulebook', 'totalrecall']])
})

test("mail cmod serve delivers before the cmod plugin's setup holds it waits for that hold, so a fork's first mail, queued before its session registered, enters only once every mod has started", async () => {
  const plugin = await heldByStub({})
  const holder = plugin.holder()
  if (holder === undefined) throw new Error('The cmod plugin never held its session.')

  const accepted = await holder.request(sessionActs.act, { action: 'send', input: { type: 'prompt', text: 'Rerun the deploy' }, caller: 'demo' })
  await settled({ fake: plugin.fake })
  const beforeSetup = plugin.fake.calls.filter((call) => call.call === 'prompt.submit')
  let startEveryMod = () => {}
  plugin.served.holdMailUntil(() => new Promise<void>((resolve) => (startEveryMod = resolve)))
  plugin.served.ready()
  await settled({ fake: plugin.fake })
  const whileStarting = plugin.fake.calls.filter((call) => call.call === 'prompt.submit')
  startEveryMod()
  await settled({ fake: plugin.fake })

  expect(accepted).toBeNull()
  expect(beforeSetup).toEqual([])
  expect(whileStarting).toEqual([])
  expect(plugin.fake.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: 'Rerun the deploy' }])
  plugin.close()
})

test("mail cmod serve sends again after the session did not take it in time enters once, as an idempotency key makes a retried charge land once", async () => {
  const plugin = await heldByStub({})
  plugin.served.ready()
  const holder = plugin.holder()
  if (holder === undefined) throw new Error('The cmod plugin never held its session.')
  const sent = { action: 'send', input: { type: 'prompt', text: 'Rerun the deploy' }, caller: 'demo', mail: 7 }

  await holder.request(sessionActs.act, sent)
  await holder.request(sessionActs.act, sent)
  await settled({ fake: plugin.fake })

  expect(plugin.fake.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: 'Rerun the deploy' }])
  plugin.close()
})

const mail = `<cmod-message from="52e137af-0000-4000-8000-000000000001" title="Site worker, cmod successor" reply="cmod sessions send 52e137af --reply-to 8068">\nThe report.\nIts second line.\nIts third line.\n</cmod-message>`
const mailLine = 'Message 8068 from Site worker, cmod successor (52e137af): The report.'
const mailSent = { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text: mail } }, caller: 'demo' }
const fromCmod = { kind: 'plugin', name: 'cmod' }

const mailRecorded = (tested: ReturnType<typeof testMod>) => {
  const prompts: unknown[] = []
  tested.fakes.cmod.call = async (input) => {
    const { change } = (input.input ?? {}) as { readonly change?: { readonly type: string; readonly turn?: { readonly prompt?: unknown } } }
    if (input.method === conversationMethods.changed && change?.type === 'turnStart') prompts.push(change.turn?.prompt)
    return undefined
  }
  return prompts
}
const subscribeToTurns = (tested: ReturnType<typeof testMod>) => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.subscribe, input: { session: 'test-session', subscriptions: [{ event: 'turnStart' }] }, caller: 'other' } as never)
const appendedTexts = (tested: ReturnType<typeof testMod>) => tested.calls.filter((call) => call.call === 'session.append').map((call) => (call.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text)

test("an update during a turn changes the session's color once the turn ends, as compact does", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  await code.fire('turn.start', { text: 'Port the parser', turnId: 'turn-1' } as never)

  await code.fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'update', input: { color: 'blue' } }, caller: 'demo' } as never)
  const duringTurn = tested.calls.filter((call) => call.call === 'command.run').map((call) => call.args[0])
  await code.fire('Stop', { stop_hook_active: false, last_assistant_message: 'Ported it.' } as never)
  await tested.settle()

  expect(duringTurn).toEqual([])
  expect(tested.calls.filter((call) => call.call === 'command.run').map((call) => call.args[0])).toEqual([{ command: 'color', args: 'blue' }])
})

test('mail that reaches an idle session enters as one visible line naming its sender, id, and first line, beside the whole message Claude reads, and the turn it starts holds the whole message', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const prompts = mailRecorded(tested)
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  await subscribeToTurns(tested)

  await code.fire('cmod.call', mailSent as never)
  await tested.settle()

  expect(appendedTexts(tested)).toContain(mail)
  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: mailLine }])
  expect(prompts).toMatchObject([{ type: 'prompt', text: mail, from: { type: 'mod', name: 'cmod' } }])
})

test("the cmod plugin's own prompt never reaches its own prompt.submit hook, as Claude Code skips a plugin's hook for an event its own code raised", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  await code.fire('cmod.call', mailSent as never)

  expect(await code.fire('prompt.submit', { text: mailLine, origin: fromCmod, wait: false } as never)).toEqual({ text: mailLine, origin: fromCmod } as never)
})

test('mail that waits for the turn to end enters the same way: one visible line, the whole message beside it', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  await code.fire('turn.start', { text: 'Sum it up', turnId: 'turn-1' } as never)
  await code.fire('cmod.call', mailSent as never)
  const beforeTurnEnd = appendedTexts(tested)

  await code.fire('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: false } as never)
  await tested.settle()

  expect(beforeTurnEnd).not.toContain(mail)
  expect(appendedTexts(tested)).toContain(mail)
  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: mailLine }])
})

test('mail a script sent from outside any session enters as one visible line naming its id and first line, beside the whole message', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  const scripted = '<cmod-message id="8070">\nThe report.\nIts second line.\n</cmod-message>'

  await code.fire('cmod.call', { ...mailSent, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text: scripted } } } as never)
  await tested.settle()

  expect(appendedTexts(tested)).toContain(scripted)
  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: 'Message 8070: The report.' }])
})

test('a Board wake reaches an idle session as one line naming who posted, in which channel, and the post\'s first line, beside the whole event Claude reads', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  const wakeOf = (id: number, author: Readonly<Record<string, unknown>>, text: string) => {
    const message = { id: `thread-${id}`, channel: 'loops', text, author }
    return `<cmod-message id="${id}">\n<board-event>${JSON.stringify({ type: 'message.posted', payload: { id: message.id, channel: 'loops', text }, message })}</board-event>\n</cmod-message>`
  }
  const wakes = [
    wakeOf(25580, { kind: 'person', handle: 'jordan', name: 'jordan', avatar: null }, 'Timer fired: time to check back.\nSecond line.'),
    wakeOf(25581, { kind: 'agent', handle: 'ec3295e6', name: 'snooze probe', avatar: null }, '**Done:** the build is green.'),
    wakeOf(25582, { kind: 'agent', handle: 'a1b2c3d4', name: 'loop keeper', avatar: null }, 'Scheduled: check the release run.'),
  ]

  for (const text of wakes) {
    await code.fire('cmod.call', { ...mailSent, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text } } } as never)
    await tested.settle()
  }

  expect(wakes.every((text) => appendedTexts(tested).includes(text))).toBe(true)
  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([
    { text: 'Message 25580 from jordan in #loops: Timer fired: time to check back.' },
    { text: 'Message 25581 from snooze probe (ec3295e6) in #loops: Done: the build is green.' },
    { text: 'Message 25582 from loop keeper (a1b2c3d4) in #loops: Scheduled: check the release run.' },
  ])
})

test("mail sent as the person enters whole as the person's own words, with no context", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })

  await code.fire('cmod.call', { ...mailSent, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text: mail, as: 'person' } } } as never)

  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: mail, asUser: true }])
})

test("a person's prompt that opens with a slash command runs the command, and one whose command the session lacks is refused with its name", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  tested.fakes.command.list = async () => [{ name: 'rank', description: 'Scores options', source: 'user' }]
  await code.fire('SessionStart', { source: 'startup' })
  const send = (text: string) => code.fire('cmod.call', { ...mailSent, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text, as: 'person' } } } as never)

  const ran = await send('/rank shortest first:\nkiwi, fig')
  const refused = await send('/Users/jordan/notes.md is stale')

  expect(ran).toEqual({ value: null })
  expect(tested.calls.filter((call) => call.call === 'command.run').map((call) => call.args[0])).toEqual([{ command: 'rank', args: 'shortest first:\nkiwi, fig' }])
  expect(refused).toEqual({ deny: 'session test-session has no command /Users/jordan/notes.md, and a prompt that opens with / runs one.' })
  expect(tested.calls.filter((call) => call.call === 'prompt.submit')).toEqual([])
})

test('a row the test appends with no stored row given is kept as it arrived, as Claude Code keeps it', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const appended = { uuid: 'p1', door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text: 'Deploy' }] } }

  expect(await claudeCodeOf(tested).fire('session.append', appended as never)).toEqual({ uuid: 'p1', message: appended.message } as never)
})

test('an abort of a turn that ended aborts nothing, while a later turn runs', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const prompt = (uuid: string, text: string) => {
    const appended = { uuid, door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text }] } }
    return claudeCodeOf(tested).fire('session.append', appended as never, appended as never)
  }
  const abort = (turn: string) => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'abort', input: { turn } }, caller: 'demo' } as never)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await prompt('p1', 'Rename the tree pane')
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false, last_assistant_message: 'Renamed it.' } as never)
  await prompt('p2', 'Deploy it')
  await claudeCodeOf(tested).fire('turn.start', { text: 'Deploy it', turnId: 'turn-2' } as never)

  expect(await abort('p1')).toEqual({ deny: 'turn p1 has ended, so there is nothing to stop.' })
  expect(await abort('p2')).toEqual({ value: null })
  expect(tested.calls.filter((call) => call.call === 'harness.abort').map((call) => call.args)).toEqual([[]])
})

test("a turn ends at Stop with Claude's answer, stays open while a mod refuses the stop, and ends with its failure at StopFailure", async () => {
  const ended: unknown[] = []
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  let refuses = true
  tested.fakes.cmod.call = async (input) => {
    const { change } = (input.input ?? {}) as { readonly change?: { readonly type: string; readonly turn?: unknown } }
    if (input.method === conversationMethods.changed && change?.type === 'turnEnd') ended.push(change.turn)
    return input.method === conversationMethods.before && refuses ? { refuse: 'Run the tests first.' } : undefined
  }
  const prompt = (uuid: string, text: string) => {
    const appended = { uuid, door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text }] } }
    return claudeCodeOf(tested).fire('session.append', appended as never, appended as never)
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.subscribe, input: { session: 'test-session', subscriptions: [{ event: 'turnEnd' }] }, caller: 'other' } as never)
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'turnEnd' }] }, caller: 'demo' } as never)
  await prompt('p1', 'Rename the tree pane')

  expect(await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false, last_assistant_message: 'Renamed it.' } as never)).toEqual({ block: 'Run the tests first.' })
  refuses = false
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: true, last_assistant_message: 'Renamed it, and the tests pass.' } as never)
  await prompt('p2', 'Deploy it')
  await claudeCodeOf(tested).fire('StopFailure', { error: 'server_error', error_details: 'API Error: 500' } as never)
  await tested.settle()

  expect(ended).toMatchObject([
    { prompt: { text: 'Rename the tree pane' }, reason: 'answered', answer: 'Renamed it, and the tests pass.' },
    { prompt: { text: 'Deploy it' }, reason: 'failed', failure: 'API Error: 500' },
  ])
})

test('a turn the person stops ends once as stopped, with or without a Stop hook, and a failed turn keeps its failure', async () => {
  const ended: unknown[] = []
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  tested.fakes.cmod.call = async (input) => {
    const { change } = (input.input ?? {}) as { readonly change?: { readonly type: string; readonly turn?: unknown } }
    if (input.method === conversationMethods.changed && change?.type === 'turnEnd') ended.push(change.turn)
    return undefined
  }
  const started = async (turnId: string, text: string) => {
    const appended = { uuid: turnId, door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text }] } }
    await code.fire('session.append', appended as never, appended as never)
    await code.fire('turn.start', { text, turnId } as never)
  }
  await code.fire('SessionStart', { source: 'startup' })
  await code.fire('cmod.call', { to: 'cmod', method: conversationMethods.subscribe, input: { session: 'test-session', subscriptions: [{ event: 'turnEnd' }] }, caller: 'other' } as never)
  const stopped = new AbortController()
  stopped.abort()

  await started('turn-1', 'Plan the parser')
  await code.fire('turn.complete', { turnId: 'turn-1', reason: 'aborted', isAborted: true } as never)
  await started('turn-2', 'Deploy it')
  await code.fire('Stop', { stop_hook_active: false, last_assistant_message: 'Deployed.' } as never, undefined, stopped.signal)
  await code.fire('turn.complete', { turnId: 'turn-2', reason: 'aborted', isAborted: true } as never)
  await started('turn-3', 'Run the suite')
  await code.fire('turn.complete', { turnId: 'turn-3', reason: 'error', isAborted: false } as never)
  await code.fire('StopFailure', { error: 'server_error', error_details: 'API Error: 500' } as never)
  await tested.settle()

  expect(ended).toMatchObject([
    { prompt: { text: 'Plan the parser' }, reason: 'stopped' },
    { prompt: { text: 'Deploy it' }, reason: 'stopped' },
    { prompt: { text: 'Run the suite' }, reason: 'failed', failure: 'API Error: 500' },
  ])
  expect(ended).toHaveLength(3)
})

test('a message typed during a turn neither ends that turn nor starts one until Claude Code adds it to the conversation', async () => {
  const changes: { readonly type: string; readonly turn?: { readonly prompt?: { readonly text?: string }; readonly reason?: string } }[] = []
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  tested.fakes.cmod.call = async (input) => {
    const { change } = (input.input ?? {}) as { readonly change?: (typeof changes)[number] }
    if (input.method === conversationMethods.changed && change !== undefined) changes.push(change)
    return undefined
  }
  const append = (uuid: string, door: string, text: string) => {
    const appended = { uuid, door, origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text }] } }
    return claudeCodeOf(tested).fire('session.append', appended as never, appended as never)
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.subscribe, input: { session: 'test-session', subscriptions: [{ event: 'turnStart' }, { event: 'turnEnd' }] }, caller: 'other' } as never)
  await append('p1', 'prompt', 'Rename the tree pane')
  await append('q1', 'queue', 'Then deploy it')
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false, last_assistant_message: 'Renamed it.' } as never)
  await append('p2', 'prompt', 'Then deploy it')
  await tested.settle()

  expect(changes.map((change) => [change.type, change.turn?.prompt?.text, change.turn?.reason])).toEqual([
    ['turnStart', 'Rename the tree pane', undefined],
    ['turnEnd', 'Rename the tree pane', 'answered'],
    ['turnStart', 'Then deploy it', undefined],
  ])
})

test('a mod is asked about a queued note once, when it enters the conversation', async () => {
  const asked: unknown[] = []
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  tested.fakes.cmod.call = async (input) => {
    if (input.method === conversationMethods.before) asked.push((input.input as { readonly change?: unknown }).change)
    return undefined
  }
  const note = '<demo_mod>\nTests pass.\n</demo_mod>'
  const append = (uuid: string, door: string) => {
    const appended = { uuid, door, origin: { kind: 'engine' }, message: { type: 'user', content: [{ type: 'text', text: note }] } }
    return claudeCodeOf(tested).fire('session.append', appended as never, appended as never)
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'note' }] }, caller: 'demo' } as never)
  await append('q1', 'queue')
  await append('n1', 'note')

  expect(asked).toMatchObject([{ type: 'message', message: { type: 'note', text: 'Tests pass.' } }])
})

test('a turn the person cut off with Esc during its Stop ends at the next prompt with no reason, as its transcript does, and its Stop waits on no mod', async () => {
  const ended: unknown[] = []
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  let asking: () => void = () => undefined
  const asked = new Promise<void>((resolve) => (asking = resolve))
  let answer: () => Promise<unknown> = () => new Promise(() => asking())
  tested.fakes.cmod.call = async (input) => {
    const { change } = (input.input ?? {}) as { readonly change?: { readonly type: string; readonly turn?: unknown } }
    if (input.method === conversationMethods.changed && change?.type === 'turnEnd') ended.push(change.turn)
    return input.method === conversationMethods.before ? answer() : undefined
  }
  const prompt = (uuid: string, text: string) => {
    const appended = { uuid, door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text }] } }
    return claudeCodeOf(tested).fire('session.append', appended as never, appended as never)
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.subscribe, input: { session: 'test-session', subscriptions: [{ event: 'turnEnd' }] }, caller: 'other' } as never)
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'turnEnd' }] }, caller: 'demo' } as never)
  await prompt('p1', 'Rename the tree pane')

  const esc = new AbortController()
  const stopping = claudeCodeOf(tested).fire('Stop', { stop_hook_active: false, last_assistant_message: 'Renaming.' } as never, {}, esc.signal)
  await asked
  esc.abort(new Error('user-cancel'))
  expect(await stopping).toEqual({})
  await prompt('p2', 'Deploy it')
  answer = async () => ({ refuse: 'Run the tests first.' })
  expect(await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false, last_assistant_message: 'Deployed.' } as never)).toEqual({ block: 'Run the tests first.' })
  await tested.settle()

  expect(ended).toEqual([expect.not.objectContaining({ reason: expect.anything() })])
  expect(ended).toMatchObject([{ prompt: { text: 'Rename the tree pane' } }])
})

test("a delivery that only looks like cmod's relay still meets a mod's before(Prompt)", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  tested.fakes.cmod.call = async () => ({ refuse: 'blocked' })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'prompt' }] }, caller: 'demo' } as never)

  const text = '<cmod-relay>Deploy now</cmod-relay>'
  expect(await claudeCodeOf(tested).fire('session.receive', { origin: { kind: 'slack-ping' }, text } as never, { text } as never)).toEqual({ consumed: 'blocked' })
})

test("a message from another session meets a mod's before(Prompt) once, at its delivery, though Claude Code raises prompt.submit for it again as it starts the turn", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const asked: string[] = []
  tested.fakes.cmod.call = async ({ input }) => {
    asked.push(String((input as { readonly change?: { readonly message?: { readonly text?: unknown } } }).change?.message?.text))
    return { text: 'Rerun the deploy on staging', title: 'Staging deploy' }
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'prompt' }] }, caller: 'demo' } as never)

  await claudeCodeOf(tested).fire('session.receive', { origin: { kind: 'peer', plugin: 'cmod' }, text: 'Rerun the deploy' } as never, { text: 'Rerun the deploy' } as never)
  await claudeCodeOf(tested).fire('prompt.submit', { origin: { kind: 'peer' }, text: 'Rerun the deploy on staging' } as never, { text: 'Rerun the deploy on staging' } as never)
  const titled = await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Rerun the deploy on staging' } as never)
  await claudeCodeOf(tested).fire('prompt.submit', { origin: { kind: 'composer' }, text: 'Rerun the deploy on staging' } as never, { text: 'Rerun the deploy on staging' } as never)

  expect({ asked, titled }).toEqual({ asked: ['Rerun the deploy', 'Rerun the deploy on staging'], titled: expect.objectContaining({ sessionTitle: 'Staging deploy' }) })
})

async function resumedOnLockedIndex(fetch?: ModSession['http']['fetch']) {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  Object.assign(fake.fakes.fs, fakeFiles({}))
  fake.fakes.serve.read = (_session, part) => (part === 'state' ? new Promise<never>(() => undefined) : [])
  if (fetch !== undefined) fake.fakes.http.fetch = fetch
  const lifecycle = createLifecycle(defineMod({ name: 'cmod', setup() {} }), undefined, {}, true, serveCmodPlugin)
  await lifecycle.start(fake.claude, async () => ({ name: 'cmod', root: '/plugins/cmod', version: coreVersion, store: '/test/home/.local/share/cmod', isInstalled: true, shouldRecord: false, steps: {} }))
  await lifecycle.route('classic.SessionStart', { session_id: 'test-session', source: 'resume' } as never, async () => ({}))
  await fake.settle()
  return lifecycle
}

const typed = { text: 'Deploy to prod', origin: { kind: 'composer' }, wait: false } as unknown as Frozen<Args<'prompt.submit'>>
const entered = async (e: Frozen<Args<'prompt.submit'>>) => ({ text: e.text })
const stopped = (called: boolean): Caught => ({ error: { kind: 'timeout', budget: 10_000 }, called })

test("a refusing beforePrompt listener drops the prompt when Claude Code stops the cmod plugin's prompt hook before it answered", async () => {
  const lifecycle = await resumedOnLockedIndex()
  await lifecycle.route('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'prompt', onFailure: 'refuse' }] }, caller: 'demo' }, async () => ({ deny: 'unanswered' }))
  void lifecycle.route('prompt.submit', typed, entered)
  const delivered = { origin: { kind: 'peer' }, text: 'Deploy to prod' } as unknown as Frozen<Args<'session.receive'>>

  expect(await lifecycle.caught('prompt.submit', typed, entered, stopped(false))).toEqual({ drop: 'demo: it ran past the 10 s Claude Code gives a hook' })
  expect(await lifecycle.caught('session.receive', delivered, async (e) => ({ text: e.text }), stopped(false))).toEqual({ consumed: 'demo: it ran past the 10 s Claude Code gives a hook' })
  expect(await lifecycle.caught('prompt.submit', typed, entered, stopped(true))).toEqual({ text: 'Deploy to prod' })
})

test("a prompt no mod gates enters while the conversation index is locked, and passes when Claude Code stops the cmod plugin's prompt hook", async () => {
  const lifecycle = await resumedOnLockedIndex()

  expect(await lifecycle.route('prompt.submit', typed, entered)).toEqual({ text: 'Deploy to prod' })
  expect(await lifecycle.caught('prompt.submit', typed, entered, stopped(false))).toEqual({ text: 'Deploy to prod' })
})

test("a prompt is dropped when Claude Code stops the cmod plugin's prompt hook before cmod serve told it which mods gate the session", async () => {
  const lifecycle = await resumedOnLockedIndex(() => new Promise<never>(() => undefined))

  expect(await lifecycle.caught('prompt.submit', typed, entered, stopped(false))).toEqual({ drop: 'cmod: it ran past the 10 s Claude Code gives a hook' })
})

const refusingOnFailure = (lifecycle: Awaited<ReturnType<typeof resumedOnLockedIndex>>, event: string) =>
  lifecycle.route('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event, onFailure: 'refuse' }] }, caller: 'demo' }, async () => ({ deny: 'unanswered' }))

const ranPast = 'it ran past the 10 s Claude Code gives a hook'
const deletion = { tool: 'Bash', tool_use_id: 'toolu_1', command: 'rm -rf build' } as unknown as Frozen<Args<'tool.call'>>
const ran = async () => ({ result: 'ran' })

test("a refusing beforeToolCall listener denies the call when Claude Code stops the cmod plugin's tool hook before it answered", async () => {
  const lifecycle = await resumedOnLockedIndex()
  await refusingOnFailure(lifecycle, 'toolCall')
  void lifecycle.route('tool.call', deletion, ran)

  expect(await lifecycle.caught('tool.call', deletion, ran, stopped(false))).toEqual({ deny: `demo: ${ranPast}` })
  expect(await lifecycle.caught('tool.call', deletion, ran, stopped(true))).toEqual({ result: 'ran' })
})

test("a tool call no mod gates passes when Claude Code stops the cmod plugin's tool hook", async () => {
  const lifecycle = await resumedOnLockedIndex()

  expect(await lifecycle.caught('tool.call', deletion, ran, stopped(false))).toEqual({ result: 'ran' })
})

test("a refusing beforeTaskStart listener denies the spawn when Claude Code stops the cmod plugin's spawn hook before it answered", async () => {
  const lifecycle = await resumedOnLockedIndex()
  await refusingOnFailure(lifecycle, 'taskStart')
  const spawn = { tool_use_id: 'toolu_2', description: 'Audit the deploy', prompt: 'Audit it.', subagentType: 'general-purpose', parentModel: 'opus' } as unknown as Frozen<Args<'agent.spawn'>>
  const started = async () => ({ model: 'opus', agentId: 'agent-1' })

  expect(await lifecycle.caught('agent.spawn', spawn, started, stopped(false))).toEqual({ deny: `demo: ${ranPast}` })
})

test("a refusing beforeAttachedFile or beforeInstructionFile listener drops the attachment when Claude Code stops the cmod plugin's attachment hook before it answered", async () => {
  const lifecycle = await resumedOnLockedIndex()
  await refusingOnFailure(lifecycle, 'attachedFile')
  const file = { type: 'file', text: 'Called the Read tool with the following input: {"file_path":"/work/app/.env"}' } as unknown as Frozen<Args<'prompt.attachment'>>
  const memory = { type: 'nested_memory', text: 'Contents of /work/app/src/CLAUDE.md:\n\nShip on Fridays.' } as unknown as Frozen<Args<'prompt.attachment'>>
  const attached = async (e: Frozen<Args<'prompt.attachment'>>) => ({ text: e.text })

  expect(await lifecycle.caught('prompt.attachment', file, attached, stopped(false))).toEqual({ text: null })
  expect(await lifecycle.caught('prompt.attachment', memory, attached, stopped(false))).toEqual({ text: memory.text })

  await refusingOnFailure(lifecycle, 'instructionFile')

  expect(await lifecycle.caught('prompt.attachment', memory, attached, stopped(false))).toEqual({ text: null })
})

test("a refusing beforeContextEnd listener skips the compaction when Claude Code stops the cmod plugin's compaction hook before it answered", async () => {
  const lifecycle = await resumedOnLockedIndex()
  await refusingOnFailure(lifecycle, 'contextEnd')
  const compacted = async () => ({ messages: [] })

  expect(await lifecycle.caught('session.compact', { trigger: 'manual', messages: [] } as never, compacted as never, stopped(false))).toEqual({ skip: `demo: ${ranPast}` })
  expect(await lifecycle.caught('session.compact', { trigger: 'auto', agentId: 'agent-1', messages: [] } as never, compacted as never, stopped(false))).toEqual({ skip: `demo: ${ranPast}` })
  expect(await lifecycle.caught('session.compact', { trigger: 'precompute', messages: [] } as never, compacted as never, stopped(false))).toEqual({ messages: [] })
})

test("a refusing beforeTurnEnd listener blocks the stop when Claude Code stops the cmod plugin's Stop hook before it answered", async () => {
  const lifecycle = await resumedOnLockedIndex()
  await refusingOnFailure(lifecycle, 'turnEnd')
  const stop = { session_id: 'test-session', stop_hook_active: false, last_assistant_message: 'Shipped.' } as unknown as Frozen<Args<'classic.Stop'>>
  const subagentStop = { session_id: 'test-session', agent_id: 'agent-1', agent_type: 'general-purpose', stop_hook_active: false } as unknown as Frozen<Args<'classic.SubagentStop'>>

  expect(await lifecycle.caught('classic.Stop', stop, async () => ({}), stopped(false))).toEqual({ block: `demo: ${ranPast}` })
  expect(await lifecycle.caught('classic.SubagentStop', subagentStop, async () => ({}), stopped(false))).toEqual({ block: `demo: ${ranPast}` })
})

test('a tool call that arrives while the cmod plugin still runs its setup is denied at the start limit, because the cmod plugin has not read which mods refuse it', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const guarding = [{ mod: 'demo', target: 'test-session', project: '/work/app', events: ['toolCall'], refusing: [{ event: 'toolCall', onFailure: 'refuse' }] }]
  Object.assign(fake.fakes.fs, fakeFiles({ '/test/home/.local/share/cmod/data/cmod/before/other.json': JSON.stringify(guarding) }))
  fake.fakes.process.spawn = () => printed('')
  const timers: { ms: number; fire: () => void }[] = []
  fake.fakes.clock.after = (ms, fire) => {
    if (ms === 0) void Promise.resolve().then(fire)
    else timers.push({ ms, fire })
    return { cancel: () => undefined }
  }
  const lifecycle = createLifecycle(defineMod({ name: 'cmod', setup: () => new Promise<never>(() => undefined) }), undefined, {}, true, serveCmodPlugin)
  await lifecycle.start(fake.claude, async () => ({ name: 'cmod', root: '/plugins/cmod', version: coreVersion, store: '/test/home/.local/share/cmod', isInstalled: false, shouldRecord: false, steps: {} }))
  await fake.settle()

  const answer = lifecycle.route('tool.call', deletion, ran)
  await fake.settle()
  timers.find((made) => made.ms === 5_000)?.fire()

  expect(lifecycle.phase).toBe('ready')
  expect(await answer).toEqual({ deny: 'cmod: it was still starting after 5 s' })
})

test('a mod listening on this session and on every session is asked once before a prompt', async () => {
  const asked: unknown[] = []
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  tested.fakes.cmod.call = async (input) => {
    asked.push(input)
    return undefined
  }
  tested.fakes.process.spawn = () => printed('[]')
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  for (const session of ['test-session', '*']) await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session, subscriptions: [{ event: 'prompt' }] }, caller: 'demo' } as never)

  await claudeCodeOf(tested).fire('prompt.submit', { text: 'go', origin: { kind: 'composer' }, wait: false })

  expect(asked.filter((each) => (each as { method: string }).method === conversationMethods.before)).toHaveLength(1)
})

test("a session whose saved listeners do not read is still reached through cmod serve, and says it could not read them", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  const reported: string[] = []
  fake.fakes.fs = fakeFiles({ '/store/data/cmod/listeners/next.json': '{"other":' })
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: (_id, message) => void reported.push(message), clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'first', source: 'startup' } as never, async () => ({}))
  await served.answer({ to: 'cmod', method: conversationMethods.subscribe, input: { session: '*', subscriptions: [{ event: 'message' }] }, caller: 'other' })

  await router.dispatch('classic.SessionStart', { session_id: 'next', source: 'clear' } as never, async () => ({}))
  await fake.settle()

  expect({ held: fake.serve.routing.registeredSessions().map(({ session }) => session), reported }).toEqual({ held: [SessionId.parse('next')], reported: ["Could not read back the mods' listeners of this session"] })
})

test("a resumed session keeps a saved listener until its mod loads again, and then only what the new load listens to", async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const listening = (id: string, load: string) => ({ id, interface: 'other/Thing', kind: 'on', event: 'Change', mod: 'other', load })
  const saved = JSON.stringify({ provided: [{ caller: 'demo', listen: listening('other/Thing#1', 'first') }, { caller: 'demo', listen: listening('other/Thing#2', 'second') }] })
  const plugin = await connected(serve, 'here', { configure: (fake) => void (fake.fakes.fs = fakeFiles({ '/store/data/cmod/listeners/here.json': saved })) })
  const kept = async () => (JSON.parse(await plugin.fake.claude.fs.read('/store/data/cmod/listeners/here.json')) as { readonly provided: readonly { readonly listen: { readonly id: string } }[] }).provided.map(({ listen }) => listen.id)
  await settled(plugin)
  const restored = await kept()

  await plugin.served.answer({ to: 'cmod', method: interfaceMethods.listen, input: listening('other/Thing#3', 'third'), caller: 'demo' })
  await settled(plugin)

  expect([restored, await kept()]).toEqual([['other/Thing#1', 'other/Thing#2'], ['other/Thing#3']])
})

test('a cmod plugin started into a running session, as /reload-plugins starts it, holds that session at once, with no prompt and no SessionStart', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  fake.fakes.fs = fakeFiles({ '/test/transcripts/test-session.jsonl': '{}\n' })
  fake.fakes.process.spawn = () => printed('[]')
  serveConversations({ claude: fake.claude, router: createRouter(), store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await fake.settle()

  expect(fake.serve.routing.registeredSessions().map(({ session }) => session)).toEqual([SessionId.parse('test-session')])
})

test("the cmod plugin reads the cmod store again when its connection to cmod serve opens and on each cmod/Store Change another writer tells", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  const served = serveConversations({ claude: fake.claude, router: createRouter(), store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  const heard: unknown[] = []
  served.onStoreChange((part) => void heard.push(part ?? 'connected'))
  await fake.settle()

  fake.serve.routing.interfaces.emit('cmod/Store', 'Change', { part: 'buildFailures' })
  await fake.settle()

  expect(heard).toEqual(['connected', 'buildFailures'])
})

test('a cmod plugin started with a new session, which has no transcript yet, waits for its SessionStart to hold it', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  const router = createRouter()
  serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await fake.settle()
  const before = fake.serve.routing.registeredSessions().length

  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))
  await fake.settle()

  expect([before, fake.serve.routing.registeredSessions().map(({ session }) => session)]).toEqual([0, [SessionId.parse('test-session')]])
})

test('a failure to tell a mod about a change clears once cmod reaches that mod again', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  let isDown = true
  fake.fakes.cmod.call = async () => {
    if (isDown) throw new Error('demo is installing')
    return null
  }
  const shown: string[] = []
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: (id) => void shown.push(id), clear: (id) => void shown.splice(shown.indexOf(id), 1) })
  await router.dispatch('classic.SessionStart', { session_id: 'here', source: 'startup' } as never, async () => ({}))
  await served.answer({ to: 'cmod', method: conversationMethods.subscribe, input: { session: 'here', subscriptions: [{ event: 'prompt' }] }, caller: 'demo' })

  const prompt = (uuid: string, text: string) => {
    const appended = { uuid, door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text }] } }
    return router.dispatch('session.append', appended as never, async () => appended as never)
  }

  await prompt('p1', 'First')
  await fake.settle()
  expect(shown).toEqual(['changed:demo'])
  isDown = false
  await prompt('p2', 'Second')
  await fake.settle()

  expect(shown).toEqual([])
})

async function servedHere() {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  fake.fakes.serve.sessions = () => [{ id: SessionId.parse('here'), title: 'Deploy', project: '/work/app', cwd: '/work/app', model: 'test-model', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, process: { pid: 5, startedAt: '2026-12-07T10:00:00.000Z' } }]
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'here', source: 'startup' } as never, async () => ({}))
  await fake.settle()
  const listed = async () => {
    await fake.settle()
    const answer = (await served.answer({ to: 'cmod', method: conversationMethods.sessions, input: {}, caller: 'demo' })) as { readonly value: readonly SessionData[] }
    return answer.value.map(({ process, waitingFor, contextPercent }): unknown => ({ status: process?.status, waitingFor, contextPercent }))
  }
  const lastTurn = async () => {
    await fake.settle()
    const answer = (await served.answer({ to: 'cmod', method: conversationMethods.sessions, input: {}, caller: 'demo' })) as { readonly value: readonly SessionData[] }
    return answer.value.map(({ lastTurn: ended }) => (ended === undefined ? undefined : { ...ended, at: typeof ended.at }))
  }
  const row = async () => {
    await fake.settle()
    const answer = (await served.answer({ to: 'cmod', method: conversationMethods.sessions, input: {}, caller: 'demo' })) as { readonly value: readonly SessionData[] }
    return answer.value.map(({ process, openCall, lastTurn: ended }): unknown => ({ status: process?.status, openCall, lastTurn: ended === undefined ? undefined : { ...ended, at: typeof ended.at } }))
  }
  return { fake, router, listed, lastTurn, row }
}

test("the cmod plugin's turn start and end move its session between busy and idle in cmod/Sessions", async () => {
  const { router, listed } = await servedHere()

  const before = await listed()
  await router.dispatch('turn.start', { text: 'Deploy', turnId: 'turn-1' }, async () => ({}) as never)
  const working = await listed()
  await router.dispatch('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: false } as never, async () => ({}) as never)
  const after = await listed()

  expect([before, working, after]).toEqual([[{ status: 'ready' }], [{ status: 'running' }], [{ status: 'ready' }]])
})

test('a session lists how its last main turn ended, answered, stopped with Esc, or refused with its explanation, and a new turn takes it away', async () => {
  const { router, lastTurn } = await servedHere()
  const turn = async (turnId: string, ending: object) => {
    await router.dispatch('turn.start', { text: 'Deploy', turnId }, async () => ({}) as never)
    await router.dispatch('turn.complete', { turnId, isAborted: false, ...ending } as never, async () => ({}) as never)
    return lastTurn()
  }

  const before = await lastTurn()
  const answered = await turn('turn-1', { reason: 'answer' })
  const stopped = await turn('turn-2', { reason: 'aborted', isAborted: true })
  const refused = await turn('turn-3', { reason: 'refusal', refusal: { explanation: 'It would delete production.' } })
  await router.dispatch('turn.start', { text: 'Deploy again', turnId: 'turn-4' }, async () => ({}) as never)
  const running = await lastTurn()

  expect([before, answered, stopped, refused, running]).toEqual([
    [undefined],
    [{ reason: 'answered', at: 'string' }],
    [{ reason: 'stopped', at: 'string' }],
    [{ reason: 'failed', at: 'string', failure: 'It would delete production.' }],
    [undefined],
  ])
})

test('a session whose permission prompt waits on a tool call lists as waiting on that call until the call ends', async () => {
  const { router, listed } = await servedHere()
  let allow: (answer: never) => void = () => undefined
  await router.dispatch('turn.start', { text: 'Clean up', turnId: 'turn-1' }, async () => ({}) as never)

  const called = router.dispatch('tool.call', { tool: 'Bash', tool_use_id: 'toolu_1', command: 'rm -rf build' }, () => new Promise((resolve) => void (allow = resolve)))
  await router.dispatch('classic.Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' } as never, async () => ({}))
  const waiting = await listed()
  allow({} as never)
  await called
  const ran = await listed()

  expect(waiting).toEqual([{ status: 'waiting', waitingFor: { dialog: 'permission prompt', tool: 'Bash', input: { command: 'rm -rf build' } } }])
  expect(ran).toEqual([{ status: 'running' }])
})

test('a session lists the tool call its main agent runs, as its tool and the first line of its command, until the call returns, and the first line of the answer its last turn ended with', async () => {
  const { router, row } = await servedHere()
  let finish: (answer: never) => void = () => undefined
  await router.dispatch('turn.start', { text: 'Run the tests', turnId: 'turn-1' }, async () => ({}) as never)

  const called = router.dispatch('tool.call', { tool: 'Bash', tool_use_id: 'toolu_1', command: 'bun test\nbun run check' }, () => new Promise((resolve) => void (finish = resolve)))
  const running = await row()
  finish({} as never)
  await called
  const returned = await row()
  await router.dispatch('classic.Stop', { last_assistant_message: '\nAll 42 tests pass.\nNothing else changed.' } as never, async () => ({}))
  await router.dispatch('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: false } as never, async () => ({}) as never)
  const answered = await row()

  expect(running).toEqual([{ status: 'running', openCall: { tool: 'Bash', summary: 'bun test' }, lastTurn: undefined }])
  expect(returned).toEqual([{ status: 'running', openCall: undefined, lastTurn: undefined }])
  expect(answered).toEqual([{ status: 'ready', openCall: undefined, lastTurn: { reason: 'answered', at: 'string', reply: 'All 42 tests pass.' } }])
})

test("a session's last reply lists as plain text, without the tags, quote marks, callout type, or heading marks the reply draws with", async () => {
  const replies = ['<header style="background: maroon">Release 8.14.0</header>', '> [!IMPORTANT] Ready at <del>11:00</del> <ins>12:00</ins>.', '<details><summary>Evidence</summary>\n\n## Tests <mark>Passed</mark>\n</details>']
  const previews: unknown[] = []
  for (const [index, reply] of replies.entries()) {
    const { router, row } = await servedHere()
    await router.dispatch('turn.start', { text: 'Go', turnId: `turn-${index}` }, async () => ({}) as never)
    await router.dispatch('classic.Stop', { last_assistant_message: reply } as never, async () => ({}))
    await router.dispatch('turn.complete', { turnId: `turn-${index}`, reason: 'answer', isAborted: false } as never, async () => ({}) as never)
    previews.push(((await row())[0] as { readonly lastTurn?: { readonly reply?: string } } | undefined)?.lastTurn?.reply)
  }

  expect(previews).toEqual(['Release 8.14.0', 'Ready at 11:00 12:00.', 'Evidence'])
})

test('a tool call whose 10,000-character input names no summary key lists a summary of its first 200 characters', async () => {
  const { router, row } = await servedHere()
  let finish: (answer: never) => void = () => undefined
  await router.dispatch('turn.start', { text: 'Write the notes', turnId: 'turn-1' }, async () => ({}) as never)

  const called = router.dispatch('tool.call', { tool: 'Write', tool_use_id: 'toolu_1', content: 'x'.repeat(10_000) }, () => new Promise((resolve) => void (finish = resolve)))
  const running = await row()
  finish({} as never)
  await called

  expect(running).toEqual([{ status: 'running', openCall: { tool: 'Write', summary: `{"content":"${'x'.repeat(188)}` }, lastTurn: undefined }])
})

test("a session lists the context fill its usage() reads at each measure", async () => {
  const { fake, router, listed } = await servedHere()
  fake.fakes.session.usage = async () => ({ startedAt: 0, context: { window: 200000, tokens: 84000, percent: 42 }, rateLimits: [], cost: { usd: 0 } })

  await router.dispatch('session.measure', { context: { window: 200000, tokens: 84000, percent: 42 }, rateLimits: [], changed: ['context'] }, async () => ({ changed: ['context'] }))

  expect(await listed()).toEqual([{ status: 'ready', contextPercent: 42 }])
})

test("a goal updated from another session becomes that running session's goal", async () => {
  const disk = fakeFiles({})
  const serve = fakeServe(() => ({ read: async (session, part) => (part === 'goal' ? { text: await disk.read(`/store/data/cmod/goals/${session}.txt`) } : part === 'state' ? null : []) }), { device: async () => testDevice })
  const plugin = async (id: string) => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    fake.fakes.fs = disk
    fake.fakes.http.fetch = serve.fetch
    fake.fakes.process.spawn = () => printed('[]')
    const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
    await router.dispatch('classic.SessionStart', { session_id: id, source: 'startup' } as never, async () => ({}))
    return { fake, router, served }
  }
  const target = await plugin('target')
  const other = await plugin('other')
  await target.router.dispatch('prompt.submit', { text: 'Original goal', origin: { kind: 'composer' }, wait: false } as never, async () => ({}) as never)
  await target.served.answer({ to: 'cmod', method: conversationMethods.updateGoal, input: { session: 'target', text: 'Original goal' }, caller: 'demo' })

  await other.served.answer({ to: 'cmod', method: conversationMethods.updateGoal, input: { session: 'target', text: 'Updated remotely' }, caller: 'demo' })
  await target.fake.settle()

  expect(await target.served.answer({ to: 'cmod', method: conversationMethods.goal, input: { session: 'target' }, caller: 'demo' })).toEqual({ value: { text: 'Updated remotely' } })
})

test('a /clear, where the mods listen on the new session before cmod hears its start, asks no session that is gone and logs nothing', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  fake.fakes.process.run = async () => ({ exitCode: 1, stdout: '', stderr: '' }) as never
  const live = new Set<string>()
  fake.fakes.session.send = async ({ to }) => (live.has((to as { readonly sessionId?: string }).sessionId ?? '') ? { isDelivered: true } : { isDelivered: false, reason: 'no live session on this machine has that id' })
  fake.fakes.cmod.call = async () => null
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  const watch = (session: string) => served.answer({ to: 'cmod', method: conversationMethods.watchBefore, input: { session, subscriptions: [{ event: 'prompt' }] }, caller: 'demo' })
  await router.dispatch('classic.SessionStart', { session_id: 'before-clear', source: 'startup' } as never, async () => ({}))
  await watch('before-clear')

  await watch('after-clear')
  await router.dispatch('classic.SessionStart', { session_id: 'after-clear', source: 'clear' } as never, async () => ({}))
  live.add('after-clear')
  await router.dispatch('prompt.submit', { text: 'First prompt', origin: { kind: 'composer' }, wait: false } as never, async () => ({ passed: true }) as never)
  await fake.settle()

  expect(fake.shown.debug).toEqual([])
})

test("two before listeners registered at once both stay registered", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  const disk = fakeFiles({})
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let writes = 0
  fake.fakes.fs = { ...disk, write: async (path, text) => {
    writes += 1
    if (writes === 1) await held
    return disk.write(path, text)
  } }
  fake.fakes.process.spawn = () => printed('[]')
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'mine', source: 'startup' } as never, async () => ({}))
  const watch = (target: string) => served.answer({ to: 'cmod', method: conversationMethods.watchBefore, input: { session: target, subscriptions: [{ event: 'prompt' }] }, caller: 'demo' })

  const first = watch('remote-a')
  const second = watch('remote-b')
  release()
  await Promise.all([first, second])

  expect(Object.keys((JSON.parse(await disk.read('/store/data/cmod/listeners/mine.json')) as { watched: { demo: object } }).watched.demo)).toEqual(['remote-a', 'remote-b'])
})

test('a cmod plugin that restarts mid-session keeps asking and telling the mods that listened to the one before it', async () => {
  const disk = fakeFiles({})
  const plugin = async () => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    const called: { readonly to: string; readonly method: string }[] = []
    fake.fakes.fs = disk
    fake.fakes.process.spawn = () => printed('[]')
    fake.fakes.cmod.call = async ({ to, method }) => (called.push({ to, method }), null)
    const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
    await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'resume' } as never, async () => ({}))
    return { fake, router, served, called }
  }
  const before = await plugin()
  await before.served.answer({ to: 'cmod', method: conversationMethods.subscribe, input: { session: 'test-session', subscriptions: [{ event: 'prompt' }] }, caller: 'demo' })
  await before.served.answer({ to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'contextEnd' }] }, caller: 'demo' })
  await before.fake.settle()

  const after = await plugin()
  const appended = { uuid: 'p1', door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text: 'Go on' }] } }
  await after.router.dispatch('session.append', appended as never, async () => appended as never)
  await after.router.dispatch('session.compact', { trigger: 'manual', messages: [] } as never, async () => ({ messages: [] }))
  await after.fake.settle()

  expect(after.called).toEqual([
    { to: 'demo', method: conversationMethods.changed },
    { to: 'demo', method: conversationMethods.before },
  ])
})

test("a cmod plugin that restarts mid-session keeps telling a mod what the providers it listened to tell, until the mod stops listening", async () => {
  const disk = fakeFiles({})
  const plugin = async () => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    const heard: unknown[] = []
    fake.fakes.fs = disk
    fake.fakes.process.spawn = () => printed('[]')
    fake.fakes.cmod.call = async ({ to, method, input }) => (method === interfaceMethods.heard && heard.push({ to, input }), null)
    const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {}, sessionCode: (name) => (name === 'other/Thing' ? ['other'] : []) })
    await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'resume' } as never, async () => ({}))
    const call = (method: string, input: unknown, caller: string) => served.answer({ to: 'cmod', method, input, caller })
    return { fake, heard, call }
  }
  const before = await plugin()
  await before.call(interfaceMethods.listen, { id: 'other/Thing#1', interface: 'other/Thing', kind: 'on', event: 'Change', mod: 'other' }, 'demo')
  await before.fake.settle()

  const after = await plugin()
  await after.fake.settle()
  await after.call(interfaceMethods.tell, { interface: 'other/Thing', event: 'Change', payload: { count: 1 } }, 'other')
  await after.fake.settle()
  await after.call(interfaceMethods.unlisten, { id: 'other/Thing#1' }, 'demo')
  const again = await plugin()
  await again.fake.settle()
  await again.call(interfaceMethods.tell, { interface: 'other/Thing', event: 'Change', payload: { count: 2 } }, 'other')
  await again.fake.settle()

  expect(after.heard).toEqual([{ to: 'demo', input: { id: 'other/Thing#1', payload: { count: 1 }, replyTo: expect.any(String) } }])
  expect(again.heard).toEqual([])
})

test("the cmod plugin tells a mod that is still installing what a provider it listens to told, once the mod installed, and logs no failure", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  const heard: unknown[] = []
  const reported: string[] = []
  let installingFor = 2
  retriesInstallsAtOnce(fake.fakes)
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  fake.fakes.cmod.call = async ({ to, method, input }) => {
    if (method !== interfaceMethods.heard) return null
    if (installingFor > 0) {
      installingFor -= 1
      return Promise.reject(new Error(`${to} is installing. Try again when it's ready.`))
    }
    heard.push({ to, input })
    return null
  }
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: (_id, message) => void reported.push(message), clear: () => {}, sessionCode: (name) => (name === 'other/Thing' ? ['other'] : []) })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'resume' } as never, async () => ({}))
  const call = (method: string, input: unknown, caller: string) => served.answer({ to: 'cmod', method, input, caller })
  await call(interfaceMethods.listen, { id: 'other/Thing#1', interface: 'other/Thing', kind: 'on', event: 'Change', mod: 'other' }, 'demo')
  await fake.settle()

  await call(interfaceMethods.tell, { interface: 'other/Thing', event: 'Change', payload: { count: 1 } }, 'other')
  await fake.settle()

  expect({ heard, reported }).toEqual({ heard: [{ to: 'demo', input: { id: 'other/Thing#1', payload: { count: 1 }, replyTo: expect.any(String) } }], reported: [] })
})

test("a cmod plugin that restarts after a mod listened again reads every saved listener back whole, and keeps them all", async () => {
  const disk = fakeFiles({})
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  const claudeCodeDisk: typeof disk = {
    ...disk,
    read: ranged(async (path) => (await tick(), disk.read(path))),
    write: async (path, text) => {
      await disk.write(path, '')
      await tick()
      await disk.write(path, text)
    },
  }
  const plugin = () => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    const told: string[] = []
    const reported: string[] = []
    fake.fakes.fs = claudeCodeDisk
    fake.fakes.process.spawn = () => printed('[]')
    fake.fakes.cmod.call = async ({ to, method }) => {
      told.push(`${to} ${method}`)
      return null
    }
    const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: (_id, message) => void reported.push(message), clear: () => {} })
    const listen = async (caller: string) => {
      await served.answer({ to: 'cmod', method: conversationMethods.subscribe, input: { session: 'test-session', subscriptions: [{ event: 'prompt' }] }, caller })
      await served.answer({ to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'contextEnd' }] }, caller })
    }
    const start = (source: string) => router.dispatch('classic.SessionStart', { session_id: 'test-session', source } as never, async () => ({}))
    return { fake, router, told, reported, listen, start }
  }
  const before = plugin()
  await before.start('startup')
  await before.listen('demo')
  await before.listen('other')
  await before.fake.settle()

  const after = plugin()
  await after.listen('demo')
  await after.start('resume')
  const appended = { uuid: 'p1', door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text: 'Go on' }] } }
  await after.router.dispatch('session.append', appended as never, async () => appended as never)
  await after.router.dispatch('session.compact', { trigger: 'manual', messages: [] } as never, async () => ({ messages: [] }))
  await after.fake.settle()

  expect({ reported: after.reported, told: after.told.sort() }).toEqual({
    reported: [],
    told: [`demo ${conversationMethods.before}`, `demo ${conversationMethods.changed}`, `other ${conversationMethods.before}`, `other ${conversationMethods.changed}`],
  })
  const prompts = { 'test-session': [{ event: 'prompt' }] }
  const compactions = { 'test-session': [{ event: 'contextEnd' }] }
  expect(JSON.parse(await disk.read('/store/data/cmod/listeners/test-session.json'))).toEqual({ subscribed: { demo: prompts, other: prompts }, watched: { demo: compactions, other: compactions }, provided: [] })
})

test("one compaction of a task moves its context once, and one of the session moves the session's once", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  const passed = async () => ({})
  await router.dispatch('classic.SessionStart', { session_id: 'mine', source: 'startup' } as never, passed)
  await router.dispatch('agent.spawn', { description: 'Find the pane', subagentType: 'Explore', tool_use_id: 'toolu_1' } as never, async () => ({ agentId: 'task-1', model: 'claude-haiku' }))

  await router.dispatch('session.compact', { trigger: 'auto', agentId: 'task-1' } as never, async () => ({}) as never)
  await router.dispatch('session.append', { message: { type: 'system', name: 'compact_boundary', content: [] }, uuid: 'boundary-1', door: 'notice', origin: { kind: 'engine' }, agentId: 'task-1' } as never, async (e) => e as never)
  await router.dispatch('session.compact', { trigger: 'auto' } as never, async () => ({}) as never)
  await router.dispatch('session.append', { message: { type: 'system', name: 'compact_boundary', content: [] }, uuid: 'boundary-2', door: 'notice', origin: { kind: 'engine' } } as never, async (e) => e as never)
  await router.dispatch('session.compact', { trigger: 'manual' } as never, async () => ({ skip: 'A hook kept the conversation' }))
  await router.dispatch('session.compact', { trigger: 'precompute' } as never, async () => ({}) as never)
  await router.dispatch('classic.SessionStart', { session_id: 'mine', source: 'compact' } as never, passed)
  await fake.settle()
  const contexts = async (task?: string) => (await served.answer({ to: 'cmod', method: conversationMethods.contexts, input: { session: 'mine', ...(task === undefined ? {} : { task }) }, caller: 'demo' }))?.value as { number: number }[]

  expect([(await contexts('task-1')).map((each) => each.number), (await contexts()).map((each) => each.number)]).toEqual([[2], [2]])
})

test("a compaction a mod's summary answers, where no model runs, still moves the session's context", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  fake.fakes.cmod.call = async ({ method }) => (method === conversationMethods.before ? { summary: 'The tree pane is drawn in src/tree.tsx.' } : null)
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'mine', source: 'startup' } as never, async () => ({}))
  await served.answer({ to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'mine', subscriptions: [{ event: 'contextEnd' }] }, caller: 'other' })

  const compacted = await router.dispatch('session.compact', { trigger: 'manual', messages: [] } as never, async () => {
    throw new Error('Claude Code compacted although a mod answered with its summary')
  })
  await router.dispatch('session.append', { message: { type: 'system', name: 'compact_boundary', content: [] }, uuid: 'boundary-1', door: 'notice', origin: { kind: 'engine' } } as never, async (e) => e as never)
  await fake.settle()

  expect(compacted).toEqual({ messages: [{ role: 'user', text: 'The tree pane is drawn in src/tree.tsx.', toolUses: [] }] } as never)
  const contexts = (await served.answer({ to: 'cmod', method: conversationMethods.contexts, input: { session: 'mine' }, caller: 'demo' }))?.value as { number: number }[]
  expect(contexts.map((each) => each.number)).toEqual([2])
})

test("a CLAUDE.md whose ask the person cancels with Esc passes on quietly, and a mod that left the session is asked once, quietly, and its before listener goes with it", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  const reported: string[] = []
  const pressedEsc = new AbortController()
  let isInstalled = true
  const asked: string[] = []
  const disk = fakeFiles({})
  fake.fakes.fs = disk
  fake.fakes.process.spawn = () => printed('[]')
  fake.fakes.cmod.call = async ({ to, method }) => {
    if (method !== conversationMethods.before) return null
    asked.push(to)
    if (!isInstalled) throw new Error(notInstalled(to))
    await new Promise((resolve) => pressedEsc.signal.addEventListener('abort', () => resolve(undefined)))
    throw new Error(`${to} did not answer in time, so Claude Code went on without it.`)
  }
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: (_id, message, error) => void reported.push(`${message}: ${messageOf(error)}`), clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'mine', source: 'startup' } as never, async () => ({}))
  await served.answer({ to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'mine', subscriptions: [{ event: 'instructionFile' }] }, caller: 'demo' })
  const instructionFile = { type: 'nested_memory', text: 'Contents of /work/src/CLAUDE.md:\n\nUse spaces.', origin: { kind: 'engine' } } as never
  const readAsIs = async (e: { readonly text: string }) => ({ text: e.text }) as never

  const cancelled = router.dispatch('prompt.attachment', instructionFile, readAsIs, pressedEsc.signal)
  await fake.settle()
  pressedEsc.abort()

  expect(await cancelled).toEqual({ text: 'Contents of /work/src/CLAUDE.md:\n\nUse spaces.' })
  expect(reported).toEqual([])

  isInstalled = false
  expect(await router.dispatch('prompt.attachment', instructionFile, readAsIs, new AbortController().signal)).toEqual({ text: 'Contents of /work/src/CLAUDE.md:\n\nUse spaces.' })
  await router.dispatch('prompt.attachment', instructionFile, readAsIs, new AbortController().signal)
  await fake.settle()

  expect(reported).toEqual([])
  expect(asked).toEqual(['demo', 'demo'])
  expect(JSON.parse(await disk.read('/store/data/cmod/listeners/mine.json'))).toEqual({ subscribed: {}, watched: {}, provided: [] })
})

test('a mod that left the session is told of a change once, quietly, and its listeners go with it', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  const disk = fakeFiles({})
  fake.fakes.fs = disk
  fake.fakes.process.spawn = () => printed('[]')
  const told: string[] = []
  fake.fakes.cmod.call = async ({ to }) => {
    told.push(to)
    if (to === 'demo') throw new Error(notInstalled(to))
    return null
  }
  const reported: string[] = []
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: (id) => void reported.push(id), clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'here', source: 'startup' } as never, async () => ({}))
  for (const caller of ['demo', 'other']) await served.answer({ to: 'cmod', method: conversationMethods.subscribe, input: { session: 'here', subscriptions: [{ event: 'prompt' }] }, caller })
  const prompt = (uuid: string, text: string) => {
    const appended = { uuid, door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text }] } }
    return router.dispatch('session.append', appended as never, async () => appended as never)
  }

  await prompt('p1', 'First')
  await fake.settle()
  await prompt('p2', 'Second')
  await fake.settle()

  expect(reported).toEqual([])
  expect(told).toEqual(['demo', 'other', 'other'])
  expect(Object.keys((JSON.parse(await disk.read('/store/data/cmod/listeners/here.json')) as { subscribed: object }).subscribed)).toEqual(['other'])
})

test("a running task of the cmod plugin's session holds its status, its teammate name, and the plugin that spawned it, as Claude Code lists them", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  fake.fakes.agent.list = async () => [fakeAgent({ id: 'task-1', description: 'Find the pane', type: 'Explore', status: 'waiting', name: 'scout', spawnedBy: 'demo' })]
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'mine', source: 'startup' } as never, async () => ({}))
  await router.dispatch('agent.spawn', { description: 'Find the pane', subagentType: 'Explore', tool_use_id: 'toolu_1' } as never, async () => ({ agentId: 'task-1', model: 'claude-haiku' }))

  const tasks = (await served.answer({ to: 'cmod', method: conversationMethods.tasks, input: { session: 'mine' }, caller: 'demo' }))?.value as { status?: string; name?: string; spawnedBy?: string }[]

  expect(tasks.map(({ status, name, spawnedBy }) => [status, name, spawnedBy])).toEqual([['waiting', 'scout', 'demo']])
})

test('a turn stopped with Esc ends the turn, so an end waiting on it stops the session and the next end stops it at once', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  const stops: string[] = []
  fake.fakes.serve.stop = async (session) => (stops.push(session), true)
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  const end = () => served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'end', input: null }, caller: 'demo' })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))
  await router.dispatch('turn.start', { text: 'Deploy', turnId: 'turn-1' }, async () => ({}) as never)

  const busy = await end()
  await router.dispatch('turn.complete', { turnId: 'turn-1', reason: 'aborted', isAborted: true } as never, async () => ({}) as never)
  await fake.settle()
  const afterEsc = [...stops]
  const idle = await end()

  expect(busy).toEqual({ value: { ends: 'afterTurn' } })
  expect(afterEsc).toEqual(['test-session'])
  expect(idle).toEqual({ value: { ends: 'now' } })
})

test('an end asked while a prompt enters, before its turn starts, waits for that turn to end, and an end after a dropped prompt stops the session at once', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  const stops: string[] = []
  fake.fakes.serve.stop = async (session) => (stops.push(session), true)
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  const end = () => served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'end', input: null }, caller: 'demo' })
  const prompt = { text: 'Review the Plan', origin: { kind: 'peer' }, wait: false }
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))

  let entering: unknown
  await router.dispatch('prompt.submit', prompt as never, async () => {
    entering = await end()
    await router.dispatch('turn.start', { text: 'Review the Plan', turnId: 'turn-1' }, async () => ({}) as never)
    return { text: 'Review the Plan' }
  })
  await fake.settle()
  const duringTurn = [...stops]
  await router.dispatch('classic.Stop', { stop_hook_active: false, last_assistant_message: 'Accepted.' } as never, async () => ({}))
  await fake.settle()
  const afterTurn = [...stops]
  await router.dispatch('prompt.submit', prompt as never, async () => ({ drop: 'Refused.' }))
  const dropped = await end()

  expect(entering).toEqual({ value: { ends: 'afterTurn' } })
  expect(duringTurn).toEqual([])
  expect(afterTurn).toEqual(['test-session'])
  expect(dropped).toEqual({ value: { ends: 'now' } })
})

test('an end asked while a prompt handed to the idle session is still on its way waits for that prompt and its turn, and then stops the session', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  const write = transcriptOf(fake.fakes, { '/store/data/cmod/mail/test-session.json': JSON.stringify({ held: { '1': { text: 'Review the Plan', pid: 4242 } }, taken: [] }) })
  fake.fakes.process.hookEnv = async () => ({ CLAUDE_PID: '4242' })
  const stops: string[] = []
  fake.fakes.serve.stop = async (session) => (stops.push(session), true)
  const session = SessionId.parse('test-session')
  const at = new Date(await fake.claude.clock.now()).toISOString()
  let isDelivered = false
  fake.fakes.serve.delivered = async () => void (isDelivered = true)
  fake.fakes.serve.queued = async () => isDelivered ? [] : [{ id: MailId.parse(1), session, to: session, type: 'prompt', text: 'Review the Plan', via: [], asUser: false, context: { tasks: [] }, sentAt: at, state: 'held', stateAt: at, handedAt: at }]
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))
  await fake.settle()

  const asked = await served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'end', input: null }, caller: 'demo' })
  await fake.settle()
  const beforeTaken = [...stops]
  await router.dispatch('prompt.submit', { text: 'Review the Plan', origin: { kind: 'peer' }, wait: false } as never, async () => {
    await router.dispatch('turn.start', { text: 'Review the Plan', turnId: 'turn-1' }, async () => ({}) as never)
    write(userRow('Review the Plan'))
    await router.dispatch('turn.step', { turnId: 'turn-1' } as never, async () => ({}) as never)
    return { text: 'Review the Plan' }
  })
  await fake.settle()
  const duringTurn = [...stops]
  await router.dispatch('classic.Stop', { stop_hook_active: false, last_assistant_message: 'Accepted.' } as never, async () => ({}))
  await fake.settle()

  expect(asked).toEqual({ value: { ends: 'now' } })
  expect([beforeTaken, duringTurn, stops]).toEqual([[], [], ['test-session']])
})

test('an end waiting for a message the session never takes stops it 30 s after its turn ends, however long the turn ran and however often it is asked', async () => {
  const clock = manualClock()
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' }, { clock })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.clock.now = async () => clock.now()
  const stops: string[] = []
  fake.fakes.serve.stop = async (session) => (stops.push(session), true)
  const session = SessionId.parse('test-session')
  fake.fakes.serve.queued = async () => [{ id: MailId.parse(1), session, to: session, type: 'prompt', text: 'Review the Plan', state: 'held', via: [], asUser: false, context: { tasks: [] }, sentAt: new Date(clock.now()).toISOString() }]
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  const end = () => served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'end', input: null }, caller: 'demo' })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))
  await router.dispatch('turn.start', { text: 'Deploy', turnId: 'turn-1' }, async () => ({}) as never)

  await end()
  clock.pass(4 * 60_000)
  await router.dispatch('classic.Stop', { stop_hook_active: false, last_assistant_message: 'Deployed.' } as never, async () => ({}))
  await fake.settle()
  const atTurnEnd = stops.length
  clock.pass(20_000)
  await end()
  await fake.settle()
  const askedAgain = stops.length
  clock.pass(10_001)
  await fake.settle()

  expect([atTurnEnd, askedAgain]).toEqual([0, 0])
  expect([...new Set(stops)]).toEqual(['test-session'])
})

test('an end with a message asks cmod serve to stop the session with that message, which it prints in the terminal once the process ended', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  const stops: string[] = []
  fake.fakes.serve.stop = async (session, end) => (stops.push(`${session}: ${end.message}`), true)
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))

  const ended = await served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'end', input: { message: 'Moved to devbox' } }, caller: 'anyhost' })
  await fake.settle()

  expect(ended).toEqual({ value: { ends: 'now' } })
  expect(stops).toEqual(['test-session: Moved to devbox'])
})

test("end stops an idle session now and a busy one at its turn end, asking cmod serve to stop it from outside the session's processes, types no /exit for a session cmod serve did not stop and reports the failure, and answers which", async () => {
  const ended = async (isBackground: boolean) => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    fake.fakes.fs = fakeFiles({})
    const ran: string[][] = []
    const reported: string[] = []
    fake.fakes.process.spawn = (request) => (ran.push([...request.argv]), printed('[]'))
    fake.fakes.serve.stop = async (session) => (ran.push(['cmod serve stops', session]), isBackground)
    const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: (_id, message, error) => void reported.push(`${message}: ${String(error)}`), clear: () => {} })
    const end = () => served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'end', input: null }, caller: 'demo' })
    const done = async () => (await fake.settle(), [...ran.filter((argv) => argv[0] === 'cmod serve stops' || argv[1] === 'task'), ...fake.calls.filter((call) => call.call === 'command.run').map((call) => ['command.run', (call.args[0] as { readonly command: string }).command])])
    await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))

    const idle = await end()
    const afterIdle = await done()
    await router.dispatch('turn.start', { text: 'Deploy', turnId: 'turn-1' }, async () => ({}) as never)
    const busy = await end()
    const duringTurn = await done()
    await router.dispatch('classic.Stop', { stop_hook_active: false, last_assistant_message: 'Deployed.' } as never, async () => ({}))
    return { idle, afterIdle, busy, duringTurn, afterTurn: await done(), reported }
  }
  const stop = ['cmod serve stops', 'test-session']

  expect(await ended(true)).toEqual({ idle: { value: { ends: 'now' } }, afterIdle: [stop], busy: { value: { ends: 'afterTurn' } }, duringTurn: [stop], afterTurn: [stop, stop], reported: [] })
  const failure = 'Could not end session test-session: Error: cmod serve stopped no process of session test-session, so it still runs.'
  expect(await ended(false)).toEqual({ idle: { value: { ends: 'now' } }, afterIdle: [stop], busy: { value: { ends: 'afterTurn' } }, duringTurn: [stop], afterTurn: [stop, stop], reported: [failure, failure] })
})

function startsOnServe(fake: FakeClaude, id: string) {
  const asked: Record<string, unknown>[] = []
  Object.assign(fake.fakes.serve, memoryMail(), {
    session: (session: string) => (session === 'test-session' ? { id: SessionId.parse(session), title: '', project: '/work/app', cwd: '/work/app', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true } : undefined),
    start: async (task: Record<string, unknown>) => (asked.push(task), { id: SessionId.parse(id), title: String(task['title'] ?? ''), openedBy: '', openedAt: '2026-10-23T10:00:00.000Z', isBackground: true }),
  })
  return asked
}

test('the cmod plugin asks the before listeners of its session, starts a background task as its own through cmod serve, and closes it when cmod serve says the task ended', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  const asked = startsOnServe(fake, 'bg-1')
  const heard: unknown[] = []
  fake.fakes.cmod.call = async ({ method, input }) => {
    if (method === conversationMethods.before) return { title: 'Upgrade the dependencies', owner: { model: 'haiku', cwd: 'packages/api' }, isAsync: true }
    heard.push((input as { change: { type: string; task: { closedAt?: string } } }).change)
    return null
  }
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  const call = (method: string, input: unknown) => served.answer({ to: 'cmod', method, input, caller: 'demo' })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))
  await call(conversationMethods.watchBefore, { session: 'test-session', subscriptions: [{ event: 'taskStart' }] })
  await call(conversationMethods.subscribe, { session: 'test-session', subscriptions: [{ event: 'taskStart' }, { event: 'taskEnd' }] })
  const started = { id: 'bg-1', title: 'Upgrade the dependencies', model: 'haiku', openedBy: '', openedAt: '2026-10-23T10:00:00.000Z', isBackground: true }

  expect(await call(conversationMethods.act, { session: 'test-session', action: 'startBackgroundTask', input: { title: 'Upgrade', prompt: 'Upgrade every dependency.', isBackground: true } })).toEqual({ value: started })
  expect(asked).toEqual([{ as: { account: 'person+test-session' }, title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', model: 'haiku', cwd: '/plugins/cmod/packages/api', startedBy: 'test-session', parent: SessionId.parse('test-session') }])

  fake.serve.routing.changed({ session: SessionId.parse('test-session'), part: 'tasks' })
  await fake.settle()
  const whileRunning = [...heard]
  await (fake.fakes.serve as ReturnType<typeof memoryMail>).moveTask(SessionId.parse('bg-1'), () => ({ status: 'answered', key: 'k' }), '2026-10-23T10:05:00.000Z')
  fake.serve.routing.changed({ session: SessionId.parse('test-session'), part: 'tasks' })
  await fake.settle()

  expect(whileRunning).toEqual([{ type: 'taskStart', task: { ...started, context: 1 } }])
  expect(heard).toEqual([
    { type: 'taskStart', task: { ...started, context: 1 } },
    { type: 'taskEnd', task: { ...started, context: 1, closedAt: '2026-10-23T10:05:00.000Z', status: 'completed' } },
  ])
})

test("a session a mod starts asAgent with this session as its parent is no background job of this session, so a branch that never ran holds neither this session's release nor its jobs", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  startsOnServe(fake, 'branch-1')
  fake.fakes.serve.sessions = () => [{ id: SessionId.parse('test-session'), title: '', project: '/work/app', cwd: '/work/app', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, process: { pid: 5, startedAt: processStartedAt } }]
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  const call = async (method: string, input: unknown) => ((await served.answer({ to: 'cmod', method, input, caller: 'demo' })) as { readonly value: unknown }).value
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))

  await call(conversationMethods.start, { as: { account: 'person+test-session' }, parent: 'test-session', asAgent: true, title: 'Answer the mail', prompt: 'Answer it.' })
  const listed = ((await call(conversationMethods.sessions, {})) as readonly SessionData[]).find((row) => row.id === 'test-session')

  expect(listed?.process?.hasBackgroundWork).toBe(false)
  expect(listed?.process?.jobs).toEqual([])
})

test("a session list that names a parent reaches cmod serve with the parent, so it answers that session's children and not every row", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  const scopes: unknown[] = []
  fake.fakes.serve.sessions = (scope) => (scopes.push(scope), [])
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))
  await fake.settle()
  scopes.length = 0

  await served.answer({ to: 'cmod', method: conversationMethods.sessions, input: { parent: 'test-session', running: true }, caller: 'demo' })

  expect(scopes).toEqual([{ project: '/work/app', running: true, parent: 'test-session', everyProject: true }])
})

test('a clone starts through cmod serve as a fork of this session with the agent type it asks for and none of the owner a listener picks, and a fork spawns a subagent of the fork agent type', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  const asked = startsOnServe(fake, 'clone-1')
  const spawned: unknown[] = []
  fake.fakes.agent.spawn = async (args) => (spawned.push(args), { agentId: 'agent-3', model: 'opus' })
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  const act = (action: string, input: unknown) => served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action, input }, caller: 'demo' })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))

  expect(await act('clone', { title: 'Try SQL', prompt: 'Rebuild this on SQL.', agentType: 'Explore' })).toMatchObject({ value: { id: 'clone-1', forkedFrom: 'test-session', isBackground: true } })
  expect(await act('fork', { title: 'Write the tests', prompt: 'Write tests for it.', agentType: 'Explore' })).toMatchObject({ value: { id: 'agent-3', forkedFrom: 'test-session', model: 'opus' } })

  expect(asked).toMatchObject([{ title: 'Try SQL', prompt: 'Rebuild this on SQL.', agentType: 'Explore', parent: 'test-session', fork: { source: 'test-session' } }])
  expect(spawned).toEqual([{ prompt: 'Write tests for it.', description: 'Write the tests', subagentType: 'fork' }])
})

test('a fork of another session starts as a background task of this session, on a copy of the other session through cmod serve, so the session it copies gets none of its mail', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  const asked = startsOnServe(fake, 'fork-1')
  Object.assign(fake.fakes.serve, { session: (session: string) => (session === 'test-session' || session === 'worker' ? { id: SessionId.parse(session), title: '', project: '/work/app', cwd: '/work/app', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true } : undefined) })
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))

  expect(await served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'forkSession', input: { title: 'Try SQL', prompt: 'Rebuild this on SQL.', isBackground: true, at: 'm3', source: 'worker' } }, caller: 'cmod' })).toMatchObject({ value: { id: 'fork-1', forkedFrom: 'worker' } })

  expect(asked).toMatchObject([{ title: 'Try SQL', prompt: 'Rebuild this on SQL.', parent: 'test-session', fork: { source: 'worker', at: 'm3' } }])
  expect(asked[0]).not.toHaveProperty('at')
})

test('a lookup of one session asks cmod serve for that id and lists no session, because a list of every session on every device took seconds under load', async () => {
  let lists = 0
  const worker = { id: SessionId.parse('worker'), title: 'Worker', project: '/work/app', cwd: '/work/app', model: 'claude-opus-5-5', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true }
  const serve = fakeServe(() => ({ sessions: () => ((lists += 1), []), session: (id) => (id === 'worker' ? worker : undefined) }), { device: async () => testDevice })
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.http.fetch = serve.fetch
  fake.fakes.process.spawn = () => printed('[]')
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'mine', source: 'startup' } as never, async () => ({}))
  const ask = (session: string) => served.answer({ to: 'cmod', method: conversationMethods.session, input: { session }, caller: 'demo' })

  const found = await ask('worker')
  const missing = await ask('gone')

  expect(found).toEqual({ value: { ...worker, agent: expect.stringMatching(/^ag_[a-z2-7]{12}$/) } })
  expect(missing).toEqual({ deny: 'no session gone on any of your devices.' })
  expect(lists).toBe(0)
})

test("a lookup of a session this computer holds asks cmod serve once, for that session, and asks for no providers list, because each ask is a round trip a busy Claude Code answers in seconds", async () => {
  const worker = { id: SessionId.parse('worker'), title: 'Worker', project: '/work/app', cwd: '/work/app', model: 'claude-opus-5-5', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true }
  const serve = fakeServe(() => ({ session: (id) => (id === 'worker' ? worker : undefined) }), { device: async () => testDevice })
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  const bodies: string[] = []
  fake.fakes.fs = fakeFiles({})
  fake.fakes.http.fetch = async (url, init) => {
    bodies.push(String(init?.body ?? ''))
    return serve.fetch(url, init)
  }
  fake.fakes.process.spawn = () => printed('[]')
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'mine', source: 'startup' } as never, async () => ({}))
  await fake.settle()
  bodies.length = 0

  await served.answer({ to: 'cmod', method: conversationMethods.session, input: { session: 'worker' }, caller: 'demo' })

  expect(bodies.filter((body) => body.includes(providerActs.providers))).toEqual([])
})

test("every new session records at its first start whether it runs headless, from Claude Code's isInteractive alone, whatever the apps show it", async () => {
  const startedRow = async (isInteractive: boolean) => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    fake.fakes.fs = fakeFiles({})
    fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? null : []) }), { device: async () => testDevice }).fetch
    fake.fakes.process.spawn = () => printed('[]')
    fake.fakes.session.isInteractive = async () => isInteractive
    fake.fakes.session.surfaces = async () => []
    serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
    await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))
    await fake.settle()
    return fake.calls.filter((each) => each.call === 'session.append').map((each) => sessionMetadataOf(String((each.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text)))
  }

  expect(await startedRow(false)).toEqual([{ harness: claudeCodeHarness, isHeadless: true, metadata: {} }])
  expect(await startedRow(true)).toEqual([{ harness: claudeCodeHarness, isHeadless: false, metadata: {} }])
})

test('a new session records the metadata its start named, and leaves which session started it to cmod serve', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.settings.read = async () => ({ env: { CMOD_TASK: JSON.stringify({ session: 'starter', title: 'Upgrade', openedBy: '', openedAt: '2026-12-22T20:00:00.000Z', metadata: { probe: 1 } }) } })
  fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? null : []) }), { device: async () => testDevice }).fetch
  fake.fakes.process.spawn = () => printed('[]')
  serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })

  await router.dispatch('classic.SessionStart', { session_id: 'probe', source: 'startup' } as never, async () => ({}))
  await fake.settle()

  const rows = fake.calls.filter((each) => each.call === 'session.append').map((each) => sessionMetadataOf(String((each.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text)))
  expect(rows).toEqual([{ harness: claudeCodeHarness, isHeadless: false, metadata: { probe: 1 } }])
})

test("a session Claude Code forks from another records its own start, so it never lists with the copied session's parent, metadata, or headless run", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? null : []) }), { device: async () => testDevice }).fetch
  fake.fakes.process.spawn = () => printed('[]')
  fake.fakes.session.isInteractive = async () => false
  serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })

  await router.dispatch('classic.SessionStart', { session_id: 'forked-session', source: 'fork' } as never, async () => ({}))
  await fake.settle()

  const rows = fake.calls.filter((each) => each.call === 'session.append').map((each) => sessionMetadataOf(String((each.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text)))
  expect(rows).toEqual([{ harness: claudeCodeHarness, isHeadless: true, metadata: {} }])
})

test('a session resumed before its first process wrote down its metadata writes down the one its start named', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  startedAsTask({ recall: { history: 'starter' } })(fake)
  fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? null : []) }), { device: async () => testDevice }).fetch
  fake.fakes.process.spawn = () => printed('[]')
  serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })

  await router.dispatch('classic.SessionStart', { session_id: 'woken-session', source: 'resume' } as never, async () => ({}))
  await fake.settle()

  const rows = fake.calls.filter((each) => each.call === 'session.append').map((each) => sessionMetadataOf(String((each.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text)))
  expect(rows.map((row) => row?.metadata)).toEqual([{ recall: { history: 'starter' } }])
})

test('a relayed act names an action of @cmodjs/core 4.0.0 or 4.1.0, which this cmod knows, so it is never refused as unknown', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const actions = ['send', 'startTask', 'fork', 'clone', 'startBackgroundTask', 'callTool', 'usage', 'surfaces', 'abort']
  for (const [index, action] of actions.entries()) {
    const text = `<cmod-relay>${JSON.stringify({ kind: 'act', id: `other:${index}`, from: 'other', caller: 'demo', action, input: { name: 'Bash', input: {} } })}</cmod-relay>`
    await claudeCodeOf(tested).fire('session.receive', { origin: { kind: 'peer', plugin: 'cmod' }, text } as never, { text } as never)
  }
  await tested.settle()

  const answers = tested.calls.filter((call) => call.call === 'session.send').map((call) => JSON.parse(/<cmod-relay>(.*)<\/cmod-relay>/s.exec((call.args[0] as { text: string }).text)?.[1] ?? '{}') as { id: string; deny?: string })
  expect(answers.map(({ id }) => id).toSorted()).toEqual(actions.map((_action, index) => `other:${index}`))
  expect(answers.filter(({ deny }) => deny?.includes('which has no') === true)).toEqual([])
})

test("a tool another session runs in this one reaches the cmod plugin from inside the call, as the tool does in Claude's own turn", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  tested.fakes.tool.call = async () => ({ result: await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] } }, caller: 'probe' } as never) })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const text = `<cmod-relay>${JSON.stringify({ kind: 'act', id: 'other:1', from: 'other', caller: 'probe', action: 'callTool', input: { name: 'mcp__probe__find', input: {} } })}</cmod-relay>`
  await claudeCodeOf(tested).fire('session.receive', { origin: { kind: 'peer', plugin: 'cmod' }, text } as never, { text } as never)
  await tested.settle()

  const answers = tested.calls.filter((call) => call.call === 'session.send').map((call) => JSON.parse(/<cmod-relay>(.*)<\/cmod-relay>/s.exec((call.args[0] as { text: string }).text)?.[1] ?? '{}') as { value?: { output?: unknown } })
  expect(answers.map((answer) => answer.value?.output)).toEqual([{ value: { isHeld: false, stylers: [] } }])
})

test("the cmod plugin tells each mod of its session the color the index holds at the session's start, and each color /color picks", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const indexed = { id: SessionId.parse('test-session'), title: 'Fix the login bug', project: '/test/project', cwd: '/test/project', model: 'test-model', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, device: { id: testDevice.id, name: 'test-computer' } }
  let color = 'green'
  tested.fakes.serve.sessions = () => [{ ...indexed, color }]
  const told: unknown[] = []
  tested.fakes.cmod.call = async (call) => (told.push({ to: call.to, method: call.method, ...(call.input as object) }), null)
  const pick = (args: string) => claudeCodeOf(tested).fire('command.run', { command: 'color', args, origin: { kind: 'composer' } } as never, {} as never)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume' })
  await tested.settle()

  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] } }, caller: 'other' } as never)
  await tested.settle()
  await pick('Cyan')
  await tested.settle()
  await pick('grey')
  await tested.settle()
  color = 'purple'
  await pick('')
  await tested.settle()

  expect(told.filter((call) => (call as { method: string }).method === conversationMethods.sessionColor)).toEqual([
    { to: 'other', method: conversationMethods.sessionColor, session: 'test-session', color: 'green' },
    { to: 'other', method: conversationMethods.sessionColor, session: 'test-session', color: 'cyan' },
    { to: 'other', method: conversationMethods.sessionColor, session: 'test-session' },
    { to: 'other', method: conversationMethods.sessionColor, session: 'test-session', color: 'purple' },
  ])
})

test("a mod still installing misses the session's color with no warning, and hears it when its start tells its parts", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const indexed = { id: SessionId.parse('test-session'), title: 'Fix the login bug', project: '/test/project', cwd: '/test/project', model: 'test-model', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, color: 'green', device: { id: testDevice.id, name: 'test-computer' } }
  tested.fakes.serve.sessions = () => [indexed]
  let isInstalling = true
  const told: unknown[] = []
  tested.fakes.cmod.call = async (call) => {
    if (call.method !== conversationMethods.sessionColor) return null
    if (isInstalling) throw new Error("other is installing. Try again when it's ready.")
    told.push({ to: call.to, ...(call.input as object) })
    return null
  }
  const tellParts = () => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] } }, caller: 'other' } as never)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume' })
  await tested.settle()

  await tellParts()
  await tested.settle()
  isInstalling = false
  await tellParts()
  await tested.settle()

  expect(told).toEqual([{ to: 'other', session: 'test-session', color: 'green' }])
  expect(tested.shown.debug.filter((line) => line.includes("did not hear the session's color"))).toEqual([])
})

test("a mod on a core that has no method for the session's color or metadata misses them with no warning, as a JSON-RPC notification gets no error", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const indexed = { id: SessionId.parse('test-session'), title: 'Fix the login bug', project: '/test/project', cwd: '/test/project', model: 'test-model', harness: claudeCodeHarness, isHeadless: false, metadata: { board: { lane: 'review' } }, startedAt: '', lastAt: '', isRunning: true, color: 'green', device: { id: testDevice.id, name: 'test-computer' } }
  tested.fakes.serve.sessions = () => [indexed]
  const refused: string[] = []
  tested.fakes.cmod.call = async (call) => {
    if (call.method !== conversationMethods.sessionColor && call.method !== conversationMethods.sessionMetadata) return null
    refused.push(call.method)
    throw new Error(`older has no method ${call.method}.`)
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume' })
  await tested.settle()

  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] } }, caller: 'older' } as never)
  await tested.settle()

  expect(refused.toSorted()).toEqual([conversationMethods.sessionColor, conversationMethods.sessionMetadata])
  expect(tested.shown.debug.filter((line) => line.includes('did not hear the session'))).toEqual([])
})

const harnessInSession = (name: string) => (name === harnessSessionInterface ? [harnessMod] : [])

async function connected(serve: FakeServe, session: string, { project = '/work/app', configure = () => undefined, sessionCode = harnessInSession }: { readonly project?: string; readonly configure?: (fake: FakeClaude) => void; readonly sessionCode?: (name: string) => readonly string[] } = {}) {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.http.fetch = serve.fetch
  fake.fakes.process.spawn = () => printed('[]')
  configure(fake)
  const reported: string[] = []
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => project, report: (_id, message, error) => void reported.push(`${message}: ${messageOf(error)}`), clear: () => {}, random: () => 1, sessionCode })
  served.ready()
  await router.dispatch('classic.SessionStart', { session_id: session, source: 'startup' } as never, async () => ({}))
  await fake.settle()
  return { fake, router, served, reported }
}

const settled = async (...plugins: readonly { readonly fake: FakeClaude }[]) => {
  for (let round = 0; round < 3; round += 1) for (const { fake } of plugins) await fake.settle()
}

const typedPrompt = (text: string) => ({ uuid: `prompt-${text.replaceAll(' ', '-')}`, door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text }] } })

const retryDelays = new Set([1_000, 2_000, 4_000, 8_000, 16_000])

async function servedThroughRestarts(first: FakeServe = fakeServe(() => ({}), { device: async () => testDevice }), configure: (fake: FakeClaude) => void = () => undefined) {
  let serve: FakeServe | undefined = first
  const retries: (() => void)[] = []
  const deviceWaits: (() => void)[] = []
  const plugin = await connected(serve, 'here', {
    configure: (fake) => {
      configure(fake)
      fake.fakes.http.fetch = (url, init) => (serve === undefined ? Promise.reject(new Error('connect ECONNREFUSED serve.sock')) : serve.fetch(url, init))
      fake.fakes.clock.after = (ms, run) => {
        let isCancelled = false
        if (retryDelays.has(ms)) retries.push(run)
        else if (ms === deviceWaitMs) deviceWaits.push(() => isCancelled || run())
        else if (ms < 1000) void Promise.resolve().then(() => isCancelled || run())
        return { cancel: () => void (isCancelled = true) }
      }
    },
  })
  return {
    plugin,
    deviceWaits,
    async stop() {
      serve?.close()
      serve = undefined
      await settled(plugin)
    },
    start(next: FakeServe) {
      serve = next
    },
    async retry() {
      for (const run of retries.splice(0)) run()
      await settled(plugin)
    },
  }
}

const waitWarnings = (plugin: { readonly fake: FakeClaude }) => plugin.fake.shown.debug.filter((line) => line.startsWith('cmod: this session waits for cmod serve'))

test('a session resumed while cmod serve starts again reads its earlier turns from the cmod serve that comes back, and reports nothing', async () => {
  const served = await servedThroughRestarts()
  const read: string[] = []
  await served.stop()

  await served.plugin.router.dispatch('classic.SessionStart', { session_id: 'resumed', source: 'resume' } as never, async () => ({}))
  await served.retry()
  served.start(fakeServe(() => ({ read: async (session, part) => (read.push(`${session} ${part}`), part === 'goal' ? { text: '' } : part === 'state' ? null : []) }), { device: async () => testDevice }))
  await served.retry()

  expect(read).toContain('resumed state')
  expect(served.plugin.reported).toEqual([])
})

test('a session warns once that it waits for cmod serve however many connects fail while cmod serve is down, and once more for its next outage', async () => {
  const served = await servedThroughRestarts()

  await served.stop()
  for (let round = 0; round < 3; round += 1) await served.retry()
  served.start(fakeServe(() => ({}), { device: async () => testDevice }))
  await served.retry()
  await served.stop()
  for (let round = 0; round < 2; round += 1) await served.retry()

  expect(waitWarnings(served.plugin)).toHaveLength(2)
})

test("the cmod plugin tells a mod's cmod/Providers listener of its own session when a session-code provider there comes or goes, and no listener whose matcher names another interface", async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const heard: unknown[] = []
  const plugin = await connected(serve, 'here', { configure: (fake) => void (fake.fakes.cmod.call = async ({ to, method, input }) => (method === interfaceMethods.heard && heard.push({ to, input }), null)) })
  const listen = (id: string, matcher: object) => plugin.served.answer({ to: 'cmod', method: interfaceMethods.listen, input: { id, interface: 'cmod/Providers', kind: 'on', event: 'Change', mod: 'cmod', program: 'cmod', device: testDevice, matcher }, caller: 'modes' })
  await listen('cmod/Providers#1', { interface: 'rulebook/Rules' })
  await listen('cmod/Providers#2', { interface: 'demo/Echo' })

  plugin.served.tellProviders(['rulebook/Rules'])
  await settled(plugin)

  expect(heard).toEqual([{ to: 'modes', input: { id: 'cmod/Providers#1', payload: { interface: 'rulebook/Rules', device: { id: testDevice.id, name: testDevice.name } }, replyTo: expect.any(String) } }])
})

test("a mod's action on another running session reaches that session through cmod serve, and the session's answer resolves it", async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const here = await connected(serve, 'here')
  await connected(serve, 'other', { configure: (fake) => {
    fake.fakes.session.surfaces = async () => ['mobile']
    fake.fakes.command.list = async () => [{ name: 'deploy', description: 'Ship the app', source: 'user' }]
  } })

  expect(await here.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'other', action: 'surfaces', input: null }, caller: 'demo' })).toEqual({ value: ['mobile'] })
  expect(await here.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'other', action: 'commands', input: null }, caller: 'demo' })).toEqual({ value: [{ name: 'deploy', description: 'Ship the app', source: 'user' }] })
})

test("a mod's prompt to another running session reaches it as Claude Code's own message from this session, through session.send, and never as a prompt there", async () => {
  const running = (id: SessionId) => ({ id, title: id, project: '/work/app', cwd: '/work/app', model: 'claude-opus-5-5', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true })
  const serve = fakeServe(() => ({ session: (id) => running(id) }), { device: async () => testDevice })
  const sent: unknown[] = []
  const here = await connected(serve, 'here', { configure: (fake) => void (fake.fakes.session.send = async (args) => (sent.push(args), { isDelivered: true })) })
  const other = await connected(serve, 'other')

  await here.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'other', action: 'send', input: { type: 'prompt', text: 'Rerun the deploy', as: 'session' }, as: { account: 'person+here' } }, caller: 'demo' })
  await settled(here, other)

  expect(sent).toEqual([{ to: { sessionId: 'other' }, text: '<cmod-message id="1">\nRerun the deploy\n</cmod-message>' }])
  expect(other.fake.calls.filter((call) => call.call === 'prompt.submit')).toEqual([])
})

test("a prompt to a running session that Claude Code's session.send refuses reaches it through that session's own cmod plugin as one line, and cmod logs nothing, because Claude Code reaches only some running sessions", async () => {
  const running = (id: SessionId) => ({ id, title: id, project: '/work/app', cwd: '/work/app', model: 'claude-opus-5-5', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true })
  const serve = fakeServe(() => ({ session: (id) => running(id) }), { device: async () => testDevice })
  const here = await connected(serve, 'here', { configure: (fake) => void (fake.fakes.session.send = async () => Promise.reject(new Error('cmod: $.session.send: session other has ended'))) })
  const other = await connected(serve, 'other')

  await here.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'other', action: 'send', input: { type: 'prompt', text: 'Rerun the deploy', as: 'session' }, as: { account: 'person+here' } }, caller: 'demo' })
  await settled(here, other)

  expect(other.fake.calls.filter((call) => call.call === 'prompt.submit').map((call) => (call.args[0] as { text: string }).text)).toEqual(['Message 1 from here (here): Rerun the deploy'])
  expect(JSON.stringify(other.fake.calls.filter((call) => call.call === 'session.append'))).toContain('Rerun the deploy')
  expect([...here.reported, ...other.reported]).toEqual([])
})

test("a mod hears only the session it runs in: its listener on another session hears nothing, and a released mod's listener on every session hears its own", async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const told: string[] = []
  const listener = await connected(serve, 'listener', { configure: (fake) => void (fake.fakes.cmod.call = async ({ to, method, input }) => (method === conversationMethods.changed && told.push(`${to} ${(input as { session: string }).session}`), null)) })
  const here = await connected(serve, 'here')
  await listener.served.answer({ to: 'cmod', method: conversationMethods.subscribe, input: { session: 'here', subscriptions: [{ event: 'prompt' }] }, caller: 'demo' })
  await listener.served.answer({ to: 'cmod', method: conversationMethods.subscribe, input: { session: '*', subscriptions: [{ event: 'prompt' }] }, caller: 'every' })
  await settled(listener, here)

  for (const plugin of [here, listener]) await plugin.router.dispatch('session.append', typedPrompt('Ship it') as never, async () => typedPrompt('Ship it') as never)
  await settled(listener, here)

  expect(told).toEqual(['every listener'])
})

type SessionsProvider = ReturnType<typeof sessionsProvider>

const devboxProvider = () => sessionsProvider('devbox')

function sessionsProvider(name: string, { isBroken = false, stopsAtStart = false, isSilent = false, isGone = false } = {}) {
  const started: unknown[] = []
  const listened: unknown[] = []
  const held = new Map<unknown, Set<string>>()
  const read: string[] = []
  let isRunning = true
  const runs = `bg-${name}`
  const socket = `/store/${name}.sock`
  const notHere = (session: string) => new RpcError(rpcCodes.notHeld, `No session ${session} on ${name}.`)
  const upgrade = () => ({ id: runs, title: 'Upgrade the dependencies', project: '/work/app', cwd: '/work/app', model: 'opus', startedAt: '', lastAt: '', isRunning, device: { id: `${name}-id`, name } })
  const server = interfaceServer({
    onListen: (connection, { interface: name, args, matcher, id }) => {
      const ids = held.get(connection) ?? new Set<string>()
      held.set(connection, ids)
      if (name !== sessionsInterface || ids.has(id)) return
      ids.add(id)
      listened.push({ args, matcher })
    },
    implementations: {
      [sessionsInterface]: {
        sessions: () => {
          read.push('sessions')
          if (isGone) throw new RpcError(rpcCodes.closed, `${name} closed the connection.`)
          if (isBroken) throw new RpcError(rpcCodes.internal, `The conversation index on ${name} is locked.`)
          return isSilent ? new Promise<never>(() => undefined) : [upgrade()]
        },
        session: (session: string) => {
          read.push(`session ${session}`)
          if (isBroken) throw new RpcError(rpcCodes.internal, `The conversation index on ${name} is locked.`)
          if (session !== runs) throw notHere(session)
          return upgrade()
        },
        startTask: (session: string, task: { readonly title: string; readonly device?: string }) => {
          if (task.device !== name) throw notHere(session)
          started.push({ session, task })
          if (stopsAtStart) provider.end()
          return { id: runs, title: task.title, openedBy: '', openedAt: '2026-11-19T10:00:00.000Z', isBackground: true }
        },
        surfaces: (session: string) => {
          throw notHere(session)
        },
      },
    },
  })
  const routes = rpcRoutes({ handle: (connection) => server.handler(connection), onClose: (connection) => server.closed(connection), now: () => Date.now() })
  const provider = {
    socket,
    instance: { [`/store/instances/demo/${name}.json`]: JSON.stringify({ address: `unix:${socket}`, pid: 1, started: '', provides: [sessionsInterface] }) },
    route: (url: string, init: { readonly method?: string; readonly body?: unknown }) => routes.route({ method: init.method ?? 'GET', path: `${new URL(url).pathname}${new URL(url).search}`, headers: {}, signal: new AbortController().signal, text: async () => String(init.body) }),
    started,
    listened,
    read,
    listening: () => server.listeners(sessionsInterface, 'Change').map(({ args, matcher }) => ({ args, matcher })),
    end: () => {
      isRunning = false
      server.emit(sessionsInterface, 'Change', { session: runs, part: 'running' }, [runs])
    },
    endQuietly: () => void (isRunning = false),
    tell: (session: string, part: string) => server.emit(sessionsInterface, 'Change', { session, part }, [session]),
    serve: (here: readonly SessionData[] = [], computer: Partial<SessionComputer> = {}): FakeServe => servingProviders([provider], here, computer),
    close: () => routes.close(),
  }
  return provider
}

function servingProviders(providers: readonly Pick<SessionsProvider, 'socket' | 'instance' | 'route'>[], here: readonly SessionData[] = [], computer: Partial<SessionComputer> = {}, report?: (error: unknown) => void): FakeServe {
  const files = fakeFiles(Object.assign({}, ...providers.map((each) => each.instance)) as Record<string, string>)
  const fetch = async (url: string, init: { readonly method?: string; readonly body?: unknown; readonly socketPath?: string } = {}) => {
    const answered = await providers.find((each) => each.socket === init.socketPath)?.route(url, init)
    return { status: answered?.status ?? 404, ok: answered !== undefined && answered.status < 300, headers: {}, text: answered?.body ?? (answered?.json === undefined ? '' : JSON.stringify(answered.json)) }
  }
  return fakeServe(() => ({ sessions: () => [...here], ...computer }), { device: async () => testDevice, programs: { store: '/store', files: { list: (path) => files.list(path).catch(ifMissing([])), read: (path) => files.read(path).catch(ifMissing(undefined)) }, fetch, clock: retriesAtOnce }, ...(report === undefined ? {} : { report }) })
}

test("a task started on another device starts through the sessions provider that serves it, and its end there reaches the session that started it", async () => {
  const devbox = devboxProvider()
  const serve = devbox.serve()
  const told: unknown[] = []
  const opener = await connected(serve, 'test-session', {
    configure: (fake) => {
      fake.fakes.cmod.call = async ({ method, input }) => (method === conversationMethods.changed && told.push((input as { change: unknown }).change), null)
    },
  })
  const call = (method: string, input: unknown) => opener.served.answer({ to: 'cmod', method, input, caller: 'demo' })
  await call(conversationMethods.subscribe, { session: 'test-session', subscriptions: [{ event: 'taskEnd' }] })

  const answer = await call(conversationMethods.act, { session: 'test-session', action: 'startBackgroundTask', input: { title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', device: 'devbox' } })
  await settled(opener)
  const toldWhileRunning = [...told]
  devbox.end()
  await settled(opener)

  expect(toldWhileRunning).toEqual([])
  expect(answer).toMatchObject({ value: { id: 'bg-devbox', title: 'Upgrade the dependencies', isBackground: true } })
  expect(devbox.started).toEqual([{ session: 'test-session', task: { as: { account: 'person+test-session' }, title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', device: 'devbox', startedBy: 'test-session' } }])
  expect(told).toMatchObject([{ type: 'taskEnd', task: { id: 'bg-devbox', closedAt: expect.any(String) } }])
  devbox.close()
})

test("a session list with timeoutMs answers this machine's sessions and leaves out a provider that does not answer in time, naming it", async () => {
  const silent = sessionsProvider('devbox', { isSilent: true })
  const here = [{ id: 'here-session', project: '/work/app', cwd: '/work/app', model: 'opus', startedAt: '', lastAt: '', isRunning: true }] as unknown as readonly SessionData[]
  const opener = await connected(silent.serve(here), 'test-session')
  const call = (input: object) => opener.served.answer({ to: 'cmod', method: conversationMethods.sessions, input, caller: 'demo' })

  const answer = (await call({ timeoutMs: 50, isReported: true })) as { readonly value: { readonly sessions: readonly SessionData[]; readonly skipped: readonly unknown[] } }
  const plain = (await call({ timeoutMs: 50 })) as { readonly value: readonly SessionData[] }

  expect(answer.value.sessions.map((each) => String(each.id))).toContain('here-session')
  expect(answer.value.skipped).toEqual([{ device: 'test-computer', reason: 'timeout' }])
  expect(Array.isArray(plain.value)).toBe(true)
  silent.close()
})

test('a session list made while cmod serve starts again waits deviceWaitMs anew for a provider it asks the cmod serve that came back, and lists its sessions', async () => {
  const provided = async (sessions: () => Promise<unknown>) => {
    const serve = fakeServe(() => ({}), { device: async () => testDevice })
    const program = connectRpc({ call: addressCall(serve.fetch, 'unix:/store/serve.sock'), handle: async (method) => (method === `${sessionsInterface}.sessions` ? sessions() : null), clock: retriesAtOnce })
    await program.request(providerActs.provide, { interface: sessionsInterface, mod: 'demo', program: 'elsewhere' })
    return serve
  }
  let reached: () => void = () => undefined
  let answer: (sessions: unknown) => void = () => undefined
  const isAsked = new Promise<void>((resolve) => void (reached = resolve))
  const served = await servedThroughRestarts(await provided(() => new Promise(() => reached())))
  const asked = served.plugin.served.answer({ to: 'cmod', method: conversationMethods.sessions, input: { isReported: true }, caller: 'demo' })
  await isAsked

  await served.stop()
  served.start(await provided(() => new Promise((resolve) => void (answer = resolve))))
  await served.retry()
  served.deviceWaits[0]?.()
  answer([{ id: 'elsewhere-session', project: '/work/app', cwd: '/work/app', model: '', startedAt: '', lastAt: '', isRunning: true }])
  const listed = (await asked) as { readonly value: { readonly sessions: readonly SessionData[]; readonly skipped: readonly unknown[] } }

  expect([listed.value.sessions.map((each) => String(each.id)), listed.value.skipped]).toEqual([['elsewhere-session'], []])
})

test('a session list with no timeout given leaves out a provider that does not answer within deviceWaitMs, naming it', async () => {
  const silent = sessionsProvider('devbox', { isSilent: true })
  const timers: { readonly ms: number; readonly fire: () => void }[] = []
  const here = [{ id: 'here-session', project: '/work/app', cwd: '/work/app', model: 'opus', startedAt: '', lastAt: '', isRunning: true }] as unknown as readonly SessionData[]
  const opener = await connected(silent.serve(here), 'test-session', {
    configure: (fake) => {
      fake.fakes.clock.after = (ms, fire) => {
        if (ms === deviceWaitMs) timers.push({ ms, fire })
        if (ms === 0) void Promise.resolve().then(fire)
        return { cancel: () => undefined }
      }
    },
  })
  const asked = opener.served.answer({ to: 'cmod', method: conversationMethods.sessions, input: { isReported: true }, caller: 'demo' })
  while (timers.length === 0) await new Promise<void>((resolve) => setTimeout(resolve, 5))
  timers[0]?.fire()

  const answer = (await asked) as { readonly value: { readonly sessions: readonly SessionData[]; readonly skipped: readonly unknown[] } }

  expect(answer.value.sessions.map((each) => String(each.id))).toContain('here-session')
  expect(answer.value.skipped).toEqual([{ device: 'test-computer', reason: 'timeout' }])
  silent.close()
})

test('a session list skips an unreachable provider at once with no timeout given', async () => {
  const gone = sessionsProvider('devbox', { isGone: true })
  const opener = await connected(gone.serve(), 'test-session')

  await opener.served.answer({ to: 'cmod', method: conversationMethods.sessions, input: {}, caller: 'demo' })

  expect(gone.read.filter((each) => each === 'sessions')).toHaveLength(1)
  gone.close()
})

test('a messages or turns request that carries the reader reaches cmod serve with options.reader', async () => {
  const reads: { readonly part: string; readonly reader: unknown }[] = []
  const serve = fakeServe(() => ({ read: async (_session, part, options) => (reads.push({ part, reader: options['reader'] }), part === 'state' ? null : []) }), { device: async () => testDevice })
  const here = await connected(serve, 'here')
  reads.length = 0

  for (const method of [conversationMethods.messages, conversationMethods.turns]) await here.served.answer({ to: 'cmod', method, input: { session: 'other', reader: 'parent' }, caller: 'demo' })

  expect(reads).toEqual([{ part: 'messages', reader: 'parent' }, { part: 'turns', reader: 'parent' }])
})

test("a session tells cmod serve the id of a peer's message once its row is in the conversation, and again when cmod serve asks about it", async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const took: unknown[] = []
  const spy: FakeServe['fetch'] = (url, init) => {
    const sent = init?.body === undefined ? [] : ([JSON.parse(String(init.body))] as unknown[]).flat() as { readonly method?: string; readonly params?: unknown }[]
    for (const { method, params } of sent) if (method === '$/took') took.push(params)
    return serve.fetch(url, init)
  }
  const here = await connected({ ...serve, fetch: spy }, 'here')
  const write = transcriptOf(here.fake.fakes)
  const text = '<cross-session-message from="uds:/tmp/cc-socks/1.sock">\n<cmod-message id="7">\nRerun the deploy\n</cmod-message>\n</cross-session-message>'
  const step = () => here.router.dispatch('turn.step', { turnId: 'turn-1', index: 0 }, async () => undefined)

  const stamped = new Date((await here.fake.claude.clock.now()) - 10).toISOString()
  await here.router.dispatch('prompt.submit', { origin: { kind: 'peer' }, text, wait: false } as never, async () => ({ text }))
  await step()
  await settled(here)
  const held = [...took]
  write({ ...userRow(text), timestamp: stamped })
  await step()
  await settled(here)
  await here.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: await here.fake.claude.session.id(), action: 'askMail', input: { mail: { ...arrivedMail, id: 7 }, send: { type: 'prompt', text } } }, caller: 'cmod' })
  await settled(here)

  expect({ held, took }).toEqual({ held: [], took: [{ session: 'here', ids: [7] }, { session: 'here', ids: [7] }] })
})

async function inTurnWith(id: number) {
  const { tested, write, act, submitted } = await sessionHolding()
  const text = tagged(id, 'Rerun the deploy')
  await claudeCodeOf(tested).fire('turn.start', { text: 'Run the suite', turnId: 'turn-1' } as never, { turnId: 'turn-1' } as never)
  await act('askMail', { mail: { ...arrivedMail, id }, send: { type: 'prompt', text } })
  await tested.settle()
  const ran = await claudeCodeOf(tested).fire('tool.call', { tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_1' } as never, {} as never)
  await tested.settle()
  const answered = async () => act('askHeld', { mails: [{ id, text }] })
  return { tested, write, text, submitted, answered, context: (ran as { readonly context?: readonly string[] }).context }
}

test('a message handed into a turn is taken by the row the conversation gets, and not when its text is handed over', async () => {
  const { tested, write, text, answered, context } = await inTurnWith(7)
  const handed = await answered()
  const uuid = write({ type: 'attachment', attachment: { type: 'hook_additional_context', content: [text] } })
  const appended = { uuid, door: 'hook-context', origin: { kind: 'hook' }, message: { type: 'attachment', name: 'hook_additional_context', content: [text] } }

  await claudeCodeOf(tested).fire('session.append', appended as never, appended as never)
  await tested.settle()
  tested.fakes.fs.stat = async () => ({ kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false })

  expect({ context, handed, after: await answered() }).toEqual({ context: [text], handed: { value: { 7: 'held' } }, after: { value: { 7: 'taken' } } })
})

test('a message that arrives as a turn stops enters after the one that waited for that turn', async () => {
  const { tested, act, submitted } = await sessionHolding()
  const send = (id: number, text: string) => act('askMail', { mail: { ...arrivedMail, id }, send: { type: 'prompt', text: tagged(id, text) } })
  await claudeCodeOf(tested).fire('turn.start', { text: 'Run the suite', turnId: 'turn-1' } as never, { turnId: 'turn-1' } as never)
  await send(7, 'Rerun the deploy')
  await tested.settle()

  await claudeCodeOf(tested).fire('classic.Stop', {} as never, {} as never)
  await send(8, 'Then the tests')
  await tested.settle()
  await claudeCodeOf(tested).fire('turn.complete', { turnId: 'turn-1', reason: 'answer' } as never, {} as never)
  await tested.settle()

  expect(submitted()).toEqual(['Message 7 from builder (other-se): Rerun the deploy', 'Message 8 from builder (other-se): Then the tests'])
})

test('a message handed into a turn that ends with no row for it enters as a prompt', async () => {
  const { tested, submitted } = await inTurnWith(7)
  const before = submitted()

  await claudeCodeOf(tested).fire('turn.complete', { turnId: 'turn-1', reason: 'aborted', isAborted: true } as never, {} as never)
  await tested.settle()

  expect({ before, after: submitted() }).toEqual({ before: [], after: ['Message 7 from builder (other-se): Rerun the deploy'] })
})

test("a session tells cmod serve its model answers, naming each message the request does not hold yet, and nothing for a subagent's request", async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const answering: unknown[] = []
  const spy: FakeServe['fetch'] = (url, init) => {
    const sent = init?.body === undefined ? [] : ([JSON.parse(String(init.body))] as unknown[]).flat() as { readonly method?: string; readonly params?: unknown }[]
    for (const { method, params } of sent) if (method === '$/answering') answering.push(params)
    return serve.fetch(url, init)
  }
  const here = await connected({ ...serve, fetch: spy }, 'here')
  const step = (index: number, agentId?: string) => here.router.dispatch('turn.step', { turnId: 'turn-1', index, ...(agentId === undefined ? {} : { agentId }) }, async () => undefined)
  await here.router.dispatch('turn.start', { text: 'Run the suite', turnId: 'turn-1' }, async () => ({ turnId: 'turn-1' }))

  await here.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'here', action: 'send', input: { type: 'prompt', text: 'Rerun the deploy' }, as: { account: 'person+here' } }, caller: 'demo' })
  await settled(here)
  await step(0)
  await step(1, 'agent-1')
  await here.router.dispatch('tool.call', { tool: 'Bash', input: { command: 'ls' }, tool_use_id: 'toolu_1' }, async () => ({}) as never)
  await step(2)
  await settled(here)

  expect(answering).toEqual([{ session: 'here', unsent: ['<cmod-message id="1">\nRerun the deploy\n</cmod-message>'] }, { session: 'here', unsent: [] }])
})

test("a session tells cmod serve the permission mode of a main-agent classic hook input, once for each change, and none of a subagent's", async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const statuses: unknown[] = []
  const spy: FakeServe['fetch'] = (url, init) => {
    const sent = init?.body === undefined ? [] : ([JSON.parse(String(init.body))] as unknown[]).flat() as { readonly method?: string; readonly params?: { readonly permissionMode?: string } }[]
    for (const { method, params } of sent) if (method === '$/status') statuses.push(params?.permissionMode)
    return serve.fetch(url, init)
  }
  const here = await connected({ ...serve, fetch: spy }, 'here')
  const prompt = (input: object) => here.router.dispatch('classic.UserPromptSubmit', { session_id: 'here', prompt: 'Go', ...input } as never, async () => ({}))
  statuses.length = 0

  await prompt({ permission_mode: 'acceptEdits' })
  await settled(here)
  await prompt({ permission_mode: 'acceptEdits' })
  await settled(here)
  await prompt({ permission_mode: 'bypassPermissions', agent_id: 'agent-1' })
  await settled(here)

  expect(statuses).toEqual(['acceptEdits'])
  expect(here.reported).toEqual([])
})

test("a session tells cmod serve its status at each main-agent tool call that opens and returns, and cmod serve tells no status Change for a status that did not change", async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const here = await connected(serve, 'here')
  const changes: unknown[] = []
  const emit = serve.routing.interfaces.emit.bind(serve.routing.interfaces)
  serve.routing.interfaces.emit = (name, event, payload, args) => {
    if (name === sessionsInterface && (payload as { part?: unknown }).part === 'status') changes.push(payload)
    emit(name, event, payload, args)
  }
  const returns: ((answer: never) => void)[] = []
  const call = (id: string, command: string) => here.router.dispatch('tool.call', { tool: 'Bash', tool_use_id: id, command }, () => new Promise((resolve) => void returns.push(resolve)))

  await here.router.dispatch('turn.start', { text: 'Run the tests', turnId: 'turn-1' }, async () => ({}) as never)
  await settled(here)
  const first = call('toolu_1', 'bun test')
  await settled(here)
  const second = call('toolu_2', 'bun run check')
  await settled(here)
  returns[0]?.({} as never)
  await first
  await settled(here)
  returns[1]?.({} as never)
  await second
  await settled(here)

  expect(changes).toEqual(Array.from({ length: 4 }, () => ({ session: 'here', part: 'status', sequence: expect.any(String) })))
  expect(here.reported).toEqual([])
})

test("a mod's read through the cmod plugin answers even when the render that asked for it was superseded, because the connection to cmod serve belongs to no hook, as VS Code's remote connection belongs to its window", async () => {
  const here = await connected(fakeServe(() => ({}), { device: async () => testDevice }), 'here')
  const superseded = new AbortController()
  superseded.abort()

  const listed = await inDispatch({ event: 'ui.render', signal: superseded.signal }, () => here.served.answer({ to: 'cmod', method: conversationMethods.sessions, input: {}, caller: 'rulebook' }))
  await settled(here)

  expect({ isListed: Array.isArray((listed as { readonly value?: unknown }).value), reported: here.reported }).toEqual({ isListed: true, reported: [] })
})

test("a mod's metadata change on a running session tells a metadata Change, so another session reads it without polling", async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const here = await connected(serve, 'here')
  const changes: unknown[] = []
  const emit = serve.routing.interfaces.emit.bind(serve.routing.interfaces)
  serve.routing.interfaces.emit = (name, event, payload, args) => {
    if (name === sessionsInterface && (payload as { part?: unknown }).part === 'metadata') changes.push(payload)
    emit(name, event, payload, args)
  }

  await serve.routing.call(SessionId.parse('here'), 'update', { metadata: { stage: 'review' } }, { caller: 'inbox' })
  await settled(here)

  expect(changes).toEqual([{ session: 'here', part: 'metadata', sequence: expect.any(String) }])
  expect(here.reported).toEqual([])
})

test("a main-agent tool call sends the session's own cmod plugin no $/on, because it hears only the tasks and goal Changes of its session", async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const polled: string[] = []
  const here = await connected(serve, 'here', {
    configure: (fake) =>
      void (fake.fakes.http.fetch = async (url, init) => {
        const answer = await serve.fetch(url, init)
        polled.push(answer.text)
        return answer
      }),
  })
  await here.router.dispatch('turn.start', { text: 'Run the tests', turnId: 'turn-1' }, async () => ({}) as never)
  await settled(here)
  const before = polled.length

  await here.router.dispatch('tool.call', { tool: 'Bash', tool_use_id: 'toolu_1', command: 'bun test' }, async () => ({}) as never)
  await settled(here)

  expect(polled.slice(before).filter((text) => text.includes(`"${onMethod}"`))).toEqual([])
  expect(here.reported).toEqual([])
})

const taskEnds = (told: unknown[]) => (fake: FakeClaude) => void (fake.fakes.cmod.call = async ({ method, input }) => (method === conversationMethods.changed && told.push((input as { change: unknown }).change), null))

const devboxTask = { title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', device: 'devbox' }

const runningTask = { args: ['bg-devbox'], matcher: { part: ['running', 'status', 'tasks', 'mail'] } }

test('a session with no background task on another device listens to no Change there, so a change there reaches no listener of it and reads nothing', async () => {
  const devbox = devboxProvider()
  const opener = await connected(devbox.serve(), 'test-session')
  await opener.served.answer({ to: 'cmod', method: conversationMethods.sessions, input: { everyProject: true }, caller: 'demo' })
  await settled(opener)
  const readByTheList = [...devbox.read]

  devbox.tell('bg-devbox', 'running')
  devbox.tell('bg-devbox', 'status')
  await settled(opener)

  expect(devbox.listened).toEqual([])
  expect(devbox.listening()).toEqual([])
  expect(devbox.read).toEqual(readByTheList)
  expect(opener.reported).toEqual([])
  devbox.close()
})

test('a session that starts a background task on the devbox listens there for that task once, and on no other sessions provider, closes the task when its session stops running, and then holds no listener there', async () => {
  const devbox = devboxProvider()
  const pi = sessionsProvider('pi')
  const told: unknown[] = []
  const opener = await connected(servingProviders([pi, devbox]), 'test-session', { configure: taskEnds(told) })
  const call = (method: string, input: unknown) => opener.served.answer({ to: 'cmod', method, input, caller: 'demo' })
  await call(conversationMethods.subscribe, { session: 'test-session', subscriptions: [{ event: 'taskEnd' }] })

  await call(conversationMethods.act, { session: 'test-session', action: 'startBackgroundTask', input: devboxTask })
  await settled(opener)
  const whileRunning = devbox.listening()
  devbox.end()
  await settled(opener)

  expect(whileRunning).toEqual([runningTask])
  expect(devbox.listened).toEqual([runningTask])
  expect(told).toMatchObject([{ type: 'taskEnd', task: { id: 'bg-devbox', closedAt: expect.any(String) } }])
  expect(devbox.listening()).toEqual([])
  expect(devbox.read).toEqual(['session bg-devbox', 'session bg-devbox'])
  expect(pi.read).toEqual([])
  expect(pi.listened).toEqual([])
  expect(opener.reported).toEqual([])
  devbox.close()
  pi.close()
})

test("a fork of a session onto the devbox sends the devbox the fork's source and message, so the devbox starts a fresh session on the conversation's text, and the task names the source", async () => {
  const devbox = devboxProvider()
  const opener = await connected(devbox.serve([{ id: SessionId.parse('test-session'), title: 'Release', project: '/work/app', cwd: '/work/app', model: 'opus', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, device: { id: testDevice.id, name: testDevice.name } }]), 'test-session')
  const call = (method: string, input: unknown) => opener.served.answer({ to: 'cmod', method, input, caller: 'demo' })

  const answer = await call(conversationMethods.act, { session: 'test-session', action: 'fork', input: { ...devboxTask, isBackground: true, at: 'm3' } })
  await settled(opener)

  expect(answer).toMatchObject({ value: { id: 'bg-devbox', forkedFrom: 'test-session' } })
  expect(devbox.started).toMatchObject([{ session: 'test-session', task: { title: 'Upgrade the dependencies', device: 'devbox', fork: { source: 'test-session', at: 'm3' } } }])
  expect(opener.reported).toEqual([])
  devbox.close()
})

test('a background task whose devbox session stops running between the start and the watch closes in the session that started it, with no reconnect', async () => {
  const devbox = sessionsProvider('devbox', { stopsAtStart: true })
  const told: unknown[] = []
  const opener = await connected(devbox.serve(), 'test-session', { configure: taskEnds(told) })
  const call = (method: string, input: unknown) => opener.served.answer({ to: 'cmod', method, input, caller: 'demo' })
  await call(conversationMethods.subscribe, { session: 'test-session', subscriptions: [{ event: 'taskEnd' }] })

  await call(conversationMethods.act, { session: 'test-session', action: 'startBackgroundTask', input: devboxTask })
  await settled(opener)

  expect(told).toMatchObject([{ type: 'taskEnd', task: { id: 'bg-devbox', closedAt: expect.any(String) } }])
  expect(devbox.listening()).toEqual([])
  expect(opener.reported).toEqual([])
  devbox.close()
})

test('a background task started on this computer gets no listener on the devbox and no read there, even after the cmod plugin reconnects to cmod serve', async () => {
  const devbox = devboxProvider()
  const local = { id: SessionId.parse('bg-local'), title: 'Upgrade the dependencies', openedBy: '', openedAt: '2026-11-19T10:00:00.000Z', isBackground: true as const }
  const indexed: SessionData = { id: local.id, title: local.title, project: '/work/app', cwd: '/work/app', model: 'opus', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: local.openedAt, lastAt: local.openedAt, isRunning: true, device: { id: testDevice.id, name: testDevice.name } }
  const mail = { ...memoryMail(), start: async () => local }
  const served = await servedThroughRestarts(devbox.serve([indexed], mail))
  const answer = await served.plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'here', action: 'startBackgroundTask', input: { title: local.title, prompt: 'Upgrade every dependency.' }, as: { account: 'person+here' } }, caller: 'demo' })
  await settled(served.plugin)

  await served.stop()
  served.start(devbox.serve([indexed], mail))
  await served.retry()
  await settled(served.plugin)

  expect(answer).toMatchObject({ value: { id: 'bg-local' } })
  expect(devbox.read).not.toContain('session bg-local')
  expect(devbox.listened).toEqual([])
  expect(served.plugin.reported).toEqual([])
  devbox.close()
})

test('a cmod serve that starts again with a devbox task open listens for that task again, and closes a task whose session ended while it was down', async () => {
  const devbox = devboxProvider()
  const mail = memoryMail()
  const told: unknown[] = []
  const served = await servedThroughRestarts(devbox.serve([], mail), taskEnds(told))
  const call = (method: string, input: unknown) => served.plugin.served.answer({ to: 'cmod', method, input, caller: 'demo' })
  await call(conversationMethods.subscribe, { session: 'here', subscriptions: [{ event: 'taskEnd' }] })
  await call(conversationMethods.act, { session: 'here', action: 'startBackgroundTask', input: devboxTask, as: { account: 'person+here' } })
  await settled(served.plugin)

  await served.stop()
  served.start(devbox.serve([], mail))
  await served.retry()
  await settled(served.plugin)
  const listenedAgain = [...devbox.listened]
  const toldWhileOpen = [...told]
  await served.stop()
  devbox.endQuietly()
  served.start(devbox.serve([], mail))
  await served.retry()
  await settled(served.plugin)

  expect(listenedAgain).toEqual([runningTask, runningTask])
  expect(toldWhileOpen).toEqual([])
  expect(told).toMatchObject([{ type: 'taskEnd', task: { id: 'bg-devbox', closedAt: expect.any(String) } }])
  expect(served.plugin.reported).toEqual([])
  devbox.close()
})

test('a cmod serve that starts again finds its open background task on the devbox past a sessions provider that fails, watches it there, and closes it when its session stops running', async () => {
  const atlas = sessionsProvider('atlas', { isBroken: true })
  const devbox = devboxProvider()
  const mail = memoryMail()
  const reported: string[] = []
  const told: unknown[] = []
  const served = await servedThroughRestarts(servingProviders([atlas, devbox], [], mail, (error) => void reported.push(messageOf(error))), taskEnds(told))
  const call = (method: string, input: unknown) => served.plugin.served.answer({ to: 'cmod', method, input, caller: 'demo' })
  await call(conversationMethods.subscribe, { session: 'here', subscriptions: [{ event: 'taskEnd' }] })
  await call(conversationMethods.act, { session: 'here', action: 'startBackgroundTask', input: devboxTask, as: { account: 'person+here' } })
  await served.stop()

  served.start(servingProviders([atlas, devbox], [], mail, (error) => void reported.push(messageOf(error))))
  await served.retry()
  await settled(served.plugin)
  const whileRunning = devbox.listening()
  devbox.end()
  await settled(served.plugin)

  expect(atlas.read).toContain('sessions')
  expect(whileRunning).toEqual([runningTask])
  expect(told).toMatchObject([{ type: 'taskEnd', task: { id: 'bg-devbox', closedAt: expect.any(String) } }])
  expect(devbox.listening()).toEqual([])
  expect(reported).toEqual(['cmod could not ask test-computer whether it runs task bg-devbox: The conversation index on atlas is locked.'])
  atlas.close()
  devbox.close()
})

test('a background task that @cmodjs/core 7.0.0 sends for machine devbox starts on the device devbox', async () => {
  const devbox = devboxProvider()
  const opener = await connected(devbox.serve(), 'test-session')

  const answer = await opener.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'startBackgroundTask', input: { title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', machine: 'devbox' } }, caller: 'demo' })

  expect(answer).toMatchObject({ value: { id: 'bg-devbox', title: 'Upgrade the dependencies', isBackground: true } })
  expect(devbox.started).toEqual([{ session: 'test-session', task: { as: { account: 'person+test-session' }, title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', device: 'devbox', startedBy: 'test-session' } }])
  devbox.close()
})

test("a call on a session no sessions provider holds rejects with the last provider's not-held message, and a device no provider serves starts no task", async () => {
  const devbox = devboxProvider()
  const opener = await connected(devbox.serve(), 'test-session')
  const act = (session: string, action: string, input: unknown) => opener.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session, action, input }, caller: 'demo' })

  expect(await act('nowhere', 'surfaces', null)).toEqual({ deny: 'No session nowhere on devbox.' })
  expect(await act('test-session', 'startBackgroundTask', { title: 'Upgrade', prompt: 'Upgrade.', device: 'pi' })).toEqual({ deny: 'No cmod serve on pi starts sessions, so the session did not start. Leave device out to start it on test-computer.' })
  devbox.close()
})

type UiPart = { readonly mod: string; readonly id: string }

type UiOnServe = {
  views(session: string): Promise<unknown>
  pages(session: string): Promise<unknown>
  draw(session: string, part: UiPart, at: { readonly columns: number; readonly surface: string; readonly area?: string }): Promise<unknown>
  press(session: string, handler: number, input: { readonly surface: string; readonly key?: string }): Promise<unknown>
  open(session: string, part: UiPart): Promise<unknown>
  onChange(listener: (change: unknown) => void): Subscription
  markdown(session: string, text: string, at: { readonly columns: number; readonly surface: string; readonly key: string }): Promise<unknown>
  onRedraw(listener: (redraw: unknown) => void): Subscription
  onOpen(listener: (opened: unknown) => void): Subscription
  onClose(listener: (closed: unknown) => void): Subscription
}

const startedAs = (name: string) => async () => ({ name, root: `/plugins/${name}`, version: coreVersion, store: '/test/home/.local/share/cmod', isInstalled: true, shouldRecord: false, steps: {} })

async function uiOnServe<State extends object>(definition: ModDefinition<State>, cmodDefinition: ModDefinition<object> = defineMod({ name: 'cmod', setup() {} }), boardMethods?: Record<string, (...args: never[]) => unknown>) {
  const cmod = fakeClaude({ name: 'cmod', root: '/plugins/cmod' }, boardMethods === undefined ? {} : { board: boardMethods })
  const demo = fakeClaude({ name: definition.name, root: `/plugins/${definition.name}` })
  Object.assign(cmod.fakes.fs, fakeFiles({}))
  const plugin = createLifecycle(cmodDefinition, undefined, {}, true, serveCmodPlugin)
  const mod = createLifecycle(definition)
  const askedBy =
    (caller: string, lifecycle: Pick<Lifecycle<object>, 'route'>) =>
    async ({ to, method, input }: { readonly to: string; readonly method: string; readonly input: unknown }) =>
      calledAnswer(caller, await lifecycle.route('cmod.call', { to, method, input, caller }, async () => ({ deny: notInstalled(to) })))
  cmod.fakes.cmod.call = (call) => askedBy('cmod', call.to === definition.name ? mod : plugin)(call)
  demo.fakes.cmod.call = askedBy(definition.name, plugin)
  await plugin.start(cmod.claude, startedAs('cmod'))
  await plugin.route('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))
  await mod.start(demo.claude, startedAs(definition.name))
  const settle = () => settled({ fake: cmod }, { fake: demo })
  await settle()
  const listeners = interfaceListeners({
    report: (error) => {
      throw error
    },
  })
  const client = connectRpc({
    call: addressCall((url, init) => cmod.serve.fetch(url, init), 'unix:/test/home/.local/share/cmod/serve.sock'),
    handle: async (method, params, signal) => (await listeners.handler(method, params, signal))?.result ?? null,
    onConnect: (connected) => listeners.replay(connected),
    clock: retriesAtOnce,
  })
  const call =
    (method: string) =>
    (...args: unknown[]) =>
      client.request(methodName(uiInterface, method), args)
  const on = (event: string) => (listener: (payload: unknown) => void) => listeners.listen(client, listeningOf(uiInterface, 'on', event, [], undefined), listener)
  const ui: UiOnServe = { views: call('views'), pages: call('pages'), draw: call('draw'), markdown: call('markdown'), press: call('press'), open: call('open'), onChange: on('Change'), onRedraw: on('Redraw'), onOpen: on('Open'), onClose: on('Close') }
  return { ui, plugin, mod, demo, settle, close: () => client.close() }
}

const handlerOf = (data: unknown): number => {
  const found = JSON.stringify(data).match(/"\$cmodHandler":(\d+)/)
  if (found === null) throw new Error(`no handler in ${JSON.stringify(data)}`)
  return Number(found[1])
}

const runsAndLog = (pressed: unknown[]) =>
  defineMod({
    name: 'demo',
    state: { session: { runs: 7 } },
    setup(mod) {
      mod.views.add({ id: 'runs', title: 'Runs', render: (current) => Button({ key: 'rerun', label: `Run again after run ${current.state.session.runs}`, onPress: (press) => void pressed.push(press) }) })
      mod.pages.add({ id: 'log', title: 'Log', render: (current, { columns, surface }) => Text({ children: `run ${current.state.session.runs} at ${columns} columns in the ${surface}` }) })
    },
  })

test("cmod/UI on cmod serve lists a mod's views and pages, and draws a page with the columns and surface its renderer gives", async () => {
  const { ui, close } = await uiOnServe(runsAndLog([]))

  expect(await ui.views('test-session')).toEqual([{ mod: 'demo', id: 'runs', title: 'Runs' }])
  expect(await ui.pages('test-session')).toEqual([{ mod: 'demo', id: 'log', title: 'Log' }])
  expect(await ui.draw('test-session', { mod: 'demo', id: 'log' }, { columns: 72, surface: 'browser' })).toEqual({ $cmodElement: 'Text', props: { children: 'run 7 at 72 columns in the browser' } })
  await close()
})

test("an app's draw of a part, and of a reply's markdown, comes back with the session's markdown styles applied, as the terminal draws them", async () => {
  const styling = defineMod({ name: 'cmod', setup(mod) { mod.styles.add({ kind: Heading, render: (_mod, { text }) => Text({ bold: true, children: text.toUpperCase() }) }) } })
  const notes = defineMod({ name: 'demo', setup(mod) { mod.pages.add({ id: 'notes', title: 'Notes', render: () => Box({ children: [Markdown({ text: '# ship it' })] }) }) } })
  const { ui, close } = await uiOnServe(notes, styling)

  const page = await ui.draw('test-session', { mod: 'demo', id: 'notes' }, { columns: 40, surface: 'browser' })
  const reply = await ui.markdown('test-session', '# ship it', { columns: 40, surface: 'browser', key: 'reply-1' })

  expect(JSON.stringify(page)).toContain('{"$cmodElement":"Text","props":{"bold":true,"children":"SHIP IT"}}')
  expect(JSON.stringify(reply)).toContain('{"$cmodElement":"Text","props":{"bold":true,"children":"SHIP IT"}}')
  expect(JSON.stringify([page, reply])).not.toContain('"Markdown"')
  await close()
})

test('cmod/UI draws a widget for the area its renderer shows it in, the Dashboard when it names none, and refuses an area the widget does not list', async () => {
  const { ui, close } = await uiOnServe(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.widgets.add({ id: 'branch', title: 'Branch', areas: [BelowPrompt, Dashboard], render: (_mod, { area, columns }) => Text({ children: `main in ${area} at ${columns} columns` }) })
      },
    }),
  )

  expect(await ui.draw('test-session', { mod: 'demo', id: 'branch' }, { columns: 30, surface: 'herdr', area: BelowPrompt })).toEqual({ $cmodElement: 'Text', props: { children: 'main in belowPrompt at 30 columns' } })
  expect(await ui.draw('test-session', { mod: 'demo', id: 'branch' }, { columns: 30, surface: 'herdr' })).toEqual({ $cmodElement: 'Text', props: { children: 'main in dashboard at 30 columns' } })
  await expect(ui.draw('test-session', { mod: 'demo', id: 'branch' }, { columns: 30, surface: 'herdr', area: Working })).rejects.toThrow('The Branch widget of demo draws in belowPrompt and dashboard, not working.')
  await close()
})

test('cmod/UI draws a widget for the surface its renderer gives, and draws it again for another surface', async () => {
  const { ui, close } = await uiOnServe(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.widgets.add({ id: 'branch', title: 'Branch', areas: [BelowPrompt], render: (_mod, { surface }) => Text({ children: `main in the ${surface}` }) })
      },
    }),
  )

  expect(await ui.draw('test-session', { mod: 'demo', id: 'branch' }, { columns: 30, surface: 'browser' })).toEqual({ $cmodElement: 'Text', props: { children: 'main in the browser' } })
  expect(await ui.draw('test-session', { mod: 'demo', id: 'branch' }, { columns: 30, surface: 'terminal' })).toEqual({ $cmodElement: 'Text', props: { children: 'main in the terminal' } })
  await close()
})

test('a press on a widget through cmod/UI names the component of the area it drew for', async () => {
  const pressed: unknown[] = []
  const { ui, settle, close } = await uiOnServe(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.widgets.add({ id: 'branch', title: 'Branch', areas: [BelowPrompt, Dashboard], render: () => Button({ key: 'switch', label: 'Switch', onPress: (press) => void pressed.push(press.component) }) })
      },
    }),
  )

  await ui.press('test-session', handlerOf(await ui.draw('test-session', { mod: 'demo', id: 'branch' }, { columns: 30, surface: 'browser', area: BelowPrompt })), { surface: 'browser', key: 'demo/branch:switch' })
  await ui.press('test-session', handlerOf(await ui.draw('test-session', { mod: 'demo', id: 'branch' }, { columns: 30, surface: 'browser' })), { surface: 'browser', key: 'demo/branch:switch' })
  await settle()

  expect(pressed).toEqual(['PromptHint', 'Pane'])
  await close()
})

test('cmod/UI draws a turnEnd widget with the last finished turn, tells Redraw when a turn finishes, and draws nothing before the first one', async () => {
  const { ui, plugin, settle, close } = await uiOnServe(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.widgets.add({ id: 'took', title: 'Took', areas: [TurnEnd, Dashboard], render: (_mod, context) => Text({ children: context.area === TurnEnd ? `ended ${context.turn.prompt.text}` : 'no turn here' }) })
      },
    }),
  )
  const redraws: unknown[] = []
  ui.onRedraw((redraw) => void redraws.push(redraw))
  const append = (appended: object) => plugin.route('session.append', appended as never, async () => appended as never)
  const before = await ui.draw('test-session', { mod: 'demo', id: 'took' }, { columns: 40, surface: 'herdr', area: TurnEnd })

  await append({ uuid: 'p1', door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text: 'Ship it' }] } })
  await append({ uuid: 'd1', door: 'system', origin: { kind: 'engine' }, message: { type: 'system', name: 'turn_duration', content: [] } })
  await settle()

  expect(before).toBeNull()
  expect(redraws).toContainEqual({ session: 'test-session', mod: 'demo', id: 'took' })
  expect(await ui.draw('test-session', { mod: 'demo', id: 'took' }, { columns: 40, surface: 'herdr', area: TurnEnd })).toEqual({ $cmodElement: 'Text', props: { children: 'ended Ship it' } })
  await close()
})

test("a press through cmod/UI runs the mod's handler with the surface its renderer gave", async () => {
  const pressed: unknown[] = []
  const { ui, settle, close } = await uiOnServe(runsAndLog(pressed))
  const drawn = await ui.draw('test-session', { mod: 'demo', id: 'runs' }, { columns: 40, surface: 'browser' })

  await ui.press('test-session', handlerOf(drawn), { surface: 'browser', key: 'demo/runs:rerun' })
  await settle()

  expect(pressed).toEqual([{ plugin: 'demo', element: 'demo/runs:rerun', component: 'Pane', requestId: 'runs', surface: 'browser' }])
  await close()
})

test("a press that names an account writes the Board as that account, and one that names none as the person", async () => {
  const written: unknown[] = []
  const { ui, settle, close } = await uiOnServe(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.views.add({ id: 'question', title: 'Question', render: () => Button({ key: 'yes', label: 'Yes', onPress: () => void board.reply('m1', 'yes') }) })
      },
    }),
    undefined,
    { reply: (as: unknown) => (written.push(as), { id: 'm2' }) },
  )
  const press = async (input: object) => {
    const drawn = await ui.draw('test-session', { mod: 'demo', id: 'question' }, { columns: 40, surface: 'browser' })
    await ui.press('test-session', handlerOf(drawn), { surface: 'browser', key: 'demo/question:yes', ...input })
    await settle()
  }

  await press({ account: 'person+lead' })
  await press({})

  expect(written).toEqual([{ account: 'person+lead' }, { account: 'person', by: 'press' }])
  await close()
})

test("an agent's press and a person's press running at once in one mod each write as whoever made them", async () => {
  const written: unknown[] = []
  const gate = () => {
    let open: () => void = () => undefined
    return { opened: new Promise<void>((resolve) => (open = resolve)), open: () => open() }
  }
  const [agentHeld, agentDone] = [gate(), gate()]
  const { ui, settle, close } = await uiOnServe(
    defineMod({
      name: 'demo',
      setup(mod) {
        const agent = async () => {
          await agentHeld.opened
          await board.reply('m1', 'the agent')
          agentDone.open()
        }
        const person = async () => {
          await board.reply('m1', 'the person')
          agentHeld.open()
          await agentDone.opened
        }
        mod.views.add({ id: 'question', title: 'Question', render: () => Box({ children: [Button({ key: 'agent', label: 'A', onPress: agent }), Button({ key: 'person', label: 'P', onPress: person })] }) })
      },
    }),
    undefined,
    { reply: (as: unknown, _id: unknown, input: unknown) => (written.push([input, as]), { id: 'm2' }) },
  )
  const drawn = JSON.stringify(await ui.draw('test-session', { mod: 'demo', id: 'question' }, { columns: 40, surface: 'browser' }))
  const handlerOfKey = (key: string) => Number(new RegExp(`"key":"demo/question:${key}"[^}]*"onPress":\\{"\\$cmodHandler":(\\d+)`).exec(drawn)?.[1])
  const press = (key: string, input: object) => ui.press('test-session', handlerOfKey(key), { surface: 'browser', key: `demo/question:${key}`, ...input })

  const agentPress = press('agent', { account: 'person+lead' })
  await settle()
  const personPress = press('person', {})
  await Promise.all([agentPress, personPress])
  await settle()

  expect(written).toEqual([
    ['the person', { account: 'person', by: 'press' }],
    ['the agent', { account: 'person+lead' }],
  ])
  await close()
})

test("a mod names who acts on another session, the person for a press and its own session otherwise", async () => {
  const acted: unknown[] = []
  const acts = async () => {
    const other = await sessions.get(SessionId.parse('other'))
    await other.send({ type: Prompt, text: 'hi', as: Person })
    await other.end()
  }
  const { ui, demo, settle, close } = await uiOnServe(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.views.add({ id: 'question', title: 'Question', render: () => Button({ key: 'yes', label: 'Yes', onPress: acts }) })
      },
    }),
  )
  const forward = demo.fakes.cmod.call as NonNullable<typeof demo.fakes.cmod.call>
  demo.fakes.cmod.call = async (call) => {
    const input = call.input as { readonly session: string; readonly action: string; readonly input: unknown; readonly as?: unknown }
    if (call.method === conversationMethods.session) return { id: input.session, metadata: {} }
    if (call.method !== conversationMethods.act) return forward(call)
    acted.push([input.action, input.input, input.as])
    return null
  }

  await ui.press('test-session', handlerOf(await ui.draw('test-session', { mod: 'demo', id: 'question' }, { columns: 40, surface: 'browser' })), { surface: 'browser', key: 'demo/question:yes' })
  await settle()
  await acts()

  const person = { account: 'person', by: 'press' }
  const own = { account: 'person+test-session' }
  expect(acted).toEqual([
    ['send', { type: Prompt, text: 'hi', as: Person }, person],
    ['end', null, person],
    ['send', { type: Prompt, text: 'hi', as: Person }, own],
    ['end', null, own],
  ])
  await close()
})

test("the cmod plugin acts on another session for the account the mod names", async () => {
  const { plugin, close } = await uiOnServe(defineMod({ name: 'demo', setup() {} }))

  const answer = await plugin.route('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'other', action: 'end', input: null, as: { account: 'test+probe' } }, caller: 'demo' }, async () => ({ deny: 'no answer' }))

  const message = { type: Prompt, text: 'hi', as: Person }
  const unsaid = await plugin.route('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'other', action: 'send', input: message, as: { account: Person } }, caller: 'demo' }, async () => ({ deny: 'no answer' }))

  expect(answer).toEqual({ deny: expect.stringContaining('A test user changes nothing real') })
  expect(unsaid).toEqual({ deny: expect.stringContaining('Say who does this') })
  await close()
})

test('a press through cmod/UI on a drawing two draws back runs nothing and rejects, and one on the last two draws runs', async () => {
  const pressed: unknown[] = []
  const { ui, settle, close } = await uiOnServe(runsAndLog(pressed))
  const draws = []
  for (const columns of [40, 41, 42]) draws.push(handlerOf(await ui.draw('test-session', { mod: 'demo', id: 'runs' }, { columns, surface: 'browser' })))
  const [oldest, middle, newest] = draws as [number, number, number]

  await expect(ui.press('test-session', oldest, { surface: 'browser', key: 'demo/runs:rerun' })).rejects.toThrow('that button drew before the last redraw. Press the one it shows now.')
  await ui.press('test-session', middle, { surface: 'browser', key: 'demo/runs:rerun' })
  await ui.press('test-session', newest, { surface: 'browser', key: 'demo/runs:rerun' })
  await settle()

  expect(new Set(draws).size).toBe(3)
  expect(pressed).toHaveLength(2)
  await close()
})

test('a listener on cmod serve hears Change of views when a mod adds a view, and Redraw when its page draws new data', async () => {
  const { ui, mod, settle, close } = await uiOnServe(runsAndLog([]))
  const changes: unknown[] = []
  const redraws: unknown[] = []
  const heardChange = new Promise((resolve) => ui.onChange((change) => resolve(changes.push(change))))
  const heardRedraw = new Promise((resolve) => ui.onRedraw((redraw) => resolve(redraws.push(redraw))))
  await ui.draw('test-session', { mod: 'demo', id: 'log' }, { columns: 72, surface: 'browser' })

  ;(mod.mod as Mod).views.add({ id: 'deploys', title: 'Deploys', render: () => Text({ children: 'no deploys' }) })
  await settle()
  await heardChange
  ;(mod.mod as Mod<{ session: { runs: number } }>).state.session.runs = 8
  await settle()
  await heardRedraw

  expect(changes).toEqual([{ session: 'test-session', part: 'views' }])
  expect(redraws).toContainEqual({ session: 'test-session', mod: 'demo', id: 'log' })
  expect(await ui.draw('test-session', { mod: 'demo', id: 'log' }, { columns: 72, surface: 'browser' })).toEqual({ $cmodElement: 'Text', props: { children: 'run 8 at 72 columns in the browser' } })
  await close()
})

test('a listener on cmod serve hears Open and Close when a mod opens and closes its own page, and neither when an app opens one', async () => {
  const { ui, settle, close } = await uiOnServe(
    defineMod({
      name: 'demo',
      setup(mod) {
        const log = mod.pages.add({ id: 'log', title: 'Log', render: () => Text({ children: 'the log' }) })
        mod.views.add({
          id: 'runs',
          title: 'Runs',
          render: () =>
            Box({
              children: [Button({ key: 'show', label: 'Show the log', onPress: () => void log.open() }), Button({ key: 'hide', label: 'Hide the log', onPress: () => void log.close() })],
            }),
        })
      },
    }),
  )
  const heard: unknown[] = []
  ui.onOpen((opened) => void heard.push(['Open', opened]))
  ui.onClose((closed) => void heard.push(['Close', closed]))
  const drawn = JSON.stringify(await ui.draw('test-session', { mod: 'demo', id: 'runs' }, { columns: 40, surface: 'browser' }))
  const handlerOfKey = (key: string) => Number(new RegExp(`"key":"${key}"[^}]*"onPress":\\{"\\$cmodHandler":(\\d+)`).exec(drawn)?.[1])

  await ui.open('test-session', { mod: 'demo', id: 'log' })
  await ui.press('test-session', handlerOfKey('demo/runs:show'), { surface: 'browser', key: 'demo/runs:show' })
  await settle()
  await ui.press('test-session', handlerOfKey('demo/runs:hide'), { surface: 'browser', key: 'demo/runs:hide' })
  await settle()

  expect(heard).toEqual([
    ['Open', { session: 'test-session', mod: 'demo', id: 'log' }],
    ['Close', { session: 'test-session', mod: 'demo', id: 'log' }],
  ])
  await close()
})

test("cmod/UI lists a released core's mod.sidebar.add page as a view, and its Settings page as neither", async () => {
  const { ui, plugin, close } = await uiOnServe(runsAndLog([]))

  await plugin.route('cmod.call', { to: 'cmod', method: partMethods.changed, input: { parts: { widgets: [], pages: [{ id: 'trash', title: 'Trash', place: 'sidebar' }, { id: 'rules', title: 'Rules', place: 'settings' }] } }, caller: 'older' }, async () => ({ deny: 'unanswered' }))

  expect(await ui.views('test-session')).toEqual([
    { mod: 'demo', id: 'runs', title: 'Runs' },
    { mod: 'older', id: 'trash', title: 'Trash' },
  ])
  expect(await ui.pages('test-session')).toEqual([{ mod: 'demo', id: 'log', title: 'Log' }])
  await close()
})

test("a wait on another device's session passes over a mod's sessions provider, which answers no subscribe", async () => {
  const relay = { mod: 'anyhost', program: 'anyhost' }
  const devbox = { mod: 'cmod', program: 'cmod', device: { id: '9c41d07e2b5a4f86a3e1c8d2f07b6e95', name: 'devbox' } }
  const plugin = await heldByStub({
    [`${sessionsInterface}.subscribe`]: () => {
      throw new RpcError(rpcCodes.notHeld, 'No session remote on this computer.')
    },
    [providerActs.providers]: () => [relay, devbox],
    [providerActs.call]: (params) => {
      if ((params as ProvidedCall).mod === 'anyhost') throw new RpcError(rpcCodes.methodNotFound, 'This program answers no cmod/Sessions.subscribe.')
      return { sequence: 'devbox01:4', changes: [] }
    },
  })

  const answer = await plugin.served.answer({ to: 'cmod', method: conversationMethods.subscribeSession, input: { session: 'remote', after: 'devbox01:4' }, caller: 'demo' })
  plugin.close()

  expect(answer).toEqual({ value: { sequence: 'devbox01:4', changes: [], provider: devbox } })
})

const sessionsOfAnyhost = { mod: 'anyhost', program: 'anyhost' }
const cmodServeOn = (name: string) => ({ mod: 'cmod', program: 'cmod', device: { id: `${name}-id`, name } })

const remoteAsk = (method: string, answeredBy: Readonly<Record<string, () => unknown>>) =>
  heldByStub({
    [`${sessionsInterface}.${method}`]: () => {
      throw new RpcError(rpcCodes.notHeld, 'No session remote on this computer.')
    },
    [providerActs.providers]: () => [sessionsOfAnyhost, ...Object.keys(answeredBy).map(cmodServeOn)],
    [providerActs.call]: (params) => {
      const { mod, device } = params as ProvidedCall
      if (mod === 'anyhost') throw new RpcError(rpcCodes.methodNotFound, `This program answers no cmod/Sessions.${method}.`)
      return answeredBy[device?.name ?? '']?.()
    },
  })

test.each([
  ['commands', conversationMethods.act, { session: 'remote', action: 'commands', input: null }],
  ['compact', conversationMethods.act, { session: 'remote', action: 'compact', input: null }],
  ['reload', conversationMethods.act, { session: 'remote', action: 'reload', input: null }],
  ['restart', conversationMethods.act, { session: 'remote', action: 'restart', input: null }],
  ['draft', conversationMethods.act, { session: 'remote', action: 'draft', input: null }],
  ['hooks', conversationMethods.act, { session: 'remote', action: 'hooks', input: null }],
  ['move', conversationMethods.act, { session: 'remote', action: 'move', input: { device: 'devbox' } }],
  ['fork', conversationMethods.act, { session: 'remote', action: 'fork', input: { prompt: 'Try it' } }],
  ['forkSession', conversationMethods.act, { session: 'remote', action: 'forkSession', input: { prompt: 'Try it', source: 'remote' } }],
  ['startBackgroundTask', conversationMethods.act, { session: 'remote', action: 'startBackgroundTask', input: { prompt: 'Try it' } }],
  ['read', conversationMethods.goal, { session: 'remote' }],
])("%s on another device's session passes over a mod's sessions provider that has no such method", async (method, asked, input) => {
  const plugin = await remoteAsk(method, { devbox: () => ['answered by devbox'] })

  const answer = await plugin.served.answer({ to: 'cmod', method: asked, input, caller: 'demo' })
  plugin.close()

  expect(answer).toEqual({ value: ['answered by devbox'] })
})

test("a session no device holds is named as missing, past a mod's sessions provider that has no such method", async () => {
  const plugin = await remoteAsk('read', {
    devbox: () => {
      throw new RpcError(rpcCodes.notHeld, 'No session remote on this computer.')
    },
  })

  const answer = await plugin.served.answer({ to: 'cmod', method: conversationMethods.goal, input: { session: 'remote' }, caller: 'demo' })
  plugin.close()

  expect(answer).toEqual({ deny: 'no session remote on any of your devices.' })
})

test("a session whose own cmod plugin has no such method answers with that, also when another device says after it that it holds none", async () => {
  const plugin = await remoteAsk('commands', {
    devbox: () => {
      throw new RpcError(rpcCodes.methodNotFound, 'The cmod plugin of session remote answers no cmod/Sessions.commands.')
    },
    boxy: () => {
      throw new RpcError(rpcCodes.notHeld, 'No session remote on this computer.')
    },
  })

  const answer = await plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'remote', action: 'commands', input: null }, caller: 'demo' })
  plugin.close()

  expect(answer).toEqual({ deny: 'The cmod plugin of session remote answers no cmod/Sessions.commands.' })
})

test("a mod's subscribe to a session on another device names that device's cmod serve, so its changes are heard there", async () => {
  const devbox = { mod: 'cmod', program: 'cmod', device: { id: '9c41d07e2b5a4f86a3e1c8d2f07b6e95', name: 'devbox' } }
  const plugin = await heldByStub({
    [`${sessionsInterface}.subscribe`]: () => {
      throw new RpcError(rpcCodes.notHeld, 'No session remote on this computer.')
    },
    [providerActs.providers]: () => [devbox],
    [providerActs.call]: (params) => ((params as ProvidedCall).method === 'subscribe' ? { sequence: 'devbox01:4', changes: [] } : null),
  })

  const answer = await plugin.served.answer({ to: 'cmod', method: conversationMethods.subscribeSession, input: { session: 'remote', after: 'devbox01:4' }, caller: 'demo' })
  plugin.close()

  expect(answer).toEqual({ value: { sequence: 'devbox01:4', changes: [], provider: devbox } })
})

async function heldByStub(answers: Readonly<Record<string, (params: unknown) => unknown>>, configure: (fake: FakeClaude) => void = () => undefined) {
  const asked: { readonly method: string; readonly params: unknown }[] = []
  let holder: RpcConnection | undefined
  const routes = rpcRoutes({
    handle: (connection) => async (method, params) => {
      asked.push({ method, params })
      if (method === sessionActs.register) holder = connection
      const answered = answers[method]
      if (answered !== undefined) return (await answered(params)) ?? null
      return method === providerActs.providers ? [] : null
    },
    now: () => Date.now(),
  })
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.http.fetch = async (url, init = {}) => {
    const answer = await routes.route({ method: init.method ?? 'GET', path: `${new URL(url).pathname}${new URL(url).search}`, headers: {}, signal: new AbortController().signal, text: async () => String(init.body) })
    return { status: answer?.status ?? 404, ok: answer !== undefined && answer.status < 300, headers: {}, text: answer?.body ?? (answer?.json === undefined ? '' : JSON.stringify(answer.json)) }
  }
  fake.fakes.process.spawn = () => printed('[]')
  configure(fake)
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {}, sessionCode: harnessInSession })
  await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))
  await settled({ fake })
  const demo = fakeClaude({ name: 'demo', root: '/plugins/demo' })
  demo.fakes.cmod.call = async (call) => calledAnswer('demo', (await served.answer({ ...call, caller: 'demo' })) ?? { deny: `cmod has no method ${call.method}.` })
  const client = createSessionsClient({ name: 'demo', claude: demo.claude, report: () => {} })
  client.follow({ id: SessionId.parse('test-session'), title: '', project: '/work/app', cwd: '/work/app', model: 'test-model', startedAt: '', harness: claudeCodeHarness, isHeadless: false, metadata: {} })
  const rows = () => fake.calls.filter((call) => call.call === 'session.append').map((call) => sessionMetadataOf((call.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text ?? ''))
  return { fake, router, served, sessions: client.sessions, asked, rows, holder: () => holder, close: () => routes.close() }
}

async function modsOfOneSession(source: 'startup' | 'resume', configure: (cmod: FakeClaude) => void = () => undefined, names: readonly string[] = ['first', 'second']) {
  const cmod = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  Object.assign(cmod.fakes.fs, fakeFiles({}))
  configure(cmod)
  const plugin = createLifecycle(defineMod({ name: 'cmod', setup() {} }), undefined, {}, true, serveCmodPlugin)
  const seen: Record<string, CurrentSession> = {}
  const atSetup: Record<string, unknown> = {}
  const mods = new Map(names.map((name) => [name, { fake: fakeClaude({ name, root: `/plugins/${name}` }), lifecycle: createLifecycle(defineMod({ name, setup: () => void ((seen[name] = sessions.current), (atSetup[name] = sessions.current.metadata)) })) }]))
  const askedBy =
    (caller: string, lifecycle: Pick<Lifecycle<object>, 'route'>) =>
    async ({ to, method, input }: { readonly to: string; readonly method: string; readonly input: unknown }) =>
      calledAnswer(caller, await lifecycle.route('cmod.call', { to, method, input, caller }, async () => ({ deny: notInstalled(to) })))
  cmod.fakes.cmod.call = (call) => askedBy('cmod', mods.get(call.to)?.lifecycle ?? plugin)(call)
  for (const [name, { fake }] of mods) fake.fakes.cmod.call = askedBy(name, plugin)
  await plugin.start(cmod.claude, startedAs('cmod'))
  await plugin.route('classic.SessionStart', { session_id: 'test-session', source } as never, async () => ({}))
  for (const [name, { fake, lifecycle }] of mods) await lifecycle.start(fake.claude, startedAs(name))
  const settle = () => settled({ fake: cmod }, ...[...mods.values()].map(({ fake }) => ({ fake })))
  await settle()
  const sessionOf = (name: string) => {
    const found = seen[name]
    if (found === undefined) throw new Error(`${name} never ran its setup.`)
    return found
  }
  return { sessionOf, settle, metadataAtSetupOf: (name: string) => atSetup[name] }
}

test("each mod sets only its own metadata entry, every mod of the session reads every entry, and null removes the caller's entry", async () => {
  const { sessionOf, settle } = await modsOfOneSession('startup', undefined, ['anyhost', 'oneclaude'])

  await sessionOf('anyhost').update({ metadata: { effort: 'high', compactWindow: 200000 } })
  await sessionOf('oneclaude').update({ metadata: { account: 'a@b.c' } })
  await settle()
  const both = [sessionOf('anyhost').metadata, sessionOf('oneclaude').metadata]
  await sessionOf('oneclaude').update({ metadata: null })
  await settle()

  expect(both).toEqual([
    { anyhost: { effort: 'high', compactWindow: 200000 }, oneclaude: { account: 'a@b.c' } },
    { anyhost: { effort: 'high', compactWindow: 200000 }, oneclaude: { account: 'a@b.c' } },
  ])
  expect([sessionOf('anyhost').metadata, sessionOf('oneclaude').metadata]).toEqual([{ anyhost: { effort: 'high', compactWindow: 200000 } }, { anyhost: { effort: 'high', compactWindow: 200000 } }])
})

test("a mod that starts before the cmod plugin read its session back, as after a reload and while cmod serve answers slowly, reads the session's metadata from the first line of its setup", async () => {
  const metadata = { harness: claudeCodeHarness, isHeadless: false, metadata: { totalrecall: { memory: 'global' } } }
  const { metadataAtSetupOf } = await modsOfOneSession(
    'resume',
    (cmod) => {
      cmod.fakes.serve.read = async (_session, part) => {
        if (part !== 'state') return part === 'goal' ? { text: '' } : []
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        return { session: 'test-session', context: 1, contextOpenedAt: '', agentCalls: [], endedCalls: {}, tasks: {}, taskTurns: {}, metadata }
      }
    },
    ['totalrecall'],
  )

  expect(metadataAtSetupOf('totalrecall')).toEqual({ totalrecall: { memory: 'global' } })
})

test("a mod's metadata write is refused while the cmod plugin's read of the stored session failed, so a row holding only the new entry never replaces the stored entries, and it writes once the read works", async () => {
  let isDown = true
  let cmodFake: FakeClaude | undefined
  const stored = { harness: claudeCodeHarness, isHeadless: false, metadata: { anyhost: { effort: 'high' }, totalrecall: { memory: 'global' } } }
  const { sessionOf } = await modsOfOneSession(
    'resume',
    (cmod) => {
      cmodFake = cmod
      cmod.fakes.serve.read = async (_session, part) => {
        if (part !== 'state') return part === 'goal' ? { text: '' } : []
        if (isDown) throw new Error('cmod serve did not answer')
        return { session: 'test-session', context: 1, contextOpenedAt: '', agentCalls: [], endedCalls: {}, tasks: {}, taskTurns: {}, metadata: stored }
      }
    },
    ['totalrecall'],
  )
  const appended = () => (cmodFake as FakeClaude).calls.filter((call) => call.call === 'session.append').length

  const refused = await sessionOf('totalrecall').update({ metadata: { status: 'global' } }).then(() => undefined, (error: unknown) => messageOf(error))
  const whileDown = appended()
  isDown = false
  await sessionOf('totalrecall').update({ metadata: { status: 'global' } })

  expect([refused === undefined, whileDown, appended()]).toEqual([false, 0, 1])
  expect(sessionOf('totalrecall').metadata).toEqual({ anyhost: { effort: 'high' }, totalrecall: { status: 'global' } })
})

test('a session resumed with no CMOD_TASK reads the metadata the newest row of its transcript holds, and the parent cmod serve holds', async () => {
  const transcript = [
    { type: 'system', subtype: 'informational', content: sessionMetadataText({ harness: claudeCodeHarness, isHeadless: false, metadata: { anyhost: { effort: 'high' } } }), uuid: 'r1', timestamp: '2026-10-23T10:00:00.000Z', sessionId: 'test-session' },
    { type: 'system', subtype: 'informational', content: sessionMetadataText({ harness: claudeCodeHarness, isHeadless: false, metadata: { anyhost: { effort: 'xhigh' }, oneclaude: { account: 'a@b.c' } } }), uuid: 'r2', timestamp: '2026-10-23T10:01:00.000Z', sessionId: 'test-session' },
  ]
  const conversation = createConversation(emptyConversation(SessionId.parse('test-session')))
  for (const row of transcript) conversation.add(row as never)
  const described = conversation.state.metadata
  const { sessionOf } = await modsOfOneSession('resume', (cmod) => void Object.assign(cmod.fakes.serve, { session: () => heldByServe('parent-session'), read: (_session: string, part: string) => (part === 'state' ? { session: 'test-session', context: 1, contextOpenedAt: '', agentCalls: [], endedCalls: {}, tasks: {}, taskTurns: {}, metadata: described } : part === 'goal' ? { text: '' } : []) }))

  expect([sessionOf('first').parent, sessionOf('first').metadata, sessionOf('second').metadata]).toEqual([SessionId.parse('parent-session'), { anyhost: { effort: 'xhigh' }, oneclaude: { account: 'a@b.c' } }, { anyhost: { effort: 'xhigh' }, oneclaude: { account: 'a@b.c' } }])
})

const heldByServe = (parent: string | undefined) => ({ id: 'test-session', title: '', project: '/work/app', cwd: '/work/app', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '2026-10-23T10:00:00.000Z', lastAt: '2026-10-23T10:00:00.000Z', isRunning: true, ...(parent === undefined ? {} : { parent }) })

const startedAsTask = (metadata: Readonly<Record<string, unknown>>) => (fake: FakeClaude) => void (fake.fakes.settings.read = async () => ({ env: { CMOD_TASK: JSON.stringify({ session: 'starter', title: 'Upgrade the dependencies', openedBy: '', openedAt: '2026-10-23T10:00:00.000Z', isBackground: true, metadata }) } }))

test('with a cmod serve that does not answer, describedMetadata answers after 4 seconds with the metadata of the session record, and the mods hear the parent once serve answers', async () => {
  let serveAnswers: () => void = () => undefined
  const away = new Promise<void>((resolve) => void (serveAnswers = resolve))
  const limits: (() => void)[] = []
  const plugin = await heldByStub({ [`${sessionsInterface}.session`]: () => heldByServe('starter') }, (fake) => {
    startedAsTask({ anyhost: { effort: 'high' } })(fake)
    const holdsLimits: NonNullable<typeof fake.fakes.clock.after> = (ms, fire) => {
      if (ms === 4_000) {
        limits.push(fire)
        return { cancel: () => undefined }
      }
      delete fake.fakes.clock.after
      const timer = fake.claude.clock.after(ms, fire)
      fake.fakes.clock.after = holdsLimits
      return timer
    }
    fake.fakes.clock.after = holdsLimits
    const fetch = fake.fakes.http.fetch
    fake.fakes.http.fetch = async (...asked) => (await away, fetch!(...asked))
  })
  const heard: (string | undefined)[] = []
  plugin.served.onMetadata((told) => void heard.push(told.parent))

  let answered: unknown = 'none'
  void plugin.served.describedMetadata().then((told) => (answered = told))
  await settled({ fake: plugin.fake })
  const before = answered
  for (const limit of limits.splice(0)) limit()
  await settled({ fake: plugin.fake })

  expect(before).toBe('none')
  expect(answered).toEqual({ session: 'test-session', harness: claudeCodeHarness, isHeadless: false, metadata: { anyhost: { effort: 'high' } } })

  serveAnswers()
  while (heard.length === 0) await settled({ fake: plugin.fake })

  expect(heard.at(-1)).toBe('starter')
  plugin.close()
})

test("a mod sets its own session's metadata entry, the cmod plugin writes one metadata row with the result, and a value past 262144 bytes changes nothing", async () => {
  const plugin = await heldByStub({}, startedAsTask({ anyhost: { effort: 'high' } }))

  await plugin.sessions.current.update({ metadata: { account: 'a@b.c' } })
  const refused = await plugin.sessions.current.update({ metadata: 'x'.repeat(262_144) }).catch((error: unknown) => messageOf(error))

  expect(plugin.rows()).toEqual([
    { harness: claudeCodeHarness, isHeadless: false, metadata: { anyhost: { effort: 'high' } } },
    { harness: claudeCodeHarness, isHeadless: false, metadata: { anyhost: { effort: 'high' }, demo: { account: 'a@b.c' } } },
  ])
  expect(plugin.sessions.current.metadata).toEqual({ anyhost: { effort: 'high' }, demo: { account: 'a@b.c' } })
  expect(refused).toBe(`demo: a session's metadata holds at most 262144 bytes of JSON, and this change makes it 262183 bytes.`)
  plugin.close()
})

test("a mod tells cmod serve which profile its own session runs on", async () => {
  const plugin = await heldByStub({})

  await plugin.sessions.current.update({ profile: '.claude/profiles/next' })

  expect(plugin.asked.filter(({ method }) => method === `${sessionsInterface}.update`).map(({ params }) => (params as unknown[]).slice(0, 2))).toEqual([['test-session', { profile: '.claude/profiles/next' }]])
  plugin.close()
})

test("the cmod plugin answers cmod serve's update action for its own session under the caller's name, and refuses one with no caller or past 262144 bytes", async () => {
  const plugin = await heldByStub({}, startedAsTask({ anyhost: { effort: 'high' } }))
  const holder = plugin.holder()
  if (holder === undefined) throw new Error('The cmod plugin never held its session.')

  await holder.request(sessionActs.act, { action: 'update', input: { metadata: null }, caller: 'anyhost' })
  await holder.request(sessionActs.act, { action: 'update', input: { metadata: { account: 'a@b.c' } }, caller: 'oneclaude' })
  const callerless = await holder.request(sessionActs.act, { action: 'update', input: { metadata: 1 } }).catch((error: unknown) => messageOf(error))
  const tooLarge = await holder.request(sessionActs.act, { action: 'update', input: { metadata: 'x'.repeat(262_144) }, caller: 'anyhost' }).catch((error: unknown) => messageOf(error))

  expect(plugin.rows().at(-1)).toEqual({ harness: claudeCodeHarness, isHeadless: false, metadata: { oneclaude: { account: 'a@b.c' } } })
  expect(plugin.rows()).toHaveLength(3)
  expect(callerless).toBe('update takes the calling mod as its caller, the name of the metadata entry it sets.')
  expect(tooLarge).toBe(`a session's metadata holds at most 262144 bytes of JSON, and this change makes it 262190 bytes.`)
  plugin.close()
})

test("the cmod plugin reads its session again at cmod serve's update of parent: null and at a metadata change, so the session's mods hear the parent serve holds", async () => {
  let parent: string | undefined = 'starter'
  const plugin = await heldByStub({ [`${sessionsInterface}.session`]: () => heldByServe(parent) })
  const holder = plugin.holder()
  if (holder === undefined) throw new Error('The cmod plugin never held its session.')
  const atStart = plugin.served.metadata()?.parent

  parent = undefined
  await holder.request(sessionActs.act, { action: 'update', input: { parent: null } })
  await settled({ fake: plugin.fake })
  const afterClearing = plugin.served.metadata()?.parent

  parent = 'adopter'
  const listening = plugin.asked.find(({ method, params }) => method === listenMethod && JSON.stringify(params).includes('"metadata"'))?.params as { readonly id: string }
  holder.notify(onMethod, { id: listening.id, payload: { session: 'test-session', part: 'metadata', sequence: '1', data: {} } })
  await settled({ fake: plugin.fake })

  expect([atStart, afterClearing, plugin.served.metadata()?.parent]).toEqual([SessionId.parse('starter'), undefined, SessionId.parse('adopter')])
  expect(plugin.rows()).toHaveLength(1)
  plugin.close()
})

test("session.update runs /color in that session and hands its title, model, and effort to cmod serve, which writes them, and compact() asks its harness to compact with what to keep", async () => {
  const toServe: unknown[] = []
  const toHarness: unknown[] = []
  const plugin = await heldByStub({ [`${sessionsInterface}.read`]: () => [], [`${sessionsInterface}.update`]: (params: unknown) => (toServe.push(params), null) }, (fake) => void (fake.fakes.harness.compact = async (options) => void toHarness.push(options)))
  const session = plugin.sessions.current

  await session.update({ title: 'Port the parser', color: 'blue' })
  await session.update({ model: 'opus', effort: 'low' })
  const compacted = await session.compact({ keep: 'the parser plan' })
  await settled({ fake: plugin.fake })
  const empty = await session.update({}).catch((error: unknown) => messageOf(error))

  expect(plugin.fake.calls.filter((call) => call.call === 'command.run').map((call) => call.args[0])).toEqual([
    { command: 'color', args: 'blue' },
  ])
  expect(toHarness).toEqual([{ keep: 'the parser plan' }])
  expect(toServe.map((params) => (params as readonly unknown[]).slice(0, 2))).toEqual([
    ['test-session', { title: 'Port the parser' }],
    ['test-session', { model: 'opus', effort: 'low' }],
  ])
  expect(compacted).toEqual({ runs: 'now' })
  expect(plugin.rows()).toHaveLength(1)
  expect(empty).toBe('demo: update needs a change: title, color, model, effort, agentType, metadata, pinned, resting, repositoryUrl, or parent.')
  plugin.close()
})

test("the cmod plugin refuses a 9.x core's label action by name, pointing to update", async () => {
  const plugin = await heldByStub({})

  const refused = await plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'label', input: { changes: { team: 'ops' } } }, caller: 'anyhost' })

  expect(refused).toEqual({ deny: 'anyhost: cmod 10.0.0 replaced labels with metadata. Call session.update({ metadata }) instead.' })
  plugin.close()
})

test("a mod lists the sessions whose metadata holds what it names, and the harnesses the sessions providers run, through cmod serve's cmod/Sessions", async () => {
  const plugin = await heldByStub({ [`${sessionsInterface}.sessions`]: () => [], [`${sessionsInterface}.harnesses`]: () => ['claude-code'] })

  await plugin.sessions.list({ metadata: { anyhost: { effort: 'xhigh' } } })
  const harnesses = await plugin.sessions.harnesses()

  expect(plugin.asked.filter(({ method }) => method === `${sessionsInterface}.sessions`).map(({ params }) => params)).toEqual([[{ project: '/work/app', metadata: { anyhost: { effort: 'xhigh' } } }]])
  expect(harnesses).toEqual(['claude-code'])
  plugin.close()
})

test("a mod's running list reaches every project unless it names one, and a list names the project and device it asks for, as cmod sessions list does", async () => {
  const plugin = await heldByStub({ [`${sessionsInterface}.sessions`]: () => [] })

  await plugin.sessions.list({ running: true })
  await plugin.sessions.list({ running: true, project: '/srv/other' })
  await plugin.sessions.list({ running: true, everyProject: false })

  expect(plugin.asked.filter(({ method }) => method === `${sessionsInterface}.sessions`).map(({ params }) => params)).toEqual([[{ project: '/work/app', running: true, everyProject: true }], [{ project: '/srv/other', running: true }], [{ project: '/work/app', running: true, everyProject: false }]])
  plugin.close()
})

test("a mod starts a session no session owns through cmod serve's cmod/Sessions, in its own project unless it names a folder, with its metadata entry, and gets the session back", async () => {
  const started = { id: 'started-1', title: 'Upgrade', project: '/work/app', cwd: '/work/app', model: 'sonnet', harness: 'claude-code', isHeadless: false, metadata: {}, startedAt: '2026-12-08T10:00:00.000Z', lastAt: '2026-12-08T10:00:00.000Z', isRunning: true }
  const plugin = await heldByStub({ [`${sessionsInterface}.start`]: () => started })

  const session = await plugin.sessions.start({ title: 'Upgrade', prompt: 'Upgrade every dependency.', model: 'sonnet', metadata: { effort: 'high' } })
  await plugin.sessions.start({ title: 'Deploy', prompt: 'Deploy it.', cwd: '/srv/app', device: 'devbox' })

  expect([session.id, session.title, session.cwd]).toEqual(['started-1', 'Upgrade', '/work/app'])
  expect(plugin.asked.filter(({ method }) => method === `${sessionsInterface}.start`).map(({ params }) => params)).toEqual([
    [{ cwd: '/work/app', title: 'Upgrade', prompt: 'Upgrade every dependency.', model: 'sonnet', metadata: { demo: { effort: 'high' } } }],
    [{ cwd: '/srv/app', title: 'Deploy', prompt: 'Deploy it.', device: 'devbox' }],
  ])
  plugin.close()
})

test("sessions.start with the current session as its parent starts a session it owns, with its folder, model, and effort, and one with a fork starts on the source's conversation, and each answers the started session's id", async () => {
  const started = { id: 'started-2', title: 'Upgrade', project: '/work/app', cwd: '/work/app', model: 'haiku', harness: 'claude-code', isHeadless: false, metadata: {}, startedAt: '2026-12-10T10:00:00.000Z', lastAt: '2026-12-10T10:00:00.000Z', isRunning: true, parent: 'test-session' }
  const plugin = await heldByStub({ [`${sessionsInterface}.start`]: () => started })
  const parent = plugin.sessions.current.id

  const owned = await plugin.sessions.start({ prompt: 'Upgrade every dependency.', title: 'Upgrade', cwd: '/work/app', model: 'haiku', effort: 'low', parent })
  const forked = await plugin.sessions.start({ prompt: 'Try SQL instead.', title: 'Try SQL', parent, fork: { source: parent, at: 'm7' } })

  expect([owned.id, owned.parent, forked.id, forked.parent].map(String)).toEqual(['started-2', 'test-session', 'started-2', 'test-session'])
  expect(plugin.asked.filter(({ method }) => method === `${sessionsInterface}.start`).map(({ params }) => params)).toEqual([
    [{ cwd: '/work/app', title: 'Upgrade', prompt: 'Upgrade every dependency.', model: 'haiku', effort: 'low', parent: 'test-session' }],
    [{ cwd: '/work/app', title: 'Try SQL', prompt: 'Try SQL instead.', parent: 'test-session', fork: { source: 'test-session', at: 'm7' } }],
  ])
  plugin.close()
})

const processStartedAt = '2026-12-07T10:00:00.000Z'

test('a one-shot script that lists sessions leaves no listener in cmod serve, as kubectl get opens no watch', async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  fake.fakes.serve.sessions = () => [{ id: SessionId.parse('here'), title: 'Deploy', project: '/work/app', cwd: '/work/app', model: 'test-model', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: processStartedAt, lastAt: processStartedAt, isRunning: false }]
  const served = serveConversations({ claude: fake.claude, router: createRouter(), store: '/store', project: () => '/work/app', report: () => {}, clear: () => {}, keepsConnecting: false })

  const answer = (await served.answer({ to: 'cmod', method: conversationMethods.sessions, input: {}, caller: 'sessions' })) as { readonly value: readonly SessionData[] }
  await fake.settle()
  const listening = ['cmod/Store', 'cmod/Providers', sessionsInterface].flatMap((name) => fake.serve.routing.interfaces.listeners(name, 'Change'))
  await served.close()

  expect({ listed: answer.value.map((each) => String(each.id)), listening: listening.length }).toEqual({ listed: ['here'], listening: 0 })
})

async function servedWithProcess(recorded: Partial<SessionData>, spawn: (argv: readonly string[]) => unknown = () => printed('[]')) {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = (request) => spawn(request.argv) as never
  fake.fakes.serve.sessions = () => [{ id: SessionId.parse('here'), title: 'Deploy', project: '/work/app', cwd: '/work/app', model: 'test-model', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, process: { pid: 5, startedAt: processStartedAt }, ...recorded }]
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'here', source: 'startup' } as never, async () => ({}))
  await fake.settle()
  const call = (method: string, input: unknown) => served.answer({ to: 'cmod', method, input, caller: 'demo' })
  const listed = async () => {
    await fake.settle()
    const answer = (await call(conversationMethods.sessions, {})) as { readonly value: readonly SessionData[] }
    return answer.value[0] as SessionData
  }
  return { fake, router, call, listed }
}

test("a session whose Claude Code record says shell after its cmod plugin told idle lists its process as ready with background work, and one whose plugin told busy lists it running", async () => {
  const shell = { pid: 5, startedAt: processStartedAt, status: 'running', hasBackgroundWork: true } as const
  const idle = await servedWithProcess({ process: shell })
  const busy = await servedWithProcess({ process: shell })
  await busy.router.dispatch('turn.start', { text: 'Deploy', turnId: 'turn-1' }, async () => ({}) as never)

  expect((await idle.listed()).process).toEqual({ pid: 5, startedAt: processStartedAt, status: 'ready', hasBackgroundWork: true, jobs: [] })
  expect((await busy.listed()).process).toEqual({ pid: 5, startedAt: processStartedAt, status: 'running', hasBackgroundWork: true, jobs: [] })
})

test("a session lists its process as running, ready, and waiting from its cmod plugin's turn and permission prompt when Claude Code's record names no status", async () => {
  const { router, listed } = await servedWithProcess({})
  const ready = (await listed()).process?.status
  await router.dispatch('turn.start', { text: 'Clean up', turnId: 'turn-1' }, async () => ({}) as never)
  const running = (await listed()).process?.status
  let allow: (answer: never) => void = () => undefined
  const called = router.dispatch('tool.call', { tool: 'Bash', tool_use_id: 'toolu_1', command: 'rm -rf build' }, () => new Promise((resolve) => void (allow = resolve)))
  await router.dispatch('classic.Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' } as never, async () => ({}))
  const waiting = (await listed()).process?.status
  allow({} as never)
  await called

  expect([ready, running, waiting]).toEqual(['ready', 'running', 'waiting'])
})

test("a $/status carries how long the plugin's last post waited, hopped, and fetched, from the Claude Code fetch it made", async () => {
  const { fake, router } = await servedWithProcess({})
  const bodies: string[] = []
  let isSlow = false
  fake.fakes.http.fetch = async (url, init) => {
    bodies.push(String(init?.body ?? ''))
    if (isSlow && init?.method === 'POST' && String(init.body).includes('"$/status"')) {
      isSlow = false
      await new Promise<void>((done) => setTimeout(done, 80))
    }
    return fake.serve.fetch(url, init)
  }
  const lags = async () => {
    await fake.settle()
    const messages = bodies.flatMap((body) => (body === '' ? [] : ([JSON.parse(body)] as unknown[]).flat())) as readonly { readonly method?: string; readonly params?: { readonly lag?: { readonly fetchMs: number } } }[]
    return messages.filter((message) => message.method === '$/status').map((message) => message.params?.lag?.fetchMs)
  }

  const job = { id: 'b1', type: 'shell', status: 'running', description: 'dev server', command: 'bun dev' }
  await fake.settle()
  isSlow = true
  await router.dispatch('classic.Stop', { stop_hook_active: false, last_assistant_message: 'One.', background_tasks: [job] } as never, async () => ({}))
  await new Promise<void>((done) => setTimeout(done, 150))
  await fake.settle()
  await router.dispatch('classic.Stop', { stop_hook_active: false, last_assistant_message: 'Two.', background_tasks: [] } as never, async () => ({}))

  const fetched = (await lags()).filter((ms): ms is number => ms !== undefined)
  expect(fetched.at(-1)).toBeGreaterThanOrEqual(70)
})

test('a Stop with a background shell lists it as a job, and its task-notification removes it', async () => {
  const { fake, router, listed } = await servedWithProcess({})
  const bodies: string[] = []
  fake.fakes.http.fetch = async (url, init) => {
    bodies.push(String(init?.body ?? ''))
    return fake.serve.fetch(url, init)
  }
  const told = async () => {
    await fake.settle()
    const messages = bodies.flatMap((body) => (body === '' ? [] : ([JSON.parse(body)] as unknown[]).flat())) as readonly { readonly method?: string; readonly params?: { readonly jobs?: readonly unknown[]; readonly hasBackgroundWork?: boolean } }[]
    return messages.filter((message) => message.method === '$/status').at(-1)?.params
  }
  const job = { id: 'b1', type: 'shell', status: 'running', description: 'dev server', command: 'bun dev' }

  await router.dispatch('classic.Stop', { stop_hook_active: false, last_assistant_message: 'Started it.', background_tasks: [job] } as never, async () => ({}))
  const during = await told()
  const listedDuring = (await listed()).process?.jobs
  const notification = { uuid: 'n1', door: 'delivery', origin: { kind: 'task-notification' }, message: { role: 'user', content: '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n<summary>dev server exited</summary>\n</task-notification>' } }
  await router.dispatch('session.append', notification as never, async () => notification as never)
  const after = await told()

  expect([during?.jobs, during?.hasBackgroundWork, listedDuring]).toEqual([[job], true, [job]])
  expect([after?.jobs, after?.hasBackgroundWork]).toEqual([[], false])
})

const jobsTold = async () => {
  const { fake, router } = await servedWithProcess({})
  const bodies: string[] = []
  fake.fakes.http.fetch = async (url, init) => {
    bodies.push(String(init?.body ?? ''))
    return fake.serve.fetch(url, init)
  }
  const told = async () => {
    await fake.settle()
    const messages = bodies.flatMap((body) => (body === '' ? [] : ([JSON.parse(body)] as unknown[]).flat())) as readonly { readonly method?: string; readonly params?: { readonly jobs?: readonly { readonly id: string }[] } }[]
    return messages.filter((message) => message.method === '$/status').at(-1)?.params?.jobs?.map((job) => job.id)
  }
  const reported = (event: 'classic.Stop' | 'classic.SubagentStop', ids: readonly string[], fields: object = {}) =>
    router.dispatch(event, { stop_hook_active: false, last_assistant_message: 'Done.', background_tasks: ids.map((id) => ({ id, type: 'shell', status: 'running', description: id })), ...fields } as never, async () => ({}))
  const appended = async (uuid: string, message: object, door = 'delivery') => {
    const append = { uuid, door, origin: { kind: 'task-notification' }, message }
    await router.dispatch('session.append', append as never, async () => append as never)
  }
  return { told, reported, appended }
}

const endNote = '<task-notification>\n<task-id>b1</task-id>\n<status>failed</status>\n<summary>suite failed with exit code 1</summary>\n</task-notification>'

test('a background command that ends in the middle of a turn leaves the job list', async () => {
  const { told, reported, appended } = await jobsTold()
  await reported('classic.Stop', ['b1', 'b2'])

  await appended('n1', { type: 'attachment', name: 'queued_command', content: [{ type: 'text', text: `<system-reminder>\n[SYSTEM NOTIFICATION - NOT USER INPUT]\nThis is an automated background-task event.\n\n${endNote}\n</system-reminder>` }] })

  expect(await told()).toEqual(['b2'])
})

test('a job that several subagents report is listed once, and its end note takes it out', async () => {
  const { told, reported, appended } = await jobsTold()
  await reported('classic.Stop', ['b1'])
  await reported('classic.SubagentStop', ['b1', 'b2'], { agent_id: 'agent-1', agent_type: 'general-purpose' })
  await reported('classic.SubagentStop', ['b1', 'b2'], { agent_id: 'agent-2', agent_type: 'general-purpose' })
  const during = await told()

  await appended('n1', { type: 'user', content: [{ type: 'text', text: endNote }] })

  expect([during, await told()]).toEqual([['b1', 'b2'], ['b2']])
})

test('a monitor stays listed after each event it reports, until its stream ends', async () => {
  const { told, reported, appended } = await jobsTold()
  await reported('classic.Stop', ['b1'])

  await appended('n1', { type: 'user', content: [{ type: 'text', text: '<task-notification>\n<task-id>b1</task-id>\n<summary>Monitor event: "ticker"</summary>\n<event>tick 1</event>\n</task-notification>' }] })
  const during = await told()
  await appended('n2', { type: 'user', content: [{ type: 'text', text: endNote }] })

  expect([during, await told()]).toEqual([['b1'], []])
})

test("a mod's hold keeps the session's background work while it holds, and the session lists none once the mod lets go", async () => {
  const { fake, call, listed } = await servedWithProcess({})
  const bodies: string[] = []
  fake.fakes.http.fetch = async (url, init) => {
    bodies.push(String(init?.body ?? ''))
    return fake.serve.fetch(url, init)
  }
  const told = async () => {
    await fake.settle()
    const messages = bodies.flatMap((body) => (body === '' ? [] : ([JSON.parse(body)] as unknown[]).flat())) as readonly { readonly method?: string; readonly params?: { readonly hasBackgroundWork?: boolean } }[]
    return messages.filter((message) => message.method === '$/status').at(-1)?.params?.hasBackgroundWork
  }

  await call(conversationMethods.hold, { id: 'demo:1', mod: 'demo', isHeld: true })
  const during = [await told(), (await listed()).process?.hasBackgroundWork]
  await call(conversationMethods.hold, { id: 'demo:1', mod: 'demo', isHeld: false })
  const after = [await told(), (await listed()).process?.hasBackgroundWork]

  expect([during, after]).toEqual([[true, true], [false, false]])
})

test('a session with an open background task lists hasBackgroundWork, and lists none again once the task closes', async () => {
  const { fake, call, listed } = await servedWithProcess({})
  const mail = memoryMail()
  Object.assign(fake.fakes.serve, mail, { start: async () => ({ id: SessionId.parse('bg-1'), title: 'Upgrade the dependencies', openedBy: '', openedAt: '2026-10-23T10:00:00.000Z', isBackground: true }) })

  const before = (await listed()).process?.hasBackgroundWork
  await call(conversationMethods.act, { session: 'here', action: 'startBackgroundTask', input: { title: 'Upgrade', prompt: 'Upgrade every dependency.', isBackground: true }, as: { account: 'person+here' } })
  const during = (await listed()).process?.hasBackgroundWork
  await mail.moveTask(SessionId.parse('bg-1'), () => ({ status: 'answered', key: 'k' }), '2026-10-23T10:05:00.000Z')
  fake.serve.routing.changed({ session: SessionId.parse('here'), part: 'tasks' })
  const after = (await listed()).process?.hasBackgroundWork

  expect([before, during, after]).toEqual([false, true, false])
})

test("a session started with effort high records its settings in its metadata row, and one nobody launched records none", async () => {
  const startedRow = async (task: object | undefined) => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    fake.fakes.fs = fakeFiles({})
    fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? null : []) }), { device: async () => testDevice }).fetch
    fake.fakes.process.spawn = () => printed('[]')
    if (task !== undefined) fake.fakes.settings.read = async () => ({ env: { CMOD_TASK: JSON.stringify(task) } })
    serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
    await router.dispatch('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, async () => ({}))
    await fake.settle()
    return fake.calls.filter((each) => each.call === 'session.append').map((each) => sessionMetadataOf(String((each.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text))?.settings)
  }
  const launched = { session: '', title: 'Review', openedBy: '', openedAt: '2026-12-07T10:00:00.000Z', isBackground: true, settings: { effort: 'high' } }

  expect(await startedRow(launched)).toEqual([{ effort: 'high' }])
  expect(await startedRow(undefined)).toEqual([undefined])
})

test("a fork cmod launched resumes its copy and records the metadata it was started with once, and a restart of the cmod plugin keeps what a mod changed since", async () => {
  const forkRows = async (stored: ConversationState | null) => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    fake.fakes.fs = fakeFiles({})
    fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? stored : []) }), { device: async () => testDevice }).fetch
    fake.fakes.process.spawn = () => printed('[]')
    fake.fakes.settings.read = async () => ({ env: { CMOD_TASK: JSON.stringify({ session: '', title: 'Copy', forkedFrom: 'source-session', openedBy: '', openedAt: '2026-12-11T10:00:00.000Z', isBackground: true, metadata: { totalrecall: { copyOf: 'source-session' } } }) } })
    serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
    await router.dispatch('classic.SessionStart', { session_id: 'fork-session', source: 'resume' } as never, async () => ({}))
    await fake.settle()
    return fake.calls.filter((each) => each.call === 'session.append').map((each) => sessionMetadataOf(String((each.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text)))
  }
  const recorded = { harness: claudeCodeHarness, forkedFrom: SessionId.parse('source-session'), isHeadless: false, metadata: { totalrecall: { copyOf: 'source-session' }, demo: { step: 2 } } }

  expect(await forkRows(null)).toEqual([{ harness: claudeCodeHarness, forkedFrom: SessionId.parse('source-session'), isHeadless: false, metadata: { totalrecall: { copyOf: 'source-session' } } }])
  expect(await forkRows({ ...emptyConversation(SessionId.parse('fork-session')), metadata: recorded })).toEqual([])
})

test("a branch that wakes as a new process with no forkedFrom in its metadata row records the one cmod serve holds, so a mod with an older copy of core reads it from the row", async () => {
  const rows = async (held: Record<string, unknown>) => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    fake.fakes.fs = fakeFiles({})
    const row = { harness: claudeCodeHarness, isHeadless: false, metadata: {} }
    const record = { id: 'branch-session', title: 'Branch', project: '/work/app', cwd: '/work/app', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '2026-12-11T10:00:00.000Z', lastAt: '2026-12-11T10:00:00.000Z', isRunning: true, ...held }
    fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? { ...emptyConversation(SessionId.parse('branch-session')), metadata: row } : []), session: (id: string) => (id === 'branch-session' ? (record as never) : undefined) }), { device: async () => testDevice }).fetch
    fake.fakes.process.spawn = () => printed('[]')
    serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
    await router.dispatch('classic.SessionStart', { session_id: 'branch-session', source: 'resume' } as never, async () => ({}))
    await fake.settle()
    return fake.calls.filter((each) => each.call === 'session.append').map((each) => sessionMetadataOf(String((each.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text)))
  }

  expect(await rows({ forkedFrom: 'origin', parent: 'origin' })).toEqual([{ harness: claudeCodeHarness, forkedFrom: SessionId.parse('origin'), isHeadless: false, metadata: {} }])
  expect(await rows({})).toEqual([])
})

test("a session's told metadata carries the agent cmod serve holds for it, so a mod's setup reads sessions.current.agent at its first read", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  const record = { id: 'branch-session', title: 'Branch', project: '/work/app', cwd: '/work/app', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '2026-12-11T10:00:00.000Z', lastAt: '2026-12-11T10:00:00.000Z', isRunning: true }
  fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? { ...emptyConversation(SessionId.parse('branch-session')), metadata: { harness: claudeCodeHarness, isHeadless: false, metadata: {} } } : []), session: (id: string) => (id === 'branch-session' ? (record as never) : undefined) }), { device: async () => testDevice }).fetch
  fake.fakes.process.spawn = () => printed('[]')
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'branch-session', source: 'resume' } as never, async () => ({}))
  await fake.settle()

  expect((await served.describedMetadata())?.agent).toMatch(/^ag_/)
})

test("a session's told metadata carries the roles and settings cmod serve resolved for it, so every mod's sessions.current reads them", async () => {
  const engineer = { name: 'engineer', description: 'Writes code', color: 'green', instructions: 'You write code.', permissions: { deny: [], ask: [] }, model: null, effort: null, tools: null, settings: {} }
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  const record = { id: 'branch-session', title: 'Branch', project: '/work/app', cwd: '/work/app', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '2026-12-11T10:00:00.000Z', lastAt: '2026-12-11T10:00:00.000Z', isRunning: true, agentType: 'builder', roles: [engineer], roleSettings: { rulebook: { strict: true } } }
  fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? { ...emptyConversation(SessionId.parse('branch-session')), metadata: { harness: claudeCodeHarness, isHeadless: false, metadata: {} } } : []), session: (id: string) => (id === 'branch-session' ? (record as never) : undefined) }), { device: async () => testDevice }).fetch
  fake.fakes.process.spawn = () => printed('[]')
  const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'branch-session', source: 'resume' } as never, async () => ({}))
  await fake.settle()

  const told = await served.describedMetadata()

  expect([told?.roles, told?.roleSettings]).toEqual([[engineer], { rulebook: { strict: true } }])
})

test("a fork's turn copied open from its source ends with the copy, so the fork's mods hear only the fork's own turns end", async () => {
  const source = createConversation(emptyConversation(SessionId.parse('source-session')))
  const copiedPrompt = rowOfLine({ uuid: 'copied-1', timestamp: '2026-12-11T09:00:00.000Z', type: 'user', message: { role: 'user', content: 'Say ready.' } })
  if (copiedPrompt === undefined) throw new Error('not a transcript row')
  source.add(copiedPrompt)
  const forkOf = async (isFork: boolean) => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    fake.fakes.fs = fakeFiles({})
    fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? { ...source.state, session: SessionId.parse('fork-session') } : []) }), { device: async () => testDevice }).fetch
    fake.fakes.process.spawn = () => printed('[]')
    fake.fakes.settings.read = async () => (isFork ? { env: { CMOD_TASK: JSON.stringify({ session: '', title: 'Copy', forkedFrom: 'source-session', openedBy: '', openedAt: '2026-12-11T10:00:00.000Z', isBackground: true }) } } : {})
    const told: unknown[] = []
    fake.fakes.cmod.call = async ({ method, input }) => {
      const { change } = (input ?? {}) as { readonly change?: { readonly type: string; readonly turn?: { readonly prompt?: { readonly text?: string } } } }
      if (method === conversationMethods.changed && change !== undefined) told.push([change.type, change.turn?.prompt?.text])
      return null
    }
    const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
    served.ready()
    await router.dispatch('classic.SessionStart', { session_id: 'fork-session', source: 'resume' } as never, async () => ({}))
    await fake.settle()
    await served.answer({ to: 'cmod', method: conversationMethods.subscribe, input: { session: 'fork-session', subscriptions: [{ event: 'turnStart' }, { event: 'turnEnd' }] }, caller: 'demo' })
    const appended = { uuid: 'fork-1', door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text: 'Rerun the deploy' }] } }
    await router.dispatch('session.append', appended as never, async () => appended as never)
    await fake.settle()
    return told
  }

  expect(await forkOf(true)).toEqual([['turnStart', 'Rerun the deploy']])
  expect(await forkOf(false)).toEqual([['turnEnd', 'Say ready.'], ['turnStart', 'Rerun the deploy']])
})

test("a resumed session's background tasks from its earlier process end as killed, and it lists background work only while Claude Code still runs one", async () => {
  const resumed = async (running: readonly string[]) => {
    const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
    const router = createRouter()
    fake.fakes.fs = fakeFiles({})
    fake.fakes.process.spawn = () => printed('[]')
    const opened = (id: string) => ({ id, title: `Write ${id}`, openedBy: 'toolu_1', openedAt: new Date(Date.now() - 60_000).toISOString(), isBackground: true, context: 1 })
    const state = { ...emptyConversation(SessionId.parse('here')), context: 1, contextOpenedAt: '2026-12-05T14:00:00.000Z', tasks: { dead: opened('dead'), live: opened('live') } }
    fake.fakes.serve.sessions = () => [{ id: SessionId.parse('here'), title: 'Deploy', project: '/work/app', cwd: '/work/app', model: 'test-model', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, process: { pid: 5, startedAt: processStartedAt } }]
    fake.fakes.serve.read = async (_session, part) => (part === 'state' ? state : [])
    let wasAsked = () => {}
    const asked = new Promise<void>((resolve) => (wasAsked = resolve))
    fake.fakes.agent.list = async () => {
      wasAsked()
      return running.map((id) => fakeAgent({ id, description: `Write ${id}`, type: 'general-purpose', status: 'running' }))
    }
    const reported: unknown[] = []
    const served = serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: (...failure) => reported.push(failure.map(String)), clear: () => {} })
    await router.dispatch('classic.SessionStart', { session_id: 'here', source: 'resume' } as never, async () => ({}))
    await asked
    await fake.settle()
    const call = async (method: string, input: unknown) => ((await served.answer({ to: 'cmod', method, input, caller: 'demo' })) as { readonly value: unknown }).value
    const listed = ((await call(conversationMethods.sessions, {})) as readonly SessionData[])[0]?.process?.hasBackgroundWork
    const tasks = ((await call(conversationMethods.tasks, { session: 'here', options: { all: true } })) as readonly TaskData[]).map((task): unknown[] => [task.id, task.status, task.closedAt === undefined])
    return { listed, tasks, reported }
  }

  expect(await resumed(['live'])).toEqual({ reported: [], listed: true, tasks: [['dead', 'killed', false], ['live', 'running', true]] })
  expect(await resumed([])).toEqual({ reported: [], listed: false, tasks: [['dead', 'killed', false], ['live', 'killed', false]] })
})

const arrivedMail = { id: 3, session: 'test-session', from: '4b1e9c2a-7d3f-4e15-9a0b-2c6d8e1f3a57', type: 'prompt', text: 'Rerun the deploy', asUser: false, sentAt: '2026-12-11T10:00:00.000Z', via: [] }

test("the cmod plugin answers the askMail act with what a mod's beforeMail answers, and with nothing when no mod listens", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const asked: unknown[] = []
  tested.fakes.cmod.call = async (input) => {
    asked.push(input)
    return { session: 'fork', text: 'Rerun the deploy, please.' }
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const ask = () => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'askMail', input: { mail: arrivedMail } }, caller: 'cmod' } as never)

  expect(await ask()).toEqual({ value: { times: expect.anything() } })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'mail' }] }, caller: 'demo' } as never)

  expect(await ask()).toEqual({ value: { session: 'fork', text: 'Rerun the deploy, please.', times: expect.anything() } })
  expect(asked).toMatchObject([{ to: 'demo', method: conversationMethods.before, input: { session: 'test-session', event: 'mail', change: { type: 'mail', mail: arrivedMail } } }])
})

test("the cmod plugin sends the message an askMail act carries when no mod answers it, and sends nothing when a mod answers", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  tested.fakes.cmod.call = async () => ({ refuse: 'No deploys from here.' })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const ask = (id: number) => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'askMail', input: { mail: { ...arrivedMail, id, type: 'note' }, send: { type: 'note', text: 'Tests pass.' } } }, caller: 'cmod' } as never)
  const appended = () => tested.calls.filter((call) => call.call === 'session.append').length

  expect(await ask(3)).toEqual({ value: { sent: true, times: expect.anything() } })
  expect(appended()).toBe(1)
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'mail' }] }, caller: 'demo' } as never)

  expect(await ask(4)).toEqual({ value: { refuse: 'No deploys from here.', times: expect.anything() } })
  expect(appended()).toBe(1)
})

test('mail a session already took is answered as sent when it is asked again, though a mod now redirects it, so one message never reaches two sessions', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  tested.fakes.cmod.call = async () => ({ session: 'fork' })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const ask = () => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'askMail', input: { mail: { ...arrivedMail, type: 'note' }, send: { type: 'note', text: 'Tests pass.' } } }, caller: 'cmod' } as never)
  const first = await ask()
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'mail' }] }, caller: 'demo' } as never)

  const second = await ask()

  expect(first).toEqual({ value: { sent: true, times: expect.anything() } })
  expect(second).toEqual({ value: { sent: true, times: expect.anything() } })
  expect(tested.calls.filter((call) => call.call === 'session.append').length).toBe(1)
})

test('an ask about mail answers when the session heard it, how long each mod listener took, and when its turn came, and the same when it is asked again after the message entered', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  let elapsed = 0
  const clock = spyOn(performance, 'now').mockImplementation(() => elapsed)
  tested.fakes.cmod.call = async (input) => {
    if (input.method === conversationMethods.before) elapsed += 31_000
    return null
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'mail' }] }, caller: 'demo' } as never)
  const ask = () => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'askMail', input: { mail: { ...arrivedMail, type: 'note' }, send: { type: 'note', text: 'Tests pass.' } } }, caller: 'cmod' } as never)

  const first = await ask()
  const second = await ask()
  clock.mockRestore()

  expect(first).toEqual({ value: { sent: true, times: { heardAt: expect.any(String), beforeMail: [{ mod: 'demo', ms: 31_000 }], turnAt: expect.any(String) } } })
  expect(second).toEqual(first)
})

const transcriptPath = '/test/transcripts/test-session.jsonl'

function transcriptOf(fakes: FakeClaude['fakes'], files: Readonly<Record<string, string>> = {}) {
  let text = ''
  let written = 0
  const disk = fakeFiles(files)
  const read = ranged(async (path) => (path === transcriptPath ? text : disk.read(path)))
  fakes.fs.read = read
  fakes.fs.write = disk.write
  fakes.fs.stat = async (path, options) => (path === transcriptPath ? { kind: 'file' as const, size: new TextEncoder().encode(text).length, mtimeMs: 0, isLink: false } : disk.stat(path, options))
  return (row: { readonly type: string; readonly [field: string]: unknown }) => {
    const uuid = `00000000-0000-4000-8000-${String((written += 1)).padStart(12, '0')}`
    text += `${JSON.stringify({ uuid, timestamp: new Date().toISOString(), ...row })}\n`
    return uuid
  }
}

const userRow = (content: unknown) => ({ type: 'user', message: { role: 'user', content } })

async function sessionHolding(files: Readonly<Record<string, string>> = {}) {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const write = transcriptOf(tested.fakes, files)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const act = (action: string, input: object) => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action, input }, caller: 'cmod' } as never)
  const submitted = () => tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => (call.args[0] as { readonly text: string }).text)
  return { tested, write, act, submitted }
}

const tagged = (id: number, body: string) => `<cmod-message id="${id}" from="other-session" title="builder">\n${body}\n</cmod-message>`

test('a message whose row a compaction moved out of the conversation file is answered as taken', async () => {
  const sentAt = new Date().toISOString()
  const text = tagged(7, 'Rerun the deploy')
  const moved = `${JSON.stringify({ uuid: '00000000-0000-4000-8000-0000000000aa', timestamp: sentAt, type: 'attachment', attachment: { type: 'hook_additional_context', content: [text] } })}\n`
  const folder = transcriptPath.replace('.jsonl', '')
  const { write, act } = await sessionHolding({
    [`${folder}/summarized.json`]: JSON.stringify({ boundary: 'b2', segments: [{ file: 'summarized/1.jsonl' }, { file: 'summarized/2.jsonl' }] }),
    [`${folder}/summarized/1.jsonl`]: moved,
    [`${folder}/summarized/2.jsonl`]: `${JSON.stringify({ uuid: '00000000-0000-4000-8000-0000000000bb', timestamp: sentAt, type: 'assistant', message: { role: 'assistant', content: 'OK' } })}\n`,
  })
  write({ type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted' })

  const answer = await act('askHeld', { mails: [{ id: 7, text, sentAt }] })

  expect(answer).toEqual({ value: { 7: 'taken' } })
})

test.each([
  ['the one line its prompt left', (line: string) => userRow(`The cmod plugin sent a message:\n${line}`), 'taken'],
  ["the queued prompt's line", (line: string) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt: line } }), 'taken'],
  ['the context a tool call got inside a turn', () => ({ type: 'attachment', attachment: { type: 'hook_additional_context', content: [tagged(7, 'Rerun the deploy')] } }), 'taken'],
  ['the tagged text with a tag and a word of it changed', () => userRow(tagged(7, 'Rerun the <\\summary> deployment')), 'taken'],
  ['the tagged text of a message whose number starts with its number', () => userRow(tagged(70, 'Rerun the deploy')), 'held'],
  ["an answer that quotes its tag", () => ({ type: 'assistant', message: { role: 'assistant', content: tagged(7, 'Rerun the deploy') } }), 'held'],
  ["a tool's result that quotes its tag", () => userRow([{ type: 'tool_result', tool_use_id: 'toolu_1', content: tagged(7, 'Rerun the deploy') }]), 'held'],
  ['the note beside its line', () => ({ type: 'attachment', attachment: { type: 'plugin_note', plugin: 'cmod', content: [tagged(7, 'Rerun the deploy')] } }), 'held'],
  ["a tool's result that quotes it", (line: string) => userRow([{ type: 'tool_result', tool_use_id: 'toolu_1', content: line }]), 'held'],
])('a message a session holds is answered as taken only by a row a turn answers: %s', async (_name, row, answered) => {
  const { tested, write, act, submitted } = await sessionHolding()
  const text = tagged(7, 'Rerun the deploy')
  await act('askMail', { mail: arrivedMail, send: { type: 'prompt', text } })
  await act('askMail', { mail: { ...arrivedMail, id: 7 }, send: { type: 'prompt', text } })
  await tested.settle()
  write(row(submitted().at(-1)!))

  const answer = await act('askHeld', { mails: [{ id: 7, text }] })

  expect(submitted().at(-1)).toBe('Message 7 from builder (other-se): Rerun the deploy')
  expect(answer).toEqual({ value: { 7: answered } })
})

test('a message that entered as a note a model answered is answered as taken after the mods restart, so it does not enter twice', async () => {
  const { write, act } = await sessionHolding()
  const text = tagged(7, 'Rerun the deploy')
  write({ type: 'attachment', attachment: { type: 'plugin_note', plugin: 'cmod', content: [text] } })
  write({ type: 'assistant', message: { role: 'assistant', content: 'Running it.' } })

  const answer = await act('askHeld', { mails: [{ id: 7, text }] })

  expect(answer).toEqual({ value: { 7: 'taken' } })
})

test('messages that reach a resting session at once are all taken once one model request holds them, while their lines still wait in the queue', async () => {
  const { tested, act } = await sessionHolding()
  const ids = [7, 8, 9]
  const mails = ids.map((id) => ({ id, text: tagged(id, `Post ${id}`) }))
  const step = async (agentId?: string) => {
    await claudeCodeOf(tested).fire('turn.step', { turnId: 'turn-1', index: 0, ...(agentId === undefined ? {} : { agentId }) } as never, {} as never)
    await tested.settle()
    return act('askHeld', { mails })
  }

  for (const { id, text } of mails) await act('askMail', { mail: { ...arrivedMail, id }, send: { type: 'prompt', text } })
  await tested.settle()
  const ofSubagent = await step('agent-1')
  const ofSession = await step()

  expect({ ofSubagent, ofSession }).toEqual({ ofSubagent: { value: { 7: 'held', 8: 'held', 9: 'held' } }, ofSession: { value: { 7: 'taken', 8: 'taken', 9: 'taken' } } })
})

test('a note message that started no turn is answered as taken by the row of the note itself', async () => {
  const { write, act } = await sessionHolding()
  write({ type: 'attachment', attachment: { type: 'plugin_note', plugin: 'cmod', content: [`Note from the demo mod:\n${tagged(7, 'Tests pass.')}`] } })

  write({ type: 'attachment', attachment: { type: 'plugin_note', plugin: 'cmod', content: [tagged(8, 'Tests pass, <\\summary> and lint.')] } })

  const answer = await act('askHeld', { mails: [{ id: 7, text: tagged(7, 'Tests pass.'), type: 'note' }, { id: 8, text: tagged(8, 'Tests pass, <summary> and lint.'), type: 'note' }] })

  expect(answer).toEqual({ value: { 7: 'taken', 8: 'taken' } })
})

test('message 28 with no subject is not found by the line of message 280', async () => {
  const { write, act } = await sessionHolding()
  write(userRow('The cmod plugin sent a message:\nMessage 280 from builder (other-se)'))

  const answer = await act('askHeld', { mails: [{ id: 28, text: tagged(28, '') }] })

  expect(answer).toEqual({ value: { 28: 'not here' } })
})

test("the cmod plugin answers the askSend act with what a mod's beforeSend answers, and with nothing when no mod listens", async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const asked: unknown[] = []
  tested.fakes.cmod.call = async (input) => {
    asked.push(input)
    return { from: 'orchestrator', type: 'note' }
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const sending = { ...arrivedMail, id: 0, session: 'worker', to: 'worker', from: 'test-session' }
  const ask = () => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'askSend', input: { mail: sending } }, caller: 'cmod' } as never)

  expect(await ask()).toEqual({ value: null })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'send' }] }, caller: 'demo' } as never)

  expect(await ask()).toEqual({ value: { from: 'orchestrator', type: 'note' } })
  expect(asked).toMatchObject([{ to: 'demo', method: conversationMethods.before, input: { session: 'test-session', event: 'send', change: { type: 'send', mail: sending } } }])
})

async function askingMailOf(listened: { readonly timeoutMs?: number }, answer: (call: { readonly input: unknown }, reply: (input: object) => Promise<unknown>) => unknown) {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const timers: { readonly ms: number; readonly fire: () => void }[] = []
  tested.fakes.clock.after = (ms, fire) => (ms === 0 ? void Promise.resolve().then(fire) : timers.push({ ms, fire }), { cancel: () => undefined })
  const asked: { readonly input: unknown }[] = []
  let isAnswered: () => void = () => undefined
  const answered = new Promise<void>((resolve) => void (isAnswered = resolve))
  const reply = (input: object) => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.reply, input, caller: 'demo' } as never)
  tested.fakes.cmod.call = async (call) => {
    if (call.method !== conversationMethods.before) return null
    asked.push(call)
    const given = answer(call, reply)
    isAnswered()
    return given
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.watchBefore, input: { session: 'test-session', subscriptions: [{ event: 'mail', ...listened }] }, caller: 'demo' } as never)
  const ask = () => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'askMail', input: { mail: arrivedMail, process: { status: 'running' } } }, caller: 'cmod' } as never)
  const waiting = async () => {
    await answered
    await tested.settle()
  }
  return { ask, reply, asked, timers, waiting }
}

const replyToOf = (asked: readonly { readonly input: unknown }[]) => asked.map(({ input }) => (input as { readonly replyTo: string }).replyTo)[0] as string

test('a mod on an older core answers cmod:before in the call, and the cmod plugin uses that answer', async () => {
  const { ask, asked } = await askingMailOf({}, () => ({ session: 'fork' }))

  expect(await ask()).toEqual({ value: { session: 'fork', times: expect.anything() } })
  expect(asked).toMatchObject([{ input: { event: 'mail', process: { status: 'running' }, replyTo: expect.any(String) } }])
})

test('the cmod plugin waits for the reply of a mod that answers isReplying, and uses what it replies', async () => {
  const { ask, reply, asked, waiting } = await askingMailOf({}, () => ({ isReplying: true }))

  const answered = ask()
  await waiting()
  await reply({ replyTo: replyToOf(asked), value: { session: 'fork' } })

  expect(await answered).toEqual({ value: { session: 'fork', times: expect.anything() } })
})

test('the cmod plugin uses a reply that arrives before the mod answered the call', async () => {
  let called: (replyTo: string) => void = () => undefined
  const asked = new Promise<string>((resolve) => void (called = resolve))
  let replied: () => void = () => undefined
  const sent = new Promise<void>((resolve) => void (replied = resolve))
  const { ask, reply } = await askingMailOf({}, async ({ input }) => {
    called((input as { readonly replyTo: string }).replyTo)
    await sent
    return { isReplying: true }
  })
  void asked.then((replyTo) => reply({ replyTo, value: { text: 'Rerun it.' } })).then(() => replied())

  expect(await ask()).toEqual({ value: { text: 'Rerun it.', times: expect.anything() } })
})

test('a mod that never replies leaves the mail delivered as it was once its listener timeout and the call deadline pass', async () => {
  const { ask, timers, waiting } = await askingMailOf({ timeoutMs: 5000 }, () => ({ isReplying: true }))

  const answered = ask()
  await waiting()
  timers.find(({ ms }) => ms === 35_000)?.fire()

  expect(await answered).toEqual({ value: { times: expect.anything() } })
})

test('the cmod plugin tells the mods that listen to mail each step of it a tellMail act carries', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const told: unknown[] = []
  tested.fakes.cmod.call = async (input) => {
    told.push(input)
    return null
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.subscribe, input: { session: 'test-session', subscriptions: [{ event: 'mail' }] }, caller: 'demo' } as never)

  await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'tellMail', input: { mail: { ...arrivedMail, deliveredAt: '2026-12-11T10:00:01.000Z' } } }, caller: 'cmod' } as never)
  await tested.settle()

  expect(told).toMatchObject([{ to: 'demo', method: conversationMethods.changed, input: { session: 'test-session', change: { type: 'mail', mail: { id: 3, deliveredAt: '2026-12-11T10:00:01.000Z' } } } }])
})

test("the cmod plugin registers a session with its agent type, one /clear starts as the one it replaces, and a /branch fork as forked from it, so cmod serve keeps the agent across /clear", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/work/a' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  const fetched = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? null : []) }), { device: async () => testDevice }).fetch
  const bodies: string[] = []
  fake.fakes.http.fetch = async (url, init) => {
    bodies.push(String(init?.body ?? ''))
    return fetched(url, init)
  }
  fake.fakes.process.spawn = () => printed('[]')
  serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/a', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'first', source: 'startup', agent_type: 'jarvis' } as never, async () => ({}))
  await fake.settle()
  await router.dispatch('classic.SessionStart', { session_id: 'second', source: 'clear' } as never, async () => ({}))
  await fake.settle()
  await router.dispatch('classic.SessionStart', { session_id: 'third', source: 'fork' } as never, async () => ({}))
  await fake.settle()
  const registered = bodies.flatMap((body) => (body === '' ? [] : ([JSON.parse(body)] as unknown[]).flat())) as readonly { readonly method?: string; readonly params?: { readonly session?: string; readonly replaces?: string; readonly forkedFrom?: string; readonly agentType?: string } }[]
  const lineages = [...new Set(registered.filter((message) => message.method === '$/registerSession').map(({ params }) => JSON.stringify([params?.session, params?.replaces ?? null, params?.forkedFrom ?? null, params?.agentType ?? null])))].map((each) => JSON.parse(each) as unknown)

  expect(lineages).toEqual([
    ['first', null, null, 'jarvis'],
    ['second', 'first', null, null],
    ['third', null, 'second', null],
  ])
})

test('a cmod plugin that loads into a running session registers it with the agent type the session runs as, and a session cmod started as a fork registers as forked from its source', async () => {
  const registrations = async (env: Readonly<Record<string, string>>) => {
    const fake = fakeClaude({ name: 'cmod', root: '/work/a' })
    const router = createRouter()
    fake.fakes.fs = fakeFiles({ '/test/transcripts/test-session.jsonl': '' })
    fake.fakes.session.info = async () => ({ transcriptPath: '/test/transcripts/test-session.jsonl', agentType: 'jarvis' })
    fake.fakes.settings.read = async () => ({ env })
    const fetched = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? null : []) }), { device: async () => testDevice }).fetch
    const bodies: string[] = []
    fake.fakes.http.fetch = async (url, init) => {
      bodies.push(String(init?.body ?? ''))
      return fetched(url, init)
    }
    fake.fakes.process.spawn = () => printed('[]')
    serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/a', report: () => {}, clear: () => {} })
    await fake.settle()
    const registered = bodies.flatMap((body) => (body === '' ? [] : ([JSON.parse(body)] as unknown[]).flat())) as readonly { readonly method?: string; readonly params?: { readonly session?: string; readonly forkedFrom?: string; readonly agentType?: string } }[]
    return [...new Set(registered.filter((message) => message.method === '$/registerSession').map(({ params }) => JSON.stringify([params?.session, params?.forkedFrom ?? null, params?.agentType ?? null])))].map((each) => JSON.parse(each) as unknown)
  }

  expect(await registrations({})).toEqual([['test-session', null, 'jarvis']])
  expect(await registrations({ CMOD_TASK: JSON.stringify({ session: '', title: 'Fork', forkedFrom: 'origin', openedBy: '', openedAt: '' }) })).toEqual([['test-session', 'origin', 'jarvis']])
})

test('a rename runs /rename in the session, so Claude Code shows the new title, once a running turn ends', async () => {
  const tested = testMod(defineMod({ name: 'cmod', setup() {} }))
  const code = claudeCodeOf(tested)
  await code.fire('SessionStart', { source: 'startup' })
  await code.fire('turn.start', { text: 'Port the parser', turnId: 'turn-1' } as never)

  await code.fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'rename', input: 'Ship the release' }, caller: 'cmod' } as never)
  const duringTurn = tested.calls.filter((call) => call.call === 'command.run').map((call) => call.args[0])
  await code.fire('Stop', { stop_hook_active: false, last_assistant_message: 'Ported it.' } as never)
  await tested.settle()

  expect(duringTurn).toEqual([])
  expect(tested.calls.filter((call) => call.call === 'command.run').map((call) => call.args[0])).toEqual([{ command: 'rename', args: 'Ship the release' }])
})

test("the cmod plugin reads its folder's Git remote and checkout top level in the background, sends both in its status, and reads each folder once", async () => {
  const fake = fakeClaude({ name: 'cmod', root: '/work/a' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.http.fetch = fakeServe(() => ({ read: async (_session, part) => (part === 'state' ? null : []) }), { device: async () => testDevice }).fetch
  fake.fakes.process.spawn = () => printed('[]')
  const bodies: string[] = []
  const fetched = fake.fakes.http.fetch
  fake.fakes.http.fetch = async (url, init) => {
    bodies.push(String(init?.body ?? ''))
    return fetched(url, init)
  }
  const runs: string[] = []
  fake.fakes.process.run = async (argv, init) => {
    runs.push(`${init?.cwd} ${argv.slice(1).join(' ')}`)
    const stdout = argv[2] === '--show-toplevel' ? '/work/a\n' : argv[1] === 'rev-parse' ? 'true\nfalse\n' : 'git@github.com:alice/dent.git\n'
    return { exitCode: 0, stdout, stderr: '' } as never
  }
  serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/a', report: () => {}, clear: () => {} })
  await router.dispatch('classic.SessionStart', { session_id: 'here', source: 'startup' } as never, async () => ({}))
  await fake.settle()
  await router.dispatch('classic.CwdChanged', { cwd: '/work/a', old_cwd: '/work/a', new_cwd: '/work/a' } as never, async () => ({}))
  await fake.settle()
  const statuses = bodies.flatMap((body) => (body === '' ? [] : ([JSON.parse(body)] as unknown[]).flat())) as readonly { readonly method?: string; readonly params?: { readonly repositoryUrl?: string; readonly repositoryRoot?: string } }[]
  const registered = bodies.flatMap((body) => (body === '' ? [] : ([JSON.parse(body)] as unknown[]).flat())) as readonly { readonly method?: string; readonly params?: object }[]

  expect(runs).toEqual(['/work/a rev-parse --is-inside-work-tree --is-bare-repository', '/work/a config --get remote.origin.url', '/work/a rev-parse --show-toplevel'])
  expect(statuses.filter((message) => message.method === '$/status').at(-1)?.params).toMatchObject({ repositoryUrl: 'git@github.com:alice/dent.git', repositoryRoot: '/work/a' })
  expect(registered.find((message) => message.method === '$/registerSession')?.params).not.toHaveProperty('repositoryUrl')
})

test('a tool the harness could not run answers a mod with its failure, and a session whose harness has no mod on refuses the call, names the mod, and says how to turn it on', async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  await serve.provide([{ name: harnessInterface, mod: harnessMod, program: harnessMod, methods: { capabilities: () => ({ harness: claudeCodeHarness }) } }], { after: () => ({ cancel: () => undefined }), report: () => undefined })
  const plugin = await connected(serve, 'test-session', { sessionCode: () => [] })
  plugin.fake.fakes.harness.callTool = () => Promise.reject(new Error('Read: /work/app/gone.ts does not exist'))
  const call = () => plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'callTool', input: { name: 'Read', input: { file_path: 'gone.ts' } } }, caller: 'demo' })

  const failed = await call()
  plugin.fake.fakes.harness.callTool = () => Promise.reject(new Error(notInstalled(harnessMod)))
  const refused = await call()

  expect(failed).toMatchObject({ value: { type: 'toolResult', name: 'Read', output: 'Read: /work/app/gone.ts does not exist', isError: true } })
  expect(refused).toEqual({ deny: 'cmod-claude-code does not run in session test-session, so the session takes no callTool. Turn it on with cmod enable cmod-claude-code, then restart the session with cmod sessions restart test-session.' })
})

test('a message to an idle session, one a person typed elsewhere, and one a turn ended without reading each start a turn, entered by the cmod plugin so its row draws as one line', async () => {
  const plugin = await connected(fakeServe(() => ({}), { device: async () => testDevice }), 'test-session')
  const entered = () => plugin.fake.calls.filter(({ call, args }) => call === 'prompt.submit' || (call === 'session.append' && JSON.stringify(args).includes('cmod-message'))).map(({ call, args }) => [call, ...args])
  const send = (input: object) => plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'send', input }, caller: 'demo' })

  await send({ type: 'prompt', text: mail })
  await settled(plugin)
  await send({ type: 'prompt', text: 'Ship it', as: 'person' })
  await settled(plugin)
  await plugin.router.dispatch('turn.start', { text: 'Ship it', turnId: 'turn-1' }, async () => ({ turnId: 'turn-1' }))
  await send({ type: 'prompt', text: 'Then tag it' })
  await settled(plugin)
  const duringTurn = entered().length
  await plugin.router.dispatch('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: false } as never, async () => ({}) as never)
  await settled(plugin)

  expect(duringTurn).toBe(3)
  expect(entered()).toEqual([
    ['session.append', { message: { type: 'user', content: [{ type: 'text', text: mail }] } }],
    ['prompt.submit', { text: mailLine }],
    ['prompt.submit', { text: 'Ship it', asUser: true }],
    ['prompt.submit', { text: 'Then tag it' }],
  ])
  expect(plugin.fake.calls.filter(({ call }) => call.startsWith('harness.'))).toEqual([])
})

test('a stop and a compaction reach the harness through its mod in the session while cmod serve is down', async () => {
  const { plugin, stop } = await servedThroughRestarts()
  const calls: string[] = []
  let compacted: (() => void) | undefined
  plugin.fake.fakes.harness = {
    abort: async () => void calls.push('abort'),
    compact: () => new Promise<void>((resolve) => (compacted = resolve)),
  }
  await stop()
  const act = (action: string, input: unknown) => plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action, input }, caller: 'demo' })

  await plugin.router.dispatch('turn.start', { text: 'Ship it', turnId: 'turn-1' }, async () => ({ turnId: 'turn-1' }))
  await act('abort', null)
  await plugin.router.dispatch('turn.complete', { turnId: 'turn-1', reason: 'answer', isAborted: true } as never, async () => ({}) as never)
  const compaction = act('compact', {})
  await settled(plugin)
  const isCompacting = compacted !== undefined
  compacted?.()
  await compaction

  expect({ calls, isCompacting, reported: plugin.reported.filter((line) => line.includes('compact')) }).toEqual({ calls: ['abort'], isCompacting: true, reported: [] })
})

test("a stop of a subagent's turn names the subagent to the harness", async () => {
  const asked: unknown[] = []
  const plugin = await connected(fakeServe(() => ({}), { device: async () => testDevice }), 'test-session')
  plugin.fake.fakes.harness.abort = async (options) => void asked.push(options)
  await plugin.router.dispatch('turn.start', { text: 'Find the parser', turnId: 'turn-1', agentId: 'agent-1' }, async () => ({ turnId: 'turn-1' }))

  await plugin.served.answer({ to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'abort', input: null, task: 'agent-1' }, caller: 'demo' })

  expect(asked).toEqual([{ task: 'agent-1' }])
})

const compacting = async () => {
  const ended: number[] = []
  const tested = testMod(defineMod({ name: 'cmod', setup: () => void sessions.current.onContextEnd(({ number }) => void ended.push(number)) }))
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  const summary = { role: 'user' as const, text: 'The summary.', toolUses: [] }
  let compactions = 0
  const compact = async (agentId?: string, answered: object = { messages: [summary] }) => {
    await claudeCodeOf(tested).fire('session.compact', { trigger: 'auto', messages: [], ...(agentId === undefined ? {} : { agentId }) } as never, answered as never)
    await tested.settle()
    if (!('skip' in answered)) await prompt(`Summary ${(compactions += 1)}`, agentId)
  }
  const prompts = async (turns: readonly Turn[]) => turns.map((turn) => turn.prompt.text)
  const prompt = async (text: string, agentId?: string) => {
    const appended = { message: { type: 'user', content: [{ type: 'text', text }] }, uuid: text.replaceAll(' ', '-'), door: 'prompt', origin: { kind: 'human' }, ...(agentId === undefined ? {} : { agentId }) }
    await claudeCodeOf(tested).fire('session.append', appended as never, appended as never)
    await tested.settle()
  }
  return { tested, ended, compact, prompt, prompts }
}

test('a running session that compacts twice is two contexts further, holds the turns since the last one, and each end of a context is heard once', async () => {
  const { ended, compact, prompt, prompts } = await compacting()

  await prompt('Plan it')
  await compact()
  await prompt('Build it')
  await compact()
  await prompt('Ship it')
  const context = await sessions.current.context()

  expect(context.number).toBe(3)
  expect(await prompts(await context.turns())).toEqual(['Ship it'])
  expect(ended).toEqual([1, 2])
})

test("a subagent that compacts twice moves its own context twice and the session's not at all", async () => {
  const { tested, compact, prompt } = await compacting()
  await prompt('Plan it')
  await claudeCodeOf(tested).fire('agent.spawn', { description: 'Read the logs', subagentType: 'Explore', prompt: 'Read the logs.', tool_use_id: 'toolu_1' } as never, { agentId: 'a1' } as never)
  await prompt('Read the logs.', 'a1')

  await compact('a1')
  await compact('a1')
  const [task] = await sessions.current.subagents()

  expect((await task!.owner.context()).number).toBe(3)
  expect((await sessions.current.context()).number).toBe(1)
})

test('a refused compaction moves no context', async () => {
  const { ended, compact, prompt } = await compacting()

  await prompt('Plan it')
  await compact(undefined, { skip: 'Keep the findings' })

  expect((await sessions.current.context()).number).toBe(1)
  expect(ended).toEqual([])
})

type ReadHistory = (savedAfter: unknown, append: (...ids: string[]) => Promise<void>) => Promise<readonly string[]>

async function historyOf(saved: ReadHistory) {
  let append: (...ids: string[]) => Promise<void> = async () => undefined
  const plugin = await heldByStub({
    [`${sessionsInterface}.read`]: async (params) => {
      const [, , options] = params as [string, string, { readonly after?: string }]
      return (await saved(options.after, append)).map((id) => ({ id }))
    },
  })
  append = async (...ids) => {
    for (const id of ids) {
      const row = { uuid: id, door: 'response', origin: { kind: 'composer' }, message: { type: 'assistant', content: [{ type: 'text', text: id }] } }
      await plugin.router.dispatch('session.append', row as never, async () => row as never)
    }
    await settled({ fake: plugin.fake })
  }
  const after = async (id?: string) => {
    const answer = await plugin.served.answer({ to: 'cmod', method: conversationMethods.messages, input: { session: 'test-session', ...(id === undefined ? {} : { after: id }) }, caller: 'demo' })
    return (answer as { readonly value: readonly { readonly id: string }[] }).value.map((message) => message.id)
  }
  return { append, after, close: plugin.close }
}

test('a read after a message the session does not hold live gets only the messages after it', async () => {
  const history = await historyOf(async (savedAfter) => (savedAfter === 'named' ? ['later'] : []))
  await history.append('prompt', 'reply', 'later')

  expect(await history.after('named')).toEqual(['later'])
  history.close()
})

test('a message saved while the first read waits stays in its place, and the next read does not give it again', async () => {
  let isFirst = true
  const history = await historyOf(async (_savedAfter, append) => {
    if (!isFirst) return []
    isFirst = false
    await append('first-command', 'second-command')
    return ['prompt', 'first-command', 'second-command']
  })
  await history.append('prompt')

  const first = await history.after()
  const next = await history.after(first.at(-1))

  expect({ first, next }).toEqual({ first: ['prompt', 'first-command', 'second-command'], next: [] })
  history.close()
})

test('a read after the newest saved message, which is not live, gets only the live messages after it', async () => {
  const history = await historyOf(async (savedAfter) => (savedAfter === 'prompt' ? ['reply', 'named'] : []))
  await history.append('prompt', 'reply', 'fresh')

  expect(await history.after('named')).toEqual(['fresh'])
  history.close()
})

test('a read after a message older than every live one gets the saved ones after it and every live one, in order', async () => {
  const history = await historyOf(async (savedAfter) => (savedAfter === 'old' ? ['older'] : savedAfter === 'prompt' ? ['reply'] : []))
  await history.append('prompt', 'reply')

  expect(await history.after('old')).toEqual(['older', 'prompt', 'reply'])
  history.close()
})

test('a live message that is never saved keeps its place between the two around it', async () => {
  const history = await historyOf(async () => ['earlier', 'prompt', 'reply'])
  await history.append('prompt', 'unsaved', 'reply')

  expect(await history.after()).toEqual(['earlier', 'prompt', 'unsaved', 'reply'])
  history.close()
})

async function headless(serve: FakeServe, configure: (fake: FakeClaude) => void = () => undefined) {
  const plugin = await connected(serve, 'test-session', {
    configure: (fake) => {
      fake.fakes.session.isInteractive = async () => false
      configure(fake)
    },
  })
  await plugin.fake.settle()
  return plugin
}

test('the turn of a headless session ends while its poll of cmod serve is open', async () => {
  const { fake } = await headless(fakeServe(() => ({}), { device: async () => testDevice }))
  let hasExited = false

  void fake.headlessTurnEnds().then(() => (hasExited = true))
  await fake.settle()

  expect(hasExited).toBe(true)
})

test('a message cmod serve sends in several pieces arrives whole', async () => {
  const serve = fakeServe(() => ({ starter: async () => SessionId.parse('the-session-that-started-this-one') }), { device: async () => testDevice })
  let pieces = 0
  const { served } = await headless(serve, (fake) => {
    fake.fakes.http.stream = async function* (url, init) {
      const answer = await serve.fetch(url, init)
      for (let at = 0; at < answer.text.length; at += 7) {
        pieces += 1
        yield { text: answer.text.slice(at, at + 7) }
      }
      return { ...answer, text: '' }
    }
  })
  pieces = 0

  const starter = await served.answer({ to: 'cmod', method: conversationMethods.starter, input: { pid: 5 }, caller: 'demo' })

  expect(starter?.value).toBe('the-session-that-started-this-one')
  expect(pieces).toBeGreaterThan(1)
})

test('closing the connection cancels the open poll', async () => {
  const signals: AbortSignal[] = []
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  const { served, fake } = await headless(serve, (fake) => {
    fake.fakes.http.stream = async function* (url, init, options) {
      if (options?.signal !== undefined) signals.push(options.signal)
      const answer = await serve.fetch(url, init)
      yield { text: answer.text }
      return { ...answer, text: '' }
    }
  })

  await served.close()
  await fake.settle()

  expect(signals.at(-1)?.aborted).toBe(true)
})

test('a poll that fails makes the session connect to cmod serve again', async () => {
  const serve = fakeServe(() => ({}), { device: async () => testDevice })
  let connects = 0
  let hasFailed = false
  await headless(serve, (fake) => {
    fake.fakes.clock.after = (ms, run) => {
      const timer = setTimeout(run, ms === 1000 ? 0 : ms)
      return { cancel: () => clearTimeout(timer) }
    }
    fake.fakes.http.fetch = async (url, init) => {
      if (url.endsWith('/connect')) connects += 1
      return serve.fetch(url, init)
    }
    fake.fakes.http.stream = async function* (url, init) {
      if (!hasFailed) {
        hasFailed = true
        throw new Error('the stream broke')
      }
      const answer = await serve.fetch(url, init)
      yield { text: answer.text }
      return { ...answer, text: '' }
    }
  })

  expect(connects).toBe(2)
})

const reopened = async (stored: 'first context' | 'second context' | 'unread') => {
  const fake = fakeClaude({ name: 'cmod', root: '/plugins/cmod' })
  const router = createRouter()
  fake.fakes.fs = fakeFiles({})
  fake.fakes.process.spawn = () => printed('[]')
  fake.fakes.session.messages = async () => [{ role: 'user', text: 'The first message.', toolUses: [] }]
  fake.fakes.http.fetch = fakeServe(() => ({
    read: async (_session, part) => {
      if (part !== 'state') return []
      if (stored === 'unread') throw new Error('unreadable')
      return { ...emptyConversation(SessionId.parse('mine')), context: stored === 'first context' ? 1 : 2 }
    },
  }), { device: async () => testDevice }).fetch
  serveConversations({ claude: fake.claude, router, store: '/store', project: () => '/work/app', report: () => {}, clear: () => {} })
  const isDrawn = async () => {
    let drawn = false
    await router.dispatch('ui.render', { surface: 'terminal', component: 'UserMessage', requestId: 'r1', props: { text: 'The first message.', origin: { kind: 'unclassified' }, isExpanded: false } } as never, async () => {
      drawn = true
      return {} as never
    })
    return drawn
  }
  const enter = async () => {
    await router.dispatch('classic.SessionStart', { session_id: 'mine', source: 'resume' } as never, async () => ({}))
    await fake.settle()
  }
  const redraws = () => fake.calls.filter(({ call }) => call === 'ui.invalidate').length
  return { isDrawn, enter, redraws }
}

test('a reopened conversation that was never compacted draws its first prompt', async () => {
  const { isDrawn, enter } = await reopened('first context')
  await enter()

  expect(await isDrawn()).toBe(true)
})

test("a reopened conversation that was compacted keeps a mod's summary hidden", async () => {
  const { isDrawn, enter } = await reopened('second context')
  await enter()

  expect(await isDrawn()).toBe(false)
})

test('a reopened conversation whose context cannot be read draws its first prompt', async () => {
  const { isDrawn, enter } = await reopened('unread')
  await enter()

  expect(await isDrawn()).toBe(true)
})

test('a summary drawn before the reopened session was read is drawn again, and hidden', async () => {
  const { isDrawn, enter, redraws } = await reopened('second context')
  const before = await isDrawn()
  const drawnBefore = redraws()
  await enter()

  expect([before, redraws() > drawnBefore, await isDrawn()]).toEqual([true, true, false])
})
