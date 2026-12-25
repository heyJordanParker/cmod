import { expect, test } from 'bun:test'
import { createProviders, harnessInterface, interfaceMethods } from '../../src/runtime/interfaces.js'

type Timer = { readonly ms: number; readonly run: () => void }

function scripted() {
  const timers: Timer[] = []
  const answers: (() => void)[] = []
  const provided = createProviders({
    name: 'cmod link',
    sessionOf: async (id) => id,
    held: (_label, run) => run(),
    changed: () => undefined,
    report: (error) => {
      throw error
    },
    after: (ms, run) => {
      const timer = { ms, run }
      timers.push(timer)
      return { cancel: () => void timers.splice(timers.indexOf(timer), 1) }
    },
    call: (_to, method) => (method === interfaceMethods.providers ? Promise.resolve({ mods: [], programs: [{ mod: 'cmod-claude-code', program: 'cmod-claude-code' }] }) : new Promise((resolve) => answers.push(() => resolve(null)))),
  })
  const pass = (ms: number) => {
    for (const timer of timers.filter((each) => each.ms <= ms)) timer.run()
  }
  return { provided, answers, pass }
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
