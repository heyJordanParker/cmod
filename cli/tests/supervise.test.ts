import { expect, test } from 'bun:test'
import { supervise, type Spec, type Wake } from '../src/supervise.js'

const specOf = (name: string): Spec => ({ argv: ['claude', name], cwd: '/work', env: {} })

test('a pane keeps its terminal after Claude Code exits, and a keystroke opens the session and runs the spec serve answers with', async () => {
  const ran: string[] = []
  const wakes: Wake[] = [{ isKey: true }, { isKey: true }, { spec: specOf('again') }]
  const opened: number[] = []
  let exits = 0
  const stopped = supervise(specOf('first'), {
    run: async (spec) => {
      ran.push(spec.argv[1] ?? '')
      if (ran.length === 2) throw new Error('done')
      return 0
    },
    nextWake: async () => {
      exits += 1
      return wakes.shift() ?? { isKey: true }
    },
    reopen: async () => void opened.push(exits),
    report: () => undefined,
  })
  await expect(stopped).rejects.toThrow('done')

  expect(ran).toEqual(['first', 'again'])
  expect(opened.length).toBe(2)
})

test.failing('a pane runs the spec serve sends while the keystroke that asked for it waits for open to answer', async () => {
  const ran: string[] = []
  const wakes: Wake[] = [{ isKey: true }, { isKey: true }, { spec: specOf('again') }]
  let opened = 0
  const stopped = supervise(specOf('first'), {
    run: async (spec) => {
      ran.push(spec.argv[1] ?? '')
      if (ran.length === 2) throw new Error('done')
      return 0
    },
    nextWake: async () => wakes.shift() ?? { isKey: true },
    reopen: () => {
      opened += 1
      return new Promise<void>(() => undefined)
    },
    report: () => undefined,
  })
  const outcome = await Promise.race([stopped.then(() => 'returned', (error: Error) => error.message), Bun.sleep(300).then(() => 'stuck')])

  expect([outcome, ran, opened]).toEqual(['done', ['first', 'again'], 1])
})
