import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { machineOfDevice, pidOfTerminal, stopTerminal, terminalOfPid, terminalsOfPids } from '../src/herdr.js'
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

test('a pane supervisor owns its terminal for the Claude Code child it runs, so a release stops the child and keeps the terminal, and an end kills the terminal', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'pane-'))
  const kills = join(folder, 'kills')
  await mkdir(join(folder, 'bin'))
  const hc = join(folder, 'bin', 'hc')
  await writeFile(hc, `#!/bin/sh\nread -r line\ncase "$line" in *terminal.kill*) echo "$line" >> "${kills}"; echo '{"jsonrpc":"2.0","id":1,"result":{}}' ;; *) cat "${folder}/list" ;; esac\n`)
  await chmod(hc, 0o755)
  const terminal = { address: 't7', pid: process.pid, foreground: { pid: process.pid }, argv: ['cmod', 'sessions', 'run', 'pane', '--', 'claude'] }
  await writeFile(join(folder, 'list'), JSON.stringify({ jsonrpc: '2.0', id: 1, result: { terminals: [terminal] } }))
  const claude = Bun.spawn(['sleep', '30'])
  const path = process.env['PATH']
  process.env['PATH'] = `${join(folder, 'bin')}:${path}`
  try {
    const owned = await terminalsOfPids([claude.pid])
    const released = await stopTerminal(claude.pid, true)
    const keptAfterRelease = existsSync(kills)
    const ended = await stopTerminal(claude.pid, false)

    expect([owned.get(claude.pid), released, keptAfterRelease, ended]).toEqual(['t7', false, false, true])
    expect(await readFile(kills, 'utf8')).toContain('"terminal":"t7"')
    expect(await pidOfTerminal('t7')).toBeUndefined()
  } finally {
    process.env['PATH'] = path
    claude.kill()
  }
})

test("a release stops the Claude Code process of a pane whose terminal is its own shell and never kills that terminal, so the pane keeps its last screen", async () => {
  const folder = await mkdtemp(join(tmpdir(), 'pane-'))
  const kills = join(folder, 'kills')
  await mkdir(join(folder, 'bin'))
  const hc = join(folder, 'bin', 'hc')
  await writeFile(hc, `#!/bin/sh\nread -r line\ncase "$line" in *terminal.kill*) echo "$line" >> "${kills}"; echo '{"jsonrpc":"2.0","id":1,"result":{}}' ;; *) cat "${folder}/list" ;; esac\n`)
  await chmod(hc, 0o755)
  const claude = Bun.spawn(['sleep', '30'])
  const terminal = { address: 't3tr', pid: process.pid, foreground: { pid: claude.pid }, argv: ['zsh'] }
  await writeFile(join(folder, 'list'), JSON.stringify({ jsonrpc: '2.0', id: 1, result: { terminals: [terminal] } }))
  const path = process.env['PATH']
  process.env['PATH'] = `${join(folder, 'bin')}:${path}`
  try {
    const idle = await stopTerminal(claude.pid, true)

    expect([idle, existsSync(kills)]).toEqual([false, false])
  } finally {
    process.env['PATH'] = path
    claude.kill()
  }
})

test("a session's terminal is the pane of the cmod sessions run supervisor that runs its Claude Code child, so cmod terminal screen and press find it", async () => {
  const folder = await mkdtemp(join(tmpdir(), 'pane-'))
  await mkdir(join(folder, 'bin'))
  const hc = join(folder, 'bin', 'hc')
  await writeFile(hc, `#!/bin/sh\nread -r line\ncat "${folder}/list"\n`)
  await chmod(hc, 0o755)
  const terminal = { address: 't74g', pid: process.pid, foreground: { pid: process.pid }, argv: ['cmod', 'sessions', 'run', 'pane', '--', 'claude'] }
  await writeFile(join(folder, 'list'), JSON.stringify({ jsonrpc: '2.0', id: 1, result: { terminals: [terminal] } }))
  const claude = Bun.spawn(['sleep', '30'])
  const path = process.env['PATH']
  process.env['PATH'] = `${join(folder, 'bin')}:${path}`
  try {
    expect(await terminalOfPid(claude.pid)).toBe('t74g')
  } finally {
    process.env['PATH'] = path
    claude.kill()
  }
})

test('a device is the herdr-core machine whose name or host it carries, so devbox is the machine for the device dev-nbg-1', () => {
  const machines = [{ name: 'devbox', host: 'dev-nbg-1' }, { name: 'mac-studio', host: 'jordans-mac-studio' }]
  expect(machineOfDevice(machines, 'dev-nbg-1')).toBe('devbox')
  expect(machineOfDevice(machines, 'mac-studio')).toBe('mac-studio')
  expect(machineOfDevice(machines, 'Jordans-Mac-Studio')).toBe('mac-studio')
  expect(machineOfDevice(machines, 'elsewhere')).toBeUndefined()
})
