import { afterAll, expect, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { capture } from '../src/process.js'
import { cmod, cmodWith, deleteTemporaryHomes, killProgramsIn, runningIn, startCmod, temporaryHome } from './cmod.js'

afterAll(deleteTemporaryHomes)

async function startedRun(...step: string[]) {
  const run = Bun.spawn([process.execPath, join(import.meta.dir, 'killed-run.ts'), ...step], { stdout: 'pipe', stderr: 'inherit' })
  const output = run.stdout.getReader()
  const home = new TextDecoder().decode((await output.read()).value).trim()
  return { run, home, cleanedUp: () => output.read() }
}

const leftOf = async (home: string) => ({ processes: await runningIn([home]), hasHome: existsSync(home) })

async function removeRun(home: string) {
  await killProgramsIn(home)
  await rm(home, { recursive: true, force: true })
}

test('a cmod serve that a command starts in a test ends within 5 seconds of its test run being killed with SIGKILL, and its home goes', async () => {
  const { run, home, cleanedUp } = await startedRun()
  try {
    expect((await runningIn([home])).some((line) => line.endsWith(' serve'))).toBe(true)

    const killedAt = performance.now()
    run.kill('SIGKILL')
    await cleanedUp()

    expect(performance.now() - killedAt).toBeLessThan(5000)
    expect(await leftOf(home)).toEqual({ processes: [], hasHome: false })
  } finally {
    await removeRun(home)
  }
}, 40_000)

test('a cmod serve that has not taken its lock yet ends with its killed test run', async () => {
  const { run, home, cleanedUp } = await startedRun('before-the-lock')
  const lock = join(home, '.local/share/cmod/serve.lock')
  const pipe = await open(join(lock, '999999999'), 'w')
  try {
    expect(readdirSync(lock)).toEqual(['999999999'])
    expect((await runningIn([home])).some((line) => line.endsWith(' serve'))).toBe(true)

    const killedAt = performance.now()
    run.kill('SIGKILL')
    await cleanedUp()

    expect(performance.now() - killedAt).toBeLessThan(5000)
    expect(await leftOf(home)).toEqual({ processes: [], hasHome: false })
  } finally {
    await removeRun(home)
    await pipe.close()
  }
}, 40_000)

test('the end of a test file ends a cmod serve that has not taken its lock yet', async () => {
  const home = await temporaryHome()
  const lock = join(home, '.local/share/cmod/serve.lock')
  await mkdir(lock, { recursive: true })
  await capture(['mkfifo', join(lock, '999999999')])
  startCmod(home, 'list', '--json')
  const pipe = await open(join(lock, '999999999'), 'w')
  try {
    await deleteTemporaryHomes()

    expect(await leftOf(home)).toEqual({ processes: [], hasHome: false })
  } finally {
    await removeRun(home)
    await pipe.close()
  }
}, 40_000)

test('a test run that ends leaves no home behind, also one it never deleted', async () => {
  const { home, cleanedUp } = await startedRun('ends')
  try {
    await cleanedUp()

    expect(await leftOf(home)).toEqual({ processes: [], hasHome: false })
  } finally {
    await removeRun(home)
  }
}, 40_000)

test('a command that a cmod serve runs, when that serve does not answer, starts no second cmod serve', async () => {
  const home = await temporaryHome()
  const store = join(home, '.local/share/cmod')
  await cmod(home, 'list', '--json')
  const [serving] = readdirSync(join(store, 'serve.lock'))
  await rm(join(store, 'serve.sock'))

  const asked = await cmodWith(home, { CMOD_SERVE: `${serving}:${store}` }, 'list', '--json')

  expect(asked.stderr).toBe(`cmod list: cmod serve ${serving} serves ${store} and does not answer, so no second one starts.\n`)
  expect(asked.exitCode).toBe(1)
  expect(readdirSync(join(store, 'serve.lock'))).toEqual([serving as string])
}, 40_000)
