import { expect, test } from 'bun:test'
import { MessageId, SessionId } from '@cmodjs/core/src/ids.js'
import type { Prompt } from '@cmodjs/core/src/session/context/turn/message/prompt.js'
import { createTurns, sumCosts, type CostFilter, type CostKey, type CostSources } from '../src/costs.js'
import type { StoredRequest } from '../src/telemetry.js'

const checkout = 'th_aaaabbbbcccc'
const search = 'th_ddddeeeeffff'
const lead = '11111111-2222-4333-8444-555555555555'
const reviewer = '66666666-2222-4333-8444-555555555555'

const at = (minute: string) => `2026-12-20T10:${minute}:00.000Z`

const opening = (session: string, minute: string, text: string, isFirst = false) => {
  const id = MessageId.parse(`${session}-${minute}`)
  const prompt: Prompt = { id, at: at(minute), type: 'prompt', text, from: { type: 'mod', name: 'cmod' }, images: [], session: SessionId.parse(session), context: 1, turn: id }
  return { at: at(minute), prompts: [{ prompt, isFirst }] }
}

const request = (session: string, minute: string, costUsd: number): StoredRequest => ({ session, at: at(minute), model: 'claude-opus-5-6', kind: 'turn', input: 0, output: 0, cacheRead: 0, cacheCreation: 0, costUsd, durationMs: 1000, isInferred: false })

const sources = (openings: Readonly<Record<string, readonly ReturnType<typeof opening>[]>>, starts: Readonly<Record<string, ReturnType<CostSources['startOf']>>>): CostSources => ({
  openings: async (session) => openings[session] ?? [],
  tasksOfMail: () => undefined,
  handedMails: () => [],
  startOf: (session) => starts[session] ?? {},
  placeOf: async () => ({}),
  claims: () => [],
  sessionsOf: () => [],
  indexedUpto: async () => undefined,
  replies: async () => [],
  readEverySession: async () => undefined,
})

const summed = (requests: readonly StoredRequest[], filter: CostFilter, by: readonly CostKey[], from: CostSources) => {
  const turnAt = createTurns(from, at('00'))
  const pages = async function* () {
    yield await Promise.all(requests.map(async (each) => ({ ...each, turn: await turnAt(each.session, each.at) })))
  }
  return sumCosts(pages(), filter, by, from)
}

const byTask = async (requests: readonly StoredRequest[], from: CostSources) => (await summed(requests, {}, ['task'], from)).map(({ group, costUsd }) => [group.task, costUsd])

test("a subagent's requests, and the turn its answer starts, count to the task of the turn that started it, even while the parent works on another", async () => {
  const from = sources(
    {
      [lead]: [
        opening(lead, '00', `Build #${checkout}`),
        opening(lead, '10', `Answer #${search}`),
        opening(lead, '20', `<cmod-message from="${reviewer}" title="Review">\nThe review found nothing.\n</cmod-message>`),
      ],
      [reviewer]: [opening(reviewer, '05', 'Review the diff', true)],
    },
    { [reviewer]: { parent: lead, openedBy: 'toolu_1', openedAt: at('05') } },
  )

  expect(await byTask([request(lead, '01', 1), request(reviewer, '15', 2), request(lead, '16', 4), request(lead, '21', 8)], from)).toEqual([[checkout, 11], [search, 4]])
})

test('a session started on a task counts its first turn to it, and a session another session starts with no task inherits none', async () => {
  const from = sources({ [lead]: [opening(lead, '00', 'Fix the retry', true), opening(lead, '10', 'Now the docs')], [reviewer]: [opening(reviewer, '00', 'Fix the retry', true)] }, { [lead]: { task: checkout }, [reviewer]: {} })

  expect(await byTask([request(lead, '01', 1), request(lead, '11', 2), request(reviewer, '01', 4)], from)).toEqual([['none', 6], [checkout, 1]])
})

test('the prompt an agent starts a session with counts to the thread it names, and one a person types counts to none', async () => {
  const typed = (session: string) => [opening(session, '00', `Implement #${checkout}`, true)].map((each) => ({ ...each, prompts: each.prompts.map(({ prompt, isFirst }) => ({ isFirst, prompt: { ...prompt, from: { type: 'person' } as const } })) }))
  const from = sources({ [lead]: typed(lead), [reviewer]: typed(reviewer) }, { [reviewer]: { startedBy: lead } })

  expect(await byTask([request(lead, '01', 1), request(reviewer, '01', 2)], from)).toEqual([[checkout, 2], ['none', 1]])
})

test('a prompt that names two threads counts to neither, and each row holds it as shared with the other', async () => {
  const from = sources({ [lead]: [opening(lead, '00', `Compare #${checkout} and #${search}`)] }, {})
  const rows = await summed([request(lead, '01', 1)], {}, ['task'], from)

  expect(rows.map(({ group, costUsd, requests, shared }) => [group.task, costUsd, requests, shared?.costUsd, shared?.with])).toEqual([
    [checkout, 0, 0, 1, [search]],
    [search, 0, 0, 1, [checkout]],
  ])
})

test('a sum that holds a request priced from its tokens is inferred, and one of only sent prices is not', async () => {
  const from = sources({ [lead]: [opening(lead, '00', `Build #${checkout}`), opening(lead, '10', `Answer #${search}`)] }, {})
  const rows = await summed([{ ...request(lead, '01', 1), isInferred: true }, request(lead, '02', 2), request(lead, '11', 4)], {}, ['task'], from)

  expect(rows.map(({ group, costUsd, isInferred }) => [group.task, costUsd, isInferred])).toEqual([[search, 4, false], [checkout, 3, true]])
})

test("a prompt another session hands over counts to the task its message was sent with, and a subagent's report to the turn that started it", async () => {
  const handed = (minute: string, text: string) => [opening(lead, minute, `Another session sent a message:\n${text}`)].map((each) => ({ ...each, prompts: each.prompts.map(({ prompt, isFirst }) => ({ isFirst, prompt: { ...prompt, from: { type: 'session' } as const } })) }))[0]!
  const from: CostSources = {
    ...sources({ [lead]: [opening(lead, '00', `Build #${checkout}`), handed('10', 'Rerun the search tests'), handed('20', 'The review found nothing.')] }, { [reviewer]: { parent: lead, openedBy: 'toolu_1', openedAt: at('05') } }),
    handedMails: () => [
      { at: at('10'), text: 'Rerun the search tests', from: 'planner', tasks: [search] },
      { at: at('20'), text: 'The review found nothing.', from: reviewer, tasks: [] },
    ],
  }

  expect(await byTask([request(lead, '11', 1), request(lead, '21', 2)], from)).toEqual([[checkout, 2], [search, 1]])
})
