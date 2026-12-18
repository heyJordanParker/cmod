import { SessionId } from '@cmodjs/core/src/ids.js'
import { conversationMethods } from '@cmodjs/core/src/runtime/sessions.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import { isWhole, onlyStarting, transcriptSessions } from './history.js'
import { withScript } from './script.js'

export async function startingHere(given: string, listed?: () => Promise<readonly SessionData[]>, lineOf: (session: SessionData) => string = (session) => `${session.id}  ${session.title}\n`): Promise<SessionId> {
  if (isWhole(given)) return SessionId.parse(given)
  const [here, ...others] = transcriptSessions().filter((id) => id.startsWith(given))
  if (here !== undefined && others.length === 0) return here
  const sessions = await (listed ?? (() => withScript('lookup', process.cwd(), (script) => script.answer(conversationMethods.sessions, { everyProject: true }) as Promise<readonly SessionData[]>)))()
  return SessionId.parse(onlyStarting(given, sessions, lineOf))
}
