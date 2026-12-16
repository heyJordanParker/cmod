import { rootOf, type BoardEntry, type Log } from './record.js'
import { eventView, messageView, type Author } from './views.js'

export type Wake = { readonly session: string; readonly text: string; readonly from?: { readonly session: string; readonly title: string } }

export function wakesOf(log: Log, entries: readonly BoardEntry[], authorOf: (actor: string) => Author, cursorOf: (entry: BoardEntry) => string, agentOf: (session: string) => string): Wake[] {
  return entries.flatMap((entry) => {
    if (entry.type !== 'message.posted') return []
    const message = log.messages.get(entry.payload.id)
    const session = message === undefined ? undefined : rootOf(log, message.id)?.labels['wake']
    if (message === undefined || session === undefined) return []
    const poster = entry.payload.by.profile
    if (poster !== null && agentOf(poster) === agentOf(session) && entry.payload.schedule === undefined) return []
    const event = eventView(entry, cursorOf(entry), messageView(message, authorOf), authorOf)
    const from = poster === null || poster === session ? {} : { from: { session: poster, title: authorOf(entry.payload.by.actor).name } }
    return [{ session, text: `<board-event>${JSON.stringify(event)}</board-event>`, ...from }]
  })
}
