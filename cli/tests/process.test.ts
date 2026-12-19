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
