import { afterAll, afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Document } from '@cmodjs/core/src/store.js'
import type { Workspace, WorkspaceAnswer, WorkspaceOperation } from '@cmodjs/core/src/workspace.js'
import { cmod, deleteTemporaryHomes, spawningTestLimitMs, startCmod, until } from './cmod.js'
import { connect, coreSource, deviceHome, listsDevices, startProgram, stopAll } from './interfaces-kit.js'

setDefaultTimeout(spawningTestLimitMs)
afterEach(stopAll)
afterAll(deleteTemporaryHomes)

const mac = '11111111-1111-1111-1111-111111111111'
const devbox = '22222222-2222-2222-2222-222222222222'

const first: readonly WorkspaceOperation[] = [
  { type: 'addSpace', space: { id: 'work', name: 'Work', order: 1, folder: '/work', computer: 'mac', mode: '' } },
  { type: 'addTab', tab: { id: 'one', space: 'work', order: 1, name: 'One', tiling: '', root: { id: 'pane-a', session: 'a' } } },
  { type: 'split', pane: { id: 'pane-b', session: 'b' }, beside: 'pane-a', direction: 'row', isBefore: false },
]

const changing = (address: string) => {
  const { client } = connect(address)
  let sent = 0
  return {
    client,
    change: (...operations: readonly WorkspaceOperation[]) => client.request<WorkspaceAnswer>('cmod/Workspace.change', [{ id: `${address}-${(sent += 1)}`, app: 'herdr', operations }]),
  }
}

const layoutOn = async (home: string) => JSON.parse((await cmod(home, 'workspace', '--json')).stdout) as Workspace

const archiveProgram = (log: string) => `import { appendFileSync } from 'node:fs'
import { connect } from '${coreSource}/rpc.ts'
import { provide } from '${coreSource}/mod.ts'
await connect()
const archive = provide('cmod/Archive', {
  archive: (session) => { appendFileSync('${log}', session + '\\n'); archive.tell('Change', { session, isArchived: true }); return null },
  unarchive: () => null,
  archived: () => ['b'],
})
`

test('the Workspace is the same after cmod serve is killed and starts again, and cmod workspace prints it as a tree', async () => {
  const on = await deviceHome('mac', mac)
  await changing(on.address).change(...first)
  const before = await layoutOn(on.home)

  on.serving.child.kill('SIGKILL')
  await on.serving.done
  await startCmod(on.home, 'serve').firstLine()

  expect(before.tabs).toHaveLength(1)
  expect(await layoutOn(on.home)).toEqual(before)
  expect((await cmod(on.home, 'workspace')).stdout).toBe('Work\n  One\n    side by side\n      50%  session  a  [pane-a]\n      50%  session  b  [pane-b]\n')
})

test('a change on one computer is written by the computer that writes the Workspace', async () => {
  const box = await deviceHome('devbox', devbox)
  const on = await deviceHome('mac', mac)
  const { client: boxClient, change } = changing(box.address)
  await change(...first)
  const { client, change: changeHere } = changing(on.address)
  await client.request('cmod/Database.bulkDocs', ['workspace', await boxClient.request<readonly Document[]>('cmod/Database.all', ['workspace'])])
  await listsDevices(on, box)

  const answer = await changeHere({ type: 'split', pane: { id: 'pane-c', session: 'c' }, beside: 'pane-b', direction: 'column', isBefore: false })

  expect(answer.skipped).toEqual([])
  expect(JSON.stringify((await layoutOn(box.home)).tabs)).toContain('pane-c')
  expect(JSON.stringify((await layoutOn(on.home)).tabs)).not.toContain('pane-c')
})

test("cmod workspace close archives a pane's session through the cmod/Archive provider, and a session it already archived leaves its pane", async () => {
  const on = await deviceHome('mac', mac, (home) => ({ 'archive.ts': archiveProgram(join(home, 'archived')), 'bin/archive-provider': `#!/bin/sh\nexec "${process.execPath}" "$HOME/archive.ts"\n` }))
  await changing(on.address).change(...first)
  await startProgram(on.home, 'archive-provider')
  while (JSON.stringify(await layoutOn(on.home)).includes('pane-b')) await Bun.sleep(50)

  const closed = await cmod(on.home, 'workspace', 'close', 'pane-a')
  await until(() => existsSync(join(on.home, 'archived')))
  const missing = await cmod(on.home, 'workspace', 'close', 'pane-a')

  expect([closed.exitCode, closed.stdout, readFileSync(join(on.home, 'archived'), 'utf8')]).toEqual([0, 'Closed 1 pane.\n', 'a\n'])
  expect(await layoutOn(on.home)).toEqual({ spaces: [], tabs: [] })
  expect([missing.exitCode, missing.stderr]).toEqual([1, 'cmod workspace: the Workspace holds no pane pane-a. cmod workspace prints the id of each.\n'])
})
