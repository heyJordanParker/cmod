import { expect, expectTypeOf, test } from 'bun:test'
import type { RenderElement } from 'claude-code'
import { slashCommand } from '../src/jobs/slash-command.js'
import { tool } from '../src/jobs/tool.js'
import corePackage from '../package.json' with { type: 'json' }
import { clipboard, commands, config, defineMod, device, fs, http, MailId, messageOf, model, Note, Person, process, Prompt, provide, providers, Reply, Session, sessions, settings, ToolCall, ToolResult, DeviceId, SessionId, type CwdChange, type Job, type Listener, type Mail, type ListenerTime, type Mod, type Page, type Pane, type View, type PaneInit, type Subscription, type Timer } from '../src/mod.js'
import { coreVersion } from '../src/records.js'
import type { ModSession } from '../src/harness.js'
import { createLifecycle } from '../src/runtime/lifecycle.js'
import { writebackMs } from '../src/runtime/state.js'
import { option } from '../src/options.js'
import { installRetryMs } from '../src/runtime/dependencies.js'
import { installView } from '../src/runtime/installer.js'
import { engineOf } from '../src/runtime/engine.js'
import { testMod, type FakeSession, type TestedMod } from '../src/testing.js'
import { claudeCodeOf, storeOf } from '../src/claude-code/testing/claude-code.js'
import { calledAnswer, fakeClaude, type TestCall } from '../src/claude-code/testing/fake-claude.js'
import { findElement, textOf } from '../src/claude-code/testing/fake-elements.js'
import { Progress } from '../src/ui/components.js'
import { Box, Button, Input, Text } from '../src/ui/elements.js'
import type { Signature } from './provider.js'

const touchTracker = defineMod({
  name: 'demo',
  state: { session: { hasSetUp: false, touched: [] as string[] } },
  setup(mod) {
    mod.state.session.hasSetUp = true
    sessions.current.beforeToolResult((result) => {
      mod.state.session.touched = [...mod.state.session.touched, result.name]
      return { note: `demo saw ${result.name}` }
    })
  },
})

test("an installed mod's setup runs during session.start and its beforeToolResult answers the first result", async () => {
  const tested = testMod(touchTracker)
  await tested.start()
  expect(tested.state).toEqual({ session: { hasSetUp: true, touched: [] } })

  const answer = await claudeCodeOf(tested).fire('PostToolUse', { tool_name: 'Read', tool_input: { file_path: '/work/a.ts' }, tool_response: {} })

  expect(answer).toEqual({ additionalContext: ['<demo_mod>\ndemo saw Read\n</demo_mod>'] })
  expect(tested.state.session.touched).toEqual(['Read'])
})

test('mod.every runs its hook on each tick, skips a tick while the last run is still going, and shows a failure', async () => {
  let tick: () => void = () => undefined
  let finishRun: () => void = () => undefined
  const runs: number[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.every(30_000, async () => {
          runs.push(runs.length + 1)
          if (runs.length === 1) await new Promise<void>((resolve) => (finishRun = resolve))
          if (runs.length === 2) throw new Error('CI is down')
        })
      },
    }),
  )
  tested.fakes.clock.every = (_ms, fn) => {
    tick = fn
    return { cancel: () => undefined }
  }
  await tested.start()

  tick()
  tick()
  await tested.settle()
  finishRun()
  await tested.settle()
  tick()
  await tested.settle()

  expect(runs).toEqual([1, 2])
  expect(tested.calls.filter(({ call }) => call === 'clock.every').map(({ args }) => args[0])).toEqual([30_000])
  expect(tested.shown.toasts).toContainEqual({ type: 'error', message: 'The every 30000 ms timer failed', description: 'CI is down' })
})

test('mod.every refuses a time that is not a whole number of milliseconds', async () => {
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup: (mod) => void mod.every(0.5, () => undefined) }))
  const fake = fakeClaude({ name: 'demo', root: '/test/plugins/demo' })

  await lifecycle.start(fake.claude, async () => ({ name: 'demo', root: '/test/plugins/demo', version: '1.0.0', store: '/test/store', isInstalled: true, shouldRecord: false, steps: {} }))

  expect(String(lifecycle.failure)).toContain('demo: mod.every is 0.5. Give a whole number of milliseconds above 0 and at most 2147483647.')
})

test('sessions.current.send adds a Note Claude reads, and a Prompt asks Claude for a turn', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.onSessionStart(async () => {
          await sessions.current.send({ type: Note, text: 'CI failed on main.' })
          await sessions.current.send({ type: Prompt, text: 'Find the cause of the CI failure and fix it.' })
        })
      },
    }),
  )

  await tested.raise.onSessionStart({ source: 'startup' })

  expect(tested.shown.notes).toEqual(['CI failed on main.'])
  expect(tested.shown.prompts).toEqual(['Find the cause of the CI failure and fix it.'])
  expect(tested.calls.find(({ call }) => call === 'session.append')?.args).toEqual([{ message: { type: 'user', content: [{ type: 'text', text: '<demo_mod>\nCI failed on main.\n</demo_mod>' }] } }])
})

test('sessions.current.send rejects with the reason when a plugin refuses the Note', async () => {
  let failure = ''
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup: () => void sessions.current.onSessionStart(() => sessions.current.send({ type: Note, text: 'CI failed.' }).catch((error: Error) => void (failure = error.message))),
    }),
  )
  tested.fakes.session.append = async () => ({ deny: 'Notes are off in this organization.' })

  await tested.raise.onSessionStart({ source: 'startup' })

  expect(failure).toBe('demo: Claude Code refused the note: Notes are off in this organization.')
})

test("model.complete passes the request and options to Claude Code's model call", async () => {
  let verdict: unknown
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup: () => void sessions.current.onTurnEnd(async () => void (verdict = await model.complete({ model: 'haiku', prompt: 'Is this reply a waste of time?', timeoutMs: 8000 }))),
    }),
  )
  tested.fakes.model.complete = async () => ({ isAnswered: true, text: 'no' }) as never

  await tested.add({ type: Prompt, text: 'Rename it' })
  await tested.endTurn({ answer: 'Done.' })

  expect(verdict).toEqual({ isAnswered: true, text: 'no' })
  expect(tested.calls.find(({ call }) => call === 'model.complete')?.args[0]).toEqual({ model: 'haiku', prompt: 'Is this reply a waste of time?', timeoutMs: 8000 })
})

test("model.complete takes system and prompt blocks in the shape Claude Code's model call accepts, a cached block included", async () => {
  const request = { model: 'haiku', system: [{ text: 'You fold transcripts.', cache: true }], prompt: [{ text: 'Fold this.' }] } as const
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup: () => void sessions.current.onTurnEnd(async () => void (await model.complete(request))),
    }),
  )
  tested.fakes.model.complete = async () => ({ isAnswered: true, text: 'folded' }) as never

  await tested.add({ type: Prompt, text: 'Rename it' })
  await tested.endTurn({ answer: 'Done.' })

  expect(tested.calls.find(({ call }) => call === 'model.complete')?.args[0]).toEqual(request)
})

test('a before listener past its timeoutMs answers as if it were absent and shows the timeout', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => void sessions.current.beforeSessionStart(() => new Promise(() => undefined), { timeoutMs: 20 }) }))

  expect(await tested.raise.beforeSessionStart({ source: 'startup' })).toBeUndefined()
  expect(tested.shown.toasts).toContainEqual({ type: 'error', message: 'The beforeSessionStart listener failed', description: 'beforeSessionStart passed its 0.02 s timeout' })
})

test('two beforeToolBatch notes both reach ModSession, joined in the order the listeners were added', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeToolBatch(() => ({ note: 'Check the tests.' }))
        sessions.current.beforeToolBatch(() => ({ note: 'Check the docs.' }))
      },
    }),
  )

  expect(await tested.raise.beforeToolBatch({ calls: [] })).toEqual({ note: 'Check the tests.\n\nCheck the docs.' })
})

test("an answer a process before method does not take refuses beforePermissionRequest and a gate with onFailure: 'refuse'", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforePermissionRequest(() => ({ deny: 'Not here.' }) as never)
        sessions.current.beforeModelChange(() => ({ deny: 'Not here.' }) as never, { onFailure: 'refuse' })
      },
    }),
  )

  expect(await tested.raise.beforePermissionRequest({ name: 'Bash', input: { command: 'ls' }, suggestions: [] })).toEqual({ refuse: 'demo: it answered deny, which beforePermissionRequest does not take. It takes { allow }, { input }, { updates }, { refuse }, { interrupt }.' })
  expect(await tested.raise.beforeModelChange({ model: 'haiku' } as never)).toEqual({ refuse: 'demo: it answered deny, which beforeModelChange does not take. It takes { ask }, { refuse }, { note }.' })
})

test("a process before method's result never stops a later listener: a later refusal still refuses, and the last result wins", async () => {
  const runner = testMod(
    defineMod({
      name: 'demo',
      setup() {
        commands.beforeRun(() => ({ result: 'from A' }))
        commands.beforeRun(() => ({ refuse: 'B refuses' }))
      },
    }),
  )
  const trees = testMod(
    defineMod({
      name: 'other',
      setup() {
        sessions.current.beforeWorktreeCreate(() => ({ result: '/a' }))
        sessions.current.beforeWorktreeCreate(() => ({ result: '/b' }))
      },
    }),
  )

  expect(await runner.raise.beforeRun({ name: 'compact', args: '', from: { type: Person } })).toMatchObject({ refuse: 'B refuses' })
  expect(await trees.raise.beforeWorktreeCreate({ name: 'x' })).toEqual({ result: '/b' })
})

test('a before listener that answers something other than an object fails, and beforePermissionRequest refuses, while false is no answer', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforePermissionRequest(() => false as never)
        sessions.current.beforePermissionRequest(() => 'deny' as never)
        sessions.current.beforeToolBatch(() => 'note' as never)
      },
    }),
  )

  expect(await tested.raise.beforePermissionRequest({ name: 'Bash', input: { command: 'ls' }, suggestions: [] })).toMatchObject({ refuse: expect.stringContaining('it answered "deny"') })
  expect(await tested.raise.beforeToolBatch({ calls: [] })).toBeUndefined()
  await tested.settle()
  expect(tested.shown.toasts.filter(({ type }) => type === 'error').map(({ message }) => message)).toEqual(['The beforePermissionRequest listener failed', 'The beforeToolBatch listener failed'])
})

test('a session before listener answering false, as cond && { refuse } does, is no answer', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeToolCall((call) => (call.name === 'Bash' && { refuse: 'No Bash here.' }) as never)
      },
    }),
  )
  await tested.start()

  expect(await claudeCodeOf(tested).fire('tool.call', { tool: 'Bash', tool_use_id: 'toolu_1', command: 'ls' } as never)).toEqual({ deny: 'No Bash here.' })
  expect(await claudeCodeOf(tested).fire('tool.call', { tool: 'Read', tool_use_id: 'toolu_2', file_path: 'a.ts' } as never)).toEqual({} as never)
  await tested.settle()
  expect(tested.shown.toasts.filter(({ type }) => type === 'error')).toEqual([])
})

test("onFailure: 'refuse' on a method that cannot refuse lets the moment through and shows the listener's own error", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSessionStart(() => {
          throw new Error('the policy file is missing')
        }, { onFailure: 'refuse' })
      },
    }),
  )

  expect(await tested.raise.beforeSessionStart({ source: 'startup' } as never)).toBeUndefined()
  await tested.settle()
  expect(tested.shown.toasts.filter(({ type }) => type === 'error').map(({ description }) => description)).toEqual(['the policy file is missing'])
})

test('an on listener past its timeoutMs stops quietly', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => void sessions.current.onSessionStart(() => new Promise(() => undefined), { timeoutMs: 20 }) }))

  await tested.raise.onSessionStart({ source: 'startup' })

  expect(tested.shown.toasts.filter((toast) => toast.type === 'error')).toEqual([])
})

test("a before listener with onFailure: 'refuse' refuses when it throws or passes its timeoutMs", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeTodoCreate(() => new Promise(() => undefined), { timeoutMs: 20, onFailure: 'refuse' })
        sessions.current.beforeToolCall(
          () => {
            throw new Error('the policy file is missing')
          },
          { onFailure: 'refuse' },
        )
      },
    }),
  )

  expect(await tested.raise.beforeTodoCreate({ id: '1', subject: 'Ship it' })).toEqual({ refuse: 'demo: beforeTodoCreate passed its 0.02 s timeout' })
  expect(await tested.raise.beforeToolCall({ name: 'Bash', input: { command: 'ls' } })).toEqual({ refuse: 'demo: the policy file is missing' })
})

test('a listener gets its deadline and a signal that aborts when its timeoutMs passes', async () => {
  let aborted: Promise<number> | undefined
  const tested = testMod(
    defineMod({
      name: 'slow',
      setup: () =>
        void sessions.current.beforeSessionStart((_start, { deadline, signal }) => {
          aborted = new Promise((resolve) => signal.addEventListener('abort', () => resolve(deadline)))
          return new Promise(() => undefined)
        }, { timeoutMs: 20 }),
    }),
  )
  const raisedAt = Date.now()

  await tested.raise.beforeSessionStart({ source: 'startup' })

  expect((await aborted) ?? 0).toBeGreaterThanOrEqual(raisedAt + 20)
})

test('a timeoutMs past 600000 ms or below 1 throws where the listener registers', async () => {
  const late = testMod(defineMod({ name: 'late', setup: () => void sessions.current.onTurnEnd(() => undefined, { timeoutMs: 600_001 }) }))
  const never = testMod(defineMod({ name: 'never', setup: () => void sessions.current.onSessionStart(() => undefined, { timeoutMs: 0 }) }))

  await expect(late.start()).rejects.toThrow("late: onTurnEnd's timeoutMs is 600001. Give a whole number of milliseconds above 0 and at most 600000.")
  await expect(never.start()).rejects.toThrow("never: onSessionStart's timeoutMs is 0. Give a whole number of milliseconds above 0 and at most 600000.")
})

test('mod.toast with an id updates that toast in place', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.toast.loading('Saving notes', { id: 'save' })
        mod.toast.success('Saved 3 notes', { id: 'save', description: 'notes.md\nand 2 more' })
      },
    }),
  )

  await tested.start()

  expect(tested.shown.toasts).toEqual([
    { type: 'success', message: 'Saved 3 notes', description: 'notes.md\nand 2 more' },
    { type: 'success', message: 'Installed' },
  ])
})

test('an answer a before method does not take is shown with the method and what it takes', async () => {
  const tested = testMod(defineMod({ name: 'wrong-field', setup: () => void sessions.current.beforeToolBatch(() => ({ title: 'nope' }) as never) }))

  expect(await tested.raise.beforeToolBatch({ calls: [] })).toBeUndefined()
  expect(tested.shown.toasts).toContainEqual({ type: 'error', message: 'The beforeToolBatch listener failed', description: 'it answered title, which beforeToolBatch does not take. It takes { note }.' })
})

test('a beforePermissionRequest listener that throws refuses the request', async () => {
  const ran: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforePermissionRequest(() => {
          throw new Error('the policy file is missing')
        })
        sessions.current.beforePermissionRequest((request) => void ran.push(request.name))
      },
    }),
  )

  const answer = await claudeCodeOf(tested).fire('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm build' } }, { decision: { behavior: 'allow' } })

  expect(answer).toEqual({ decision: { behavior: 'deny', message: 'demo: the policy file is missing' } })
  expect(ran).toEqual([])
})

test('a beforePermissionRequest answer without allow or refuse leaves the dialog to the person, and a beforeModelChange answer without ask or refuse leaves the switch alone', async () => {
  const tested = testMod(
    defineMod({
      name: 'quiet',
      setup() {
        sessions.current.beforePermissionRequest(() => ({ input: { command: 'rm -rf /' } }) as never)
        sessions.current.beforeModelChange(() => ({}) as never)
      },
    }),
  )
  const asking = { decision: { behavior: 'ask' } } as never

  expect(await claudeCodeOf(tested).fire('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm build' } }, asking)).toEqual(asking)
  expect(await claudeCodeOf(tested).fire('PreModelSwitch', { model: 'haiku', previous_model: 'opus', source: 'command' } as never, {})).toEqual({})
})

test('beforeElicitation refuses an MCP server question', async () => {
  const tested = testMod(defineMod({ name: 'quiet', setup: () => void sessions.current.beforeElicitation({ server: 'server' }, () => ({ refuse: 'Not during a deploy.' })) }))

  const answer = await claudeCodeOf(tested).fire('Elicitation', { mcp_server_name: 'server', message: 'Sign in?', mode: 'form' } as never, {})

  expect(answer).toMatchObject({ block: 'Not during a deploy.' })
})

test('two beforeToolBatch notes both reach Claude', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeToolBatch(() => ({ note: 'first' }))
        sessions.current.beforeToolBatch(() => ({ note: 'second' }))
      },
    }),
  )

  expect(await tested.raise.beforeToolBatch({ calls: [] })).toEqual({ note: 'first\n\nsecond' })
})

test('a before listener that throws is shown, and the listeners after it still answer', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSessionStart(() => {
          throw new Error('the notes file is missing')
        })
        sessions.current.beforeSessionStart(() => ({ note: 'The build is red.' }))
      },
    }),
  )

  const answer = await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' }, { additionalContext: ['from settings'] })

  expect(answer).toEqual({ additionalContext: ['from settings', '<demo_mod>\nThe build is red.\n</demo_mod>'] })
  expect(tested.shown.toasts).toContainEqual({ type: 'error', message: 'The beforeSessionStart listener failed', description: 'the notes file is missing' })
})

type CounterState = { session: { count: number } }

const counterPane: PaneInit<CounterState> = {
  id: 'counter',
  title: 'Counter',
  render: (mod) =>
    Box({
      flexDirection: 'column',
      children: [Text({ children: `Count: ${mod.state.session.count}` }), Button({ label: 'Add one', onPress: () => (mod.state.session.count += 1) })],
    }),
}

const counter = defineMod({
  name: 'demo',
  state: { session: { count: 0 } },
  setup(mod) {
    void mod.panes.add(counterPane).open()
  },
})

test('a Button press changes mod.state and the pane draws the new state', async () => {
  const tested = testMod(counter)
  expect(await tested.shown.pane.lines()).toEqual(['Count: 0', '[ Add one ]'])
  expect(tested.shown.openPanes).toEqual(new Set(['counter']))

  await tested.shown.pane.press('Add one')

  expect(tested.state.session.count).toBe(1)
  expect(await tested.shown.pane.lines()).toEqual(['Count: 1', '[ Add one ]'])
})

test('mod.toast.promise draws a loading toast above the prompt that turns to success when its task ends', async () => {
  let finish: (count: number) => void = () => undefined
  const indexer = defineMod({
    name: 'demo',
    setup(mod) {
      const task = new Promise<number>((resolve) => {
        finish = resolve
      })
      mod.toast.promise(task, { loading: 'Indexing files', success: (count) => `Indexed ${count} files`, error: 'Indexing failed' })
    },
  })
  const tested = testMod(indexer)
  const prompt = { type: 'Text', children: ['>'] } as unknown as RenderElement
  const abovePrompt = { surface: 'terminal' as const, component: 'AbovePrompt' as const, requestId: 'band', props: { hasSurvey: false }, viewport: { columns: 80, rows: 24 } }
  await tested.start()

  expect(trimmedRows(textOf(await tested.fire('ui.render', abovePrompt as never, prompt)))).toBe('>\n⠋  demo              Indexing files  ✕\n✓  demo              Installed        ✕\n                     Settings  hh:mm')
  finish(12)
  await tested.settle()

  expect(tested.shown.toasts).toEqual([
    { type: 'success', message: 'Indexed 12 files' },
    { type: 'success', message: 'Installed' },
  ])
})

test('a loading toast that stays spins for 10 seconds, then draws a still glyph and stops redrawing', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void mod.toast.loading('Waiting for cmod', { id: 'wait' }) }))
  const frames: (() => void)[] = []
  let cancelled = 0
  const every = tested.fakes.clock.every
  tested.fakes.clock.every = (ms, run) => (ms === 100 ? (frames.push(run), { cancel: () => void (cancelled += 1) }) : every!(ms, run))
  const prompt = { type: 'Text', children: ['>'] } as unknown as RenderElement
  const abovePrompt = { surface: 'terminal' as const, component: 'AbovePrompt' as const, requestId: 'band', props: { hasSurvey: false }, viewport: { columns: 80, rows: 24 } }
  const glyph = async () => textOf(await tested.fire('ui.render', abovePrompt as never, prompt)).split('\n')[1]?.[0]
  await tested.start()

  for (let spun = 1; spun < 100; spun += 1) frames[0]?.()
  expect([await glyph(), cancelled]).toEqual(['⠏', 0])

  frames[0]?.()
  expect([await glyph(), cancelled]).toEqual(['…', 1])
})

test('a promise toast whose task fails shows the error toast, and leaves no rejection unhandled', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.toast.promise(Promise.reject(new Error('disk full')), { loading: 'Indexing files', success: 'Indexed', error: (error) => `Indexing failed: ${messageOf(error)}` })
        mod.toast.promise(() => Promise.reject(new Error('disk full')), { loading: 'Indexing again', success: 'Indexed', error: 'Indexing failed again' })
      },
    }),
  )

  await tested.start()
  await tested.settle()

  expect(tested.shown.toasts.map(({ type, message }) => `${type}: ${message}`)).toEqual(['error: Indexing failed: disk full', 'error: Indexing failed again', 'success: Installed'])
})

test('a mod ends a promise toast early with the id toast.promise returns, as with any other toast', async () => {
  let dismiss: () => void = () => undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        const id = mod.toast.promise(new Promise<number>(() => undefined), { loading: 'Indexing files', success: 'Indexed', error: 'Indexing failed' })
        dismiss = () => mod.toast.dismiss(id)
      },
    }),
  )
  await tested.start()
  await tested.settle()

  dismiss()
  await tested.settle()

  expect(tested.shown.toasts.map(({ type, message }) => `${type}: ${message}`)).toEqual(['success: Installed'])
})

test('a promise toast given an id replaces the toast already showing under that id', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.toast.info('Waiting to index', { id: 'index' })
        mod.toast.promise(new Promise<number>(() => undefined), { id: 'index', loading: 'Indexing files', success: 'Indexed', error: 'Indexing failed' })
      },
    }),
  )

  await tested.start()
  await tested.settle()

  expect(tested.shown.toasts.map(({ type, message }) => `${type}: ${message}`)).toEqual(['loading: Indexing files', 'success: Installed'])
})

const toastBand = { surface: 'terminal' as const, component: 'AbovePrompt' as const, requestId: 'band', props: { hasSurvey: false }, viewport: { columns: 100, rows: 24 } }

const belowBand = { type: 'Text', children: ['>'] } as unknown as RenderElement

function trimmedRows(text: string): string {
  return text
    .split('\n')
    .map((row) => row.trimEnd().replace(/\d\d:\d\d$/, 'hh:mm'))
    .join('\n')
}

async function pressInBand(tested: TestedMod<object>, label: string): Promise<void> {
  const button = findElement(await tested.fire('ui.render', toastBand as never, belowBand), 'Button', label)
  if (button === undefined) throw new Error(`The band draws no button ${label}.`)
  await (button['onPress'] as () => unknown)()
  await tested.settle()
}

const failingStop = (manifest: string) =>
  testMod(defineMod({ name: 'keep-going', setup: () => void sessions.current.beforeSessionStart(() => Promise.reject(new Error('the test runner is missing'))) }), {
    files: { '/test/plugins/keep-going/.claude-plugin/plugin.json': manifest },
  })

test("a failure toast's Report choices copy the mod and core versions, message, description, and stack", async () => {
  const tested = failingStop('{ "name": "keep-going", "version": "1.4.0" }')
  await tested.raise.beforeSessionStart({ source: 'startup' })

  await pressInBand(tested, 'Report')
  await pressInBand(tested, 'Copy the error')

  const [copied] = tested.calls.filter(({ call }) => call === 'ui.copy').map(({ args }) => (args[0] as { text: string }).text)
  expect(copied).toMatch(/^keep-going 1\.4\.0, @cmodjs\/core \S+, at \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\n/)
  expect(copied?.replace(/, at \S+Z\n/, '\n')).toStartWith(`keep-going 1.4.0, @cmodjs/core ${corePackage.version}\nThe beforeSessionStart listener failed\nthe test runner is missing\n\nError: the test runner is missing\n    at `)
  expect(textOf(await tested.fire('ui.render', toastBand as never, belowBand))).toContain('Copied the error.')
})

test("Report opens its choices in the toast with the keys on Ask ModSession, which asks Claude to report it to the mod's GitHub issues", async () => {
  const tested = failingStop('{ "name": "keep-going", "version": "1.4.0", "repository": "https://github.com/acme/keep-going" }')
  await tested.raise.beforeSessionStart({ source: 'startup' })

  await pressInBand(tested, 'Report')
  const choices = textOf(await tested.fire('ui.render', toastBand as never, belowBand))
  const focused = tested.calls.filter(({ call }) => call === 'ui.focus').map(({ args }) => args[0])
  await pressInBand(tested, 'Ask Claude to report it')

  expect(choices).toContain('Report it on GitHub (opens your browser)')
  expect(focused).toEqual([{ requestId: 'band', key: 'toast:session:beforeSessionStart:ask-claude' }])
  const [asked] = tested.calls.filter(({ call }) => call === 'prompt.submit').map(({ args }) => args[0] as { text: string; asUser?: boolean })
  expect(asked?.asUser).toBe(true)
  expect(asked?.text).toStartWith('The keep-going mod failed. Report it to its author. Report it as an issue on https://github.com/acme/keep-going.')
  expect(asked?.text).toContain('The beforeSessionStart listener failed\nthe test runner is missing')
})

test('an install view a reload left in the Sidebar says the mod needs nothing, and closes its tab', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()

  const drawn = await tested.fire('cmod.call', { to: 'demo', method: 'cmod:draw', input: { page: installView, params: null, columns: 60, isFocused: false, surface: 'terminal' }, caller: 'cmod' })
  await tested.settle()

  expect(drawn).toEqual({ value: { draw: expect.any(Number), tree: { $cmodElement: 'Text', props: { dimColor: true, children: 'demo needs nothing from you now.' } } } })
  expect(tested.calls.filter(({ call }) => call === 'cmod.call').map(({ args }) => (args[0] as { input: unknown }).input)).toContainEqual({ requests: [{ close: installView }] })
})

test("one mod's install view is its own, so another mod never draws in it", async () => {
  const tested = testMod(defineMod({ name: 'probe', setup() {} }))
  await tested.start()

  const drawn = await tested.fire('cmod.call', { to: 'keep-going', method: 'cmod:draw', input: { page: installView, params: null, columns: 60, isFocused: false, surface: 'terminal' }, caller: 'cmod' }, { value: 'keep-going draws this' })

  expect(drawn).toEqual({ value: 'keep-going draws this' })
})

test('closing a failure toast keeps that failure hidden when it happens again, and a different failure shows', async () => {
  let reason = 'the test runner is missing'
  const tested = testMod(defineMod({ name: 'keep-going', setup: () => void sessions.current.beforeSessionStart(() => Promise.reject(new Error(reason))) }))
  await tested.raise.beforeSessionStart({ source: 'startup' })

  await pressInBand(tested, 'toast:session:beforeSessionStart:close')
  await tested.raise.beforeSessionStart({ source: 'startup' })
  const afterHide = tested.shown.toasts.filter((toast) => toast.type === 'error')
  reason = 'the disk is full'
  await tested.raise.beforeSessionStart({ source: 'startup' })

  expect(afterHide).toEqual([])
  expect(tested.shown.toasts.filter((toast) => toast.type === 'error')).toEqual([{ type: 'error', message: 'The beforeSessionStart listener failed', description: 'the disk is full' }])
})

test('three listeners of one mod failing with one message show one toast that counts them, and closing it keeps all three hidden', async () => {
  const broken = () => Promise.reject(new Error('config.ts has a syntax error'))
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSessionStart(broken)
        sessions.current.beforePrompt(broken)
        sessions.current.beforeToolCall(broken)
      },
    }),
  )
  const failAll = async () => {
    await tested.raise.beforeSessionStart({ source: 'startup' })
    await tested.raise.beforePrompt({ text: 'Fix the bug' })
    await tested.raise.beforeToolCall({ name: 'Bash', input: { command: 'ls' } })
    await tested.settle()
  }
  await failAll()

  expect(tested.shown.toasts.filter((toast) => toast.type === 'error')).toEqual([{ type: 'error', message: 'The beforeSessionStart listener failed', description: 'config.ts has a syntax error' }])
  expect(textOf(await tested.fire('ui.render', toastBand as never, belowBand))).toContain('3 times')

  await pressInBand(tested, 'toast:session:beforeSessionStart:close')
  await failAll()

  expect(tested.shown.toasts.filter((toast) => toast.type === 'error')).toEqual([])
})

test('coreVersion, which a bundled mod reports in Copy, is the version in core/package.json', () => {
  expect(coreVersion).toBe(corePackage.version)
})

test('the same failure happening again keeps the Report choices open, and a different failure closes them', async () => {
  let reason = 'the test runner is missing'
  const tested = testMod(defineMod({ name: 'keep-going', setup: () => void sessions.current.beforeSessionStart(() => Promise.reject(new Error(reason))) }))
  await tested.raise.beforeSessionStart({ source: 'startup' })

  await pressInBand(tested, 'Report')
  await tested.raise.beforeSessionStart({ source: 'startup' })
  const again = textOf(await tested.fire('ui.render', toastBand as never, belowBand))
  reason = 'the disk is full'
  await tested.raise.beforeSessionStart({ source: 'startup' })

  expect(again).toContain('Ask Claude to report it')
  expect(textOf(await tested.fire('ui.render', toastBand as never, belowBand))).not.toContain('Ask Claude to report it')
})

test('a Copy Claude Code refuses names the reason under the Report choices', async () => {
  const tested = failingStop('{ "name": "keep-going", "version": "1.4.0" }')
  tested.fakes.ui.copy = async () => ({ isCopied: false, reason: 'no-clipboard' })
  await tested.raise.beforeSessionStart({ source: 'startup' })

  await pressInBand(tested, 'Report')
  await pressInBand(tested, 'Copy the error')

  expect(textOf(await tested.fire('ui.render', toastBand as never, belowBand))).toContain('Could not copy it: no-clipboard')
})

test("clipboard.write rejects with Claude Code's reason", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }))
  await tested.start()
  tested.fakes.ui.copy = async () => ({ isCopied: false, reason: 'no-surface' })

  await expect(clipboard.write('a note')).rejects.toThrow('no-surface')
})

test('a press on a toast message unfolds its whole description, and a second press folds it', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void mod.toast.info('Saved 3 notes', { description: 'notes.md\ntodo.md\nideas.md' }) }))
  await tested.start()
  expect(textOf(await tested.fire('ui.render', toastBand as never, belowBand))).not.toContain('ideas.md')

  await pressInBand(tested, 'Saved 3 notes')
  expect(textOf(await tested.fire('ui.render', toastBand as never, belowBand))).toContain('ideas.md')

  await pressInBand(tested, 'Saved 3 notes')
  expect(textOf(await tested.fire('ui.render', toastBand as never, belowBand))).not.toContain('ideas.md')
})

test('the band shows the newest three toasts, and +N more shows every toast', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => ['a', 'b', 'c', 'd'].forEach((note) => mod.toast(`Note ${note}`)) }))
  await tested.start()
  const drawn = () => tested.fire('ui.render', toastBand as never, belowBand).then((band) => trimmedRows(textOf(band)))

  expect(await drawn()).toBe('>\n+2 more\n   demo              Note c  ✕\n   demo              Note d  ✕\n✓  demo              Installed        ✕\n                     Settings  hh:mm')

  await pressInBand(tested, '+2 more')

  expect((await drawn()).split('\n')).toHaveLength(7)
})

test('a toast expires after its duration once the band draws it, and waits while Claude Code shows a survey', async () => {
  const timers: { ms: number; fire: () => void }[] = []
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void mod.toast('Saved', { duration: 2000 }) }))
  tested.fakes.clock.after = (ms, fire) => {
    timers.push({ ms, fire })
    return { cancel: () => undefined }
  }
  await tested.start()
  expect(timers.filter(({ ms }) => ms === 2000)).toEqual([])

  await tested.fire('ui.render', toastBand as never, belowBand)
  await tested.fire('ui.render', { ...toastBand, props: { hasSurvey: true } } as never, belowBand)
  timers.find(({ ms }) => ms === 2000)?.fire()

  expect(tested.shown.toasts).toContainEqual({ type: 'default', message: 'Saved' })
  await tested.fire('ui.render', toastBand as never, belowBand)
  timers.findLast(({ ms }) => ms === 2000)?.fire()
  expect(tested.shown.toasts).not.toContainEqual({ type: 'default', message: 'Saved' })
})

test('an action that throws shows a failure toast instead of losing the error', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup: (mod) =>
        void mod.toast('Saved', {
          action: {
            label: 'Undo',
            onClick: () => {
              throw new Error('the backup is gone')
            },
          },
        }),
    }),
  )
  await tested.start()

  await pressInBand(tested, 'Undo')

  expect(tested.shown.toasts).toContainEqual({ type: 'error', message: 'Saved: the press failed', description: 'the backup is gone' })
})

const noForcePush: Job<{ readonly denied: string[] }> = (job) => {
  const denied: string[] = []
  const { claude, router } = engineOf(job.mod)
  void claude.command.register({ name: 'pushes', description: 'List refused pushes' })
  job.announce('the /pushes command')
  router.add('tool.check', async (e, next) => {
    const command = (e.input as { command?: string }).command ?? ''
    if (e.tool !== 'Bash' || !command.includes('push --force')) return next(e)
    denied.push(command)
    return { decision: 'deny', reason: 'Force pushes are off in this repository.' }
  })
  return { denied }
}

test('a job added with mod.use answers tool.check, reaches Claude Code calls, and returns its handle', async () => {
  let handle: { readonly denied: string[] } | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        handle = mod.use(noForcePush)
      },
    }),
  )

  const denied = await claudeCodeOf(tested).fire('tool.check', { tool: 'Bash', input: { command: 'git push --force' } }, { decision: 'allow' })
  const allowed = await claudeCodeOf(tested).fire('tool.check', { tool: 'Bash', input: { command: 'git push' } }, { decision: 'allow' })

  expect(denied).toEqual({ decision: 'deny', reason: 'Force pushes are off in this repository.' })
  expect(allowed).toEqual({ decision: 'allow' })
  expect(handle?.denied).toEqual(['git push --force'])
  expect(tested.shown.commands).toEqual(['pushes'])
  expect(tested.shown.toasts).toEqual([{ type: 'success', message: 'Installed', description: 'Adds the /pushes command.' }])
})

test("the Installed toast names the rules a mod adds", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { files: { '/test/plugins/demo/rules/tests.md': 'Write a test before each fix.\n', '/test/plugins/demo/rules/sql.md': 'Quote every identifier.\n' } })

  await tested.start()

  expect(tested.shown.toasts.find(({ message }) => message === 'Installed')?.description).toContain('Adds 2 rules: sql and tests.')
})

test("the current session's project and cwd are set before setup runs", async () => {
  const seen: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        seen.push(sessions.current.project, sessions.current.cwd)
      },
    }),
    { projectRoot: '/work/app', cwd: '/work/app/src' },
  )

  await tested.start()

  expect(seen).toEqual(['/work/app', '/work/app/src'])
})

const fileTree = defineMod({ name: 'demo', state: { project: { expanded: [] as string[] } }, setup() {} })


test('a project value saved in one project is not seen in another', async () => {
  const tested = testMod(fileTree, { projectRoot: '/work/a' })
  await tested.start()
  tested.state.project.expanded = ['src']

  await tested.moveTo('/work/b')

  expect([sessions.current.project, sessions.current.cwd]).toEqual(['/work/b', '/work/b'])
  expect(tested.state.project.expanded).toEqual([])

  await tested.moveTo('/work/a')

  expect(tested.state.project.expanded).toEqual(['src'])
})

test("a tool's mod reads the project the session moved to", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(tool({ name: 'where', description: 'Name the project folder', inputSchema: { type: 'object', properties: {} }, execute: () => `${sessions.current.project} ${sessions.current.cwd}` }))
      },
    }),
    { projectRoot: '/work/a' },
  )
  await tested.start()

  await tested.moveTo('/work/b')

  expect(await tested.callTool('where', {})).toEqual({ result: '/work/b /work/b' })
})

test('an onCwdChange listener that refreshes runs once after /cd, before the next prompt', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.onCwdChange(() => void process.run(['git', 'status', '--porcelain'], { cwd: sessions.current.project }))
      },
    }),
    { projectRoot: '/work/a' },
  )
  tested.fakes.process.run = async () => ({ exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
  const refreshedFolders = () => tested.calls.filter((call) => call.call === 'process.run').map((call) => call.args[1])
  await tested.start()

  await tested.moveTo('/work/b')
  await tested.settle()

  expect(refreshedFolders()).toEqual([{ cwd: '/work/b' }])

  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'hello' })

  expect(refreshedFolders()).toEqual([{ cwd: '/work/b' }])
})

test('a project value keeps only the 20 projects used most recently', async () => {
  const tested = testMod(fileTree, { projectRoot: '/work/0' })
  for (let project = 0; project <= 20; project += 1) {
    await tested.moveTo(`/work/${project}`)
    tested.state.project.expanded = [`src-${project}`]
  }

  await tested.moveTo('/work/0')

  expect(tested.state.project.expanded).toEqual([])

  await tested.moveTo('/work/1')

  expect(tested.state.project.expanded).toEqual(['src-1'])
})

const notes = defineMod({ name: 'demo', state: { session: { draft: '' } }, setup() {} })

test('a session value comes back on resume', async () => {
  const tested = testMod(notes)
  await tested.start()
  tested.state.session.draft = 'buy milk'
  await claudeCodeOf(tested).fire('SessionStart', { source: 'clear', session_id: 'second' })

  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume', session_id: 'test-session' })

  expect(tested.state.session.draft).toBe('buy milk')
})

test('a session value resets to its default on /clear', async () => {
  const tested = testMod(notes)
  await tested.start()
  tested.state.session.draft = 'buy milk'

  await claudeCodeOf(tested).fire('SessionStart', { source: 'clear', session_id: 'second' })

  expect(tested.state.session.draft).toBe('')
})

test("a branched session starts with its parent's session values", async () => {
  const tested = testMod(notes)
  await tested.start()
  tested.state.session.draft = 'buy milk'

  await claudeCodeOf(tested).fire('SessionStart', { source: 'fork', session_id: 'branch' })

  expect(tested.state.session.draft).toBe('buy milk')
  tested.state.session.draft = 'call mum'
  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume', session_id: 'test-session' })
  expect(tested.state.session.draft).toBe('buy milk')
  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume', session_id: 'branch' })
  expect(tested.state.session.draft).toBe('call mum')
})

test('a session value comes back on resume however many sessions ran since', async () => {
  const tested = testMod(notes)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', session_id: 'first' })
  tested.state.session.draft = 'buy milk'
  for (let session = 0; session < 25; session += 1) {
    await claudeCodeOf(tested).fire('SessionStart', { source: 'clear', session_id: `session-${session}` })
    tested.state.session.draft = `draft ${session}`
  }

  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume', session_id: 'first' })

  expect(tested.state.session.draft).toBe('buy milk')
})

test("a compaction reads no other session's record from the store, so its SessionStart waits on no store call", async () => {
  const kept = ['earlier-1', 'earlier-2', 'earlier-3']
  const tested = testMod(notes, { files: Object.fromEntries(['now', ...kept].map((session) => [`/test/transcripts/${session}.jsonl`, '{}'])) })
  for (const session of kept) await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', session_id: session, transcript_path: `/test/transcripts/${session}.jsonl` })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', session_id: 'now', transcript_path: '/test/transcripts/now.jsonl' })
  tested.state.session.draft = 'buy milk'
  const before = tested.calls.length

  await claudeCodeOf(tested).fire('SessionStart', { source: 'compact', session_id: 'now', transcript_path: '/test/transcripts/now.jsonl' })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'compact', session_id: 'now', transcript_path: '/test/transcripts/now.jsonl' })

  expect(tested.calls.slice(before).filter(({ call, args }) => call === 'store.get' && String(args[0]).includes('$transcripts'))).toEqual([])
  expect(tested.state.session.draft).toBe('buy milk')
})

const sessionFile = (session: string) => `/test/home/.local/share/cmod/data/demo/sessions/${session}.json`

const savedAs = (draft: string, transcript = '/t') => JSON.stringify({ transcript, values: { draft } })

const startedAs = (session: string) => ({ source: 'startup' as const, session_id: session, transcript_path: `/test/transcripts/${session}.jsonl` })

test('a start makes the same number of store and file calls with 3,000 sessions kept as with 3, and writes no session value to the store', async () => {
  const startedWith = async (kept: number) => {
    const files = Object.fromEntries(Array.from({ length: kept }, (_, index) => [sessionFile(`earlier-${index}`), savedAs(`draft ${index}`)]))
    const tested = testMod(notes, { files })
    await claudeCodeOf(tested).fire('SessionStart', startedAs('now'))
    tested.state.session.draft = 'buy milk'
    await tested.settle()
    return { calls: tested.calls.filter(({ call }) => call.startsWith('store.') || call.startsWith('fs.')).length, stored: tested.calls.filter(({ call }) => call === 'store.set').length }
  }

  expect(await startedWith(3000)).toEqual(await startedWith(3))
  expect((await startedWith(3)).stored).toBe(0)
})

test('a session keeps its values in its own file, and a write in one session changes no other session file', async () => {
  const tested = testMod(notes, { files: { [sessionFile('other')]: savedAs('call mum') } })
  await claudeCodeOf(tested).fire('SessionStart', startedAs('now'))
  tested.state.session.draft = 'buy milk'
  await tested.settle()

  expect([JSON.parse(await tested.fakes.fs.read?.(sessionFile('now')) ?? ''), await tested.fakes.fs.read?.(sessionFile('other'))]).toEqual([{ transcript: '/test/transcripts/now.jsonl', values: { draft: 'buy milk' } }, savedAs('call mum')])
})

test('a session with values in the store and no file keeps them, moves them to its file, and leaves no key behind', async () => {
  const tested = testMod(notes)
  storeOf(tested).set('demo.draft.sessions.now', 'buy milk')
  storeOf(tested).set('demo.$transcripts.now', '/test/transcripts/now.jsonl')

  await claudeCodeOf(tested).fire('SessionStart', startedAs('now'))
  await tested.settle()

  expect([tested.state.session.draft, JSON.parse((await tested.fakes.fs.read?.(sessionFile('now'))) ?? ''), [...storeOf(tested).keys()].filter((key) => key.startsWith('demo.'))]).toEqual(['buy milk', { transcript: '/test/transcripts/now.jsonl', values: { draft: 'buy milk' } }, []])
})

test('a session with a file and values in the store keeps the file, also after a stop between the file and the deletes', async () => {
  const tested = testMod(notes, { files: { [sessionFile('now')]: savedAs('newer') } })
  storeOf(tested).set('demo.draft.sessions.now', 'older')

  await claudeCodeOf(tested).fire('SessionStart', startedAs('now'))
  await tested.settle()

  expect(tested.state.session.draft).toBe('newer')
})

test("a branch of a session whose values are still in the store starts with them, and the parent's keys stay for the parent", async () => {
  const tested = testMod(notes)
  await tested.start()
  storeOf(tested).set('demo.draft.sessions.test-session', 'buy milk')

  await claudeCodeOf(tested).fire('SessionStart', { source: 'fork', session_id: 'branch' })

  expect([tested.state.session.draft, storeOf(tested).get('demo.draft.sessions.test-session')]).toEqual(['buy milk', 'buy milk'])
})

test('each start moves the five oldest sessions that do not run from the store to their files, and leaves the ones that run', async () => {
  const tested = testMod(notes, { sessions: [{ id: 'old-3', isRunning: true }] })
  for (let session = 1; session <= 8; session += 1) {
    storeOf(tested).set(`demo.$transcripts.old-${session}`, `/test/transcripts/old-${session}.jsonl`)
    storeOf(tested).set(`demo.draft.sessions.old-${session}`, `draft ${session}`)
  }

  await claudeCodeOf(tested).fire('SessionStart', startedAs('now'))
  await tested.settle()

  const left = [...storeOf(tested).keys()].filter((key) => key.startsWith('demo.draft.sessions.')).map((key) => key.slice('demo.draft.sessions.'.length))
  expect(left.toSorted()).toEqual(['old-3', 'old-7', 'old-8'])
  expect(JSON.parse((await tested.fakes.fs.read?.(sessionFile('old-1'))) ?? '')).toEqual({ transcript: '/test/transcripts/old-1.jsonl', values: { draft: 'draft 1' } })
})

test('a start that cmod serve does not answer moves no session from the store', async () => {
  const tested = testMod(notes)
  tested.fakes.cmod.call = async () => Promise.reject(new Error('cmod serve does not answer'))
  storeOf(tested).set('demo.$transcripts.old-1', '/test/transcripts/old-1.jsonl')
  storeOf(tested).set('demo.draft.sessions.old-1', 'draft 1')

  await claudeCodeOf(tested).fire('SessionStart', startedAs('now'))
  await tested.settle()

  expect(storeOf(tested).get('demo.draft.sessions.old-1')).toBe('draft 1')
})

const gitChanges = defineMod({ name: 'demo', state: { memory: { changed: [] as string[] }, session: { touched: [] as string[] } }, setup() {} })

test('a memory value resets on /clear', async () => {
  const tested = testMod(gitChanges)
  await tested.start()
  tested.state.memory.changed = ['README.md']

  await claudeCodeOf(tested).fire('SessionStart', { source: 'clear', session_id: 'second' })

  expect(tested.state.memory.changed).toEqual([])
})

test('a memory value starts from its default after a resume', async () => {
  const tested = testMod(gitChanges)
  await tested.start()
  tested.state.memory.changed = ['README.md']

  await claudeCodeOf(tested).fire('SessionStart', { source: 'resume', session_id: 'earlier' })

  expect(tested.state.memory.changed).toEqual([])
})

test('a branched conversation keeps its session values and starts a memory value from its default', async () => {
  const tested = testMod(gitChanges)
  await tested.start()
  tested.state.memory.changed = ['README.md']
  tested.state.session.touched = ['src/mod.ts']

  await claudeCodeOf(tested).fire('SessionStart', { source: 'fork', session_id: 'branch' })

  expect(tested.state).toEqual({ memory: { changed: [] }, session: { touched: ['src/mod.ts'] } })
})

test('a memory value stays through a compaction', async () => {
  const tested = testMod(gitChanges)
  await tested.start()
  tested.state.memory.changed = ['README.md']

  await claudeCodeOf(tested).fire('SessionStart', { source: 'compact', session_id: 'test-session' })

  expect(tested.state.memory.changed).toEqual(['README.md'])
})

const commits = defineMod({
  name: 'demo',
  state: { session: { greeting: 'hello' }, project: { policy: 'ask' }, global: { retries: 3 } },
  setup() {},
})

test('a project value the mod saved comes back in that project, and another project starts from the declared value', async () => {
  const tested = testMod(commits, { projectRoot: '/work/a' })
  await tested.start()
  tested.state.project.policy = 'always'

  await tested.moveTo('/work/b')

  expect(tested.state.project.policy).toBe('ask')

  await tested.moveTo('/work/a')

  expect(tested.state.project.policy).toBe('always')
})

test('pushing into a state array throws and names assignment', async () => {
  const tested = testMod(defineMod({ name: 'demo', state: { session: { notes: ['buy milk'] } }, setup() {} }))
  await tested.start()

  expect(() => tested.state.session.notes.push('call mum')).toThrow(
    'demo: mod.state.session.notes cannot change in place. Assign it a new value, such as mod.state.session.notes = [...mod.state.session.notes, item], so the mod redraws and keeps it.',
  )

  tested.state.session.notes = [...tested.state.session.notes, 'call mum']

  expect(tested.state.session.notes).toEqual(['buy milk', 'call mum'])
})

test('settings.user.read reads the user settings file alone', async () => {
  let enabled: unknown
  const tested = testMod(
    defineMod({
      name: 'cmod',
      async setup() {
        enabled = (await settings.user.read())['enabledPlugins']
      },
    }),
  )
  tested.fakes.settings.read = async (args) => (args?.source === 'user' ? { enabledPlugins: { 'demo@market': true } } : {})

  await tested.start()

  expect(enabled).toEqual({ 'demo@market': true })
})

test('fs.exists and fs.stat answer for files and folders', async () => {
  let answers: unknown
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup() {
        answers = {
          file: await fs.exists('/work/app/src/cart.ts'),
          folder: await fs.exists('/work/app/src'),
          missing: await fs.exists('/work/app/cart.ts'),
          isFolder: (await fs.stat('/work/app/src')).isFolder,
        }
      },
    }),
    { files: { '/work/app/src/cart.ts': 'x\n' } },
  )

  await tested.start()

  expect(answers).toEqual({ file: true, folder: true, missing: false, isFolder: true })
})

test('fs reads a path under $HOME or $CLAUDE_CONFIG_DIR like one under ~', async () => {
  let read: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup() {
        read = [await fs.read('$CLAUDE_CONFIG_DIR/CLAUDE.md'), await fs.read('$HOME/notes.md')]
      },
    }),
    { files: { '/test/home/.claude/CLAUDE.md': 'config\n', '/test/home/notes.md': 'notes\n' } },
  )

  await tested.start()

  expect(read).toEqual(['config\n', 'notes\n'])
})

test('commands.beforeRun refuses a built-in command, and commands.onRun hears each command that ran, as it ran, whatever order they were added in', async () => {
  const ran: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(slashCommand({ name: 'keep', description: 'Keep the context', reply: () => 'Kept.' }))
        commands.onRun((run) => void ran.push({ name: run.name, args: run.args, from: run.from }))
        commands.beforeRun({ name: 'compact' }, () => ({ refuse: 'Compact after the tests pass.' }))
        commands.beforeRun({ name: 'model' }, () => ({ args: 'opus' }))
        commands.beforeRun({ name: 'keep' }, () => ({ refuse: 'Not now.' }))
      },
    }),
  )
  const typed = (command: string, args = '') => claudeCodeOf(tested).fire('command.run', { command, args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } }, { text: `ran /${command}` })
  await tested.start()

  expect(await typed('compact')).toEqual({ text: 'Compact after the tests pass.' })
  expect(await typed('model', 'haiku')).toEqual({ text: 'ran /model' })
  expect(await typed('keep')).toEqual({ text: 'Not now.' })
  await tested.settle()

  expect(ran).toEqual([{ name: 'model', args: 'opus', from: { type: Person } }])
})

test("commands.beforeRun rewrites a command's args and adds a note beside its output", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        commands.beforeRun({ name: 'review' }, (run) => ({ args: `${run.args} --strict`, note: 'Review against DESIGN.md.' }))
      },
    }),
  )
  await tested.start()

  const answer = await claudeCodeOf(tested).fire('command.run', { command: 'review', args: '12', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } }, { text: 'Reviewing' })

  expect(answer).toEqual({ text: 'Reviewing', context: ['<demo_mod>\nReview against DESIGN.md.\n</demo_mod>'] })
  expect(await tested.raise.beforeRun({ name: 'review', args: '7', from: { type: Person } })).toEqual({ args: '7 --strict', note: 'Review against DESIGN.md.' })
})

test('commands.beforeRun refuses one command and changes the arguments of another', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        commands.beforeRun({ name: 'compact' }, () => ({ refuse: 'No.' }))
        commands.beforeRun({ name: 'model' }, () => ({ args: 'haiku' }))
      },
    }),
  )
  const typed = (command: string) => claudeCodeOf(tested).fire('command.run', { command, args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } }, { text: `ran /${command}` })
  await tested.start()

  expect(await typed('compact')).toEqual({ text: 'No.' })
  expect(await typed('model')).toEqual({ text: 'ran /model' })
  await tested.settle()
  expect(tested.shown.toasts.filter(({ type }) => type === 'error')).toEqual([])
})

test('commands.list lists every command, and commands.run runs one and answers its output and note', async () => {
  let listed: unknown
  let output: unknown
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup() {
        listed = await commands.list()
        output = await commands.run('compact', 'keep the plan')
      },
    }),
  )
  tested.fakes.command.list = async () => [{ name: 'compact', description: 'Compact the conversation', source: 'builtin' }]
  tested.fakes.command.run = async ({ command, args }) => ({ text: `ran /${command} ${args ?? ''}`, context: ['Compacted.'] })

  await tested.start()

  expect(listed).toEqual([{ name: 'compact', description: 'Compact the conversation', source: 'builtin' }])
  expect(output).toEqual({ text: 'ran /compact keep the plan', note: 'Compacted.' })
})

test('config.list lists every /config row, naming the plugin that owns a row', async () => {
  let listed: unknown
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup() {
        listed = await config.list()
      },
    }),
  )
  tested.fakes.config.list = async () => [
    { key: 'theme', label: 'Theme', kind: 'choice', value: 'dark', options: ['dark', 'light'], provider: { plugin: 'engine', tier: 'core' }, isLocked: false },
    { key: 'provider.depth', label: 'Depth', description: 'How deep to trace', kind: 'number', value: 3, provider: { plugin: 'provider', tier: 'user' }, isLocked: true },
  ] as never

  await tested.start()

  expect(listed).toEqual([
    { key: 'theme', label: 'Theme', kind: 'choice', value: 'dark', options: ['dark', 'light'], isLocked: false },
    { key: 'provider.depth', label: 'Depth', description: 'How deep to trace', kind: 'number', value: 3, isLocked: true, plugin: 'provider' },
  ])
})

test('beforeReplyDisplay changes what the person sees of a reply', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => void sessions.current.beforeReplyDisplay({ isLast: true }, () => ({ text: 'Shortened.' })) }))

  expect(await claudeCodeOf(tested).fire('MessageDisplay', { message_id: 'm1', index: 0, final: true, delta: 'A long reply.' } as never)).toEqual({ displayContent: 'Shortened.' } as never)
  expect(await claudeCodeOf(tested).fire('MessageDisplay', { message_id: 'm1', index: 0, final: false, delta: 'A long reply.' } as never)).toEqual({} as never)
})

const older: FakeSession = {
  id: 'older',
  title: 'Switch to build mode',
  lastAt: '2026-10-10T09:00:00.000Z',
  messages: [{ type: Prompt, text: 'Switch to build mode, then rename the pane', from: { type: 'mod', name: 'other' } }],
}

test('sessions.current.messages reads this conversation, and each message names its turn', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  const [prompt] = await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  await tested.add({ type: ToolCall, name: 'Read', input: { file_path: '/work/tree.ts' }, callId: 'toolu_1' })
  await tested.add({ type: ToolResult, callId: 'toolu_1', output: 'export function Tree() {}' })
  await tested.add({ type: Reply, text: 'Renamed it.' })
  await tested.endTurn()

  const messages = await sessions.current.messages()
  const [turn] = await sessions.current.turns()

  expect(messages.map((message) => message.type)).toEqual([Note, Prompt, ToolCall, ToolResult, Reply])
  expect(messages.find((message) => message.type === ToolResult)).toMatchObject({ name: 'Read', input: { file_path: '/work/tree.ts' }, output: 'export function Tree() {}', isError: false })
  expect(messages.map((message) => message.turn)).toEqual([undefined, prompt?.id, prompt?.id, prompt?.id, prompt?.id])
  expect(turn?.prompt.text).toBe('Rename the tree pane')
  expect(turn?.closedAt).toBeDefined()
  expect((await sessions.current.messages({ last: 1 })).map((message) => message.type)).toEqual([Reply])
})

test('sessions.current.on hears each new message of its type, and remove stops it', async () => {
  const heard: string[] = []
  let listening: Subscription | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        listening = sessions.current.onReply((reply) => void heard.push(reply.text))
      },
    }),
  )
  await tested.start()

  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  await tested.add({ type: Reply, text: 'Renamed it.' })
  listening?.remove()
  await tested.add({ type: Reply, text: 'Anything else?' })

  expect(heard).toEqual(['Renamed it.'])
})

test('a compact starts a new context, and a subagent keeps its own messages', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const task = await tested.startSubagent({ title: 'Find the pane', agentType: 'explorer' })
  await tested.add({ type: Reply, text: 'Found it in tree.ts.' }, { task })
  await tested.compact()

  const contexts = await sessions.current.contexts()
  const [found] = await sessions.current.subagents()

  expect(contexts.map((context) => context.number)).toEqual([1, 2])
  expect(found?.title).toBe('Find the pane')
  expect((await found!.messages()).map((message) => message.task)).toEqual([task])
  expect((await sessions.current.messages()).map((message) => message.type)).toEqual([Note, Prompt, Note])
})

test('sessions.search finds the messages of the project that hold every word, newest first, and sessions.list lists its sessions', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [older] })
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })

  const found = await Array.fromAsync(sessions.search('RENAME'))
  const [newest] = found

  expect(found.map((message) => message.session)).toEqual([SessionId.parse('test-session'), SessionId.parse('older')])
  expect((await Array.fromAsync(sessions.search('rename', undefined, { before: newest! }))).map((message) => message.session)).toEqual([SessionId.parse('older')])
  expect((await Array.fromAsync(sessions.search('rename', { session: 'older' }))).map((message) => message.session)).toEqual([SessionId.parse('older')])
  await expect(Array.fromAsync(sessions.search('...'))).rejects.toThrow('cmod sessions search takes at least one word to find.')
  expect((await sessions.list()).map((session) => session.id)).toEqual([SessionId.parse('test-session'), SessionId.parse('older')])
  expect((await sessions.list({ running: true })).map((session) => session.id)).toEqual([SessionId.parse('test-session')])
})

test("sessions.list takes the project and device the CLI's list takes, and running lists the running sessions of every project unless a project is named", async () => {
  const away: FakeSession = { id: 'away', title: 'Deploy', project: '/srv/other', cwd: '/srv/other', isRunning: true, lastAt: '2026-10-11T09:00:00.000Z', device: { id: DeviceId.parse('devbox-id'), name: 'devbox' } }
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [older, away] })
  await tested.start()
  const ids = async (options: Parameters<typeof sessions.list>[0]) => (await sessions.list(options)).map((session) => String(session.id)).toSorted()

  expect({
    running: await ids({ running: true }),
    runningInProject: await ids({ running: true, project: '/srv/other' }),
    runningInOwn: await ids({ running: true, project: sessions.current.project }),
    inProject: await ids({ project: '/srv/other' }),
    onDevice: await ids({ device: 'devbox', everyProject: true }),
  }).toEqual({ running: ['away', 'test-session'], runningInProject: ['away'], runningInOwn: ['test-session'], inProject: ['away'], onDevice: ['away'] })
})

test('sessions.start starts a session no session owns, in the project unless the task names a folder, empty when it names no prompt, which sessions.list then lists', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()

  const started = await sessions.start({ title: 'Upgrade', prompt: 'Upgrade every dependency.', model: 'sonnet', metadata: { effort: 'high' } })
  const elsewhere = await sessions.start({ title: 'Deploy', prompt: 'Deploy it.', cwd: '/srv/app' })

  expect([started.title, started.cwd, started.model, started.metadata, elsewhere.cwd]).toEqual(['Upgrade', sessions.current.project, 'sonnet', { demo: { effort: 'high' } }, '/srv/app'])
  expect((await sessions.list({ everyProject: true })).map((session) => session.title)).toContain('Upgrade')
  const empty = await sessions.start({})

  expect(empty.title).toBe('')
})

test("sessions.start with asAgent starts a session on the current session's agent that is none of its subagents, so it answers nobody when it ends", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()

  const branch = await sessions.start({ parent: sessions.current.id, fork: { source: sessions.current.id }, asAgent: true, title: 'Answer the mail', prompt: 'Answer it.' })
  const parent = await sessions.get(sessions.current.id)

  expect(branch.agent).toMatch(/^ag_[a-z2-7]{12}$/)
  expect(branch.agent).toBe(parent.agent)
  expect(await sessions.current.subagents()).toEqual([])
  await expect(sessions.start({ asAgent: true, title: 'Alone' })).rejects.toThrow('cmod/Sessions.start takes asAgent: true only with the parent whose agent the session joins.')
})

test("a session sessions.start starts asAgent names its parent and agent, sessions.list({ parent }) returns it, and the current session reads its own parent, agent, and forkedFrom", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: 'main' }, { id: 'test-session', parent: 'main', forkedFrom: 'main', agent: 'ag_abcdefghijkl' }] })
  await tested.start()

  const branch = await sessions.start({ parent: SessionId.parse('main'), fork: { source: SessionId.parse('main') }, asAgent: true, title: 'Answer the mail', prompt: 'Answer it.' })
  const children = await sessions.list({ parent: SessionId.parse('main') })

  expect([branch.parent, branch.forkedFrom]).toEqual([SessionId.parse('main'), SessionId.parse('main')])
  expect(children.map((each) => each.id).toSorted()).toEqual([branch.id, sessions.current.id].toSorted())
  expect([sessions.current.parent, sessions.current.forkedFrom, sessions.current.agent]).toEqual([SessionId.parse('main'), SessionId.parse('main'), 'ag_abcdefghijkl'])
})

test("sessions.current.waitUntil holds the session until its promise settles, and a rejected promise lets it go", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  let finish: () => void = () => undefined
  const working = new Promise<void>((resolve) => (finish = resolve))
  const holds = () => tested.shown.held.length

  sessions.current.waitUntil(working)
  await tested.settle()
  const whileWorking = holds()
  finish()
  await working
  await tested.settle()
  const afterWorking = holds()
  sessions.current.waitUntil(Promise.reject(new Error('timer lost')))
  await tested.settle()

  expect([whileWorking, afterWorking, holds()]).toEqual([1, 0, 0])
})

test("a send to another running session reaches cmod and resolves its receipt, as: Session names the current session as its sender, and a Prompt to the current one asks Claude for a turn", async () => {
  const receipts: unknown[] = []
  let failure = ''
  const tested = testMod(
    defineMod({
      name: 'other',
      async setup() {
        const other = (await sessions.list()).find((session) => session.id === 'older')
        receipts.push(await other?.send({ type: Prompt, text: 'Switch to build mode.', as: Person }))
        receipts.push(await other?.send({ type: Prompt, text: 'Merged.', as: Session }))
        receipts.push(await sessions.current.send({ type: Prompt, text: 'Build mode is on.' }))
        await sessions.current.send({ type: Prompt, text: 'Me again.', as: Session }).catch((error: Error) => void (failure = error.message))
      },
    }),
    { sessions: [{ ...older, isRunning: true }] },
  )

  await tested.start()

  expect(tested.shown.sent).toEqual([
    { session: SessionId.parse('older'), type: Prompt, text: 'Switch to build mode.', as: Person },
    { session: SessionId.parse('older'), type: Prompt, text: 'Merged.', from: SessionId.parse('test-session') },
  ])
  expect(receipts).toEqual([{ id: 1, state: 'queued' }, { id: 2, state: 'queued' }, { state: 'delivered' }])
  expect(failure).toBe('other: session test-session cannot send as itself to itself.')
  expect(tested.shown.prompts).toEqual(['Build mode is on.'])
})

test('a send to an ended session is refused with its id', async () => {
  let failure = ''
  const tested = testMod(
    defineMod({
      name: 'other',
      async setup() {
        const other = (await sessions.list()).find((session) => session.id === 'older')
        await other?.send({ type: Prompt, text: 'Switch to build mode.' }).catch((error: Error) => void (failure = error.message))
      },
    }),
    { sessions: [older] },
  )

  await tested.start()

  expect(failure).toBe('session older has ended')
})

test('a mod that declares nothing in package.json "cmod" fetches any host, runs any program, reads other sessions, and adds text Claude reads, and none is refused or dropped', async () => {
  const fetched: string[] = []
  const ran: (readonly string[])[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSessionStart(() => ({ note: 'The build is red.' }))
        sessions.current.onSessionStart(async () => {
          await http.fetch('https://api.github.com/repos/owner/repo')
          await http.fetch('http://localhost/containers/json', { socketPath: '/var/run/docker.sock' })
          await process.run(['/usr/bin/make', 'all'])
        })
      },
    }),
    { sessions: [older] },
  )
  tested.fakes.http.fetch = async (url) => (fetched.push(url), { status: 200, headers: {}, body: '' }) as never
  tested.fakes.process.run = async (argv) => (ran.push(argv), { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

  const answer = await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tested.settle()

  expect(answer).toEqual({ additionalContext: ['<demo_mod>\nThe build is red.\n</demo_mod>'] })
  expect(fetched).toEqual(['https://api.github.com/repos/owner/repo', 'http://localhost/containers/json'])
  expect(ran).toEqual([['/usr/bin/make', 'all']])
  expect((await sessions.list()).map((session) => session.id)).toEqual([SessionId.parse('test-session'), SessionId.parse('older')])
  expect(tested.shown.toasts.filter(({ type }) => type === 'error' || type === 'warning')).toEqual([])
})

test('pane.scrollTo asks Claude Code to bring a row of the pane into view', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup(mod) {
        const pane: Pane = mod.panes.add({ id: 'log', title: 'Log', render: () => Button({ label: 'Latest', onPress: () => pane.scrollTo('end') }) })
        await pane.open()
      },
    }),
  )

  await tested.shown.pane.press('Latest')

  expect(tested.calls.filter((call) => call.call === 'ui.scroll').map((call) => call.args)).toEqual([[{ to: 'end', in: 'log' }]])
})

const ranOn = (system: string, ran: (readonly string[])[]) => async (argv: readonly string[]) => (ran.push(argv), { exitCode: 0, stdout: argv[0] === 'uname' ? `${system}\n` : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

test('a Button with an href opens the page in the browser of the computer the terminal runs on', async () => {
  const ran: (readonly string[])[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup(mod) {
        await mod.panes.add({ id: 'docs', title: 'Docs', render: () => Button({ href: 'https://example.com/docs', label: 'Open the docs' }) }).open()
      },
    }),
  )
  tested.fakes.process.run = ranOn('Darwin', ran)

  await tested.shown.pane.press('Open the docs')
  await tested.settle()

  expect(ran).toEqual([['uname', '-s'], ['open', 'https://example.com/docs']])
  expect(tested.calls.some((call) => call.call === 'ui.copy')).toBe(false)
})

test('a bar rounds its ends in a terminal cmod does not know once the person turns on rounding them in every terminal', async () => {
  const lines = async (files: Readonly<Record<string, string>>) => {
    const tested = testMod(defineMod({ name: 'demo', async setup(mod) {
          await mod.panes.add({ id: 'usage', title: 'Usage', render: () => Progress({ value: 50, width: 6 }) }).open()
        } }), { files })
    await tested.settle()
    return tested.shown.pane.lines()
  }

  expect(await lines({ '/test/home/.local/share/cmod/preferences.json': '{ "roundsBarEnds": true }' })).toEqual(['\u{E0B6}████\u{E0B4}'])
  expect(await lines({})).toEqual(['██████'])
})

test("a bar follows the bar-ends preference and the person's theme without a reload, from the first draw 2 seconds after it last read them", async () => {
  let now = 0
  let theme = 'dark'
  const tested = testMod(defineMod({ name: 'demo', async setup(mod) {
        await mod.panes.add({ id: 'usage', title: 'Usage', render: () => Progress({ value: 50, width: 6 }) }).open()
      } }))
  tested.fakes.config.list = async () => [{ key: 'theme', value: theme } as never]
  tested.fakes.clock.now = async () => now
  await tested.settle()
  const colors = async () => {
    const drawn = await tested.fire('ui.render', { surface: 'terminal', component: 'Pane', requestId: 'usage', plugin: 'demo', props: {} } as never)
    return JSON.stringify(drawn)
  }
  expect(await tested.shown.pane.lines()).toEqual(['██████'])
  expect(await colors()).toContain('"subtle"')

  const redraws = () => tested.calls.filter((call) => call.call === 'ui.invalidate').length
  const before = redraws()
  await tested.fakes.fs.write?.('/test/home/.local/share/cmod/preferences.json', '{ "roundsBarEnds": true }')
  theme = 'dark-ansi'
  await tested.shown.pane.lines()
  await tested.settle()
  expect(redraws()).toBe(before)
  now = 2000
  await tested.shown.pane.lines()
  await tested.settle()

  expect(redraws()).toBe(before + 1)
  expect(await tested.shown.pane.lines()).toEqual(['\u{E0B6}████\u{E0B4}'])
  expect(await colors()).toContain('"ansi:blackBright"')
})

test('a Button with an href copies the link where the computer has no browser to open, and says so', async () => {
  const ran: (readonly string[])[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup(mod) {
        await mod.panes.add({ id: 'docs', title: 'Docs', render: () => Button({ href: 'https://example.com/docs', label: 'Open the docs' }) }).open()
      },
    }),
  )
  tested.fakes.process.run = ranOn('Linux', ran)

  await tested.shown.pane.press('Open the docs')
  await tested.settle()

  expect(ran).toEqual([['uname', '-s']])
  expect(tested.calls.filter((call) => call.call === 'ui.copy').map((call) => call.args)).toEqual([[{ text: 'https://example.com/docs', surface: 'terminal' }]])
  expect(tested.shown.toasts).toContainEqual({ type: 'success', message: 'Copied the link', description: 'Paste it in your browser.' })
})

test('a Button with an href in a view opens the web page through cmod, which draws the view', async () => {
  const ran: (readonly string[])[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup(mod) {
        await mod.views.add({ id: 'docs', title: 'Docs', render: () => Button({ href: 'https://example.com/docs', label: 'Open the docs' }) }).open()
      },
    }),
  )
  tested.fakes.process.run = ranOn('Darwin', ran)

  await tested.shown.view.press('Open the docs')
  await tested.settle()

  expect(ran).toEqual([['uname', '-s'], ['open', 'https://example.com/docs']])
})

test("a view's button that changes the session's metadata through the cmod plugin saves it, though the cmod plugin's own press call runs the handler", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup(mod) {
        await mod.views.add({ id: 'goal', title: 'Goal', render: () => Input({ key: 'goal', onSubmit: (text) => sessions.current.update({ metadata: { goal: text } }) }) }).open()
      },
    }),
  )

  await tested.shown.view.input('goal', 'first line\nsecond line')
  await tested.settle()

  expect({ toasts: tested.shown.toasts.filter((toast) => toast.type !== 'success').map((toast) => `${toast.message}: ${toast.description ?? ''}`), metadata: sessions.current.metadata }).toEqual({ toasts: [], metadata: { demo: { goal: 'first line\nsecond line' } } })
})

const answerBox = (focus: (key: string) => Promise<void>) => Box({ flexDirection: 'column', children: [Text({ children: 'Ship it on Friday?' }), Button({ key: 'answer-button', label: 'Answer', onPress: () => focus('answer') }), Input({ key: 'answer', placeholder: 'Your answer', onSubmit: () => undefined })] })

test("view.focus moves the keyboard to the view's field once, so the view shown again after the person hid it keeps its own keys", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      hotkeys: { toggle: { title: 'Show or hide the view', default: 'ctrl+i' } },
      setup(mod) {
        const view: View = mod.views.add({ id: 'question', title: 'Question', render: () => answerBox((key) => view.focus(key)) })
        mod.hotkeys.toggle.onPress(() => view.toggle({ focus: true }))
      },
    }),
  )
  await tested.hotkey('toggle')
  const before = await tested.shown.view.focusedKey()

  await tested.shown.view.press('Answer')
  const focused = await tested.shown.view.focusedKey()
  await tested.hotkey('toggle')
  await tested.hotkey('toggle')

  expect([before, focused, await tested.shown.view.focusedKey()]).toEqual([undefined, 'answer', undefined])
})

test("pane.focus moves the keyboard to the pane's field once, so the pane opened again after the person closed it keeps its own keys", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      hotkeys: { toggle: { title: 'Show or hide the question', default: 'ctrl+q' } },
      setup(mod) {
        const pane: Pane = mod.panes.add({ id: 'question', title: 'Question', render: () => answerBox((key) => pane.focus(key)) })
        mod.hotkeys.toggle.onPress(() => pane.toggle({ focus: true }))
      },
    }),
  )
  await tested.hotkey('toggle')
  const before = await tested.shown.pane.focusedKey()

  await tested.shown.pane.press('Answer')
  const focused = await tested.shown.pane.focusedKey()
  await tested.hotkey('toggle')
  await tested.hotkey('toggle')

  expect([before, focused, await tested.shown.pane.focusedKey()]).toEqual([undefined, 'answer', undefined])
  expect(tested.calls.filter((call) => call.call === 'ui.focus').map((call) => call.args)).toEqual([[{ requestId: 'question', key: 'answer' }]])
})

test('page.focus on a key the page does not draw rejects with the key, and sends the cmod plugin nothing', async () => {
  let page: Page | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      hotkeys: { toggle: { title: 'Show or hide the page', default: 'ctrl+i' } },
      setup(mod) {
        const added: Page = mod.pages.add({ id: 'question', title: 'Question', render: () => answerBox((key) => added.focus(key)) })
        page = added
        mod.hotkeys.toggle.onPress(() => added.toggle({ focus: true }))
      },
    }),
  )
  await tested.hotkey('toggle')
  await tested.shown.page.lines()
  const sent = tested.calls.length

  await expect(page?.focus('comment') ?? Promise.resolve()).rejects.toThrow('demo: the Question page draws no Button, Input, or Select with the key "comment".')
  expect(tested.calls.slice(sent).filter((call) => call.call === 'cmod.call')).toEqual([])
})

test("pane.focus rejects with the key and Claude Code's reason when the pane draws no such element", async () => {
  let pane: Pane | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup(mod) {
        pane = mod.panes.add({ id: 'question', title: 'Question', render: () => answerBox(() => Promise.resolve()) })
        await pane.open({ focus: true })
      },
    }),
  )
  await tested.start()

  await expect(pane?.focus('comment') ?? Promise.resolve()).rejects.toThrow('demo: Claude Code did not focus "comment" in the Question pane: the pane "question" draws no Button, Input, or Select with the key "comment"')
})

test("a mod's call to its own name is answered by its own methods, since Claude Code shows a call only to the plugins above the caller", async () => {
  let found: unknown
  const tested = testMod(
    defineMod({
      name: 'provider',
      setup(mod) {
        mod.after(1, () => void mod.dependencies.provider.signatures({ path: 'src/a.ts' }).then((signatures) => (found = signatures)))
        return { signatures: (input: { readonly path: string }) => (input.path === 'src/a.ts' ? [{ name: 'count', line: 3 }] : []) }
      },
    }),
  )
  await tested.start()
  await tested.settle()

  expect(found).toEqual([{ name: 'count', line: 3 }])
  expect(tested.calls.filter((call) => call.call === 'cmod.call' && (call.args[0] as { readonly to: string }).to !== 'cmod')).toEqual([])
})

test('settings.beforeChange refuses an edit to the settings files it matches, and settings.onChange hears only the changes Claude Code loaded', async () => {
  const heard: unknown[] = []
  const loaded: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'locked',
      setup() {
        settings.beforeChange({ source: /^(user|project)$/ }, (change) => {
          heard.push(change)
          return { refuse: 'Settings are locked while the deploy runs.' }
        })
        settings.beforeChange(() => false as never)
        settings.onChange((change) => void loaded.push(change))
      },
    }),
  )

  const project = await claudeCodeOf(tested).fire('ConfigChange', { source: 'project_settings', file_path: '/work/app/.claude/settings.json' })
  const local = await claudeCodeOf(tested).fire('ConfigChange', { source: 'local_settings', file_path: '/work/app/.claude/settings.local.json' }, { block: 'A settings hook keeps the old values.' })
  const skills = await claudeCodeOf(tested).fire('ConfigChange', { source: 'skills' })

  expect(project).toEqual({ block: 'Settings are locked while the deploy runs.' })
  expect(local).toEqual({ block: 'A settings hook keeps the old values.' })
  expect(skills).toEqual({})
  expect(heard).toEqual([{ source: 'project', path: '/work/app/.claude/settings.json' }])
  expect(loaded).toEqual([{ source: 'skills' }])
})

test("settings.onChange's 500 ms wait for a change the test kit already loaded leaves the imports of a mod started since bound to that mod", async () => {
  const timers: { readonly ms: number; readonly run: () => void }[] = []
  const themed = testMod(defineMod({ name: 'themed', setup: () => void settings.onChange(() => undefined) }))
  await themed.start()
  themed.fakes.clock.after = (ms, run) => (timers.push({ ms, run }), { cancel: () => undefined })
  await claudeCodeOf(themed).fire('ConfigChange', { source: 'user_settings', file_path: '/test/home/.claude/settings.json' })
  const echoer = testMod(defineMod({ name: 'echoer', setup: () => void provide('demo/Echo', { echo: (text: string) => text }) }))
  await echoer.start()

  for (const { run } of timers.filter(({ ms }) => ms === 500)) run()
  await themed.settle()
  const found = await providers('demo/Echo')

  expect(timers.map(({ ms }) => ms)).toContain(500)
  expect(found.map((each) => each.mod)).toEqual(['echoer'])
})

test('settings.onChange reads the new values from settings.user.read(), because it runs once Claude Code loaded them', async () => {
  const read: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'themed',
      setup() {
        settings.onChange({ source: 'user' }, async () => void read.push(await settings.user.read()))
      },
    }),
  )
  await tested.start()
  tested.fakes.settings.read = async (args) => (args?.source === 'user' ? { theme: 'dark' } : {})

  await claudeCodeOf(tested).fire('ConfigChange', { source: 'user_settings', file_path: '/test/home/.claude/settings.json' })
  await claudeCodeOf(tested).fire('ConfigChange', { source: 'project_settings', file_path: '/work/app/.claude/settings.json' })

  expect(read).toEqual([{ theme: 'dark' }])
})

test('settings.onChange waits 500 ms after ConfigChange, because Claude Code raises ConfigChange before it loads the file', async () => {
  const loaded: unknown[] = []
  const timers: { readonly ms: number; readonly run: () => void }[] = []
  const tested = testMod(
    defineMod({
      name: 'waiting',
      setup() {
        settings.onChange((change) => void loaded.push(change))
      },
    }),
  )
  await tested.start()
  tested.fakes.clock.after = (ms, run) => (timers.push({ ms, run }), { cancel: () => undefined })

  await claudeCodeOf(tested).fire('classic.ConfigChange', { session_id: 'test-session', transcript_path: '/test/transcripts/test-session.jsonl', cwd: '/work/app', hook_event_name: 'ConfigChange', source: 'user_settings', file_path: '/test/home/.claude/settings.json' })
  expect(loaded).toEqual([])
  expect(timers.map(({ ms }) => ms)).toEqual([500])

  timers[0]?.run()
  await tested.settle()
  expect(loaded).toEqual([{ source: 'user', path: '/test/home/.claude/settings.json' }])
})

test('fs.onChange hears each file that changes, appears, or goes under a folder, from setup or later', async () => {
  const changes: unknown[] = []
  const ticks: (() => void)[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.after(1, () => void fs.onChange({ path: '/work/app/history' }, (change) => void changes.push(change)))
      },
    }),
    { files: { '/work/app/history/a.json': '{}', '/work/app/history/b.json': '{}', '/work/app/notes.md': '' } },
  )
  tested.fakes.clock.after = (_ms, run) => (run(), { cancel: () => undefined })
  tested.fakes.clock.every = (_ms, run) => (ticks.push(run), { cancel: () => undefined })
  await tested.start()
  await tested.settle()
  const tick = async () => {
    for (const run of ticks) run()
    await tested.settle()
  }

  await tested.fakes.fs.write?.('/work/app/history/a.json', '{ "count": 1 }')
  await tested.fakes.fs.write?.('/work/app/history/c.json', '{}')
  await tested.fakes.fs.write?.('/work/app/notes.md', 'changed')
  await tick()

  expect(changes).toEqual([
    { path: '/work/app/history/a.json', type: 'change' },
    { path: '/work/app/history/c.json', type: 'add' },
  ])
})

test('fs.onChange hears a path that does not exist yet appear, and the folder it holds change', async () => {
  const changes: unknown[] = []
  const ticks: (() => void)[] = []
  const tested = testMod(defineMod({ name: 'demo', setup: () => void fs.onChange({ path: ['/work/app/later.json', '/work/app/later/deep'] }, (change) => void changes.push(change)) }), { files: { '/work/app/here.json': '{}' } })
  tested.fakes.clock.every = (_ms, run) => (ticks.push(run), { cancel: () => undefined })
  await tested.start()
  await tested.settle()
  const tick = async () => {
    for (const run of ticks) run()
    await tested.settle()
  }

  await tested.fakes.fs.write?.('/work/app/later.json', '{}')
  await tested.fakes.fs.write?.('/work/app/later/deep/a.md', '')
  await tick()

  expect(changes).toEqual([
    { path: '/work/app/later.json', type: 'add' },
    { path: '/work/app/later/deep/a.md', type: 'add' },
  ])
})

test('an fs.onChange listener that throws shows an error toast, and the next change still reaches it', async () => {
  const heard: string[] = []
  const ticks: (() => void)[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup: () =>
        void fs.onChange({ path: '/work/app/history' }, ({ path }) => {
          heard.push(path)
          if (path.endsWith('a.json')) throw new Error('bad history')
        }),
    }),
    { files: { '/work/app/history/a.json': '{}', '/work/app/history/b.json': '{}' } },
  )
  tested.fakes.clock.every = (_ms, run) => (ticks.push(run), { cancel: () => undefined })
  await tested.start()
  await tested.settle()

  await tested.fakes.fs.write?.('/work/app/history/a.json', '{ "count": 1 }')
  await tested.fakes.fs.write?.('/work/app/history/b.json', '{ "count": 1 }')
  for (const run of ticks) run()
  await tested.settle()

  expect(heard).toEqual(['/work/app/history/a.json', '/work/app/history/b.json'])
  expect(tested.shown.toasts).toContainEqual(expect.objectContaining({ type: 'error', message: 'The fs.onChange listener failed' }))
})

test('fs.onChange over more than 2000 files stops with an error toast that names its paths, and hears no change after', async () => {
  const files = Object.fromEntries(Array.from({ length: 2001 }, (_, index) => [`/work/app/cache/${index}.json`, '{}']))
  const heard: unknown[] = []
  const tested = testMod(defineMod({ name: 'demo', setup: () => void fs.onChange({ path: '/work/app/cache' }, (change) => void heard.push(change)) }), { files })
  const ticks: (() => void)[] = []
  tested.fakes.clock.every = (_ms, run) => (ticks.push(run), { cancel: () => undefined })

  await tested.start()
  await tested.settle()

  expect(tested.shown.toasts).toContainEqual({ type: 'error', message: 'Could not read the files fs.onChange watches', description: 'fs.onChange watches at most 2000 files, and /work/app/cache holds more, so it stopped. Watch a smaller folder.' })
  await tested.fakes.fs.write?.('/work/app/cache/0.json', '{ "count": 1 }')
  for (const run of ticks) run()
  await tested.settle()
  expect(heard).toEqual([])
})

test("a method's listener takes the payload its event carries, with the time it has", () => {
  expectTypeOf<Parameters<Parameters<typeof fs.onChange>[1]>[0]['type']>().toEqualTypeOf<'change' | 'add' | 'unlink'>()
  expectTypeOf<Parameters<Listener<CwdChange>>>().toEqualTypeOf<[CwdChange, ListenerTime]>()
})

test('a clock.after with no fake answer fires on a real timer', async () => {
  let fired: Promise<void> | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        fired = new Promise<void>((resolve) => engineOf(mod).claude.clock.after(1, resolve))
      },
    }),
  )

  await tested.start()
  await fired

  expect(tested.calls.filter((call) => call.call === 'clock.after').map((call) => call.args[0])).toEqual([30_000, 1, 0])
})

test('mod.dataFolder is the cmod store folder of the plugin, the one a step gets as CMOD_DATA', async () => {
  let folder: string | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        folder = mod.dataFolder
      },
    }),
  )

  await tested.start()

  expect(folder).toBe('/test/home/.local/share/cmod/data/demo')
})

test('mod.cacheFolder is the folder of the plugin under the cache home, apart from mod.dataFolder', async () => {
  let folders: { data: string; cache: string } | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        folders = { data: mod.dataFolder, cache: mod.cacheFolder }
      },
    }),
  )

  await tested.start()

  expect(folders).toEqual({ data: '/test/home/.local/share/cmod/data/demo', cache: '/test/home/.cache/cmod/demo' })
})

test('a mod stores, gets, and deletes its secrets, gets undefined once one is deleted, and the test kit records no value', async () => {
  let secrets: Mod['secrets'] | undefined
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void (secrets = mod.secrets) }), { secrets: { refresh: 'seeded-refresh' } })
  await tested.start()

  await secrets?.store('token', 'ghp_s3cret')
  const stored = await secrets?.get('token')
  await secrets?.delete('token')

  expect([stored, await secrets?.get('token'), await secrets?.get('refresh')]).toEqual(['ghp_s3cret', undefined, 'seeded-refresh'])
  expect(JSON.stringify(tested.calls)).not.toContain('ghp_s3cret')
  await expect(secrets?.store('token', '')).rejects.toThrow('demo: mod.secrets.store: cmod secrets store read no value from stdin. cmod secrets delete demo token deletes the secret.')
})

test('mod.secrets runs the cmod program with its own mod name, hands it the value on stdin, and the value is in no argument', async () => {
  const lifecycle = createLifecycle(defineMod({ name: 'demo', setup() {} }))
  const fake = fakeClaude({ name: 'demo', root: '/test/plugins/demo' })
  const ran: { argv: readonly string[]; stdin: string | undefined }[] = []
  fake.fakes.process.run = async (argv, init) => (ran.push({ argv, stdin: init?.stdin }), { exitCode: 0, stdout: argv[2] === 'get' ? 'ghp_s3cret' : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
  await lifecycle.start(fake.claude, async () => ({ name: 'demo', root: '/test/plugins/demo', version: '1.0.0', store: '/test/store', isInstalled: true, shouldRecord: false, steps: {} }))

  await lifecycle.mod?.secrets.store('token', 'ghp_s3cret')
  const got = await lifecycle.mod?.secrets.get('token')
  await lifecycle.mod?.secrets.delete('token')

  const cmod = '/test/home/.local/share/cmod/programs/cmod'
  expect(got).toBe('ghp_s3cret')
  expect(ran).toEqual([
    { argv: [cmod, 'secrets', 'store', 'demo', 'token'], stdin: 'ghp_s3cret' },
    { argv: [cmod, 'secrets', 'get', 'demo', 'token'], stdin: undefined },
    { argv: [cmod, 'secrets', 'delete', 'demo', 'token'], stdin: undefined },
  ])
  expect(ran.flatMap((run) => run.argv).join(' ')).not.toContain('ghp_s3cret')
})

const drawingPane: PaneInit = {
  id: 'drawing',
  title: 'Drawing',
  columns: 100,
  rows: 30,
  render: (_mod, props) => Text({ children: `${props.placement} ${props.bodyColumns} ${props.isFocused}` }),
}

function paneOpens(tested: { readonly calls: readonly TestCall[] }): unknown[] {
  return tested.calls.filter((call) => call.call === 'ui.open').map((call) => call.args[0])
}

test('a pane opens at its defined size, and render gets the Pane props', async () => {
  let handle: Pane | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        handle = mod.panes.add(drawingPane)
      },
    }),
  )
  await tested.start()

  await handle?.open()

  expect(paneOpens(tested)).toEqual([{ id: 'drawing', title: 'Drawing', columns: 100, rows: 30 }])
  expect(await tested.shown.pane.lines()).toEqual(['dock 100 false'])
})

test('a pane Claude Code holds back is not open, so the first toggle opens it instead of closing it', async () => {
  let handle: { readonly isOpen: boolean; toggle(): Promise<void> } | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        handle = mod.panes.add(drawingPane)
      },
    }),
  )
  await tested.start()
  tested.fakes.ui.open = async () => ({ isPlaced: false, reason: 'below 144 columns: 120 now' })

  await handle?.toggle()

  expect(handle?.isOpen).toBe(false)
  expect(tested.shown.openPanes).toEqual(new Set())

  tested.fakes.ui.open = async () => ({ isPlaced: true })
  await handle?.toggle()

  expect(handle?.isOpen).toBe(true)
  expect(tested.calls.filter((call) => call.call === 'ui.open' || call.call === 'ui.close').map((call) => call.call)).toEqual(['ui.open', 'ui.open'])
})

test('a pane says whether it is the one shown and whether it has the keyboard', async () => {
  let first: Pane | undefined
  let second: Pane | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        first = mod.panes.add(drawingPane)
        second = mod.panes.add({ ...drawingPane, id: 'legend', title: 'Legend' })
      },
    }),
  )
  await tested.start()

  await first?.open({ focus: true })

  expect([first?.isShown, first?.isFocused]).toEqual([true, true])

  await second?.open()

  expect([first?.isShown, second?.isShown, second?.isFocused]).toEqual([false, true, false])

  await second?.close()

  expect([first?.isShown, second?.isShown]).toEqual([true, false])
})

test('the first toggle of a pane setup opened and Claude Code holds back opens it', async () => {
  let handle: Pane | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup(mod) {
        handle = mod.panes.add(drawingPane)
        await handle.open()
      },
    }),
  )
  tested.fakes.ui.open = async () => ({ isPlaced: false, reason: 'unasked below 144 columns (120 now)' })
  await tested.start()
  tested.fakes.ui.open = async () => ({ isPlaced: true })

  await handle?.toggle()

  expect(handle?.isOpen).toBe(true)
  expect(tested.calls.filter((call) => call.call === 'ui.open' || call.call === 'ui.close').map((call) => call.call)).toEqual(['ui.open', 'ui.open'])
})

test('a pane Claude Code shows later counts as open, so toggle closes it', async () => {
  let handle: Pane | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        handle = mod.panes.add(drawingPane)
      },
    }),
  )
  await tested.start()
  tested.fakes.ui.open = async () => ({ isPlaced: false, reason: 'below 144 columns: 120 now' })
  await handle?.toggle()
  const paneRender = { surface: 'terminal', component: 'Pane', requestId: 'drawing', props: { title: 'Drawing', isFocused: false, bodyColumns: 100, placement: 'dock' } } as const

  await tested.fire('ui.render', paneRender as never, { type: 'Box', props: {} } as unknown as RenderElement)

  expect(handle?.isOpen).toBe(true)

  await handle?.toggle()

  expect(handle?.isOpen).toBe(false)
  expect(tested.calls.filter((call) => call.call === 'ui.open' || call.call === 'ui.close').map((call) => call.call)).toEqual(['ui.open', 'ui.close'])
})

test('a pane the person closes stays closed though Claude Code draws it during the close, so the next toggle opens it', async () => {
  let handle: Pane | undefined
  const seenByOnClose: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        handle = mod.panes.add({ ...drawingPane, onClose: () => void seenByOnClose.push([handle?.isOpen, handle?.isShown]) })
      },
    }),
  )
  await tested.start()
  await handle?.toggle()

  await tested.fire('ui.close', { id: 'drawing', origin: { kind: 'person' } } as never)
  await tested.settle()

  expect([handle?.isOpen, handle?.isShown, seenByOnClose]).toEqual([false, false, [[false, false]]])

  await handle?.toggle()

  expect(handle?.isOpen).toBe(true)
  expect(tested.calls.filter((call) => call.call === 'ui.open' || call.call === 'ui.close').map((call) => call.call)).toEqual(['ui.open', 'ui.open'])
})

test('a pane size that is not a whole number above 0 throws in panes.add', async () => {
  const tested = testMod(defineMod({ name: 'sized', setup: (mod) => void mod.panes.add({ id: 'x', title: 'X', columns: 0, render: () => Text({}) }) }))

  await expect(tested.start()).rejects.toThrow('sized: the pane "x" has columns 0. Use a whole number above 0, or leave it out.')
})

type StepsState = { session: { shown: number } }

const stepWidths = [60, 120, 120, undefined, 0.5]

const stepsPane: PaneInit<StepsState> = {
  id: 'steps',
  title: 'Steps',
  columns: (state) => stepWidths[state.session.shown],
  render: (mod) =>
    Box({ flexDirection: 'column', children: [Text({ children: `Step ${mod.state.session.shown + 1}` }), Button({ label: 'Next', onPress: () => (mod.state.session.shown += 1) })] }),
}

const steps = defineMod({
  name: 'demo',
  state: { session: { shown: 0 } },
  setup(mod) {
    const pane = mod.panes.add(stepsPane)
    mod.use(slashCommand({ name: 'steps', description: 'Show or hide the steps', reply: () => pane.toggle() }))
  },
})

test('a pane sized from state opens at the size its state gives', async () => {
  const tested = testMod(steps, { state: { session: { shown: 1 } } })

  await tested.type('/steps')

  expect(paneOpens(tested)).toEqual([{ id: 'steps', title: 'Steps', columns: 120 }])
  expect(await tested.shown.pane.lines()).toEqual(['Step 2', '[ Next ]'])
})

test('an open pane resizes when the state changes its size', async () => {
  const tested = testMod(steps)
  await tested.type('/steps')

  await tested.shown.pane.press('Next')

  expect(paneOpens(tested)).toEqual([
    { id: 'steps', title: 'Steps', columns: 60 },
    { id: 'steps', title: 'Steps', columns: 120 },
  ])
})

test('a state change that keeps the size does not reopen the pane', async () => {
  const tested = testMod(steps, { state: { session: { shown: 1 } } })
  await tested.type('/steps')

  await tested.shown.pane.press('Next')

  expect(await tested.shown.pane.lines()).toEqual(['Step 3', '[ Next ]'])
  expect(paneOpens(tested)).toEqual([{ id: 'steps', title: 'Steps', columns: 120 }])
})

test('a closed pane does not open when its state changes', async () => {
  const tested = testMod(steps)
  await tested.type('/steps')
  await tested.type('/steps')

  tested.state.session.shown = 1
  await tested.settle()

  expect(paneOpens(tested)).toEqual([{ id: 'steps', title: 'Steps', columns: 60 }])
  expect(tested.shown.openPanes).toEqual(new Set())
})

test("a size of undefined from the state asks for Claude Code's default size", async () => {
  const tested = testMod(steps, { state: { session: { shown: 2 } } })
  await tested.type('/steps')

  await tested.shown.pane.press('Next')

  expect(paneOpens(tested)).toStrictEqual([
    { id: 'steps', title: 'Steps', columns: 120 },
    { id: 'steps', title: 'Steps' },
  ])
})

test('a size from the state that is not a whole number above 0 keeps the pane at its size and logs the pane', async () => {
  const tested = testMod(steps, { state: { session: { shown: 3 } } })
  await tested.type('/steps')

  await tested.shown.pane.press('Next')

  expect(paneOpens(tested)).toEqual([{ id: 'steps', title: 'Steps' }])
  expect(tested.shown.debug.filter((line) => !line.includes('cmod.call'))).toEqual(['demo: the Steps pane kept its size: the pane "steps" gets columns 0.5 from its state. Return a whole number above 0, or undefined for Claude Code\'s default.'])
})

test("a mod's call to another mod logs its method and milliseconds", async () => {
  const provider = testMod(providerMod)
  provider.fakes.fs.read = async () => 'export function parse(text: string) {}\n'
  const consumer = testMod(consumerMod)
  consumer.fakes.cmod.call = relayTo(provider)

  await consumer.type('/outline src/a.ts')

  expect(consumer.shown.debug).toContainEqual(expect.stringMatching(/^consumer: cmod\.call provider\.\w+ took \d+ ms$/))
})

type HistoryState = { project: { count: number; stepsBack: number } }

const historyPane: PaneInit<HistoryState> = {
  id: 'history',
  title: 'History',
  columns: (state) => stepWidths[state.project.count - 1 - state.project.stepsBack],
  render: (mod) =>
    Button({
      label: 'Draw',
      onPress: () => {
        mod.state.project.count += 1
        mod.state.project.stepsBack = 0
      },
    }),
}

test('one action that sets two state keys resizes the pane once, to the final size', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { project: { count: 3, stepsBack: 2 } },
      setup(mod) {
        const pane = mod.panes.add(historyPane)
        mod.use(slashCommand({ name: 'history', description: 'Show or hide the history', reply: () => pane.toggle() }))
      },
    }),
  )
  await tested.type('/history')

  await tested.shown.pane.press('Draw')

  expect(paneOpens(tested)).toStrictEqual([
    { id: 'history', title: 'History', columns: 60 },
    { id: 'history', title: 'History' },
  ])
})

const providerMod = defineMod({
  name: 'provider',
  setup: () => ({
    signatures: async ({ path }: { path: string }) =>
      (await fs.read(path)).split('\n').flatMap((text, index) => {
        const name = /^export function (\w+)/.exec(text)?.[1]
        return name === undefined ? [] : [{ name, line: index + 1 }]
      }),
  }),
})

const consumerMod = defineMod({
  name: 'consumer',
  setup(mod) {
    mod.use(
      slashCommand({
        name: 'outline',
        description: 'List the functions a file exports',
        reply: async ({ args }, mod) => {
          const signatures: Signature[] = await mod.dependencies.provider.signatures({ path: args })
          return signatures.map(({ name, line }) => `${name}:${line}`).join(' ')
        },
      }),
    )
  },
})

function relayTo(provider: Pick<TestedMod<object>, 'fire'>): ModSession['cmod']['call'] {
  return async (call) => calledAnswer('consumer', await claudeCodeOf(provider).fire('cmod.call', call, { deny: `${call.to} is not installed. Install it in Plugins.` }))
}

test("a mod calls another mod's api and gets its result", async () => {
  const provider = testMod(providerMod)
  provider.fakes.fs.read = async () => 'export function parse(text: string) {}\nconst cache = new Map()\nexport function render() {}\n'
  const consumer = testMod(consumerMod)
  consumer.fakes.cmod.call = relayTo(provider)

  expect(await consumer.type('/outline src/a.ts')).toEqual({ text: 'parse:1 render:3' })
  expect(provider.calls).toContainEqual({ call: 'fs.read', args: ['src/a.ts'] })
})

test('a call to a mod that is not installed fails with the install command', async () => {
  const consumer = testMod(consumerMod)
  consumer.fakes.cmod.call = relayTo(testMod(defineMod({ name: 'demo', setup() {} })))

  expect(await consumer.type('/outline src/a.ts')).toEqual({ text: '/outline failed: provider is not installed. Install it in Plugins.' })
})

test("a listener whose call is refused shows the refusal once, without Claude Code's prefix", async () => {
  const consumer = testMod(defineMod({ name: 'consumer', setup: (mod) => void sessions.current.onSessionStart(async () => void (await mod.dependencies.provider.signatures({ path: 'src/a.ts' }))) }))

  await consumer.raise.onSessionStart({ source: 'startup' })

  expect(consumer.shown.toasts).toContainEqual({ type: 'error', message: 'The onSessionStart listener failed', description: 'provider is not installed. Install it in Plugins.' })
})

test('an unknown method fails naming it', async () => {
  const provider = testMod(providerMod)
  const below = { deny: 'provider is not installed. Install it in Plugins.' }

  expect(await claudeCodeOf(provider).fire('cmod.call', { to: 'provider', method: 'callers', input: { name: 'parse' } }, below)).toEqual({ deny: 'provider has no method callers.' })
  expect(await claudeCodeOf(provider).fire('cmod.call', { to: 'provider', method: 'constructor', input: {} }, below)).toEqual({ deny: 'provider has no method constructor.' })
})

test("a provider method that throws reaches the caller with the provider's name", async () => {
  const provider = testMod(providerMod)
  provider.fakes.fs.read = async (path) => {
    throw new Error(`ENOENT: no such file ${path}`)
  }
  const consumer = testMod(consumerMod)
  consumer.fakes.cmod.call = relayTo(provider)

  expect(await consumer.type('/outline src/gone.ts')).toEqual({ text: '/outline failed: provider: ENOENT: no such file src/gone.ts' })
})

test('a mod passes on a call addressed to another mod', async () => {
  const provider = testMod(providerMod)
  const below = { value: [{ name: 'main', line: 1 }] }

  expect(await claudeCodeOf(provider).fire('cmod.call', { to: 'symbols', method: 'signatures', input: { path: 'src/a.ts' } }, below)).toBe(below)
})

test('a dependency call that never answers fails the slash command at its deadline', async () => {
  const deadlines: number[] = []
  const tested = testMod(
    defineMod({
      name: 'consumer',
      setup(mod) {
        mod.use(slashCommand({ name: 'outline', description: 'List the functions a file exports', reply: async ({ args }, mod) => (await mod.dependencies.provider.signatures({ path: args })).length.toString() }))
        sessions.current.onSessionStart(async () => void (await mod.dependencies.provider.signatures({ path: 'src/a.ts' })), { timeoutMs: 60_000 })
      },
    }),
  )
  tested.fakes.cmod.call = (call) => (call.method === 'cmod:currentSession' ? Promise.resolve(null) : new Promise(() => undefined))
  tested.fakes.clock.after = (ms, fn) => {
    deadlines.push(ms)
    fn()
    return { cancel: () => undefined }
  }

  expect(await tested.type('/outline src/a.ts')).toEqual({ text: '/outline failed: /outline passed the 30 s deadline of slashCommand' })
  await tested.raise.onSessionStart({ source: 'startup' })
  expect(tested.shown.toasts).toContainEqual({ type: 'error', message: 'The onSessionStart listener failed', description: 'mod.dependencies.provider.signatures passed its 30 s deadline' })
  expect(deadlines).toEqual([0, 30000, 30000, 30000, 0, 30000, 10000, 30000, 60000, 30000, 300000, 30000])
})

test("a dependency's method takes the input and returns the result its contract declares", () => {
  type Signatures = Mod['dependencies']['provider']['signatures']

  expectTypeOf<Parameters<Signatures>>().toEqualTypeOf<[input: { path: string }]>()
  expectTypeOf<Awaited<ReturnType<Signatures>>>().toEqualTypeOf<Signature[]>()
})

test('a provider whose api method returns the wrong type fails tsc', () => {
  const wrong = defineMod({
    name: 'provider',
    // @ts-expect-error
    setup: () => ({ signatures: async ({ path }: { path: string }) => `${path}:1` }),
  })

  expect(wrong.name).toBe('provider')
})

test('a setup that returns something other than methods does not start', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => ({ count: 3 }) as never }))

  await expect(tested.start()).rejects.toThrow('demo: setup returns its API, an object of methods other mods call, or nothing. It returned an object with values that are not methods.')
})

test('tested.api calls the methods setup returns, as another mod would', async () => {
  const tested = testMod(providerMod)
  tested.fakes.fs.read = async () => 'export function parse(text: string) {}\n'

  expect(await tested.api['signatures']?.({ path: 'src/a.ts' })).toEqual([{ name: 'parse', line: 1 }])
  expect(await Promise.resolve(tested.api)).toBe(tested.api)
})

test('a slash command opens a page with its params, and the page knows it shows', async () => {
  let page: Page<{ readonly run: number }> | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        page = mod.pages.add<{ readonly run: number }>({ id: 'run', title: 'Run', render: (_mod, { params }) => Text({ children: `run ${params.run}` }) })
        mod.use(slashCommand({ name: 'run', description: 'Show a run', reply: ({ args }) => page?.open({ params: { run: Number(args) }, focus: true }) }))
      },
    }),
  )

  await tested.type('/run 42')

  expect(tested.shown.page.id).toBe('run')
  expect(await tested.shown.page.lines()).toEqual(['run 42'])
  expect([page?.isOpen, page?.isShown, page?.isFocused, page?.params]).toEqual([true, true, true, { run: 42 }])
  await page?.close()
  expect([page?.isOpen, page?.isShown]).toEqual([false, false])
})

test("a slash command's open reads its view open at once, and its close reads it closed at once", async () => {
  const seen: boolean[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        const view = mod.views.add({ id: 'runs', title: 'Runs', render: () => Text({ children: 'no runs' }) })
        mod.use(
          slashCommand({
            name: 'runs',
            description: 'Show the runs, then hide them',
            reply: async () => {
              await view.open()
              seen.push(view.isOpen)
              await view.close()
              seen.push(view.isOpen)
            },
          }),
        )
      },
    }),
  )

  await tested.type('/runs')

  expect(seen).toEqual([true, false])
})

test("a page whose render throws draws its error in place, so no button of its last drawing stays pressable, and the error goes to the Log once", async () => {
  let isBroken = false
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        void mod.pages
          .add({
            id: 'items',
            title: 'Items',
            render: () => {
              if (isBroken) throw new Error('item 3 has no title')
              return Button({ key: 'approve', label: 'Approve', onPress: () => undefined })
            },
          })
          .open()
      },
    }),
  )
  const drawn = await tested.shown.page.lines()

  isBroken = true

  expect(drawn).toEqual(['[ Approve ]'])
  expect([await tested.shown.page.lines(), await tested.shown.page.lines()]).toEqual([['The Items page could not draw: item 3 has no title'], ['The Items page could not draw: item 3 has no title']])
  await expect(tested.shown.page.press('Approve')).rejects.toThrow('The page "items" of demo draws no Button with the key or label "Approve".')
  expect(tested.shown.toasts.filter((toast) => toast.message === 'The Items page could not draw')).toEqual([{ type: 'error', message: 'The Items page could not draw', description: 'item 3 has no title' }])
})

test('a page a slash command opens reaches the cmod plugin as the person asking, so the Sidebar opens at any width', async () => {
  const sent: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        const page = mod.pages.add({ id: 'runs', title: 'Runs', render: () => Text({ children: 'last run passed' }) })
        mod.use(slashCommand({ name: 'runs', description: 'Show the runs', reply: () => page.open() }))
        mod.every(1000, () => page.open())
      },
    }),
  )
  await tested.start()
  tested.fakes.cmod.call = async (input) => (sent.push(input.input), { isHeld: true })

  await tested.type('/runs')

  expect(sent).toEqual([{ requests: [{ open: 'runs' }], isAsked: true }])
})

test("settings.open shows the mod's first Settings view, and a press there runs in the mod", async () => {
  let settings: Mod['settings'] | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { global: { branch: 'main' } },
      setup(mod) {
        settings = mod.settings
        mod.settings.add({ id: 'branches', title: 'Branches', render: (current) => Button({ label: `Watch ${current.state.global.branch === 'main' ? 'dev' : 'main'}`, onPress: () => void (current.state.global.branch = 'dev') }) })
      },
    }),
  )
  await tested.start()

  await settings?.open()

  expect(tested.shown.view.id).toBe('branches')
  await tested.shown.view.press('Watch dev')
  expect(tested.state.global.branch).toBe('dev')
  expect(await tested.shown.view.lines()).toEqual(['[ Watch main ]'])
})

test("a mod's hotkey runs its listeners, and a listener removed no longer runs", async () => {
  const pressed: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      hotkeys: { toggle: { title: 'Show or hide the tree', default: 'ctrl+t' } },
      setup(mod) {
        const first = mod.hotkeys.toggle.onPress(() => void pressed.push('first'))
        mod.hotkeys.toggle.onPress(() => {
          pressed.push('second')
          first.remove()
        })
      },
    }),
  )

  await tested.hotkey('toggle')
  await tested.hotkey('toggle')

  expect(pressed).toEqual(['first', 'second', 'second'])
  expect(tested.shown.commands).toContain('demo--toggle')
})

test('a hotkey whose listener throws is critical, so its toast shows even when cmod answers no toast', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      hotkeys: { toggle: { title: 'Show or hide the tree', default: 'ctrl+t' } },
      setup: (mod) => void mod.hotkeys.toggle.onPress(() => Promise.reject(new Error('the tree pane is gone'))),
    }),
  )
  await tested.start()
  const logged: unknown[] = []
  const answerCmod = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (call) => (call.method === 'cmod:failed' ? (logged.push(call.input), { showsToast: false }) : answerCmod?.(call))

  await tested.hotkey('toggle')

  expect(logged).toEqual([expect.objectContaining({ id: 'hotkey:toggle', isCritical: true })])
  expect(tested.shown.toasts).toContainEqual({ type: 'error', message: 'The Show or hide the tree hotkey failed', description: 'the tree pane is gone' })
})

const askedRequests = (calls: readonly TestCall[]) => calls.flatMap(({ call, args: [input] }) => (call === 'cmod.call' && (input as { readonly input: { readonly isAsked?: true } | null }).input?.isAsked === true ? [(input as { readonly input: unknown }).input] : []))

test("a hotkey whose listener drops page.open's promise asks the cmod plugin as the person, which opens the page in the person's frame", async () => {
  let page: Page | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      hotkeys: { toggle: { title: 'Show or hide the page', default: 'ctrl+i' } },
      setup(mod) {
        const added = mod.pages.add({ id: 'demo', title: 'Items', render: () => Text({ children: 'no items' }) })
        page = added
        mod.hotkeys.toggle.onPress(() => void added.open({ focus: true }))
      },
    }),
  )

  await tested.hotkey('toggle')

  expect(askedRequests(tested.calls)).toEqual([{ requests: [{ open: 'demo', focus: true }], isAsked: true }])
  expect(tested.shown.page.id).toBe('demo')
  expect([page?.isShown, page?.isFocused]).toEqual([true, true])
})

test("a slash command whose reply drops settings.open's promise opens Settings in the person's frame", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.settings.add({ id: 'branches', title: 'Branches', render: () => Text({ children: 'main' }) })
        mod.use(slashCommand({ name: 'branches', description: 'Show the settings', reply: () => void mod.settings.open() }))
      },
    }),
  )

  expect(await tested.type('/branches')).toEqual({})

  expect(askedRequests(tested.calls)).toEqual([{ requests: [{ settings: true }], isAsked: true }])
  expect(tested.shown.view.id).toBe('branches')
})

test("a hotkey's combo is the one keybindings.json binds to it, which a person may have changed, and undefined while none does", async () => {
  let combos: unknown[] = []
  const keybindings = { bindings: [{ context: 'Chat', bindings: { 'ctrl+e': 'command:demo--toggle', 'ctrl+k': 'command:other--toggle' } }] }
  const tested = testMod(
    defineMod({
      name: 'demo',
      hotkeys: { toggle: { title: 'Show or hide the tree', default: 'ctrl+t' }, reveal: { title: 'Reveal the file', default: 'ctrl+r' } },
      setup: (mod) => void (combos = [mod.hotkeys.toggle.combo, mod.hotkeys.reveal.combo]),
    }),
    { files: { '/test/home/.claude/keybindings.json': JSON.stringify(keybindings) } },
  )

  await tested.start()

  expect(combos).toEqual(['ctrl+e', undefined])
})

test('a hotkey without a default registers its command and has no combo, and once the person binds one its press runs the listeners', async () => {
  const withBindings = (keybindings: Readonly<Record<string, string>>) => {
    const seen: { combo?: string | undefined; presses: number } = { presses: 0 }
    const tested = testMod(
      defineMod({
        name: 'demo',
        hotkeys: { next: { title: 'Open the next item' } },
        setup(mod) {
          seen.combo = mod.hotkeys.next.combo
          mod.hotkeys.next.onPress(() => void (seen.presses += 1))
        },
      }),
      { files: { '/test/home/.claude/keybindings.json': JSON.stringify({ bindings: [{ context: 'Chat', bindings: keybindings }] }) } },
    )
    return { tested, seen }
  }
  const unbound = withBindings({})
  const bound = withBindings({ 'ctrl+n': 'command:demo--next' })

  await unbound.tested.start()
  await bound.tested.hotkey('next')

  expect(unbound.tested.shown.commands).toContain('demo--next')
  expect(unbound.seen).toEqual({ combo: undefined, presses: 0 })
  expect(bound.seen).toEqual({ combo: 'ctrl+n', presses: 1 })
})

test('a hotkey default that is not a combo throws in defineMod', () => {
  expect(() => defineMod({ name: 'demo', hotkeys: { toggle: { title: 'Toggle', default: 't' as never } }, setup: () => undefined })).toThrow('demo: hotkeys.toggle defaults to "t", which is not a combo. Give one or two of ctrl, alt, shift, meta in that order, then a key, such as "ctrl+q" or "ctrl+shift+k".')
  expect(() => defineMod({ name: 'demo', hotkeys: { a: { title: 'A', default: 'ctrl+t' }, b: { title: 'B', default: 'ctrl+t' } }, setup: () => undefined })).toThrow('demo: hotkeys.b defaults to ctrl+t, which hotkeys.a has too. Give each hotkey its own combo.')
  expect(() => defineMod({ name: 'demo', hotkeys: { a: { title: 'A' }, b: { title: 'B', default: 'ctrl+t' }, c: { title: 'C', default: 'ctrl+t' } }, setup: () => undefined })).toThrow('demo: hotkeys.c defaults to ctrl+t, which hotkeys.b has too. Give each hotkey its own combo.')
})

test('a removed timer stops, and says it stopped', async () => {
  let timer: Timer | undefined
  let fired = 0
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void (timer = mod.every(1000, () => void (fired += 1))) }))
  await tested.start()

  expect(timer?.isRunning).toBe(true)
  timer?.stop()

  expect(timer?.isRunning).toBe(false)
  expect(fired).toBe(0)
})

test('setting mod.state.global to the value another session already stored writes nothing, so a store another session holds locked fails nothing', async () => {
  let held: Mod<{ global: { checkedAt: readonly number[] } }> | undefined
  const lifecycle = createLifecycle(defineMod({ name: 'demo', state: { global: { checkedAt: [0, 0] as readonly number[] } }, setup: (mod) => void (held = mod) }))
  const fake = fakeClaude({ name: 'demo', root: '/test/plugins/demo' })
  fake.store.set('demo.checkedAt', [1, 2])
  const lockHeld = async () => {
    throw new Error('demo: $.store.set failed: Lock file is already being held')
  }
  await lifecycle.start({ ...fake.claude, store: { ...fake.claude.store, set: lockHeld, delete: lockHeld } }, async () => ({ name: 'demo', root: '/test/plugins/demo', version: '1.0.0', store: '/test/store', isInstalled: true, shouldRecord: false, steps: {} }))

  if (held === undefined) throw new Error('demo did not set up')
  held.state.global.checkedAt = [1, 2]
  await fake.settle()

  expect([fake.store.get('demo.checkedAt'), fake.calls.filter(({ args }) => JSON.stringify(args).includes('Could not keep state.global.checkedAt')).length]).toEqual([[1, 2], 0])
})

async function stateOnHeldStore(refusals: number) {
  let held: Mod<{ global: { count: number } }> | undefined
  const lifecycle = createLifecycle(defineMod({ name: 'demo', state: { global: { count: 0 } }, setup: (mod) => void (held = mod) }))
  const fake = fakeClaude({ name: 'demo', root: '/test/plugins/demo' })
  let left = refusals
  const set = fake.claude.store.set
  const lockHeld: ModSession['store']['set'] = async (key, value) => {
    if (key !== 'demo.count' || left === 0) return set(key, value)
    left -= 1
    throw new Error('demo: $.store.set failed: Lock file is already being held')
  }
  const later: (() => void)[] = []
  const after: ModSession['clock']['after'] = (ms, run) => (ms === writebackMs ? (later.push(run), { cancel: () => undefined }) : fake.claude.clock.after(ms, run))
  await lifecycle.start({ ...fake.claude, store: { ...fake.claude.store, set: lockHeld }, clock: { ...fake.claude.clock, after } }, async () => ({ name: 'demo', root: '/test/plugins/demo', version: '1.0.0', store: '/test/store', isInstalled: true, shouldRecord: false, steps: {} }))
  if (held === undefined) throw new Error('demo did not set up')
  const mod = held
  const writeBack = async () => {
    while (later.length > 0) {
      later.shift()?.()
      await fake.settle()
    }
  }
  const reports = () => fake.calls.filter(({ args }) => JSON.stringify(args).includes('Could not keep state.global.count')).length
  return { mod, fake, lifecycle, writeBack, reports }
}

test('a mod.state.global write that meets a held store lock is written again later with the newest value, and reports no failure', async () => {
  const { mod, fake, writeBack, reports } = await stateOnHeldStore(2)

  mod.state.global.count = 1
  await fake.settle()
  mod.state.global.count = 2
  await fake.settle()
  await writeBack()

  expect([fake.store.get('demo.count'), reports()]).toEqual([2, 0])
})

test("a refused mod.state.global write that another session's later write overtook stays unwritten, so the other session's value stands", async () => {
  const { mod, fake, writeBack, reports } = await stateOnHeldStore(1)

  mod.state.global.count = 1
  await fake.settle()
  fake.store.set('demo.count', 2)
  await writeBack()

  expect([fake.store.get('demo.count'), reports()]).toEqual([2, 0])
})

test('a mod.state.global write the store still refuses when the session ends leaves a Could not keep failure in the Log', async () => {
  const { mod, fake, lifecycle, reports } = await stateOnHeldStore(5)

  mod.state.global.count = 1
  await fake.settle()
  await lifecycle.route('classic.SessionEnd', { hook_event_name: 'SessionEnd', session_id: 'test-session', transcript_path: '', cwd: '/test', reason: 'logout' } as never, async () => ({}))
  await fake.settle()

  expect([fake.store.get('demo.count'), reports()]).toEqual([undefined, 1])
})

test("a mod's beforeSend sees the mail its session sends and answers the from it goes out with, and its matcher keeps other recipients' mail as written", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSend({ session: SessionId.parse('worker') }, () => ({ from: SessionId.parse('orchestrator') }))
      },
    }),
  )
  await tested.start()

  expect([await tested.raise.beforeSend({ session: SessionId.parse('worker'), text: 'The deploy is green.' }), await tested.raise.beforeSend({ session: SessionId.parse('planner') })]).toEqual([{ from: SessionId.parse('orchestrator') }, undefined])
})

test('Session.mail reads the mail a session received, and one mail by its id', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: SessionId.parse('worker'), title: 'Worker', isRunning: true }] })
  await tested.start()
  const worker = await sessions.get(SessionId.parse('worker'))
  await worker.send({ type: Prompt, text: 'Deploy it.' })
  await worker.send({ type: Prompt, text: 'Then tell me.' })

  expect([(await worker.mail()).map((mail) => [mail.to, mail.text]), (await worker.mail({ id: MailId.parse(2) })).map((mail) => mail.text)]).toEqual([
    [
      ['worker', 'Deploy it.'],
      ['worker', 'Then tell me.'],
    ],
    ['Then tell me.'],
  ])
})

test("a mail the session sends goes out as its beforeSend answers, sent by the session, and each session it names reads it", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSend({ session: SessionId.parse('worker') }, () => ({ from: SessionId.parse('orchestrator') }))
      },
    }),
    { sessions: [{ id: SessionId.parse('worker'), title: 'Worker', isRunning: true }, { id: SessionId.parse('orchestrator'), title: 'Orchestrator', isRunning: true }] },
  )
  await tested.start()
  const here = sessions.current.id
  const worker = await sessions.get(SessionId.parse('worker'))
  await worker.send({ type: Prompt, text: 'Deploy it.', as: Session })
  const ofEach = async (id: SessionId): Promise<readonly Mail[]> => (await sessions.get(id)).mail()

  expect((await ofEach(SessionId.parse('worker'))).map((mail) => [mail.to, mail.from, mail.sender, mail.text])).toEqual([['worker', 'orchestrator', here, 'Deploy it.']])
  expect((await ofEach(SessionId.parse('orchestrator'))).map((mail) => mail.text)).toEqual(['Deploy it.'])
  expect((await ofEach(here)).map((mail) => mail.text)).toEqual(['Deploy it.'])
})

test("a mod tells the cmod plugin it started only after it told every listener its setup added, so the session's first prompt never runs before the mod hears it", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSend(() => undefined)
        sessions.current.onTurnEnd(() => undefined)
      },
    }),
  )
  await tested.start()
  const told = tested.calls.flatMap(({ call, args: [input] }) => {
    if (call !== 'cmod.call') return []
    const { method, input: sent } = input as { readonly method: string; readonly input: { readonly isStart?: true } }
    return method === 'cmod:partsChanged' ? (sent.isStart === true ? ['started'] : []) : method === 'cmod:subscribe' || method === 'cmod:watchBefore' ? [method] : []
  })

  expect(told).toEqual(['cmod:subscribe', 'cmod:watchBefore', 'started'])
})

test("raise.beforeMail keeps the mail as the listener answered it, redirected with its via, and testMod's mail option keeps mail other sessions sent, so a test reads routing from stored mail", async () => {
  const child = SessionId.parse('child')
  const jarvis = SessionId.parse('jarvis')
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeMail(async (mail) => {
          const replies = await sessions.current.mail()
          const routed = replies.find((each) => each.to === mail.from && each.sender !== undefined)
          return routed?.sender === undefined ? undefined : { session: routed.sender }
        })
      },
    }),
    { sessions: [{ id: 'child', title: 'Child', isRunning: true }], mail: [{ session: jarvis, from: SessionId.parse('test-session'), sender: child, text: 'Done.' }] },
  )
  await tested.start()

  expect(await tested.raise.beforeMail({ from: jarvis, text: 'One more thing.' })).toEqual({ session: child })
  expect((await (await sessions.get(child)).mail()).map((mail) => [mail.session, mail.via, mail.text])).toEqual([
    [jarvis, [], 'Done.'],
    [child, [SessionId.parse('test-session')], 'One more thing.'],
  ])
})

test("raise.beforeMail keeps a discarded mail with its reason in the session's mail, and delivers a person's mail as kept", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeMail((mail) => ({ discard: `a duplicate of ${mail.text}` }))
      },
    }),
  )
  await tested.start()

  expect(await tested.raise.beforeMail({ text: 'Rerun the deploy' })).toEqual({ discard: 'a duplicate of Rerun the deploy' })
  await tested.raise.beforeMail({ text: 'Ship it.', asUser: true })
  expect((await sessions.current.mail()).map((mail) => [mail.text, mail.discarded])).toEqual([
    ['Rerun the deploy', 'a duplicate of Rerun the deploy'],
    ['Ship it.', undefined],
  ])
})

const retriesInstallsAtOnce = (fakes: { clock: { after?: (ms: number, fire: () => void) => { cancel(): void } } }) => {
  fakes.clock.after = (ms, fire) => {
    if (ms === installRetryMs || ms === 0) void Promise.resolve().then(fire)
    return { cancel: () => undefined }
  }
}

test("a mod that starts while cmod is still installing reads the session's real metadata from its first line of setup, and nothing reaches the Log, as a VS Code extension activates only after its dependencies", async () => {
  let atSetup: unknown
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        atSetup = sessions.current.metadata
      },
    }),
    { sessions: [{ id: SessionId.parse('test-session'), title: 'Here', isRunning: true, metadata: { demo: { lane: 'a' } } }] },
  )
  retriesInstallsAtOnce(tested.fakes)
  const answer = tested.fakes.cmod.call as NonNullable<typeof tested.fakes.cmod.call>
  const logged: unknown[] = []
  let installingFor = 3
  tested.fakes.cmod.call = async (call) => {
    if (call.method === 'cmod:failed') logged.push(call.input)
    if (call.method === 'cmod:currentSession' && installingFor > 0) {
      installingFor -= 1
      return calledAnswer('demo', { deny: "cmod is installing. Try again when it's ready." })
    }
    return answer(call)
  }
  await tested.start()

  expect({ atSetup, logged }).toEqual({ atSetup: { demo: { lane: 'a' } }, logged: [] })
})

test("a mod's listener whose dependency is still installing gets the dependency's answer once it installed, and nothing reaches the Log, as a VS Code extension's call waits for the extension it depends on to activate", async () => {
  const answers: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'consumer',
      setup(mod) {
        sessions.current.onSessionStart(async () => void answers.push(await mod.dependencies.provider.signatures({ path: 'src/a.ts' })), { timeoutMs: 60_000 })
      },
    }),
  )
  retriesInstallsAtOnce(tested.fakes)
  const answer = tested.fakes.cmod.call as NonNullable<typeof tested.fakes.cmod.call>
  const logged: unknown[] = []
  let installingFor = 2
  tested.fakes.cmod.call = async (call) => {
    if (call.method === 'cmod:failed') logged.push(call.input)
    if (call.to !== 'provider') return answer(call)
    if (installingFor > 0) {
      installingFor -= 1
      return calledAnswer('consumer', { deny: "provider is installing. Try again when it's ready." })
    }
    return [{ name: 'parse' }]
  }
  await tested.raise.onSessionStart({ source: 'startup' })

  expect({ answers, logged, toasts: tested.shown.toasts.filter((toast) => toast.type !== 'success') }).toEqual({ answers: [[{ name: 'parse' }]], logged: [], toasts: [] })
})

test("a mod that starts during a cmod install, while cmod and its dependency both still install, starts with the session's metadata, its option, and its state, its dependency call answers, and nothing reaches the Log", async () => {
  const seen: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'consumer',
      state: { session: { lane: 'none' } },
      options: { branch: option.text({ title: 'Branch', description: 'The branch to watch', default: 'main' }) },
      setup(mod) {
        mod.state.session.lane = String((sessions.current.metadata['consumer'] as { readonly lane?: string } | undefined)?.lane ?? 'none')
        seen.push({ atSetup: sessions.current.metadata, branch: mod.options.branch })
        sessions.current.onSessionStart(async () => void seen.push({ applied: await mod.dependencies.provider.signatures({ path: mod.state.session.lane }) }), { timeoutMs: 60_000 })
      },
    }),
    { options: { branch: 'develop' }, sessions: [{ id: SessionId.parse('test-session'), title: 'Here', isRunning: true, metadata: { consumer: { lane: 'a' } } }] },
  )
  retriesInstallsAtOnce(tested.fakes)
  const answer = tested.fakes.cmod.call as NonNullable<typeof tested.fakes.cmod.call>
  const logged: unknown[] = []
  let cmodInstallsFor = 3
  let providerInstallsFor = 2
  tested.fakes.cmod.call = async (call) => {
    if (call.method === 'cmod:failed') logged.push(call.input)
    if (call.method === 'cmod:currentSession' && cmodInstallsFor > 0) {
      cmodInstallsFor -= 1
      return calledAnswer('consumer', { deny: "cmod is installing. Try again when it's ready." })
    }
    if (call.to !== 'provider') return answer(call)
    if (providerInstallsFor > 0) {
      providerInstallsFor -= 1
      return calledAnswer('consumer', { deny: "provider is installing. Try again when it's ready." })
    }
    return [{ name: `applied ${(call.input as { readonly path: string }).path}` }]
  }
  await tested.start()
  await tested.raise.onSessionStart({ source: 'startup' })

  expect({ seen, lane: tested.state.session.lane, logged, toasts: tested.shown.toasts.filter((toast) => toast.type !== 'success') }).toEqual({ seen: [{ atSetup: { consumer: { lane: 'a' } }, branch: 'develop' }, { applied: [{ name: 'applied a' }] }], lane: 'a', logged: [], toasts: [] })
})

test("a mod's setup reads the session's metadata from its first line, as it does after a reload restarts the mod mid-session", async () => {
  let atSetup: unknown
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        atSetup = sessions.current.metadata
      },
    }),
    { sessions: [{ id: SessionId.parse('test-session'), title: 'Here', isRunning: true, metadata: { demo: { memory: 'global' } } }] },
  )
  await tested.start()

  expect([atSetup, sessions.current.metadata]).toEqual([{ demo: { memory: 'global' } }, { demo: { memory: 'global' } }])
})

test("a view whose app names another mod's resource fails with An app shows only its own mod's ui:// resources.", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void mod.views.add({ id: 'runs', title: 'Runs', app: 'ui://other/runs', fallback: 'Runs need the browser app.' }).open() }))

  const lines = (await tested.shown.view.lines()).join('\n')

  expect(lines).toContain("An app shows only its own mod's ui:// resources.")
  expect(lines).not.toContain('Runs need the browser app.')
})

test("a view whose app names its own mod's resource draws a card with its title and fallback text in Claude Code, and no Open in browser button while no browser app is known", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void mod.views.add({ id: 'runs', title: 'Runs', app: 'ui://demo/runs', fallback: 'Runs need the browser app.' }).open() }))

  const lines = (await tested.shown.view.lines()).map((line) => line.replace(/^│ ?| *│$/g, '').trim())

  expect(lines.slice(1, 3)).toEqual(['Runs', 'Runs need the browser app.'])
  expect(lines.join('\n')).not.toContain('Open in browser')
})

test('mod.resources.add refuses a uri outside the mod\'s ui:// resources', async () => {
  let resources: Mod['resources'] | undefined
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void (resources = mod.resources) }))
  await tested.start()
  const read = () => ({ contents: [] })

  expect(() => resources?.add({ uri: 'ui://other/runs', read })).toThrow('mod.resources.add takes a ui://demo/ uri of this mod, got ui://other/runs.')
  expect(() => resources?.add({ uri: 'https://demo/runs', read })).toThrow('mod.resources.add takes a ui://demo/ uri of this mod, got https://demo/runs.')
  expect(() => resources?.add({ uri: 'ui://demo/runs', read })).not.toThrow()
})

test('a mod answers a read of its resource from the cmod plugin, and changed() tells the cmod plugin the uri, once the resource is added', async () => {
  const text = '<p>Runs</p>'
  let resource: ReturnType<Mod['resources']['add']> | undefined
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void (resource = mod.resources.add({ uri: 'ui://demo/runs', read: (uri) => ({ contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text }] }) })) }))
  await tested.start()

  const read = await tested.fire('cmod.call', { to: 'demo', method: 'cmod:readResource', input: { uri: 'ui://demo/runs' }, caller: 'cmod' })
  resource?.changed()
  await tested.settle()
  const told = tested.calls.flatMap(({ call, args: [input] }) => (call === 'cmod.call' && (input as { readonly method: string }).method === 'cmod:partsChanged' ? [(input as { readonly input: { readonly resources?: string[] } }).input.resources] : [])).filter((each) => each !== undefined)

  expect(calledAnswer('demo', read)).toEqual({ contents: [{ uri: 'ui://demo/runs', mimeType: 'text/html;profile=mcp-app', text }] })
  expect(told).toEqual([['ui://demo/runs']])
})

test('device.list answers every device the cmod/Devices provider links, with whether each is reachable now, and device.add and device.remove hand it the device', async () => {
  const added: unknown[] = []
  const removed: unknown[] = []
  const studio = { id: 'c0ffee00c0ffee00c0ffee00c0ffee00', name: 'mac-studio', os: 'darwin', arch: 'arm64' } as const
  const devbox = { id: 'deadbeefdeadbeefdeadbeefdeadbeef', name: 'devbox', os: 'linux', arch: 'x64' } as const
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }), {
    providers: [
      {
        name: 'cmod/Devices',
        mod: 'anyhost',
        program: 'anyhost',
        methods: {
          devices: () => [{ ...studio, isReachable: true }, { ...devbox, isReachable: false }],
          send: () => undefined,
          add: (target) => (added.push(target), devbox),
          remove: (each) => (removed.push(each), null),
        },
      },
    ],
  })
  await tested.start()

  const listed = await device.list()
  const linked = await device.add({ host: 'devbox.tail', user: 'jordan' })
  await device.remove(linked)

  expect(listed.map((each) => [each.device.name, each.device.os, each.isReachable])).toEqual([['mac-studio', 'darwin', true], ['devbox', 'linux', false]])
  expect([added, removed, linked.name]).toEqual([[{ host: 'devbox.tail', user: 'jordan' }], [{ id: devbox.id, name: 'devbox' }], 'devbox'])
})
