import { expect, test } from 'bun:test'
import { claudeCodeHarness } from '../../src/records.js'
import { AttachedFile, defineMod, NativeId, Note, Prompt, Reply, SessionId, sessions, ToolCall, ToolResult, type AttachmentType, type Subscription, type Turn } from '../../src/mod.js'
import { DeviceId, Sequence } from '../../src/ids.js'
import type { SequencedChange, SessionSubscribed } from '../../src/runtime/interfaces.js'
import { conversationMethods, createSessionsClient } from '../../src/runtime/sessions.js'
import type { ProcessStatus, SessionEvent } from '../../src/session/session.js'
import type { SessionData } from '../../src/session/conversation.js'
import { Message } from '../../src/session/context/turn/message/message.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/testing/claude-code.js'
import { fakeClaude } from '../../src/testing/fake-claude.js'

test("a task's owner is a session: its agent type, its goal from its first prompt, and its own turns", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const id = await tested.startTask({ title: 'Find the pane', agentType: 'Explore', model: 'haiku' })
  await tested.add({ type: Prompt, text: 'Find where the tree pane is drawn.' }, { task: id })
  await tested.add({ type: Reply, text: 'In tree.ts.' }, { task: id })

  const [task] = await sessions.current.goal.tasks()
  const owner = task!.owner
  const [turn] = await owner.turns()

  expect([owner.id, owner.agentType, owner.model, owner.isRunning]).toEqual([id, 'Explore', 'haiku', true])
  expect(await owner.goal.text()).toBe('Find where the tree pane is drawn.')
  expect((await turn!.messages()).map((message) => message.type)).toEqual([Prompt, Reply])
  expect((await owner.context()).number).toBe(1)
})

test('sessions.current.turn() is the running turn, and none once Claude stops', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })

  expect((await sessions.current.turn())?.prompt.text).toBe('Rename the tree pane')
  expect((await sessions.current.context()).number).toBe(1)

  await tested.endTurn()

  expect(await sessions.current.turn()).toBeUndefined()
})

test("a turn hears only its own messages, a session only its own agent's, and the goal every agent's", async () => {
  const inTurn: string[] = []
  const inMain: string[] = []
  const inSession: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup() {
        sessions.current.onTurnStart({ prompt: { text: 'First' } }, (turn: Turn) => void turn.onReply((reply) => void inTurn.push(reply.text)))
        sessions.current.onMessage((message) => void inMain.push(message.type))
        ;sessions.current.goal.onMessage({ task: /./ }, (message) => void inSession.push(message.type))
      },
    }),
  )
  await tested.start()
  await tested.add({ type: Prompt, text: 'First' })
  await tested.add({ type: Reply, text: 'one' })
  await tested.endTurn()
  await tested.add({ type: Prompt, text: 'Second' })
  await tested.add({ type: Reply, text: 'two' })
  const task = await tested.startTask({ title: 'Look' })
  await tested.add({ type: Reply, text: 'Looked.' }, { task })

  expect(inTurn).toEqual(['one'])
  expect(inMain).toEqual([Note, Prompt, Reply, Prompt, Reply])
  expect(inSession).toEqual([Reply])
})

test("a task hears its subtask's replies, though it listens only for replies", async () => {
  const heard: string[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const parent = await tested.startTask({ title: 'Find the pane' })
  const [task] = await sessions.current.goal.tasks()
  task!.onReply((reply) => void heard.push(reply.text))
  await tested.settle()

  const child = await tested.startTask({ title: 'Read tree.ts', parent })
  await tested.add({ type: Reply, text: 'Found it.' }, { task: child })

  expect(heard).toEqual(['Found it.'])
})

test("a running task of this session holds its status, its teammate name, and the plugin that spawned it, as Claude Code lists them", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const id = await tested.startTask({ title: 'Find the pane' })
  tested.fakes.agent.list = async () => [{ id, description: 'Find the pane', type: 'Explore', status: 'waiting', name: 'scout', spawnedBy: 'scoper' } as never]

  const [task] = await sessions.current.goal.tasks()

  expect([task?.status, task?.name, task?.spawnedBy]).toEqual(['waiting', 'scout', 'scoper'])
})

test("a task refuses its subtask's start", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const parent = await tested.startTask({ title: 'Find the pane' })
  const [task] = await sessions.current.goal.tasks()
  task!.beforeTaskStart(() => ({ refuse: 'No subtasks' }))
  await tested.settle()

  expect(await claudeCodeOf(tested).fire('agent.spawn', { prompt: 'Read tree.ts', description: 'Read', tool_use_id: 'toolu_9', parentAgentId: parent, parentModel: 'opus' } as never)).toEqual({ deny: 'No subtasks' })
})

test("beforePrompt in a task hears the spawn's prompt, with the agent type of the agent it starts, when Claude Code starts the subagent inside the spawn, before cmod knows its task, and its note reaches the subagent", async () => {
  const prompts: { text: string; task: string | undefined; agentType: string | undefined }[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  ;sessions.current.goal.beforePrompt({ task: /./ }, (prompt) => {
    prompts.push({ text: prompt.text, task: prompt.task, agentType: prompt.agentType })
    return { note: 'You are in read-only mode.' }
  })
  await tested.settle()

  await claudeCodeOf(tested).fire('agent.spawn', { prompt: 'Find the pane', description: 'Find', subagentType: 'Explore', tool_use_id: 'toolu_9', parentModel: 'opus' } as never)

  expect(prompts).toEqual([{ text: 'Find the pane', task: 'agent-1', agentType: 'Explore' }])
  expect(tested.shown.notes).toEqual(['You are in read-only mode.'])
})

test("beforeTurnEnd hears isAfterRefusal on the stop that follows its own refusal, so it can let the agent stop the second time", async () => {
  const heard: (true | undefined)[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  sessions.current.beforeTurnEnd((turn) => {
    heard.push(turn.isAfterRefusal)
    return turn.isAfterRefusal === true ? undefined : { refuse: 'Name the file first' }
  })
  await tested.settle()

  const first = await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false, last_assistant_message: 'Renamed it.' } as never)
  const second = await claudeCodeOf(tested).fire('Stop', { stop_hook_active: true, last_assistant_message: 'It is src/panes/tree.tsx.' } as never)

  expect(heard).toEqual([undefined, true])
  expect(first).toMatchObject({ block: 'Name the file first' })
  expect(second).not.toHaveProperty('block')
})

test("a goal refuses its session's top-level task starts", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  ;sessions.current.goal.beforeTaskStart(() => ({ refuse: 'No new tasks' }))
  await tested.settle()

  expect(await claudeCodeOf(tested).fire('agent.spawn', { prompt: 'Find the pane', description: 'Find', tool_use_id: 'toolu_9', parentModel: 'opus' } as never)).toEqual({ deny: 'No new tasks' })
})

test("a task's owner keeps its context through a compaction and its turn through a stop, when its listeners refuse", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const id = await tested.startTask({ title: 'Find the pane' })
  await tested.add({ type: Prompt, text: 'Find where the tree pane is drawn.' }, { task: id })
  const [task] = await sessions.current.goal.tasks()
  task!.owner.beforeContextEnd(() => ({ refuse: 'Keep the findings' }))
  task!.owner.beforeTurnEnd(() => ({ refuse: 'Name the file first' }))
  await tested.settle()

  expect(await claudeCodeOf(tested).fire('session.compact', { trigger: 'auto', agentId: id } as never)).toEqual({ skip: 'Keep the findings' })
  expect(await claudeCodeOf(tested).fire('SubagentStop', { agent_id: id, agent_type: 'general-purpose' } as never)).toMatchObject({ block: 'Name the file first' })
})

test('a stop the person cut off with Esc asks no beforeTurnEnd listener and refuses nothing, one cut off mid-ask stops its listener at once, and an answered stop still asks', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const id = await tested.startTask({ title: 'Find the pane' })
  await tested.add({ type: Prompt, text: 'Find where the tree pane is drawn.' }, { task: id })
  const [task] = await sessions.current.goal.tasks()
  const asked: string[] = []
  let checking: (signal: AbortSignal) => void = () => undefined
  const slowCheck = new Promise<AbortSignal>((resolve) => (checking = resolve))
  sessions.current.beforeTurnEnd(async (turn, { signal }) => {
    asked.push(turn.prompt.text)
    if (turn.prompt.text !== 'Run the slow checks') return { refuse: 'Run the tests first.' }
    checking(signal)
    await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()))
    return { refuse: 'Run the tests first.' }
  })
  task!.owner.beforeTurnEnd(() => (asked.push('task'), { refuse: 'Name the file first' }))
  await tested.settle()
  const code = claudeCodeOf(tested)
  const pressed = () => {
    const esc = new AbortController()
    esc.abort(new Error('user-cancel'))
    return esc.signal
  }

  expect(await code.fire('Stop', { stop_hook_active: false, last_assistant_message: 'Renamed it.' } as never, {}, pressed())).toEqual({})
  expect(await code.fire('SubagentStop', { agent_id: id, agent_type: 'general-purpose', stop_hook_active: false, last_assistant_message: 'In tree.ts.' } as never, {}, pressed())).toEqual({})
  expect(asked).toEqual([])

  await tested.add({ type: Prompt, text: 'Run the slow checks' })
  const esc = new AbortController()
  const stopping = code.fire('Stop', { stop_hook_active: false, last_assistant_message: 'Checking.' } as never, {}, esc.signal)
  const listening = await slowCheck
  esc.abort(new Error('user-cancel'))
  expect(await stopping).toEqual({})
  expect(listening.aborted).toBe(true)

  await tested.add({ type: Prompt, text: 'Ship it' })
  expect(await code.fire('Stop', { stop_hook_active: false, last_assistant_message: 'Shipped.' } as never)).toEqual({ block: 'Run the tests first.' })
  expect(asked).toEqual(['Run the slow checks', 'Ship it'])
})

test("a summary answer to a compaction becomes the conversation that replaces it, so no model writes one, and a refusal still keeps the context", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const summarizing = sessions.current.beforeContextEnd(() => ({ summary: 'The tree pane is drawn in src/tree.tsx.' }))
  await tested.settle()

  expect(await tested.raise.beforeContextEnd()).toEqual({ summary: 'The tree pane is drawn in src/tree.tsx.' })
  expect(await claudeCodeOf(tested).fire('session.compact', { trigger: 'manual', messages: [] } as never)).toEqual({ messages: [{ role: 'user', text: 'The tree pane is drawn in src/tree.tsx.', toolUses: [] }] })

  sessions.current.beforeContextEnd(() => ({ refuse: 'Keep the findings' }))
  await tested.settle()
  expect(await claudeCodeOf(tested).fire('session.compact', { trigger: 'manual', messages: [] } as never)).toEqual({ skip: 'Keep the findings' })
  summarizing.remove()
})

test("a note at the session's turn end, at a task owner's turn end, and on a tool call reaches Claude in the mod's tag", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const id = await tested.startTask({ title: 'Find the pane' })
  await tested.add({ type: Prompt, text: 'Find where the tree pane is drawn.' }, { task: id })
  const [task] = await sessions.current.goal.tasks()
  sessions.current.beforeTurnEnd(() => ({ note: 'Run the tests before you stop.' }))
  task!.owner.beforeTurnEnd(() => ({ note: 'Name the file.' }))
  sessions.current.beforeToolCall({ name: 'Edit' }, () => ({ note: 'src/gen is generated. Edit src/schema instead.' }))
  await tested.settle()
  const code = claudeCodeOf(tested)

  expect(await code.fire('Stop', {} as never)).toMatchObject({ additionalContext: ['<demo_mod>\nRun the tests before you stop.\n</demo_mod>'] })
  expect(await code.fire('SubagentStop', { agent_id: id, agent_type: 'general-purpose' } as never)).toMatchObject({ additionalContext: ['<demo_mod>\nName the file.\n</demo_mod>'] })
  expect(await code.fire('tool.call', { tool: 'Edit', tool_use_id: 'toolu_3', file_path: '/work/src/gen/a.ts', old_string: 'a', new_string: 'b' } as never, { result: 'edited' } as never)).toEqual({
    result: 'edited',
    context: ['<demo_mod>\nsrc/gen is generated. Edit src/schema instead.\n</demo_mod>'],
  })
})

test('beforeAttachedFile keeps a file out of what Claude reads, or rewrites it, and beforeInstructionFile still answers for a CLAUDE.md', async () => {
  const heard: unknown[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Read the config' })
  sessions.current.beforeAttachedFile({ path: /\.env$/ }, () => ({ refuse: '.env holds secrets' }))
  sessions.current.beforeAttachedFile({ path: /notes\.txt$/ }, (file) => (heard.push({ path: file.path, attachmentType: file.attachmentType }), { text: 'The notes are private.' }))
  sessions.current.beforeInstructionFile(() => ({ text: 'Use tabs.' }))
  await tested.settle()
  const attached = (type: string, text: string) => claudeCodeOf(tested).fire('prompt.attachment', { type, text, origin: { kind: 'engine' } } as never, { text } as never)

  expect(await attached('file', 'Called the Read tool with the following input: {"file_path":"/work/.env"}\nResult of calling the Read tool: KEY=1')).toEqual({ text: null })
  expect(await attached('file', 'Called the Read tool with the following input: {"file_path":"/work/notes.txt"}\nResult of calling the Read tool: launch code')).toEqual({ text: 'The notes are private.' })
  expect(await attached('compact_file_reference', 'Note: /work/big.log was read before the last conversation was summarized, but the contents are too large to include.')).toEqual({ text: 'Note: /work/big.log was read before the last conversation was summarized, but the contents are too large to include.' })
  expect(await attached('nested_memory', 'Contents of /work/src/CLAUDE.md:\n\nUse spaces.')).toEqual({ text: 'Use tabs.' })
  expect(heard).toEqual([{ path: '/work/notes.txt', attachmentType: 'contents' }])
})

test('an attached file a test adds reaches the mod as the attachment type it was given', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Read the config' })
  const types: AttachmentType[] = ['contents', 'reference', 'change']

  const added = await Promise.all(types.map((attachmentType) => tested.add({ type: AttachedFile, path: '/work/config.ts', attachmentType, text: 'export const port = 1' })))

  expect(added.flat().map((message) => (message.type === AttachedFile ? message.attachmentType : message.type))).toEqual(types)
})

test("a message sent to a task meets that task's prompt guard, and never the session's own", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const id = await tested.startTask({ title: 'Find the pane' })
  const [task] = await sessions.current.goal.tasks()
  task!.owner.beforePrompt(() => ({ refuse: 'Task guard' }))
  ;(await sessions.current.context()).beforePrompt(() => ({ refuse: 'Main context only' }))
  await tested.settle()

  expect(await claudeCodeOf(tested).fire('session.receive', { origin: { kind: 'peer', plugin: 'other' }, text: 'Deploy production', agentId: id } as never, { text: 'Deploy production' } as never)).toEqual({ consumed: 'Task guard' })
})

test('a subtask closes when its result reaches the parent task', async () => {
  const ended: string[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const parent = await tested.startTask({ title: 'Find the pane' })
  const child = await tested.startTask({ title: 'Read tree.ts', parent, openedBy: 'toolu_child' })
  ;sessions.current.goal.onTaskEnd((task) => void ended.push(task.id))
  await tested.settle()

  await tested.add({ type: ToolResult, callId: 'toolu_child', output: 'Read it.', isError: false }, { task: parent })

  expect(ended).toEqual([child])
})

test("a session's context hears only the session's own messages, not a task's in a context with the same number", async () => {
  const heard: string[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Main loop prompt' })
  ;(await sessions.current.context()).onReply((reply) => void heard.push(reply.text))
  await tested.settle()

  const task = await tested.startTask({ title: 'Look' })
  await tested.add({ type: Reply, text: 'Task reply' }, { task })
  await tested.add({ type: Reply, text: 'Main reply' })

  expect(heard).toEqual(['Main reply'])
})

test("a task's TurnStart payload reads that task's messages", async () => {
  const read: string[][] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const id = await tested.startTask({ title: 'Find the pane' })
  ;sessions.current.goal.onTurnStart({ prompt: { task: id } }, (turn: Turn) => void turn.messages().then((messages) => read.push(messages.map((message) => message.type))))
  await tested.settle()

  await tested.add({ type: Prompt, text: 'Find where the tree pane is drawn.' }, { task: id })
  await tested.settle()

  expect(read).toEqual([[Prompt]])
})

test('a listener on a turn that has ended throws, naming the turn', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  await tested.endTurn()

  const [ended] = await sessions.current.turns()

  expect(() => ended!.onReply(() => {})).toThrow(/^demo: turn .+ has ended, so its onReply never fires\. Listen on its Session\.$/)
})

test("beforeSessionStart's note, title, and first prompt reach Claude Code, and a matcher keeps one source", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSessionStart({ source: 'resume' }, () => ({ note: 'Docs held: none.', title: 'Tree pane', firstPrompt: 'Go on' }))
      },
    }),
  )
  await tested.start()

  expect(await claudeCodeOf(tested).fire('SessionStart', { source: 'startup', session_id: 's1' })).toEqual({})
  expect(await claudeCodeOf(tested).fire('SessionStart', { source: 'resume', session_id: 's1' })).toEqual({ additionalContext: ['<demo_mod>\nDocs held: none.\n</demo_mod>'], sessionTitle: 'Tree pane', initialUserMessage: 'Go on' })
})

test("a compaction's note reaches the window of the agent that compacted, hidden from the person, and only the goal's listeners hear a subagent's", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSessionStart({ source: 'compact' }, () => ({ note: 'Main agent docs.' }))
        sessions.current.goal.beforeSessionStart({ source: 'compact' }, ({ task }) => ({ note: `Docs of ${task ?? 'the main agent'}.` }))
      },
    }),
  )
  await tested.start()
  const kept = { role: 'user' as const, text: 'The summary.', toolUses: [] }
  const compact = (agentId?: string) => claudeCodeOf(tested).fire('session.compact', { trigger: 'auto', messages: [], ...(agentId === undefined ? {} : { agentId }) } as never, { messages: [kept] } as never)

  expect(await compact()).toEqual({ messages: [kept] })
  expect(tested.shown.notes).toEqual(['Main agent docs.\n\nDocs of the main agent.'])
  expect(await compact('a1')).toEqual({ messages: [kept] })
  expect(tested.shown.notes).toEqual(['Main agent docs.\n\nDocs of the main agent.', 'Docs of a1.'])
})

test("a compaction's title, Skill reload, and first prompt answer the SessionStart Claude Code raises inside it, and its payload carries the model and the tokens left", async () => {
  const heard: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup: () =>
        void sessions.current.beforeSessionStart({ source: 'compact' }, (started) => {
          heard.push(started)
          return { title: 'Compacted', reloadSkills: true, firstPrompt: 'Go on.' }
        }),
    }),
  )
  await tested.start()

  expect(await claudeCodeOf(tested).fire('SessionStart', { source: 'compact', session_id: 's1', context_tokens: 1200 } as never)).toEqual({ sessionTitle: 'Compacted', reloadSkills: true, initialUserMessage: 'Go on.' })
  expect(heard).toMatchObject([{ source: 'compact', model: expect.any(String), contextTokenCount: 1200 }])
})

test('beforeModelChange refuses a switch, and onCwdChange hears the new folder without answering', async () => {
  const moved: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeModelChange({ model: /haiku/ }, () => ({ refuse: 'This mode keeps opus.' }))
        sessions.current.onCwdChange((change) => void moved.push({ cwd: change.cwd, previous: change.previous }))
      },
    }),
  )
  await tested.start()
  const switched = { session_id: 's1', cwd: '/work/a', from_model: 'opus', requested_model: 'haiku', source: 'command', context_tokens: 0, prompt_cache_warm: true, cache_ttl: '5m', estimated_cache_write_usd: 0 } as const

  expect(await claudeCodeOf(tested).fire('PreModelSwitch', { ...switched, to_model: 'sonnet' } as never)).toEqual({})
  expect(await claudeCodeOf(tested).fire('PreModelSwitch', { ...switched, to_model: 'haiku' } as never)).toEqual({ permissionDecision: 'deny', permissionDecisionReason: 'This mode keeps opus.' })
  expect(await claudeCodeOf(tested).fire('CwdChanged', { session_id: 's1', cwd: '/work/b', old_cwd: '/work/a', new_cwd: '/work/b' })).toEqual({})
  expect(await claudeCodeOf(tested).fire('CwdChanged', { session_id: 's1', cwd: '/work/c', old_cwd: '/work/b', new_cwd: '/work/c', agent_id: 'a1' } as never)).toEqual({})
  await tested.settle()
  expect(moved).toEqual([{ cwd: '/work/b', previous: '/work/a' }])
})

test("beforeModelChange's note reaches Claude after the switch, and beforeProjectSetup's in the session claude --init-only sets up", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeModelChange({ model: /haiku/ }, () => ({ note: 'Keep answers short on haiku.' }))
        sessions.current.beforeProjectSetup(() => ({ note: 'Run bun install first.' }))
      },
    }),
  )
  await tested.start()
  const switched = { session_id: 's1', cwd: '/work/a', from_model: 'opus', to_model: 'haiku', requested_model: 'haiku', source: 'command', context_tokens: 0, prompt_cache_warm: true, cache_ttl: '5m', estimated_cache_write_usd: 0 } as const
  const code = claudeCodeOf(tested)

  expect(await code.fire('PreModelSwitch', switched as never)).toEqual({})
  expect(await code.fire('PostModelSwitch', switched as never)).toEqual({ additionalContext: ['<demo_mod>\nKeep answers short on haiku.\n</demo_mod>'] })
  expect(await code.fire('PostModelSwitch', switched as never)).toEqual({})
  expect(await code.fire('Setup', { session_id: 's1', cwd: '/work/a', trigger: 'init' } as never)).toEqual({ additionalContext: ['<demo_mod>\nRun bun install first.\n</demo_mod>'] })
})

test("a model change's note reaches only the switch it answered, so a switch refused later leaves none for the next", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => void sessions.current.beforeModelChange({ model: /haiku/ }, () => ({ note: 'Keep answers short on haiku.' })) }))
  await tested.start()
  const switched = { session_id: 's1', cwd: '/work/a', from_model: 'opus', to_model: 'haiku', requested_model: 'haiku', source: 'command', context_tokens: 0, prompt_cache_warm: true, cache_ttl: '5m', estimated_cache_write_usd: 0 } as const
  const code = claudeCodeOf(tested)

  await code.fire('PreModelSwitch', switched as never)
  await code.fire('PreModelSwitch', { ...switched, to_model: 'sonnet', requested_model: 'sonnet' } as never)

  expect(await code.fire('PostModelSwitch', { ...switched, to_model: 'sonnet', requested_model: 'sonnet' } as never)).toEqual({})
})

test("beforePrompt's note reaches Claude beside the prompt, and its title names the session", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforePrompt({ text: /^\/?commit/ }, () => ({ note: 'The person asked for a commit.', title: 'Commit' }))
      },
    }),
  )
  await tested.start()

  expect(await claudeCodeOf(tested).fire('prompt.submit', { text: 'commit this', origin: { kind: 'composer' }, wait: false })).toEqual({ text: 'commit this', context: ['<demo_mod>\nThe person asked for a commit.\n</demo_mod>'], origin: { kind: 'composer' } })
  await claudeCodeOf(tested).fire('prompt.submit', { text: 'next', origin: { kind: 'composer' }, wait: false })
  expect(await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'next' })).toEqual({})
  expect(await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'commit this' })).toEqual({ sessionTitle: 'Commit' })
  expect(await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'commit this' })).toEqual({})
  await claudeCodeOf(tested).fire('prompt.submit', { text: 'commit it', origin: { kind: 'composer' }, wait: false }, { text: 'commit it now', origin: { kind: 'composer' } } as never)
  expect(await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'commit it now' })).toEqual({ sessionTitle: 'Commit' })
  await claudeCodeOf(tested).fire('prompt.submit', { text: 'commit that', origin: { kind: 'composer' }, wait: false }, { drop: 'Not now.' } as never)
  expect(await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'commit that' })).toEqual({})
})

test("beforeToolResult adds a note, rewrites the output, or marks the result failed", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeToolResult({ name: 'Read' }, () => ({ note: 'src/CLAUDE.md says: no default exports.' }))
        sessions.current.beforeToolResult({ name: 'Bash' }, ({ output }) => ({ output: String(output).replace('sk-secret', '[hidden]') }))
        sessions.current.beforeToolResult({ name: 'Write' }, () => ({ isError: true, note: 'Write only under src/.' }))
      },
    }),
  )
  await tested.start()
  const used = (tool_name: string, tool_response: unknown) => ({ session_id: 's1', cwd: '/work', tool_name, tool_input: {}, tool_use_id: 'toolu_1', tool_response }) as never

  expect(await claudeCodeOf(tested).fire('PostToolUse', used('Read', 'export const a = 1'))).toEqual({ additionalContext: ['<demo_mod>\nsrc/CLAUDE.md says: no default exports.\n</demo_mod>'] })
  expect(await claudeCodeOf(tested).fire('PostToolUse', used('Bash', 'key=sk-secret'))).toEqual({ updatedToolOutput: 'key=[hidden]' })
  expect(await claudeCodeOf(tested).fire('PostToolUse', used('Write', {}))).toEqual({ block: 'Write only under src/.' })
})

test('beforePermissionCheck allows, asks about, or refuses a call', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforePermissionCheck({ name: 'Read' }, () => ({ allow: true }))
        sessions.current.beforePermissionCheck({ name: 'Bash', input: { command: /^git push/ } }, () => ({ ask: 'Pushing leaves this computer.' }))
        sessions.current.beforePermissionCheck({ name: 'Bash', input: { command: /^rm / } }, () => ({ refuse: 'Use trash instead of rm.' }))
      },
    }),
  )
  const check = (tool: string, input: object) => ({ tool, input, tool_use_id: 'toolu_1' }) as never
  await tested.start()

  expect(await claudeCodeOf(tested).fire('tool.check', check('Read', { file_path: '/work/a.ts' }))).toEqual({ decision: 'allow' })
  expect(await claudeCodeOf(tested).fire('tool.check', check('Bash', { command: 'git push' }))).toEqual({ decision: 'ask', reason: 'Pushing leaves this computer.' })
  expect(await claudeCodeOf(tested).fire('tool.check', check('Bash', { command: 'rm -rf build' }))).toEqual({ decision: 'deny', reason: 'Use trash instead of rm.' })
})

test("beforePermissionCheck's note reaches Claude with the result of the call it checked, and with no other call's", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => void sessions.current.beforePermissionCheck({ name: 'Bash' }, () => ({ allow: true, note: 'The deploy key is read-only, so a push from here fails.' })) }))
  await tested.start()
  const code = claudeCodeOf(tested)

  const checked = await code.fire('tool.check', { tool: 'Bash', input: { command: 'git push' }, tool_use_id: 'toolu_7' } as never)
  const ran = await code.fire('tool.call', { tool: 'Bash', tool_use_id: 'toolu_7', command: 'git push' } as never, { result: 'pushed' } as never)
  const other = await code.fire('tool.call', { tool: 'Read', tool_use_id: 'toolu_8', file_path: '/work/a.ts' } as never, { result: 'a' } as never)

  expect(checked).toEqual({ decision: 'allow' })
  expect(ran).toEqual({ result: 'pushed', context: ['<demo_mod>\nThe deploy key is read-only, so a push from here fails.\n</demo_mod>'] })
  expect(other).toEqual({ result: 'a' })
})

test('stop stops a running turn, and throws on an ended one', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Deploy to prod' })

  const running = await sessions.current.turn()
  await running!.stop()
  await tested.endTurn()
  const [ended] = await sessions.current.turns()

  expect(tested.calls.filter((call) => call.call === 'cmod.call').map((call) => call.args[0]).filter((args) => (args as { method: string }).method === 'cmod:act')).toMatchObject([{ input: { action: 'abort', input: { turn: running!.prompt.id } } }])
  await expect(ended!.stop()).rejects.toThrow(/has ended, so there is nothing to stop/)
  await tested.add({ type: Prompt, text: 'Deploy to staging' })
  await expect(running!.stop()).rejects.toThrow(/has ended, so there is nothing to stop/)
})

test('onToolResult hears the files a call changed and read, with the tool and its input', async () => {
  const heard: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.onToolResult(({ name, files }) => void heard.push({ name, files }))
      },
    }),
    { projectRoot: '/test/project', files: { '/test/project/notes.md': 'notes' } },
  )
  await tested.start()
  await tested.add({ type: Prompt, text: 'Tidy the notes' })
  await tested.add({ type: ToolCall, name: 'Bash', input: { command: 'cat notes.md > summary.md' }, callId: 'toolu_1' })
  await tested.add({ type: ToolResult, callId: 'toolu_1', output: '' })
  await tested.settle()

  expect(heard).toEqual([{ name: 'Bash', files: { read: ['/test/project/notes.md'], changed: ['/test/project/summary.md'] } }])
})

test('a turn searches only its own messages', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  await tested.endTurn()
  await tested.add({ type: Prompt, text: 'Rename the log pane' })

  const turn = await sessions.current.turn()

  expect((await Array.fromAsync(turn!.search('rename'))).map((message) => message.type === Prompt && message.text)).toEqual(['Rename the log pane'])
  expect(await Array.fromAsync(sessions.current.search('rename'))).toHaveLength(2)
})

test("a session searches its own agent's messages, its goal every agent's, and a task's owner only its own", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const task = await tested.startTask({ title: 'Find the pane' })
  await tested.add({ type: Prompt, text: 'Rename the pane file' }, { task })
  const sub = await tested.startTask({ title: 'Read the pane', parent: task })
  await tested.add({ type: Prompt, text: 'Rename nothing yet' }, { task: sub })
  const [found] = await sessions.current.goal.tasks()
  const texts = async (messages: AsyncIterable<Message>) => (await Array.fromAsync(messages)).map((message) => message.type === Prompt && message.text)

  expect(await texts(sessions.current.search('rename'))).toEqual(['Rename the tree pane'])
  expect(await texts(sessions.current.goal.search('rename'))).toEqual(['Rename nothing yet', 'Rename the pane file', 'Rename the tree pane'])
  expect(await texts(found!.owner.search('rename'))).toEqual(['Rename the pane file'])
  expect(await texts(found!.search('rename'))).toEqual(['Rename nothing yet', 'Rename the pane file'])
})

test('a search reads page after page until the loop breaks', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  for (let index = 0; index < 120; index += 1) await tested.add({ type: Prompt, text: `Rename pane ${index}` })

  const every = await Array.fromAsync(sessions.current.search('rename'))
  const firstThree: string[] = []
  for await (const message of sessions.current.search('rename')) {
    if (message.type === Prompt) firstThree.push(message.text)
    if (firstThree.length === 3) break
  }

  expect(every).toHaveLength(120)
  expect(firstThree).toEqual(['Rename pane 119', 'Rename pane 118', 'Rename pane 117'])
})

test('beforePrompt rewrites a typed prompt and refuses another', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforePrompt((prompt) => (prompt.text.includes('prod') ? { refuse: 'No deploys to prod from here.' } : { text: `${prompt.text}, with tests` }))
      },
    }),
  )
  await tested.start()

  const typed = { origin: { kind: 'composer' }, wait: false } as const

  expect(await claudeCodeOf(tested).fire('prompt.submit', { ...typed, text: 'Fix the login bug' })).toEqual({ text: 'Fix the login bug, with tests', origin: { kind: 'composer' } })
  expect(await claudeCodeOf(tested).fire('prompt.submit', { ...typed, text: 'Deploy to prod' })).toEqual({ drop: 'No deploys to prod from here.' })
})

test('beforeToolCall refuses one call and rewrites another', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeToolCall({ name: 'Bash', input: { command: /^rm / } }, () => ({ refuse: 'Use trash instead of rm.' }))
        sessions.current.beforeToolCall({ name: 'Bash', input: { command: /^ls$/ } }, () => ({ input: { command: 'ls -la' } }))
      },
    }),
  )
  const call = (command: string) => ({ tool: 'Bash', tool_use_id: 'toolu_9', command }) as never
  await tested.start()

  expect(await claudeCodeOf(tested).fire('tool.call', call('rm -rf build'))).toEqual({ deny: 'Use trash instead of rm.' })
  await claudeCodeOf(tested).fire('tool.call', call('ls'))
  await tested.settle()
  expect(tested.shown.toasts.filter(({ type }) => type === 'error')).toEqual([])
})

test("beforeToolCall's cwd is the folder a subagent runs in, which a task given its own cwd changes", async () => {
  const folders: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.goal.beforeToolCall((call) => void folders.push(call.cwd))
      },
    }),
  )
  await tested.start()
  const call = (agentId?: string) => ({ tool: 'Read', tool_use_id: 'toolu_9', file_path: 'a.ts', ...(agentId === undefined ? {} : { agentId }) }) as never

  await claudeCodeOf(tested).fire('tool.call', call())
  await claudeCodeOf(tested).fire('agent.spawn', { tool_use_id: 'toolu_1', prompt: 'Fix the api.', description: 'Fix the api', subagentType: 'general-purpose', parentModel: 'opus', cwd: 'packages/api' } as never)
  await claudeCodeOf(tested).fire('tool.call', call('agent-1'))
  await claudeCodeOf(tested).fire('classic.SubagentStop', { agent_id: 'agent-1', agent_type: 'general-purpose', stop_hook_active: false } as never)
  await claudeCodeOf(tested).fire('tool.call', call('agent-1'))
  await claudeCodeOf(tested).fire('agent.spawn', { tool_use_id: 'toolu_2', prompt: 'Review.', description: 'Review', subagentType: 'general-purpose', parentModel: 'opus', cwd: 'packages/web', isTeammate: true } as never)
  await claudeCodeOf(tested).fire('tool.call', call('agent-1'))

  const session = folders[0] ?? ''
  expect(session).not.toBe('')
  expect(folders).toEqual([session, `${session}/packages/api`, session, session])
})

test('beforeTaskStart picks the model a task runs on', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeTaskStart({ owner: { agentType: 'Explore' } }, () => ({ owner: { model: 'haiku' } }))
      },
    }),
  )
  await tested.start()

  const spawn = { tool_use_id: 'toolu_1', prompt: 'Find it.', description: 'Find it', provider: { plugin: 'engine', tier: 'core' }, parentModel: 'opus' }

  expect(await claudeCodeOf(tested).fire('agent.spawn', { ...spawn, subagentType: 'Explore' } as never)).toEqual({ agentId: 'agent-1', model: 'haiku' } as never)
  expect(await claudeCodeOf(tested).fire('agent.spawn', { ...spawn, subagentType: 'Plan' } as never)).toEqual({ agentId: 'agent-1', model: 'opus' } as never)
})

test("beforeTaskStart rewrites a task's prompt and owner, and the task's agent starts on the answered prompt", async () => {
  const prompts: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeTaskStart(() => ({ prompt: 'Find it in src only.', title: 'Find it in src', owner: { agentType: 'Explore', model: 'haiku', cwd: '/work/src' }, isAsync: true }))
        sessions.current.goal.beforePrompt({ task: /./ }, (prompt) => void prompts.push(prompt.text))
      },
    }),
  )
  await tested.start()
  await tested.add({ type: Prompt, text: 'Find the config' })

  const spawn = { tool_use_id: 'toolu_1', prompt: 'Find it.', description: 'Find it', subagentType: 'general-purpose', provider: { plugin: 'engine', tier: 'core' }, parentModel: 'opus', background: false, fork: false }

  expect(await claudeCodeOf(tested).fire('agent.spawn', spawn as never)).toEqual({ agentId: 'agent-1', model: 'haiku' } as never)
  expect(prompts).toEqual(['Find it in src only.'])
})

test('a removed before listener stops answering', async () => {
  let listening: Subscription | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        listening = sessions.current.beforePrompt(() => ({ refuse: 'Not now.' }))
      },
    }),
  )
  await tested.start()
  listening?.remove()

  expect(await claudeCodeOf(tested).fire('prompt.submit', { text: 'Go', origin: { kind: 'composer' }, wait: false })).toEqual({ text: 'Go', origin: { kind: 'composer' } })
})

test('a before listener removed after /clear stops answering in the new session', async () => {
  let listening: Subscription | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        listening = sessions.current.beforePrompt(() => ({ refuse: 'Stopped by listener' }))
      },
    }),
  )
  await tested.start()
  await claudeCodeOf(tested).fire('SessionStart', { source: 'clear', session_id: 'after-clear' })
  await tested.settle()

  listening?.remove()
  await tested.settle()

  expect(await claudeCodeOf(tested).fire('prompt.submit', { text: 'Continue', origin: { kind: 'composer' }, wait: false })).toEqual({ text: 'Continue', origin: { kind: 'composer' } })
})

test('a session names its harness and the harness\'s own id for it, which a Claude Code session shares with its session id', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: 'other' }] })
  await tested.start()

  const other = await sessions.get(SessionId.parse('other'))

  expect({ native: other.native, hasHarness: 'harness' in other }).toEqual({ native: { harness: claudeCodeHarness, id: NativeId.parse('other') }, hasHarness: false })
})

test("a listener on another session's record throws, because a mod hears only the session it runs in, and its task's end still reaches this session", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: 'other', messages: [{ type: Prompt, text: 'Deploy the docs' }] }] })
  await tested.start()
  const task = await sessions.current.startTask({ title: 'Upgrade the dependencies', prompt: 'Upgrade every dependency.', isBackground: true })
  const [turn] = await (await sessions.get(SessionId.parse('other'))).turns()
  const ended: string[] = []
  task.onTaskEnd((each) => void ended.push(each.id))

  expect(() => task.owner.onTurnEnd(() => undefined)).toThrow("demo: onTurnEnd works only in a mod's own session.")
  expect(() => turn!.onReply(() => undefined)).toThrow("demo: onReply works only in a mod's own session.")
  expect('onPrompt' in (await sessions.get(SessionId.parse('other')))).toBe(false)

  await tested.endTurn({ answer: 'Upgraded.' }, { task: task.id })
  await tested.settle()

  expect(ended).toEqual([task.id])
})

test('a cmod run script hears no session, so its listeners throw', () => {
  const client = createSessionsClient({ name: 'script', claude: fakeClaude({ name: 'script', root: '/work' }).claude, report: () => {} })

  expect(() => client.sessions.current.onTurnEnd(() => undefined)).toThrow("script: onTurnEnd works only in a mod's own session.")
})

test("a task owner's goal hears its own update", async () => {
  const heard: string[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  await tested.startTask({ title: 'Find the pane' })
  const [task] = await sessions.current.goal.tasks()
  const goal = task!.owner.goal
  goal.onGoalChange(async (changed) => void heard.push(await changed.text()))
  await tested.settle()

  await goal.update({ text: 'Find where tree.ts draws the pane' })
  await tested.settle()

  expect(heard).toEqual(['Find where tree.ts draws the pane'])
  expect(await task!.owner.goal.text()).toBe('Find where tree.ts draws the pane')
})

test("a task goal's event payload updates that task's goal, never the session's", async () => {
  const payloads: { update(goal: { text: string }): Promise<void> }[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Main goal' })
  await tested.startTask({ title: 'Find the pane' })
  const [task] = await sessions.current.goal.tasks()
  const goal = task!.owner.goal
  goal.onGoalChange((changed) => void payloads.push(changed))
  await tested.settle()
  await goal.update({ text: 'Child goal' })
  await tested.settle()

  await payloads[0]?.update({ text: 'Updated through event' })

  expect([await sessions.current.goal.text(), await task!.owner.goal.text()]).toEqual(['Main goal', 'Updated through event'])
})

test("a task owner's goal hears the owner and the tasks it started", async () => {
  const heard: string[] = []
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })
  const owner = await tested.startTask({ title: 'Find the pane' })
  const child = await tested.startTask({ title: 'Read tree.ts', parent: owner })
  const [task] = (await sessions.current.goal.tasks()).filter((each) => each.id === owner)
  ;task!.owner.goal.onReply((reply) => void heard.push(reply.text))
  await tested.settle()

  await tested.add({ type: Reply, text: 'Owner reply' }, { task: owner })
  await tested.add({ type: Reply, text: 'Child reply' }, { task: child })
  await tested.settle()

  expect(heard).toEqual(['Owner reply', 'Child reply'])
})

test('callTool runs a tool in this session and answers its result', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {},
    }),
  )
  tested.fakes.tool.call = async () => ({ result: { stdout: 'ok' }, text: 'ok' })
  await tested.start()
  await tested.add({ type: Prompt, text: 'Check the build' })

  const result = await sessions.current.callTool({ name: 'Bash', input: { command: 'bun run build' } })

  expect([result.type, result.name, result.input, result.output, result.isError, result.session]).toEqual(['toolResult', 'Bash', { command: 'bun run build' }, { stdout: 'ok' }, false, 'test-session'])
  expect(tested.calls.filter((call) => call.call === 'agent.call').map((call) => call.args[0])).toEqual([{ tool: 'Bash', input: { command: 'bun run build' } }])
})

test('surfaces() names the Claude apps showing the session, and an ended session shows in none', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: 'older', lastAt: '2026-10-10T09:00:00.000Z', messages: [{ type: Prompt, text: 'Older work' }] }] })
  await tested.start()
  await tested.add({ type: Prompt, text: 'Now' })
  const older = (await sessions.list()).find((session) => session.id === 'older')

  expect(await sessions.current.surfaces()).toEqual(['terminal'])
  expect(await older!.surfaces()).toEqual([])
  expect((await older!.usage()).model).toBe('test-model')
})

test("usage() names each rate limit of the account's plan, how much of it is used, and when it resets", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  tested.fakes.session.usage = async () => ({ startedAt: 0, context: { window: 200000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 23.5, resetsAt: '2026-10-22T20:00:00.000Z' }, { kind: 'seven_day', percentUsed: 7 }] })
  await tested.start()

  expect((await sessions.current.usage()).rateLimits).toEqual([
    { type: 'five_hour', percent: 23.5, resetsAt: '2026-10-22T20:00:00.000Z' },
    { type: 'seven_day', percent: 7 },
  ])
})

type SeenTask = { readonly id: string; readonly isBackground?: true; readonly owner: { readonly id: string; readonly agentType?: string; readonly model?: string; readonly forkedFrom?: string } }

const seenOf = ({ id, isBackground, owner }: SeenTask) => ({ id, isBackground, owner: { id: owner.id, agentType: owner.agentType, model: owner.model, forkedFrom: owner.forkedFrom } })

test("a subagent's task has no isBackground and no forkedFrom, takes every beforeTaskStart answer, and ends at its result", async () => {
  const started: SeenTask[] = []
  const ended: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeTaskStart((task) => void started.push(task))
        sessions.current.beforeTaskStart(() => ({ prompt: 'Look in src.', title: 'Look in src', owner: { model: 'haiku' }, isAsync: true }))
        sessions.current.goal.onTaskEnd((task) => void ended.push(task.id))
      },
    }),
  )
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })

  expect(await claudeCodeOf(tested).fire('agent.spawn', { tool_use_id: 'toolu_1', prompt: 'Look.', description: 'Look', subagentType: 'Explore', parentModel: 'opus' } as never)).toEqual({ agentId: 'agent-1', model: 'haiku' } as never)
  const id = await tested.startTask({ title: 'Look in src', agentType: 'Explore', openedBy: 'toolu_1' })
  await tested.add({ type: ToolResult, callId: 'toolu_1', output: 'Found it.', isError: false })

  expect(started.map(seenOf)).toEqual([{ id: '', isBackground: undefined, owner: { id: '', agentType: 'Explore', model: 'opus', forkedFrom: undefined } }])
  expect(ended).toEqual([id])
})

test("a fork's owner is a subagent forked from this session, without an agent type, whose beforeTaskStart takes only prompt, title, and refuse", async () => {
  const started: SeenTask[] = []
  const ended: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeTaskStart((task) => void started.push(task))
        sessions.current.beforeTaskStart(() => ({ title: 'Write the tests now', owner: { model: 'haiku' }, isAsync: true }))
        sessions.current.goal.onTaskEnd((task) => void ended.push(task.id))
      },
    }),
  )
  const spawned: unknown[] = []
  tested.fakes.agent.spawn = async (args) => (spawned.push(args), { agentId: 'agent-7', model: 'opus' })
  await tested.start()
  await tested.add({ type: Prompt, text: 'Build the parser' })

  const fork = await sessions.current.startTask({ title: 'Write the tests', prompt: 'Write tests for what we just built.', fork: true })
  expect(await claudeCodeOf(tested).fire('agent.spawn', { tool_use_id: 'toolu_1', prompt: 'Write tests.', description: 'Write the tests', subagentType: 'fork', parentModel: 'opus' } as never)).toEqual({ agentId: 'agent-1', model: 'opus' } as never)
  const id = await tested.startTask({ title: 'Write the tests', forkedFrom: SessionId.parse('test-session'), openedBy: 'toolu_1' })
  await tested.add({ type: ToolResult, callId: 'toolu_1', output: 'Wrote them.', isError: false })

  expect(seenOf(fork)).toEqual({ id: 'agent-7', isBackground: undefined, owner: { id: 'agent-7', agentType: undefined, model: 'opus', forkedFrom: 'test-session' } })
  expect(spawned).toEqual([{ prompt: 'Write tests for what we just built.', description: 'Write the tests', subagentType: 'fork' }])
  expect(started.map(seenOf)).toEqual([{ id: '', isBackground: undefined, owner: { id: '', agentType: undefined, model: 'opus', forkedFrom: 'test-session' } }])
  expect(ended).toEqual([id])
})

test("a background task's owner is a new session whose id is the task's, its beforeTaskStart takes prompt, title, owner, and refuse, and it ends at that session's first answer", async () => {
  const ended: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeTaskStart({ isBackground: true }, () => ({ title: 'Upgrade the dependencies', owner: { model: 'haiku' } }))
        sessions.current.goal.onTaskEnd((task) => void ended.push(task.id))
      },
    }),
  )
  await tested.start()
  await tested.add({ type: Prompt, text: 'Ship the release' })
  await tested.settle()

  const task = await sessions.current.startTask({ title: 'Upgrade', prompt: 'Upgrade every dependency.', isBackground: true })
  await tested.add({ type: Prompt, text: 'Upgrade every dependency.' }, { task: task.id })
  await tested.add({ type: Reply, text: 'Upgraded.' }, { task: task.id })
  await tested.endTurn({ answer: 'Upgraded.' }, { task: task.id })
  await tested.add({ type: Prompt, text: 'And the lockfile?' }, { task: task.id })
  await tested.endTurn({ answer: 'Done.' }, { task: task.id })

  expect(seenOf(task)).toEqual({ id: task.id, isBackground: true, owner: { id: task.id, agentType: undefined, model: 'haiku', forkedFrom: undefined } })
  expect(task.title).toBe('Upgrade the dependencies')
  expect((await task.owner.messages()).map((message) => message.type)).toEqual([Prompt, Reply, Prompt])
  expect(await task.owner.goal.text()).toBe('Upgrade every dependency.')
  expect(ended).toEqual([task.id])
})

test("a background fork is a background task whose owner is forked from this session, and its beforeTaskStart refuses it", async () => {
  const ended: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeTaskStart({ isBackground: true, owner: { forkedFrom: 'test-session' }, title: 'Try SQL' }, () => ({ refuse: 'SQL is out.' }))
        sessions.current.goal.onTaskEnd((task) => void ended.push(task.id))
      },
    }),
  )
  await tested.start()
  await tested.add({ type: Prompt, text: 'Store the notes' })
  await tested.settle()

  await expect(sessions.current.startTask({ title: 'Try SQL', prompt: 'Rebuild this on SQL.', isBackground: true, fork: true })).rejects.toThrow('demo: a beforeTaskStart listener refused the task: SQL is out.')
  const clone = await sessions.current.startTask({ title: 'Try files', prompt: 'Rebuild this on plain files.', isBackground: true, fork: true })
  await tested.endTurn({ answer: 'Rebuilt.' }, { task: clone.id })

  expect(seenOf(clone)).toEqual({ id: clone.id, isBackground: true, owner: { id: clone.id, agentType: undefined, model: '', forkedFrom: 'test-session' } })
  expect((await sessions.current.goal.tasks()).map((task) => task.title)).toEqual(['Try files'])
  expect(ended).toEqual([clone.id])
})

function streamedSession(answer: (after: unknown, heard: (change: SequencedChange) => void) => SessionSubscribed) {
  const fake = fakeClaude({ name: 'demo', root: '/work' })
  const listeners = new Set<(change: SequencedChange) => void>()
  const listenedAt: unknown[] = []
  const asked: unknown[] = []
  const heard = (change: SequencedChange) => listeners.forEach((listener) => listener(change))
  fake.fakes.cmod.call = async (call) => {
    if (call.method !== conversationMethods.subscribeSession) throw new Error(`unexpected ${call.method}`)
    asked.push(call.input)
    return answer((call.input as { readonly after?: unknown }).after, heard)
  }
  const client = createSessionsClient({
    name: 'demo',
    claude: fake.claude,
    report: () => {},
    hearChanges: (_session, provider, listener) => {
      listenedAt.push(provider)
      listeners.add(listener)
      return { ready: Promise.resolve(), remove: () => void listeners.delete(listener) }
    },
  })
  client.follow({ id: SessionId.parse('worker'), title: 'Release', project: '/work', cwd: '/work', model: 'test-model', startedAt: '', harness: claudeCodeHarness, isHeadless: false, metadata: {} })
  const take = async (count: number, after?: Sequence): Promise<SessionEvent[]> => {
    const taken: SessionEvent[] = []
    for await (const event of client.sessions.current.subscribe(after === undefined ? {} : { after })) {
      taken.push(event)
      if (taken.length === count) break
    }
    return taken
  }
  return { take, heard, asked, listeners, listenedAt }
}

const at = (count: number) => Sequence.of('e', count)

const changeAt = (count: number): SequencedChange => ({ session: SessionId.parse('worker'), part: 'messages', sequence: at(count) })

const workerData = { id: SessionId.parse('worker'), title: 'Release', project: '/work', cwd: '/work', model: 'test-model', startedAt: '', lastAt: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, isRunning: true }

test('subscribe with no after yields a snapshot of the session and then each change with a rising sequence, and ending the loop removes the listener', async () => {
  const { take, asked, listeners } = streamedSession((after, heard) => {
    if (after === undefined) return { sequence: at(2), changes: [], snapshot: workerData }
    heard(changeAt(3))
    heard(changeAt(4))
    return { sequence: at(2), changes: [] }
  })

  const events = await take(3)

  expect(events.map((event) => [event.kind, event.sequence])).toEqual([['snapshot', at(2)], ['change', at(3)], ['change', at(4)]])
  expect(events[0]?.kind === 'snapshot' && events[0].session.title).toBe('Release')
  expect(asked).toEqual([{ session: 'worker' }, { session: 'worker', after: at(2) }])
  expect(listeners.size).toBe(0)
})

test('subscribe with an after from the same epoch yields only the changes after it, and one from another epoch or older than the last 256 yields a new snapshot', async () => {
  const kept = { sequence: at(5), changes: [changeAt(4), changeAt(5)] } satisfies SessionSubscribed
  const { take, asked } = streamedSession((after) => (after === at(3) ? kept : after === at(5) ? { sequence: at(5), changes: [] } : { sequence: at(5), changes: [], snapshot: workerData }))

  const missed = await take(2, at(3))
  const fresh = await take(1, Sequence.of('another', 3))

  expect(missed.map((event) => [event.kind, event.sequence])).toEqual([['change', at(4)], ['change', at(5)]])
  expect(fresh.map((event) => [event.kind, event.sequence])).toEqual([['snapshot', at(5)]])
  expect(asked).toEqual([
    { session: 'worker', after: at(3) },
    { session: 'worker', after: at(5) },
    { session: 'worker', after: Sequence.of('another', 3) },
    { session: 'worker', after: at(5) },
  ])
})

test('a change made before the listen holds is yielded once from the replay, and a heard change the replay already gave is not yielded again', async () => {
  const { take } = streamedSession((after, heard) => {
    if (after === undefined) return { sequence: at(2), changes: [], snapshot: workerData }
    heard(changeAt(2))
    heard(changeAt(3))
    heard(changeAt(4))
    return { sequence: at(3), changes: [changeAt(3)] }
  })

  const events = await take(3)

  expect(events.map((event) => [event.kind, event.sequence])).toEqual([['snapshot', at(2)], ['change', at(3)], ['change', at(4)]])
})

test('subscribe listens at the device whose cmod serve holds the session', async () => {
  const devbox = { mod: 'cmod', program: 'cmod', device: { id: DeviceId.parse('9c41d07e2b5a4f86a3e1c8d2f07b6e95'), name: 'devbox' } }
  const { take, listenedAt } = streamedSession((after, heard) => {
    if (after === undefined) return { sequence: at(2), changes: [], snapshot: workerData, provider: devbox }
    heard(changeAt(3))
    return { sequence: at(2), changes: [], provider: devbox }
  })

  const events = await take(2)

  expect(events.map((event) => [event.kind, event.sequence])).toEqual([['snapshot', at(2)], ['change', at(3)]])
  expect(listenedAt).toEqual([devbox])
})

test('the test kit answers subscribe with a snapshot of the session', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }))
  await tested.start()
  await tested.add({ type: Prompt, text: 'Rename the tree pane' })

  const [first] = await Array.fromAsync(take(sessions.current.subscribe(), 1))

  expect(first?.kind).toBe('snapshot')
  expect(first?.kind === 'snapshot' && first.session.title).toBe('Rename the tree pane')
})

function waitedSession() {
  const fake = fakeClaude({ name: 'demo', root: '/work' })
  const listeners = new Set<(change: SequencedChange) => void>()
  const timers: { readonly ms: number; readonly run: () => void; isCancelled: boolean }[] = []
  fake.fakes.clock.after = (ms, run) => {
    const timer = { ms, run, isCancelled: false }
    timers.push(timer)
    return { cancel: () => void (timer.isCancelled = true) }
  }
  const processAt = (status: ProcessStatus) => ({ pid: 1, startedAt: '2026-12-09T10:00:00.000Z', status })
  let data: SessionData = { ...workerData, process: processAt('running') }
  let count = 1
  fake.fakes.cmod.call = async (call) => {
    if (call.method === conversationMethods.session) return data
    if (call.method !== conversationMethods.subscribeSession) throw new Error(`unexpected ${call.method}`)
    const after = (call.input as { readonly after?: unknown }).after
    return { sequence: at(count), changes: [], ...(after === undefined ? { snapshot: data } : {}) }
  }
  const client = createSessionsClient({
    name: 'demo',
    claude: fake.claude,
    report: () => {},
    hearChanges: (_session, _provider, listener) => {
      listeners.add(listener)
      return { ready: Promise.resolve(), remove: () => void listeners.delete(listener) }
    },
  })
  client.follow({ id: SessionId.parse('worker'), title: 'Release', project: '/work', cwd: '/work', model: 'test-model', startedAt: '', harness: claudeCodeHarness, isHeadless: false, metadata: {} })
  const move = async (status: ProcessStatus | 'ended') => {
    await fake.settle()
    data = status === 'ended' ? { ...workerData, isRunning: false } : { ...workerData, process: processAt(status) }
    count += 1
    listeners.forEach((listener) => listener(changeAt(count)))
    await fake.settle()
  }
  const fire = (ms: number) => timers.filter((timer) => timer.ms === ms && !timer.isCancelled).forEach((timer) => timer.run())
  return { wait: client.sessions.current.wait, move, fire, listeners, timers }
}

test('wait resolves with the session once its process reaches a status in the condition', async () => {
  const { wait, move, listeners } = waitedSession()

  const waiting = wait({ condition: ['ready'] })
  await move('running')
  await move('ready')
  const reached = await waiting

  expect(reached.process?.status).toBe('ready')
  expect(listeners.size).toBe(0)
})

test('wait with heldMs ignores a status that changes before the time passes, and resolves on the next one that holds', async () => {
  const { wait, move, fire } = waitedSession()

  const waiting = wait({ condition: ['ready'], heldMs: 500 })
  await move('ready')
  await move('running')
  fire(500)
  await move('ready')
  fire(500)
  const reached = await waiting

  expect(reached.process?.status).toBe('ready')
})

test('wait with timeoutMs rejects naming the session, the condition, and the status it stayed in', async () => {
  const { wait, move, fire, listeners } = waitedSession()

  const waiting = wait({ condition: ['ready'], timeoutMs: 1000 })
  await move('running')
  fire(1000)

  await expect(waiting).rejects.toThrow('demo: session worker did not reach ready within 1000 ms, and its status is running.')
  expect(listeners.size).toBe(0)
})

test('wait rejects once the session ends while ended is not in the condition, and resolves by default when it ends', async () => {
  const { wait, move } = waitedSession()

  const waitingForReady = wait({ condition: ['ready'] }).then(() => undefined, (error: Error) => error)
  const waitingForEnd = wait()
  await move('ended')

  expect((await waitingForReady)?.message).toBe('demo: session worker ended before it reached ready.')
  expect((await waitingForEnd).isRunning).toBe(false)
})

test('the test kit ends a session with its message, and wakes a wait for the end', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup() {} }), { sessions: [{ id: 'worker', isRunning: true }] })
  await tested.start()
  const worker = await sessions.get(SessionId.parse('worker'))

  const waiting = worker.wait({ timeoutMs: 5000 })
  await tested.settle()
  await worker.end({ message: 'Moved to devbox' })

  expect((await waiting).isRunning).toBe(false)
  expect(tested.shown.ended).toEqual([{ session: SessionId.parse('worker'), message: 'Moved to devbox' }])
})

async function* take<Item>(items: AsyncIterable<Item>, count: number): AsyncIterable<Item> {
  let taken = 0
  for await (const item of items) {
    yield item
    taken += 1
    if (taken === count) return
  }
}
