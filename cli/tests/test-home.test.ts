import { expect, test } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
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

const placesPrograms = (kit: string, folder: string) => `
import { placeProgram } from ${JSON.stringify(kit)}

const folder = ${JSON.stringify(folder)}
process.stdout.write('ready')
for await (const round of console) {
  placeProgram(folder + '/' + process.pid + '-' + round, '#!/bin/sh\\n# ' + round + '\\n', folder + '/kept')
  process.stdout.write('placed')
}
`

test('processes that place the same new program at the same moment all succeed, and share one copy', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'place.ts': placesPrograms(join(import.meta.dir, 'cmod.ts'), home) })
  const runs = Array.from({ length: 8 }, () => spawned([process.execPath, join(home, 'place.ts')], { cwd: join(import.meta.dir, '..'), stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' }))
  const answers = runs.map((run) => run.stdout.getReader())
  const allAnswered = async () => (await Promise.all(answers.map((answer) => answer.read()))).every(({ done }) => !done)
  const rounds = Array.from({ length: 100 }, (_, round) => round)
  for (const round of rounds) {
    if (!(await allAnswered())) break
    for (const run of runs) {
      await run.stdin.write(`${round}\n`)
      await run.stdin.flush()
    }
  }
  for (const run of runs) await run.stdin.end()

  expect(await Promise.all(runs.map(async (run) => ((await run.exited) === 0 ? 'placed' : new Response(run.stderr).text())))).toEqual(runs.map(() => 'placed'))
  const copiesOf = (round: number) => new Set(runs.map((run) => statSync(join(home, `${run.pid}-${round}`)).ino)).size
  expect(rounds.filter((round) => copiesOf(round) > 1)).toEqual([])
})

test('a test that ends after its limit leaves the next one away from the home the run started with', async () => {
  const [started, ofTest] = [await temporaryHome(), await temporaryHome()]
  await writeFiles(ofTest, { 'late.test.ts': lateRun(join(import.meta.dir, '../src/history.ts'), join(import.meta.dir, 'history-kit.ts'), ofTest) })
  const env: Record<string, string | undefined> = { ...process.env, HOME: started, XDG_DATA_HOME: undefined, CLAUDE_CONFIG_DIR: undefined }
  const run = spawned([process.execPath, 'test', join(ofTest, 'late.test.ts')], { cwd: join(import.meta.dir, '..'), env, stdout: 'ignore', stderr: 'pipe' })
  const output = await new Response(run.stderr).text()

  expect(output).toContain('1 pass\n 1 fail')
  expect(existsSync(join(started, '.local/share/cmod/history.sqlite'))).toBe(false)
})
