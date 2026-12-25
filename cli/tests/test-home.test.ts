import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { spawned, temporaryHome, writeFiles } from './cmod.js'

const lateRun = (history: string, kit: string, home: string) => `
import { test } from 'bun:test'
import { openIndex } from ${JSON.stringify(history)}
import { inHome } from ${JSON.stringify(kit)}

let release
let ended
const held = new Promise((resolve) => (release = resolve))

test('ends after its limit', async () => {
  ended = inHome(${JSON.stringify(home)}, () => held)
  await ended
}, 50)

test('opens an index late', async () => {
  await inHome(${JSON.stringify(home)}, async () => {
    release()
    await ended
    const index = openIndex()
    await index.indexSessions()
    await index.close()
  })
})
`

test('a test that ends after its limit leaves the next one away from the home the run started with', async () => {
  const [started, ofTest] = [await temporaryHome(), await temporaryHome()]
  await writeFiles(ofTest, { 'late.test.ts': lateRun(join(import.meta.dir, '../src/history.ts'), join(import.meta.dir, 'history-kit.ts'), ofTest) })
  const env: Record<string, string | undefined> = { ...process.env, HOME: started, XDG_DATA_HOME: undefined, CLAUDE_CONFIG_DIR: undefined }
  const run = spawned([process.execPath, 'test', join(ofTest, 'late.test.ts')], { cwd: join(import.meta.dir, '..'), env, stdout: 'ignore', stderr: 'pipe' })
  const output = await new Response(run.stderr).text()

  expect(output).toContain('1 pass\n 1 fail')
  expect(existsSync(join(started, '.local/share/cmod/history.sqlite'))).toBe(false)
})
