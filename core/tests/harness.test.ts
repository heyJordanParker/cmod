import { expect, test } from 'bun:test'
import { createModRuntime, type HarnessSession, type HarnessUi } from '../src/harness.js'
import { defineMod } from '../src/mod.js'
import { testMod } from '../src/testing.js'
import { claudeCodeOf } from '../src/claude-code/testing/claude-code.js'

const unfaked = (path: string) => () => {
  throw new Error(`${path} has no fake answer.`)
}

function fakeSession(): HarnessSession {
  const started = Date.parse('2026-12-17T10:00:00Z')
  return {
    plugin: { name: 'demo', root: '/test/plugins/demo' },
    process: { run: unfaked('process.run'), spawn: unfaked('process.spawn'), hookEnv: async () => ({}) },
    fs: { read: unfaked('fs.read'), write: unfaked('fs.write'), list: async () => [], exists: async () => false, stat: unfaked('fs.stat') },
    http: { fetch: unfaked('http.fetch'), stream: unfaked('http.stream') },
    settings: { read: async () => ({}) },
    config: { list: async () => [] },
    store: { get: async () => undefined, set: async () => {}, delete: async () => {}, keys: async () => [] },
    clock: { now: async () => started, after: () => ({ cancel() {} }), every: () => ({ cancel() {} }) },
    session: {
      id: async () => 'test-session',
      root: async () => '/test/project',
      cwd: async () => '/test/project',
      model: async () => 'sonnet',
      usage: async () => ({ startedAt: started }),
      surfaces: async () => ['terminal'],
      isInteractive: async () => true,
      version: async () => '2.1.330',
      info: async () => ({ transcriptPath: '/test/transcript.jsonl' }),
      messages: unfaked('session.messages'),
      append: unfaked('session.append'),
      send: unfaked('session.send'),
    },
    prompt: { submit: unfaked('prompt.submit'), read: unfaked('prompt.read'), fill: unfaked('prompt.fill') },
    turn: { abort: unfaked('turn.abort') },
    model: { complete: unfaked('model.complete') },
    command: { register: async (command: { name: string }) => ({ command: command.name }), list: async () => [], run: unfaked('command.run') },
    tool: { register: async (tool: { name: string }) => ({ tool: tool.name }), list: async () => [], call: unfaked('tool.call') },
    agent: { list: async () => [], spawn: unfaked('agent.spawn'), call: unfaked('agent.call') },
    env: {
      home: async () => '/home/test',
      dataHome: async () => undefined,
      cacheHome: async () => undefined,
      configHome: async () => undefined,
      browser: async () => undefined,
      sshConnection: async () => undefined,
      display: async () => undefined,
      waylandDisplay: async () => undefined,
      terminal: async () => ({}),
    },
    device: { read: async () => ({ id: '5f0e8c2a9b7d4e31a6c4d2b0e8f71a93', name: 'test-computer', os: 'linux', arch: 'x64' }) },
    cmod: { call: unfaked('cmod.call') },
  } as unknown as HarnessSession
}

const ui: HarnessUi = {
  log() {},
  warn() {},
  notice() {},
  toast() {},
  invalidate() {},
  ask: unfaked('ui.ask'),
  open: unfaked('ui.open'),
  close: unfaked('ui.close'),
  panes: async () => [],
  scroll: unfaked('ui.scroll'),
  copy: unfaked('ui.copy'),
  focus: unfaked('ui.focus'),
  resolve: unfaked('ui.resolve'),
}

const answering = <Answer>(answer: Answer) => Object.assign(async () => answer, { signal: new AbortController().signal })

test('a definition answers prompt, toolCall, and turnEnd through createModRuntime as it does through registerMod on the Claude Code test kit', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  const kit = claudeCodeOf(tested)
  const kitPrompt = await kit.fire('UserPromptSubmit', { prompt: 'hello world' }, { additionalContext: ['below'] })
  const kitTool = await kit.fire('tool.call', { tool: 'Read', tool_use_id: 'toolu_1', file_path: 'a.ts' } as never, { deny: 'below says no' } as never)
  const kitStop = await kit.fire('Stop', { stop_hook_active: false, last_assistant_message: 'done' }, { decision: 'block', reason: 'below blocks' } as never)

  const runtime = createModRuntime(fakeSession(), defineMod({ name: 'demo', setup() {} }), ui)
  await runtime.sessionStart('session.start', { source: 'startup' } as never, answering({}) as never)
  await runtime.sessionStart('classic.SessionStart', { session_id: 'test-session', source: 'startup' } as never, answering({}))
  const prompt = await runtime.prompt('classic.UserPromptSubmit', { session_id: 'test-session', prompt: 'hello world' } as never, answering({ additionalContext: ['below'] }))
  const tool = await runtime.toolCall('tool.call', { tool: 'Read', tool_use_id: 'toolu_1', file_path: 'a.ts' }, answering({ deny: 'below says no' }))
  const stop = await runtime.turnEnd('classic.Stop', { session_id: 'test-session', stop_hook_active: false, last_assistant_message: 'done' } as never, answering({ decision: 'block', reason: 'below blocks' }))

  expect(prompt).toEqual(kitPrompt as never)
  expect(tool).toEqual(kitTool as never)
  expect(stop).toEqual(kitStop as never)
})
