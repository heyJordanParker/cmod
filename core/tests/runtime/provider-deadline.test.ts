import { expect, test } from 'bun:test'
import { createProviders, harnessInterface, interfaceListeners, interfaceMethods, programConnection, providerActs, serveProviders } from '../../src/runtime/interfaces.js'

type Timer = { readonly ms: number; readonly run: () => void }

function testClock() {
  const timers: Timer[] = []
  const after = (ms: number, run: () => void) => {
    const timer = { ms, run }
    timers.push(timer)
    return { cancel: () => void timers.splice(timers.indexOf(timer), 1) }
  }
  const pass = (ms: number) => {
    for (const timer of timers.filter((each) => each.ms <= ms)) timer.run()
  }
  return { after, pass }
}

function scripted() {
  const { after, pass } = testClock()
  const answers: (() => void)[] = []
  const provided = createProviders({
    name: 'cmod link',
    sessionOf: async (id) => id,
    held: (_label, run) => run(),
    changed: () => undefined,
    report: (error) => {
      throw error
    },
    after,
    call: (_to, method) => (method === interfaceMethods.providers ? Promise.resolve({ mods: [], programs: [{ mod: 'cmod-claude-code', program: 'cmod-claude-code' }] }) : new Promise((resolve) => answers.push(() => resolve(null)))),
  })
  return { provided, answers, pass }
}

const adapter = { mod: 'cmod-claude-code', program: 'cmod-claude-code' }

const outcome = (call: Promise<unknown> | undefined) => call?.then(() => 'answered', (error: Error) => error.message)

async function reaches(isDone: () => boolean): Promise<void> {
  for (let tick = 0; tick < 10_000 && !isDone(); tick += 1) await Promise.resolve()
}

function connected() {
  const { after, pass } = testClock()
  const answers: (() => void)[] = []
  const client = {
    notify: () => undefined,
    request: (method: string) => (method === providerActs.providers ? Promise.resolve([adapter]) : new Promise((resolve) => answers.push(() => resolve(null)))),
  } as never
  const report = (error: unknown) => {
    throw error
  }
  const listeners = interfaceListeners({ report })
  const served = serveProviders({ serve: client, listeners, tell: async () => null, sessionCode: () => [], after, report })
  return { client, listeners, served, after, pass, answers }
}

test('a call to an adapter that runs a program of its harness waits as long as cmod serve lets it, and any other call to it ends after 30 s', async () => {
  const { provided, answers, pass } = scripted()
  const [adapter] = (await provided.providers(harnessInterface)) as [Record<string, (...args: unknown[]) => Promise<unknown>>]

  const link = adapter['link']?.({ path: '/work/demo' }).then(() => 'linked', (error: Error) => error.message)
  const plugins = adapter['plugins']?.().then(() => 'listed', (error: Error) => error.message)
  pass(30_000)
  const listed = await plugins
  for (const answer of answers) answer()

  expect([listed, await link]).toEqual([`${harnessInterface}.plugins passed its 30 s deadline`, 'linked'])
})

test('an export and an import of a session wait as long as cmod serve lets them, because they copy every file of the session', async () => {
  const { provided, answers, pass } = scripted()
  const [adapter] = (await provided.providers(harnessInterface)) as [Record<string, (...args: unknown[]) => Promise<unknown>>]

  const exported = adapter['exportSession']?.('s1', { path: '/work/s1.jsonl' }).then(() => 'exported', (error: Error) => error.message)
  const imported = adapter['importSession']?.({ paths: ['/work/s1.jsonl'] }).then(() => 'imported', (error: Error) => error.message)
  const plugins = adapter['plugins']?.().then(() => 'listed', (error: Error) => error.message)
  pass(30_000)
  const listed = await plugins
  for (const answer of answers) answer()

  expect([listed, await exported, await imported]).toEqual([`${harnessInterface}.plugins passed its 30 s deadline`, 'exported', 'imported'])
})

test("a command's whole connection gets the answer of a validate that takes 31 s, and its call to plugins ends after 30 s", async () => {
  const { served, after, pass, answers } = connected()
  const command = createProviders({ name: 'cmod check', sessionOf: async (id) => id, held: (_label, run) => run(), changed: () => undefined, report: () => undefined, after, call: (_to, method, input) => served.answer(method, input, 'cmod check') as Promise<unknown> })
  const [harness] = (await command.providers(harnessInterface)) as [Record<string, (...args: unknown[]) => Promise<unknown>>]

  const validated = outcome(harness['validate']?.({ path: '/work/demo' }))
  const listed = outcome(harness['plugins']?.())
  await reaches(() => answers.length === 2)
  pass(31_000)
  for (const answer of answers) answer()

  expect([await validated, await listed]).toEqual(['answered', `${harnessInterface}.plugins passed its 30 s deadline`])
})

test("a program's connection gets the answer of a validate that takes 31 s, and its call to plugins ends after 30 s", async () => {
  const { client, listeners, served, after, pass, answers } = connected()
  const connection = programConnection({ client, listeners, served, after })

  const validated = outcome(connection.call(harnessInterface, 'validate', [{ path: '/work/demo' }]))
  const listed = outcome(connection.call(harnessInterface, 'plugins', []))
  pass(31_000)
  for (const answer of answers) answer()

  expect([await validated, await listed]).toEqual(['answered', `${harnessInterface}.plugins passed its 30 s deadline`])
})
