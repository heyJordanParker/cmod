import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { cmod, deleteTemporaryHomes, spawningTestLimitMs, startCmodWith, temporaryHome, writeFiles } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const hashOf = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')

async function serveOnce(home: string, env: Record<string, string> = {}) {
  const serving = startCmodWith(home, env, 'serve')
  await serving.firstLine()
  serving.child.kill()
  return (await serving.done).stderr
}

async function placedByAnOlderCmod(home: string) {
  const folder = join(home, '.config/herdr-app/mods/cmod')
  const files = { 'main.js': 'export default class CmodDock {}\n', 'panel.js': 'export const panel = {}\n', 'mod.json': '{}\n' }
  await writeFiles(home, Object.fromEntries(Object.entries(files).map(([name, text]) => [`.config/herdr-app/mods/cmod/${name}`, text])))
  await writeFiles(home, { '.local/share/cmod/herdr.json': `${JSON.stringify({ [folder]: Object.fromEntries(Object.entries(files).map(([name, text]) => [name, hashOf(text)])) })}\n` })
  return folder
}

test.concurrent('cmod serve removes the Herdr mod an older cmod placed, with the files Herdr wrote beside it, and places none, as cmod-herdr-ui draws every session in Herdr', async () => {
  const home = await temporaryHome()
  const folder = await placedByAnOlderCmod(home)
  await writeFiles(home, { '.config/herdr-app/mods/cmod/gpui-kit.d.ts': '', '.config/herdr-app/mods/cmod/.drawn/a.png': '' })

  await serveOnce(home)

  expect([existsSync(folder), existsSync(join(home, '.config/herdr-app'))]).toEqual([false, true])
  expect(JSON.parse(await readFile(join(home, '.local/share/cmod/herdr.json'), 'utf8'))).toEqual({})
})

test.concurrent('cmod serve places no Herdr mod in a Herdr home it never placed one in', async () => {
  const home = await temporaryHome()
  await mkdir(join(home, '.config', 'herdr-app'), { recursive: true })

  await serveOnce(home)

  expect(existsSync(join(home, '.config/herdr-app/mods/cmod'))).toBe(false)
})

test.concurrent('cmod serve leaves a file in mods/cmod that cmod did not place', async () => {
  const home = await temporaryHome()
  const folder = await placedByAnOlderCmod(home)
  await writeFiles(home, { '.config/herdr-app/mods/cmod/mine.js': 'export default class Mine {}\n' })

  await serveOnce(home)

  expect([existsSync(join(folder, 'main.js')), await readFile(join(folder, 'mine.js'), 'utf8')]).toEqual([false, 'export default class Mine {}\n'])
})

test.concurrent('cmod teardown cmod deletes the Herdr mod an older cmod placed, with the files Herdr wrote beside it', async () => {
  const home = await temporaryHome()
  const folder = await placedByAnOlderCmod(home)
  await writeFiles(home, { '.config/herdr-app/mods/cmod/gpui-kit.d.ts': '' })

  const tornDown = await cmod(home, 'teardown', 'cmod')

  expect([tornDown.exitCode, existsSync(folder)]).toEqual([0, false])
  expect(JSON.parse(await readFile(join(home, '.local/share/cmod/herdr.json'), 'utf8'))).toEqual({})
})
