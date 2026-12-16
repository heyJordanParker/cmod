import { expect, spyOn, test } from 'bun:test'
import { BelowPrompt, DeviceId, Prompt, providers, Reply, SessionId, ToolCall, ToolResult, type Subprocess } from '../node_modules/@cmodjs/core/mod.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { elements, findElement } from '../node_modules/@cmodjs/core/testing/fake-elements.js'
import type { Claude } from '../node_modules/@cmodjs/core/runtime/claude.js'
import { readDevice } from '../node_modules/@cmodjs/core/runtime/device.js'
import { conversationMethods } from '../node_modules/@cmodjs/core/runtime/sessions.js'
import { providerHoldMs } from '../node_modules/@cmodjs/core/runtime/interfaces.js'
import { didNotAnswer, stillInstalling } from '../node_modules/@cmodjs/core/runtime/dependencies.js'
import { partMethods } from '../node_modules/@cmodjs/core/runtime/ui.js'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { memoryMail } from '../node_modules/@cmodjs/core/testing/fake-serve.js'
import { ifMissing } from '../node_modules/@cmodjs/core/utils/paths.js'
import { claudeCodeHarness, sessionMetadataOf } from '../node_modules/@cmodjs/core/records.js'
import { register } from '../hooks/register.js'
import { cmodPlugin } from '../src/mod.js'
import type { Cmod } from '../types/index.js'

declare const Bun: { sleep(ms: number): Promise<void>; Glob: new (pattern: string) => { scanSync(options: { readonly cwd: string }): Iterable<string> }; file(path: string): { text(): Promise<string> } }

type Answer = { exitCode: number; stdout: string; stderr: string }

const cmodProgram = '/test/home/.local/share/cmod/programs/cmod'

const allHotkeys = Object.keys(cmodPlugin.hotkeys ?? {})

function testRemovals(installedPlugins: readonly string[] | null, userPlugins: Record<string, boolean>, answers: Record<string, Answer> = {}, mergedPlugins: Record<string, boolean> = userPlugins) {
  const tested = testMod(cmodPlugin, { state: { global: { installedPlugins, boundHotkeys: allHotkeys } } })
  const teardowns: string[] = []
  tested.fakes.settings.read = async (args) => ({ enabledPlugins: args?.source === 'user' ? userPlugins : mergedPlugins })
  tested.fakes.process.run = async (argv) => {
    if (argv[0] === 'git') return { exitCode: 128, stdout: '', stderr: 'fatal: not a git repository', isStdoutTruncated: false, isStderrTruncated: false }
    teardowns.push(argv.join(' '))
    const answer = answers[argv[2] ?? ''] ?? { exitCode: 0, stdout: `missing ${argv[2]}\n`, stderr: '' }
    return { ...answer, isStdoutTruncated: false, isStderrTruncated: false }
  }
  answerRules(tested, [{ linked: [], placed: [], removed: [], watched }])
  return { tested, teardowns }
}

const watched = ['/test/home/.claude/settings.json']

async function changeSettings(tested: ReturnType<typeof testMod>) {
  const { write } = tested.fakes.fs
  if (write === undefined) throw new Error('The test kit fakes no fs.write.')
  await write('/test/home/.claude/settings.json', '{}')
}

async function prompt(tested: ReturnType<typeof testMod>, text: string): Promise<readonly string[]> {
  const answered = (await claudeCodeOf(tested).fire('prompt.submit', { text, origin: { kind: 'composer' } } as never)) as { readonly context?: readonly string[] }
  const appended = { uuid: `prompt-${text.replaceAll(' ', '-')}`, door: 'user', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text }] } }
  await claudeCodeOf(tested).fire('session.append', appended as never, appended as never)
  await claudeCodeOf(tested).fire('turn.start', { text, turnId: `turn-${text}` } as never)
  return answered.context ?? []
}

type Synced = { linked: { mod: string; folder: string; rules: { name: string; isGlobal: boolean; text: string }[] }[]; placed: string[]; removed: string[]; watched: string[] }

function answerRules(tested: ReturnType<typeof testMod>, answers: Synced[]): { readonly runs: number } {
  const counted = { runs: 0 }
  tested.fakes.process.spawn = (request) => {
    const isRules = request.argv[1] === 'rules'
    if (isRules) counted.runs += 1
    const answer = !isRules ? [] : answers.length > 1 ? answers.shift() : answers[0]
    return exited(0, { stream: 'stdout', text: `${JSON.stringify(answer)}\n` })
  }
  return counted
}

function exited(code: number, ...chunks: readonly { readonly stream: 'stdout' | 'stderr'; readonly text: string }[]): Subprocess {
  async function* read() {
    yield* chunks
    return { code, signal: null }
  }
  return Object.assign(read(), { result: Promise.resolve({ code, signal: null }) })
}

const cmodNote = (text: string) => `<cmod_mod>\n${text}\n</cmod_mod>`

const startedAt = '2026-10-31T16:24:12.671Z'

const testDeviceNote = `As of ${startedAt}, this session runs on test-computer, a linux x64 computer with the cmod device id 5f0e8c2a9b7d4e31a6c4d2b0e8f71a93.`

const startsAt = (tested: ReturnType<typeof testMod>, at: string) => void (tested.fakes.clock.now = async () => Date.parse(at))

const appendedNotes = (tested: ReturnType<typeof testMod>) => tested.calls.filter((call) => call.call === 'session.append').map((call) => (call.args[0] as { message: { content: { text: string }[] } }).message.content[0]?.text)

test("a mod's global rules linked after Claude Code started reach Claude as one note the person never sees, and a later unlink says they no longer apply", async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  const rules = [
    { name: 'tests', isGlobal: true, text: 'Write a test before each fix.' },
    { name: 'sql', isGlobal: false, text: 'Quote every identifier.' },
  ]
  const linked = { linked: [{ mod: 'demo', folder: '/test/home/.claude/rules/demo', rules }], placed: ['demo'], removed: [], watched }
  const rulesRuns = answerRules(tested, [linked, { linked: [], placed: [], removed: ['demo'], watched }])
  startsAt(tested, startedAt)

  const started = (await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })) as { readonly additionalContext?: readonly string[] }
  await settled()

  await prompt(tested, 'hello')

  expect(started.additionalContext).toEqual([cmodNote(`${testDeviceNote}\n\nThe demo mod adds these rules from now on:\n\nWrite a test before each fix.`)])
  expect(appendedNotes(tested)).toEqual([])
  expect(rulesRuns.runs).toBe(1)

  await changeSettings(tested)
  const noted = await prompt(tested, 'again')
  await settled()

  expect(noted).toEqual([cmodNote("The demo mod's rules no longer apply.")])
  expect(appendedNotes(tested)).toEqual([])
  expect(rulesRuns.runs).toBe(2)
})

test("the note Claude reads at every session start, clear, resume, and compaction names the device the session runs on and when, so Claude Code, which drops a resume's note that repeats an earlier one, keeps each", async () => {
  const mac = { id: DeviceId.parse('2e08a4bd6c674208b4d150deaa95ebc6'), name: 'mac', os: 'darwin', arch: 'arm64' } as const
  const linux = { id: DeviceId.parse('dc896649b2c644849a1caf192c072c77'), name: 'linux', os: 'linux', arch: 'x64' } as const
  const startedOn = async (device: typeof mac | typeof linux, starts: readonly (readonly ['startup' | 'resume' | 'clear' | 'compact', string])[]) => {
    const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
    tested.fakes.device.read = async () => device
    const notes: (readonly string[] | undefined)[] = []
    for (const [source, at] of starts) {
      startsAt(tested, at)
      notes.push(((await claudeCodeOf(tested).fire('SessionStart', { source })) as { readonly additionalContext?: readonly string[] }).additionalContext)
    }
    return notes
  }
  const noted = (at: string, { id, name, os, arch }: typeof mac | typeof linux) => [cmodNote(`As of ${at}, this session runs on ${name}, a ${os} ${arch} computer with the cmod device id ${id}.`)]

  const first = await startedOn(mac, [['startup', '2026-10-31T09:00:00.000Z'], ['clear', '2026-10-31T09:30:00.000Z'], ['compact', '2026-10-31T10:00:00.000Z']])
  const moved = await startedOn(linux, [['resume', '2026-10-31T12:00:00.000Z'], ['compact', '2026-10-31T13:00:00.000Z']])
  const back = await startedOn(mac, [['resume', '2026-10-31T18:00:00.000Z']])

  expect(first).toEqual([noted('2026-10-31T09:00:00.000Z', mac), noted('2026-10-31T09:30:00.000Z', mac), noted('2026-10-31T10:00:00.000Z', mac)])
  expect(moved).toEqual([noted('2026-10-31T12:00:00.000Z', linux), noted('2026-10-31T13:00:00.000Z', linux)])
  expect(back).toEqual([noted('2026-10-31T18:00:00.000Z', mac)])
})

test("the start note of a session another session started names that session, says its last reply each turn is the task's answer, and tells it to start no sessions or tasks, and a plain session's start carries none", async () => {
  const startedBy = async (env: Record<string, string>) => {
    const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
    const enabled = tested.fakes.settings.read
    tested.fakes.settings.read = async (args) => ({ ...(await enabled?.(args)), env })
    startsAt(tested, startedAt)
    return ((await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })) as { readonly additionalContext?: readonly string[] }).additionalContext
  }
  const task = JSON.stringify({ session: 'b0b0b0b0-0000-4000-8000-000000000000', title: 'Cart fix', openedBy: '', openedAt: startedAt, isBackground: true })

  const child = await startedBy({ CMOD_TASK: task })
  const plain = await startedBy({})

  expect(child).toEqual([cmodNote(`${testDeviceNote}\n\nSession b0b0b0b0-0000-4000-8000-000000000000 started this session as a task, and your last reply each turn goes to it as the task's answer, so end each turn with what it needs. Start no background sessions or tasks unless your task says to.`)])
  expect(plain).toEqual([cmodNote(testDeviceNote)])
})

test('a Linux computer with no machine id in /etc/machine-id or /var/lib/dbus/machine-id starts its session with no device note, one line in the debug log, and no failure', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  const devcontainer = {
    process: { run: async () => ({ exitCode: 0, stdout: 'Linux devcontainer x86_64\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }) },
    fs: { read: async (path: string) => (path === '/etc/machine-id' ? '' : Promise.reject(new Error(`ENOENT: no such file or directory, open '${path}'`))) },
  }
  await tested.start()
  tested.fakes.device.read = () => readDevice(devcontainer, store)

  const started = await tested.raise.beforeSessionStart({ source: 'startup' })
  await tested.settle()

  expect(started).toBeUndefined()
  expect(tested.shown.debug.filter((line) => line.includes('names no device'))).toEqual(["cmod: this start's note names no device, because cmod could not read this computer: neither /etc/machine-id nor /var/lib/dbus/machine-id holds a machine id."])
  expect(tested.shown.toasts.filter((toast) => toast.type === 'error')).toEqual([])
  expect(await sessionLogs(tested)).toEqual([])
})

test('a watched file that changes while cmod rules runs makes the next prompt run it again', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  let changedAt = 0
  tested.fakes.fs.stat = async () => ({ kind: 'file', size: 2, mtimeMs: changedAt, isLink: false })
  const rulesRuns = answerRules(tested, [{ linked: [], placed: [], removed: [], watched }])

  changedAt = Date.now()
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await settled()
  expect(rulesRuns.runs).toBe(1)
  await prompt(tested, 'hello')
  await settled()

  expect(rulesRuns.runs).toBe(2)
})

test('a rule taken out of a mod that stays linked is withdrawn by a note, and its other rules keep applying', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  const linked = (rules: { name: string; isGlobal: boolean; text: string }[], placed: string[]) => ({ linked: [{ mod: 'demo', folder: '/test/home/.claude/rules/demo', rules }], placed, removed: [], watched })
  const tests = { name: 'tests', isGlobal: true, text: 'Write a test before each fix.' }
  const old = { name: 'old-api', isGlobal: true, text: 'Use the old API.' }
  answerRules(tested, [linked([tests, old], ['demo']), linked([tests], [])])
  startsAt(tested, startedAt)

  const started = (await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })) as { readonly additionalContext?: readonly string[] }
  await settled()
  await changeSettings(tested)
  const noted = await prompt(tested, 'hello')
  await settled()

  expect(started.additionalContext).toEqual([cmodNote(`${testDeviceNote}\n\nThe demo mod adds these rules from now on:\n\nWrite a test before each fix.\n\nUse the old API.`)])
  expect(noted).toEqual([cmodNote('These rules of the demo mod no longer apply:\n\nUse the old API.')])
  expect(appendedNotes(tested)).toEqual([])
})

const settled = () => Bun.sleep(0)

const ready = { type: 'success', message: 'Installed', description: 'Adds the cmod program, the Sidebar pane, the History view, the Settings view, the Agent widget, the style of Prompt, the style of Paragraph, the style of Table, the style of Heading, the style of ThematicBreak, the style of HtmlBlock, the style of List, the style of BlockQuote, the style of Details, the style of Attachment, the style of CodeBlock, /mods and /history.\nInstalled the cmod program.\nBinds meta+0 to Show or hide the Sidebar.\nBinds meta+m to Show or hide Settings.\nBinds meta+h to Show or hide History.' } as const

const uninstalled = { type: 'success', message: 'four-step is uninstalled' } as const

test("a removed enabledPlugins key runs cmod teardown --events with that plugin's name, and the uninstall toast tells the user to reload", async () => {
  const { tested, teardowns } = testRemovals(['cmod', 'four-step'], { 'cmod@fixtures': true }, { 'four-step': { exitCode: 0, stdout: 'progress 1 1 Removing the alias\ndone four-step\n', stderr: '' } })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await prompt(tested, 'hello')
  await settled()
  expect(teardowns).toEqual([`${cmodProgram} teardown four-step --events`])
  expect(tested.shown.toasts).toEqual([ready, uninstalled])
  expect(tested.state.global.installedPlugins).toEqual(['cmod'])
})

test('a removal noticed at session start runs its teardown and toasts that it is uninstalled', async () => {
  const { tested, teardowns } = testRemovals(['cmod', 'four-step'], { 'cmod@fixtures': true }, { 'four-step': { exitCode: 0, stdout: 'done four-step\n', stderr: '' } })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await settled()
  expect(teardowns).toEqual([`${cmodProgram} teardown four-step --events`])
  expect(tested.shown.toasts).toEqual([ready, uninstalled])
})

test('the cmod plugin tears down only keys removed from user settings', async () => {
  const user = { 'cmod@fixtures': true, 'four-step@fixtures': true }
  const { tested, teardowns } = testRemovals(['cmod', 'four-step'], user, {}, { 'cmod@fixtures': true, 'project-mod@team': true })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await settled()
  expect(teardowns).toEqual([])
  expect(tested.state.global.installedPlugins).toEqual(['cmod', 'four-step'])
})

test('a key set to false runs nothing', async () => {
  const { tested, teardowns } = testRemovals(['cmod', 'four-step'], { 'cmod@fixtures': true, 'four-step@fixtures': false })
  await prompt(tested, 'hello')
  await settled()
  expect(teardowns).toEqual([])
  expect(tested.state.global.installedPlugins).toEqual(['cmod', 'four-step'])
})

test('a tool call reads no settings and tears nothing down', async () => {
  const { tested, teardowns } = testRemovals(['cmod', 'four-step'], { 'cmod@fixtures': true })
  await claudeCodeOf(tested).fire('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'pwd' }, tool_use_id: 'toolu_0' })
  await settled()
  const readsBefore = tested.calls.filter((call) => call.call === 'settings.read').length
  await claudeCodeOf(tested).fire('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'ls' }, tool_use_id: 'toolu_1' })
  await settled()
  expect(tested.calls.filter((call) => call.call === 'settings.read')).toHaveLength(readsBefore)
  expect(teardowns).toEqual([])
})

test('the first snapshot after install removes nothing', async () => {
  const { tested, teardowns } = testRemovals(null, { 'cmod@fixtures': true })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await settled()
  expect(teardowns).toEqual([])
  expect(tested.state.global.installedPlugins).toEqual(['cmod'])
})

test('a removed plugin that is not a cmod mod answers missing and shows nothing', async () => {
  const { tested, teardowns } = testRemovals(['cmod', 'other-plugin'], { 'cmod@fixtures': true })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await prompt(tested, 'hello')
  await settled()
  expect(teardowns).toEqual([`${cmodProgram} teardown other-plugin --events`])
  expect(tested.shown.toasts).toEqual([ready])
  expect(tested.state.global.installedPlugins).toEqual(['cmod'])
})

test('a failed removal is not retried in the next session and its toast names the fix', async () => {
  const message = 'The uninstall step of four-step exited 2: zsh: no such file: ~/.zshrc.d/four-step. Fix ~/.local/share/cmod/uninstall/four-step/uninstall.sh, then run cmod teardown four-step.'
  const failed = { 'four-step': { exitCode: 1, stdout: `log removing the alias\nfailed 2\t${message}\n`, stderr: '' } }
  const { tested } = testRemovals(['cmod', 'four-step'], { 'cmod@fixtures': true }, failed)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await prompt(tested, 'hello')
  await settled()
  expect(tested.shown.toasts).toEqual([ready, { type: 'error', message: 'Could not uninstall four-step', description: message }])

  const next = testRemovals(tested.state.global.installedPlugins, { 'cmod@fixtures': true }, failed)
  await claudeCodeOf(next.tested).fire('SessionStart', { source: 'startup' })
  await settled()
  expect(next.teardowns).toEqual([])
  expect(next.tested.shown.toasts).toEqual([ready])
})

test('a removal interrupted before its teardown answers is torn down by the next session', async () => {
  const interrupted = testRemovals(['cmod', 'four-step'], { 'cmod@fixtures': true })
  interrupted.tested.fakes.process.run = () => new Promise(() => {})
  await claudeCodeOf(interrupted.tested).fire('SessionStart', { source: 'startup' })
  await settled()
  expect(interrupted.tested.state.global.installedPlugins).toEqual(['cmod', 'four-step'])

  const next = testRemovals(interrupted.tested.state.global.installedPlugins, { 'cmod@fixtures': true }, { 'four-step': { exitCode: 0, stdout: 'done four-step\n', stderr: '' } })
  await claudeCodeOf(next.tested).fire('SessionStart', { source: 'startup' })
  await settled()
  expect(next.teardowns).toEqual([`${cmodProgram} teardown four-step --events`])
  expect(next.tested.state.global.installedPlugins).toEqual(['cmod'])
})

test('a prompt while a removal is pending starts no second teardown in the same session', async () => {
  const { tested, teardowns } = testRemovals(['cmod', 'four-step'], { 'cmod@fixtures': true })
  tested.fakes.process.run = (argv) => {
    if (argv[0] !== 'git') teardowns.push(argv.join(' '))
    return new Promise(() => {})
  }
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await prompt(tested, 'hello')
  await settled()
  expect(teardowns).toEqual([`${cmodProgram} teardown four-step --events`])
})

test('a teardown that fails before any event shows its last line of standard error', async () => {
  const { tested } = testRemovals(['cmod', 'four-step'], { 'cmod@fixtures': true }, { 'four-step': { exitCode: 1, stdout: '', stderr: 'cmod teardown: records/four-step.json is not JSON\n' } })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await prompt(tested, 'hello')
  await settled()
  expect(tested.shown.toasts).toEqual([ready, { type: 'error', message: 'Could not uninstall four-step', description: 'cmod teardown exited 1: records/four-step.json is not JSON' }])
})

const store = '/test/home/.local/share/cmod'

const bound = { global: { installedPlugins: [], boundHotkeys: allHotkeys } }

function testSettings(files: Readonly<Record<string, string>> = {}, projectRoot?: string) {
  const tested = testMod(cmodPlugin, {
    state: bound,
    ...(projectRoot === undefined ? {} : { projectRoot }),
    files: {
      [`${store}/records/demo.json`]: JSON.stringify({ name: 'demo', version: '0.2.0', root: '/plugins/demo', installedAt: '', scriptsSha256: '', uninstall: null, program: null, keys: { 'ctrl+l': 'demo--runs' } }),
      '/test/home/.claude/keybindings.json': JSON.stringify({ bindings: [{ context: 'Chat', bindings: { 'ctrl+l': 'command:demo--runs' } }] }),
      '/plugins/demo/package.json': JSON.stringify({ cmod: { permissions: { network: ['api.github.com'], model: true }, hotkeys: { runs: { title: 'Show the runs', default: 'ctrl+l' } } } }),
      '/plugins/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0', description: 'A demo mod' }),
      ...files,
    },
  })
  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'demo@demo': true } })
  const ran: string[] = []
  tested.fakes.process.run = async (argv) => {
    ran.push(argv.join(' '))
    return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
  }
  tested.fakes.config.list = async () => [{ key: 'demo.branch', label: 'Branch', kind: 'text', value: 'main', provider: { plugin: 'demo', tier: 'user' }, isLocked: false } as never]
  const called: string[] = []
  tested.fakes.cmod.call = async (input) => {
    called.push(`${input.to} ${input.method}`)
    if (input.method === 'cmod:pendingSteps') return called.includes('demo cmod:finishSteps') ? [] : ['Sign in to GitHub']
    if (input.method === 'cmod:draw') return { draw: 1, tree: { $cmodElement: 'Text', props: { children: 'last run passed' } } }
    return null
  }
  const declare = (pages: readonly unknown[]) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages } }, caller: 'demo' } as never)
  const shown = async () => (await tested.shown.pane.lines()).join('\n')
  return { tested, ran, called, declare, shown }
}

test("Settings opens a mod as one page: its version and description, its actions, then its views in Settings, Options, and Hotkeys as sections", async () => {
  const { tested, declare, shown } = testSettings()
  await tested.start()
  await declare([{ id: 'runs', title: 'Runs', place: 'settings' }])

  await tested.type('/mods demo')
  await tested.settle()
  await shown()
  await tested.settle()
  const page = await shown()

  expect(tested.shown.pane.id).toBe('sidebar')
  expect(page).toContain('0: Dashboard')
  expect(page).toContain('← All mods')
  expect(page).toContain('0.2.0 · A demo mod')
  expect(page).toContain('Turn off    Remove')
  expect(page).not.toContain('Off:')
  expect(page).toContain('last run passed')
  expect(page).toContain('Branch')
  expect(page).toContain('Show the runs')
})

test("Settings reads no mod's folders while it is hidden, however often mods tell their parts, and reads them again when the person opens it", async () => {
  const { tested, declare, shown } = testSettings()
  await tested.start()
  await tested.settle()
  const listed: string[] = []
  const { list } = tested.fakes.fs
  if (list === undefined) throw new Error('the test kit has no fs.list')
  tested.fakes.fs.list = async (path) => (listed.push(String(path)), list(path))

  for (const title of ['Runs', 'Builds', 'Logs']) await declare([{ id: title.toLowerCase(), title, place: 'settings' }])
  await tested.settle()
  const whileHidden = listed.filter((path) => path === `${store}/services/demo`).length
  await tested.type('/mods demo')
  await tested.settle()
  await shown()
  await tested.settle()

  expect(whileHidden).toBe(0)
  expect(listed.filter((path) => path === `${store}/services/demo`).length).toBeGreaterThan(0)
  expect(await shown()).toContain('Logs')
})

test('Settings draws no permission row for a mod that declares permissions', async () => {
  const { tested, shown } = testSettings()
  await tested.type('/mods demo')
  await tested.settle()

  const page = await shown()

  expect(page).toContain('Options')
  expect(page).toContain('Hotkeys')
  expect(page).not.toContain('Permissions')
  expect(page).not.toContain('api.github.com')
})

test('Settings shows no warning for a mod still installing', async () => {
  const { tested, shown } = testSettings()
  const answer = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (input) => (input.method === 'cmod:pendingSteps' ? Promise.reject(new Error("demo is installing. Try again when it's ready.")) : answer!(input))
  await tested.type('/mods demo')
  await tested.settle()

  await shown()
  await tested.settle()

  expect(tested.shown.debug.filter((line) => line.includes('demo did not answer'))).toEqual([])
})

const changelog = '# Changelog\n\n## [Unreleased]\n\n- Watches merge queues.\n\n## [0.2.0] - 2026-10-13\n\n### Added\n- CI failures on your branch.\n\n## [0.1.0] - 2026-09-30\n\n- First release.\n'

test('a hidden Settings asks no mod for its pending steps and reads no changelog when a mod declares its parts, and asks once Settings shows', async () => {
  const { tested, called, declare } = testSettings({ '/plugins/demo/CHANGELOG.md': changelog })
  const readChangelog = () => tested.calls.some((call) => call.call === 'fs.read' && call.args[0] === '/plugins/demo/CHANGELOG.md')
  await tested.start()
  await declare([{ id: 'runs', title: 'Runs', place: 'settings' }])
  await tested.settle()
  const whileHidden = [called.includes('demo cmod:pendingSteps'), readChangelog()]

  await tested.type('/mods demo')
  await tested.settle()

  expect(whileHidden).toEqual([false, false])
  expect([called.includes('demo cmod:pendingSteps'), readChangelog()]).toEqual([true, true])
})

const openChangelog = (tested: ReturnType<typeof testMod>, caller = 'demo') => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ settings: true, tab: 'changelog' }] }, caller } as never)

test("a mod's Changelog button opens Settings at its installed version, one block per version", async () => {
  const { tested, shown } = testSettings({ '/plugins/demo/CHANGELOG.md': changelog })
  await tested.start()

  await openChangelog(tested)
  await tested.settle()
  const page = await shown()

  expect(page).toContain('0.2.0 · 2026-10-13 · installed')
  expect(page).toContain('CI failures on your branch.')
  expect(page).toContain('Unreleased')
  expect(page).toContain('0.1.0 · 2026-09-30')
  expect(tested.calls.filter((call) => call.call === 'ui.scroll').map((call) => call.args[0])).toEqual([{ to: { key: 'changelog:0.2.0' }, in: 'sidebar', block: 'start' }])
})

test('Settings shows no Changelog section for a mod without CHANGELOG.md', async () => {
  const { tested, shown } = testSettings()

  await tested.type('/mods demo')
  await tested.settle()

  expect(await shown()).not.toContain('Changelog')
})

test('a checkout whose version has no changelog section yet opens the Changelog at Unreleased', async () => {
  const { tested } = testSettings({ '/plugins/demo/CHANGELOG.md': changelog.replace('## [0.2.0] - 2026-10-13', '## [0.1.5] - 2026-10-01') })
  await tested.start()

  await openChangelog(tested)
  await tested.settle()

  expect(tested.calls.filter((call) => call.call === 'ui.scroll').map((call) => call.args[0])).toEqual([{ to: { key: 'changelog:Unreleased' }, in: 'sidebar', block: 'start' }])
})

test('an option saves through cmod options set, and a combo binds through cmod hotkeys set', async () => {
  const { tested, ran } = testSettings()
  await tested.type('/mods demo')
  await tested.settle()

  await tested.shown.pane.input('option:demo.branch', 'release')
  await tested.shown.pane.input('hotkey:runs', 'ctrl+shift+r')
  await tested.settle()

  expect(ran).toEqual([`${cmodProgram} options set demo branch release`, `${cmodProgram} hotkeys set demo runs ctrl+shift+r`])
})

test('Settings lists a hotkey without a default as unbound, and a combo binds it through cmod hotkeys set', async () => {
  const { tested, ran, shown } = testSettings({ '/plugins/demo/package.json': JSON.stringify({ cmod: { hotkeys: { runs: { title: 'Show the runs', default: 'ctrl+l' }, next: { title: 'Open the next run' } } } }) })
  await tested.type('/mods demo')
  await tested.settle()

  const hotkeys = await shown()
  await tested.shown.pane.input('hotkey:next', 'ctrl+shift+n')
  await tested.settle()

  expect(hotkeys).toContain('│ Show the runs ctrl+l')
  expect(hotkeys).toMatch(/│ Open the next run +│/)
  expect(ran).toEqual([`${cmodProgram} hotkeys set demo next ctrl+shift+n`])
})

test('Settings marks a mod turned off in Claude Code, and Turn on runs cmod enable', async () => {
  const { tested, ran, shown } = testSettings()
  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'demo@demo': false } })

  await tested.type('/mods demo')
  await tested.settle()
  const lines = await shown()
  await tested.shown.pane.press('turn')
  await tested.settle()

  expect(lines).toContain('Off: Claude Code does not load it.')
  expect(lines).toContain('Turn on')
  expect(ran).toEqual([`${cmodProgram} enable demo`])
  expect((await shown()).replace(/\s+/g, ' ')).toContain('Turned demo on.')
})

test('Settings says a mod runs as a service of this computer only when cmod made one of its programs a service', async () => {
  const service = testSettings({ [`${store}/services/demo/server.json`]: JSON.stringify({ label: 'com.claudemodmanager.demo.server', unit: '/test/home/Library/LaunchAgents/com.claudemodmanager.demo.server.plist' }) })
  const plain = testSettings()

  await service.tested.type('/mods demo')
  await service.tested.settle()
  await plain.tested.type('/mods demo')
  await plain.tested.settle()

  expect((await service.shown()).replace(/\s+/g, ' ')).toContain('Runs as a service of this computer')
  expect(await plain.shown()).not.toContain('Runs as a service of this computer')
})

test('Settings shows a linked mod on while the copy cmod link turned off stays off', async () => {
  const { tested, shown } = testSettings()
  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'demo@inline': false, 'demo@Developer-linked': true } })

  await tested.type('/mods demo')
  await tested.settle()
  const lines = await shown()

  expect(lines).not.toContain('Off: Claude Code does not load it.')
})

test('Turn off runs cmod disable on a mod that is on', async () => {
  const { tested, ran } = testSettings()
  await tested.type('/mods demo')
  await tested.settle()

  await tested.shown.pane.press('turn')
  await tested.settle()

  expect(ran).toEqual([`${cmodProgram} disable demo`])
})

test('Remove asks first, and Remove again runs cmod remove', async () => {
  const { tested, ran, shown } = testSettings()
  await tested.type('/mods demo')
  await tested.settle()

  await tested.shown.pane.press('remove')
  const asked = await shown()
  await tested.shown.pane.press('keep')
  const kept = await shown()
  await tested.shown.pane.press('remove')
  await tested.shown.pane.press('remove-confirmed')
  await tested.settle()

  expect(asked.replace(/[\s│]+/g, ' ')).toContain('Remove demo? Its uninstall step runs, and Claude Code deletes it.')
  expect(kept).not.toContain('Remove demo?')
  expect(ran).toEqual([`${cmodProgram} remove demo`])
  expect((await shown()).replace(/\s+/g, ' ')).toContain('Removed demo.')
})

test('Settings shows the installer steps a mod still needs, and Finish setup runs them', async () => {
  const { tested, called, shown } = testSettings()
  await tested.type('/mods demo')
  await tested.settle()
  expect(await shown()).toContain('Needs setup: Sign in to GitHub')

  await tested.shown.pane.press('finish')
  await tested.settle()

  expect(called).toContain('demo cmod:finishSteps')
  expect(await shown()).not.toContain('Needs setup')
})

test("a mod's view opens as a Sidebar tab with its number, the × closes it, and the last close hides the Sidebar", async () => {
  const { tested, called, declare, shown } = testSettings()
  await tested.start()
  await declare([{ id: 'runs', title: 'Runs', place: 'sidebar' }])

  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ open: 'runs', params: { run: 42 } }] }, caller: 'demo' } as never)
  await tested.settle()
  await shown()
  await tested.settle()
  const page = await shown()
  await tested.shown.pane.press('close:demo/runs')
  await tested.settle()

  expect(page).toContain('1: Runs')
  expect(page).toContain('last run passed')
  expect(called).toContain('demo cmod:shown')
  expect(tested.shown.openPanes.has('sidebar')).toBe(false)
})

test("a view with an app draws in Claude Code's Sidebar as a card with its title, its fallback text, and an Open in browser button", async () => {
  const { tested, declare, shown } = testSettings({ [`${store}/web.json`]: JSON.stringify({ port: 4123 }) })
  const app = { uri: 'ui://demo/runs', fallback: 'Runs need the browser app.' }
  const answer = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (input) => (input.method === 'cmod:draw' ? { draw: 1, app } : answer?.(input))
  await tested.start()
  await declare([{ id: 'runs', title: 'Runs', place: 'sidebar', app }])

  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ open: 'runs' }] }, caller: 'demo' } as never)
  await tested.settle()
  await shown()
  await tested.settle()
  await shown()
  await tested.settle()
  const page = await shown()

  expect(page).toContain('Runs need the browser app.')
  expect(page).toContain('Open in browser')
  expect(page).not.toContain('last run passed')
})

test("a mod's page fills the Sidebar's whole width with no panel around it, where a view draws inside its mod's panel", async () => {
  const { tested, declare } = testSettings()
  const drawnAt: unknown[] = []
  const answer = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (input) => {
    if (input.method === 'cmod:draw') drawnAt.push({ id: (input.input as { page: string }).page, columns: (input.input as { columns: number }).columns })
    return answer?.(input)
  }
  await tested.start()
  await declare([{ id: 'runs', title: 'Runs', place: 'sidebar' }, { id: 'log', title: 'Log' }])
  const shownAt60 = async (id: string) => {
    await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ open: id }] }, caller: 'demo' } as never)
    await tested.settle()
    await tested.shown.pane.lines({ columns: 60 })
    await tested.settle()
    return (await tested.shown.pane.lines({ columns: 60 })).join('\n')
  }

  const view = await shownAt60('runs')
  const page = await shownAt60('log')

  expect(drawnAt).toContainEqual({ id: 'runs', columns: 54 })
  expect(drawnAt).toContainEqual({ id: 'log', columns: 60 })
  expect(view).toContain('╭─ demo')
  expect(page).toContain('2: Log')
  expect(page).toContain('last run passed')
  expect(page).not.toContain('╭─ demo')
})

test("a view keeps its last drawing while its mod draws the next one after a state change", async () => {
  const tested = testMod(cmodPlugin, {
    state: bound,
    files: {
      [`${store}/records/demo.json`]: JSON.stringify({ name: 'demo', version: '0.2.0', root: '/plugins/demo', installedAt: '', scriptsSha256: '', uninstall: null, program: null, keys: {} }),
      '/plugins/demo/package.json': JSON.stringify({ cmod: {} }),
      '/plugins/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0' }),
    },
  })
  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'demo@demo': true } })
  let draws = 0
  let finish = () => {}
  const drawing = new Promise<void>((resolve) => (finish = resolve))
  tested.fakes.cmod.call = async (input) => {
    if (input.method !== 'cmod:draw') return null
    draws += 1
    if (draws > 1) await drawing
    return { draw: draws, tree: { $cmodElement: 'Text', props: { children: `runs body ${draws}` } } }
  }
  await tested.start()
  const changed = (input: object) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input, caller: 'demo' } as never)
  await changed({ parts: { widgets: [], pages: [{ id: 'runs', title: 'Runs', place: 'sidebar' }] } })
  await changed({ requests: [{ open: 'runs' }] })
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()

  await changed({ redraw: true })
  const whileDrawing = await tested.shown.pane.lines()
  finish()
  await tested.settle()

  expect(whileDrawing.join('\n')).toContain('runs body 1')
  expect((await tested.shown.pane.lines()).join('\n')).toContain('runs body 2')
})

test("a view whose mod fails to draw it shows the mod's error in place of the drawing placeholder", async () => {
  const tested = testMod(cmodPlugin, {
    state: bound,
    files: {
      [`${store}/records/demo.json`]: JSON.stringify({ name: 'demo', version: '0.2.0', root: '/plugins/demo', installedAt: '', scriptsSha256: '', uninstall: null, program: null, keys: {} }),
      '/plugins/demo/package.json': JSON.stringify({ cmod: {} }),
      '/plugins/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0' }),
    },
  })
  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'demo@demo': true } })
  tested.fakes.cmod.call = async (input) => {
    if (input.method === 'cmod:draw') throw new Error('item 3 has no title')
    return null
  }
  await tested.start()
  const changed = (input: object) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input, caller: 'demo' } as never)
  await changed({ parts: { widgets: [], pages: [{ id: 'items', title: 'Items', place: 'sidebar' }] } })
  await changed({ requests: [{ open: 'items' }] })
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()

  const lines = (await tested.shown.pane.lines()).join('\n')

  expect(lines).toContain('The items view of demo could not draw: item 3 has no title')
  expect(lines).not.toContain('Drawing')
})

test('a press on a Sidebar button from an older drawing tells the person nothing ran, and the view draws again', async () => {
  const tested = testMod(cmodPlugin, {
    state: bound,
    files: {
      [`${store}/records/demo.json`]: JSON.stringify({ name: 'demo', version: '0.2.0', root: '/plugins/demo', installedAt: '', scriptsSha256: '', uninstall: null, program: null, keys: {} }),
      '/plugins/demo/package.json': JSON.stringify({ cmod: {} }),
      '/plugins/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0' }),
    },
  })
  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'demo@demo': true } })
  let draws = 0
  tested.fakes.cmod.call = async (input) => {
    if (input.method === 'cmod:press') throw new Error('demo: that button drew before the last redraw. Press the one it shows now.')
    if (input.method !== 'cmod:draw') return null
    draws += 1
    return { draw: draws, tree: { $cmodElement: 'Button', props: { key: 'approve', label: 'Approve', onPress: { $cmodHandler: 0 } } } }
  }
  await tested.start()
  const changed = (input: object) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input, caller: 'demo' } as never)
  await changed({ parts: { widgets: [], pages: [{ id: 'items', title: 'Items', place: 'sidebar' }] } })
  await changed({ requests: [{ open: 'items' }] })
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()
  const drawnBefore = draws

  await tested.shown.pane.press('Approve')
  await tested.shown.pane.lines()
  await tested.settle()

  expect(tested.shown.toasts).toContainEqual({ type: 'warning', message: 'The demo button was from an older drawing, so nothing ran', description: 'Press the button it shows now.' })
  expect(draws).toBe(drawnBefore + 1)
})

test('a view opened with params draws, because the cmod plugin sends a plain copy of them across plugins', async () => {
  const tested = testMod(cmodPlugin, {
    state: bound,
    files: {
      [`${store}/records/demo.json`]: JSON.stringify({ name: 'demo', version: '0.2.0', root: '/plugins/demo', installedAt: '', scriptsSha256: '', uninstall: null, program: null, keys: {} }),
      '/plugins/demo/package.json': JSON.stringify({ cmod: {} }),
      '/plugins/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0' }),
    },
  })
  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'demo@demo': true } })
  const drawnWith: unknown[] = []
  tested.fakes.cmod.call = async (input) => {
    if (input.method !== 'cmod:draw') return null
    drawnWith.push((input.input as { params: unknown }).params)
    return { draw: 1, tree: { $cmodElement: 'Text', props: { children: 'src/a.ts' } } }
  }
  await tested.start()
  const changed = (input: object) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input, caller: 'demo' } as never)
  await changed({ parts: { widgets: [], pages: [{ id: 'file', title: 'File', place: 'sidebar' }] } })
  await changed({ requests: [{ open: 'file', params: { project: '/work/app', path: 'src/a.ts' } }] })
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()

  expect((await tested.shown.pane.lines()).join('\n')).toContain('src/a.ts')
  expect(drawnWith).toContainEqual({ project: '/work/app', path: 'src/a.ts' })
})

test('a view keeps its last drawing, and so its place, when its mod fails to draw it during a reload', async () => {
  const tested = testMod(cmodPlugin, {
    state: bound,
    files: {
      [`${store}/records/demo.json`]: JSON.stringify({ name: 'demo', version: '0.2.0', root: '/plugins/demo', installedAt: '', scriptsSha256: '', uninstall: null, program: null, keys: {} }),
      '/plugins/demo/package.json': JSON.stringify({ cmod: {} }),
      '/plugins/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0' }),
    },
  })
  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'demo@demo': true } })
  let isReloading = false
  tested.fakes.cmod.call = async (input) => {
    if (input.method !== 'cmod:draw') return null
    if (isReloading) throw new Error('demo is not installed. Install it in Plugins.')
    return { draw: 1, tree: { $cmodElement: 'Text', props: { children: 'item 7 of 9' } } }
  }
  await tested.start()
  const changed = (input: object) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input, caller: 'demo' } as never)
  await changed({ parts: { widgets: [], pages: [{ id: 'items', title: 'Items', place: 'sidebar' }] } })
  await changed({ requests: [{ open: 'items' }] })
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()

  isReloading = true
  await changed({ redraw: true })
  await tested.shown.pane.lines()
  await tested.settle()

  expect((await tested.shown.pane.lines()).join('\n')).toContain('item 7 of 9')
})

test('a request of a kind this cmod does not know, from a mod on a newer @cmodjs/core, opens nothing', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  await tested.start()
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ pin: 'runs' }] }, caller: 'demo' } as never)
  await tested.settle()

  expect(tested.shown.debug.join('\n')).toContain('demo sent a request this cmod does not know, so it skips it: {"pin":"runs"}')
  expect(tested.state.session.shown).not.toBe('settings')
})

test("a mod's focus request moves the Sidebar's keyboard to the field its view drew, under the view's prefix", async () => {
  const { tested, declare } = testSettings()
  tested.fakes.cmod.call = async (input) => (input.method === 'cmod:draw' ? { draw: 1, tree: { $cmodElement: 'Input', props: { key: 'answer', onSubmit: { $cmodHandler: 0 } } } } : null)
  await tested.start()
  await declare([{ id: 'question', title: 'Question', place: 'sidebar' }])
  const changed = (input: object) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input, caller: 'demo' } as never)
  await changed({ requests: [{ open: 'question', focus: true }] })
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()

  await changed({ requests: [{ focus: 'question', key: 'answer' }] })
  await tested.settle()

  expect(tested.calls.filter((call) => call.call === 'ui.focus').map((call) => call.args[0])).toEqual([{ requestId: 'sidebar', key: 'demo/question:answer' }])
  expect(await tested.shown.pane.focusedKey()).toBe('demo/question:answer')
})

test("a mod's view in Settings opens inside Settings, not as a Sidebar tab, and the mod hears it shown", async () => {
  const { tested, declare, shown } = testSettings()
  const told: unknown[] = []
  const answer = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (input) => {
    if (input.method === 'cmod:shown') told.push(input.input)
    return answer?.(input)
  }
  await tested.start()
  await declare([{ id: 'runs', title: 'Runs', place: 'settings' }])

  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ open: 'runs' }] }, caller: 'demo' } as never)
  await tested.settle()
  await shown()
  await tested.settle()
  const page = await shown()

  expect(page).not.toContain('1: Runs')
  expect(page).toContain('Turn off    Remove')
  expect(page).toContain('last run passed')
  expect(told).toContainEqual({ open: [], shown: 'runs', isFocused: true, inApps: [] })
})

test("picking another mod in Settings draws that mod's view without the last mod's params, and tells it the view it shows", async () => {
  const record = (name: string) => JSON.stringify({ name, version: '0.2.0', root: `/plugins/${name}`, installedAt: '', scriptsSha256: '', uninstall: null, program: null, keys: {} })
  const tested = testMod(cmodPlugin, {
    state: { global: { installedPlugins: [], boundHotkeys: allHotkeys } },
    files: {
      [`${store}/records/demo.json`]: record('demo'),
      [`${store}/records/other.json`]: record('other'),
      '/plugins/demo/package.json': JSON.stringify({ cmod: {} }),
      '/plugins/demo/.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '0.2.0' }),
      '/plugins/other/package.json': JSON.stringify({ cmod: {} }),
      '/plugins/other/.claude-plugin/plugin.json': JSON.stringify({ name: 'other', version: '0.2.0' }),
    },
  })
  tested.fakes.settings.read = async () => ({ enabledPlugins: {} })
  tested.fakes.config.list = async () => []
  const draws: unknown[] = []
  const told: unknown[] = []
  tested.fakes.cmod.call = async (input) => {
    if (input.method === 'cmod:draw') {
      draws.push({ to: input.to, ...(input.input as object) })
      return { draw: draws.length, tree: { $cmodElement: 'Text', props: { children: `${input.to} body` } } }
    }
    if (input.method === 'cmod:shown') told.push({ to: input.to, ...(input.input as object) })
    return null
  }
  await tested.start()
  const fire = (caller: string, input: object) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input, caller } as never)
  await fire('demo', { parts: { widgets: [], pages: [{ id: 'runs', title: 'Runs', place: 'settings' }] } })
  await fire('other', { parts: { widgets: [], pages: [{ id: 'queue', title: 'Queue', place: 'settings' }] } })
  await fire('demo', { requests: [{ open: 'runs', params: { run: 7 } }] })
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()
  draws.length = 0
  told.length = 0

  await tested.shown.pane.press('back')
  await tested.shown.pane.press('mod:other')
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()

  expect(draws).toContainEqual(expect.objectContaining({ to: 'other', page: 'queue', params: null }))
  expect(told).toContainEqual(expect.objectContaining({ to: 'other', shown: 'queue' }))
  expect(told).not.toContainEqual(expect.objectContaining({ to: 'other', shown: 'runs' }))
})

test("a mod's view in Settings draws with the params it opened with, and closing it leaves the view", async () => {
  const { tested, declare, called } = testSettings()
  const draws: unknown[] = []
  const answer = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (input) => {
    if (input.method === 'cmod:draw') draws.push(input.input)
    return answer?.(input)
  }
  await tested.start()
  await declare([{ id: 'runs', title: 'Runs', place: 'settings' }])
  const request = (requests: readonly object[]) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests }, caller: 'demo' } as never)

  await request([{ open: 'runs', params: { run: 7 } }])
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()
  await request([{ close: 'runs' }])
  await tested.settle()

  expect(draws).toContainEqual(expect.objectContaining({ page: 'runs', params: { run: 7 } }))
  expect(tested.state.session.viewParams).toBeNull()
  expect(called).toContain('demo cmod:shown')
})

test('a start whose hotkey bind fails tries again at the next start', async () => {
  const tested = testMod(cmodPlugin, { state: { global: { installedPlugins: [] } } })
  tested.fakes.process.run = async (argv) => ({ exitCode: argv[1] === 'hotkeys' ? 2 : 0, stdout: '', stderr: 'cmod: unknown command hotkeys', isStdoutTruncated: false, isStderrTruncated: false })

  await tested.start()

  await tested.settle()

  expect(tested.state.global.boundHotkeys).toEqual([])
  expect(tested.shown.toasts.map(({ message }) => message)).toContain('Could not bind meta+0 to Show or hide the Sidebar')
  expect(await ownLog(tested)).toContain('Could not bind meta+0 to Show or hide the Sidebar')
})

async function sessionLogs(tested: ReturnType<typeof testMod>): Promise<string[]> {
  const files = (await tested.fakes.fs.list?.(`${store}/data/cmod/log`).catch(ifMissing([]))) ?? []
  return files.map((file) => file.name).filter((name) => name.startsWith('test-session-'))
}

async function ownLogText(tested: ReturnType<typeof testMod>): Promise<string | undefined> {
  const [name] = await sessionLogs(tested)
  return name === undefined ? undefined : tested.fakes.fs.read?.(`${store}/data/cmod/log/${name}`)
}

async function ownLog(tested: ReturnType<typeof testMod>): Promise<string[]> {
  const logged = JSON.parse((await ownLogText(tested)) ?? '[]') as { readonly message: string; readonly level: string }[]
  return logged.filter(({ level }) => level === 'error').map(({ message }) => message)
}

test('on its first start cmod binds its own hotkeys by its plugin folder, meta+0 for the Sidebar, meta+m for Settings, and meta+h for History, and never again', async () => {
  const tested = testMod(cmodPlugin, { state: { global: { installedPlugins: [] } } })
  const ran: string[] = []
  tested.fakes.process.run = async (argv) => (ran.push(argv.join(' ')), { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

  await tested.start()

  expect(ran).toEqual([`${cmodProgram} hotkeys set /test/plugins/cmod sidebar meta+0`, `${cmodProgram} hotkeys set /test/plugins/cmod settings meta+m`, `${cmodProgram} hotkeys set /test/plugins/cmod history meta+h`])
  expect(tested.state.global.boundHotkeys).toEqual(['sidebar', 'settings', 'history'])
  expect(tested.shown.commands).toEqual(expect.arrayContaining(['cmod--sidebar', 'cmod--settings', 'cmod--history', 'mods', 'history']))
})

test("no command the cmod plugin registers shares its name with one of the cmod plugin's Skills, because Claude Code refuses that command at every session start", async () => {
  const skills = `${(import.meta as ImportMeta & { readonly dir: string }).dir}/../skills/`
  const named = await Promise.all([...new Bun.Glob('*/SKILL.md').scanSync({ cwd: skills })].map(async (path) => /^name: (\S+)$/m.exec(await Bun.file(`${skills}${path}`).text())?.[1]))
  const tested = testMod(cmodPlugin, { state: { global: { installedPlugins: [], boundHotkeys: allHotkeys } } })

  await tested.start()

  expect(named).toEqual(expect.arrayContaining(['sessions', 'build-mod']))
  expect(tested.shown.commands.filter((command) => named.includes(command))).toEqual([])
})

test('a cmod that bound its first hotkeys binds a hotkey a newer cmod adds, and leaves the ones it bound before', async () => {
  const tested = testMod(cmodPlugin, { state: { global: { installedPlugins: [], boundHotkeys: ['sidebar', 'settings'] } } })
  const ran: string[] = []
  tested.fakes.process.run = async (argv) => (ran.push(argv.join(' ')), { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

  await tested.start()

  expect(ran).toEqual([`${cmodProgram} hotkeys set /test/plugins/cmod history meta+h`])
  expect(tested.state.global.boundHotkeys).toEqual(['sidebar', 'settings', 'history'])
})

test('the Sidebar hotkey shows the Dashboard, and the Settings hotkey switches to Settings, then hides it', async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: { '/test/plugins/cmod/package.json': JSON.stringify({ cmod: { hotkeys: cmodPlugin.hotkeys } }) } })

  await tested.hotkey('sidebar')
  const dashboard = (await tested.shown.pane.lines()).join('\n')
  await tested.hotkey('settings')
  await tested.shown.pane.lines()
  await tested.settle()
  const settings = (await tested.shown.pane.lines()).join('\n')
  await tested.hotkey('settings')

  expect(dashboard).toContain('Nothing is on the Dashboard yet.')
  expect(settings.split('\n')).toContain('  cmod')
  expect(tested.shown.openPanes.has('sidebar')).toBe(false)
})

test("a computer view of a program shows as a Sidebar tab under This computer, draws in the Sidebar, and its Button reaches the program's press", async () => {
  const pressed: unknown[] = []
  const tested = testMod(cmodPlugin, {
    state: bound,
    files: { '/test/plugins/cmod/package.json': JSON.stringify({ cmod: { hotkeys: cmodPlugin.hotkeys } }) },
    providers: [
      {
        name: 'cmod/ComputerViews',
        mod: 'proofviews',
        program: 'views',
        methods: {
          views: () => [{ mod: 'proofviews', id: 'counter', title: 'Counter' }],
          draw: (id, at) => ({ $cmodElement: 'Box', props: { children: [{ $cmodElement: 'Text', props: { children: `${id} at ${at.surface}` } }, { $cmodElement: 'Button', props: { key: 'bump', label: 'Bump', onPress: { $cmodHandler: 7 } } }] } }),
          press: (handler, input) => void pressed.push([handler, input.surface]),
        },
      },
    ],
  })

  await tested.hotkey('sidebar')
  await tested.settle()
  const tabs = (await tested.shown.pane.lines()).join('\n')
  await tested.shown.pane.press('tab:computer:proofviews/counter')
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()
  const drawn = (await tested.shown.pane.lines()).join('\n')
  await tested.shown.pane.press('computer:proofviews/counter:bump')
  await tested.settle()

  expect(tabs).toContain('Counter')
  expect(drawn).toContain('╭─ This computer')
  expect(drawn).toContain('counter at terminal')
  expect(pressed).toEqual([[7, 'terminal']])
})

test('a Sidebar with no computer views shows no tab for one', async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: { '/test/plugins/cmod/package.json': JSON.stringify({ cmod: { hotkeys: cmodPlugin.hotkeys } }) } })

  await tested.hotkey('sidebar')
  await tested.settle()
  const lines = (await tested.shown.pane.lines()).join('\n')

  expect(lines).not.toContain('Counter')
  expect(lines).toContain('Nothing is on the Dashboard yet.')
})

test('after the person hides the Sidebar with Escape, one press of the Sidebar hotkey shows it again', async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: { '/test/plugins/cmod/package.json': JSON.stringify({ cmod: { hotkeys: cmodPlugin.hotkeys } }) } })
  await tested.hotkey('sidebar')
  await tested.fire('ui.close', { id: 'sidebar', origin: { kind: 'person' } } as never)
  await tested.settle()

  await tested.hotkey('sidebar')

  expect(tested.shown.openPanes.has('sidebar')).toBe(true)
  expect((await tested.shown.pane.lines()).join('\n')).toContain('Nothing is on the Dashboard yet.')
})

const indexedConversation = (() => {
  const device = { id: 'a'.repeat(32), name: 'test-computer', os: 'darwin', arch: 'arm64' }
  const at = (minute: number, second = 0) => new Date(2026, 10, 17, 10, minute, second).toISOString()
  const first = { id: 'p1', type: Prompt, at: at(0), context: 1, turn: 'p1', text: 'set up the auth tests', from: { type: 'person' } }
  const second = { id: 'p2', type: Prompt, at: at(5), context: 1, turn: 'p2', text: 'fix the login bug', from: { type: 'person' } }
  const inSecond = (id: string, second: number, message: object) => ({ id, at: at(5, second), context: 1, turn: 'p2', ...message })
  const main = [
    first,
    { id: 'r1', type: Reply, at: at(0, 30), context: 1, turn: 'p1', text: 'Set up.' },
    second,
    inSecond('c1', 1, { type: ToolCall, callId: 'call-read', name: 'Read', input: { file_path: 'src/auth.ts' } }),
    inSecond('c1r', 2, { type: ToolResult, callId: 'call-read', name: 'Read', input: { file_path: 'src/auth.ts' }, output: 'export function login() {}', isError: false }),
    inSecond('c2', 3, { type: ToolCall, callId: 'call-bash', name: 'Bash', input: { command: 'bun test' } }),
    inSecond('c2r', 4, { type: ToolResult, callId: 'call-bash', name: 'Bash', input: { command: 'bun test' }, output: '1 fail', isError: true }),
    inSecond('c3', 5, { type: ToolCall, callId: 'call-agent', name: 'Agent', input: { description: 'Find the callers' } }),
    inSecond('r2', 9, { type: Reply, text: 'Fixed the expired token check in auth.ts.' }),
  ]
  const inTask = [
    { id: 'a-p', type: Prompt, at: at(5, 6), context: 1, turn: 'a-p', task: 'a1', text: 'Find every caller of refreshToken.', from: { type: 'engine' } },
    { id: 'a-c', type: ToolCall, at: at(5, 7), context: 1, turn: 'a-p', task: 'a1', callId: 'call-grep', name: 'Grep', input: { pattern: 'refreshToken' } },
  ]
  return {
    turns: [
      { prompt: first, context: 1, openedAt: first.at, closedAt: at(0, 30), answer: 'Set up.', device },
      { prompt: second, context: 1, openedAt: second.at, device },
    ],
    messages: { main, a1: inTask } as Readonly<Record<string, readonly object[]>>,
    tasks: [{ id: 'a1', title: 'find every caller of refreshToken', agentType: 'Explore', openedBy: 'call-agent', openedAt: at(5, 6) }],
  }
})()

function answerIndex(tested: ReturnType<typeof testMod>, asked: Readonly<Record<string, unknown>>[] = []) {
  tested.fakes.serve.read = (_session, part, options) => {
    const task = typeof options['task'] === 'string' ? options['task'] : undefined
    if (part === 'turns') return task === undefined ? indexedConversation.turns : []
    if (part === 'messages') {
      asked.push(options)
      const list = (indexedConversation.messages[task ?? 'main'] ?? []).filter((message) => options['turn'] === undefined || (message as { turn?: string }).turn === options['turn'])
      const after = list.findIndex((message) => (message as { id?: string }).id === options['after'])
      return options['after'] === undefined ? list : after < 0 ? [] : list.slice(after + 1)
    }
    if (part === 'tasks') return task === undefined ? indexedConversation.tasks : []
    if (part === 'goal') return { text: '' }
    return part === 'state' ? null : []
  }
}

async function conversationWithTask(tested: ReturnType<typeof testMod>) {
  answerIndex(tested)
  await tested.start()
  return { read: { id: 'c1' } }
}

async function historyLines(tested: ReturnType<typeof testMod>): Promise<string> {
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()
  return (await tested.shown.pane.lines()).join('\n')
}

test('/history opens History as a tab of the Sidebar: the newest prompt first with its time, each closed to one line, and opening one shows what Claude did, with a subagent under the call that started it', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  await conversationWithTask(tested)

  await tested.type('/history')
  const closed = await historyLines(tested)
  await tested.shown.pane.press('history:p2:toggle')
  await historyLines(tested)
  await tested.shown.pane.press('history:c3:toggle')
  const opened = await historyLines(tested)

  const rows = closed.split('\n')
  expect(closed).toContain('1: History  ×')
  expect(rows.findIndex((row) => /▸ fix the login bug +10:05 Working/.test(row))).toBeLessThan(rows.findIndex((row) => /▸ set up the auth tests +10:00/.test(row)))
  expect(closed).not.toContain('Read src/auth.ts')
  expect(closed).not.toContain('tools')
  expect(opened).toContain('Read src/auth.ts')
  expect(opened).toContain('● Bash bun test')
  expect(opened).toMatch(/▸ Explore find every caller of refreshToken +Working/)
  expect(opened).toContain('Claude Fixed the expired token check in auth.ts.')
  expect(opened).not.toContain('Set up.')
})

test('History shows a prompt the person sends while it is open, above the ones before it', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  await conversationWithTask(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tested.type('/history')
  await historyLines(tested)

  await prompt(tested, 'add a regression test')
  await Bun.sleep(1100)
  const shown = await historyLines(tested)

  const rows = shown.split('\n')
  expect(rows.findIndex((row) => row.includes('add a regression test'))).toBeLessThan(rows.findIndex((row) => row.includes('fix the login bug')))
  expect(rows.findIndex((row) => row.includes('add a regression test'))).toBeGreaterThan(-1)
})

test('History reads only the messages after the last one it holds when the conversation changes, so a long conversation is read once', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const asked: Readonly<Record<string, unknown>>[] = []
  answerIndex(tested, asked)
  await tested.start()
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tested.type('/history')
  await historyLines(tested)
  await tested.shown.pane.press('history:p2:toggle')
  const before = await historyLines(tested)

  await prompt(tested, 'add a regression test')
  await Bun.sleep(1100)
  const after = await historyLines(tested)

  const last = indexedConversation.messages['main']?.at(-1) as { readonly id: string }
  const main = asked.filter((options) => options['task'] === undefined)
  expect(main.slice(0, 1).map((options) => options['after'])).toEqual([undefined])
  expect(main.slice(1).map((options) => options['after'])).toEqual(main.slice(1).map(() => last.id))
  expect(main.length).toBeGreaterThan(1)
  expect(after).toContain('add a regression test')
  expect(before.split('Read src/auth.ts').length).toBe(2)
  expect(after.split('Read src/auth.ts').length).toBe(2)
})

test('a History whose read failed shows the conversation once Try again reads it', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  await conversationWithTask(tested)
  tested.fakes.serve.read = () => {
    throw new Error('the index is busy')
  }
  await tested.type('/history')
  const failed = await historyLines(tested)
  answerIndex(tested)

  await tested.shown.pane.press('history:retry')

  expect(failed).toContain('The conversation did not load')
  expect(await historyLines(tested)).toContain('fix the login bug')
})

test('pressing a row of History scrolls the conversation to that message', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const scrolled: unknown[] = []
  tested.fakes.ui.scroll = async (request) => (scrolled.push(request), {})
  const { read } = await conversationWithTask(tested)
  await tested.type('/history')
  await historyLines(tested)
  await tested.shown.pane.press('history:p2:toggle')
  await historyLines(tested)

  await tested.shown.pane.press(`history:${read.id}`)

  expect(scrolled).toEqual([{ to: { requestId: read.id }, block: 'start' }])
})

test('Find keeps the prompts that hold a match, and opens them down to the rows that match', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  await conversationWithTask(tested)
  await tested.type('/history')
  await historyLines(tested)

  await tested.shown.pane.input('history:find', 'refreshtoken')
  const found = await historyLines(tested)
  await tested.shown.pane.input('history:find', 'nothing like this')
  const none = await historyLines(tested)

  expect(found).toContain('fix the login bug')
  expect(found).toContain('Explore find every caller of refreshToken')
  expect(found).toContain('Grep refreshToken')
  expect(found).not.toContain('set up the auth tests')
  expect(found).not.toContain('Read src/auth.ts')
  expect(none).toContain('No prompt matches.')
})

test('History shows the newest 50 prompts, and Show earlier adds the ones before them', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const at = (minute: number) => new Date(2026, 10, 17, 10, minute).toISOString()
  const prompts = Array.from({ length: 55 }, (_, index) => ({ id: `p${index}`, type: Prompt, at: at(index), context: 1, turn: `p${index}`, text: `prompt number ${index}`, from: { type: 'person' } }))
  tested.fakes.serve.read = (_session, part, options) => {
    if (part === 'turns') return options['task'] === undefined ? prompts.map((each) => ({ prompt: each, context: 1, openedAt: each.at, closedAt: each.at, answer: '' })) : []
    if (part === 'messages') return options['task'] === undefined && options['after'] === undefined ? prompts : []
    if (part === 'goal') return { text: '' }
    return part === 'state' ? null : []
  }
  await tested.start()
  await tested.type('/history')
  const first = await historyLines(tested)

  await tested.shown.pane.press('history:earlier')
  const all = await historyLines(tested)

  expect(first).toMatch(/prompt number 54 +10:54/)
  expect(first).toMatch(/prompt number 5 +10:05/)
  expect(first).not.toMatch(/prompt number 4 +10:04/)
  expect(first).toContain('Show 5 earlier')
  expect(all).toMatch(/prompt number 0 +10:00/)
  expect(all).not.toContain('earlier')
})

test('the History hotkey opens History, and pressed again while it shows, closes its tab', async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: { '/test/plugins/cmod/package.json': JSON.stringify({ cmod: { hotkeys: cmodPlugin.hotkeys } }) } })
  await conversationWithTask(tested)

  await tested.hotkey('history')
  const opened = await historyLines(tested)
  await tested.hotkey('history')
  await tested.settle()

  expect(opened).toContain('1: History  ×')
  expect(opened).toContain('fix the login bug')
  expect(tested.state.session.tabs).toEqual([])
  expect(tested.shown.openPanes.has('sidebar')).toBe(false)
})

test("an empty Dashboard says what goes there, and Arrange widgets opens cmod's Widgets in Settings", async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  await tested.hotkey('sidebar')
  const empty = await tested.shown.pane.lines()
  await tested.shown.pane.press('arrange-widgets')
  await tested.settle()
  await tested.shown.pane.lines()
  await tested.settle()

  expect(empty).toEqual([
    '▄'.repeat(80),
    ` 0: Dashboard${' '.repeat(55)}9: Settings`,
    '▀'.repeat(80),
    '',
    ` ╭─ Widgets ${'─'.repeat(66)}╮`,
    ` │ Nothing is on the Dashboard yet.${' '.repeat(43)}│`,
    ` │ Place the widgets your mods add here, in Settings.${' '.repeat(25)}│`,
    ` │${' '.repeat(76)}│`,
    ` │  Arrange widgets${' '.repeat(59)}│`,
    ` ╰${'─'.repeat(76)}╯`,
    '',
    ' ↑↓ scroll  tab move  esc hide  open in browser',
  ])
  expect(tested.state.session.shown).toBe('settings')
  expect(tested.state.session.selected).toBe('cmod')
  expect((await tested.shown.pane.lines()).join('\n')).toContain('Above the prompt')
})

test("a mod's install view is a Sidebar tab named for the mod, drawn by the mod, and its × closes it", async () => {
  const { tested, called, shown } = testSettings()
  await tested.start()

  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ open: 'cmod:install', focus: true }] }, caller: 'demo' } as never)
  await tested.settle()
  await shown()
  await tested.settle()
  const lines = await tested.shown.pane.lines()
  await tested.shown.pane.press('close:demo/cmod:install')
  await tested.settle()

  expect(lines).toEqual(['▄'.repeat(80), ` 0: Dashboard  1: Install demo  ×${' '.repeat(35)}9: Settings`, '▀'.repeat(80), '', ` ╭─ demo ${'─'.repeat(69)}╮`, ` │ last run passed${' '.repeat(60)}│`, ` ╰${'─'.repeat(76)}╯`, '', ' ↑↓ scroll  tab move  esc hide  open in browser'])
  expect(called).toContain('demo cmod:draw')
  expect(tested.shown.openPanes.has('sidebar')).toBe(false)
})

test('two mods that install at once each get an install tab, and the later one shows', async () => {
  const { tested, shown } = testSettings()
  await tested.start()
  const install = (caller: string) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ open: 'cmod:install', focus: true }] }, caller } as never)

  await install('demo')
  await install('other')
  await tested.settle()
  await shown()
  await tested.settle()

  expect((await tested.shown.pane.lines())[1]).toBe(` 0: Dashboard  1: Install demo  ×   2: Install other  ×${' '.repeat(13)}9: Settings`)
  expect(tested.state.session.shown).toBe('other/cmod:install')
})

test('Finish setup in Settings opens the install view the mod answers with', async () => {
  const { tested, shown } = testSettings()
  const answer = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (input) => (input.method === 'cmod:finishSteps' ? { requests: [{ open: 'cmod:install', focus: true }] } : answer?.(input))
  await tested.type('/mods demo')
  await tested.settle()

  await tested.shown.pane.press('finish')
  await tested.settle()
  await shown()
  await tested.settle()

  expect(tested.state.session.shown).toBe('demo/cmod:install')
  expect(await shown()).toContain('1: Install demo')
})

test('Settings lists the mods, marking only one that needs the person, and a press opens that mod as its own page, which All mods leaves', async () => {
  const { tested, shown } = testSettings()
  await tested.type('/mods')
  await tested.settle()
  await shown()
  await tested.settle()
  const list = await tested.shown.pane.lines()

  await tested.shown.pane.press('mod:demo')
  const page = await shown()
  await tested.shown.pane.press('back')
  const back = await shown()

  expect(list).toEqual(['▄'.repeat(80), ` 0: Dashboard${' '.repeat(55)}9: Settings`, '▀'.repeat(80), '', '  cmod', '  ● demo 0.2.0', '', ' ↑↓ scroll  tab move  esc hide  open in browser'])
  expect(page).toContain('0.2.0 · A demo mod')
  expect(page).toContain('Needs setup: Sign in to GitHub')
  expect(back).toContain('  ● demo 0.2.0')
  expect(back).not.toContain('A demo mod')
})

test('Settings lists a loaded mod that told its parts and has no install record', async () => {
  const { tested, shown } = testSettings()
  await tested.start()
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] } }, caller: 'notes' } as never)

  await tested.type('/mods')
  await tested.settle()
  await shown()
  await tested.settle()

  expect((await shown()).split('\n')).toContain('  ● notes')
})

test("/mods draws every mod on its first frame with no loading line, and a mod's pending steps fill its row once its answer lands", async () => {
  const { tested, shown } = testSettings()
  await tested.start()
  await tested.settle()

  await tested.type('/mods')
  const first = await shown()
  await tested.settle()

  expect(first).not.toContain('Reading your mods')
  expect(first).toContain('  demo 0.2.0')
  expect(await shown()).toContain('  ● demo 0.2.0')
})

test('every Sidebar tab keeps its width whether it shows or not, so switching tabs moves no other tab', async () => {
  const { tested, declare } = testSettings()
  await tested.start()
  await declare([{ id: 'runs', title: 'Runs', place: 'sidebar' }])
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ open: 'runs' }] }, caller: 'demo' } as never)
  await tested.settle()

  const pageShown = (await tested.shown.pane.lines())[1]
  await tested.shown.pane.press('tab:dashboard')
  const dashboardShown = (await tested.shown.pane.lines())[1]

  expect(pageShown).toBe(` 0: Dashboard  1: Runs  ×${' '.repeat(43)}9: Settings`)
  expect(dashboardShown).toBe(pageShown)
})

test("a view tab's × draws as a reversed block, its tab's text color filled behind a glyph in its tab's background, on the shown tab and on every other one", async () => {
  const { tested, declare } = testSettings()
  await tested.start()
  await declare([
    { id: 'runs', title: 'Runs', place: 'sidebar' },
    { id: 'logs', title: 'Logs', place: 'sidebar' },
  ])
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ open: 'runs' }, { open: 'logs' }] }, caller: 'demo' } as never)
  await tested.settle()

  const buttons = spyOn(elements, 'Button')
  const tabBar = (await tested.shown.pane.lines())[1]
  const closes = new Map(buttons.mock.calls.map(([props]) => [props.key, props.children]))
  buttons.mockRestore()

  expect(tabBar).toBe(` 0: Dashboard  1: Runs  ×   2: Logs  ×${' '.repeat(30)}9: Settings`)
  expect(closes.get('close:demo/runs')).toEqual(elements.Text({ color: 'userMessageBackground', backgroundColor: 'inactive', children: ' × ' }))
  expect(closes.get('close:demo/logs')).toEqual(elements.Text({ color: 'claude', backgroundColor: 'inverseText', children: ' × ' }))
})

test('the key bar of a Sidebar without the focus says a click focuses it, and names no chord', async () => {
  const { tested, declare } = testSettings()
  await tested.start()
  await declare([{ id: 'runs', title: 'Runs', place: 'sidebar' }])
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { requests: [{ open: 'runs' }] }, caller: 'demo' } as never)
  await tested.settle()

  expect((await tested.shown.pane.lines()).at(-1)).toBe(' click focus  open in browser')
})

async function unansweredCall(): Promise<Cmod['call']> {
  const hooks = new Map<string, (...args: unknown[]) => Promise<unknown>>()
  const on = (event: string, hook: (...args: unknown[]) => Promise<unknown>) => {
    hooks.set(event, hook)
    return { catch: () => undefined }
  }
  register(on, {})
  const built = (await hooks.get('engine.create')?.({}, { plugins: ['cmod'] }, async () => ({}))) as { cmod: Cmod }
  return built.cmod.call
}

test('cmod.call rejects a call to a mod this Claude Code did not load with the install command, because Claude Code resolves the caller with whatever it returns', async () => {
  await startedWith({ 'other@market': '1.0.0' })
  const call = await unansweredCall()

  await expect(call({ to: 'demo', method: 'signatures', input: { path: 'src/a.ts' } })).rejects.toThrow('demo is not installed. Install it in Plugins.')
})

test('cmod.call never calls a loaded mod not installed while the cmod plugin still reads which plugins this Claude Code loaded, because that answer makes cmod forget what the mod listens to', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true, 'demo@market': true })
  await tested.fakes.fs.write?.(installedPlugins, installedJson({ 'demo@market': '1.0.0' }))
  const read = tested.fakes.fs.read
  let finishRead = () => {}
  const slowDisk = new Promise<void>((resolve) => (finishRead = resolve))
  tested.fakes.fs.read = async (path) => {
    if (path.endsWith('demo@market/.claude-plugin/plugin.json')) await slowDisk
    return read?.(path) ?? ''
  }
  await tested.start()
  const call = await unansweredCall()

  const refusal = call({ to: 'demo', method: 'signatures', input: {} }).catch((error: unknown) => error)
  finishRead()

  expect(String(await refusal)).toBe('Error: demo did not answer in time, so Claude Code went on without it.')
  await tested.settle()
})

test('cmod.call rejects a call to a loaded mod whose hook gave no answer with that reason, and no install command', async () => {
  await startedWith({ 'demo@market': '1.0.0' })
  const call = await unansweredCall()

  await expect(call({ to: 'demo', method: 'signatures', input: { path: 'src/a.ts' } })).rejects.toThrow(/^demo did not answer in time, so Claude Code went on without it\.$/)
})

test('cmod.call rejects a call to a mod run from its checkout with --plugin-dir, which installed_plugins.json never names, as loaded once the mod told cmod its parts', async () => {
  const { tested } = await startedWith({ 'other@market': '1.0.0' })
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] } }, caller: 'demo' } as never)
  const call = await unansweredCall()

  await expect(call({ to: 'demo', method: 'signatures', input: { path: 'src/a.ts' } })).rejects.toThrow(/^demo did not answer in time, so Claude Code went on without it\.$/)
  await expect(call({ to: 'missing', method: 'check', input: {} })).rejects.toThrow('missing is not installed. Install it in Plugins.')
})

test('cmod:isLoaded answers true for a mod this Claude Code loaded or that told cmod its parts, and false for any other', async () => {
  const { tested } = await startedWith({ 'other@market': '1.0.0' })
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] } }, caller: 'demo' } as never)
  const isLoaded = (name: unknown) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:isLoaded', input: { name }, caller: 'caller' } as never)

  expect([await isLoaded('other'), await isLoaded('demo'), await isLoaded('missing')]).toEqual([{ value: true }, { value: true }, { value: false }])
  expect(await isLoaded(3)).toEqual({ deny: "cmod: cmod:isLoaded takes the name of a mod, as { name: 'my-mod' }." })
})

test("cmod:isLoaded answers true for a running mod that installed_plugins.json lacks and that told the cmod plugin nothing since the cmod plugin started, because it asks the mod itself, and false once the mod is gone", async () => {
  const { tested } = await startedWith({ 'other@market': '1.0.0' })
  const answer = tested.fakes.cmod.call
  let isRunning = true
  tested.fakes.cmod.call = async (input) => (input.to === 'running' ? (isRunning ? { widgets: [], pages: [] } : Promise.reject(new Error('running is not installed. Install it in Plugins.'))) : answer!(input))
  const isLoaded = (name: string) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:isLoaded', input: { name }, caller: 'caller' } as never)

  const whileRunning = await isLoaded('running')
  isRunning = false
  const others = [await isLoaded('missing'), await isLoaded('other')]

  expect([whileRunning, ...others]).toEqual([{ value: true }, { value: false }, { value: true }])
})

test("a cmod plugin that starts in a running session, as when Claude Code restarts it alone, keeps the parts of each loaded mod that told it nothing, because it asks each one for them", async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true, 'other@market': true })
  await tested.fakes.fs.write?.(installedPlugins, installedJson({ 'other@market': '1.0.0' }))
  await tested.fakes.fs.write?.('/test/home/.claude/plugins/cache/other@market/.claude-plugin/plugin.json', JSON.stringify({ name: 'other', version: '1.0.0', dependencies: ['cmod'] }))
  const answer = tested.fakes.cmod.call
  const stylers: unknown[] = []
  tested.fakes.cmod.call = async (input) => {
    if (input.to !== 'other') return answer!(input)
    if (input.method === 'cmod:markdownStylers') stylers.push(input.input)
    return input.method === 'cmod:parts' ? { widgets: [], pages: [], provides: ['cmod/Style'] } : null
  }

  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tested.settle()

  expect([...((stylers.at(-1) ?? []) as string[])].sort()).toEqual(['cmod', 'other'])
})

test('a reload that takes out a mod with widgets asks it for no widgets, so nothing reaches the Log', async () => {
  const { tested, reloads, tick } = await startedWith({ 'other@market': '1.0.0' })
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [{ id: 'count', title: 'Count', areas: ['belowPrompt'] }], pages: [] } }, caller: 'other' } as never)
  tested.fakes.cmod.call = await unansweredCall()

  await writeStoreFile(tested, installedPlugins, installedJson({}))
  await tick()
  await pressInBand(tested, 'Reload')
  await tick()

  expect(reloads).toEqual(['reload-plugins'])
  expect(tested.shown.debug.filter((line) => line.includes('did not list'))).toEqual([])
})

test('cmod.call rejects a call to a mod removed after it told cmod its parts with the install command, once the reload took it out', async () => {
  const { tested, reloads, tick } = await startedWith({ 'other@market': '1.0.0' })
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] } }, caller: 'other' } as never)

  await writeStoreFile(tested, installedPlugins, installedJson({}))
  await tick()
  const call = await unansweredCall()
  await expect(call({ to: 'other', method: 'search', input: {} })).rejects.toThrow(/^other did not answer in time/)

  await pressInBand(tested, 'Reload')
  await tick()

  expect(reloads).toEqual(['reload-plugins'])
  await expect(call({ to: 'other', method: 'search', input: {} })).rejects.toThrow('other is not installed. Install it in Plugins.')
})

const demoSetUp = { [`${store}/records/demo.json`]: JSON.stringify({ name: 'demo', version: '1.0.0', root: '/plugins/demo', installedAt: '', scriptsSha256: '', uninstall: null, program: null, keys: {} }) }

function cmodAnswering(answers: Record<string, { code: number; stdout?: string; stderr?: string }>, files: Record<string, string> = demoSetUp) {
  const tested = testMod(cmodPlugin, { state: { global: { installedPlugins: ['cmod'], boundHotkeys: allHotkeys } }, files, projectRoot: '/work/app' })
  const spawned: string[][] = []
  const sessions: (string | undefined)[] = []
  tested.fakes.process.spawn = (request) => {
    if (request.argv[1] !== 'watch') {
      spawned.push([...request.argv])
      sessions.push(request.env?.['CLAUDE_CODE_SESSION_ID'])
    }
    const line = `${request.argv.slice(1).join(' ')} `
    const { code, stdout = '', stderr = '' } = Object.entries(answers).find(([command]) => line.startsWith(`${command} `))?.[1] ?? { code: 0 }
    return exited(code, ...(stdout === '' ? [] : [{ stream: 'stdout' as const, text: stdout }]), ...(stderr === '' ? [] : [{ stream: 'stderr' as const, text: stderr }]))
  }
  return { tested, spawned, sessions }
}

const linkedFiles = {
  [`${store}/links.json`]: JSON.stringify({ marketplaces: { 'work-linked': '/work' }, turnedOff: { other: [] } }),
  '/test/home/.claude/plugins/known_marketplaces.json': JSON.stringify({ 'work-linked': { source: { source: 'directory', path: '/work' }, installLocation: '/work' } }),
}

test('a session started with a linked mod starts cmod watch only while no watcher touched its lock file in the last 15 seconds', async () => {
  const tested = testMod(cmodPlugin, { state: { global: { installedPlugins: ['cmod'], boundHotkeys: allHotkeys } }, files: linkedFiles })
  const watches: string[] = []
  tested.fakes.process.spawn = (request) => {
    if (request.argv[1] === 'watch') watches.push('watch')
    return exited(0)
  }
  let now = 100_000
  let touchedAt = 95_000
  tested.fakes.clock.now = async () => now
  const ticks: (() => void)[] = []
  tested.fakes.clock.every = (_ms, run) => (ticks.push(run), { cancel: () => undefined })
  tested.fakes.fs.list = async (path) => (path === `${store}/watch.lock` ? [{ name: '4242', kind: 'file' }] : []) as never
  const stat = tested.fakes.fs.stat
  tested.fakes.fs.stat = async (path) => (path === `${store}/watch.lock/4242` ? { kind: 'file', size: 0, mtimeMs: touchedAt, isLink: false } : (stat?.(path) ?? Promise.reject(new Error('no fs.stat'))))
  const tick = async () => {
    for (const run of ticks) run()
    await tested.settle()
  }

  await tested.start()
  await tested.settle()
  expect(watches).toEqual([])

  now = 120_000
  await tick()
  expect(watches).toEqual(['watch'])

  touchedAt = 119_000
  now = 130_000
  await tick()
  expect(watches).toEqual(['watch'])
})

const askCmod = (tested: ReturnType<typeof cmodAnswering>['tested'], caller: string, method: string, input: unknown) => tested.fire('cmod.call', { to: 'cmod', method, input, caller } as never)

test("the sessions service asks cmod serve with each request's options, and the session start indexes the conversations", async () => {
  const session = { id: SessionId.parse('s1'), title: 'Rename the tree pane', project: '/work/app', cwd: '/work/app', model: 'claude-opus-5-5', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '2026-10-11T10:00:00.000Z', lastAt: '2026-10-11T10:05:00.000Z', isRunning: false, device: { id: DeviceId.parse('5f0e8c2a9b7d4e31a6c4d2b0e8f71a93'), name: 'test-computer' } }
  const { tested, spawned } = cmodAnswering({})
  const asked: unknown[] = []
  tested.fakes.serve.sessions = (scope) => (asked.push(['sessions', scope]), [session])
  tested.fakes.serve.read = (id, part, options) => (asked.push(['read', id, part, options]), part === 'state' ? null : [])
  tested.fakes.serve.search = (text, options) => (asked.push(['search', text, options]), [])
  await tested.start()
  await tested.settle()

  expect(await askCmod(tested, 'demo', 'cmod:sessions', { since: '2026-10-09T00:00:00.000Z', everyProject: true, running: true })).toEqual({ value: [{ ...session, agent: expect.stringMatching(/^ag_[a-z2-7]{12}$/) }] })
  expect(await askCmod(tested, 'demo', 'cmod:messages', { session: 's1', task: 'a7', after: 'm9', last: 5 })).toEqual({ value: [] })
  expect(await askCmod(tested, 'demo', 'cmod:search', { text: 'deploy', before: { session: 's1', id: 'm9' } })).toEqual({ value: [] })

  expect(asked).toEqual([
    ['sessions', { project: '/work/app', since: '2026-10-09T00:00:00.000Z', everyProject: true, running: true }],
    ['read', 's1', 'messages', { project: '/work/app', task: 'a7', after: 'm9', last: 5 }],
    ['search', 'deploy', { project: '/work/app', before: { session: 's1', id: 'm9' }, record: {} }],
  ])
  expect(spawned).toEqual([[cmodProgram, 'sessions', 'index']])
})

test('the session start builds the history index while one mod besides cmod is set up, whatever consent.json holds', async () => {
  const { tested, spawned } = cmodAnswering({}, { ...demoSetUp, [`${store}/consent.json`]: '{}' })
  await tested.start()
  await tested.settle()

  expect(spawned).toEqual([[cmodProgram, 'sessions', 'index']])
})

test('the session start builds no history index while no mod besides cmod is set up', async () => {
  const { tested, spawned } = cmodAnswering({}, {})
  await tested.start()
  await tested.settle()

  expect(spawned).toEqual([])
})

test("the updateSettings call runs cmod settings update for the mod, and a refusal comes back as the deny with cmod's last error line", async () => {
  const { tested, spawned } = cmodAnswering({ 'settings update demo': { code: 1, stderr: 'demo is not set up. Run cmod install demo first.\n' } })
  const update = (mod: string, values: Record<string, unknown>) => tested.fire('cmod.call', { to: 'cmod', method: 'updateSettings', input: { mod, source: 'project', project: '/work/app', values } })

  expect(await update('other', { cleanupPeriodDays: 365 })).toEqual({ value: null })
  expect(await update('demo', { statusLine: null })).toEqual({ deny: 'cmod: demo is not set up. Run cmod install demo first.' })

  expect(spawned.filter((argv) => argv[1] === 'settings')).toEqual([
    [cmodProgram, 'settings', 'update', 'other', 'project', '{"cleanupPeriodDays":365}', '--project', '/work/app'],
    [cmodProgram, 'settings', 'update', 'demo', 'project', '{"statusLine":null}', '--project', '/work/app'],
  ])
})

test("a read of this session's newest messages and turns answers from memory, and asks cmod serve only for what memory lacks", async () => {
  const { tested } = cmodAnswering({})
  const asked: unknown[] = []
  tested.fakes.serve.read = (id, part, options) => (part === 'state' ? null : (asked.push([id, part, options]), []))
  await tested.start()
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await prompt(tested, 'first')
  await prompt(tested, 'second')
  await tested.settle()
  const read = async (method: string, input: object) => ((await askCmod(tested, 'demo', method, { session: 'test-session', ...input })) as { value: { text?: string }[] }).value

  expect((await read('cmod:messages', { last: 1 })).map((message) => message.text)).toEqual(['second'])
  expect(await read('cmod:turns', { last: 1 })).toHaveLength(1)
  expect(asked).toEqual([])

  await read('cmod:messages', { last: 50 })

  expect(asked).toEqual([['test-session', 'messages', { project: '/work/app', last: 50 }]])
})

test('the cmod plugin keeps only the newest 200 messages of its session in memory, and reads older ones from cmod serve', async () => {
  const { tested } = cmodAnswering({})
  const asked: string[] = []
  tested.fakes.serve.read = (_id, part) => (part === 'state' ? null : (asked.push(part), []))
  await tested.start()
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  for (let index = 0; index < 201; index += 1) await prompt(tested, `prompt ${index}`)
  await tested.settle()
  const read = async (input: object) => ((await askCmod(tested, 'demo', 'cmod:messages', { session: 'test-session', ...input })) as { value: { text?: string }[] }).value

  expect((await read({ last: 200 })).map((message) => message.text)).toEqual(Array.from({ length: 200 }, (_, index) => `prompt ${index + 1}`))
  expect(asked).toEqual([])

  await read({ after: 'prompt-prompt 0' })

  expect(asked).toEqual(['messages'])
}, 30_000)

test('the cmod plugin answers every method a mod built on @cmodjs/core 4.0.0 or later calls on it', async () => {
  const { tested } = cmodAnswering({})
  await tested.start()
  const methods = ['cmod:sessions', 'cmod:search', 'cmod:messages', 'cmod:turns', 'cmod:contexts', 'cmod:tasks', 'cmod:goal', 'cmod:updateGoal', 'cmod:subscribe', 'cmod:watchBefore', 'cmod:invalidateOffers', 'cmod:act', 'cmod:partsChanged', 'forkParent', 'updateSettings', 'cmod:failed', 'cmod:isLoaded']
  const refusal = async (method: string) => {
    const answer = await askCmod(tested, 'demo', method, {}).catch((error: unknown) => ({ deny: String(error) }))
    return (answer as { deny?: string }).deny ?? ''
  }

  expect(await refusal('cmod:unheard')).toContain('has no method')
  for (const method of methods) expect(await refusal(method)).not.toContain('has no method')
})

test('the cmod plugin answers cmod:reply, which a mod sends once its listeners answered an ask that carried replyTo', async () => {
  const { tested } = cmodAnswering({})
  await tested.start()

  const answer = await askCmod(tested, 'demo', 'cmod:reply', { replyTo: 'no-such-ask', value: null })

  expect(answer).toEqual({ value: null })
})

test('the cmod plugin answers every method a mod built on @cmodjs/core 7.0.0 added', async () => {
  const { tested } = cmodAnswering({})
  await tested.start()
  const refusal = async (method: string) => {
    const answer = await askCmod(tested, 'demo', method, {}).catch((error: unknown) => ({ deny: String(error) }))
    return (answer as { deny?: string }).deny ?? ''
  }

  for (const method of ['cmod:session', 'cmod:providers', 'cmod:provided', 'cmod:listenProvided', 'cmod:unlistenProvided']) expect(await refusal(method)).not.toContain('has no method')
})

test('the cmod plugin answers every method a mod built on @cmodjs/core 8.0.0 added', async () => {
  const { tested } = cmodAnswering({})
  await tested.start()

  const told = await askCmod(tested, 'demo', 'cmod:tellProvided', { interface: 'demo/Echo', event: 'Change', payload: {} }).catch((error: unknown) => ({ deny: String(error) }))
  const asked = await askCmod(tested, 'demo', 'cmod:askProvided', { interface: 'demo/Echo', event: 'Change', payload: {} }).catch((error: unknown) => ({ deny: String(error) }))

  expect(told).toEqual({ value: null })
  expect(asked).toEqual({ value: [] })
})

test("the cmod plugin holds a mod's cmod:provider for a program that has not provided the interface, and answers null once providerHoldMs passes on its clock", async () => {
  const { tested } = cmodAnswering({})
  await tested.start()
  let isAnswered = false
  let pass: () => void = () => undefined
  const isHeld = new Promise<void>((resolve) => {
    tested.fakes.clock.after = (ms, fn) => {
      if (ms !== providerHoldMs) return void Promise.resolve().then(fn), { cancel: () => undefined }
      pass = fn
      resolve()
      return { cancel: () => undefined }
    }
  })

  const answer = askCmod(tested, 'demo', 'cmod:provider', { interface: 'demo/Echo', mod: 'demo', program: 'echo' }).finally(() => (isAnswered = true))
  await isHeld
  await tested.settle()
  const wasAnsweredBeforePass = isAnswered
  pass()

  expect(wasAnsweredBeforePass).toBe(false)
  expect(await answer).toEqual({ value: null })
})

const installedRoot = '/test/home/.claude/plugins/cache/demo/demo/0.2.0'

const failureOf = (mod: string, root: string, at: string, fields: Record<string, unknown> = {}) => ({
  mod,
  id: 'session:onPrompt',
  message: `${mod}'s onPrompt listener failed`,
  details: `${mod} 1.0.0, @cmodjs/core 4.3.0, at ${at}\nThe onPrompt listener failed\nthe file is missing`,
  at,
  isCritical: false,
  root,
  ...fields,
})

test('cmod:failed answers show for a mod run from the checkout this session works in and a critical failure, no show for an installed mod until Show errors from installed mods is on, and the Log lists each newest first with Copy', async () => {
  const { tested, shown } = testSettings({}, '/work/other')
  await tested.start()
  const fail = (caller: string, input: unknown) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:failed', input, caller } as never)

  const linked = await fail('other', failureOf('other', '/work/other', '2026-10-26T09:00:00.000Z'))
  const installed = await fail('demo', failureOf('demo', installedRoot, '2026-10-26T09:01:00.000Z'))
  const critical = await fail('demo', failureOf('demo', installedRoot, '2026-10-26T09:02:00.000Z', { id: 'cmod:install', message: 'Its setup failed', isCritical: true }))
  await tested.fakes.fs.write?.(`${store}/preferences.json`, JSON.stringify({ showsInstalledModErrors: true }))
  const repeated = await fail('demo', failureOf('demo', installedRoot, '2026-10-26T09:03:00.000Z'))

  expect([linked, installed, critical, repeated]).toEqual([{ value: { showsToast: true } }, { value: { showsToast: false } }, { value: { showsToast: true } }, { value: { showsToast: true } }])

  await tested.type('/mods cmod')
  await tested.settle()
  const log = await shown()
  await tested.shown.pane.press('copy:other/session:onPrompt')

  const rows = ["demo's onPrompt listener failed", 'Its setup failed', "other's onPrompt listener failed"]
  expect(rows.map((row) => log.indexOf(row))).toEqual(rows.map((row) => log.indexOf(row)).toSorted((left, right) => left - right))
  expect(log.split("demo's onPrompt listener failed")).toHaveLength(2)
  expect(log).toContain('Copy')
  expect(log).toContain('Report')
  const copied = tested.calls.filter((call) => call.call === 'ui.copy').map((call) => (call.args[0] as { readonly text: string }).text)
  expect(copied).toHaveLength(1)
  expect(copied[0]?.startsWith(`${failureOf('other', '/work/other', '2026-10-26T09:00:00.000Z').details}\n\n`)).toBe(true)
  expect(copied[0]).toContain('· Claude Code 2.1.317')
  expect(await shown()).toContain('Copied the error.')
})

test("a linked mod's failure in a session of another project shows no toast, and still lands in the Log", async () => {
  const { tested } = testSettings({}, '/work/app')
  await tested.start()

  const answer = await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:failed', input: failureOf('other', '/work/other', '2026-10-26T09:00:00.000Z'), caller: 'other' } as never)
  const logged = JSON.parse((await ownLogText(tested)) ?? '[]') as { readonly mod: string; readonly message: string }[]

  expect(answer).toEqual({ value: { showsToast: false } })
  expect(logged.filter((entry) => entry.mod === 'other').map((entry) => entry.message)).toEqual(["other's onPrompt listener failed"])
})

test("a linked mod's failure in a session inside the mod's checkout shows the toast", async () => {
  const { tested } = testSettings({}, '/work/other/src')
  await tested.start()

  const answer = await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:failed', input: failureOf('other', '/work/other', '2026-10-26T09:00:00.000Z'), caller: 'other' } as never)

  expect(answer).toEqual({ value: { showsToast: true } })
})

test('the Log keeps the failures of every session, and skips a session file that is not a list, naming it in the debug log', async () => {
  const other = [{ mod: 'other', id: 'timer', message: 'The every 1000 ms timer failed', details: 'other 1.0.0', at: '2026-10-25T08:00:00.000Z' }]
  const { tested, shown } = testSettings({ [`${store}/data/cmod/log/other-session.json`]: JSON.stringify(other) })
  await tested.start()
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:failed', input: failureOf('demo', installedRoot, '2026-10-26T09:01:00.000Z'), caller: 'demo' } as never)

  await tested.type('/mods cmod')
  await tested.settle()
  const log = await shown()

  expect(log.indexOf("demo's onPrompt listener failed")).toBeLessThan(log.indexOf('The every 1000 ms timer failed'))
  expect((JSON.parse((await ownLogText(tested)) ?? '[]') as Record<string, unknown>[]).filter((entry) => entry['mod'] === 'demo')).toEqual([
    {
      mod: 'demo',
      id: 'session:onPrompt',
      level: 'error',
      message: "demo's onPrompt listener failed",
      details: failureOf('demo', installedRoot, '2026-10-26T09:01:00.000Z').details,
      at: '2026-10-26T09:01:00.000Z',
      session: 'test-session',
      versions: expect.objectContaining({ claudeCode: '2.1.317' }),
      count: 1,
      firstAt: '2026-10-26T09:01:00.000Z',
    },
  ])

  await tested.fakes.fs.write?.(`${store}/data/cmod/log/other-session.json`, '{}')
  await tested.type('/mods cmod')
  await tested.settle()
  const skipped = await shown()

  expect(skipped).toContain("demo's onPrompt listener failed")
  expect(skipped).not.toContain('The every 1000 ms timer failed')
  expect(skipped).not.toContain('did not load')
  expect(tested.shown.debug).toContain(`cmod: the Log skips a file: ${store}/data/cmod/log/other-session.json is not a list of mod failures. cmod serve sets it aside at its next start.`)
})

test('the Log skips a file another process is writing that moment with no debug line, since its next read finds it whole', async () => {
  const { tested, shown } = testSettings({ [`${store}/data/cmod/log/other-session.json`]: '[\n  {' })
  const list = tested.fakes.fs.list
  tested.fakes.fs.list = async (path) => ((await list?.(path)) ?? []).map((entry) => (entry.name === 'other-session.json' ? { ...entry, mtimeMs: Number.MAX_SAFE_INTEGER } : entry))
  await tested.start()
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:failed', input: failureOf('demo', installedRoot, '2026-10-26T09:01:00.000Z'), caller: 'demo' } as never)

  await tested.type('/mods cmod')
  await tested.settle()

  expect(await shown()).toContain("demo's onPrompt listener failed")
  expect(tested.shown.debug.filter((line) => line.includes('the Log skips a file'))).toEqual([])
})

test('two copies of the cmod plugin in one session, as two Claude Code processes on one session id run, each keep their own Log file, so neither cuts the other', async () => {
  const first = testSettings()
  await first.tested.start()
  await first.tested.fire('cmod.call', { to: 'cmod', method: 'cmod:failed', input: failureOf('demo', installedRoot, '2026-10-26T09:01:00.000Z'), caller: 'demo' } as never)
  const [firstFile = ''] = await sessionLogs(first.tested)
  const second = testSettings({ [`${store}/data/cmod/log/${firstFile}`]: (await ownLogText(first.tested)) ?? '' })
  await second.tested.start()
  await second.tested.fire('cmod.call', { to: 'cmod', method: 'cmod:failed', input: failureOf('other', '/work/other', '2026-10-26T09:02:00.000Z'), caller: 'other' } as never)

  const files = await sessionLogs(second.tested)
  const messages = await Promise.all(files.map(async (name) => (JSON.parse((await second.tested.fakes.fs.read?.(`${store}/data/cmod/log/${name}`)) ?? '[]') as { readonly mod: string; readonly message: string }[]).filter((entry) => entry.mod !== 'cmod').map((entry) => entry.message)))
  await second.tested.type('/mods cmod')
  await second.tested.settle()
  const log = await second.shown()

  expect(files).toHaveLength(2)
  expect(messages.toSorted()).toEqual([["demo's onPrompt listener failed"], ["other's onPrompt listener failed"]])
  expect([log.includes("demo's onPrompt listener failed"), log.includes("other's onPrompt listener failed")]).toEqual([true, true])
})

test('the Log shows 10 failures a page, newest first, and steps through the rest, so Settings stays small for any app that lays it out', async () => {
  const failures = Array.from({ length: 25 }, (_, index) => ({ mod: 'other', id: `timer-${index}`, message: `Failure ${index}`, details: 'other 1.0.0', at: `2026-10-25T08:${String(index).padStart(2, '0')}:00.000Z` }))
  const { tested, shown } = testSettings({ [`${store}/data/cmod/log/other-session.json`]: JSON.stringify(failures) })
  await tested.start()

  await tested.type('/mods cmod')
  await tested.settle()
  const first = await shown()
  await tested.shown.pane.press('Next')
  const second = await shown()

  const failuresIn = (lines: string) => [...lines.matchAll(/Failure (\d+)/g)].map((found) => Number(found[1]))
  expect([failuresIn(first)[0], failuresIn(first).length <= 10, first.includes('1 of 3')]).toEqual([24, true, true])
  expect([failuresIn(second).length <= 10, failuresIn(second).every((each) => each < Math.min(...failuresIn(first))), second.includes('2 of 3')]).toEqual([true, true, true])
})

test('a warning lands in the Log as a warning with the versions it ran on, counts each repeat, and never shows a toast', async () => {
  const { tested, shown } = testSettings()
  await tested.start()
  const warning = { ...failureOf('demo', installedRoot, '2026-10-26T09:01:00.000Z'), id: 'pages:list:demo', message: 'cmod: demo did not list its pages', level: 'warning', version: '0.2.0', core: '5.3.0' }
  const warn = (at: string) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:failed', input: { ...warning, at }, caller: 'demo' } as never)

  const answers = [await warn('2026-10-26T09:01:00.000Z'), await warn('2026-10-26T09:05:00.000Z')]
  const logged = (JSON.parse((await ownLogText(tested)) ?? '[]') as Record<string, unknown>[]).filter((entry) => entry['mod'] === 'demo')
  await tested.type('/mods cmod')
  await tested.settle()
  const log = await shown()

  expect(answers).toEqual([{ value: { showsToast: false } }, { value: { showsToast: false } }])
  expect(logged).toEqual([
    {
      mod: 'demo',
      id: 'pages:list:demo',
      level: 'warning',
      message: 'cmod: demo did not list its pages',
      details: warning.details,
      at: '2026-10-26T09:05:00.000Z',
      session: 'test-session',
      versions: { mod: '0.2.0', core: '5.3.0', cmod: expect.any(String), claudeCode: '2.1.317' },
      count: 2,
      firstAt: '2026-10-26T09:01:00.000Z',
    },
  ])
  expect(log).toContain('demo  warning')
  expect(log).toContain('2 times since')
  expect(log).toContain('mod 0.2.0 · @cmodjs/core 5.3.0 · cmod ')
})

test("another session's preference write reaches this session's Settings when cmod/Store tells that the preferences changed", async () => {
  const { tested, shown } = testSettings()
  const { tick } = watchedStore(tested)
  await tested.start()
  await tested.type('/mods cmod')
  await tested.settle()
  const before = await shown()

  await writeStoreFile(tested, `${store}/preferences.json`, JSON.stringify({ showsInstalledModErrors: true }))
  await tick()

  expect(before).toContain('[ ] Show errors from installed mods')
  expect(await shown()).toContain('[x] Show errors from installed mods')
})

test('pressing Show errors from installed mods writes preferences.json, then store-changed, and tells cmod/Store that the preferences changed', async () => {
  const { tested, shown } = testSettings()
  await tested.start()
  await tested.type('/mods cmod')
  await tested.settle()
  const before = await shown()
  const told: unknown[] = []
  const [heard] = await providers('cmod/Store')
  heard?.onChange((change) => void told.push(change))
  await tested.settle()
  await tested.shown.pane.press('toggle:Show errors from installed mods')
  await tested.settle()

  expect(before).not.toContain('permission')
  expect(before).toContain('[ ] Show errors from installed mods')
  expect(JSON.parse((await tested.fakes.fs.read?.(`${store}/preferences.json`)) ?? '')).toEqual({ showsInstalledModErrors: true })
  expect(await tested.fakes.fs.exists?.(`${store}/store-changed`)).toBe(true)
  expect(told).toContainEqual({ part: 'preferences' })
  expect(await shown()).toContain('[x] Show errors from installed mods')
})

const installedPlugins = '/test/home/.claude/plugins/installed_plugins.json'

const turnedOff = 'Claude Code turned it off: Requires "cmod@beta" >=4.0.3, installed 4.0.2'

function pluginsOffRecorded(off: readonly { readonly name: string; readonly state: string }[]) {
  const tested = testMod(cmodPlugin, { state: bound, files: { [`${store}/plugins-off.json`]: JSON.stringify({ reason: 'x', off }), [`${store}/store-changed`]: '' } })
  const ran: string[] = []
  tested.fakes.process.spawn = (request) => {
    if (request.argv[1] !== 'watch') ran.push(request.argv.slice(1).join(' '))
    return exited(0)
  }
  return { tested, ran }
}

test('a mod cmod serve found off for an older cmod shows why in one toast, and the session lists no plugins itself', async () => {
  const { tested, ran } = pluginsOffRecorded([{ name: 'demo@beta', state: turnedOff }])
  await tested.start()
  await tested.settle()

  expect(tested.shown.toasts.filter((toast) => toast.type === 'error')).toEqual([{ type: 'error', message: 'demo@beta is off', description: turnedOff }])
  expect(ran.filter((command) => command.startsWith('list') || command.startsWith('update'))).toEqual([])
})

test("the off toast's Retry runs cmod update cmod, and the toast leaves once cmod serve records every mod on", async () => {
  const { tested, ran } = pluginsOffRecorded([{ name: 'demo@beta', state: turnedOff }])
  await tested.start()
  await tested.settle()
  const toasts = await tested.fire('ui.render', { surface: 'terminal', component: 'AbovePrompt', requestId: 'band', props: { hasSurvey: false }, viewport: { columns: 100, rows: 24 } } as never, { type: 'Text', children: ['>'] } as never)
  const retry = findElement(toasts, 'Button', 'Retry')
  if (retry === undefined) throw new Error('The off toast draws no Retry button.')
  await (retry['onPress'] as () => Promise<void>)()
  await tested.settle()
  expect(ran.filter((command) => command.startsWith('update'))).toEqual(['update cmod'])

  await writeStoreFile(tested, `${store}/plugins-off.json`, JSON.stringify({ reason: '', off: [] }))
  await tested.settle()

  expect(tested.shown.toasts.filter((toast) => toast.type === 'error')).toEqual([])
})

test('only a session with a linked mod, shown in an app, starts cmod watch', async () => {
  const startsWatch = async (files: Record<string, string>, surfaces: readonly ('terminal' | 'desktop' | 'mobile' | 'vscode')[]) => {
    const { tested } = cmodAnswering({}, files)
    const started: string[][] = []
    const spawn = tested.fakes.process.spawn
    tested.fakes.process.spawn = (request) => (started.push([...request.argv]), spawn!(request))
    tested.fakes.session.surfaces = async () => [...surfaces]
    await tested.start()
    await tested.settle()
    return started.some((argv) => argv.join(' ') === `${cmodProgram} watch`)
  }
  const removed = { ...linkedFiles, '/test/home/.claude/plugins/known_marketplaces.json': '{}' }

  expect(await startsWatch(linkedFiles, ['terminal'])).toBe(true)
  expect(await startsWatch({}, ['terminal'])).toBe(false)
  expect(await startsWatch(removed, ['terminal'])).toBe(false)
  expect(await startsWatch(linkedFiles, [])).toBe(false)
})

test('a running session starts cmod watch once a mod is linked', async () => {
  const { tested } = cmodAnswering({}, {})
  const started: string[] = []
  const spawn = tested.fakes.process.spawn
  tested.fakes.process.spawn = (request) => (started.push(request.argv.join(' ')), spawn!(request))
  const { tick } = watchedStore(tested)
  await tested.start()
  await tested.settle()
  expect(started).not.toContain(`${cmodProgram} watch`)

  for (const [path, text] of Object.entries(linkedFiles)) await writeStoreFile(tested, path, text)
  await tick()

  expect(started).toContain(`${cmodProgram} watch`)
})

const linkedMarketplace = (source: string) => ({ ...linkedFiles, '/work/.claude-plugin/marketplace.json': JSON.stringify({ name: 'work-linked', plugins: [{ name: 'demo', source, description: '' }] }) })

test('a linked mod that does not build shows its error in one toast in a session inside its checkout, and the toast goes once it builds', async () => {
  const { tested } = cmodAnswering({}, linkedMarketplace('./app'))
  const { tick } = watchedStore(tested)
  await tested.start()
  await tested.settle()

  await writeStoreFile(tested, `${store}/build-failures.json`, JSON.stringify({ demo: 'Bundling hooks/register.ts failed: Expected ")"' }))
  await tick()
  expect(tested.shown.toasts.filter((toast) => toast.type === 'error')).toContainEqual({ type: 'error', message: 'demo does not build', description: 'Bundling hooks/register.ts failed: Expected ")"' })

  await writeStoreFile(tested, `${store}/build-failures.json`, '{}')
  await tick()
  expect(tested.shown.toasts.filter((toast) => toast.message === 'demo does not build')).toEqual([])
})

test('a linked mod that does not build shows no toast in a session of another project, and its failure still lands in the Log', async () => {
  const { tested } = cmodAnswering({}, linkedMarketplace('./demo'))
  const { tick } = watchedStore(tested)
  await tested.start()
  await tested.settle()

  await writeStoreFile(tested, `${store}/build-failures.json`, JSON.stringify({ demo: 'Bundling hooks/register.ts failed: Expected ")"' }))
  await tick()

  expect(tested.shown.toasts.filter((toast) => toast.message === 'demo does not build')).toEqual([])
  expect(await ownLog(tested)).toContain('demo does not build')
})

test("a build failure written during the session's turn shows nothing until the turn ends, and nothing at all once the next build passed before then", async () => {
  const failing = JSON.stringify({ demo: 'Bundling hooks/register.ts failed: Could not resolve "./parser.js"' })
  const { tested } = cmodAnswering({}, linkedMarketplace('./app'))
  const { tick } = watchedStore(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tick()
  const shownFailures = () => tested.shown.toasts.filter((toast) => toast.message === 'demo does not build')

  await prompt(tested, 'Rename the parser')
  await writeStoreFile(tested, `${store}/build-failures.json`, failing)
  await tick()
  expect(shownFailures()).toEqual([])

  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false })
  await tick()
  expect(shownFailures()).toEqual([{ type: 'error', message: 'demo does not build', description: 'Bundling hooks/register.ts failed: Could not resolve "./parser.js"' }])

  await writeStoreFile(tested, `${store}/build-failures.json`, '{}')
  await tick()
  await prompt(tested, 'Move the parser')
  await writeStoreFile(tested, `${store}/build-failures.json`, failing)
  await tick()
  await writeStoreFile(tested, `${store}/build-failures.json`, '{}')
  await tick()
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false })
  await tick()

  expect(shownFailures()).toEqual([])
  expect((await ownLog(tested)).filter((message) => message === 'demo does not build')).toHaveLength(1)
})

test('forkParent names the session whose last turn ended on this conversation, and null for a new conversation, reading only its newest rows, so a large conversation is never copied into the hooks worker', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  const forkParent = () => tested.fire('cmod.call', { to: 'cmod', method: 'forkParent', input: null })
  const conversation = [
    { role: 'user' as const, text: 'fix the failing test', toolUses: [] },
    { role: 'assistant' as const, text: 'Fixed it.', toolUses: [] },
  ]
  tested.fakes.session.messages = async () => []
  expect(await forkParent()).toEqual({ value: null })

  const asked: unknown[] = []
  tested.fakes.session.messages = (async (args?: unknown) => (asked.push(args), conversation)) as unknown as Claude['session']['messages']
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await prompt(tested, 'hello')
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false })
  while (tested.state.session.tip === null) await settled()
  await claudeCodeOf(tested).fire('SessionStart', { source: 'fork', session_id: 'forked-elsewhere' })

  expect(await forkParent()).toEqual({ value: 'test-session' })
  expect(asked).toEqual([{ last: 8 }, { last: 8 }])
})

test('forkParent names the source cmod forked this session from, as the session was started with it, before any match of its newest messages', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  tested.fakes.session.messages = async () => Promise.reject(new Error('forkParent read the newest messages'))
  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'cmod@fixtures': true }, env: { CMOD_TASK: JSON.stringify({ session: '', title: 'Copy', forkedFrom: 'c5fb1261-0000-4000-8000-000000000001', openedBy: '', openedAt: '2026-12-11T19:48:00.000Z', isBackground: true }) } })

  expect(await tested.fire('cmod.call', { to: 'cmod', method: 'forkParent', input: null })).toEqual({ value: 'c5fb1261-0000-4000-8000-000000000001' })
})

test("forkParent reads one list of the store's keys and no stored value, however many sessions kept a tip, so every mod of a fork loads its state at once", async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  const conversation = [
    { role: 'user' as const, text: 'fix the failing test', toolUses: [] },
    { role: 'assistant' as const, text: 'Fixed it.', toolUses: [] },
  ]
  tested.fakes.session.messages = (async () => conversation) as unknown as Claude['session']['messages']
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await prompt(tested, 'hello')
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false })
  while (tested.state.session.tip === null) await settled()
  await claudeCodeOf(tested).fire('SessionStart', { source: 'fork', session_id: 'forked-elsewhere' })
  const readsBefore = tested.calls.filter((call) => call.call === 'store.get').length

  expect(await tested.fire('cmod.call', { to: 'cmod', method: 'forkParent', input: null })).toEqual({ value: 'test-session' })
  expect(tested.calls.filter((call) => call.call === 'store.get').length).toBe(readsBefore)
})

function watchedStore(tested: ReturnType<typeof testMod>) {
  type Timed = { at: number; readonly every?: number; readonly fire: () => void }
  let now = 0
  const timers = new Set<Timed>()
  const add = (timer: Timed) => (timers.add(timer), { cancel: () => void timers.delete(timer) })
  tested.fakes.clock.now = async () => now
  tested.fakes.clock.after = (ms, fire) => {
    if (ms > 0) return add({ at: now + ms, fire })
    const timer = { at: now, fire }
    timers.add(timer)
    void Promise.resolve().then(() => timers.delete(timer) && fire())
    return { cancel: () => void timers.delete(timer) }
  }
  tested.fakes.clock.every = (ms, fire) => add({ at: now + ms, every: ms, fire })
  const advance = async (ms: number) => {
    const end = now + ms
    for (let due = [...timers].filter((timer) => timer.at <= end).toSorted((a, b) => a.at - b.at)[0]; due !== undefined; due = [...timers].filter((timer) => timer.at <= end).toSorted((a, b) => a.at - b.at)[0]) {
      now = due.at
      if (due.every === undefined) timers.delete(due)
      else due.at += due.every
      due.fire()
      await settled()
      await settled()
    }
    now = end
    await settled()
  }
  return { tick: () => advance(2500), advance }
}

const storeParts: Readonly<Record<string, 'plugins' | 'widgets' | 'buildFailures' | 'preferences' | 'links' | 'pluginsOff'>> = { 'plugins-off.json': 'pluginsOff', 'plugins-changed': 'plugins', 'installed_plugins.json': 'plugins', 'widgets.json': 'widgets', 'build-failures.json': 'buildFailures', 'preferences.json': 'preferences', 'links.json': 'links', 'known_marketplaces.json': 'links' }

async function writeStoreFile(tested: ReturnType<typeof testMod>, path: string, text: string) {
  await tested.fakes.fs.write?.(path, text)
  const part = storeParts[path.slice(path.lastIndexOf('/') + 1)]
  if (part === undefined) throw new Error(`${path} is no file cmod tells cmod/Store about.`)
  void providers('cmod/Store').then(([told]) => told?.changed(part))
}

test('the cmod plugin polls neither the cmod store nor installed_plugins.json, and reads them again on a cmod/Store Change', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  await tested.fakes.fs.write?.(installedPlugins, '{}')
  const { tick } = watchedStore(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tick()
  const before = tested.calls.length

  await tick()
  const polled = new Set(tested.calls.slice(before).filter(({ call }) => call === 'fs.stat').map(({ args }) => args[0]))
  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()
  const read = new Set(tested.calls.slice(before).filter(({ call }) => call === 'fs.read').map(({ args }) => args[0]))

  expect([...polled].filter((path) => path === installedPlugins || String(path).startsWith(store))).toEqual([])
  expect(read.has(`${store}/plugins-changed`)).toBe(true)
})

test('a store file cmod changes with no cmod/Store Change is not read', async () => {
  const { tested } = cmodAnswering({}, {})
  const { tick } = watchedStore(tested)
  await tested.start()
  await tested.settle()

  await tested.fakes.fs.write?.(`${store}/build-failures.json`, JSON.stringify({ demo: 'Bundling hooks/register.ts failed: Expected ")"' }))
  await tick()

  expect(tested.shown.toasts.filter((toast) => toast.message === 'demo does not build')).toEqual([])
})

const shownToasts = (tested: ReturnType<typeof testMod>) => tested.calls.filter(({ call }) => call === 'ui.toast').map(({ args }) => args[0])

const offerOf = (tested: ReturnType<typeof testMod>) => tested.shown.toasts.find((toast) => toast.message === 'Plugins changed')

const offering = (description: string) => ({ type: 'info' as const, message: 'Plugins changed', description })

const changedOffer = offering('Reload to use the changes in this session.')

async function pressInBand(tested: ReturnType<typeof testMod>, label: string) {
  const band = await tested.fire('ui.render', { surface: 'terminal', component: 'AbovePrompt', requestId: 'band', props: { hasSurvey: false }, viewport: { columns: 100, rows: 24 } } as never, { type: 'Text', children: ['>'] } as never)
  const button = findElement(band, 'Button', label)
  if (button === undefined) throw new Error(`The band draws no ${label} button.`)
  await (button['onPress'] as () => Promise<void>)()
}

const idleRecord = { id: SessionId.parse('test-session'), title: 'Release', project: '/work/app', cwd: '/work/app', model: 'claude-opus-5-5', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, process: { pid: 1, startedAt: '', status: 'ready', hasBackgroundWork: false } } as const

async function idleSession() {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  const reloads: string[] = []
  tested.fakes.command.run = async ({ command }) => (reloads.push(command), {})
  tested.fakes.session.messages = async () => []
  tested.fakes.serve.sessions = () => [idleRecord]
  const { tick, advance } = watchedStore(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tick()
  return { tested, reloads, tick, advance }
}

test("a plugin turned on in this session's own /plugin, which raises no ConfigChange here, shows the Reload offer at the next prompt and reloads nothing", async () => {
  const { tested, reloads, tick } = await idleSession()

  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'cmod@fixtures': true, 'hello@market': true } })
  await prompt(tested, 'hello')
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false })
  await tick()

  expect(offerOf(tested)).toEqual(changedOffer)
  expect(reloads).toEqual([])
})

test('a plugin change in an idle session shows the Reload offer and sends no /reload-plugins, and Reload reloads the session and takes the offer away', async () => {
  const { tested, reloads, tick } = await idleSession()

  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()
  await tick()

  expect(reloads).toEqual([])
  expect(tested.shown.toasts).toEqual([ready, changedOffer])

  await pressInBand(tested, 'Reload')
  await tick()

  expect(reloads).toEqual(['reload-plugins'])
  expect(tested.shown.toasts).toEqual([ready])
  expect(shownToasts(tested)).toEqual([])
})

test('an idle session reloads by itself two minutes after a plugin update, once nothing was typed in its prompt box and no turn ran in those two minutes', async () => {
  const { tested, reloads, tick, advance } = await idleSession()
  let draft = ''
  tested.fakes.prompt.read = async () => ({ text: draft, cursor: draft.length })

  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()
  await tick()
  await advance(60_000)
  draft = 'half a th'
  await advance(60_000)
  await tick()
  const afterTyping = [...reloads]
  await advance(121_000)
  await tick()
  await tick()

  expect(afterTyping).toEqual([])
  expect(reloads).toEqual(['reload-plugins'])
})

test('an idle session that reads no status from cmod serve keeps its Reload offer, and reloads at the next idle check that reads it idle, as Windows Update restarts only in known idle time', async () => {
  const { tested, reloads, tick, advance } = await idleSession()
  let isServeReached = false
  tested.fakes.serve.sessions = () => {
    if (!isServeReached) throw new Error('The connection closed: cmod serve restarted')
    return [idleRecord]
  }

  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()
  await tick()
  await advance(121_000)
  await tick()
  await tick()
  const unreached = [...reloads]
  isServeReached = true
  await advance(121_000)
  await tick()
  await tick()

  expect(unreached).toEqual([])
  expect(reloads).toEqual(['reload-plugins'])
})

test('Reload pressed while cmod serve cannot say whether the session is busy reloads at once, because the person asked for it', async () => {
  const { tested, reloads, tick } = await idleSession()
  tested.fakes.serve.sessions = () => {
    throw new Error('The connection closed: cmod serve restarted')
  }
  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()

  await pressInBand(tested, 'Reload')
  await tick()
  await tick()

  expect(reloads).toEqual(['reload-plugins'])
})

test('Reload pressed while Claude works says the session reloads when the turn ends, and runs /reload-plugins only then', async () => {
  const { tested, reloads, tick } = await idleSession()
  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()
  await prompt(tested, 'Rename the parser')

  await pressInBand(tested, 'Reload')
  await tick()
  expect(reloads).toEqual([])
  expect(offerOf(tested)).toEqual(offering('Reloads when this turn ends.'))

  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false })
  await tick()
  expect(reloads).toEqual(['reload-plugins'])
  expect(offerOf(tested)).toBeUndefined()
})

test("Reload pressed in a session whose cmod plugin started during the running turn, so it heard no turn start, waits for the turn's end, because Claude Code's own record says the session is busy", async () => {
  const { tested, reloads, tick } = await idleSession()
  tested.fakes.serve.sessions = () => [{ id: SessionId.parse('test-session'), title: 'Release', project: '/work/app', cwd: '/work/app', model: 'claude-opus-5-5', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, process: { pid: 1, startedAt: '', status: 'running', hasBackgroundWork: false } }]
  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()

  await pressInBand(tested, 'Reload')
  await tick()
  expect(reloads).toEqual([])
  expect(offerOf(tested)).toEqual(offering('Reloads when this turn ends.'))

  await claudeCodeOf(tested).fire('turn.complete', { answer: 'Done.', durationMs: 900, isAborted: false, reason: 'answered', turnId: 'turn-before-the-start' } as never)
  await tick()
  expect(reloads).toEqual(['reload-plugins'])
})

test('a linked checkout that builds offers Reload in the session working inside it too, and reloads no session by itself, even for the mark an older cmod watch writes with the checkout', async () => {
  const { tested, reloads, tick } = await idleSession()

  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()
  await tick()
  expect(reloads).toEqual([])
  expect(offerOf(tested)).toEqual(changedOffer)

  await writeStoreFile(tested, `${store}/plugins-changed`, '2 100\n/test/plugins\n')
  await tick()
  await tick()
  expect(reloads).toEqual([])
  expect(offerOf(tested)).toEqual(changedOffer)
})

const startedMod = (tested: ReturnType<typeof testMod>, caller: string) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] }, isStart: true }, caller } as never)

const linkedOffer = (name: string) => offering(`${name} changed. Reload to use them in this session.`)

test('a linked mod that started again after its change, as Claude Code restarts a --plugin-dir mod by itself, offers no Reload, even when the restart waits for Claude Code to poll 30 seconds later', async () => {
  const { tested, reloads, advance } = await idleSession()
  await startedMod(tested, 'probe')
  await writeStoreFile(tested, `${store}/plugins-changed`, '\n2000 probe\n')
  await advance(40_000)
  expect(offerOf(tested)).toBeUndefined()

  await writeStoreFile(tested, `${store}/plugins-changed`, '\n42500 probe\n')
  await advance(30_000)
  expect(offerOf(tested)).toBeUndefined()

  await startedMod(tested, 'probe')
  await advance(10_000)
  expect(offerOf(tested)).toBeUndefined()
  expect(reloads).toEqual([])
})

test('a linked mod that has not started again 35 seconds after its change offers Reload, and the mark it was loaded with offers nothing after the reload', async () => {
  const { tested, reloads, advance } = await idleSession()
  await startedMod(tested, 'probe')

  await writeStoreFile(tested, `${store}/plugins-changed`, '\n3000 probe\n')
  await advance(30_000)
  expect(offerOf(tested)).toBeUndefined()
  await advance(10_000)
  expect(offerOf(tested)).toEqual(linkedOffer('probe'))

  await pressInBand(tested, 'Reload')
  await advance(2500)
  expect(reloads).toEqual(['reload-plugins'])
  expect(offerOf(tested)).toBeUndefined()

  await writeStoreFile(tested, `${store}/build-failures.json`, '{}')
  await advance(40_000)
  expect(offerOf(tested)).toBeUndefined()
})

test("a linked mod's change during a turn offers Reload only after the turn ends, so a --plugin-dir mod Claude Code restarts then offers nothing", async () => {
  const { tested, advance } = await idleSession()
  await prompt(tested, 'Rename the parser')

  await writeStoreFile(tested, `${store}/plugins-changed`, '\n3000 probe\n3000 other\n')
  await advance(60_000)
  expect(offerOf(tested)).toBeUndefined()

  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false })
  await advance(4000)
  expect(offerOf(tested)).toBeUndefined()
  await startedMod(tested, 'probe')
  await advance(1500)
  expect(offerOf(tested)).toEqual(linkedOffer('other'))
})

test('an installed update during a turn offers Reload at once, because only a --plugin-dir mod restarts by itself at the end of the turn', async () => {
  const { tested, tick } = await idleSession()
  await prompt(tested, 'Rename the parser')

  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()
  expect(offerOf(tested)).toEqual(changedOffer)
})

test("a person's own /reload-plugins takes the offer away, because the session then runs what is installed", async () => {
  const { tested, reloads, tick } = await idleSession()
  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()
  expect(offerOf(tested)).toEqual(changedOffer)

  await appendedRow(tested, 'echo-1', { kind: 'composer' }, 'user', reloadEcho)
  await tick()

  expect(offerOf(tested)).toBeUndefined()
  expect(reloads).toEqual([])
})

test('a plugin turned off and on again takes the offer away, because the session runs what is installed again', async () => {
  const { tested, tick } = await idleSession()

  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'cmod@fixtures': true, 'hello@market': true } })
  await claudeCodeOf(tested).fire('ConfigChange', { source: 'user_settings', file_path: '/test/home/.claude/settings.json' })
  await tick()
  expect(offerOf(tested)).toEqual(changedOffer)

  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'cmod@fixtures': true } })
  await claudeCodeOf(tested).fire('ConfigChange', { source: 'user_settings', file_path: '/test/home/.claude/settings.json' })
  await tick()
  expect(offerOf(tested)).toBeUndefined()
})

test('Reload pressed during a turn the person stops with Esc reloads after the next turn, shows no error, and logs nothing, because Claude Code holds plugin input until the person sends some', async () => {
  const { tested, reloads, tick } = await idleSession()
  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()
  await prompt(tested, 'Rename the parser')
  await pressInBand(tested, 'Reload')
  await tick()

  await claudeCodeOf(tested).fire('turn.complete', { answer: '', durationMs: 900, isAborted: true, reason: 'aborted', turnId: 'turn-Rename the parser' } as never)
  await tick()
  expect(reloads).toEqual([])

  await prompt(tested, 'Go on')
  await tick()
  expect(reloads).toEqual([])
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false })
  await tick()
  expect(reloads).toEqual(['reload-plugins'])
  expect(tested.shown.toasts.filter((toast) => toast.type === 'error')).toEqual([])
  expect(await sessionLogs(tested)).toEqual([])
})

test('a message typed during a turn leaves a Reload pressed in that turn waiting for the turn to end', async () => {
  const { tested, reloads, tick } = await idleSession()
  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()
  await prompt(tested, 'Rename the parser')
  await pressInBand(tested, 'Reload')
  await tick()

  const queued = { uuid: 'queued-1', door: 'queue', origin: { kind: 'composer' }, message: { type: 'user', content: [{ type: 'text', text: 'Then deploy it' }] } }
  await claudeCodeOf(tested).fire('session.append', queued as never, queued as never)
  await tick()
  expect(reloads).toEqual([])
  expect(offerOf(tested)).toEqual(offering('Reloads when this turn ends.'))

  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false })
  await tick()
  expect(reloads).toEqual(['reload-plugins'])
})

const installedJson = (versions: Readonly<Record<string, string>>) => JSON.stringify({ version: 2, plugins: Object.fromEntries(Object.entries(versions).map(([id, version]) => [id, [{ scope: 'user', installPath: `/test/home/.claude/plugins/cache/${id}`, version }]])) })

async function mailWhileModsStart(settle: (held: { readonly tested: ReturnType<typeof testMod>; readonly advance: (ms: number) => Promise<void> }) => Promise<unknown>, probed: (advance: (ms: number) => Promise<void>) => Promise<unknown> = async () => Promise.reject(new Error(stillInstalling('totalrecall')))) {
  const manifest = (dependencies: readonly object[]) => JSON.stringify({ name: 'mod', version: '1.0.0', dependencies })
  const { tested, tick, advance } = await startedWith(
    { 'totalrecall@market': '1.0.0', 'context7@market': '1.0.0' },
    { '/test/home/.claude/plugins/cache/totalrecall@market/.claude-plugin/plugin.json': manifest([{ name: 'cmod', version: '>=20.0.0' }]), '/test/home/.claude/plugins/cache/context7@market/.claude-plugin/plugin.json': manifest([]) },
  )
  const callUnfaked = tested.fakes.cmod.call
  tested.fakes.cmod.call = async (call) => (call.to === 'totalrecall' && call.method === partMethods.list ? probed(advance) : callUnfaked?.(call))
  const submitted = () => tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])
  const accepted = await claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'send', input: { type: 'prompt', text: 'Rerun the deploy' } }, caller: 'demo' } as never)
  await tick()
  const whileStarting = submitted()
  await settle({ tested, advance })
  await tick()
  return { accepted, whileStarting, after: submitted() }
}

test("the cmod plugin gives its session mail only once each mod the session loaded has started, so Claude never reads it before a mod's setup finished, and waits on no plugin that is not a mod", async () => {
  expect(await mailWhileModsStart(({ tested }) => startedMod(tested, 'totalrecall'))).toEqual({ accepted: { value: null }, whileStarting: [], after: [{ text: 'Rerun the deploy' }] })
})

test('the cmod plugin gives its session mail once a mod the session loaded failed to start, so a broken mod holds no mail', async () => {
  const failed = ({ tested }: { readonly tested: ReturnType<typeof testMod> }) => tested.fire('cmod.call', { to: 'cmod', method: 'cmod:failed', input: { mod: 'totalrecall', id: 'cmod:install', message: 'Could not start', details: '', at: '2026-12-11T10:00:00.000Z', root: '/test/home/.claude/plugins/cache/totalrecall@market', isCritical: true }, caller: 'totalrecall' } as never)

  expect(await mailWhileModsStart(failed)).toEqual({ accepted: { value: null }, whileStarting: [], after: [{ text: 'Rerun the deploy' }] })
})

test("the cmod plugin asks a mod whose hooks module has not loaded yet again every 2 seconds, as Claude Code answers for it at once, and gives the mail once the mod answers", async () => {
  let probes = 0
  const loadsOnThirdAsk = async () => {
    probes += 1
    if (probes < 3) throw new Error(didNotAnswer('totalrecall'))
    return { widgets: [], pages: [] }
  }
  const askedThrice = async ({ advance }: { readonly advance: (ms: number) => Promise<void> }) => {
    for (let waited = 0; probes < 3 && waited < 10_000; waited += 2000) await advance(2000)
  }

  expect(await mailWhileModsStart(askedThrice, loadsOnThirdAsk)).toEqual({ accepted: { value: null }, whileStarting: [], after: [{ text: 'Rerun the deploy' }] })
  expect(probes).toBe(3)
})

test("the cmod plugin gives its session mail 90 seconds after it came when a loaded mod never answers, and says which mod held it", async () => {
  const neverLoaded = async () => Promise.reject(new Error(didNotAnswer('totalrecall')))
  const timedOut = async ({ advance }: { readonly advance: (ms: number) => Promise<void> }) => advance(90_000)

  expect(await mailWhileModsStart(timedOut, neverLoaded)).toEqual({ accepted: { value: null }, whileStarting: [], after: [{ text: 'Rerun the deploy' }] })
})

async function startedWith(from: Readonly<Record<string, string>>, files: Readonly<Record<string, string>> = {}) {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true, ...Object.fromEntries(Object.keys(from).map((id) => [id, true])) })
  for (const [path, text] of Object.entries(files)) await tested.fakes.fs.write?.(path, text)
  await tested.fakes.fs.write?.(installedPlugins, installedJson(from))
  const reloads: string[] = []
  tested.fakes.command.run = async ({ command }) => (reloads.push(command), {})
  const { tick, advance } = watchedStore(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tick()
  expect(shownToasts(tested)).toEqual([])
  return { tested, reloads, tick, advance }
}

test("while cmod-claude-code is loaded, the cmod plugin passes every reply block on to it, and draws them again once a reload leaves cmod-claude-code off", async () => {
  const { tested, tick } = await startedWith({ 'cmod-claude-code@market': '1.0.0' })
  const reply = { text: 'Press <kbd>ctrl+o</kbd> now.' } as never

  const whileLoaded = (await tested.lines(Reply, reply)).join('\n')
  await writeStoreFile(tested, installedPlugins, installedJson({}))
  await tick()
  await pressInBand(tested, 'Reload')
  await tick()
  const afterReload = (await tested.lines(Reply, reply)).join('\n')

  expect(whileLoaded).toContain('<kbd>ctrl+o</kbd>')
  expect(afterReload).toContain('ctrl+o')
  expect(afterReload).not.toContain('<kbd>')
})

test("cmod-claude-code run from its checkout with --plugin-dir, which installed_plugins.json never names, takes the reply blocks once it tells cmod its parts", async () => {
  const { tested } = await startedWith({ 'other@market': '1.0.0' })
  const reply = { text: 'Press <kbd>ctrl+o</kbd> now.' } as never

  const before = (await tested.lines(Reply, reply)).join('\n')
  await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:partsChanged', input: { parts: { widgets: [], pages: [] } }, caller: 'cmod-claude-code' } as never)
  const after = (await tested.lines(Reply, reply)).join('\n')

  expect(before).not.toContain('<kbd>')
  expect(after).toContain('<kbd>ctrl+o</kbd>')
})

async function updated(from: Readonly<Record<string, string>>, to: Readonly<Record<string, string>>, files: Readonly<Record<string, string>> = {}) {
  const { tested, reloads, tick } = await startedWith(from, files)

  await writeStoreFile(tested, installedPlugins, installedJson(to))
  await tick()
  await tick()
  expect(reloads).toEqual([])
  return { tested, reloads, tick }
}

test('an update of five plugins, which rewrites installed_plugins.json once per plugin, keeps one offer that counts them, and Reload reloads once with no corner toast', async () => {
  const ids = ['demo@market', 'other@market', 'third@market', 'fourth@market', 'fifth@market']
  const { tested, reloads, tick, advance } = await startedWith(Object.fromEntries(ids.map((id) => [id, '1.0.0'])))

  for (const [index] of ids.entries()) {
    await writeStoreFile(tested, installedPlugins, installedJson(Object.fromEntries(ids.map((id, at) => [id, at <= index ? '1.1.0' : '1.0.0']))))
    await advance(1000)
  }
  await tick()
  expect(tested.shown.toasts.filter((toast) => toast.message === 'Plugins changed')).toEqual([offering('5 plugins changed. Reload to use them in this session.')])

  await pressInBand(tested, 'Reload')
  await tick()

  expect(reloads).toEqual(['reload-plugins'])
  expect(offerOf(tested)).toBeUndefined()
  expect(shownToasts(tested)).toEqual([])
})

test('an update after /clear is still offered, because the versions belong to the running Claude Code, not the conversation', async () => {
  const { tested, tick } = await startedWith({ 'other@market': '1.2.0' })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'clear', session_id: 'after-clear' })
  await tick()

  await writeStoreFile(tested, installedPlugins, installedJson({ 'other@market': '1.3.0' }))
  await tick()

  expect(offerOf(tested)).toEqual(offering('other updated to 1.3.0. Reload to use them in this session.'))
})

test('the offer names each of three updates', async () => {
  const versions = (version: string) => ({ 'demo@market': version, 'other@market': version, 'third@market': version })
  const { tested } = await updated(versions('1.0.0'), versions('1.1.0'))

  expect(offerOf(tested)).toEqual(offering('demo updated to 1.1.0, other updated to 1.1.0, third updated to 1.1.0. Reload to use them in this session.'))
})

test('the offer names a plugin whose two copies both updated once, with the version of the copy this session loads', async () => {
  const { tested } = await updated({ 'cmod@cmod': '5.9.0', 'cmod@Developer-linked': '5.9.0' }, { 'cmod@cmod': '5.10.0', 'cmod@Developer-linked': '5.11.0' })

  expect(offerOf(tested)).toEqual(offering('cmod updated to 5.10.0. Reload to use them in this session.'))
})

test('the offer names the one plugin an update changed, and the ones turned on and off', async () => {
  const { tested } = await updated({ 'demo@market': '1.2.0', 'other@market': '2.0.0' }, { 'demo@market': '1.3.0', 'other@market': '2.0.0' })
  expect(offerOf(tested)).toEqual(offering('demo updated to 1.3.0. Reload to use them in this session.'))

  const turned = await updated({ 'demo@market': '1.2.0' }, { 'other@market': '2.0.0' })
  turned.tested.fakes.settings.read = async () => ({ enabledPlugins: { 'cmod@fixtures': true, 'other@market': true } })
  await writeStoreFile(turned.tested, installedPlugins, installedJson({ 'other@market': '2.0.1' }))
  await turned.tick()
  expect(offerOf(turned.tested)).toEqual(offering('other turned on, demo turned off. Reload to use them in this session.'))
})

test('the offer names an update of a plugin installed from git by the version its plugin.json holds, without the commit Claude Code adds', async () => {
  const copy = (version: string) => `/test/home/.claude/plugins/cache/market/other/${version}`
  const installed = (version: string) => JSON.stringify({ version: 2, plugins: { 'other@market': [{ scope: 'user', installPath: copy(version), version }] } })
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true, 'other@market': true })
  await tested.fakes.fs.write?.(`${copy('1.2.0-aaaaaaaaaaaa')}/.claude-plugin/plugin.json`, JSON.stringify({ name: 'other', version: '1.2.0' }))
  await tested.fakes.fs.write?.(`${copy('1.3.0-bbbbbbbbbbbb')}/.claude-plugin/plugin.json`, JSON.stringify({ name: 'other', version: '1.3.0' }))
  await tested.fakes.fs.write?.(installedPlugins, installed('1.2.0-aaaaaaaaaaaa'))
  const reloads: string[] = []
  tested.fakes.command.run = async ({ command }) => (reloads.push(command), {})
  const { tick } = watchedStore(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tick()

  await writeStoreFile(tested, installedPlugins, installed('1.3.0-bbbbbbbbbbbb'))
  await tick()

  expect(reloads).toEqual([])
  expect(offerOf(tested)).toEqual(offering('other updated to 1.3.0. Reload to use them in this session.'))
})

test('the offer counts four updates instead of naming them', async () => {
  const versions = (version: string) => ({ 'demo@market': version, 'other@market': version, 'third@market': version, 'fourth@market': version })
  const { tested } = await updated(versions('1.0.0'), versions('1.1.0'))

  expect(offerOf(tested)).toEqual(offering('4 plugins changed. Reload to use them in this session.'))
})

test('an update whose install record lists what the update granted is offered by name and version, without reading the record', async () => {
  const record = `${store}/records/other.json`
  const granted = JSON.stringify({ name: 'other', version: '1.3.0', root: '/plugins/other', installedAt: '', scriptsSha256: '', uninstall: null, program: null, keys: {}, permissions: ['conversation'], grantedOnUpdate: ['conversation'] })
  const { tested, tick } = await startedWith({ 'other@market': '1.2.0' }, { [record]: granted })
  const readsAtStart = tested.calls.filter(({ call, args }) => call === 'fs.read' && args[0] === record).length

  await writeStoreFile(tested, installedPlugins, installedJson({ 'other@market': '1.3.0' }))
  await tick()
  await tick()

  expect(offerOf(tested)).toEqual(offering('other updated to 1.3.0. Reload to use them in this session.'))
  expect(tested.calls.filter(({ call, args }) => call === 'fs.read' && args[0] === record)).toHaveLength(readsAtStart)
})

test('a user settings change that turns a plugin on shows the offer once Claude Code loaded it', async () => {
  const { tested, reloads, tick } = await idleSession()

  tested.fakes.settings.read = async () => ({ enabledPlugins: { 'cmod@fixtures': true, 'hello@market': true } })
  await claudeCodeOf(tested).fire('ConfigChange', { source: 'user_settings', file_path: '/test/home/.claude/settings.json' })
  await tick()

  expect(offerOf(tested)).toEqual(changedOffer)
  expect(reloads).toEqual([])
})

test('two changes cmod marks in its store update one offer in place, and the mark the session started with offers nothing', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  const changed = `${store}/plugins-changed`
  await tested.fakes.fs.write?.(changed, '1 100\n')
  const { tick } = watchedStore(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  await tick()
  await tick()
  expect(offerOf(tested)).toBeUndefined()

  await writeStoreFile(tested, changed, '2 200\n')
  await tick()
  await writeStoreFile(tested, changed, '3 300\n')
  await tick()

  expect(tested.shown.toasts.filter((toast) => toast.message === 'Plugins changed')).toEqual([changedOffer])
})

const reloadEcho = '<command-name>/reload-plugins</command-name>\n<command-message>reload-plugins</command-message>\n<command-args></command-args>'
const reloadOutput = '<local-command-stdout>Reloaded: 5 plugins</local-command-stdout>'
const hiddenReload = [{ type: 'text', text: '<local-command-caveat>cmod reloaded the plugins.</local-command-caveat>' }]

const appendedRow = async (tested: ReturnType<typeof testMod>, uuid: string, origin: object, type: 'user' | 'system', text: string) => {
  const row = { uuid, door: 'command', origin, message: { type, ...(type === 'system' ? { name: 'local_command' } : {}), role: 'user', content: [{ type: 'text', text }] } }
  const kept = await claudeCodeOf(tested).fire('session.append', row as never)
  return kept.message?.content
}

async function reloadedByPress() {
  const session = await idleSession()
  await writeStoreFile(session.tested, `${store}/plugins-changed`, '1 100\n')
  await session.tick()
  await pressInBand(session.tested, 'Reload')
  await session.tick()
  return session
}

test("the reload cmod runs leaves no row in the conversation, and a person's own /reload-plugins still shows", async () => {
  const { tested, reloads } = await reloadedByPress()

  expect(reloads).toEqual(['reload-plugins'])
  expect(await appendedRow(tested, 'echo-1', { kind: 'plugin', name: 'cmod' }, 'user', reloadEcho)).toEqual(hiddenReload)
  expect(await appendedRow(tested, 'output-1', { kind: 'engine' }, 'system', reloadOutput)).toEqual(hiddenReload)
  expect(await appendedRow(tested, 'echo-2', { kind: 'composer' }, 'user', reloadEcho)).toEqual([{ type: 'text', text: reloadEcho }])
  expect(await appendedRow(tested, 'output-2', { kind: 'engine' }, 'system', reloadOutput)).toEqual([{ type: 'text', text: reloadOutput }])
})

test("an agent's reload asked during the session's turn runs through cmod's own reload after the turn, hides its rows, and carries on in the cmod plugin the reload left running", async () => {
  const { tested, reloads, tick } = await idleSession()
  const reloadAct = () => claudeCodeOf(tested).fire('cmod.call', { to: 'cmod', method: conversationMethods.act, input: { session: 'test-session', action: 'reloadPlugins', input: null }, caller: 'cmod' } as never)
  await prompt(tested, 'Rename the parser')

  expect(await reloadAct()).toEqual({ value: { runs: 'afterTurn' } })
  await tick()
  expect(reloads).toEqual([])
  await claudeCodeOf(tested).fire('Stop', { stop_hook_active: false })
  await tick()

  expect(reloads).toEqual(['reload-plugins'])
  expect(await appendedRow(tested, 'echo-1', { kind: 'plugin', name: 'cmod' }, 'user', reloadEcho)).toEqual(hiddenReload)
  expect(tested.calls.filter((call) => call.call === 'prompt.submit').map((call) => call.args[0])).toEqual([{ text: 'cmod ran /reload-plugins. Carry on with the work from before it.' }])
})

test("cmod's reload hides its output row even when Claude Code restarted the cmod plugin before the echo row reached it", async () => {
  const { tested, reloads } = await reloadedByPress()

  expect(reloads).toEqual(['reload-plugins'])
  expect(await appendedRow(tested, 'output-1', { kind: 'engine' }, 'system', reloadOutput)).toEqual(hiddenReload)
  expect(await appendedRow(tested, 'echo-4', { kind: 'composer' }, 'user', '<command-name>/model</command-name>')).toEqual([{ type: 'text', text: '<command-name>/model</command-name>' }])
})

test('a plugin Claude Code installs, updates, or turns on without cmod is offered, other settings offer nothing, and nothing reloads by itself', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  await tested.fakes.fs.write?.(installedPlugins, JSON.stringify({ plugins: { 'hello@market': [{ version: '0.1.0' }] } }))
  const reloads: string[] = []
  tested.fakes.command.run = async ({ command }) => (reloads.push(command), {})
  const { tick } = watchedStore(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tick()

  await claudeCodeOf(tested).fire('ConfigChange', { source: 'user_settings', file_path: '/test/home/.claude/settings.json' })
  await tick()
  expect(offerOf(tested)).toBeUndefined()

  await writeStoreFile(tested, installedPlugins, JSON.stringify({ plugins: { 'hello@market': [{ version: '0.2.0' }] } }))
  await tick()
  expect(offerOf(tested)).toEqual(changedOffer)
  expect(reloads).toEqual([])
})

test('a session no app shows, such as claude -p, neither offers nor runs a reload, so its answer stays the run\'s result', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  tested.fakes.session.surfaces = async () => []
  const reloads: string[] = []
  tested.fakes.command.run = async ({ command }) => (reloads.push(command), {})
  const { tick } = watchedStore(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tick()

  await writeStoreFile(tested, `${store}/plugins-changed`, '2 200\n/test/plugins/cmod\n')
  await tick()
  await tick()

  expect(reloads).toEqual([])
  expect(offerOf(tested)).toBeUndefined()
})

test("a change cmod marks while cmod's reload runs is offered again after it", async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  const changed = `${store}/plugins-changed`
  const reloads: string[] = []
  let finish = () => {}
  tested.fakes.command.run = async ({ command }) => {
    reloads.push(command)
    if (reloads.length === 1) {
      await writeStoreFile(tested, changed, '2 200\n')
      await new Promise<void>((resolve) => (finish = resolve))
    }
    return {}
  }
  const { tick } = watchedStore(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tick()
  await writeStoreFile(tested, changed, '1 100\n')
  await tick()

  await pressInBand(tested, 'Reload')
  await tick()
  expect(reloads).toEqual(['reload-plugins'])

  finish()
  await tick()

  expect(reloads).toEqual(['reload-plugins'])
  expect(offerOf(tested)).toEqual(changedOffer)
})

test('a reload the session refuses for a reason the person did not cause shows why in place of the offer, and Retry reloads', async () => {
  const { tested } = testRemovals(['cmod'], { 'cmod@fixtures': true })
  const reloads: string[] = []
  let refusals = 1
  tested.fakes.command.run = async ({ command }) => {
    reloads.push(command)
    if (refusals > 0) {
      refusals -= 1
      throw new Error('no command /reload-plugins')
    }
    return {}
  }
  const { tick } = watchedStore(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  await tick()
  await writeStoreFile(tested, `${store}/plugins-changed`, '1 100\n')
  await tick()

  await pressInBand(tested, 'Reload')
  await tick()
  expect(reloads).toEqual(['reload-plugins'])
  expect(tested.shown.toasts.slice(1)).toEqual([{ type: 'error', message: 'Could not reload the plugins', description: 'no command /reload-plugins' }])

  await pressInBand(tested, 'Retry')
  await tick()
  expect(reloads).toEqual(['reload-plugins', 'reload-plugins'])
  expect(tested.shown.toasts.slice(1)).toEqual([])
})
const gitWidgets = {
  'cmod:parts': () => ({ widgets: [{ id: 'branch', title: 'Branch', areas: ['belowPrompt', 'dashboard'] }], pages: [] }),
  'cmod:draw': (input: { readonly columns: number }) => ({ draw: 1, tree: { $cmodElement: 'Text', props: { children: `main, ${input.columns} columns` } } }),
}

test("the Sidebar's Dashboard shows the widgets the person moved onto it", async () => {
  const layout = { areas: { abovePrompt: [], belowPrompt: [], working: [], turnEnd: [], dashboard: [{ left: ['git/branch'], right: [] }] }, hidden: [] }
  const tested = testMod(cmodPlugin, { state: bound, files: { [`${store}/widgets.json`]: JSON.stringify(layout) }, dependencies: { git: gitWidgets } })

  await tested.hotkey('sidebar')
  await tested.shown.pane.lines()
  await tested.settle()

  expect(await tested.shown.pane.lines()).toEqual(['▄'.repeat(80), ` 0: Dashboard${' '.repeat(55)}9: Settings`, '▀'.repeat(80), '', ` ╭─ Widgets ${'─'.repeat(66)}╮`, ` │ main, 74 columns${' '.repeat(59)}│`, ` ╰${'─'.repeat(76)}╯`, '', ' ↑↓ scroll  tab move  esc hide  open in browser'])
})

test('a widget layout another session saves redraws here once cmod/Store tells that the widgets changed', async () => {
  const onDashboard = { areas: { abovePrompt: [], belowPrompt: [], working: [], turnEnd: [], dashboard: [{ left: ['git/branch'], right: [] }] }, hidden: [] }
  const tested = testMod(cmodPlugin, { state: bound, files: { [`${store}/widgets.json`]: JSON.stringify(onDashboard) }, dependencies: { git: gitWidgets } })
  const { tick } = watchedStore(tested)
  await tested.hotkey('sidebar')
  await tested.shown.pane.lines()
  await tested.settle()
  expect((await tested.shown.pane.lines()).join('\n')).toContain('main, 74 columns')

  await writeStoreFile(tested, `${store}/widgets.json`, JSON.stringify({ ...onDashboard, areas: { ...onDashboard.areas, belowPrompt: [{ left: ['git/branch'], right: [] }], dashboard: [] } }))
  await tick()

  expect((await tested.shown.pane.lines()).join('\n')).not.toContain('main, 74 columns')
})

test('the Widgets section of cmod in Settings moves the picked widget, and hides it', async () => {
  type Row = { readonly left: readonly string[]; readonly right: readonly string[] }
  const layout: { readonly areas: Readonly<Record<string, readonly Row[]>>; readonly hidden: readonly string[] } = { areas: { abovePrompt: [], belowPrompt: [{ left: ['git/branch'], right: [] }], working: [], turnEnd: [{ left: ['cmod/agent'], right: [] }], dashboard: [] }, hidden: [] }
  const tested = testMod(cmodPlugin, { state: bound, files: { [`${store}/widgets.json`]: JSON.stringify(layout) }, dependencies: { git: gitWidgets } })
  const saved = async () => JSON.parse((await tested.fakes.fs.read?.(`${store}/widgets.json`)) ?? '{}') as typeof layout
  await tested.type('/mods cmod')
  await tested.settle()
  await tested.settle()

  expect((await tested.shown.pane.lines()).join('\n')).toContain('Branch git')
  await tested.shown.pane.press('widget:git/branch')
  await tested.shown.pane.press('move:down')
  await tested.shown.pane.press('move:down')
  await tested.shown.pane.press('hide')
  await tested.settle()

  expect(await saved()).toEqual({ ...layout, areas: { ...layout.areas, belowPrompt: [], working: [], dashboard: [{ left: ['git/branch'], right: [] }] }, hidden: ['git/branch'] })
})

test('the Dashboard is a view other apps list only while a running widget is on it', async () => {
  const layout = { areas: { abovePrompt: [], belowPrompt: [{ left: ['git/branch'], right: [] }], working: [], turnEnd: [], dashboard: [] }, hidden: [] }
  const tested = testMod(cmodPlugin, { state: bound, files: { [`${store}/widgets.json`]: JSON.stringify(layout) }, dependencies: { git: gitWidgets } })
  const views = async () => {
    const listed = (await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:parts', input: null, caller: 'cmod' } as never)) as { readonly value?: { readonly pages?: readonly { readonly id: string }[] } }
    return (listed.value?.pages ?? []).map((view) => view.id)
  }
  await tested.type('/mods cmod')
  await tested.settle()
  const before = await views()

  await tested.shown.pane.press('widget:git/branch')
  await tested.shown.pane.press('move:down')
  await tested.shown.pane.press('move:down')
  await tested.settle()
  const placed = await views()
  await tested.shown.pane.press('hide')
  await tested.settle()

  expect(before).toEqual(['history', 'settings'])
  expect(placed).toEqual(['history', 'settings', 'dashboard'])
  expect(await views()).toEqual(['history', 'settings'])
})

async function settledUntil(tested: ReturnType<typeof testMod>, isDone: () => boolean) {
  for (let tries = 0; tries < 50 && !isDone(); tries += 1) {
    await tested.settle()
    await Bun.sleep(1)
  }
}

function servingWeb(tested: ReturnType<typeof testMod>) {
  const started: string[][] = []
  tested.fakes.process.spawn = (request) => {
    started.push([...request.argv])
    async function* serving() {
      await tested.fakes.fs.write?.(`${store}/web.json`, JSON.stringify({ port: 4567 }))
      yield { stream: 'stdout' as const, text: '127.0.0.1:4567\n' }
      return await new Promise<never>(() => undefined)
    }
    return Object.assign(serving(), { result: new Promise<never>(() => undefined) })
  }
  return started
}

test('open in browser turns the browser app on and opens the address cmod web prints', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const started = servingWeb(tested)
  const ran: string[] = []
  const home = 'http://127.0.0.1:4567/'
  tested.fakes.process.run = async (argv) => (ran.push(argv.join(' ')), { exitCode: 0, stdout: argv[1] === 'web' ? `${home}\n` : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
  await tested.start()
  await tested.hotkey('sidebar')
  await tested.shown.pane.lines()
  await tested.settle()

  await tested.shown.pane.press('open-in-browser')
  await settledUntil(tested, () => tested.shown.toasts.length > 0)

  expect(JSON.parse((await tested.fakes.fs.read?.(`${store}/preferences.json`)) ?? '{}')).toEqual({ servesWebUi: true })
  expect(started.filter((argv) => argv.includes('web'))).toEqual([])
  expect(ran).toContain(`${cmodProgram} web`)
  expect(tested.shown.toasts).toContainEqual(expect.objectContaining({ type: 'success', message: 'The browser app is open' }))
})

function startsOnServe(tested: ReturnType<typeof testMod>): Readonly<Record<string, unknown>>[] {
  const started: Readonly<Record<string, unknown>>[] = []
  Object.assign(tested.fakes.serve, {
    session: (session: string) => (session === 'test-session' ? { id: SessionId.parse(session), title: '', project: '/test/plugins/cmod', cwd: '/test/plugins/cmod', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '' } : undefined),
    start: async (task: Readonly<Record<string, unknown>>) => (started.push(task), { id: SessionId.parse('1a2b3c4d-0000-4000-8000-000000000001'), title: String(task['title'] ?? ''), openedBy: '', openedAt: '2026-11-28T10:00:00.000Z', isBackground: true }),
  })
  return started
}

test("with Run Claude's background agents as background sessions on, an Agent call that runs in the background starts a background session, and Claude reads how to reach it", async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: { [`${store}/preferences.json`]: JSON.stringify({ runsAgentsAsSessions: true }) } })
  const started = startsOnServe(tested)
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  const answer = await tested.raise.beforeToolCall({ name: 'Agent', input: { description: 'Map the auth code', prompt: 'Map every file the auth code reads.', subagent_type: 'Explore', model: 'haiku' } })

  expect(started).toEqual([{ title: 'Map the auth code', prompt: 'Map every file the auth code reads.', agentType: 'Explore', model: 'haiku', cwd: '/test/plugins/cmod', parent: 'test-session' }])
  expect(answer).toEqual({
    result: { status: 'async_launched', agentId: '1a2b3c4d-0000-4000-8000-000000000001', description: 'Map the auth code', prompt: 'Map every file the auth code reads.', outputFile: '/test/transcripts/1a2b3c4d-0000-4000-8000-000000000001.jsonl', canReadOutputFile: false, canContinueAgent: false },
    note: expect.stringContaining('"Map the auth code" runs as the background Claude Code session 1a2b3c4d-0000-4000-8000-000000000001'),
  })
  expect((answer as { readonly note: string }).note).toContain('cmod sessions send 1a2b3c4d <text>')
})

test("an Agent call Claude needs at once, one with a name or a worktree, and every Agent call while the preference is off run as Claude Code's own subagents", async () => {
  const on = testMod(cmodPlugin, { state: bound, files: { [`${store}/preferences.json`]: JSON.stringify({ runsAgentsAsSessions: true }) } })
  const off = testMod(cmodPlugin, { state: bound })
  const agent = { description: 'Map the auth code', prompt: 'Map every file the auth code reads.' }
  const [startedOn, startedOff] = [startsOnServe(on), startsOnServe(off)]

  const answers = [
    await on.raise.beforeToolCall({ name: 'Agent', input: { ...agent, run_in_background: false } }),
    await on.raise.beforeToolCall({ name: 'Agent', input: { ...agent, name: 'mapper' } }),
    await on.raise.beforeToolCall({ name: 'Agent', input: { ...agent, isolation: 'worktree' } }),
    await off.raise.beforeToolCall({ name: 'Agent', input: agent }),
  ]

  expect(answers).toEqual([undefined, undefined, undefined, undefined])
  expect([startedOn, startedOff]).toEqual([[], []])
})

test("with Run Claude's background agents as background sessions on, a headless session leaves its background Agent call to Claude Code, and a session with a terminal still starts a background session", async () => {
  const runsAgentsAsSessions = { state: bound, files: { [`${store}/preferences.json`]: JSON.stringify({ runsAgentsAsSessions: true }) } }
  const headless = testMod(cmodPlugin, runsAgentsAsSessions)
  headless.fakes.session.isInteractive = async () => false
  const inTerminal = testMod(cmodPlugin, runsAgentsAsSessions)
  const [startedHeadless, startedInTerminal] = [startsOnServe(headless), startsOnServe(inTerminal)]
  await Promise.all([headless, inTerminal].map((each) => claudeCodeOf(each).fire('SessionStart', { source: 'startup' })))
  const agent = { name: 'Agent', input: { description: 'Map the auth code', prompt: 'Map every file the auth code reads.' } }

  const left = await headless.raise.beforeToolCall(agent)
  const routed = await inTerminal.raise.beforeToolCall(agent)

  expect(left).toBeUndefined()
  expect(startedHeadless).toEqual([])
  expect(routed).toMatchObject({ result: { status: 'async_launched', agentId: '1a2b3c4d-0000-4000-8000-000000000001' } })
  expect(startedInTerminal).toHaveLength(1)
})

test("a session another session started records who started it and its metadata in one metadata row at its first start, and never again", async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  tested.fakes.settings.read = async () => ({ env: { CMOD_TASK: JSON.stringify({ session: 'parent-session', title: 'Upgrade the dependencies', openedBy: '', openedAt: '2026-11-28T10:00:00.000Z', isBackground: true, metadata: { anyhost: { effort: 'high' } } }) } })
  const metadataRows = () => tested.calls.filter(({ call }) => call === 'session.append').map(({ args }) => sessionMetadataOf((args[0] as { readonly message: { readonly content: readonly { readonly text: string }[] } }).message.content[0]?.text ?? '')).filter((metadata) => metadata !== undefined)

  await tested.startSession({ source: 'startup' })
  await tested.settle()
  const first = metadataRows()
  await tested.startSession({ source: 'resume' })
  await tested.settle()

  expect(first).toEqual([{ harness: claudeCodeHarness, parent: SessionId.parse('parent-session'), isHeadless: false, metadata: { anyhost: { effort: 'high' } } }])
  expect(metadataRows()).toEqual(first)
})

const auditor = { id: SessionId.parse('8e6bec5f-5eb4-4398-a2f7-f0c19ab73f82'), title: 'Independent orchestration audit', project: '/work/app', cwd: '/work/app', model: 'claude-opus-5-5', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true, agentType: 'cto' }

test("another session's message draws as one line: its agent as a badge, its title, and the start of what it says", async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  tested.fakes.serve.sessions = () => [auditor]
  const message = { text: 'The audit is written to **2026-11-29T2250Z.md**.\n\n# Top findings', origin: { kind: 'peer' }, from: { name: auditor.title }, isExpanded: false } as const
  await tested.lines(Prompt, message as never)
  await tested.settle()

  expect(await tested.lines(Prompt, message as never)).toEqual([' Independent orchestration audit  · The audit is written to 2026-11-29T2250Z.md.'])
})

test("a message cmod delivers draws as the same one line: the sender's agent as a badge, its title, and the message's first line", async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  tested.fakes.serve.sessions = () => [auditor]
  const mail = { text: 'Message 17880 from Independent orchestration audit (8e6bec5f): The audit is written to 2026-11-29T2250Z.md.', origin: { kind: 'plugin', name: 'cmod' }, isExpanded: false } as const
  await tested.lines(Prompt, mail as never)
  await tested.settle()

  expect(await tested.lines(Prompt, mail as never)).toEqual([' Independent orchestration audit  · The audit is written to 2026-11-29T2250Z.md.'])
  expect(await tested.lines(Prompt, { ...mail, text: 'Message 17881: the deploy bounced' } as never)).toEqual(['Message 17881 · the deploy bounced'])
})

test("a Board post that wakes the session draws as the same one line: the poster's badge, its channel, and the post's first line", async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  tested.fakes.serve.sessions = () => [auditor]
  const bySession = { text: 'Message 25581 from Independent orchestration audit (8e6bec5f) in #loops: The audit is written.', origin: { kind: 'plugin', name: 'cmod' }, isExpanded: false } as const
  const byPerson = { ...bySession, text: 'Message 25580 from jordan in #loops: Timer fired: time to check back.' } as const
  await tested.lines(Prompt, bySession as never)
  await tested.settle()

  expect(await tested.lines(Prompt, bySession as never)).toEqual([' Independent orchestration audit  in #loops · The audit is written.'])
  expect(await tested.lines(Prompt, byPerson as never)).toEqual(['jordan in #loops · Timer fired: time to check back.'])
})

test('the cmod plugin answers row with the same element its chat draws for a mail line', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  tested.fakes.serve.sessions = () => [auditor]
  const props = { text: 'Message 7 from jordan in #loops: Timer fired', origin: { kind: 'plugin', name: 'cmod' }, isExpanded: false } as const
  const textsOf = (tree: unknown): string[] => (typeof tree === 'string' ? [tree] : Array.isArray(tree) ? tree.flatMap(textsOf) : typeof tree === 'object' && tree !== null ? [...('props' in tree ? textsOf(tree.props) : []), ...('children' in tree ? textsOf(tree.children) : [])] : [])
  const plain = (texts: readonly string[]) => texts.join(' ').replace(/\s+/g, ' ').trim()
  await tested.start()
  await tested.lines(Prompt, props as never)
  await tested.settle()

  const chat = await tested.lines(Prompt, props as never)
  const asked = await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:draw', input: { row: 'prompt', props, surface: 'terminal', columns: 80 }, caller: 'cmod' } as never)
  const drawn = (asked as { readonly value: { readonly tree: unknown } | null }).value

  expect(chat).toEqual(['jordan in #loops · Timer fired'])
  expect(plain(textsOf(drawn?.tree))).toBe(plain(chat))
})

test("a prompt another mod delivers draws as the same one line: the mod's badge with its icon in its color, and the prompt's first line", async () => {
  const tested = testMod(cmodPlugin, {
    state: bound,
    files: {
      [`${store}/records/inbox.json`]: JSON.stringify({ name: 'inbox', version: '1.0.0', root: '/plugins/inbox', installedAt: '', scriptsSha256: '', uninstall: null, program: null, keys: {} }),
      '/plugins/inbox/package.json': JSON.stringify({ cmod: { icon: 'check', color: 'cyan' } }),
    },
  })
  const prompt = { text: 'Inbox: the user approved the proposal "Badge icons".\n\nBuild it now.', origin: { kind: 'plugin', name: 'inbox' }, isExpanded: false } as const
  await tested.lines(Prompt, prompt as never)
  await tested.settle()

  expect(await tested.lines(Prompt, prompt as never)).toEqual([' ✓ inbox  · Inbox: the user approved the proposal "Badge icons".'])
})

test("a Board post that reaches the session as a message from its poster draws as the poster's badge, its channel, and the post's first line, past the notice Claude Code appends", async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const { agentType: _agentType, ...plain } = auditor
  tested.fakes.serve.sessions = () => [plain]
  const event = { type: 'message.posted', message: { id: 'thread-2', channel: 'loops', text: 'Timer fired: time to check back.\n\nMore below.', author: { kind: 'agent', handle: 'a1b2c3d4', name: auditor.title, avatar: null } } }
  const notice = '\n\n<artifact-content-authored-by-others/>\nThe session that sent this message has handled Artifact content written by people other than you.'
  const message = { text: `<board-event>${JSON.stringify(event)}</board-event>${notice}`, origin: { kind: 'peer' }, from: { name: auditor.title }, isExpanded: false } as const
  await tested.lines(Prompt, message as never)
  await tested.settle()

  expect(await tested.lines(Prompt, message as never)).toEqual([' Independent orchestration audit  in #loops · Timer fired: time to check back.'])
})

test("a sender cmod finds no agent for draws with no badge, and the person's own prompt draws as Claude Code draws it", async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const { agentType: _agentType, ...plain } = auditor
  tested.fakes.serve.sessions = () => [plain]
  const message = { text: 'Ready.', origin: { kind: 'peer' }, from: { name: auditor.title }, isExpanded: false } as const
  await tested.lines(Prompt, message as never)
  await tested.settle()

  expect(await tested.lines(Prompt, message as never)).toEqual([' Independent orchestration audit  · Ready.'])
  expect((await tested.lines(Prompt, { text: 'Ship it', origin: { kind: 'composer' }, isExpanded: false } as never))[0]).toBe('UserMessage')
})


const agentFiles = {
  '/test/home/.claude/agents/team/lead.md': '---\nname: cto\ndescription: Leads.\ncolor: orange\nicon: crown\n---\nYou lead.',
  '/work/app/.claude/agents/builder.md': '---\nname: php-builder\ncolor: "cyan" # the lane color\n---\nYou build.',
  '/test/home/.claude/agents/plain.md': '---\nname: plain\nicon: ⚗\n---\nNo color.',
  '/test/home/.claude/plugins/installed_plugins.json': JSON.stringify({ plugins: { 'pstack@pstack-claude': [{ installPath: '/cache/pstack/1.0.0' }] } }),
  '/cache/pstack/1.0.0/agents/poteto-agent.md': '---\nname: poteto-agent\ncolor: purple\nicon: unknown-shape\n---\nYou work.',
}

test("an agent's badge takes the color Claude Code draws it in, the session's /color, else its definition's color, else none, and the icon its definition names", async () => {
  const { agentLook } = await import('../src/agents.js')
  const tested = testMod(cmodPlugin, { state: bound, files: agentFiles })
  await tested.start()
  const lookOf = (session: { readonly agentType?: string; readonly color?: string }) => agentLook('/test/home/.claude', { project: '/work/app', ...session })

  expect(await Promise.all([lookOf({ agentType: 'cto' }), lookOf({ agentType: 'cto', color: 'green' }), lookOf({ agentType: 'php-builder' }), lookOf({ agentType: 'pstack:poteto-agent' }), lookOf({ agentType: 'plain' }), lookOf({ agentType: 'general-purpose' }), lookOf({})])).toEqual([
    { name: 'cto', color: 'orange_FOR_SUBAGENTS_ONLY', icon: 'crown' },
    { name: 'cto', color: 'green_FOR_SUBAGENTS_ONLY', icon: 'crown' },
    { name: 'php-builder', color: 'cyan_FOR_SUBAGENTS_ONLY' },
    { name: 'pstack:poteto-agent', color: 'purple_FOR_SUBAGENTS_ONLY', icon: 'unknown-shape' },
    { name: 'plain', color: 'inactive', icon: '⚗' },
    { name: 'general-purpose', color: 'inactive' },
    undefined,
  ])
})

test("the agent a session runs as shows as a widget, the label agent then its badge, as recall and mode label theirs, and a session that runs as none shows no widget", async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: agentFiles })
  tested.fakes.session.info = async () => ({ transcriptPath: '/test/transcripts/test-session.jsonl', agentType: 'cto' })
  await tested.start()
  await tested.settle()
  const shown = await tested.lines(BelowPrompt)

  const plain = testMod(cmodPlugin, { state: bound, files: agentFiles })
  await plain.start()
  await plain.settle()

  expect(shown.join('\n')).toContain('agent  ♛ cto')
  expect(shown.join('\n')).not.toContain('agent:')
  expect((await plain.lines(BelowPrompt)).join('')).not.toContain('agent')
})

test("a message's badge carries its agent's icon, and an icon name cmod does not know draws no icon", async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: agentFiles })
  tested.fakes.serve.sessions = () => [auditor, { ...auditor, id: SessionId.parse('8e6bec5f-5eb4-4398-a2f7-f0c19ab73f83'), title: 'Worker', agentType: 'pstack:poteto-agent' }]
  const from = (name: string) => ({ text: 'Ready.', origin: { kind: 'peer' }, from: { name }, isExpanded: false }) as const
  await tested.lines(Prompt, from(auditor.title) as never)
  await tested.settle()

  expect(await tested.lines(Prompt, from(auditor.title) as never)).toEqual([' ♛ Independent orchestration audit  · Ready.'])
  expect(await tested.lines(Prompt, from('Worker') as never)).toEqual([' Worker  · Ready.'])
})

test("a message row draws its sender as one badge: the agent type's color and icon with the session's own title, or a neutral badge without a type", async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: agentFiles })
  const { agentType: _agentType, ...untyped } = auditor
  tested.fakes.serve.sessions = () => [
    { ...auditor, title: 'planner' },
    { ...untyped, id: SessionId.parse('8e6bec5f-5eb4-4398-a2f7-f0c19ab73f84'), title: 'scribe' },
  ]
  const mail = (from: string) => ({ text: `Message 1 from ${from} (8e6bec5f): Ready.`, origin: { kind: 'plugin', name: 'cmod' }, isExpanded: false }) as const
  await tested.lines(Prompt, mail('planner') as never)
  await tested.settle()

  expect(await tested.lines(Prompt, mail('planner') as never)).toEqual([' ♛ planner  · Ready.'])
  expect(await tested.lines(Prompt, mail('scribe') as never)).toEqual([' scribe  · Ready.'])
})

test('a message from another session draws its sender as one badge whatever origin Claude Code stamped on it', async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: agentFiles })
  tested.fakes.serve.sessions = () => [{ ...auditor, title: 'planner' }]
  const peer = (kind: string) => ({ text: 'Ready.', origin: { kind }, from: { name: 'planner' }, isExpanded: false }) as const
  await tested.lines(Prompt, peer('peer') as never)
  await tested.settle()

  const rows = await Promise.all(['peer', 'peer-send-message', 'unclassified', 'projects-relay', 'coordinator'].map(async (kind) => (await tested.lines(Prompt, peer(kind) as never))[0]))

  expect(rows).toEqual(Array.from({ length: 5 }, () => ' ♛ planner  · Ready.'))
})

test('a code span and a status pill copy back as written: their spaces are spaces, never no-break spaces', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  const lines = await tested.lines(Reply, { text: 'Run `ssh root@5.161.76.71 rm /home/web/.git-credentials` when it is <mark>Needs you</mark>.' } as never)

  expect(lines.join('\n')).not.toContain('\u00a0')
  expect(lines).toContain('Run  ssh root@5.161.76.71 rm /home/web/.git-credentials  when it is  Needs you .')
})

test('a reply paragraph draws <mark> as a pill, <kbd> as a key, and <ins>, <del>, and <small> as their text, with the markdown around them kept', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: 'The deploy is <mark>Done</mark>. Press <kbd>ctrl o</kbd> for **all** of it: <ins>new</ins>, <del>old</del>, <small>an aside</small>.' } as never)).toEqual([
    '',
    `The deploy is  Done . Press  ctrl o  for all of it: new, old, an aside.`,
  ])
})

test("a <mark>'s word picks its color, as pi-emphasis's pill words do, and its class names one outright", async () => {
  const { toneOf } = await import('../src/emphasis.js')

  expect([toneOf('Passed 12/12'), toneOf('Failed: 3 tests'), toneOf('  needs   YOU '), toneOf('Costs money'), toneOf('Donezo'), toneOf('Ready', 'class="danger"')]).toEqual(['success', 'danger', 'warning', 'danger', 'info', 'danger'])
})

test('a list draws each item with its tags, and a tag inside a code span stays as typed', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: '- Parser <mark>Fixed</mark>\n- Docs <mark>Stale</mark>\n  - Write `<mark>Done</mark>` for a pill' } as never)).toEqual([
    '',
    `– Parser  Fixed`,
    `– Docs  Stale`,
    `  └── Write  <mark>Done</mark>  for a pill`,
  ])
})

test('a task list draws a box for each item, checked when done, and a bullet as a dash', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: '- [x] Badge color\n- [ ] Callouts\n- Headings' } as never)).toEqual(['', '☑ Badge color', '☐ Callouts', '– Headings'])
})

test("a task list draws Nerd Font circles and a bullet the same set's dash, in a terminal with Nerd Font symbols", async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: { [`${store}/preferences.json`]: '{ "roundsBarEnds": true }' } })
  await tested.start()
  await tested.settle()

  expect(await tested.lines(Reply, { text: '- [x] Badge color\n- [ ] Callouts\n- Headings' } as never)).toEqual(['', '\u{F0133}  Badge color', '\u{F0130}  Callouts', '\u{F0374}  Headings'])
})

test("another mod's markdown, such as a command's reply, draws the same Nerd Font circles and pill a reply draws, in a terminal with Nerd Font symbols", async () => {
  const tested = testMod(cmodPlugin, { state: bound, files: { [`${store}/preferences.json`]: '{ "roundsBarEnds": true }' } })
  await tested.start()
  await tested.settle()
  const texts = (data: unknown): string[] => {
    if (typeof data === 'string') return [data]
    if (Array.isArray(data)) return data.flatMap(texts)
    const props = typeof data === 'object' && data !== null && 'props' in data ? (data as { readonly props: { readonly children?: unknown } }).props : undefined
    return props === undefined ? [] : texts(props.children)
  }

  const drawn = (await tested.fire('cmod.call', { to: 'cmod', method: 'cmod:draw', input: { markdown: '- [ ] deploy <mark>Pending</mark>', surface: 'terminal', columns: 80 }, caller: 'demo' } as never)) as { readonly value: { readonly tree: unknown } }

  expect(texts(drawn.value.tree)).toEqual(['\u{F0130}  ', 'deploy ', '\uE0B6', '\uF017 ', 'Pending', '\uE0B4'])
})

test('a paragraph with a link and inline code draws the link as a link and the code as a chip', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: 'Run `cmod sessions list` from [the docs](https://claudemodmanager.com).' } as never)).toEqual(['', `Run  cmod sessions list  from the docs.`])
})

test('a <header> takes its banner color from its style, one of a few dim HTML colors', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: '<header style="background: midnightblue">Release 8.14.1</header>' } as never)).toEqual(['', '', '  Release 8.14.1', ''])
})

test('each heading level draws apart: H1 between two rules, H2 over one, H3 with a rule after it, and H4 on its own', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const rule = (character: string) => character.repeat(80)

  expect(await tested.lines(Reply, { text: '# Release 8.14.0' } as never)).toEqual(['', rule('━'), 'Release 8.14.0', rule('━')])
  expect(await tested.lines(Reply, { text: '## What changed' } as never)).toEqual(['', 'What changed', rule('━')])
  expect(await tested.lines(Reply, { text: '### Where the color comes from' } as never)).toEqual(['', `Where the color comes from ${'─'.repeat(53)}`])
  expect(await tested.lines(Reply, { text: '#### Plugin agents' } as never)).toEqual(['', 'Plugin agents'])
})

test('a <header> draws as a banner with room around its text, and --- as a rule across the reply', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: '<header>Release **8.14.0**</header>' } as never)).toEqual(['', '', '  Release 8.14.0', ''])
  expect(await tested.lines(Reply, { text: '---' } as never)).toEqual(['', '─'.repeat(80)])
})

test('a quote draws behind a bar in italics, and a closing <cite> names who said it under the quote', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: "> waits should be until the current tool call ends, not 'turn'\n> <cite>you, 11-29</cite>" } as never)).toEqual(['', "▌ waits should be until the current tool call ends, not 'turn'", '▌ you, 11-29'])
  expect(await tested.lines(Reply, { text: '> one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen' } as never, )).toEqual([
    '',
    '▌ one two three four five six seven eight nine ten eleven twelve thirteen',
    '▌ fourteen fifteen',
  ])
})

test('a diff fence drawn as a tree marks each row by what it means, and lines up every note in one column', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const tree = [
    '```diff',
    '  src/',
    '  ├── messages.ts',
    '- │   ├── badgeColor(agent): ThemeKey',
    "+ │   ├── senderColor(configRoot, session)  <- the agent's own color",
    '  │   └── messageRows(mod)',
    '+ └── callouts.ts  <- draws > [!NOTE] blocks',
    '```',
  ].join('\n')

  expect(await tested.lines(Reply, { text: tree } as never)).toEqual([
    '',
    `${' '.repeat(75)}Copy`,
    '  src/',
    '  ├── messages.ts',
    '- │   ├── badgeColor(agent): ThemeKey',
    "+ │   ├── senderColor(configRoot, session)  <- the agent's own color",
    '  │   └── messageRows(mod)',
    `+ └── callouts.ts${' '.repeat(27)}<- draws > [!NOTE] blocks`,
  ])
})

test('a code block draws its title and language over its code, and a diff fence with a lang marks each changed line and its note', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const diff = ['```diff lang="ts" title="src/messages.ts"', '- const color = badgeColors[hashOf(agent) % 8]', '+ const color = session.color ?? definedColor(folders, name)  <- own color', '  return `${color}_FOR_SUBAGENTS_ONLY`', '```'].join('\n')

  expect(await tested.lines(Reply, { text: diff } as never)).toEqual([
    '',
    ` src/messages.ts${' '.repeat(51)}ts Open Copy`,
    '',
    ' - const color = badgeColors[hashOf(agent) % 8]',
    ' + const color = session.color ?? definedColor(folders, name)  <- own color',
    '   return `${color}_FOR_SUBAGENTS_ONLY`',
    '',
  ])
  expect(await tested.lines(Reply, { text: '```ts\nconst a = 1\n```' } as never)).toEqual(['', `${' '.repeat(72)}ts Copy`, '', ' const a = 1', ''])
})

test('a file a reply names alone on its line draws there: an image as the picture, a text file as its text, and a file cmod cannot show as its name with the command that downloads it', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwyBDAAZ7AT8f0/MewAAAABJRU5ErkJggg=='
  const files: Readonly<Record<string, { name: string; type: string; data: string; size: number }>> = {
    '6649fe37-f01': { name: 'after.png', type: 'image/png', data: png, size: atob(png).length },
    '6649fe37-f02': { name: 'run.log', type: 'text/plain', data: btoa('ran 12 tests\n'), size: 13 },
    '6649fe37-f03': { name: 'build.zip', type: 'application/zip', data: btoa('\0'.repeat(2048)), size: 2048 },
  }
  const download = (_as: string | null, id: string) => {
    const file = files[id]
    if (file === undefined) throw new Error(`attachment not found: ${id}`)
    return { id, name: file.name, type: file.type, size: file.size, data: file.data }
  }
  const tested = testMod(cmodPlugin, { state: bound, providers: [{ name: 'cmod/Board', mod: 'cmod', program: 'cmod', methods: { download } }] })
  const text = '![the fix](attachment:6649fe37-f01)\n\n[run.log](attachment:6649fe37-f02)\n\n[build.zip](attachment:6649fe37-f03)\n\n[gone](attachment:6649fe37-f04)'

  await tested.lines(Reply, { text } as never)
  await tested.settle()
  const drawn = await tested.lines(Reply, { text } as never)

  expect(drawn).toEqual([
    '',
    'the fix',
    'the fix · after.png · image/png · 73 B',
    '',
    'run.log · text/plain · 13 B',
    `${' '.repeat(70)}text Copy`,
    '',
    ' ran 12 tests',
    '',
    '',
    '▤ build.zip · application/zip · 2 KB · cmod board download 6649fe37-f03',
    '',
    '⚠ gone: attachment not found: 6649fe37-f04',
  ])
})

test("a callout draws its type's icon and title in a box of its color, and a type cmod does not know draws as a note with its own name", async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: '> [!WARNING]\n> The release deletes the index.' } as never)).toEqual(['', '╭──────────────────────────────────────────────────────────────────────────────╮', '│ ⚠ Warning                                                                    │', '│ The release deletes the index.                                               │', '╰──────────────────────────────────────────────────────────────────────────────╯'])
  expect(await tested.lines(Reply, { text: '> [!tip] Faster reviews\n> Open it with ctrl+o.' } as never)).toEqual(['', '╭──────────────────────────────────────────────────────────────────────────────╮', '│ ✓ Faster reviews                                                             │', '│ Open it with ctrl+o.                                                         │', '╰──────────────────────────────────────────────────────────────────────────────╯'])
  expect(await tested.lines(Reply, { text: '> [!plan]\n> Ship it.' } as never)).toEqual(['', '╭──────────────────────────────────────────────────────────────────────────────╮', '│ ℹ Plan                                                                       │', '│ Ship it.                                                                     │', '╰──────────────────────────────────────────────────────────────────────────────╯'])
})

test('a callout, a quote, and a list item draw the blocks inside them with every style, so they nest', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: '> [!NOTE] Deploy\n> The old site keeps serving. <mark>Verified</mark>\n>\n> - [x] settings load\n> - [ ] switch' } as never)).toEqual([
    '',
    '╭──────────────────────────────────────────────────────────────────────────────╮',
    '│ ℹ Deploy                                                                     │',
    '│ The old site keeps serving.  Verified                                        │',
    '│                                                                              │',
    '│ ☑ settings load                                                              │',
    '│ ☐ switch                                                                     │',
    '╰──────────────────────────────────────────────────────────────────────────────╯',
  ])
  expect(await tested.lines(Reply, { text: '> Ship it.\n>\n> > [!WARNING]\n> > Deletes the index.\n>\n> <cite>you</cite>' } as never)).toEqual([
    '',
    '▌ Ship it.',
    '▌',
    '▌ ╭────────────────────────────────────────────────────────────────────────────╮',
    '▌ │ ⚠ Warning                                                                  │',
    '▌ │ Deletes the index.                                                         │',
    '▌ ╰────────────────────────────────────────────────────────────────────────────╯',
    '▌ you',
  ])
  expect(await tested.lines(Reply, { text: '- Run it:\n\n  > [!TIP]\n  > Faster.' } as never)).toEqual([
    '',
    '– Run it:',
    '  ╭────────────────────────────────────────────────────────────────────────────╮',
    '  │ ✓ Tip                                                                      │',
    '  │ Faster.                                                                    │',
    '  ╰────────────────────────────────────────────────────────────────────────────╯',
  ])
})

const inlineMarks: readonly { readonly source: string; readonly shown: string; readonly raw: readonly string[] }[] = [
  { source: '<mark>Verified</mark>', shown: 'Verified', raw: ['<mark', '</mark'] },
  { source: '<mark class="danger">Blocked</mark>', shown: 'Blocked', raw: ['<mark', 'class='] },
  { source: '<kbd>ctrl+o</kbd>', shown: 'ctrl+o', raw: ['<kbd', '</kbd'] },
  { source: '<del>11:00</del> <ins>12:00</ins>', shown: '11:00 12:00', raw: ['<del', '</del', '<ins', '</ins'] },
  { source: '<small>older builds</small>', shown: 'older builds', raw: ['<small', '</small'] },
  { source: '<icon name="check"/> fixed', shown: '✓ fixed', raw: ['<icon', 'name='] },
  { source: '`bun test` <ins>runs</ins>', shown: 'bun test', raw: ['`', '<ins'] },
  { source: '**bold** and *italic* <ins>now</ins>', shown: 'bold and italic now', raw: ['**', '*italic', '<ins'] },
  { source: '[the docs](https://cmod.dev/docs) <ins>moved</ins>', shown: 'the docs moved', raw: ['](', '[the', '<ins'] },
  { source: '<progress value="1" max="2"></progress> half', shown: '█ half', raw: ['<progress', 'value='] },
]

const inlineHolders: readonly { readonly name: string; readonly of: (inline: string) => string }[] = [
  { name: 'a paragraph', of: (inline) => `Now ${inline}.` },
  { name: 'a heading', of: (inline) => `## Now ${inline}` },
  { name: "a callout's title", of: (inline) => `> [!IMPORTANT] Now ${inline}.\n> Body.` },
  { name: "a callout's body", of: (inline) => `> [!NOTE]\n> Now ${inline}.` },
  { name: 'a quote', of: (inline) => `> Now ${inline}.` },
  { name: "a quote's source", of: (inline) => `> Ship it.\n>\n> <cite>Now ${inline}</cite>` },
  { name: 'a list item', of: (inline) => `- Now ${inline}.` },
  { name: 'a task item', of: (inline) => `- [ ] Now ${inline}.` },
  { name: 'an ordered item', of: (inline) => `1. Now ${inline}.` },
  { name: 'a subitem', of: (inline) => `- Parent\n  - Now ${inline}.` },
  { name: "a details' summary", of: (inline) => `<details><summary>Now ${inline}</summary>\n\nBody.\n\n</details>` },
  { name: "a details' body", of: (inline) => `<details open><summary>Evidence</summary>\n\nNow ${inline}.\n\n</details>` },
  { name: 'a header', of: (inline) => `<header>Now ${inline}</header>` },
  { name: 'a table cell', of: (inline) => `| Step | State |\n| --- | --- |\n| Now | ${inline} |` },
]

const blocks: readonly { readonly name: string; readonly source: string; readonly shown: readonly string[]; readonly raw: readonly string[] }[] = [
  { name: 'a paragraph with a mark', source: 'Deploy <mark>Passed</mark>', shown: ['Deploy', 'Passed'], raw: ['<mark'] },
  { name: 'a list', source: '- first\n  - second', shown: ['first', 'second'], raw: ['- first'] },
  { name: 'a task list', source: '- [x] built\n- [ ] shipped', shown: ['built', 'shipped'], raw: ['[x]', '[ ]'] },
  { name: 'a callout', source: '> [!WARNING] Careful\n> Deletes the index.', shown: ['Careful', 'Deletes the index.'], raw: ['[!WARNING]'] },
  { name: 'a quote', source: '> Ship it.', shown: ['Ship it.'], raw: ['> Ship'] },
  { name: 'a table', source: '| Step | State |\n| --- | --- |\n| build | <mark>Done</mark> |', shown: ['Step', 'build', 'Done'], raw: ['| ---', '|---', '<mark'] },
  { name: 'a details', source: '<details open><summary>Evidence</summary>\n\nRan the suite.\n\n</details>', shown: ['Evidence', 'Ran the suite.'], raw: ['<details', '<summary'] },
  { name: 'a heading', source: '### Results', shown: ['Results'], raw: ['###'] },
  { name: 'a header', source: '<header>Release 8.14.0</header>', shown: ['Release 8.14.0'], raw: ['<header'] },
  { name: 'a code block', source: '```ts title="src/a.ts"\nconst a = 1\n```', shown: ['const a = 1'], raw: ['```'] },
]

const containers: readonly { readonly name: string; readonly of: (block: string) => string }[] = [
  { name: 'a callout', of: (block) => `> [!NOTE] Holder\n${block.split('\n').map((line) => `> ${line}`).join('\n')}` },
  { name: 'a quote', of: (block) => `${block.split('\n').map((line) => `> ${line}`).join('\n')}` },
  { name: 'a list item', of: (block) => `- Holder\n\n${block.split('\n').map((line) => `  ${line}`).join('\n')}` },
  { name: "a details' body", of: (block) => `<details open><summary>Holder</summary>\n\n${block}\n\n</details>` },
]

test('every inline mark draws styled inside every block that holds text', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const failures: string[] = []
  for (const holder of inlineHolders) {
    for (const mark of inlineMarks) {
      const drawn = (await tested.lines(Reply, { text: holder.of(mark.source) } as never)).join('\n')
      const raw = mark.raw.filter((text) => drawn.includes(text))
      if (raw.length > 0 || !drawn.includes(mark.shown)) failures.push(`${mark.source} in ${holder.name}: ${raw.length > 0 ? `draws ${raw.join(' ')}` : `lacks ${mark.shown}`}`)
    }
  }
  expect(failures).toEqual([])
})

test('every block draws inside every block that holds blocks, and the chain nests to any depth', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const failures: string[] = []
  const check = async (name: string, text: string, shown: readonly string[], raw: readonly string[]) => {
    const drawn = (await tested.lines(Reply, { text } as never)).join('\n')
    const left = raw.filter((each) => drawn.includes(each))
    const missing = shown.filter((each) => !drawn.includes(each))
    if (left.length > 0 || missing.length > 0) failures.push(`${name}: ${[...left.map((each) => `draws ${each}`), ...missing.map((each) => `lacks ${each}`)].join(', ')}`)
  }
  for (const container of containers) for (const block of blocks) await check(`${block.name} in ${container.name}`, container.of(block.source), block.shown, block.raw)
  for (const first of containers) {
    for (const second of containers) {
      for (const third of containers) await check(`<del> in ${third.name} in ${second.name} in ${first.name}`, first.of(second.of(third.of('Moved to <del>11:00</del> <ins>12:00</ins>.'))), ['Moved to', '11:00 12:00'], ['<del', '<ins', '[!NOTE]', '<details', '<summary'])
    }
  }
  expect(failures).toEqual([])
})

test('a <progress> draws as a bar filled to its value, in the color its class names', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: 'Tests <progress value="164" max="164" class="success"></progress> 164/164' } as never)).toEqual(['', `Tests ${'█'.repeat(24)} 164/164`])
  expect(await tested.lines(Reply, { text: 'Plan <progress value="3" max="5"></progress> 3 of 5' } as never)).toEqual(['', `Plan ${'█'.repeat(14)}▍${'█'.repeat(9)} 3 of 5`])
})

test('a table with a tag draws through Claude Code with the tag turned into markdown, so no tag shows raw', async () => {
  const { asMarkdown } = await import('../src/emphasis.js')

  expect(asMarkdown('| Step | State |\n| --- | --- |\n| Deploy | <mark>Done</mark> |')).toBe('| Step | State |\n| --- | --- |\n| Deploy | **Done** |')
  expect(asMarkdown('Press <kbd>ctrl+o</kbd>, <del>not</del> <ins>this</ins> `<mark>kept</mark>` <small>aside</small>')).toBe('Press `ctrl+o`, ~~not~~ this `<mark>kept</mark>` aside')
  expect(asMarkdown('| Member | Change |\n| --- | --- |\n| <del>`goal`</del> | <ins>`task`</ins> |')).toBe('| Member | Change |\n| --- | --- |\n| ~~`goal`~~ | `task` |')
})

async function pressDetails(tested: ReturnType<typeof testMod>, props: object, label: string) {
  const drawn = await tested.fire('ui.render', { surface: 'terminal', component: 'AssistantMessage', requestId: 'msg_1', props, viewport: { columns: 80, rows: 24 } } as never, { type: 'Text', children: ['x'] } as never)
  const button = findElement(drawn, 'Button', (key) => key.endsWith('details'))
  if (button === undefined || button['label'] !== label) throw new Error(`The reply draws no ${label} button.`)
  await (button['onPress'] as () => unknown)()
}

test('a details block draws its summary closed, opens to its body when pressed, and closes when pressed again, and an open one starts open', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const reply = { text: 'Done.\n\n<details>\n<summary>Evidence</summary>\n\n- a\n\n- b\n</details>' }

  expect(await tested.lines(Reply, reply as never, 'msg_1')).toEqual(['AssistantMessage', '  text: "Done."', '', '▸ Evidence'])
  await pressDetails(tested, reply, '▸ Evidence')
  expect(await tested.lines(Reply, reply as never, 'msg_1')).toEqual(['AssistantMessage', '  text: "Done."', '', '▾ Evidence', '  – a', '  – b'])
  await pressDetails(tested, reply, '▾ Evidence')
  expect(await tested.lines(Reply, reply as never, 'msg_1')).toEqual(['AssistantMessage', '  text: "Done."', '', '▸ Evidence'])
  expect(await tested.lines(Reply, { text: '<details open>\n<summary>Evidence</summary>\n\nproof\n</details>' } as never, 'msg_2')).toEqual(['', '▾ Evidence', '  proof'])
})

type DrawnText = { readonly color?: string; readonly backgroundColor?: string; readonly bold?: true; readonly children?: unknown }

async function drawnTexts(tested: ReturnType<typeof testMod>, text: string): Promise<DrawnText[]> {
  const texts = spyOn(elements, 'Text')
  try {
    await tested.lines(Reply, { text } as never)
    return texts.mock.calls.map(([props]) => props as DrawnText)
  } finally {
    texts.mockRestore()
  }
}

async function inNerdFont() {
  const tested = testMod(cmodPlugin, { state: bound, files: { [`${store}/preferences.json`]: '{ "roundsBarEnds": true }' } })
  await tested.start()
  await tested.settle()
  return tested
}

test('a badge with a Nerd Font draws round caps and its word\'s icon, and code and a key inside a badge keep their own chips', async () => {
  const tested = await inNerdFont()

  expect(await tested.lines(Reply, { text: 'Parser <mark>Done</mark>, deploy <mark>Needs you</mark>, odd <mark>Bananas</mark>' } as never)).toEqual(['', `Parser  Done, deploy  Needs you, odd Bananas`])
  expect(await tested.lines(Reply, { text: '<mark><icon name="star"/> Passed `12` <kbd>ctrl o</kbd> **all**</mark>' } as never)).toEqual(['', ` Passed  12   ctrl o  all`])
  const texts = await drawnTexts(tested, 'Parser <mark>Done</mark>')
  expect(texts).toContainEqual({ color: 'success', children: '' })
  expect(texts).toContainEqual({ color: 'success', children: '' })
  expect(texts).toContainEqual({ bold: true, color: 'inverseText', backgroundColor: 'success', children: ` ` })
  expect(texts).toContainEqual({ bold: true, color: 'inverseText', backgroundColor: 'success', children: 'Done' })
  const composite = await drawnTexts(tested, '<mark>Failed `x` <kbd>ctrl</kbd> <del>old</del></mark>')
  expect(composite).toContainEqual({ color: 'permission', backgroundColor: 'userMessageBackground', children: ` x ` })
  expect(composite).toContainEqual({ bold: true, backgroundColor: 'subtle', children: 'ctrl' })
  expect(composite).toContainEqual(expect.objectContaining({ color: 'inverseText', backgroundColor: 'error', strikethrough: true, children: 'old' }))
})

test('a badge without a Nerd Font draws as a square chip with no icon, and still draws what it holds', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: 'Parser <mark>Done</mark>, deploy <mark>Needs you</mark> now' } as never)).toEqual(['', `Parser  Done , deploy  Needs you  now`])
  expect(await tested.lines(Reply, { text: '<mark>Failed `x` <icon name="x"/> <kbd>ctrl</kbd></mark> now' } as never)).toEqual(['', ` Failed  x  ✗  ctrl   now`])
})

test('<icon name> draws its Nerd Font glyph, its plain symbol without a Nerd Font, and an unknown name as typed', async () => {
  const tested = await inNerdFont()
  const plain = testMod(cmodPlugin, { state: bound })
  const text = 'Ship <icon name="check"/> and <icon name="x"></icon> and <icon name="nope"/> and <icon name="dollar"/>'

  expect(await tested.lines(Reply, { text } as never)).toEqual(['', 'Ship  and  and <icon name="nope"/> and '])
  expect(await plain.lines(Reply, { text } as never)).toEqual(['', 'Ship ✓ and ✗ and <icon name="nope"/> and $'])
})

test('a nested list draws its items as subitems behind tree connectors, and a deeper level carries the parent\'s line', async () => {
  const tested = testMod(cmodPlugin, { state: bound })

  expect(await tested.lines(Reply, { text: '- Docs\n  - one\n  - two\n    - deep\n    - deeper\n  - [x] three\n- Last' } as never)).toEqual([
    '',
    '– Docs',
    '  ├── one',
    '  ├── two',
    '  │   ├── deep',
    '  │   └── deeper',
    '  └── ☑ three',
    '– Last',
  ])
  expect(await tested.lines(Reply, { text: '1. Plan\n   1. read\n   2. write\n      - test' } as never)).toEqual(['', '1. Plan', '   ├── 1. read', '   └── 2. write', '       └── test'])
  expect((await drawnTexts(tested, '- Docs\n  - one')).filter(({ color }) => color === 'inactive').map(({ children }) => children)).toContain('  └── ')
})

test('a details summary draws its badges', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const reply = { text: 'Done.\n\n<details>\n<summary><mark>Verified</mark> Evidence</summary>\n\n- a\n</details>\n\nNext.' }

  expect(await tested.lines(Reply, reply as never, 'msg_1')).toEqual(['AssistantMessage', '  text: "Done."', '', '▸  Verified  Evidence', 'AssistantMessage', '  text: "Next."'])
  const texts = spyOn(elements, 'Text')
  await tested.lines(Reply, reply as never, 'msg_1')
  expect(texts.mock.calls.map(([props]) => props)).toContainEqual({ bold: true, color: 'inverseText', backgroundColor: 'success', children: 'Verified' } as never)
  texts.mockRestore()
  await pressDetails(tested, reply, '▸ Verified Evidence')
  expect(await tested.lines(Reply, reply as never, 'msg_1')).toEqual(['AssistantMessage', '  text: "Done."', '', '▾  Verified  Evidence', '  – a', 'AssistantMessage', '  text: "Next."'])
})

test('a table whose cells hold badges draws them as badges, and a table wider than the reply draws through Claude Code', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const table = '| Step | State |\n| --- | --- |\n| Build | <mark>Done</mark> |\n| Deploy | <mark>Blocked</mark> |'

  expect(await tested.lines(Reply, { text: table } as never)).toEqual([
    '',
    '┌────────┬───────────┐',
    '│  Step  │   State   │',
    '├────────┼───────────┤',
    `│ Build  │  Done     │`,
    '├────────┼───────────┤',
    `│ Deploy │  Blocked  │`,
    '└────────┴───────────┘',
  ])
  expect((await drawnTexts(tested, table)).filter(({ children }) => children === 'Done' || children === 'Blocked').map(({ backgroundColor, children }) => [backgroundColor, children])).toEqual([
    ['success', 'Done'],
    ['error', 'Blocked'],
  ])
  const wide = `| Step | State |\n| --- | --- |\n| ${'long '.repeat(20)}| <mark>Done</mark> |`
  const drawn = (await tested.lines(Reply, { text: wide } as never)).join('\n')
  expect(drawn).not.toContain('┌')
  expect(drawn).toContain('**Done**')
})

test('a /skill added after the session started draws in the permission color from the next turn, so no session watches every skills folder', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const listed: { name: string; description: string; source: 'plugin' | 'user' }[] = [{ name: 'commit', description: '', source: 'plugin' }]
  tested.fakes.command.list = async () => listed
  await tested.start()
  await tested.settle()
  const skillsIn = async (text: string) => (await drawnTexts(tested, text)).filter(({ color, children }) => color === 'permission' && typeof children === 'string' && children.startsWith('/')).map(({ children }) => children)
  listed.push({ name: 'ship', description: '', source: 'user' })

  expect(await skillsIn('Run /ship now.')).toEqual([])
  await claudeCodeOf(tested).fire('turn.start', { text: 'Ship it', turnId: 'turn-1' } as never)
  await tested.settle()
  expect(await skillsIn('Then run /ship.')).toEqual(['/ship'])
  expect(tested.calls.filter(({ call, args }) => (call === 'fs.stat' || call === 'fs.list') && String(args[0]).includes('/skills'))).toEqual([])
})

test('a known /skill draws in the permission color in a paragraph, a list item, and a heading, and an unknown one, one in a code span, and one in a link stay plain', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  tested.fakes.command.list = async () => [
    { name: 'commit', description: '', source: 'plugin' },
    { name: 'pstack:tdd', description: '', source: 'plugin' },
  ]
  await tested.start()
  await tested.settle()
  const skillsIn = async (text: string) => (await drawnTexts(tested, text)).filter(({ color, children }) => color === 'permission' && typeof children === 'string' && children.startsWith('/')).map(({ children }) => children)

  expect(await skillsIn('Run /commit now, then /nope, `/commit`, [/commit](https://example.com), (/pstack:tdd) and /commit.')).toEqual(['/commit', '/pstack:tdd', '/commit'])
  expect(await skillsIn('- Use /commit')).toEqual(['/commit'])
  expect(await skillsIn('## About /commit')).toEqual(['/commit'])
  expect(await skillsIn('Run /nope and a/commit and /commits')).toEqual([])
  expect(await tested.lines(Reply, { text: 'Run /commit now' } as never)).toEqual(['', 'Run /commit now'])
})

test('a code block draws Open and Copy, Open only when its title names a file, and Copy copies its raw text', async () => {
  const tested = testMod(cmodPlugin, { state: bound })
  const copies: unknown[] = []
  const runs: unknown[] = []
  tested.fakes.process.run = (async (command: readonly string[]) => (runs.push(command), { stdout: 'Darwin\n', stderr: '', exitCode: 0 })) as never
  tested.fakes.ui.copy = async (args) => (copies.push(args), { isCopied: true as const })
  const drawn = (text: string) => tested.fire('ui.render', { surface: 'terminal', component: 'AssistantMessage', requestId: 'msg_1', props: { text }, viewport: { columns: 80, rows: 24 } } as never, { type: 'Text', children: ['x'] } as never)
  const titled = await drawn('```ts title="/work/app/src/a.ts"\nconst a = 1\nconst b = 2\n```')
  const open = findElement(titled, 'Button', (key) => key.endsWith('open'))
  const copy = findElement(titled, 'Button', (key) => key.endsWith('copy'))

  expect(open).toMatchObject({ label: 'Open' })
  await (open as { onPress: (press: { surface: string }) => unknown }).onPress({ surface: 'terminal' })
  await tested.settle()
  expect(runs).toContainEqual(['open', 'file:///work/app/src/a.ts'])
  expect(copy).toMatchObject({ label: 'Copy' })
  await (copy as { onPress: (press: { surface: string }) => unknown }).onPress({ surface: 'terminal' })
  expect(copies).toEqual([{ text: 'const a = 1\nconst b = 2', surface: 'terminal' }])
  tested.fakes.ui.copy = async () => Promise.reject(new Error('no clipboard'))
  expect(() => (copy as { onPress: (press: { surface: string }) => unknown }).onPress({ surface: 'terminal' })).not.toThrow()
  await tested.settle()
  const untitled = await drawn('```\nplain\n```')
  expect(findElement(untitled, 'Button', (key) => key.endsWith('open'))).toBeUndefined()
  expect(findElement(untitled, 'Button', (key) => key.endsWith('copy'))).toMatchObject({ label: 'Copy' })
  const tree = await drawn('```diff\n  src/\n+ └── a.ts\n```')
  expect(findElement(tree, 'Button', (key) => key.endsWith('open'))).toBeUndefined()
  expect(findElement(tree, 'Button', (key) => key.endsWith('copy'))).toMatchObject({ label: 'Copy' })
  expect(await tested.lines(Reply, { text: '```ts title="/work/app/src/a.ts"\nconst a = 1\n```' } as never)).toEqual(['', ` /work/app/src/a.ts${' '.repeat(48)}ts Open Copy`, '', ' const a = 1', ''])
})

test("a SendMessage tool call to another session, by its socket or its name, becomes cmod mail from the calling session, answers in SendMessage's own object shape, and starts no Claude Code delivery", async () => {
  const recipient = { id: SessionId.parse('recipient'), title: 'Orchestrator', project: '/work', cwd: '/work', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true }
  const tested = testMod(cmodPlugin, { files: { '/test/home/.claude/sessions/4242.json': JSON.stringify({ pid: 4242, sessionId: 'recipient' }) } })
  const caller = { ...recipient, id: SessionId.parse('test-session'), title: 'Planner' }
  Object.assign(tested.fakes.serve, memoryMail(), { session: (id: string) => [recipient, caller].find((each) => each.id === id), sessions: () => [recipient, caller] })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })

  const bySocket = await claudeCodeOf(tested).fire('tool.call', { tool: 'SendMessage', tool_use_id: 'toolu_1', to: 'uds:/tmp/cc-socks/4242.sock', message: 'Rerun the deploy' } as never)
  const byName = await claudeCodeOf(tested).fire('tool.call', { tool: 'SendMessage', tool_use_id: 'toolu_2', to: 'Orchestrator', message: 'And the tests.' } as never)
  const teammate = await claudeCodeOf(tested).fire('tool.call', { tool: 'SendMessage', tool_use_id: 'toolu_3', to: 'researcher', message: 'Hi' } as never, { result: 'Claude Code delivered it.' } as never)

  expect((await tested.fakes.serve.mail?.(SessionId.parse('recipient'), {}))?.map((mail) => [mail.type, mail.text, mail.from])).toEqual([
    ['prompt', 'Rerun the deploy', 'test-session'],
    ['prompt', 'And the tests.', 'test-session'],
  ])
  expect([bySocket, byName]).toEqual([
    { result: { success: true, message: 'Sent mail 1 to session recipient through cmod.', msg_id: '1' } },
    { result: { success: true, message: 'Sent mail 2 to session recipient through cmod.', msg_id: '2' } },
  ])
  expect(teammate).toEqual({ result: 'Claude Code delivered it.' })
  expect(tested.calls.filter((call) => call.call === 'session.send')).toEqual([])
})

test("a SendMessage to a name with Claude Code's [ref] reaches the one session of that name as cmod mail, and one to a name two sessions hold, or sent while cmod cannot list sessions, goes to Claude Code", async () => {
  const session = (id: string, title: string) => ({ id: SessionId.parse(id), title, project: '/work', cwd: '/work', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true })
  const running = [session('test-session', 'Planner'), session('recipient', 'Orchestrator'), session('copy-1', 'copium'), session('copy-2', 'copium')]
  const tested = testMod(cmodPlugin)
  let isListing = true
  Object.assign(tested.fakes.serve, memoryMail(), {
    session: (id: string) => running.find((each) => each.id === id),
    sessions: () => {
      if (!isListing) throw new Error('cmod serve is restarting')
      return running
    },
  })
  await claudeCodeOf(tested).fire('SessionStart', { source: 'startup' })
  let calls = 0
  const sent = (to: string) => claudeCodeOf(tested).fire('tool.call', { tool: 'SendMessage', tool_use_id: `toolu_${(calls += 1)}`, to, message: 'Rerun the deploy' } as never, { result: 'Claude Code delivered it.' } as never)

  const withRef = await sent('Orchestrator [3f2a1b]')
  const shared = await sent('copium [0f3147]')
  isListing = false
  const unlisted = await sent('Orchestrator')

  expect([withRef, shared, unlisted]).toEqual([{ result: { success: true, message: 'Sent mail 1 to session recipient through cmod.', msg_id: '1' } }, { result: 'Claude Code delivered it.' }, { result: 'Claude Code delivered it.' }])
})
