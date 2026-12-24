import { expect, test } from 'bun:test'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { capture } from '../src/process.js'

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
