import { afterAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DeviceId } from '@cmodjs/core/src/ids.js'
import { ConflictError, type Document } from '@cmodjs/core/src/store.js'
import { openStore, type Database, type Store } from '../src/database.js'

const folders: string[] = []
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true })
})

const newStore = (): Store => {
  const folder = mkdtempSync(join(tmpdir(), 'cmod-store-'))
  folders.push(folder)
  return openStore(join(folder, 'cmod.sqlite'))
}

const labels = new WeakMap<Database, string>()
const replicate = (source: Database, target: Database) => {
  const label = labels.get(source) ?? String(labels.set(source, crypto.randomUUID()).get(source))
  const checkpoint = `from-${label}`
  const since = (target.getLocal(checkpoint) as number | null) ?? 0
  const changes = source.changes({ since })
  const offered = changes.map(({ document }) => ({ id: document.id, revisions: [document.revision, ...source.conflicts(document.id).map((each) => each.revision)] }))
  const wanted = target.revsDiff(offered).flatMap(({ id, missing }) => missing.map((revision) => ({ id, revision })))
  target.bulkDocs(source.bulkGet(wanted))
  if (changes.length > 0) target.putLocal(checkpoint, changes.at(-1)?.sequence ?? since)
}

test('a write on top of the current revision makes the next one, and a write on an older revision is refused', () => {
  const board = newStore().create({ name: 'board', isReplicated: true })

  const first = board.put({ id: 'thread-1', body: { text: 'Ship it' }, base: null })
  const second = board.put({ id: 'thread-1', body: { text: 'Ship it today' }, base: first.revision })

  expect([first.revision.edits, second.revision.edits, second.history, board.get('thread-1')?.body]).toEqual([1, 2, [first.revision], { text: 'Ship it today' }])
  expect(() => board.put({ id: 'thread-1', body: { text: 'Late' }, base: first.revision })).toThrow(ConflictError)
})

test('two devices that edit one document apart pick the same winner on every device, and keep the losing revision as a conflict', () => {
  const [mac, devbox, studio] = [newStore(), newStore(), newStore()].map((store) => store.create({ name: 'board', isReplicated: true }))
  if (mac === undefined || devbox === undefined || studio === undefined) throw new Error('three stores')
  const first = mac.put({ id: 'task-1', body: { owner: null }, base: null })
  replicate(mac, devbox)
  mac.put({ id: 'task-1', body: { owner: 'mac' }, base: first.revision })
  devbox.put({ id: 'task-1', body: { owner: 'devbox' }, base: first.revision })

  replicate(devbox, studio)
  replicate(mac, studio)
  replicate(mac, devbox)
  replicate(devbox, mac)

  const winners = [mac, devbox, studio].map((each) => each.get('task-1')?.body)
  expect(new Set(winners.map((each) => JSON.stringify(each))).size).toBe(1)
  expect(studio.conflicts('task-1').map((each) => each.body)).toHaveLength(1)
})

test('a delete replicates as a delete, and the document reads as gone on the other device', () => {
  const [mac, devbox] = [newStore(), newStore()].map((store) => store.create({ name: 'sessions', isReplicated: true }))
  if (mac === undefined || devbox === undefined) throw new Error('two stores')
  const written = mac.put({ id: 's1', body: { title: 'Build' }, base: null })
  replicate(mac, devbox)

  mac.put({ id: 's1', body: {}, base: written.revision, isDeleted: true })
  replicate(mac, devbox)

  expect([devbox.get('s1'), devbox.info().documents, devbox.changes().at(-1)?.document.isDeleted]).toEqual([null, 0, true])
})

test('a listener hears each change as it commits, and changes after a sequence lists the same changes', () => {
  const store = newStore()
  const mail = store.create({ name: 'mail', isReplicated: true })
  const heard: number[] = []
  const anywhere: string[] = []
  mail.onChange((change) => heard.push(change.sequence))
  store.onChange((database, change) => anywhere.push(`${database}:${change.document.id}`))

  const one = mail.put({ id: 'm1', body: { text: 'Hi' }, base: null })
  mail.put({ id: 'm2', body: { text: 'Again' }, base: null })
  mail.put({ id: 'm1', body: { text: 'Hi there' }, base: one.revision })

  expect([heard, mail.changes({ since: 1 }).map((change) => [change.sequence, change.document.id]), anywhere]).toEqual([[1, 2, 3], [[2, 'm2'], [3, 'm1']], ['mail:m1', 'mail:m2', 'mail:m1']])
})

test("a database's filter sends a device only the documents meant for it, and checkpoints never leave the device", () => {
  const devbox = { id: DeviceId.parse('devbox'), name: 'devbox', os: 'linux' as const, arch: 'x64' as const }
  const mail = newStore().create({ name: 'mail', isReplicated: true, filter: (document: Document, to) => (document.body as { device?: string }).device === to.id })
  mail.put({ id: 'm1', body: { device: 'devbox' }, base: null })
  mail.put({ id: 'm2', body: { device: 'mac' }, base: null })
  mail.putLocal('from-mac', 7)

  expect([mail.changes({ to: devbox }).map((change) => change.document.id), mail.changes().map((change) => change.document.id), mail.getLocal('from-mac')]).toEqual([['m1'], ['m1', 'm2'], 7])
})

test('a revision limit keeps that many revisions of each document', () => {
  const board = newStore().create({ name: 'board', isReplicated: true })
  board.setRevisionLimit(2)
  let last = board.put({ id: 'd', body: { n: 0 }, base: null })
  for (let n = 1; n < 5; n += 1) last = board.put({ id: 'd', body: { n }, base: last.revision })

  expect([last.revision.edits, last.history.map((revision) => revision.edits)]).toEqual([5, [4]])
})

test('a document read lists its history, also as the JSON an RPC reply sends and as a copy', () => {
  const board = newStore().create({ name: 'board', isReplicated: true })
  let last = board.put({ id: 'd', body: { n: 0 }, base: null })
  for (let n = 1; n < 4; n += 1) last = board.put({ id: 'd', body: { n }, base: last.revision })
  const read = board.get('d')
  const edits = (revisions: readonly { edits: number }[] | undefined) => revisions?.map((revision) => revision.edits)

  expect([edits(read?.history), edits((JSON.parse(JSON.stringify(read)) as typeof read)?.history), edits({ ...read }.history), edits(board.all()[0]?.history)]).toEqual([[3, 2, 1], [3, 2, 1], [3, 2, 1], [3, 2, 1]])
})

test('putAll writes every document at once, and one write on an older revision refuses them all', () => {
  const board = newStore().create({ name: 'board', isReplicated: true })
  const first = board.put({ id: 'thread-1', body: { text: 'Ship it' }, base: null })

  const written = board.putAll([{ id: 'thread-2', body: { text: 'Deploy' }, base: null }, { id: 'thread-3', body: { text: 'Review' }, base: null }])

  expect(written.map((each) => each.id)).toEqual(['thread-2', 'thread-3'])
  expect(() => board.putAll([{ id: 'thread-4', body: { text: 'Lost' }, base: null }, { id: 'thread-1', body: { text: 'Stale' }, base: null }])).toThrow(ConflictError)
  expect([board.get('thread-4'), board.get('thread-1')?.revision]).toEqual([null, first.revision])
})

test('changes with a prefix lists only the documents whose ids start with it, in sequence order', () => {
  const board = newStore().create({ name: 'board', isReplicated: true })
  board.putAll([{ id: 'e/1', body: 1, base: null }, { id: 'r/1', body: 2, base: null }, { id: 'e/2', body: 3, base: null }])

  expect(board.changes({ prefix: 'e/' }).map(({ sequence, document }) => [sequence, document.id])).toEqual([[1, 'e/1'], [3, 'e/2']])
})

test('allDocs yields each document once in the order of its id, or newest first up to a limit, and leaves out a deleted one', () => {
  const board = newStore().create({ name: 'board', isReplicated: true })
  const ids = Array.from({ length: 1_200 }, (_, each) => `e/${String(each).padStart(4, '0')}`)
  board.putAll([{ id: 'r/1', body: 'other', base: null }, ...[...ids].reverse().map((id) => ({ id, body: id, base: null }))])
  const deleted = board.get('e/0600')
  board.put({ id: 'e/0600', body: {}, base: deleted?.revision ?? null, isDeleted: true })
  const kept = ids.filter((id) => id !== 'e/0600')

  expect([...board.allDocs({ prefix: 'e/' })].map(({ document }) => document.id)).toEqual(kept)
  expect([...board.allDocs({ prefix: 'e/', descending: true, limit: 700 })].map(({ document }) => document.id)).toEqual(kept.toReversed().slice(0, 700))
  expect([...board.allDocs({ prefix: 'r/' })].map(({ sequence, document }) => [sequence, document.id])).toEqual([[1, 'r/1']])
})

test("changes with style all_docs lists every leaf revision of each document, so a third device copies the losing one too, as CouchDB's replicator reads it", () => {
  const [mac, devbox, studio] = [newStore().create({ name: 'board', isReplicated: true }), newStore().create({ name: 'board', isReplicated: true }), newStore().create({ name: 'board', isReplicated: true })]
  mac.put({ id: 'thread-1', body: { text: 'Ship it' }, base: null })
  devbox.put({ id: 'thread-1', body: { text: 'Hold it' }, base: null })
  replicate(devbox, mac)

  const [change] = mac.changes({ style: 'all_docs' })
  const leaves = change?.leaves ?? []
  const wanted = studio.revsDiff([{ id: 'thread-1', revisions: [...leaves] }]).flatMap(({ id, missing }) => missing.map((revision) => ({ id, revision })))
  studio.bulkDocs(mac.bulkGet(wanted))

  expect([leaves.length, mac.changes()[0]?.leaves]).toEqual([2, undefined])
  expect([studio.get('thread-1')?.revision, studio.conflicts('thread-1').length]).toEqual([mac.get('thread-1')?.revision, 1])
})

test('compact gives the file back the space of a body that a newer revision dropped, and leaves a store with little free space alone', () => {
  const folder = mkdtempSync(join(tmpdir(), 'cmod-store-'))
  folders.push(folder)
  const path = join(folder, 'cmod.sqlite')
  const store = openStore(path)
  const database = store.create({ name: 'board', isReplicated: true })
  const bytesOf = () => statSync(path).size + (existsSync(`${path}-wal`) ? statSync(`${path}-wal`).size : 0)
  const small = database.put({ id: 'a/small', body: { data: 'x'.repeat(1_000_000) }, base: null })
  database.put({ id: 'a/small', body: {}, base: small.revision })
  const beforeLittle = bytesOf()

  store.compact()
  const afterLittle = bytesOf()

  const big = database.put({ id: 'a/big', body: { data: 'x'.repeat(24_000_000) }, base: null })
  database.put({ id: 'a/big', body: {}, base: big.revision })
  const beforeBig = bytesOf()
  store.compact()

  expect([afterLittle === beforeLittle, beforeBig > 24_000_000, bytesOf() < 2_000_000]).toEqual([true, true, true])
})

test('a text index answers the sequences that can hold a text, also of documents written before it once it stepped over them', () => {
  const board = newStore().create({ name: 'board', isReplicated: true })
  const textOf = (body: unknown) => (body as { readonly text?: string }).text
  board.put({ id: 'a', body: { text: 'Checkout times out' }, base: null })
  board.put({ id: 'b', body: {}, base: null })
  const index = board.index(textOf)

  const before = index.search('TIMES')
  board.put({ id: 'c', body: { text: 'It "times" out' }, base: null })
  while (!index.step());
  board.put({ id: 'd', body: { text: 'No timing' }, base: null })

  expect([before, index.search('TIMES'), index.search('"times"'), index.search('ti'), index.search('nothing')]).toEqual([undefined, [1, 3], [3], undefined, []])
})
