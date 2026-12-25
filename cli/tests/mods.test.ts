import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { open, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { ModRow } from '@cmodjs/core/src/plugins.js'
import { ifMissing } from '../src/files.js'
import { capture } from '../src/process.js'
import { cmod, deleteTemporaryHomes, procStartOf, recordedRunning, serveChanges, servedAdapter, servedChanges, spawningTestLimitMs, startCmod, temporaryHome, writeFiles, writeLinked } from './cmod.js'

setDefaultTimeout(spawningTestLimitMs)
afterAll(deleteTemporaryHomes)

const manifestsAt = (version: string) => ({
  '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version }),
  'package.json': JSON.stringify({ name: 'demo', version, cmod: { hotkeys: { open: { title: 'Open demo', default: 'meta+9' } } } }),
})

const demo = {
  ...manifestsAt('0.1.0'),
  'hooks/hooks.json': JSON.stringify({ modules: ['./register.js'] }),
  'hooks/register.js': 'export function register() {}\n',
}

async function linkedHome() {
  const home = await temporaryHome()
  const root = join(home, 'Developer/demo-checkout')
  await writeFiles(root, demo)
  await writeLinked(home, root)
  await writeFiles(home, { '.local/share/cmod/records/.keep': '' })
  await sessionIn(home)
  return { home, root }
}

async function sessionIn(home: string): Promise<void> {
  await servedAdapter(home)
  await recordedRunning(home, { '.claude/sessions/1.json': JSON.stringify({ pid: process.pid, sessionId: 'here', cwd: home, procStart: await procStartOf(process.pid), startedAt: Date.now() }) }, 1)
}

const claudeHoldingDemo = `#!/bin/sh
enabled=true
[ -e "$HOME/demo-off" ] && enabled=false
case "$*" in
  "plugin list --json") printf '[{"id":"demo@market","version":"0.1.0","scope":"user","enabled":%s,"installPath":"%s"}]' $enabled "$HOME/demo" ;;
  "plugin disable demo@market --json") touch "$HOME/demo-off" && mv "$HOME/hold-next" "$HOME/plugins-held" && echo '{"outcome":"ok"}' ;;
  "plugin marketplace list --json") echo '[]' ;;
  *) exit 1 ;;
esac
`

const claudeHoldingCmod = `#!/bin/sh
case "$*" in
  "plugin list --json") printf '[{"id":"cmod@cmod","version":"1.0.0","scope":"user","enabled":true,"installPath":"%s"}]' "$HOME/cmod-plugin" ;;
  "plugin marketplace list --json") echo '[]' ;;
  *) exit 1 ;;
esac
`

async function listed(home: string, mod = 'demo@'): Promise<ModRow> {
  const { stdout, stderr, exitCode } = await cmod(home, 'list', '--json')
  if (exitCode !== 0) throw new Error(stderr)
  const row = (JSON.parse(stdout) as ModRow[]).find((each) => each.name.startsWith(mod))
  if (row === undefined) throw new Error(`cmod list has no ${mod} in ${stdout}`)
  return row
}

const asked = async (home: string) => (await readFile(join(home, 'plugins-calls'), 'utf8').catch(ifMissing(''))).length

test('a save in a linked checkout shows in the list of mods with no plugins call of the harness, and a new version asks it once', async () => {
  const { home, root } = await linkedHome()
  expect((await listed(home)).changedAt).toBe(null)
  const changed = await serveChanges(home).listen('cmod/Mods')
  const watching = startCmod(home, 'watch')
  await watching.waitForOutput(`cmod watch: watching ${root}`)
  const before = await asked(home)
  await capture(['mkfifo', join(home, 'plugins-held')])

  await writeFiles(root, { 'hooks/register.js': 'export function register() { return }\n' })
  await changed()

  expect((await listed(home)).changedAt).not.toBe(null)
  expect(await asked(home)).toBe(before)

  await rm(join(home, 'plugins-held'))
  await writeFiles(root, manifestsAt('0.2.0'))
  await changed()

  expect((await listed(home)).version).toBe('0.2.0')
  expect(await asked(home)).toBe(before + 1)
  watching.child.kill()
})

test('while the harness answers a change, the list of mods answers at once, asks it once, and cmod disable ends with the new list', async () => {
  const home = await temporaryHome()
  await writeFiles(join(home, 'demo'), demo)
  await writeFiles(home, { 'bin/claude': claudeHoldingDemo })
  await capture(['mkfifo', join(home, 'hold-next')])
  await sessionIn(home)
  expect((await listed(home)).isEnabled).toBe(true)
  const client = serveChanges(home)
  const before = await asked(home)

  const holding = open(join(home, 'hold-next'), 'w')
  let isDisabled = false
  const disabling = cmod(home, 'disable', 'demo').finally(() => void (isDisabled = true))
  const held = await holding
  const reads = await Promise.all(Array.from({ length: 40 }, () => client.tell('cmod/Mods', 'list', [home]) as Promise<readonly ModRow[]>))

  expect(reads.map((rows) => rows.filter((row) => row.name !== 'cmod-claude-code').map((row) => row.isEnabled))).toEqual(Array.from({ length: 40 }, () => [true]))
  expect(isDisabled).toBe(false)
  await rm(join(home, 'plugins-held'))
  await held.close()
  expect((await disabling).exitCode).toBe(0)
  expect((await listed(home)).isEnabled).toBe(false)
  expect(await asked(home)).toBe(before + 2)
})

const store = (home: string, path: string) => join(home, '.local/share/cmod', path)

test('a script reads whether each mod is on, linked, or removed, its hotkeys and web apps, and each notice as it comes and goes', async () => {
  const { home } = await linkedHome()
  const id = 'demo@Developer-linked'
  const client = serveChanges(home)
  const told = (part: string) => client.tell('cmod/Store', 'changed', [part])
  const rows = async () => (await client.tell('cmod/Mods', 'list', [home])) as readonly ModRow[]
  const row = async (name: string) => (await rows()).find((each) => each.name === name)
  expect((await cmod(home, 'hotkeys', 'set', 'demo', 'open', 'ctrl+o')).exitCode).toBe(0)
  await writeFiles(home, {
    '.local/share/cmod/tailnet/demo/web.json': JSON.stringify({ port: 8444, url: 'https://mac.tail.ts.net:8444/', reason: null }),
    '.local/share/cmod/tailnet/demo/other.json': JSON.stringify({ port: null, url: null, reason: 'HTTPS is off on your tailnet.' }),
    '.local/share/cmod/build-failures.json': JSON.stringify({ demo: 'hooks/register.js does not bundle' }),
    '.local/share/cmod/plugins-off.json': JSON.stringify({ reason: 'tried', off: [{ name: id, state: 'Claude Code turned it off: it needs a newer cmod' }] }),
    '.local/share/cmod/records/gone.json': JSON.stringify({ name: 'gone', version: '1.0.0', root: join(home, 'gone'), installedAt: new Date().toISOString(), scriptsSha256: '', uninstall: store(home, 'uninstall/gone/uninstall.sh'), program: null }),
    '.local/share/cmod/uninstall/gone/uninstall.sh': 'echo "brew is missing" >&2\nexit 1\n',
  })
  await told('buildFailures')

  expect(await row(id)).toMatchObject({
    isLinked: true,
    isRemoved: false,
    hotkeys: [{ name: 'open', title: 'Open demo', combo: 'ctrl+o', default: 'meta+9' }],
    webApps: [{ program: 'other', url: null, reason: 'HTTPS is off on your tailnet.' }, { program: 'web', url: 'https://mac.tail.ts.net:8444/', reason: null }],
    changedAt: null,
    buildError: 'hooks/register.js does not bundle',
    needsCmod: 'Claude Code turned it off: it needs a newer cmod',
    uninstallError: null,
  })
  expect(await row('gone')).toMatchObject({ isEnabled: false, isRemoved: true, uninstallError: null })

  expect((await cmod(home, 'teardown', 'gone')).exitCode).toBe(1)

  expect((await row('gone'))?.uninstallError).toBe(`The uninstall step of gone exited 1: brew is missing. Fix ~/.local/share/cmod/uninstall/gone/uninstall.sh, then run cmod teardown gone.`)

  await writeFiles(home, { '.local/share/cmod/uninstall/gone/uninstall.sh': 'exit 0\n' })
  await rm(store(home, 'build-failures.json'))
  await writeFiles(home, { '.local/share/cmod/plugins-off.json': JSON.stringify({ reason: '', off: [] }) })
  await told('buildFailures')
  expect((await cmod(home, 'teardown', 'gone')).exitCode).toBe(0)

  expect(await row('gone')).toBeUndefined()
  expect(await row(id)).toMatchObject({ buildError: null, needsCmod: null })
})

test('the list of mods shows the address of a web app while it runs, and none once it stops', async () => {
  const { home } = await linkedHome()
  await writeFiles(home, { 'bin/web-server': '#!/bin/sh\necho "127.0.0.1:$CMOD_PORT"\nwhile :; do sleep 0.1; done\n' })
  expect((await listed(home)).webApps).toEqual([])
  const changed = await serveChanges(home).listen('cmod/Mods')

  const holder = startCmod(home, 'program', 'demo', '--web-app', '--port', '8444', '--no-wait', '--', 'web-server')
  await changed()

  expect((await listed(home)).webApps).toEqual([{ program: 'web-server', url: 'https://computer.example.ts.net:8444/', reason: null }])
  holder.child.kill()
  await holder.done
  expect((await listed(home)).webApps).toEqual([{ program: 'web-server', url: null, reason: null }])
})

test('the list of mods shows where cmod serve put its API on your tailnet, and that it took it off', async () => {
  const home = await temporaryHome()
  await writeFiles(home, { 'bin/claude': claudeHoldingCmod, 'cmod-plugin/.claude-plugin/plugin.json': JSON.stringify({ name: 'cmod', version: '1.0.0' }) })
  const serve = await servedChanges(home)
  await sessionIn(home)
  const webApps = async () => (await listed(home, 'cmod@')).webApps
  expect(await webApps()).toEqual([])
  const turnApi = async (servesApi: boolean, done: string) => {
    await writeFiles(home, { '.local/share/cmod/preferences.json': JSON.stringify({ servesApi }) })
    await serve.tell('cmod/Store', 'changed', ['preferences'])
    await serve.serving.waitForOutput(done)
  }

  await turnApi(true, 'serves its API to your tailnet at')

  expect(await webApps()).toEqual([{ program: 'api', url: 'https://computer.example.ts.net:8443/', reason: null }])

  await turnApi(false, 'took its API off your tailnet')

  expect(await webApps()).toEqual([{ program: 'api', url: null, reason: null }])
  serve.serving.child.kill('SIGTERM')
  await serve.serving.done
})
