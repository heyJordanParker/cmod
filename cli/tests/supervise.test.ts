import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { temporaryHome, until } from './cmod.js'
import { paneWakes, resumeReport, supervise, supervisorSocket, wakeSupervisor, type Spec, type Wake } from '../src/supervise.js'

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

test('a waiting pane runs a start command of 400,000 bytes, and stays open for the next one after a line that is no command', async () => {
  const home = await temporaryHome()
  const socket = join(home, '.local/share/cmod/supervisors/s1.sock')
  const run = `import { runPane } from ${JSON.stringify(join(import.meta.dir, '../src/supervise.js'))}; await runPane('s1', undefined, async () => undefined)`
  const pane = Bun.spawn([process.execPath, '-e', run], { env: { ...process.env, HOME: home, HC_TERMINAL_ID: 't9' }, stdin: 'pipe', stdout: 'ignore', stderr: 'ignore' })
  await until(() => existsSync(socket))
  const command = (texts: readonly string[], file: string) => `${JSON.stringify({ argv: ['/bin/sh', '-c', 'to=$1; shift; printf %s "$@" > "$to"', 'sh', join(home, file), ...texts], cwd: home, env: {} })}\n`
  const answered = async (line: string) => {
    const answer = Promise.withResolvers<string>()
    let left = Buffer.from(line)
    const write = (to: { write(data: Uint8Array): number }) => void (left = left.subarray(to.write(left)))
    const sender = await Bun.connect({ unix: socket, socket: { open: write, drain: write, data: (_, data) => answer.resolve(String(data)), close: () => answer.resolve('closed') } })
    const said = await answer.promise
    sender.end()
    return said
  }

  const broken = await answered('{"argv": ["claude\n')
  const long = await answered(command(Array.from({ length: 4 }, () => 'x'.repeat(100_000)), 'long'))
  await until(() => existsSync(join(home, 'long')))
  pane.kill()
  await pane.exited

  expect([broken, long]).toEqual(['closed', '{"terminal":"t9"}\n'])
  expect((await readFile(join(home, 'long'), 'utf8')).length).toBe(400_000)
})

test('a pane still open from cmod 33.6.0, which reads one 8,192-byte chunk as the whole start command, starts a session whose command is longer', async () => {
  const home = await temporaryHome()
  const before = process.env['XDG_DATA_HOME']
  process.env['XDG_DATA_HOME'] = home
  try {
    const socket = supervisorSocket('s1')
    await mkdir(dirname(socket), { recursive: true })
    const read: Spec[] = []
    const pane = Bun.listen({
      unix: socket,
      socket: {
        data(sender, data) {
          read.push(JSON.parse(String(data)) as Spec)
          sender.write(`${JSON.stringify({ terminal: 't9' })}\n`)
        },
      },
    })
    const prompt = `it's "$HOME"\n${'x'.repeat(40_000)}`
    const terminal = await wakeSupervisor('s1', { argv: ['/bin/sh', '-c', 'printf %s "$1"', 'sh', prompt], cwd: home, env: {} })
    pane.stop(true)
    const ran = Bun.spawnSync([...(read[0]?.argv ?? [])], { cwd: home })

    expect([terminal, read.length, String(ran.stdout) === prompt]).toEqual(['t9', 1, true])
  } finally {
    if (before === undefined) delete process.env['XDG_DATA_HOME']
    else process.env['XDG_DATA_HOME'] = before
  }
})
