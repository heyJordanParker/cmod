import { expect, test } from 'bun:test'
import { slashCommand } from '../../src/jobs/slash-command.js'
import { CommandOutput, defineMod } from '../../src/mod.js'
import { testMod } from '../../src/testing.js'
import { claudeCodeOf, storeOf } from '../../src/testing/claude-code.js'
import { Text } from '../../src/ui/elements.js'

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
  const before = testMod(progress())
  await before.type('/progress')
  const after = testMod(progress())
  for (const [key, value] of storeOf(before)) storeOf(after).set(key, value)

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
