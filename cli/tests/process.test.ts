import { expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawningTestLimitMs } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)

test('a process whose designated parent ended before it loaded, so Bun reports the init process as its parent from the start, ends at its first parent check', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'cmod-parent-'))
  const helper = join(folder, 'helper.ts')
  await writeFile(
    helper,
    `while (process.ppid !== 1) await new Promise((resolve) => setImmediate(resolve))
const { whenParentEnds } = await import(${JSON.stringify(join(import.meta.dir, '../src/process.ts'))})
whenParentEnds(() => {
  console.log('ended')
  process.exit(0)
})
setTimeout(() => {
  console.log('stayed')
  process.exit(9)
}, 4000)
`,
  )
  const gone = Bun.spawn(['/bin/sh', '-c', 'exit 0'])
  await gone.exited
  const started = Bun.spawn(['/bin/sh', '-c', `${JSON.stringify(process.execPath)} ${JSON.stringify(helper)} &`], { env: { ...process.env, CMOD_PARENT_PID: String(gone.pid) }, stdout: 'pipe' })

  expect((await new Response(started.stdout).text()).trim()).toBe('ended')
})

const subreaper = `import { dlopen } from 'bun:ffi'
const { symbols } = dlopen('libc.so.6', { prctl: { args: ['i32', 'u64', 'u64', 'u64', 'u64'], returns: 'i32' } })
symbols.prctl(36, 1, 0, 0, 0)
const started = Bun.spawn(['/bin/sh', '-c', process.argv[2]!], { env: { ...process.env, ADOPTER: String(process.pid) }, stdout: 'pipe' })
process.stdout.write(await new Response(started.stdout).text())
`

test.skipIf(process.platform !== 'linux')('a process whose designated parent ended before it loaded ends also when a subreaper adopts it, and one that a shell of that parent runs stays', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'cmod-parent-'))
  const helper = join(folder, 'helper.ts')
  const adopting = join(folder, 'subreaper.ts')
  await writeFile(adopting, subreaper)
  await writeFile(
    helper,
    `while (process.argv[2] === 'adopted' && process.ppid !== Number(process.env.ADOPTER)) await new Promise((resolve) => setImmediate(resolve))
const { whenParentEnds } = await import(${JSON.stringify(join(import.meta.dir, '../src/process.ts'))})
whenParentEnds(() => {
  console.log('ended')
  process.exit(0)
})
setTimeout(() => {
  console.log('stayed')
  process.exit(9)
}, 4000)
`,
  )
  const run = `${JSON.stringify(process.execPath)} ${JSON.stringify(helper)}`
  const under = async (command: string, env: Record<string, string> = {}) => (await new Response(Bun.spawn([process.execPath, adopting, command], { env: { ...process.env, ...env }, stdout: 'pipe' }).stdout).text()).trim()
  const gone = Bun.spawn(['/bin/sh', '-c', 'exit 0'])
  await gone.exited

  expect(await Promise.all([under(`CMOD_PARENT_PID=$$ ${run} adopted &`), under(`${run} inherited; true`, { CMOD_PARENT_PID: String(gone.pid) })])).toEqual(['ended', 'stayed'])
})
