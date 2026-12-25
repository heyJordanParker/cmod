import type { SessionId } from '@cmodjs/core/src/ids.js'
import { isNotHeld } from '@cmodjs/core/src/runtime/interfaces.js'
import type { HarnessQuestion, HarnessRunning, QuestionAnswer } from '@cmodjs/core/src/session/session.js'
import { pressTerminal, screenOfTerminal } from './herdr.js'
import type { Harness } from './launch.js'

export type QuestionPlace = { readonly terminal: string; readonly harness: Pick<Harness, 'question'> }

type Listed = Pick<HarnessRunning, 'pid' | 'native' | 'statusSince'>

export function openQuestions(placeOf: (session: SessionId, listed?: Listed) => Promise<QuestionPlace | undefined>, report: (error: unknown) => void) {
  const open = new Map<SessionId, { readonly asked: HarnessQuestion; readonly since: string }>()

  const lookAt = async (session: SessionId, listed?: Listed) => {
    const place = await placeOf(session, listed)
    const asked = place === undefined ? null : await place.harness.question(await screenOfTerminal(place.terminal)).catch((error: unknown) => (isNotHeld(error) ? null : Promise.reject(error)))
    if (place === undefined || asked === null) {
      open.delete(session)
      return undefined
    }
    const held = open.get(session)
    open.set(session, { asked, since: held === undefined ? (listed?.statusSince ?? new Date().toISOString()) : held.asked.text === asked.text ? held.since : new Date().toISOString() })
    return { terminal: place.terminal, asked }
  }

  return {
    of: (session: SessionId) => open.get(session),
    look: lookAt,
    forget: (session: SessionId) => void open.delete(session),
    async read(session: SessionId, listed?: Listed): Promise<void> {
      await lookAt(session, listed).catch((error: unknown) => {
        open.delete(session)
        report(error)
      })
    },
    async answer(session: SessionId, answer: QuestionAnswer): Promise<void> {
      const found = await lookAt(session)
      if (found === undefined) throw new Error(`Session ${session} shows no question, so cmod pressed no key.`)
      if (found.asked.text !== answer.question) throw new Error(`Session ${session} shows another question now, so cmod pressed no key. Read its waitingFor, and answer the question it holds.`)
      const keys = 'choice' in answer ? found.asked.choices[answer.choice]?.keys : found.asked.decline
      if (keys === undefined) throw new Error(`The question of session ${session} has the choices 0 to ${found.asked.choices.length - 1}, so cmod pressed no key.`)
      await pressTerminal(found.terminal, keys)
      open.delete(session)
    },
  }
}
