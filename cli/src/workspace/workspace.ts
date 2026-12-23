import type { JsonValue } from '@cmodjs/core/src/records.js'
import { deviceWaitMs } from '@cmodjs/core/src/runtime/deadline.js'
import { isConnectionGone } from '@cmodjs/core/src/runtime/rpc.js'
import { revisionText, type Document, type DocumentWrite, type Revision } from '@cmodjs/core/src/store.js'
import type { Space, Tab, Workspace, WorkspaceAnswer, WorkspaceChange, WorkspaceChanged, WorkspaceOperation } from '@cmodjs/core/src/workspace.js'
import type { Database } from '../database.js'
import { applied, copiedId, copyBeside, isArrangedAs, panesOf, sessionsOf, type Layout } from './layout.js'

export const workspaceDatabase = 'workspace'

export type Computer = { readonly id: string; readonly name: string }

export type Writer = { readonly computer: string; readonly term: number }

export type Sent = { readonly from: Computer; readonly writer: Writer }

export type Answered = WorkspaceAnswer | { readonly writer: Writer }

type Kept<Value> = { readonly value: Value; readonly by: Computer }

type Last = { readonly id: string; readonly changed: readonly string[]; readonly skipped: readonly number[] }

const revisionLimit = 100
const spacePrefix = 'space/'
const tabPrefix = 'tab/'
const writerId = 'writer'

const beats = (one: Writer, other: Writer | undefined): boolean => other === undefined || one.term > other.term || (one.term === other.term && one.computer < other.computer)

export function openWorkspace({ database, here, linkTo, archive, now, after, changed, report }: {
  readonly database: Database
  readonly here: Promise<Computer>
  readonly linkTo: (computer: string) => Promise<((change: WorkspaceChange, sent: Sent) => Promise<Answered>) | undefined>
  readonly archive: (session: string) => Promise<void>
  readonly now: () => number
  readonly after: (ms: number, run: () => void) => { cancel(): void }
  readonly changed: (change: WorkspaceChanged) => void
  readonly report: (error: unknown) => void
}) {
  database.setRevisionLimit(revisionLimit)
  const spaces = new Map<string, { readonly value: Space; readonly revision: Revision }>()
  const tabs = new Map<string, { readonly value: Tab; readonly revision: Revision; readonly by: Computer }>()
  const layoutNow = (): Layout => ({ spaces: new Map([...spaces].map(([id, { value }]) => [id, value])), tabs: new Map([...tabs].map(([id, { value }]) => [id, value])) })
  const keep = ({ id, revision, isDeleted, body }: Document) => {
    if (id.startsWith(spacePrefix)) {
      const key = id.slice(spacePrefix.length)
      if (isDeleted) spaces.delete(key)
      else spaces.set(key, { value: (body as unknown as Kept<Space>).value, revision })
    }
    if (id.startsWith(tabPrefix)) {
      const key = id.slice(tabPrefix.length)
      const { value, by } = body as unknown as Kept<Tab>
      if (isDeleted) tabs.delete(key)
      else tabs.set(key, { value, revision, by })
    }
  }
  for (const document of [...database.all({ prefix: spacePrefix }), ...database.all({ prefix: tabPrefix })]) keep(document)

  let heardWriter: Writer | undefined
  const writerNow = (): Writer | undefined => {
    const kept = database.get(writerId)
    const known = kept === null ? [] : [kept, ...database.conflicts(writerId)].map((each) => each.body as unknown as Writer)
    return [...known, ...(heardWriter === undefined ? [] : [heardWriter])].reduce<Writer | undefined>((best, each) => (beats(each, best) ? each : best), undefined)
  }
  const isWriter = (computer: Computer) => writerNow()?.computer === computer.id

  const waiting = new Set<() => void>()
  let silentSince: number | undefined = now()

  const writeOf = (id: string, body: JsonValue, isDeleted = false): DocumentWrite => ({ id, body, base: database.get(id)?.revision ?? null, ...(isDeleted ? { isDeleted } : {}) })

  const write = (computer: Computer, next: Layout, last?: { readonly key: string; readonly id: string; readonly skipped: readonly number[] }): WorkspaceAnswer => {
    const body = (value: Space | Tab) => ({ value, by: computer }) as unknown as JsonValue
    const differing = <Value extends Space | Tab>(prefix: string, kept: ReadonlyMap<string, { readonly value: Value }>, wanted: ReadonlyMap<string, Value>) => [
      ...[...wanted].filter(([id, value]) => kept.get(id)?.value !== value).map(([id, value]) => writeOf(`${prefix}${id}`, body(value))),
      ...[...kept].filter(([id]) => !wanted.has(id)).map(([id, { value }]) => writeOf(`${prefix}${id}`, body(value), true)),
    ]
    const writes = [...differing(spacePrefix, spaces, next.spaces), ...differing(tabPrefix, tabs, next.tabs)]
    const ids = writes.map(({ id }) => id)
    const kept = last === undefined ? [] : [writeOf(last.key, { id: last.id, changed: ids, skipped: last.skipped } satisfies Last)]
    const written = database.putAll([...writes, ...kept])
    return { revisions: Object.fromEntries(written.slice(0, writes.length).map(({ id, revision }) => [id.slice(id.indexOf('/') + 1), revision])), skipped: last?.skipped ?? [] }
  }

  const take = (writer: Writer) => {
    heardWriter = undefined
    database.put(writeOf(writerId, writer))
  }

  const drop = (loser: Document) =>
    database.bulkDocs([{ id: loser.id, revision: { edits: loser.revision.edits + 1, hash: copiedId(revisionText(loser.revision), loser.id) }, history: [loser.revision, ...loser.history], isDeleted: true, body: loser.body }])

  const everHeld = (id: string) => database.changes({ prefix: id }).some(({ document }) => document.id === id)

  const settle = (computer: Computer, ids: Iterable<string>) => {
    if (!isWriter(computer)) return
    for (const id of ids) {
      for (const loser of database.conflicts(id)) {
        const tab = id.startsWith(tabPrefix) ? (loser.body as unknown as Kept<Tab>) : undefined
        const winner = tabs.get(id.slice(tabPrefix.length))
        if (tab !== undefined && winner !== undefined && !isArrangedAs(tab.value, winner.value)) {
          const layout = layoutNow()
          const copy = copyBeside(tab.value, layout.tabs.values(), revisionText(loser.revision), tab.by.name)
          if (!everHeld(`${tabPrefix}${copy.id}`)) write(computer, { spaces: layout.spaces, tabs: new Map([...layout.tabs, [copy.id, copy]]) })
        }
        drop(loser)
      }
    }
    const lost = [...tabs.values()].map(({ value }) => value.space).filter((space) => !spaces.has(space))
    const found = [...new Set(lost)].flatMap((space) => database.changes({ prefix: `${spacePrefix}${space}` }).filter(({ document }) => document.id === `${spacePrefix}${space}`).map(({ document }) => (document.body as unknown as Kept<Space>).value))
    if (found.length > 0) write(computer, { spaces: new Map([...layoutNow().spaces, ...found.map((space) => [space.id, space] as const)]), tabs: layoutNow().tabs })
  }

  const conflictable = () => [...spaces.keys()].map((id) => `${spacePrefix}${id}`).concat([...tabs.keys()].map((id) => `${tabPrefix}${id}`), writerId)

  let unsaid = new Map<string, Document>()
  const say = async () => {
    const said = [...unsaid.values()]
    unsaid = new Map()
    const values = <Value>(prefix: string) => said.filter(({ id, isDeleted }) => id.startsWith(prefix) && !isDeleted).map(({ body, revision }) => ({ ...(body as unknown as Kept<Value>).value, revision }))
    const removed = said.filter(({ id, isDeleted }) => isDeleted && id !== writerId).map(({ id, revision }) => ({ id: id.slice(id.indexOf('/') + 1), revision }))
    const change = { spaces: values<Space>(spacePrefix), tabs: values<Tab>(tabPrefix), removed }
    if (change.spaces.length + change.tabs.length + removed.length > 0) changed(change)
    settle(await here, unsettled(said))
  }
  const unsettled = (said: readonly Document[]) => (said.some(({ id }) => id === writerId) ? conflictable() : said.map(({ id }) => id))
  database.onChange(({ document }) => {
    if (document.id !== writerId && !document.id.startsWith(spacePrefix) && !document.id.startsWith(tabPrefix)) return
    keep(document)
    if (unsaid.size === 0) queueMicrotask(() => void say().catch(report))
    unsaid.set(document.id, document)
  })
  void here.then((computer) => settle(computer, conflictable())).catch(report)

  const lastOf = (key: string, id: string): WorkspaceAnswer | undefined => {
    const last = database.get(key)?.body as unknown as Last | undefined
    if (last?.id !== id) return undefined
    return { revisions: Object.fromEntries(last.changed.flatMap((each) => database.changes({ prefix: each }).filter(({ document }) => document.id === each).map(({ document }) => [each.slice(each.indexOf('/') + 1), document.revision]))), skipped: last.skipped }
  }

  const applyHere = async (change: WorkspaceChange, from: Computer, computer: Computer): Promise<Answered> => {
    const key = `applied/${change.app}/${from.id}`
    const known = lastOf(key, change.id)
    if (known !== undefined) return known
    let closed = new Set<number>()
    if (change.operations.some(({ type }) => type === 'close')) {
      const before = layoutNow()
      const closing = applied(before, change, from.name)
      closed = new Set(change.operations.flatMap(({ type }, index) => (type === 'close' && !closing.skipped.includes(index) ? [index] : [])))
      const left = sessionsOf(closing)
      await Promise.all([...sessionsOf(before)].filter((session) => !left.has(session)).map(archive))
      const writer = writerNow()
      if (writer !== undefined && writer.computer !== computer.id) return { writer }
      const meanwhile = lastOf(key, change.id)
      if (meanwhile !== undefined) return meanwhile
    }
    const next = applied(layoutNow(), change, from.name)
    return write(computer, next, { key, id: change.id, skipped: next.skipped.filter((index) => !closed.has(index)) })
  }

  const linked = async (computer: string) => {
    const link = await linkTo(computer)
    if (link !== undefined) silentSince = undefined
    else silentSince ??= now()
    return link
  }

  const nextLink = (ms: number) =>
    new Promise<void>((resolve) => {
      const done = () => {
        timer.cancel()
        waiting.delete(done)
        resolve()
      }
      const timer = after(ms, done)
      waiting.add(done)
    })

  const send = async (change: WorkspaceChange): Promise<WorkspaceAnswer> => {
    const computer = await here
    for (;;) {
      const writer = writerNow()
      if (writer === undefined || writer.computer === computer.id) {
        if (writer === undefined || heardWriter !== undefined) take(writer ?? { computer: computer.id, term: 1 })
        const answer = await applyHere(change, computer, computer)
        if (!('writer' in answer)) return answer
        continue
      }
      const link = await linked(writer.computer)
      if (link !== undefined) {
        const answer = await link(change, { from: computer, writer }).catch((error: unknown) => {
          if (isConnectionGone(error)) return undefined
          throw error
        })
        if (answer === undefined) {
          await nextLink(retryMs)
          continue
        }
        if (!('writer' in answer)) return answer
        heardWriter = answer.writer
        continue
      }
      const left = (silentSince ?? now()) + deviceWaitMs - now()
      if (left > 0) await nextLink(left)
      else take({ computer: computer.id, term: writer.term + 1 })
    }
  }

  const sending = new Map<string, Promise<WorkspaceAnswer>>()

  return {
    get: (): Workspace => ({ spaces: [...spaces.values()].map(({ value, revision }) => ({ ...value, revision })), tabs: [...tabs.values()].map(({ value, revision }) => ({ ...value, revision })) }),
    change(change: WorkspaceChange): Promise<WorkspaceAnswer> {
      const key = `${change.app}\n${change.id}`
      const known = sending.get(key)
      if (known !== undefined) return known
      const sent = send(change).finally(() => sending.delete(key))
      sending.set(key, sent)
      return sent
    },
    async take(change: WorkspaceChange, { from, writer }: Sent): Promise<Answered> {
      const computer = await here
      const own = writerNow()
      if (own?.computer !== computer.id) {
        if (own !== undefined && (writer.computer !== computer.id || !beats(writer, own))) return { writer: own }
        take({ computer: computer.id, term: writer.term })
      }
      return applyHere(change, from, computer)
    },
    linksChanged(): void {
      waiting.forEach((done) => done())
      const writer = writerNow()
      if (writer !== undefined) void here.then((computer) => (writer.computer === computer.id ? undefined : linked(writer.computer))).catch(report)
    },
    holds: (session: string): boolean => sessionsOf(layoutNow()).has(session),
    async leave(sessions: Iterable<string>): Promise<void> {
      const computer = await here
      if (!isWriter(computer)) return
      const gone = new Set(sessions)
      const layout = layoutNow()
      const panes = [...layout.tabs.values()].flatMap((tab) => panesOf(tab.root)).flatMap((pane) => ('session' in pane && gone.has(pane.session) ? [pane.id] : []))
      if (panes.length === 0) return
      const closing: readonly WorkspaceOperation[] = [{ type: 'close', panes }]
      write(computer, applied(layout, { id: '', operations: closing }, computer.name))
    },
  }
}

const retryMs = 250

export type OpenedWorkspace = ReturnType<typeof openWorkspace>
