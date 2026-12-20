export type ThreadStatus = { readonly actor: string; readonly status: 'thinking'; readonly since: string }

export const statusTimeoutMs = 120_000

type Held = { readonly thread: string; readonly actor: string; readonly session: string; readonly since: string; until: number }

export type Statuses = {
  readonly set: (thread: string, actor: string, session: string) => void
  readonly refresh: (session: string) => void
  readonly clearSession: (session: string) => void
  readonly clearReply: (thread: string, actor: string) => void
  readonly of: (thread: string) => ThreadStatus[]
}

export function createStatuses({ now, after, told }: { readonly now: () => number; readonly after: (ms: number, run: () => unknown) => void; readonly told: (thread: string, actor: string, status: 'thinking' | null) => void }): Statuses {
  const held = new Map<string, Held>()
  const keyOf = (thread: string, actor: string) => `${thread}\n${actor}`
  const drop = (each: Held) => {
    if (held.delete(keyOf(each.thread, each.actor))) told(each.thread, each.actor, null)
  }
  const watch = (each: Held) => {
    after(Math.max(0, each.until - now()), () => {
      if (held.get(keyOf(each.thread, each.actor)) !== each) return
      if (each.until > now()) watch(each)
      else drop(each)
    })
  }
  return {
    set: (thread, actor, session) => {
      const key = keyOf(thread, actor)
      const known = held.get(key)
      if (known !== undefined) {
        known.until = now() + statusTimeoutMs
        return
      }
      const each: Held = { thread, actor, session, since: new Date(now()).toISOString(), until: now() + statusTimeoutMs }
      held.set(key, each)
      told(thread, actor, 'thinking')
      watch(each)
    },
    refresh: (session) => {
      for (const each of held.values()) if (each.session === session) each.until = now() + statusTimeoutMs
    },
    clearSession: (session) => {
      for (const each of held.values()) if (each.session === session) drop(each)
    },
    clearReply: (thread, actor) => {
      const each = held.get(keyOf(thread, actor))
      if (each !== undefined) drop(each)
    },
    of: (thread) => [...held.values()].filter((each) => each.thread === thread).map(({ actor, since }) => ({ actor, status: 'thinking' as const, since })),
  }
}
