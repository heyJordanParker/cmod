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
  readonly settle: (thread: string) => void
  readonly settleActor: (actor: string) => void
}

export function createStatuses({ now, after, told, waiting }: { readonly now: () => number; readonly after: (ms: number, run: () => unknown) => void; readonly waiting: (thread: string) => ThreadStatus[]; readonly told: (thread: string, actor: string, status: 'thinking' | null) => void }): Statuses {
  const working = new Map<string, Working>()
  const shown = new Map<string, Map<string, string>>()
  // A thread shows an agent while the agent works in it, and while a post of a person there waits for its answer.
  const rowsOf = (thread: string): Map<string, string> => {
    const rows = new Map<string, string>()
    for (const { focus } of working.values()) if (focus?.thread === thread && !rows.has(focus.actor)) rows.set(focus.actor, focus.since)
    for (const { actor, since } of waiting(thread)) if (!rows.has(actor)) rows.set(actor, since)
    return rows
  }
  const settle = (thread: string) => {
    const rows = rowsOf(thread)
    const was = shown.get(thread) ?? new Map<string, string>()
    if (rows.size === 0) shown.delete(thread)
    else shown.set(thread, rows)
    for (const actor of was.keys()) if (!rows.has(actor)) told(thread, actor, null)
    for (const actor of rows.keys()) if (!was.has(actor)) told(thread, actor, 'thinking')
  }
  const focusOn = (session: Working, focus: Focus | undefined) => {
    const left = session.focus
    session.focus = focus
    if (left !== undefined) settle(left.thread)
    if (focus !== undefined) settle(focus.thread)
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
    of: (thread) => [...rowsOf(thread)].map(([actor, since]) => ({ actor, status: 'thinking' as const, since })),
    settle,
    settleActor: (actor) => {
      for (const [thread, rows] of shown) if (rows.has(actor)) settle(thread)
    },
  }
}
