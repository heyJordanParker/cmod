import { expect, setDefaultTimeout, test } from 'bun:test'
import { spawningTestLimitMs } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)

// The trial of a release reads these from macOS, so they run only there.
const notMac = process.platform !== 'darwin'

const workerCode = (work: string) => `URL.createObjectURL(new Blob([${JSON.stringify(`self.onmessage = () => { ${work}; postMessage('done') }; postMessage('ready')`)}]))`
const spin = (ms: number) => `const from = performance.now(); while (performance.now() - from < ${ms});`

// A program that starts its workers, then does its work when it is asked, and says when it has.
async function spentBy(program: string) {
  const { spentOn } = await import('../../.claude/skills/release/work.js')
  const child = Bun.spawn([process.execPath, '-e', `const started = (url, name) => new Promise((ready) => { const worker = new Worker(url, { name }); worker.onmessage = () => ready(worker) }); ${program}; process.stdin.once('data', async () => { await work(); console.log('done') }); console.log('ready')`], { stdin: 'pipe', stdout: 'pipe' })
  const printed = child.stdout.getReader()
  await printed.read()
  const spent = await spentOn(child.pid, async () => {
    void child.stdin.write('go')
    void child.stdin.flush()
    await printed.read()
  })
  child.kill('SIGKILL')
  return spent
}

const answeredBy = (name: string) => `const worker = await started(${workerCode(spin(1000))}, '${name}'); const work = () => new Promise((done) => { worker.onmessage = done; worker.postMessage('go') })`

test.skipIf(notMac)('a main thread that blocks beside busy background workers is waiting', async () => {
  const spent = await spentBy(`for (let each = 0; each < 4; each++) (await started(${workerCode('for (;;);')}, 'background')).postMessage('go'); const work = () => Bun.sleepSync(1000)`)

  expect(spent.waitMs).toBeGreaterThan(800)
})

test.skipIf(notMac)('a main thread that waits for the worker that reads the index does not wait, and that work counts', async () => {
  const spent = await spentBy(answeredBy('index reads'))

  expect(spent.waitMs).toBeLessThan(200)
  expect(spent.cpuMs).toBeGreaterThan(50)
})

test.skipIf(notMac)('a main thread that waits for the worker that writes the index is waiting, also while that worker runs', async () => {
  const spent = await spentBy(answeredBy('index writes'))

  expect(spent.waitMs).toBeGreaterThan(800)
})

test.skipIf(notMac)('a failed step is named by the longest step of the lines cmod serve wrote for it', async () => {
  const { longestStep } = await import('../../.claude/skills/release/work.js')
  const log = 'cmod serve: 2026-12-26T00:00:00.000Z list of sessions took 14100 ms: harnesses 12 ms, roles 14000 ms, agent read by itself 40 ms in 3\ncmod serve: 2026-12-26T00:00:01.000Z read of session s1 took 3 ms: index getSession 2 ms\n'

  expect(longestStep(log)).toBe('roles 14000 ms')
  expect(longestStep('cmod serve: 2026-12-26T00:00:00.000Z files watch')).toBeUndefined()
})
