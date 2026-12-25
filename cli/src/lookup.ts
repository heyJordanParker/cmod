import { SessionId } from '@cmodjs/core/src/ids.js'
import { harnessInterface } from '@cmodjs/core/src/runtime/interfaces.js'
import { conversationMethods } from '@cmodjs/core/src/runtime/sessions.js'
import type { SessionData } from '@cmodjs/core/src/session/conversation.js'
import { isWhole, onlyStarting } from './history.js'
import type { Harness } from './launch.js'
import { withScript } from './script.js'

// The sessions the adapters hold, which a first index has not read yet and so has not listed.
const heldIds = (): Promise<readonly string[]> =>
  withScript('lookup', process.cwd(), async (script) => {
    const harnesses = (await script.providers(harnessInterface)) as unknown as readonly Harness[]
    return (await Promise.all(harnesses.map(async (harness) => (await harness.sessions()).map(({ native }) => native)))).flat()
  })

export async function startingHere(
  given: string,
  listed?: () => Promise<readonly SessionData[]>,
  lineOf: (session: SessionData) => string = (session) => `${session.id}  ${session.title}\n`,
  held: () => Promise<readonly string[]> = heldIds,
): Promise<SessionId> {
  if (isWhole(given)) return SessionId.parse(given)
  const sessions = await (listed ?? (() => withScript('lookup', process.cwd(), (script) => script.answer(conversationMethods.sessions, { everyProject: true }) as Promise<readonly SessionData[]>)))()
  if (sessions.some((session) => session.id.startsWith(given))) return SessionId.parse(onlyStarting(given, sessions, lineOf))
  const unread = (await held()).filter((id) => id.startsWith(given)).map((id) => ({ id }))
  return SessionId.parse(unread.length === 0 ? onlyStarting(given, sessions, lineOf) : onlyStarting(given, unread, ({ id }) => `${id}\n`))
}
