import type { SessionId } from '@cmodjs/core/src/ids.js'
import type { HarnessQuestion, QuestionAnswer } from '@cmodjs/core/src/session/session.js'
import { messageOf } from '@cmodjs/core/src/utils/text.js'

const askAfterMs = 60_000

export type AskedThread = { readonly question: string; readonly isClosed: boolean; readonly unanswered?: { readonly id: string; readonly text: string } }

export type AskedDependencies = {
  readonly posts: () => ReadonlyMap<SessionId, string>
  readonly keep: (session: SessionId, thread: string | null) => void
  readonly standing: (session: SessionId) => Promise<{ readonly asked: HarnessQuestion; readonly since: string } | undefined>
  readonly runs: (session: SessionId) => boolean
  readonly nameOf: (session: SessionId) => string
  readonly claimOf: (session: SessionId) => Promise<string | undefined>
  readonly read: (thread: string) => Promise<AskedThread>
  readonly ask: (text: string) => Promise<string>
  readonly reply: (post: string, text: string) => Promise<unknown>
  readonly close: (thread: string, result: string) => Promise<unknown>
  readonly answer: (session: SessionId, answer: QuestionAnswer) => Promise<unknown>
  readonly report: (error: unknown) => void
}

const fenced = (question: string) => `\`\`\`\`\n${question}\n\`\`\`\``

function postOf(name: string, claimed: string | undefined, { text, choices }: HarnessQuestion): string {
  const work = claimed === undefined ? `${name}'s work` : `${name}'s work on #${claimed}`
  const replies = choices.map(({ label }, index) => `${index + 1}. **"${label}"**`).join('\n')
  return `Claude Code asks before ${name} can go on  #question @[person]\n\n${work} stands still until you answer.\n\n${fenced(text)}\n\n**Replies**\n${replies}`
}

const plain = (text: string) => text.trim().replace(/^[*"]+|[*".]+$/g, '').toLowerCase()

function choiceOf(reply: string, { choices }: HarnessQuestion): number | undefined {
  const given = plain(reply)
  const named = choices.findIndex(({ label }) => plain(label) === given)
  const index = named === -1 && /^\d+$/.test(given) ? Number(given) - 1 : named
  return choices[index] === undefined ? undefined : index
}

export function askOnBoard(on: AskedDependencies) {
  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = (work: () => Promise<void>) => (turn = turn.then(work).catch(on.report))

  const answerWith = async (session: SessionId, thread: string, asked: HarnessQuestion, { id, text }: NonNullable<AskedThread['unanswered']>) => {
    const choice = choiceOf(text, asked)
    try {
      await on.answer(session, choice === undefined ? { question: asked.text, text } : { question: asked.text, choice })
    } catch (error) {
      return void (await on.reply(id, messageOf(error)))
    }
    await on.close(thread, 'Answered on the Board.')
    on.keep(session, null)
  }

  const settleOne = async (session: SessionId) => {
    const standing = await on.standing(session)
    const thread = on.posts().get(session)
    if (thread !== undefined) {
      const { question, isClosed, unanswered } = await on.read(thread)
      if (standing !== undefined && question.includes(fenced(standing.asked.text))) {
        if (unanswered !== undefined && !isClosed) await answerWith(session, thread, standing.asked, unanswered)
        return
      }
      if (!isClosed) {
        if (unanswered !== undefined) await on.reply(unanswered.id, 'This question no longer stands in the session.')
        await on.close(thread, on.runs(session) ? 'Answered in the session.' : 'The session ended with no answer.')
      }
      on.keep(session, null)
    }
    if (standing === undefined || Date.now() - Date.parse(standing.since) < askAfterMs) return
    on.keep(session, await on.ask(postOf(on.nameOf(session), await on.claimOf(session), standing.asked)))
  }

  return {
    settle: (stopped: readonly SessionId[]) =>
      inTurn(async () => {
        for (const session of new Set([...on.posts().keys(), ...stopped])) await settleOne(session).catch(on.report)
      }),
    replied: (thread: string) =>
      inTurn(async () => {
        const [session] = [...on.posts()].find(([, asked]) => asked === thread) ?? []
        if (session !== undefined) await settleOne(session)
      }),
  }
}
