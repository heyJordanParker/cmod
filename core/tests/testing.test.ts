import { expect, test } from 'bun:test'
import type { ProcessRunResult } from 'claude-code'
import type { Fakes, TestCall } from '@cmodjs/core/testing.js'
import { permissions } from '../src/jobs/permissions.js'
import { slashCommand } from '../src/jobs/slash-command.js'
import { tool } from '../src/jobs/tool.js'
import { artifacts, BelowPrompt, board, CommandOutput, Dashboard, defineMod, DeviceId, fs, mods, Note, Person, process, Prompt, Reply, SessionId, sessions, TurnEnd, type Mod, type ModAsk, type ModRow, type PaneInit } from '../src/mod.js'
import type { ModSession } from '../src/harness.js'
import { engineOf } from '../src/runtime/engine.js'
import { partMethods } from '../src/runtime/ui.js'
import { testMod, type TestOptions } from '../src/testing.js'
import { claudeCodeOf } from '../src/claude-code/testing/claude-code.js'
import { Box, Button, Image, Input, Markdown, Select, Text } from '../src/ui/elements.js'
import { Heading, List } from '../src/ui/markdown.js'

declare function setTimeout(run: () => void, ms: number): unknown

const tickets = defineMod({
  name: 'demo',
  state: { project: { isFrozen: false, opened: [] as readonly string[] } },
  setup(mod) {
    mod.use(permissions({ deny: [{ tool: 'mcp__demo__open_ticket', when: (_call, mod) => mod.state.project.isFrozen, reason: 'Tickets are frozen until the release ships.' }] }))
    mod.use(
      tool({
        name: 'open_ticket',
        description: 'Open a ticket',
        inputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
        execute: (input, mod) => {
          mod.state.project.opened = [...mod.state.project.opened, input.title]
          return `Opened "${input.title}"`
        },
      }),
    )
  },
})

test("a mod's own test reads each turn's device, as the cmod plugin's note names it in a live session at each start, resume, and compaction", async () => {
  const linux = { id: DeviceId.parse('dc896649b2c644849a1caf192c072c77'), name: 'linux', os: 'linux', arch: 'x64' } as const
  const where = defineMod({
    name: 'demo',
    setup: () => ({ ranOn: async () => (await sessions.current.turn())?.device ?? null }),
  })
  const tested = testMod(where)

  await tested.add({ type: Prompt, text: 'Plan it' })
  const first = await tested.api['ranOn']?.()
  tested.fakes.device.read = async () => linux
  await tested.startSession({ source: 'resume' })
  await tested.add({ type: Prompt, text: 'Build it' })
  const resumed = await tested.api['ranOn']?.()
  delete tested.fakes.device.read
  await tested.compact()
  await tested.add({ type: Prompt, text: 'Ship it' })
  const compacted = await tested.api['ranOn']?.()

  expect(first).toEqual({ id: '5f0e8c2a9b7d4e31a6c4d2b0e8f71a93', name: 'test-computer', os: 'linux', arch: 'x64' })
  expect(resumed).toEqual(linux)
  expect(compacted).toEqual(first)
})

test("a test that starts its session with startup sees one device note, as a live startup has, and a computer with no machine id sees none", async () => {
  const notes = defineMod({
    name: 'demo',
    setup: () => ({ notes: async () => (await sessions.current.messages()).filter((message) => message.type === Note).length }),
  })
  const once = testMod(notes)
  await once.startSession({ source: 'startup' })
  const bare = testMod(notes)
  bare.fakes.device.read = async () => {
    throw new Error('cmod could not read this computer: neither /etc/machine-id nor /var/lib/dbus/machine-id holds a machine id.')
  }
  await bare.startSession({ source: 'startup' })

  expect(await once.api['notes']?.()).toBe(1)
  expect(await bare.api['notes']?.()).toBe(0)
})

test("callTool runs the mod's permission rules before its tool", async () => {
  const tested = testMod(tickets, { state: { project: { isFrozen: true } } })

  expect(await tested.callTool('open_ticket', { title: 'Crash on save' })).toEqual({ deny: 'Tickets are frozen until the release ships.' })
  expect(tested.state.project.opened).toEqual([])
})

test("callTool returns the tool's result", async () => {
  const tested = testMod(tickets)

  expect(await tested.callTool('open_ticket', { title: 'Crash on save' })).toEqual({ result: 'Opened "Crash on save"' })
  expect(tested.state.project.opened).toEqual(['Crash on save'])
  await expect(tested.callTool('close_ticket', { title: 'Crash on save' })).rejects.toThrow("demo has no tool close_ticket. Add it in setup with mod.use(tool({ name: 'close_ticket', … })).")
})

test('fire fills the tool_use_id Claude Code gives each tool call', async () => {
  const seen: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeToolResult((result) => void seen.push(result.callId))
      },
    }),
  )

  await claudeCodeOf(tested).fire('PostToolUse', { tool_name: 'Read', tool_input: { file_path: '/work/a.ts' }, tool_response: {} })
  await claudeCodeOf(tested).fire('PostToolUse', { tool_name: 'Read', tool_input: { file_path: '/work/b.ts' }, tool_response: {} })

  expect(seen).toEqual(['toolu_1', 'toolu_2'])
})

test('a Read of a file the test gave contents to lists it in files.read', async () => {
  const seen: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeToolResult((result) => void seen.push(result.files))
      },
    }),
    { files: { '/work/notes.md': '' } },
  )

  await claudeCodeOf(tested).fire('PostToolUse', { tool_name: 'Read', tool_input: { file_path: '/work/notes.md' }, tool_response: {} })
  await claudeCodeOf(tested).fire('PostToolUse', { tool_name: 'Read', tool_input: { file_path: '/work' }, tool_response: {} })
  await claudeCodeOf(tested).fire('PostToolUse', { tool_name: 'Read', tool_input: { file_path: '/work/gone.md' }, tool_response: {} })

  expect(seen).toEqual([
    { read: ['/work/notes.md'], changed: [] },
    { read: [], changed: [] },
    { read: [], changed: [] },
  ])
})

test("startSession starts a new session that has its own session values, and a resume brings the old session's back", async () => {
  const sources: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { session: { prompts: 0 } },
      setup(mod) {
        sessions.current.onPrompt(() => void (mod.state.session.prompts += 1))
        sessions.current.onSessionStart(({ source }) => void sources.push(source))
      },
    }),
  )
  await tested.add({ type: Prompt, text: 'one' })

  await tested.startSession({ source: 'clear', id: 'cleared-session' })
  const afterClear = tested.state.session.prompts
  await tested.startSession({ source: 'resume', id: 'test-session' })

  expect([afterClear, tested.state.session.prompts]).toEqual([0, 1])
  expect(sessions.current.id).toBe(SessionId.parse('test-session'))
  expect(sources).toEqual(['clear', 'resume'])
  expect(tested.shown.toasts.filter(({ type }) => type === 'error')).toEqual([])
})

test("after /resume to another session, sessions.current.id and the view name the resumed session, though Claude Code 2.1.317 answers the old id during the resume's SessionStart", async () => {
  const heardAtStart: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        sessions.current.onSessionStart(() => void heardAtStart.push(sessions.current.id))
        void mod.views.add({ id: 'scope', title: 'Scope', render: () => Text({ children: `This session: ${sessions.current.id}` }) }).open()
      },
    }),
  )
  await tested.start()

  await tested.startSession({ source: 'resume', id: 'resumed-session' })

  expect(sessions.current.id).toBe(SessionId.parse('resumed-session'))
  expect(heardAtStart).toEqual(['resumed-session'])
  expect((await tested.shown.view.lines()).join('\n')).toContain('This session: resumed-session')
})

test('a prompt that names another session, as a fork inside the process sends, leaves sessions.current on the session the process runs', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => undefined }))
  await tested.start()

  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'a side question', session_id: 'fork-session' })

  expect(sessions.current.id).toBe(SessionId.parse('test-session'))
})

test("during a /resume's SessionStart, the session id the engine answers is the resumed one, though Claude Code 2.1.317's $.session.id() still answers the old one, so the cmod plugin acts on the resumed session in place instead of relaying to it", async () => {
  const answered: string[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        sessions.current.beforeSessionStart(async () => void answered.push(await engineOf(mod).claude.session.id()))
      },
    }),
  )
  await tested.start()

  await tested.startSession({ source: 'resume', id: 'resumed-session' })

  expect(answered).toEqual(['resumed-session'])
})

test("mods.isLoaded answers true for a mod the test fakes and false for any other, so a mod that calls provider only when it runs tests both cases", async () => {
  const outline = defineMod({
    name: 'consumer',
    setup: (mod) => ({
      outline: async () => ((await mods.isLoaded('provider')) ? (await mod.dependencies.provider.signatures({ path: '/work/a.ts' })).map(({ name }) => name) : 'provider is not here'),
    }),
  })

  const alone = testMod(outline)
  const withProvider = testMod(outline, { dependencies: { provider: { signatures: async () => [{ name: 'greet', line: 1 }] } } })

  expect(await alone.api['outline']?.()).toBe('provider is not here')
  expect(await withProvider.api['outline']?.()).toEqual(['greet'])
})

test('mods.pendingSteps and mods.finishSteps ask cmod about another mod, and a mod the test fakes nothing for has no open step', async () => {
  const asking = defineMod({ name: 'consumer', setup: () => ({ steps: async () => [await mods.pendingSteps('provider'), await mods.finishSteps('provider')] }) })
  const unfaked = testMod(asking)
  const faked = testMod(asking)
  const asked: unknown[] = []
  const answer = faked.fakes.cmod.call
  faked.fakes.cmod.call = async (call) => {
    if (call.to !== 'cmod' || !['cmod:modPendingSteps', 'cmod:modFinishSteps'].includes(call.method)) return answer?.(call)
    asked.push(call)
    return call.method === 'cmod:modPendingSteps' ? ['Sign in'] : []
  }

  expect(await unfaked.api['steps']?.()).toEqual([[], undefined])
  expect(await faked.api['steps']?.()).toEqual([['Sign in'], undefined])
  expect(asked).toEqual([
    { to: 'cmod', method: 'cmod:modPendingSteps', input: { name: 'provider' } },
    { to: 'cmod', method: 'cmod:modFinishSteps', input: { name: 'provider' } },
  ])
})

test('a mod that draws the screens hears what cmod tells and what its own press raised, and places the step of another mod', async () => {
  const heard: ModAsk[] = []
  let step: JSX.Element | undefined
  const screen = defineMod({
    name: 'screen',
    state: { memory: { drawn: 0 } },
    setup(mod) {
      const pane = mod.panes.add({ id: 'setup', title: 'Setup', render: (own) => (own.state.memory.drawn > 0 && step !== undefined ? step : Text({ children: 'no step' })) })
      mods.onAsk((asked) => {
        heard.push(asked)
      })
      return {
        show: () => pane.open(),
        open: () => mods.openSteps(),
        draw: async () => {
          step = await mods.drawStep('demo', { columns: 80, isFocused: true, surface: 'terminal', params: undefined })
          mod.state.memory.drawn += 1
        },
      }
    },
  })
  const tested = testMod(screen)
  const settings: ModAsk = { mod: 'demo', asks: 'settings' }
  const changed: ModAsk = { mod: 'demo', asks: 'step', is: 'changed' }
  const asked: unknown[] = []
  const answer = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (call) => {
    if (call.method === 'cmod:openSteps') return (asked.push(call.input), ['demo'])
    if (call.method === 'cmod:drawStep') return { draw: 3, tree: { $cmodElement: 'Button', props: { key: 'sign', label: 'Sign in', onPress: { $cmodHandler: 0 } } } }
    if (call.method === 'cmod:pressStep') return (asked.push(call.input), [changed])
    return answer?.(call)
  }
  await tested.start()
  await tested.api['show']?.()

  expect(await tested.api['open']?.()).toEqual(['demo'])
  await tested.fire('cmod.call', { to: 'screen', method: 'cmod:asked', input: settings, caller: 'cmod' })
  expect(heard).toEqual([settings])

  await tested.api['draw']?.()
  await tested.shown.pane.press('demo/cmod:install:sign')
  await tested.settle()

  expect(asked).toEqual([{ hearsAsks: true }, { name: 'demo', press: { draw: 3, handler: 0, args: [expect.objectContaining({ element: 'demo/cmod:install:sign' })] } }])
  expect(heard).toEqual([settings, changed])
  const told = tested.calls.flatMap((call) => (call.call === 'cmod.call' ? [call.args[0] as { method: string; input: { parts?: { hearsAsks?: true } } }] : [])).filter((call) => call.method === 'cmod:partsChanged')
  expect(told.at(-1)?.input.parts?.hearsAsks).toBe(true)
})

test('mods.list reads every mod for the folder of its session, and mods.onChange hears one change', async () => {
  const asked: unknown[] = []
  const heard: (readonly string[])[] = []
  let version = '0.1.0'
  let isHeard: () => void = () => undefined
  const changed = new Promise<void>((resolve) => void (isHeard = resolve))
  const listing = defineMod({
    name: 'demo',
    setup: () => {
      mods.onChange(async () => {
        heard.push((await mods.list({ folder: '/work' })).map((row) => row.version))
        isHeard()
      })
      return { versions: async () => (await mods.list()).map((row) => row.version) }
    },
  })
  const list = (folder: unknown) => (asked.push(folder), [{ name: 'demo@market', version } as ModRow])
  const tested = testMod(listing, { projectRoot: '/repo', providers: [{ name: 'cmod/Mods', mod: 'cmod', program: 'cmod', methods: { list } }] })
  await tested.start()
  await tested.settle()

  expect(await tested.api['versions']?.()).toEqual(['0.1.0'])
  version = '0.2.0'
  tested.providers[0].tell('Change', { folder: '/repo' })
  await changed

  expect(heard).toEqual([['0.2.0']])
  expect(asked).toEqual(['/repo', '/work'])
})

test('type runs a slash command and returns its reply', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(slashCommand({ name: 'tree', description: 'Show the tree', reply: ({ positionals }) => ({ text: `Showing ${positionals.join(' and ')}`, note: 'The user opened the tree.' }) }))
      },
    }),
  )

  expect(await tested.type('/tree src docs')).toEqual({ text: 'Showing src and docs', note: 'The user opened the tree.' })
  await expect(tested.type('/trees')).rejects.toThrow("demo has no slash command /trees. Add it in setup with mod.use(slashCommand({ name: 'trees', … })).")
})

test("testMod dependencies fakes another mod's api", async () => {
  const outline = defineMod({
    name: 'consumer',
    setup(mod) {
      mod.use(
        slashCommand({
          name: 'outline',
          description: 'List the functions a file exports',
          reply: async ({ args }, mod) => (await mod.dependencies.provider.signatures({ path: args })).map(({ name, line }) => `${name}:${line}`).join(' '),
        }),
      )
    },
  })
  const tested = testMod(outline, { dependencies: { provider: { signatures: async ({ path }) => [{ name: path === 'src/a.ts' ? 'parse' : 'other', line: 1 }] } } })

  expect(await tested.type('/outline src/a.ts')).toEqual({ text: 'parse:1' })
  expect(tested.calls).toContainEqual({ call: 'cmod.call', args: [{ to: 'provider', method: 'signatures', input: { path: 'src/a.ts' } }] })
})

test('testMod answers a call to a mod it does not fake with where to add it', async () => {
  const outline = defineMod({
    name: 'consumer',
    setup(mod) {
      mod.use(slashCommand({ name: 'outline', description: 'List the functions a file exports', reply: async ({ args }, mod) => (await mod.dependencies.provider.signatures({ path: args })).length.toString() }))
    },
  })

  expect(await testMod(outline).type('/outline src/a.ts')).toEqual({ text: '/outline failed: provider is not installed. Install it in Plugins.' })
})

const project = '/work/app'
const files = {
  [`${project}/.git/HEAD`]: 'ref: refs/heads/main\n',
  [`${project}/.git/worktrees/design/commondir`]: '../..\n',
  [`${project}/worktrees/design/.git`]: `gitdir: ${project}/.git/worktrees/design\n`,
  [`${project}/worktrees/design/CHANGELOG.md`]: '# Changelog\n',
}

function changelogGuard(options: TestOptions<Record<never, never>>) {
  return testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(permissions({ deny: [{ write: 'CHANGELOG.md', reason: 'Edit CHANGELOG.md with the maintainer.' }] }))
      },
    }),
    { ...options, files },
  )
}

test('testMod scope project makes the mod a project plugin, and projectRoot alone does not', async () => {
  const editInWorktree = { tool: 'Edit', input: { file_path: `${project}/worktrees/design/CHANGELOG.md`, old_string: '#', new_string: '##' }, tool_use_id: 'toolu_1' }
  const allowed = { decision: 'allow' } as const

  expect(await claudeCodeOf(changelogGuard({ projectRoot: project, scope: 'project' })).fire('tool.check', editInWorktree, allowed)).toEqual({ decision: 'deny', reason: 'Edit CHANGELOG.md with the maintainer.' })
  expect(await claudeCodeOf(changelogGuard({ projectRoot: project })).fire('tool.check', editInWorktree, allowed)).toEqual(allowed)
})

type NotesState = { global: { notes: readonly string[] } }

const notesPane: PaneInit<NotesState> = {
  id: 'notes',
  title: 'Notes',
  columns: 24,
  render: (mod) =>
    Box({
      flexDirection: 'column',
      gap: 1,
      children: [
        Box({ gap: 2, children: [Text({ bold: true, children: 'Notes' }), Text({ dimColor: true, children: `${mod.state.global.notes.length} saved` })] }),
        Box({ flexDirection: 'column', paddingLeft: 2, children: mod.state.global.notes.map((note) => Text({ children: note })) }),
        Button({
          label: 'Clear',
          onPress: () => {
            mod.state.global.notes = []
          },
        }),
      ],
    }),
}

const notes = defineMod({
  name: 'demo',
  state: { global: { notes: ['Buy milk', 'Call the plumber about the sink'] } },
  setup(mod) {
    const pane = mod.panes.add(notesPane)
    mod.use(slashCommand({ name: 'notes', description: 'Show or hide the notes', reply: () => pane.toggle() }))
  },
})

test('shown.pane reads the pane the person sees as rows of text', async () => {
  const tested = testMod(notes)
  await tested.type('/notes')

  expect(tested.shown.pane.id).toBe('notes')
  expect(await tested.shown.pane.lines()).toEqual(['Notes  2 saved', '', '  Buy milk', '  Call the plumber about', '  the sink', '', '[ Clear ]'])
})

test("shown.pane shows an Image's label", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        void mod.panes.add({ id: 'diagram', title: 'Diagram', render: () => Box({ flexDirection: 'column', children: [Text({ children: 'Login flow' }), Image({ source: { png: '' }, columns: 40, rows: 10, label: 'A login flow diagram' })] }) }).open()
      },
    }),
  )

  expect(await tested.shown.pane.lines()).toEqual(['Login flow', 'A login flow diagram'])
})

test("shown.pane draws with the scroll and view Claude Code passes, the main conversation's at the top", async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        void mod.panes.add({ id: 'rows', title: 'Rows', render: (_mod, { scroll, view }) => Text({ children: `${scroll.offset} of ${scroll.bodyRows} rows, ${view.agentId ?? 'main'}` }) }).open()
      },
    }),
  )

  expect(await tested.shown.pane.lines()).toEqual(['0 of 24 rows, main'])
})

const answerField = (autoFocus: boolean) => Box({ flexDirection: 'column', children: [Text({ children: 'Ship it on Friday?' }), Input({ key: 'answer', ...(autoFocus ? { autoFocus: true as const } : {}), onSubmit: () => undefined })] })

test('shown.page.focusedKey() names the autoFocus element each time the page takes the keyboard, as Claude Code moves the ring there on each show', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      hotkeys: { toggle: { title: 'Show or hide the page', default: 'ctrl+i' } },
      setup(mod) {
        const page = mod.pages.add({ id: 'question', title: 'Question', render: () => answerField(true) })
        mod.hotkeys.toggle.onPress(() => page.toggle({ focus: true }))
      },
    }),
  )
  await tested.hotkey('toggle')
  const first = await tested.shown.page.focusedKey()
  await tested.hotkey('toggle')
  await tested.hotkey('toggle')

  expect([first, await tested.shown.page.focusedKey()]).toEqual(['answer', 'answer'])
})

test('shown.pane.focusedKey() names no element while the pane does not hold the keyboard, and pane.focus there rejects', async () => {
  let focused: unknown
  const tested = testMod(
    defineMod({
      name: 'demo',
      async setup(mod) {
        const pane = mod.panes.add({ id: 'question', title: 'Question', render: () => answerField(true) })
        await pane.open()
        focused = await pane.focus('answer').then(
          () => 'focused',
          (error: unknown) => (error instanceof Error ? error.message : String(error)),
        )
      },
    }),
  )
  await tested.start()

  expect(await tested.shown.pane.focusedKey()).toBeUndefined()
  expect(focused).toBe('demo: Claude Code did not focus "answer" in the Question pane: the pane "question" does not hold the keyboard')
})

type SearchState = { session: { query: string; draft: string; agent: string; opened: string[]; copiedFrom: string } }

const searchPane: PaneInit<SearchState> = {
  id: 'history',
  title: 'History',
  render: ({ state: { session } }) =>
    Box({
      flexDirection: 'column',
      children: [
        Input({ key: 'search', placeholder: 'Search', onInput: (draft) => void (session.draft = draft), onSubmit: (query) => void (session.query = query) }),
        Select({ key: 'agent', options: [{ value: 'all' }, { value: 'explorer' }], onSelect: (agent) => void (session.agent = agent) }),
        Markdown({ key: 'messages', text: '[run 42](https://example.com/run/42)', onLinkPress: ({ href }) => void (session.opened = [...session.opened, href]) }),
        Button({ label: 'Copy', onPress: (e) => void (session.copiedFrom = `${e.surface} ${e.component} ${e.requestId}`) }),
        Text({ children: `${session.query} by ${session.agent}` }),
      ],
    }),
}

const search = defineMod({
  name: 'demo',
  state: { session: { query: '', draft: '', agent: 'all', opened: [] as string[], copiedFrom: '' } },
  setup(mod) {
    void mod.panes.add(searchPane).open()
  },
})

test('a test types into an Input, picks a Select option, and presses a link, the way the person does', async () => {
  const tested = testMod(search)

  await tested.shown.pane.input('search', 'dep', 'change')
  await tested.shown.pane.input('search', 'deploy')
  await tested.shown.pane.select('agent', 'explorer')
  await tested.shown.pane.press('messages', 'https://example.com/run/42')
  await tested.shown.pane.press('Copy')

  expect(tested.state.session).toEqual({ query: 'deploy', draft: 'dep', agent: 'explorer', opened: ['https://example.com/run/42'], copiedFrom: 'terminal Pane history' })
  expect(await tested.shown.pane.lines()).toContain('deploy by explorer')
})

test("a press in a view posts to the Board as the person, also after the handler called the cmod plugin first", async () => {
  const actors: unknown[] = []
  const answering = defineMod({
    name: 'demo',
    setup(mod) {
      void mod.views.add({
        id: 'answer',
        title: 'Answer',
        render: () =>
          Button({
            label: 'Answer',
            onPress: async () => {
              await mods.isLoaded('other')
              await board.reply('th_a', 'yes')
            },
          }),
      }).open()
    },
  })
  const tested = testMod(answering, { providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods: { reply: (as: unknown) => (actors.push(as), { id: 'r' } as never) } }] })
  await tested.start()

  await tested.shown.view.press('Answer')

  expect(actors).toEqual([{ account: 'person', by: 'press' }])
})

test("a press in a mod's own pane writes as the person while an agent's press still runs", async () => {
  const written: unknown[] = []
  let finish: () => void = () => undefined
  const held = new Promise<void>((resolve) => (finish = resolve))
  let replied: () => void = () => undefined
  const personReplied = new Promise<void>((resolve) => (replied = resolve))
  const answering = defineMod({
    name: 'demo',
    setup(mod) {
      mod.views.add({
        id: 'agent',
        title: 'Agent',
        render: () =>
          Button({
            label: 'Agent',
            onPress: async () => {
              await personReplied
              await board.reply('th_a', 'the agent')
              finish()
            },
          }),
      })
      void mod.panes
        .add({
          id: 'answer',
          title: 'Answer',
          render: () =>
            Button({
              label: 'Answer',
              onPress: async () => {
                await board.reply('th_a', 'the person')
                replied()
                await held
              },
            }),
        })
        .open()
    },
  })
  const tested = testMod(answering, { providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods: { reply: (as: unknown, _id: unknown, input: unknown) => (written.push([input, as]), { id: 'r' } as never) } }] })
  await tested.start()
  const call = (method: string, input: unknown) => tested.fire('cmod.call', { to: 'demo', method, input, caller: 'cmod' }) as Promise<{ readonly value: { readonly draw: number } }>
  const { draw } = (await call(partMethods.draw, { page: 'agent', params: null, columns: 40, isFocused: true, surface: 'terminal' })).value

  const agentPress = call(partMethods.press, { draw, handler: 0, args: [{ account: 'person+lead' }] })
  await tested.shown.pane.press('Answer')
  await agentPress

  expect(written).toEqual([
    ['the person', { account: 'person', by: 'press' }],
    ['the agent', { account: 'person+lead' }],
  ])
})

test("a message a person's press sends to another session is recorded as the person's", async () => {
  const sends = async () => void (await (await sessions.get(SessionId.parse('worker'))).send({ type: Prompt, text: 'go', as: Person }))
  const sending = defineMod({
    name: 'demo',
    setup(mod) {
      void mod.views.add({ id: 'send', title: 'Send', render: () => Button({ label: 'Send', onPress: sends }) }).open()
    },
  })
  const tested = testMod(sending, { sessions: [{ id: 'worker', isRunning: true }] })
  await tested.start()

  await tested.shown.view.press('Send')

  expect(tested.shown.sent).toEqual([{ session: SessionId.parse('worker'), type: Prompt, text: 'go', as: Person }])
})

test('artifacts.publish and get().read reach the Board as the session, and a person pressing publishes as the person', async () => {
  const calls: unknown[] = []
  const publishing = defineMod({
    name: 'demo',
    setup(mod) {
      void mod.views.add({ id: 'publish', title: 'Publish', render: () => Button({ label: 'Publish', onPress: async () => void (await artifacts.publish({ data: new TextEncoder().encode('<p>hi</p>'), name: 'tests.html' }, { title: 'Tests' })) }) }).open()
    },
  })
  const methods = {
    artifactPublish: (as: unknown, input: unknown) => (calls.push([as, input]), { id: 'ar_abcdefghijkl', title: 'Tests', type: 'text/html', version: 1 } as never),
    artifactRead: (as: unknown, id: unknown, options: unknown) => (calls.push([as, id, options]), { id: 'ar_abcdefghijkl', title: 'Tests', type: 'text/html', version: 1, text: '<p>hi</p>' } as never),
  }
  const tested = testMod(publishing, { providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods }] })
  await tested.start()

  await tested.shown.view.press('Publish')
  const text = await artifacts.get('ar_abcdefghijkl').read({ version: 1 })

  expect(calls[0]).toEqual([{ account: 'person', by: 'press' }, { data: btoa('<p>hi</p>'), name: 'tests.html', title: 'Tests' }])
  expect(calls[1]).toEqual([{ account: 'person+test-session' }, 'ar_abcdefghijkl', { version: 1 }])
  expect(text).toBe('<p>hi</p>')
})

test("a person's answer from an artifact reaches the Board as theirs, and the mod reads each answer and hears a new one", async () => {
  const calls: unknown[] = []
  const heard: unknown[] = []
  let isHeard: () => void = () => undefined
  const told = new Promise<void>((resolve) => void (isHeard = resolve))
  const given = { id: 'first', version: 1, text: '- Picked: The machine', items: { 'pick 0 1': '1' }, on: { post: 'th_abcdefghijkl' } }
  const by = { kind: 'person', handle: 'ada', name: 'Ada', avatar: null }
  const answer = { id: 'first', artifact: 'ar_abcdefghijkl', version: 1, text: '- Picked: The machine', on: { post: 'th_abcdefghijkl' }, by, createdAt: '2026-12-25T12:00:00.000Z' }
  const answering = defineMod({
    name: 'demo',
    setup(mod) {
      artifacts.onAnswer((each) => (heard.push(each), isHeard()))
      void mod.views.add({ id: 'answer', title: 'Answer', render: () => Button({ label: 'Submit', onPress: async () => void (await artifacts.get('ar_abcdefghijkl').answer(given)) }) }).open()
    },
  })
  const methods = {
    artifactAnswer: (as: unknown, id: unknown, input: unknown) => (calls.push([as, id, input]), { ...answer, items: given.items } as never),
    artifactAnswers: (as: unknown, id: unknown) => (calls.push([as, id]), [{ ...answer, items: given.items }] as never),
  }
  const tested = testMod(answering, { providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods }] })
  await tested.start()
  await tested.settle()

  await tested.shown.view.press('Submit')
  const read = await artifacts.get('ar_abcdefghijkl').answers()
  tested.providers[0].tell('Event', { cursor: '1', type: 'artifact.answered', createdAt: answer.createdAt, payload: { id: 'th_abcdefghijkl', thread: 'th_abcdefghijkl', answer }, actor: { id: 'person', ...by } })
  await told

  expect(calls).toEqual([
    [{ account: 'person', by: 'press' }, 'ar_abcdefghijkl', given],
    [{ account: 'person+test-session' }, 'ar_abcdefghijkl'],
  ])
  expect(read).toEqual([{ ...answer, items: given.items }])
  expect(heard).toEqual([answer])
})

test('input, select, and a link press refuse an element the pane does not draw', async () => {
  const tested = testMod(search)

  await expect(tested.shown.pane.input('filter', 'x')).rejects.toThrow('The pane "history" of demo draws no Input with the key "filter".')
  await expect(tested.shown.pane.select('agent', 'tester')).rejects.toThrow('The Select "agent" in the pane "history" of demo has no option "tester". Its options are "all", "explorer".')
  await expect(tested.shown.pane.press('log', 'https://example.com')).rejects.toThrow('The pane "history" of demo draws no Markdown with the key "log".')
})

test('shown.pane refuses when no pane shows', async () => {
  const tested = testMod(notes)
  const refusal = 'No pane of demo shows. Open one with pane.open(), from a slash command, a hotkey, or setup.'

  await expect(tested.shown.pane.lines()).rejects.toThrow(refusal)
  await expect(tested.shown.pane.press('Clear')).rejects.toThrow(refusal)
  expect(tested.state.global.notes).toEqual(['Buy milk', 'Call the plumber about the sink'])
})

test("a person's close draws the pane once more before Claude Code removes it, as Claude Code 2.1.309 does", async () => {
  const drawnWhileShown: boolean[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        void mod.panes.add({ id: 'diagram', title: 'Diagram', render: () => (drawnWhileShown.push(tested.shown.openPanes.has('diagram')), Text({ children: 'Login flow' })) }).open()
      },
    }),
  )
  await tested.start()

  await tested.fire('ui.close', { id: 'diagram', origin: { kind: 'person' } } as never)

  expect(drawnWhileShown).toEqual([true])
  expect(tested.shown.openPanes).toEqual(new Set())
})

test('tested.lines draws a style with Default', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.styles.add({ kind: TurnEnd, render: (_mod, { durationMs, Default }) => Box({ flexDirection: 'column', children: [Default({ durationMs: durationMs * 2 }), Text({ dimColor: true, children: 'from durations' })] }) })
      },
    }),
  )

  expect(await tested.lines(TurnEnd, { durationMs: 1000 } as never)).toEqual(['TurnDuration', '  durationMs: 2000', 'from durations'])
})

const counter = defineMod({
  name: 'demo',
  state: { session: { count: 0 } },
  setup(mod) {
    mod.widgets.add({
      id: 'count',
      title: 'Count',
      areas: [BelowPrompt, Dashboard],
      render: (current, { columns }) => Box({ gap: 1, children: [Text({ children: `${current.state.session.count} of ${columns}` }), Button({ key: 'add', label: 'Add', onPress: () => void (current.state.session.count += 1) })] }),
    })
  },
})

test('tested.lines draws a widget in its area, and tested.press presses its button', async () => {
  const tested = testMod(counter)

  expect(await tested.lines(BelowPrompt)).toEqual(['0 of 80 [ Add ]'])

  await tested.press(BelowPrompt, 'add')

  expect(await tested.lines(BelowPrompt, { columns: 40 })).toEqual(['1 of 40 [ Add ]'])
  expect(await tested.lines(Dashboard)).toEqual([])
})

const ideas = defineMod({
  name: 'demo',
  setup(mod) {
    const render = () => Box({ flexDirection: 'column', children: [Markdown({ key: 'item-text:0', text: 'Ship it' }), Markdown({ key: 'item-text:0', text: 'Rest' })] })
    mod.widgets.add({ id: 'next', title: 'Next', areas: [BelowPrompt], render })
    void mod.views.add({ id: 'all', title: 'Ideas', render }).open()
  },
})

test('a view that draws one key on two Markdown elements fails as Claude Code 2.1.312 refuses the Sidebar', async () => {
  const tested = testMod(ideas)

  await expect(tested.shown.view.lines()).rejects.toThrow('cmod: returned a tree Pane refuses: Markdown "demo/all:item-text:0" is drawn twice; each takes its own key')
})

test('a widget that draws one key on two Markdown elements fails as Claude Code 2.1.312 refuses its row', async () => {
  const tested = testMod(ideas)

  await expect(tested.lines(BelowPrompt)).rejects.toThrow('cmod: returned a tree PromptHint refuses: Markdown "item-text:0" is drawn twice; each takes its own key')
})

test('a view whose Button hover has no keyed Box around it fails as Claude Code 2.1.318 refuses the Sidebar, and one inside a keyed Box or naming a scope draws', async () => {
  const viewOf = (children: readonly ReturnType<typeof Box>[]) =>
    testMod(defineMod({ name: 'demo', setup: (mod) => void mod.views.add({ id: 'items', title: 'Items', render: () => Box({ flexDirection: 'column', children }) }).open() }))
  const archive = (hover: object) => Button({ key: 'archive', label: 'Archive', hover, onPress: () => undefined })

  await expect(viewOf([Box({ children: [archive({ color: 'error' })] })]).shown.view.lines()).rejects.toThrow('cmod: returned a tree Pane refuses: Button "demo/items:archive" hover has no Box with a key around it; the nearest keyed Box is what the pointer hovers, or a scope names its group')
  expect(await viewOf([Box({ key: 'row', children: [archive({ color: 'error' })] }), archive({ color: 'error', scope: 'rows' })]).shown.view.lines()).toEqual(['[ Archive ]', '[ Archive ]'])
})

test('a view draws Markdown elements of different keys, and a Box and a Markdown of one key, as Claude Code 2.1.312 does', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.styles.add({ kind: List, render: (_mod, { source }) => Markdown({ key: 'item-text:0', text: source.slice(2) }) })
        void mod.views
          .add({ id: 'all', title: 'Ideas', render: () => Box({ key: 'item-text:0', flexDirection: 'column', children: [Markdown({ key: 'item-text:0', text: 'Ship it' }), Markdown({ key: 'item-text:1', text: 'Tell the team' }), Markdown({ text: '- Rest' })] }) })
          .open()
      },
    }),
  )

  expect(await tested.shown.view.lines()).toEqual(['Ship it', 'Tell the team', 'Rest'])
})

test("a press on a view's Button takes the mod's key and gets the key the cmod plugin draws", async () => {
  const pressed: string[] = []
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void mod.views.add({ id: 'all', title: 'Ideas', render: () => Button({ key: 'ship', label: 'Ship', onPress: (e) => void pressed.push(e.element) }) }).open() }))

  await tested.shown.view.press('ship')
  expect(() => tested.shown.page.id).toThrow('No page of demo shows in the Sidebar, where its view "all" shows. Open one with page.open().')

  expect(pressed).toEqual(['demo/all:ship'])
})

const journal = defineMod({
  name: 'demo',
  setup(mod) {
    mod.use(
      slashCommand({
        name: 'jot',
        description: 'Add a line to the journal',
        reply: async ({ args }) => {
          await fs.write('/work/journal.md', `${await fs.read('/work/journal.md')}${args}\n`)
          return fs.read('/work/journal.md')
        },
      }),
    )
    mod.use(slashCommand({ name: 'ls', description: 'List a folder', reply: async ({ args }) => (await fs.list(args)).map(({ name, isFolder }) => `${name} ${isFolder ? 'folder' : 'file'}`).join(', ') }))
  },
})

test("a read after testMod's fake write sees the new text", async () => {
  const tested = testMod(journal, { files: { '/work/journal.md': 'buy milk\n' } })

  await tested.type('/jot call mum')

  expect(await tested.type('/jot fix the sink')).toEqual({ text: 'buy milk\ncall mum\nfix the sink\n' })
})

test("two tested mods in one test each read their own fake files through the fs import", async () => {
  const seen: string[] = []
  const reader = (name: string) => defineMod({ name, setup: () => void sessions.current.onPrompt(async () => void seen.push(await fs.read('/test/project/x.txt'))) })
  const a = testMod(reader('a'), { files: { '/test/project/x.txt': 'A' }, projectRoot: '/test/project' })
  const b = testMod(reader('b'), { files: { '/test/project/x.txt': 'B' }, projectRoot: '/test/project' })
  await a.start()
  await b.start()

  await a.add({ type: Prompt, text: 'hi' })
  await b.add({ type: Prompt, text: 'hi' })

  expect(seen).toEqual(['A', 'B'])
})

test("a tested mod's timer reads its own fake files while another tested mod runs", async () => {
  const seen: string[] = []
  const first = testMod(defineMod({ name: 'first', setup: (mod) => void mod.after(30, async () => void seen.push(await fs.read('/test/data.txt'))) }), { files: { '/test/data.txt': 'first' } })
  const second = testMod(defineMod({ name: 'second', setup() {} }), { files: { '/test/data.txt': 'second' } })
  const fires: (() => void)[] = []
  first.fakes.clock.after = (_ms, fire) => (fires.push(fire), { cancel: () => undefined })
  await first.start()
  await second.start()

  for (const fire of fires) fire()
  await first.settle()

  expect(seen).toEqual(['first'])
})

test("a tested mod's code that awaits past another tested mod's timer still reads its own fake files", async () => {
  const seen: string[] = []
  let open: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (open = resolve))
  const waiting = testMod(defineMod({ name: 'waiting', setup: () => void sessions.current.onPrompt(async () => {
    await gate
    seen.push(await fs.read('/test/data.txt'))
  }) }), { files: { '/test/data.txt': 'waiting' } })
  const timed = testMod(defineMod({ name: 'timed', setup: (mod) => void mod.after(30, () => open()) }), { files: { '/test/data.txt': 'timed' } })
  const fires: (() => void)[] = []
  timed.fakes.clock.after = (_ms, fire) => (fires.push(fire), { cancel: () => undefined })
  await waiting.start()
  await timed.start()

  const prompted = waiting.add({ type: Prompt, text: 'hi' })
  await waiting.settle()
  await waiting.settle()
  for (const fire of fires) fire()
  await prompted
  await waiting.settle()

  expect(seen).toEqual(['waiting'])
})

test("a test's own call reaches the mod it started, past a timer an earlier test's mod left running", async () => {
  const fires: (() => void)[] = []
  const earlier = testMod(defineMod({ name: 'earlier', setup: (mod) => void mod.after(30, () => undefined) }), { files: { '/test/data.txt': 'earlier' } })
  earlier.fakes.clock.after = (_ms, fire) => (fires.push(fire), { cancel: () => undefined })
  await earlier.start()
  const later = testMod(defineMod({ name: 'later', setup: () => undefined }), { files: { '/test/data.txt': 'later' } })
  await later.start()

  for (const fire of fires) fire()
  await earlier.settle()

  expect(await fs.read('/test/data.txt')).toBe('later')
})

test('fs.list in testMod lists the files given', async () => {
  const tested = testMod(journal, { files: { '/work/journal.md': '', '/work/src/a.ts': 'a', '/work/src/lib/b.ts': 'b' } })

  expect(await tested.type('/ls /work')).toEqual({ text: 'journal.md file, src folder' })
  expect(await tested.type('/ls /work/src')).toEqual({ text: 'a.ts file, lib folder' })
})

const headings = defineMod({
  name: 'demo',
  setup(mod) {
    mod.styles.add({ kind: Heading, render: (_mod, { text }) => Text({ bold: true, children: text.toUpperCase() }) })
  },
})

test("a state change redraws Claude Code's rows only when a style drew from that value, so a mod's counters never repaint the transcript", async () => {
  let shout: (polls: number, isLoud: boolean) => void = () => undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      state: { memory: { isLoud: false, polls: 0 } },
      setup(mod) {
        mod.styles.add({ kind: Heading, render: (drawing, { text }) => Text({ bold: true, children: drawing.state.memory.isLoud ? text.toUpperCase() : text }) })
        shout = (polls, isLoud) => {
          mod.state.memory.polls = polls
          mod.state.memory.isLoud = isLoud
        }
      },
    }),
  )
  await tested.lines(Reply, { text: '# Plan', isFirstOfReply: true })
  const redraws = () => tested.calls.filter((call) => call.call === 'ui.invalidate').length
  const before = redraws()

  shout(1, false)
  await tested.settle()
  const afterPoll = redraws()
  shout(2, true)
  await tested.settle()

  expect([afterPoll - before, redraws() - afterPoll]).toEqual([0, 1])
  expect(await tested.lines(Reply, { text: '# Plan', isFirstOfReply: true })).toContain('⏺ PLAN')
})

test('a second AssistantMessage drawn in one test is its own reply', async () => {
  const tested = testMod(headings)
  const reply = { text: '# Plan\n\nWe read.\n\n## Steps', isFirstOfReply: true }

  await tested.lines(Reply, { text: '# Plan\n\nWe', isFirstOfReply: true })

  expect(await tested.lines(Reply, reply)).toEqual(await testMod(headings).lines(Reply, reply))
})

test('AssistantMessage draws that pass one requestId grow one streamed reply', async () => {
  const tested = testMod(headings)

  await tested.lines(Reply, { text: '# Plan\n\nWe', isFirstOfReply: true }, 'msg_1')

  expect(await tested.lines(Reply, { text: '# Plan\n\nWe read.\n\n## Steps', isFirstOfReply: true }, 'msg_1')).toEqual([
    '⏺ PLAN',
    '  AssistantMessage',
    '    text: "We read.\\n\\n## Steps"',
    '    isFirstOfReply: false',
  ])
})

test('a mod.every run that never ends writes one warning to the Log once it outlasts three ticks and a minute, and the timer runs again after it ends', async () => {
  let finish = () => {}
  let runs = 0
  const status = defineMod({
    name: 'demo',
    setup(mod) {
      mod.every(30_000, () => {
        runs += 1
        return new Promise<void>((resolve) => (finish = resolve))
      })
    },
  })
  const tested = testMod(status)
  let now = 0
  const ticks: (() => void)[] = []
  tested.fakes.clock.now = async () => now
  tested.fakes.clock.every = (ms, tick) => {
    if (ms === 30_000) ticks.push(tick)
    return { cancel: () => undefined }
  }
  await tested.start()
  const tick = async (at: number) => {
    now = at
    for (const fire of ticks) fire()
    await tested.settle()
  }
  const stalls = () => tested.shown.debug.filter((line) => line.includes('so the timer skipped every tick since'))

  await tick(0)
  await tick(60_000)
  expect(stalls()).toEqual([])
  await tick(90_000)
  await tick(120_000)
  expect(stalls()).toEqual(['demo: one run of its every 30000 ms timer has gone on for 90 s, so the timer skipped every tick since. Give what the listener awaits a deadline.'])

  finish()
  await tested.settle()
  await tick(150_000)
  expect(runs).toBe(2)
})

test('clock.every in testMod fires only when the test ticks it', async () => {
  let branch = 'main'
  const branchLine = defineMod({
    name: 'demo',
    state: { memory: { branch: 'main' } },
    setup(mod) {
      mod.every(1, () => void (mod.state.memory.branch = branch))
      mod.widgets.add({ id: 'branch', title: 'Branch', areas: [BelowPrompt], render: (current) => Text({ children: current.state.memory.branch }) })
    },
  })
  const unticked = testMod(branchLine)
  const ticked = testMod(branchLine)
  const intervals: number[] = []
  const ticks: (() => void)[] = []
  ticked.fakes.clock.every = (ms, tick) => {
    intervals.push(ms)
    ticks.push(tick)
    return { cancel: () => undefined }
  }
  await Promise.all([unticked.start(), ticked.start()])

  branch = 'feature'
  await unticked.settle()
  for (const tick of ticks) tick()
  await ticked.settle()

  expect(intervals).toEqual([1])
  expect(await unticked.lines(BelowPrompt)).toEqual(['main'])
  expect(await ticked.lines(BelowPrompt)).toEqual(['feature'])
})

async function showGitLetters(mod: Mod): Promise<void> {
  const root = (await process.run(['git', 'rev-parse', '--show-toplevel'])).stdout.trim()
  const status = await process.run(['git', 'status', '--porcelain'], { cwd: root })
  mod.toast(`${root}: ${status.stdout.trim()}`)
}

const gitAnswer = (argv: readonly string[]): ProcessRunResult => ({ exitCode: 0, stdout: argv[1] === 'rev-parse' ? '/work/app\n' : ' M README.md\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

test("settle runs a handler's unawaited work that chains two macrotasks", async () => {
  let clock: ModSession['clock'] | undefined
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        clock = engineOf(mod).claude.clock
        sessions.current.onTurnEnd(() => void showGitLetters(mod))
      },
    }),
  )
  tested.fakes.process.run = (argv) => new Promise((resolve) => clock?.after(0, () => resolve(gitAnswer(argv))))

  await tested.add({ type: Prompt, text: 'Commit it' })
  await tested.endTurn()
  await tested.settle()

  expect(tested.shown.toasts).toContainEqual({ type: 'default', message: '/work/app: M README.md' })
})

test('settle returns while a fake is held open by the test', async () => {
  const answers: (() => void)[] = []
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => sessions.current.onTurnEnd(() => void showGitLetters(mod)) }))
  tested.fakes.process.run = (argv) => new Promise((resolve) => answers.push(() => resolve(gitAnswer(argv))))

  await tested.add({ type: Prompt, text: 'Commit it' })
  await tested.endTurn()
  await tested.settle()

  expect(answers).toHaveLength(1)
  expect(tested.shown.toasts).not.toContainEqual({ type: 'default', message: '/work/app: M README.md' })
})

function folderWatchIn(projectRoot: string) {
  const seen: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.onCwdChange((change) => void seen.push({ old: change.previous, new: change.cwd, cwd: sessions.current.cwd, projectRoot: sessions.current.project }))
      },
    }),
    { projectRoot },
  )
  return { tested, seen }
}

test('moveTo with only a new cwd fires CwdChanged with the session cwd already moved', async () => {
  const { tested, seen } = folderWatchIn('/work/app')

  await tested.moveTo('/work/app', '/work/app/src')

  expect(seen).toEqual([{ old: '/work/app', new: '/work/app/src', cwd: '/work/app/src', projectRoot: '/work/app' }])
})

test('moveTo another project and a folder in it fires CwdChanged for the /cd, then for the Bash cd', async () => {
  const { tested, seen } = folderWatchIn('/work/a')

  await tested.moveTo('/work/b', '/work/b/src')

  expect(seen).toEqual([
    { old: '/work/a', new: '/work/b', cwd: '/work/b', projectRoot: '/work/b' },
    { old: '/work/b', new: '/work/b/src', cwd: '/work/b/src', projectRoot: '/work/b' },
  ])
})

test("after /cd while Claude Code still reports the old cwd, the mod's cwd is the new root and CwdChanged fires once", async () => {
  const { tested, seen } = folderWatchIn('/work/a')
  const moved = { old: '/work/a', new: '/work/b', cwd: '/work/b', projectRoot: '/work/b' }

  await tested.moveTo('/work/b')

  expect(seen).toEqual([moved])

  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'hello' })

  expect(seen).toEqual([moved])
})

test('after moveTo another project, Claude Code reports the new root at once and the old cwd until the next prompt', async () => {
  let session: ModSession['session'] | undefined
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void (session = engineOf(mod).claude.session) }), { projectRoot: '/work/a' })
  const reported = async () => [await session?.root(), await session?.cwd()]

  await tested.moveTo('/work/b')

  expect(await reported()).toEqual(['/work/b', '/work/a'])

  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'hello' })

  expect(await reported()).toEqual(['/work/b', '/work/b'])
})

test('a test helper names the Fakes and TestCall types that @cmodjs/core/testing.js exports', async () => {
  const onMain = (fakes: Fakes) => {
    fakes.process.run = async () => ({ exitCode: 0, stdout: 'main\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
  }
  const expectBranchAsked = (calls: readonly TestCall[]) => {
    expect(calls.filter((call) => call.call === 'process.run').map((call) => call.args[0])).toEqual([['git', 'branch', '--show-current']])
  }
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        mod.use(slashCommand({ name: 'branch', description: 'Name the branch', reply: async () => (await process.run(['git', 'branch', '--show-current'])).stdout.trim() }))
      },
    }),
  )
  onMain(tested.fakes)

  expect(await tested.type('/branch')).toEqual({ text: 'main' })
  expectBranchAsked(tested.calls)
})

test("fire('cmod.call') answers a method of the mod's api with { value }, as dependencies.md shows", async () => {
  const provider = defineMod({
    name: 'provider',
    setup: () => ({
      signatures: async ({ path }: { path: string }) =>
        (await fs.read(path)).split('\n').flatMap((text, index) => {
          const name = /^export function (\w+)/.exec(text)?.[1]
          return name === undefined ? [] : [{ name, line: index + 1 }]
        }),
    }),
  })
  const tested = testMod(provider, { files: { '/work/a.ts': 'export function greet() {}\n' } })

  expect(await tested.fire('cmod.call', { to: 'provider', method: 'signatures', input: { path: '/work/a.ts' } })).toEqual({ value: [{ name: 'greet', line: 1 }] })
})

test('raise.beforeToolCall asks every beforeToolCall listener with the call and returns the merged answer', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeToolCall({ name: 'Bash' }, (call) => (String(call.input['command']).startsWith('rm ') ? { refuse: 'Move it to the trash instead.' } : undefined))
      },
    }),
  )

  expect(await tested.raise.beforeToolCall({ name: 'Bash', input: { command: 'rm -rf build' } })).toEqual({ refuse: 'Move it to the trash instead.' })
  expect(await tested.raise.beforeToolCall({ name: 'Bash', input: { command: 'ls' } })).toBeUndefined()
  expect(await tested.raise.beforeToolCall({ name: 'Read', input: { file_path: '/work/a.ts' } })).toBeUndefined()
})

test('raise.beforePrompt gives the listener a Prompt placed in the open turn, and returns its note', async () => {
  const seen: unknown[] = []
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforePrompt({ text: /\brelease\b/i }, (prompt) => {
          seen.push({ type: prompt.type, text: prompt.text, from: prompt.from.type })
          return { note: 'Run bun run release.' }
        })
      },
    }),
  )

  expect(await tested.raise.beforePrompt({ text: 'Cut a release' })).toEqual({ note: 'Run bun run release.' })
  expect(await tested.raise.beforePrompt({ text: 'Fix the bug' })).toBeUndefined()
  expect(seen).toEqual([{ type: Prompt, text: 'Cut a release', from: 'person' }])
})

test("raise.onSessionStart runs the mod's listeners with the session and cwd filled in", async () => {
  const seen: unknown[] = []
  const tested = testMod(defineMod({ name: 'demo', setup: () => void sessions.current.onSessionStart((start) => void seen.push(start)) }), { projectRoot: '/work/app' })

  await tested.raise.onSessionStart({ source: 'startup' })

  expect(seen).toEqual([{ session: 'test-session', cwd: '/work/app', source: 'startup' }])
})

test('raise.beforeSessionStart returns the note every listener gives, the last title, and a refusal over both', async () => {
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup() {
        sessions.current.beforeSessionStart({ source: 'startup' }, () => ({ note: 'The build is red.', title: 'Fix the build' }))
        sessions.current.beforeSessionStart(() => ({ title: 'Morning' }))
      },
    }),
  )

  expect(await tested.raise.beforeSessionStart({ source: 'startup' })).toEqual({ note: 'The build is red.', title: 'Morning' })
  expect(await tested.raise.beforeSessionStart({ source: 'resume' })).toEqual({ title: 'Morning' })
})

test('raise.beforeTurnEnd asks about the open turn, and says how to open one when none is open', async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: () => void sessions.current.beforeTurnEnd((turn) => (turn.prompt.text === 'Ship it' ? { refuse: 'Run the tests first.' } : undefined)) }))

  await expect(tested.raise.beforeTurnEnd()).rejects.toThrow("demo has no turn open to end. Open one with tested.add({ type: Prompt, text: '…' }).")
  await tested.add({ type: Prompt, text: 'Ship it' })
  expect(await tested.raise.beforeTurnEnd()).toEqual({ refuse: 'Run the tests first.' })
})

test("raise.beforeContextEnd asks about the session's compaction, or a subagent's with { task }", async () => {
  const ending: { readonly number: number; readonly task?: string }[] = []
  const tested = testMod(defineMod({ name: 'demo', setup: () => void sessions.current.beforeContextEnd(({ number, task }) => void ending.push(task === undefined ? { number } : { number, task })) }))
  const task = await tested.startSubagent({ title: 'Read the logs' })
  await tested.compact()
  const [subagent] = await sessions.current.subagents()
  subagent!.beforeContextEnd(({ number, task: owner }) => void ending.push(owner === undefined ? { number } : { number, task: owner }))
  await tested.settle()

  await tested.raise.beforeContextEnd()
  await tested.raise.beforeContextEnd({ task })
  await expect(tested.raise.beforeContextEnd({ task: SessionId.parse('task-missing') })).rejects.toThrow('demo has no subagent task-missing. Start it with tested.startSubagent.')
  expect(ending).toEqual([{ number: 2 }, { number: 1, task }])
})

test("every call a mod awaits inside the cmod plugin's own call to it reaches the bottom call, and one it starts after that call returned is answered", async () => {
  const outcomes: string[] = []
  const detached = deferred<string>()
  const answered = deferred<void>()
  const tested = testMod(
    defineMod({
      name: 'demo',
      setup(mod) {
        sessions.current.beforeMail(async () => {
          const { cmod, clock } = engineOf(mod).claude
          const ask = () => cmod.call({ to: 'cmod', method: 'cmod:harnesses', input: {} }).then(() => 'answered', (error: unknown) => (error instanceof Error ? error.message : String(error)))
          outcomes.push(await ask())
          await new Promise<void>((resolve) => clock.after(0, resolve))
          outcomes.push(await ask())
          void answered.promise.then(ask).then(detached.resolve)
          return undefined
        })
      },
    }),
  )
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tested.settle()

  await claudeCodeOf(tested).fire('cmod.call', { to: 'demo', caller: 'cmod', method: 'cmod:before', input: { session: 'test-session', event: 'mail', change: { type: 'mail', mail: { id: 1, session: 'test-session', from: 'x', type: 'prompt', text: 'hi', asUser: false, sentAt: '2026-12-11T10:00:00.000Z', via: [] } } } } as never)
  answered.resolve()

  expect([...outcomes, await detached.promise]).toEqual(['cmod did not answer in time, so Claude Code went on without it.', 'cmod did not answer in time, so Claude Code went on without it.', 'answered'])
})

async function callingBack(handle: (ping: () => Promise<unknown>) => unknown) {
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => ({ ping: () => 'answered', ask: async () => mod.dependencies.provider.signatures({ path: '' }) }) }), {
    dependencies: { provider: { signatures: async () => (await handle(ping), []) } },
  })
  const ping = async () => {
    const answer = (await claudeCodeOf(tested).fire('cmod.call', { to: 'demo', method: 'ping', input: null, caller: 'provider' } as never)) as { readonly value?: unknown; readonly deny?: string }
    return answer.deny ?? answer.value
  }
  await tested.start()
  return { ping, ask: () => tested.api['ask']?.() }
}

const skipped = 'demo did not answer in time, so Claude Code went on without it.'

test("a call back into a mod while the mod's own call runs is skipped, as Claude Code skips it", async () => {
  const got: unknown[] = []
  const { ping, ask } = await callingBack(async (back) => got.push(await back()))

  await ask()

  expect([...got, await ping()]).toEqual([skipped, 'answered'])
})

test("a call back from a 0 ms timer that the answer to the mod's call waits for is skipped", async () => {
  const got: unknown[] = []
  const { ask } = await callingBack((back) => new Promise<void>((resolve) => setTimeout(() => void back().then((answer) => (got.push(answer), resolve())), 0)))

  await ask()

  expect(got).toEqual([skipped])
})

test("a call back from a 0 ms timer that the answer to the mod's call does not wait for is answered", async () => {
  const late = deferred<unknown>()
  const { ask } = await callingBack((back) => void setTimeout(() => void back().then(late.resolve), 0))

  await ask()

  expect(await late.promise).toBe('answered')
})

test("a call back from work set inside the mod's call, running once that call ended, is answered", async () => {
  const gate = deferred<void>()
  const late = deferred<unknown>()
  const { ask } = await callingBack((back) => void gate.promise.then(back).then(late.resolve))

  await ask()
  gate.resolve()

  expect(await late.promise).toBe('answered')
})

test("a call back from work set inside an ended call, running while a later call of the mod runs, is answered", async () => {
  const gate = deferred<void>()
  const late = deferred<unknown>()
  let asked = 0
  const { ask } = await callingBack(async (back) => {
    asked += 1
    if (asked === 1) return void gate.promise.then(back).then(late.resolve)
    gate.resolve()
    await late.promise
  })

  await ask()
  await ask()

  expect(await late.promise).toBe('answered')
})

test("a call into a mod from a loop made outside its call is answered while that call runs", async () => {
  const gate = deferred<void>()
  const late = deferred<unknown>()
  const { ping, ask } = await callingBack(async () => {
    gate.resolve()
    await late.promise
  })
  void gate.promise.then(ping).then(late.resolve)

  await ask()

  expect(await late.promise).toBe('answered')
})

function deferred<Value>() {
  let resolve!: (value: Value) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<Value>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

const inboxView = (opened: { view?: { open(): Promise<void> } }) =>
  defineMod({
    name: 'demo',
    setup(mod) {
      opened.view = mod.views.add({ id: 'inbox', title: 'Inbox', render: () => Text({ children: 'Inbox' }) })
    },
  })

test('a view open the Sidebar delays stays pending until the test lets it go', async () => {
  const mod: { view?: { open(): Promise<void> } } = {}
  const tested = testMod(inboxView(mod))
  await tested.start()
  let letGo: () => void = () => undefined
  tested.fakes.ui.openPart = () => new Promise((resolve) => (letGo = () => resolve({ isHeld: false })))
  let isSettled = false

  const opening = mod.view?.open().then(() => (isSettled = true))
  await tested.settle()

  expect(isSettled).toBe(false)
  expect(() => tested.shown.view.id).toThrow()
  letGo()
  await opening
  expect(tested.shown.view.id).toBe('inbox')
})

test('a view open sent while another update waits to go out also waits until the test lets the delayed open go', async () => {
  const mod: { view?: { open(): Promise<void> } } = {}
  const tested = testMod(inboxView(mod))
  await tested.start()
  let letGo: () => void = () => undefined
  tested.fakes.ui.openPart = () => new Promise((resolve) => (letGo = () => resolve({ isHeld: false })))
  let isSettled = false

  const first = mod.view?.open()
  const second = mod.view?.open().then(() => (isSettled = true))
  await tested.settle()

  expect(isSettled).toBe(false)
  letGo()
  await Promise.all([first, second])
  expect([isSettled, tested.shown.view.id]).toEqual([true, 'inbox'])
})

test('a view open the Sidebar holds back resolves and leaves the view unshown', async () => {
  const mod: { view?: { open(): Promise<void> } } = {}
  const tested = testMod(inboxView(mod))
  await tested.start()
  tested.fakes.ui.openPart = async () => ({ isHeld: true })

  await mod.view?.open()
  await tested.settle()

  expect(() => tested.shown.view.id).toThrow()
})

test('a view open a fake leaves alone shows the view, as before', async () => {
  const mod: { view?: { open(): Promise<void> } } = {}
  const tested = testMod(inboxView(mod))
  await tested.start()

  await mod.view?.open()
  await tested.settle()

  expect(tested.shown.view.id).toBe('inbox')
})

test("the test kit draws a command's reply as Claude Code does, after the plugin's name", async () => {
  const tested = testMod(defineMod({ name: 'demo', setup: (mod) => void mod.use(slashCommand({ name: 'hello', description: 'Say hello', reply: () => 'Hi' })) }))

  await tested.type('/hello')

  expect(await tested.lines(CommandOutput, { command: 'hello', args: '', text: 'Hi', isErrored: false })).toContain('  text: "demo: Hi"')
})
