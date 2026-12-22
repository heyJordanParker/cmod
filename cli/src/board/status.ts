export type ThreadStatus = { readonly actor: string; readonly status: 'thinking'; readonly since: string }

export const statusTimeoutMs = 120_000

type Focus = { readonly thread: string; readonly actor: string; readonly since: string }

type Working = { focus?: Focus | undefined; answered?: string | undefined; until: number }

export type Statuses = {
  readonly answering: (thread: string, actor: string, session: string) => void
  readonly wrote: (thread: string, actor: string, session: string) => void
  readonly replied: (thread: string, actor: string, session: string) => void
  readonly refresh: (session: string) => void
  readonly turnEnded: (session: string) => void
  readonly of: (thread: string) => ThreadStatus[]
}

export function createStatuses({ now, after, told }: { readonly now: () => number; readonly after: (ms: number, run: () => unknown) => void; readonly told: (thread: string, actor: string, status: 'thinking' | null) => void }): Statuses {
  const working = new Map<string, Working>()
  const thinks = (thread: string, actor: string) => [...working.values()].some(({ focus }) => focus?.thread === thread && focus.actor === actor)
  const focusOn = (session: Working, focus: Focus | undefined) => {
    const left = session.focus
    const isNew = focus !== undefined && !thinks(focus.thread, focus.actor)
    session.focus = focus
    if (left !== undefined && !thinks(left.thread, left.actor)) told(left.thread, left.actor, null)
    if (isNew) told(focus.thread, focus.actor, 'thinking')
  }
  const end = (id: string) => {
    const session = working.get(id)
    working.delete(id)
    if (session !== undefined) focusOn(session, undefined)
  }
  const watch = (id: string, session: Working) => {
    after(Math.max(0, session.until - now()), () => {
      if (working.get(id) !== session) return
      if (session.until > now()) watch(id, session)
      else end(id)
    })
  }
  const refresh = (id: string): Working => {
    const known = working.get(id)
    if (known !== undefined) {
      known.until = now() + statusTimeoutMs
      return known
    }
    const session: Working = { until: now() + statusTimeoutMs }
    working.set(id, session)
    watch(id, session)
    return session
  }
  const focusOf = (thread: string, actor: string): Focus => ({ thread, actor, since: new Date(now()).toISOString() })
  return {
    answering: (thread, actor, id) => {
      const session = refresh(id)
      if (session.focus !== undefined) return
      session.answered = undefined
      focusOn(session, focusOf(thread, actor))
    },
    wrote: (thread, actor, id) => {
      const session = working.get(id)
      if (session === undefined || session.focus?.thread === thread || session.answered === thread) return
      session.answered = undefined
      focusOn(session, focusOf(thread, actor))
    },
    replied: (thread, _actor, id) => {
      const session = working.get(id)
      if (session === undefined) return
      session.answered = thread
      focusOn(session, undefined)
    },
    refresh: (id) => void refresh(id),
    turnEnded: end,
    of: (thread) => [...new Map([...working.values()].flatMap(({ focus }) => (focus?.thread === thread ? [[focus.actor, { actor: focus.actor, status: 'thinking' as const, since: focus.since }] as const] : []))).values()],
  }
}
