import type { BoardInboxPage } from '@cmodjs/core/src/mod.js'
import type { LocalBoard } from './engine.js'
import { byOf } from './identity.js'
import type { Inbox } from './inbox.js'
import type { Scheduler } from './schedules.js'

type Query = Readonly<Record<string, unknown>> | undefined

export function readsOf({ engine, inbox, scheduler }: { readonly engine: LocalBoard; readonly inbox: Inbox; readonly scheduler: Scheduler }) {
  return {
    thread: (as: string | null, id: string, range?: { readonly after?: string; readonly limit?: number }) => {
      const thread = engine.thread(as, id, range)
      return { ...thread, unread: inbox.unreadOf(byOf(as).actor, thread.message.id) }
    },
    threads: (as: string | null, query: Query) => {
      if (query?.['unread'] !== true) return engine.threads(as, query ?? {})
      const reader = byOf(as).actor
      return engine.threads(as, query, (root) => inbox.unreadOf(reader, root).length > 0 && inbox.takesPart(reader, root))
    },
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
