import { expect, test } from 'bun:test'
import { slashCommand } from '../../src/jobs/slash-command.js'
import { defineMod, sessions } from '../../src/mod.js'
import { Prompt } from '../../src/session/context/turn/message/prompt.js'
import { engineOf } from '../../src/runtime/engine.js'
import { testMod } from '../../src/testing.js'

const spin = (ms: number) => {
  const until = performance.now() + ms
  while (performance.now() < until);
}

test("a listener that holds the hooks worker past 200 ms without yielding leaves a warning naming its mod and listener, and one that yields leaves none", async () => {
  const tested = testMod(
    defineMod({
      name: 'recall',
      setup() {
        sessions.current.onTurnEnd(() => spin(250))
        sessions.current.onPrompt(async () => {
          await Promise.resolve()
          return undefined
        })
      },
    }),
  )
  await tested.start()

  await tested.add({ type: Prompt, text: 'Find it' })
  await tested.endTurn()
  await tested.settle()

  expect(tested.shown.debug.filter((line) => line.includes('any wait for a busy processor included'))).toEqual([expect.stringMatching(/^recall: onTurnEnd took \d+ ms, any wait for a busy processor included, and every mod's hooks in this session waited\. This time does not show that the mod is slow\. To find out, run this work alone on every input this session gave it, with the data the mod holds, and measure its processor time\.$/)])
})

test("a slash command that holds the hooks worker past 200 ms without yielding leaves a warning naming its mod and the command", async () => {
  const tested = testMod(
    defineMod({
      name: 'recall',
      setup(mod) {
        mod.use(slashCommand({ name: 'slow', description: 'Holds the worker', reply: () => (spin(250), 'done') }))
      },
    }),
  )
  await tested.start()

  await tested.type('/slow')

  expect(tested.shown.debug.filter((line) => line.includes('any wait for a busy processor included'))).toEqual([expect.stringMatching(/^recall: \/slow took \d+ ms, any wait for a busy processor included, and every mod's hooks in this session waited\. This time does not show that the mod is slow\./)])
})

test("a ui.render hook that holds the hooks worker past 200 ms names the component it drew", async () => {
  const tested = testMod(
    defineMod({
      name: 'recall',
      setup(mod) {
        engineOf(mod).router.add('ui.render', (e, next) => (spin(250), next(e)))
      },
    }),
  )
  await tested.start()

  await tested.fire('ui.render', { surface: 'terminal', component: 'AbovePrompt', requestId: 'band', props: { hasSurvey: false }, viewport: { columns: 80, rows: 24 } } as never, { type: 'Text', children: ['>'] } as never)

  expect(tested.shown.debug.filter((line) => line.includes('any wait for a busy processor included'))).toEqual([expect.stringMatching(/^recall: ui\.render AbovePrompt took \d+ ms, any wait for a busy processor included/)])
})
