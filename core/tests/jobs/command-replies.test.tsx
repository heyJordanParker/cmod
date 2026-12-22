import { expect, test } from 'bun:test'
import { slashCommand } from '../../src/jobs/slash-command.js'
import { CommandOutput, defineMod } from '../../src/mod.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf } from '../../src/claude-code/testing/claude-code.js'
import { fakeFiles } from '../../src/testing/fake-files.js'
import { textOf } from '../../src/claude-code/testing/fake-elements.js'
import { Markdown, Text } from '../../src/ui/elements.js'
import { List } from '../../src/ui/markdown.js'

const progress = (immediate?: true) =>
  defineMod({
    name: 'inbox',
    setup(mod) {
      mod.use(slashCommand({ name: 'progress', description: "Show this session's progress", ...(immediate === undefined ? {} : { immediate }), reply: () => ({ text: 'Tests: 3 of 5', element: <Text>Tests ▓▓▓░░ 3 of 5</Text> }) }))
    },
  })

const row = { command: 'progress', args: '', text: 'Tests: 3 of 5', isErrored: false }

test("a command's element reply stores readable text in its row, and the mod draws the element over that row", async () => {
  const tested = testMod(progress())

  const answer = await tested.type('/progress')

  expect(answer).toEqual({ text: 'Tests: 3 of 5' })
  expect(await tested.lines(CommandOutput, row)).toEqual(['Tests ▓▓▓░░ 3 of 5'])
})

test("a restarted mod draws a command row from the element the session kept, so the row never shows the stored text once the mod runs, as a Slack client draws a message's blocks over its text", async () => {
  const disk = fakeFiles({})
  const before = testMod(progress())
  Object.assign(before.fakes.fs, disk)
  await before.type('/progress')
  const after = testMod(progress())
  Object.assign(after.fakes.fs, disk)

  await after.start()

  expect(await after.lines(CommandOutput, row)).toEqual(['Tests ▓▓▓░░ 3 of 5'])
})

test("an immediate command's reply, answered while a turn runs, draws above the prompt until its output row lands, and is gone once it has, as a Slack ephemeral message shows at once", async () => {
  const tested = testMod(progress(true))
  await tested.start()
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Run the tests' })

  await tested.type('/progress')
  const whileHeld = tested.shown.toasts.map(({ message }) => message)
  await tested.lines(CommandOutput, row)
  const afterLanding = tested.shown.toasts.map(({ message }) => message)

  expect(whileHeld).toContain('/progress')
  expect(afterLanding).not.toContain('/progress')
})

test('an immediate command answered while no turn runs draws only its row', async () => {
  const tested = testMod(progress(true))
  await tested.start()

  await tested.type('/progress')

  expect(tested.shown.toasts.map(({ message }) => message)).not.toContain('/progress')
})

test("a command's element reply draws over its row whatever Claude Code puts before the reply's text, one plugin's name, several, or none", async () => {
  const tested = testMod(progress())
  await tested.type('/progress')
  const unanswered = Text({ children: 'unanswered' })

  const drawn = await Promise.all(['inbox: Tests: 3 of 5', 'inbox, cmod: Tests: 3 of 5', 'Tests: 3 of 5'].map((text) => claudeCodeOf(tested).fire('ui.render', { surface: 'terminal', component: 'CommandOutput', requestId: text, props: { ...row, text } } as never, unanswered as never)))

  expect(drawn.map((each) => textOf(each))).toEqual(['Tests ▓▓▓░░ 3 of 5', 'Tests ▓▓▓░░ 3 of 5', 'Tests ▓▓▓░░ 3 of 5'])
})

test('a Markdown element in a command\'s element reply draws through the markdown styles, in its row and in the toast while a turn runs', async () => {
  const checklist = defineMod({
    name: 'inbox',
    setup(mod) {
      mod.styles.add({ kind: List, render: (_mod, { source }) => Text({ children: `☑ ${source.slice(2)}` }) })
      mod.use(slashCommand({ name: 'progress', description: "Show this session's progress", immediate: true, reply: () => ({ text: 'tests pass', element: Markdown({ text: '- tests pass' }) }) }))
    },
  })
  const tested = testMod(checklist)
  await tested.start()
  await claudeCodeOf(tested).fire('UserPromptSubmit', { prompt: 'Run the tests' })

  await tested.type('/progress')
  const band = { surface: 'terminal', component: 'AbovePrompt', requestId: 'band', props: { hasSurvey: false, isWorking: true, maxRows: 40, bodyColumns: 100 }, viewport: { columns: 100, rows: 30 } }
  const toast = textOf(await claudeCodeOf(tested).fire('ui.render', band as never, Text({ children: '>' }) as never))
  const drawnRow = await tested.lines(CommandOutput, { ...row, text: 'tests pass' })

  expect([toast.includes('☑ tests pass'), toast.includes('- tests pass')]).toEqual([true, false])
  expect(drawnRow).toEqual(['☑ tests pass'])
})

test("a command's element reply draws as its element when a client asks for the command output row", async () => {
  const tested = testMod(progress())
  await tested.start()
  await tested.type('/progress')
  const ask = (text: string) => tested.fire('cmod.call', { to: 'inbox', method: 'cmod:draw', input: { row: 'commandOutput', props: { text }, surface: 'browser', columns: 60 }, caller: 'cmod' })

  const drawn = await ask('Tests: 3 of 5')
  const other = await ask('Other output')

  expect(drawn).toEqual({ value: { draw: expect.any(Number), tree: { $cmodElement: 'Text', props: { children: ['Tests ▓▓▓░░ 3 of 5'] } } } })
  expect(other).toEqual({ value: null })
})
