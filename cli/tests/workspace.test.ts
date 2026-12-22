import { expect, test } from 'bun:test'
import type { Pane, Space, Tab, WorkspaceChange, WorkspaceOperation } from '@cmodjs/core/src/workspace.js'
import { RpcUnreached } from '@cmodjs/core/src/runtime/rpc.js'
import { openStore, type Database } from '../src/database.js'
import { openWorkspace, workspaceDatabase, type OpenedWorkspace } from '../src/workspace/workspace.js'

const space: Space = { id: 'work', name: 'Work', order: 1, folder: '/work', computer: 'mac', mode: '' }
const pane = (session: string): Pane => ({ id: `pane-${session}`, session })
const tab = (id: string, root: Tab['root'], order = 1): Tab => ({ id, space: 'work', order, name: id, tiling: '', root })
const beside = (session: string, other: string, direction: 'row' | 'column' = 'row'): WorkspaceOperation => ({ type: 'split', pane: pane(session), beside: `pane-${other}`, direction, isBefore: false })

type Mac = { readonly workspace: OpenedWorkspace; readonly database: Database; readonly archived: string[]; readonly heard: string[][]; readonly clock: { ms: number; readonly timers: { at: number; run: () => void }[] } }

const macs = (...names: string[]) => {
  const links = new Set<string>()
  const opened = new Map<string, Mac>()
  const isLinked = (one: string, other: string) => links.has([one, other].sort().join())
  const mac = (name: string, database = openStore(':memory:').create({ name: workspaceDatabase, isReplicated: true })): Mac => {
    const archived: string[] = []
    const heard: string[][] = []
    const clock: Mac['clock'] = { ms: 0, timers: [] }
    const workspace = openWorkspace({
      database,
      here: Promise.resolve({ id: name, name }),
      linkTo: async (computer) => (isLinked(name, computer) ? (change, sent) => (isLinked(name, computer) ? (opened.get(computer) as Mac).workspace.take(change, sent) : Promise.reject(new RpcUnreached('gone'))) : undefined),
      archive: async (session) => void archived.push(session),
      now: () => clock.ms,
      after: (ms, run) => {
        const timer = { at: clock.ms + ms, run }
        clock.timers.push(timer)
        return { cancel: () => void (clock.timers.includes(timer) && clock.timers.splice(clock.timers.indexOf(timer), 1)) }
      },
      changed: ({ spaces, tabs, removed }) => heard.push([...spaces, ...tabs, ...removed].map(({ id }) => id)),
      report: (error) => {
        throw error
      },
    })
    const made = { workspace, database, archived, heard, clock }
    opened.set(name, made)
    return made
  }
  const link = (one: string, other: string) => {
    links.add([one, other].sort().join())
    for (const name of [one, other]) opened.get(name)?.workspace.linksChanged()
  }
  const cut = (one: string, other: string) => {
    links.delete([one, other].sort().join())
    for (const name of [one, other]) opened.get(name)?.workspace.linksChanged()
  }
  return { all: names.map((name) => mac(name)), reopen: (name: string) => mac(name, (opened.get(name) as Mac).database), link, cut }
}

const settled = () => Bun.sleep(1)

const pass = async ({ clock }: Mac, ms: number) => {
  await settled()
  clock.ms += ms
  for (const timer of clock.timers.splice(0).toSorted((one, other) => one.at - other.at)) {
    if (timer.at <= clock.ms) timer.run()
    else clock.timers.push(timer)
  }
  await settled()
}

const copy = (from: Mac, to: Mac) => {
  const changes = from.database.changes()
  const wanted = to.database.revsDiff(changes.map(({ document }) => ({ id: document.id, revisions: [document.revision, ...from.database.conflicts(document.id).map(({ revision }) => revision)] }))).flatMap(({ id, missing }) => missing.map((revision) => ({ id, revision })))
  to.database.bulkDocs(from.database.bulkGet(wanted))
}

const meet = async (one: Mac, other: Mac) => {
  for (let each = 0; each < 4; each += 1) {
    copy(one, other)
    copy(other, one)
    await settled()
  }
}

let changes = 0
const change = (...operations: WorkspaceOperation[]): WorkspaceChange => ({ id: `change-${(changes += 1)}`, app: 'herdr', operations })

const drawn = ({ workspace }: Mac) => {
  const draw = (node: Tab['root']): string => ('children' in node ? `${node.direction}(${node.children.map((child, index) => `${draw(child)} ${Number(node.sizes[index]).toFixed(2)}`).join(', ')})` : 'session' in node ? node.session : 'shell' in node ? 'shell' : 'page')
  return Object.fromEntries(workspace.get().tabs.map((each) => [each.name, draw(each.root)] as const).sort(([one], [other]) => (one < other ? -1 : 1)))
}

const started = async (mac: Mac) => mac.workspace.change(change({ type: 'addSpace', space }, { type: 'addTab', tab: tab('one', pane('a')) }, beside('b', 'a'), beside('c', 'b', 'column')))

test('a tab keeps its splits and sizes when cmod serve opens its store again', async () => {
  const { all: [mac], reopen } = macs('mac')
  if (mac === undefined) throw new Error('one mac')
  await started(mac)
  const split = mac.workspace.get().tabs[0]?.root.id ?? ''
  await mac.workspace.change(change({ type: 'resize', split, sizes: [3, 1] }))

  const again = reopen('mac')

  expect(drawn(again)).toEqual({ one: 'row(a 0.75, column(b 0.50, c 0.50) 0.25)' })
})

test('a pane split beside another takes half of it, a moved pane leaves its tab and joins the other, and a pane alone in its tab takes the tab with it', async () => {
  const { all: [mac] } = macs('mac')
  if (mac === undefined) throw new Error('one mac')
  await started(mac)
  await mac.workspace.change(change(beside('d', 'a'), { type: 'addTab', tab: tab('two', pane('e'), 2) }))
  const before = drawn(mac)

  await mac.workspace.change(change({ type: 'move', pane: 'pane-e', to: { beside: 'pane-c', direction: 'column', isBefore: true } }))
  await mac.workspace.change(change({ type: 'move', pane: 'pane-a', to: { tab: tab('three', pane('a'), 3) } }))

  expect(before).toEqual({ one: 'row(a 0.25, d 0.25, column(b 0.50, c 0.50) 0.50)', two: 'e' })
  expect(drawn(mac)).toEqual({ one: 'row(d 0.33, column(b 0.50, e 0.25, c 0.25) 0.67)', three: 'a' })
})

test('a change sent twice applies once and gets the same answer, and one that names a pane that is gone is skipped by its place', async () => {
  const { all: [mac] } = macs('mac')
  if (mac === undefined) throw new Error('one mac')
  await started(mac)
  const sent = change(beside('d', 'gone'), beside('e', 'a'))

  const first = await mac.workspace.change(sent)
  const second = await mac.workspace.change(sent)

  expect([first.skipped, second, drawn(mac)]).toEqual([[0], first, { one: 'row(a 0.25, e 0.25, column(b 0.50, c 0.50) 0.50)' }])
})

test('closing panes archives each session no other pane shows before the panes leave, and the last pane takes its tab and space', async () => {
  const { all: [mac] } = macs('mac')
  if (mac === undefined) throw new Error('one mac')
  await started(mac)
  await mac.workspace.change(change({ type: 'addTab', tab: tab('two', { id: 'second', session: 'a' }, 2) }))

  await mac.workspace.change(change({ type: 'close', panes: ['pane-a', 'pane-b', 'pane-c'] }))
  const kept = [mac.archived.toSorted(), drawn(mac)]
  await mac.workspace.change(change({ type: 'close', panes: ['second'] }))

  expect(kept).toEqual([['b', 'c'], { two: 'a' }])
  expect([mac.archived.at(-1), mac.workspace.get()]).toEqual(['a', { spaces: [], tabs: [] }])
})

test('an app hears one event for each write, with every space and tab it changed', async () => {
  const { all: [mac] } = macs('mac')
  if (mac === undefined) throw new Error('one mac')
  await started(mac)
  await settled()

  expect(mac.heard).toEqual([['work', 'one']])
})

test("another computer sends its changes to the writer, and both show every one of 20 changes made at once", async () => {
  const { all: [mac, studio], link } = macs('mac', 'studio')
  if (mac === undefined || studio === undefined) throw new Error('two macs')
  await started(mac)
  link('mac', 'studio')
  await meet(mac, studio)

  await Promise.all(Array.from({ length: 20 }, (_, each) => (each % 2 === 0 ? mac : studio).workspace.change(change({ type: 'addTab', tab: tab(`tab-${each}`, pane(`s${each}`), each + 2) }))))
  await meet(mac, studio)

  expect(drawn(studio)).toEqual(drawn(mac))
  expect(Object.keys(drawn(mac))).toHaveLength(21)
})

test('a computer that has had no link to the writer for 10 s writes itself, and the old writer sends its changes there once it is back', async () => {
  const { all: [mac, studio], link, cut } = macs('mac', 'studio')
  if (mac === undefined || studio === undefined) throw new Error('two macs')
  await started(mac)
  link('mac', 'studio')
  await meet(mac, studio)
  cut('mac', 'studio')
  let isDone = false

  const alone = studio.workspace.change(change(beside('d', 'c'))).then(() => (isDone = true))
  await pass(studio, 9_000)
  const early = isDone
  await pass(studio, 1_000)
  await alone
  link('mac', 'studio')
  await meet(mac, studio)
  await mac.workspace.change(change(beside('e', 'd')))
  await meet(mac, studio)

  expect(early).toBe(false)
  expect(Object.values(drawn(mac)).join()).toContain('e')
  expect(drawn(mac)).toEqual(drawn(studio))
  expect(studio.database.get('writer')?.body).toEqual({ computer: 'studio', term: 2 })
})

test('a tab two computers changed while cut off stays on both, one version beside the other, named after its computer, and closing the second one leaves it closed', async () => {
  const { all: [mac, studio], link } = macs('mac', 'studio')
  if (mac === undefined || studio === undefined) throw new Error('two macs')
  await started(mac)
  await meet(mac, studio)
  const late = studio.workspace.change(change(beside('studio', 'a')))
  await pass(studio, 10_000)
  await late
  await mac.workspace.change(change(beside('mac', 'a')))

  link('mac', 'studio')
  await meet(mac, studio)
  const both = drawn(mac)
  const second = mac.workspace.get().tabs.find(({ name }) => name.includes('(from'))
  await mac.workspace.change(change({ type: 'close', panes: ['pane-studio', 'pane-mac', 'pane-a', 'pane-b', 'pane-c'].filter((id) => JSON.stringify(second).includes(`"${id}"`)) }))
  const panes = JSON.stringify(second?.root).match(/"id":"[^"]+","session"/g)?.map((each) => each.slice(6, each.indexOf('",'))) ?? []
  await mac.workspace.change(change({ type: 'close', panes }))
  await meet(mac, studio)

  expect(Object.keys(both)).toHaveLength(2)
  expect(Object.values(both).toSorted()).toEqual(['row(a 0.25, mac 0.25, column(b 0.50, c 0.50) 0.50)', 'row(a 0.25, studio 0.25, column(b 0.50, c 0.50) 0.50)'])
  expect(Object.keys(both).some((name) => name === 'one (from mac)' || name === 'one (from studio)')).toBe(true)
  expect([Object.keys(drawn(mac)), drawn(studio)]).toEqual([['one'], drawn(mac)])
})

test('two Macs that each add the same space and tab on their first start keep one when they are equal, and both arrangements when they differ', async () => {
  const first = async (isEqual: boolean) => {
    const { all: [mac, studio], link } = macs('mac', 'studio')
    if (mac === undefined || studio === undefined) throw new Error('two macs')
    await started(mac)
    await studio.workspace.change(change({ type: 'addSpace', space }, { type: 'addTab', tab: tab('one', pane('a')) }, beside('b', 'a'), beside('c', 'b', isEqual ? 'column' : 'row')))
    link('mac', 'studio')
    await meet(mac, studio)
    expect(drawn(mac)).toEqual(drawn(studio))
    expect(mac.workspace.get().spaces).toHaveLength(1)
    return Object.keys(drawn(mac)).length
  }

  expect([await first(true), await first(false)]).toEqual([1, 2])
})

test('a session archived elsewhere leaves its panes', async () => {
  const { all: [mac] } = macs('mac')
  if (mac === undefined) throw new Error('one mac')
  await started(mac)

  await mac.workspace.leave(['b', 'elsewhere'])

  expect([drawn(mac), mac.archived]).toEqual([{ one: 'row(a 0.50, c 0.50)' }, []])
})

test('a change of a Workspace of 40 tabs and a read of it take under 5 ms each, median of 200', async () => {
  const { all: [mac] } = macs('mac')
  if (mac === undefined) throw new Error('one mac')
  await started(mac)
  await mac.workspace.change(change(...Array.from({ length: 40 }, (_, each): WorkspaceOperation => ({ type: 'addTab', tab: tab(`tab-${each}`, pane(`s${each}`), each + 2) }))))
  const split = mac.workspace.get().tabs.find(({ id }) => id === 'one')?.root.id ?? ''
  const timed: number[] = []

  for (let each = 1; each <= 200; each += 1) {
    const startedAt = performance.now()
    await mac.workspace.change(change({ type: 'resize', split, sizes: [each, 1] }))
    mac.workspace.get()
    timed.push(performance.now() - startedAt)
  }

  expect(timed.toSorted((one, other) => one - other)[100]).toBeLessThan(5)
})
