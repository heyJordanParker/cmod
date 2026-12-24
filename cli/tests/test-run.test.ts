import { afterAll, expect, test } from 'bun:test'
import { readdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { capture } from '../src/process.js'
import { cmod, cmodWith, deleteTemporaryHomes, temporaryHome } from './cmod.js'

afterAll(deleteTemporaryHomes)

const processesNaming = async (home: string) => (await capture(['ps', '-axo', 'pid=,command='])).stdout.split('\n').filter((line) => line.includes(home))

test('a cmod serve that a command starts in a test ends within 5 seconds of its test run being killed with SIGKILL', async () => {
  const run = Bun.spawn([process.execPath, join(import.meta.dir, 'killed-run.ts')], { stdout: 'pipe', stderr: 'inherit' })
  const reader = run.stdout.getReader()
  const home = new TextDecoder().decode((await reader.read()).value).trim()
  try {
    expect((await processesNaming(home)).some((line) => line.includes(' serve'))).toBe(true)

    run.kill('SIGKILL')
    await run.exited
    const until = Date.now() + 5000
    let left = await processesNaming(home)
    while (left.length > 0 && Date.now() < until) {
      await Bun.sleep(200)
      left = await processesNaming(home)
    }

    expect(left).toEqual([])
  } finally {
    await rm(home, { recursive: true, force: true })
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
