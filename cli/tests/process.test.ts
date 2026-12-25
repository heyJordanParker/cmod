import { expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { callerAccount } from '../src/process.js'
import { spawningTestLimitMs } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)

async function adoptedByInit(): Promise<(designatedParent: number) => Promise<string>> {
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
  return async (designatedParent) => {
    const started = Bun.spawn(['/bin/sh', '-c', `${JSON.stringify(process.execPath)} ${JSON.stringify(helper)} &`], { env: { ...process.env, CMOD_PARENT_PID: String(designatedParent) }, stdout: 'pipe' })
    return (await new Response(started.stdout).text()).trim()
  }
}

test('a process whose designated parent ended before it loaded, so Bun reports the init process as its parent from the start, ends at its first parent check', async () => {
  const under = await adoptedByInit()
  const gone = Bun.spawn(['/bin/sh', '-c', 'exit 0'])
  await gone.exited

  expect(await under(gone.pid)).toBe('ended')
})

test('a process whose designated parent ended and is not yet collected ends too, and one whose designated parent still runs stays', async () => {
  const under = await adoptedByInit()
  const holder = Bun.spawn(['/bin/sh', '-c', 'true & echo $!; exec cat'], { stdin: 'pipe', stdout: 'pipe' })
  const uncollected = Number(new TextDecoder().decode((await holder.stdout.getReader().read()).value).trim())

  const outcomes = await Promise.all([under(uncollected), under(holder.pid)])
  holder.kill()

  expect(outcomes).toEqual(['ended', 'stayed'])
})

test('a command acts as the session it runs in, else the account its schedule names, else the person only where someone types', () => {
  expect([
    callerAccount({ CLAUDE_CODE_SESSION_ID: 'lead', CMOD_AS: 'app+schedule' }, true),
    callerAccount({ CMOD_AS: 'app+schedule' }, false),
    callerAccount({}, true),
    callerAccount({}, false),
  ]).toEqual([{ account: 'person+lead' }, { account: 'app+schedule' }, { account: 'person', by: 'type' }, undefined])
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
