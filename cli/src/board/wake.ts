import { sessionOfActor } from './identity.js'
import type { Arrival } from './inbox.js'
import { rootOf, type BoardEntry, type Log, type ThreadEntry } from './record.js'
import { eventView, messageView, type Author } from './views.js'

export type Wake = { readonly session: string; readonly text: string; readonly from?: { readonly session: string; readonly title: string } }

type Telling = { readonly authorOf: (actor: string) => Author; readonly cursorOf: (entry: BoardEntry) => string; readonly agentOf: (session: string) => string }

const finished = new Set(['completed', 'failed', 'canceled'])

const resumes = new Set(['mention', 'task'])

function wakeOf(log: Log, entry: ThreadEntry, session: string, { authorOf, cursorOf }: Telling): Wake | undefined {
  const message = log.messages.get(entry.payload.id)
  if (message === undefined) return undefined
  const poster = 'by' in entry.payload ? entry.payload.by.profile : null
  const event = eventView(entry, cursorOf(entry), messageView(message, authorOf), authorOf)
  const from = poster === null || poster === session ? {} : { from: { session: poster, title: authorOf((entry.payload as { readonly by: { readonly actor: string } }).by.actor).name } }
  return { session, text: `<board-event>${JSON.stringify(event)}</board-event>`, ...from }
}

export function wakesOf(log: Log, entries: readonly ThreadEntry[], arrivals: readonly Arrival[], isRunning: (session: string) => boolean, telling: Telling): Wake[] {
  const woken = new Set<string>()
  const wakes: Wake[] = []
  const wake = (entry: ThreadEntry, session: string) => {
    const key = `${entry.payload.id}\n${telling.agentOf(session)}`
    const made = woken.has(key) ? undefined : wakeOf(log, entry, session, telling)
    if (made === undefined) return
    woken.add(key)
    wakes.push(made)
  }
  const isOpen = (entry: ThreadEntry) => {
    const root = rootOf(log, entry.payload.id)
    return root === undefined || root.task === undefined || !finished.has(root.task.state)
  }
  for (const entry of entries) {
    if (entry.type !== 'message.posted' || !isOpen(entry)) continue
    const session = rootOf(log, entry.payload.id)?.labels['wake']
    const poster = entry.payload.by.profile
    if (session === undefined || (poster !== null && telling.agentOf(poster) === telling.agentOf(session) && entry.payload.schedule === undefined)) continue
    wake(entry, session)
  }
  for (const { actor, entry, reasons } of arrivals) {
    const session = sessionOfActor(actor)
    if (session === undefined || !isOpen(entry)) continue
    const poster = 'by' in entry.payload ? entry.payload.by.profile : null
    if (poster !== null && telling.agentOf(poster) === telling.agentOf(session) && !(entry.type === 'message.posted' && entry.payload.schedule !== undefined)) continue
    if (isRunning(session) || reasons.some((reason) => resumes.has(reason))) wake(entry, session)
  }
  return wakes
}
