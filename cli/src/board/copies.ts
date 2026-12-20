import { createLocalBoard } from './engine.js'
import { byOf } from './identity.js'
import { holderOf } from './ids.js'
import { createInbox, type ReaderEntry } from './inbox.js'
import { isChannelEntry, type BoardEntry, type Log } from './record.js'
import { createScheduler, runInShell, type Stored } from './schedules.js'
import { cursorText, eventView, messageView, type Author } from './views.js'
import type { BoardEvent, BoardInboxPage } from '@cmodjs/core/src/mod.js'

export type StoredPage = { readonly entries: Readonly<Record<string, readonly BoardEntry[]>>; readonly readers: Readonly<Record<string, readonly ReaderEntry[]>>; readonly schedules: Readonly<Record<string, readonly Stored[]>>; readonly authors: Readonly<Record<string, Author>>; readonly agents?: readonly (readonly [session: string, agent: string, atMs: number])[]; readonly cursor: string }

export function authorsIn(entries: Readonly<Record<string, readonly BoardEntry[]>>, authorOf: (actor: string) => Author): Record<string, Author> {
  const actors = Object.values(entries).flatMap((each) => each.flatMap((entry) => ('by' in entry.payload ? [entry.payload.by.actor] : [])))
  return Object.fromEntries([...new Set(actors)].map((actor) => [actor, authorOf(actor)]))
}

type Query = Readonly<Record<string, unknown>> | undefined

export type HeldBoard = Pick<ReturnType<typeof heldBoard>, 'engine' | 'inbox' | 'scheduler'>

export function readsOf({ engine, inbox, scheduler }: HeldBoard) {
  return {
    thread: (as: string | null, id: string, range?: { readonly after?: string; readonly limit?: number }) => engine.thread(as, id, range),
    threads: (as: string | null, query: Query) => engine.threads(as, query ?? {}),
    channels: (as: string | null, query: Query) => engine.channels(as, query ?? {}),
    tasksList: (as: string | null, query: Query) => {
      const page = engine.tasksList(as, query ?? {})
      return { ...page, active: page.tasks.map((task) => engine.activeOf(task.id)) }
    },
    schedules: (_as: string | null, query: Query) => scheduler.schedules(query),
    inboxItems: async (as: string | null, query: Query): Promise<BoardInboxPage & { readonly orders: readonly number[] }> => {
      const reader = byOf(as).actor
      const page = await inbox.items(reader, query)
      return { ...page, orders: page.items.map((item) => inbox.orderOf(reader, item.id, query?.['cleared'] === true ? 'cleared' : query?.['saved'] === true ? 'saved' : 'items')) }
    },
    poll: (as: string | null, query: Query) => engine.poll(as, query),
  }
}

export type BoardReads = ReturnType<typeof readsOf>

export function heldBoard({ store, device, now, authorOf: ownAuthorOf, canon, foreignLogs }: { readonly store: string; readonly device: string; readonly now: () => number; readonly authorOf: (actor: string) => Author; readonly canon?: (actor: string) => string; readonly foreignLogs?: () => Iterable<Log> }) {
  const after = () => undefined
  const authors = new Map<string, Author>()
  const authorOf = (actor: string) => authors.get(actor) ?? ownAuthorOf(actor)
  const engine = createLocalBoard({ store, device, now, after, authorOf, ...(canon === undefined ? {} : { canon }), ...(foreignLogs === undefined ? {} : { foreignLogs }), onWrite: async () => undefined })
  const inbox = createInbox({ store, now, logs: () => engine.holders().flatMap((holder) => engine.logOf(holder) ?? []), authorOf, ...(canon === undefined ? {} : { canon }), write: async () => undefined })
  const scheduler = createScheduler({
    store,
    board: engine,
    now,
    after,
    authorOf,
    holds: async () => false,
    forbids: async () => null,
    run: runInShell,
    onFail: (_schedule, error) => {
      throw error
    },
  })
  const learned = new Map<string, string>()
  return {
    engine,
    inbox,
    scheduler,
    authorOf,
    agentOf: (session: string) => learned.get(session),
    take(page: StoredPage): readonly BoardEvent[] {
      for (const [session, agent] of page.agents ?? []) learned.set(session, agent)
      for (const [actor, author] of Object.entries(page.authors)) authors.set(actor, author)
      for (const [key, entries] of Object.entries(page.entries)) engine.take(key, entries)
      for (const [actor, lines] of Object.entries(page.readers)) inbox.take(actor, lines)
      for (const [key, lines] of Object.entries(page.schedules)) scheduler.take(key, lines)
      return Object.entries(page.entries)
        .flatMap(([key, entries]) => entries.filter((entry) => entry.type !== 'task.renewed').map((entry) => ({ key, entry })))
        .sort((left, right) => (left.entry.at < right.entry.at ? -1 : left.entry.at > right.entry.at ? 1 : left.entry.seq - right.entry.seq))
        .map(({ key, entry }) => {
          const message = isChannelEntry(entry) ? undefined : engine.logOf(holderOf(`${key}-0`))?.messages.get(entry.payload.id)
          return eventView(entry, cursorText({ [key]: entry.seq }), message === undefined ? undefined : messageView(message, authorOf, engine.titleOf), authorOf)
        })
    },
  }
}

export function newestOf(page: StoredPage): string | undefined {
  return Object.values(page.entries)
    .flat()
    .reduce<string | undefined>((newest, entry) => (newest === undefined || entry.at > newest ? entry.at : newest), undefined)
}
