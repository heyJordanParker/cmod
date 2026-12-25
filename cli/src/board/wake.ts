import { isClosed } from './blockers.js'
import { namedAccountOf, sessionOfActor } from './identity.js'
import type { Arrival } from './inbox.js'
import { isThreadEntry, rootOf, type AnsweredEntry, type BoardEntry, type Log, type TextOf, type ThreadEntry } from './record.js'
import { eventView, messageView, titlesIn, type Author, type Titles } from './views.js'

export type Wake = { readonly session: string; readonly text: string; readonly post?: string; readonly key?: string; readonly byPerson?: true }

type Telling = { readonly authorOf: (actor: string) => Author; readonly cursorOf: (entry: BoardEntry) => string; readonly agentOf: (session: string) => string; readonly titleOf?: Titles; readonly textOf: TextOf }

const resumes = new Set(['mention', 'review', 'task'])

export function wakeOf(log: Log, entry: ThreadEntry | AnsweredEntry, session: string, { authorOf, cursorOf, titleOf, textOf }: Telling): Wake | undefined {
  const post = 'id' in entry.payload ? entry.payload.id : undefined
  const message = post === undefined ? undefined : log.messages.get(post)
  if (post !== undefined && message === undefined) return undefined
  const event = eventView(entry, cursorOf(entry), message === undefined ? undefined : messageView(message, textOf(message), authorOf, titleOf ?? titlesIn(() => [log])), authorOf)
  const byPerson = 'by' in entry.payload && entry.payload.by.profile === null
  return { session, text: `<board-event>${JSON.stringify(event)}</board-event>`, ...(post === undefined ? {} : { post }), key: cursorOf(entry), ...(byPerson ? { byPerson } : {}) }
}

export function wakesOf(log: Log, written: readonly BoardEntry[], arrivals: readonly Arrival[], isRunning: (session: string) => boolean, telling: Telling): Wake[] {
  const entries = written.filter(isThreadEntry)
  const woken = new Set<string>()
  const wakes: Wake[] = []
  const wake = (entry: ThreadEntry | AnsweredEntry, session: string) => {
    const key = `${entry.type === 'artifact.answered' ? entry.payload.answer.id : entry.payload.id}\n${telling.agentOf(session)}`
    const made = woken.has(key) ? undefined : wakeOf(log, entry, session, telling)
    if (made === undefined) return
    woken.add(key)
    wakes.push(made)
  }
  const isOpen = (entry: ThreadEntry) => {
    const root = rootOf(log, entry.payload.id)
    return root === undefined || !isClosed(root)
  }
  for (const entry of entries) {
    if (entry.type !== 'message.posted' || !isOpen(entry)) continue
    const session = rootOf(log, entry.payload.id)?.labels['wake']
    const poster = entry.payload.by.profile
    if (session === undefined || (poster !== null && telling.agentOf(poster) === telling.agentOf(session) && entry.payload.schedule === undefined)) continue
    wake(entry, session)
  }
  for (const entry of written) {
    if (entry.type !== 'artifact.answered') continue
    const root = 'session' in entry.payload ? undefined : rootOf(log, entry.payload.id)
    const askers = 'session' in entry.payload ? [entry.payload.session] : [sessionOfActor(log.messages.get(entry.payload.id)?.by.actor ?? ''), root !== undefined && !isClosed(root) ? root.labels['wake'] : undefined, ...(log.answers.get(entry.payload.answer.id)?.answered ?? []).map(sessionOfActor)]
    const answerer = entry.payload.by.profile
    for (const session of askers) if (session !== undefined && (answerer === null || telling.agentOf(answerer) !== telling.agentOf(session))) wake(entry, session)
  }
  for (const { actor, entry, reasons, isAsked } of arrivals) {
    const session = sessionOfActor(actor)
    if (session === undefined) continue
    const poster = 'by' in entry.payload ? entry.payload.by.profile : null
    const replied = entry.type === 'message.posted' && poster === null && entry.payload.replyTo ? log.messages.get(entry.payload.replyTo)?.by.profile : undefined
    const answers = entry.type === 'message.posted' ? (log.messages.get(entry.payload.id)?.answered ?? []) : []
    const isAnsweredByPerson = (replied !== undefined && replied !== null && telling.agentOf(replied) === telling.agentOf(session)) || answers.some((asker) => telling.agentOf(sessionOfActor(asker) ?? '') === telling.agentOf(session))
    if (!isOpen(entry) && !reasons.includes('mention') && !isAnsweredByPerson) continue
    if (poster !== null && telling.agentOf(poster) === telling.agentOf(session) && !(entry.type === 'message.posted' && entry.payload.schedule !== undefined)) continue
    if (poster !== null && reasons.every((reason) => reason === 'answer')) continue
    if (isRunning(session) || isAsked || isAnsweredByPerson || reasons.some((reason) => resumes.has(reason))) wake(entry, session)
  }
  for (const entry of entries) {
    if (entry.type !== 'message.posted' || entry.payload.by.profile !== null || entry.payload.schedule !== undefined || wakes.some((made) => made.post === entry.payload.id)) continue
    const root = rootOf(log, entry.payload.id)
    if (root === undefined || root.id === entry.payload.id) continue
    const reader = sessionOfActor(root.task?.for ?? '') ?? root.by.profile
    if (reader !== null && namedAccountOf(reader) === undefined) wake(entry, reader)
  }
  return wakes
}
