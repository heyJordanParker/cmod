import { expect, test } from 'bun:test'
import { paneWakes, resumeReport, supervise, type Spec, type Wake } from '../src/supervise.js'

const specOf = (name: string): Spec => ({ argv: ['claude', name], cwd: '/work', env: {} })

test('a pane keeps its terminal after Claude Code exits, and a keystroke opens the session and runs the spec serve answers with', async () => {
  const ran: string[] = []
  const wakes: Wake[] = [{ isKey: true, keys: '' }, { spec: specOf('again') }]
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
      return wakes.shift() ?? { isKey: true, keys: '' }
    },
    reopen: async () => void opened.push(exits),
    report: () => undefined,
  })
  await expect(stopped).rejects.toThrow('done')

  expect(ran).toEqual(['first', 'again'])
  expect(opened.length).toBe(1)
})

test('a pane runs the spec serve sends while the keystroke that asked for it waits for open to answer', async () => {
  const ran: string[] = []
  const wakes: Wake[] = [{ isKey: true, keys: '' }, { isKey: true, keys: '' }, { spec: specOf('again') }]
  let opened = 0
  const stopped = supervise(specOf('first'), {
    run: async (spec) => {
      ran.push(spec.argv[1] ?? '')
      if (ran.length === 2) throw new Error('done')
      return 0
    },
    nextWake: async () => wakes.shift() ?? { isKey: true, keys: '' },
    reopen: () => {
      opened += 1
      return new Promise<void>(() => undefined)
    },
    report: () => undefined,
  })
  const outcome = await Promise.race([stopped.then(() => 'returned', (error: Error) => error.message), Bun.sleep(300).then(() => 'stuck')])

  expect([outcome, ran, opened]).toEqual(['done', ['first', 'again'], 1])
})

test('the keystrokes that wake a released pane are typed into the new Claude Code, never swallowed', async () => {
  const typed: (string | undefined)[] = []
  const wakes: Wake[] = [{ isKey: true, keys: 'h' }, { isKey: true, keys: 'i' }, { spec: specOf('again') }]
  const stopped = supervise(specOf('first'), {
    run: async (spec, keys?: string) => {
      typed.push(keys)
      if (spec.argv[1] === 'again') throw new Error('done')
      return 0
    },
    nextWake: async () => wakes.shift() ?? { isKey: true, keys: '' },
    reopen: async () => undefined,
    report: () => undefined,
  })

  await expect(stopped).rejects.toThrow('done')
  expect(typed).toEqual([undefined, 'hi'])
})

test("a pane declares its resume command to herdr-core in the OSC 7577 report herdr-core's own tests authenticate", () => {
  const report = resumeReport({ argv: ['lazygit'], cwd: '/home/user/src/project', pid: 74877, time: 1795543200, token: 'dummy-token-replace-me' })

  expect(report).toBe('\x1b]7577;pid=74877:time=1795543200:argv=bGF6eWdpdA==:cwd=L2hvbWUvdXNlci9zcmMvcHJvamVjdA==:mac=35cb909805c380336efd3689a125acc774a9dec8422a1d21492ebec06ca758e1\x1b\\')
})

test('a pane started waiting runs nothing first, and runs the spec serve sends', async () => {
  const ran: string[] = []
  const stopped = supervise(undefined, {
    run: async (spec) => {
      ran.push(spec.argv[1] ?? '')
      throw new Error('done')
    },
    nextWake: async () => ({ spec: specOf('woken') }),
    reopen: async () => undefined,
    report: () => undefined,
  })

  await expect(stopped).rejects.toThrow('done')
  expect(ran).toEqual(['woken'])
})

test("a pane draws its card once Claude Code exits, before it waits for a key", async () => {
  const events: string[] = []
  const stopped = supervise(specOf('first'), {
    run: async () => {
      events.push('run')
      return 0
    },
    nextWake: async () => {
      events.push('wait')
      throw new Error('done')
    },
    reopen: async () => undefined,
    report: () => undefined,
    exited: async () => void events.push('card'),
  })

  await expect(stopped).rejects.toThrow('done')
  expect(events).toEqual(['run', 'card', 'wait'])
})

test('a spec serve sends while the pane\'s program still runs never runs: once the program exits, the pane asks serve to open the session again', () => {
  let isRunning = true
  const wakes = paneWakes(() => isRunning)
  wakes.arrive(specOf('sent on 12-19, with a retired model'))
  isRunning = false

  expect(wakes.next()).toEqual({ isKey: true, keys: '' })
  wakes.arrive(specOf('fresh'))
  expect(wakes.next()).toEqual({ spec: specOf('fresh') })
  expect(wakes.next()).toBeUndefined()
})
