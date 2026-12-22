import type { Opening, ReplyUsage } from './history.js'
import { contextOf } from '@cmodjs/core/src/runtime/mail-context.js'
import { Person } from '@cmodjs/core/src/session/context/turn/message/sender.js'
import { canonicalId } from './board/aliases.js'
import type { StoredRequest } from './telemetry.js'

export const costKeys = ['task', 'agent', 'project', 'commit', 'session', 'model', 'kind', 'day'] as const

export type CostKey = (typeof costKeys)[number]

export type CostFilter = { readonly since?: string; readonly until?: string; readonly sessions?: readonly string[]; readonly roles?: readonly string[]; readonly task?: string; readonly agent?: string; readonly project?: string; readonly commit?: string }

export type CostRow = {
  readonly group: Readonly<Partial<Record<CostKey, string>>>
  readonly costUsd: number
  readonly isInferred: boolean
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheCreation: number
  readonly requests: number
  readonly missing: number
  readonly activeMs: number
}

export type Commit = { readonly session: string; readonly at: string; readonly sha: string }

export type CostSources = {
  openings(session: string, since: string): Promise<readonly Opening[]>
  tasksOfMail(id: number): readonly string[] | undefined
  handedMail(session: string, prompt: { readonly at: string; readonly text: string }): { readonly from: string; readonly tasks: readonly string[] } | undefined
  startOf(session: string): { readonly task?: string; readonly startedBy?: string; readonly parent?: string; readonly openedBy?: string; readonly openedAt?: string }
  placeOf(session: string): Promise<{ readonly agent?: string; readonly project?: string }>
  commits(since: string): readonly Commit[]
  replies(within: { readonly since: string; readonly until: string }): Promise<readonly ReplyUsage[]>
}

export type MissedRequest = StoredRequest & { readonly isMissing: true }

type Turn = { readonly session: string; readonly at: string; readonly tasks: readonly string[] }

const mailTag = /<cmod-message (?:id="(\d+)"|from="([^"]+)")[^>]*>\n?([\s\S]*?)(?:<\/cmod-message>|$)/g

const labelOf = (tasks: readonly string[]) => (tasks.length === 0 ? 'none' : tasks.length === 1 ? String(tasks[0]) : 'several')

const dayOf = (at: string) => {
  const date = new Date(at)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
}

const lengthOfUnion = (spans: readonly (readonly [number, number])[]) => {
  let until = 0
  let length = 0
  for (const [from, to] of spans.toSorted((one, other) => one[0] - other[0])) {
    length += Math.max(0, to - Math.max(from, until))
    until = Math.max(until, to)
  }
  return length
}

function createTurns(sources: CostSources, since: string) {
  const known = new Map<string, Promise<readonly Turn[]>>()
  const subagentOf = (session: string) => {
    const { parent, openedBy, openedAt } = sources.startOf(session)
    return parent === undefined || openedBy === undefined || openedAt === undefined ? undefined : { parent, openedAt }
  }
  const turnIn = (turns: readonly Turn[], at: string) => turns.findLast((turn) => turn.at <= at)
  const tasksOf = ({ prompt, isFirst }: Opening['prompts'][number], session: string, earlier: readonly Turn[]): readonly string[] => {
    const start = isFirst ? sources.startOf(session) : {}
    if (start.task !== undefined) return [start.task]
    const orOfOpener = (named: readonly string[], from: string | undefined) => {
      const child = from === undefined ? undefined : subagentOf(from)
      return named.length === 0 && child?.parent === session ? (turnIn(earlier, child.openedAt)?.tasks ?? []) : named
    }
    const handed = prompt.from.type === 'session' ? sources.handedMail(session, prompt) : undefined
    if (handed !== undefined) return orOfOpener(handed.tasks, handed.from)
    const mails = [...prompt.text.matchAll(mailTag)]
    if (mails.length === 0) return prompt.from.type === Person && start.startedBy === undefined ? [] : contextOf(prompt.text).tasks
    return mails.flatMap(([, id, from, text = '']) => {
      const named = (id === undefined ? undefined : sources.tasksOfMail(Number(id))) ?? contextOf(text.trim()).tasks
      return orOfOpener(named, from)
    })
  }
  const turnsOf = (session: string, from: string): Promise<readonly Turn[]> => {
    const key = `${session} ${from}`
    const read =
      known.get(key) ??
      sources.openings(session, from).then((openings) => {
        const turns: Turn[] = []
        for (const { at, prompts } of openings) turns.push({ session, at, tasks: [...new Set(prompts.flatMap((each) => tasksOf(each, session, turns)).map(canonicalId))] })
        return turns
      })
    known.set(key, read)
    return read
  }
  const turnAt = async (session: string, at: string): Promise<Turn | undefined> => {
    const child = subagentOf(session)
    if (child !== undefined) return turnAt(child.parent, child.openedAt)
    return turnIn(await turnsOf(session, at < since ? at : since), at)
  }
  return turnAt
}

export function missedReplies(replies: readonly ReplyUsage[], requests: readonly StoredRequest[]): readonly MissedRequest[] {
  const keyOf = ({ session, model, input, output, cacheRead, cacheCreation }: ReplyUsage | StoredRequest) => [session, model, input, output, cacheRead, cacheCreation].join(' ')
  const sent = new Map<string, number>()
  for (const request of requests) sent.set(keyOf(request), (sent.get(keyOf(request)) ?? 0) + 1)
  return replies.flatMap(({ task, ...reply }) => {
    const left = sent.get(keyOf({ task, ...reply })) ?? 0
    sent.set(keyOf({ task, ...reply }), left - 1)
    return left > 0 ? [] : [{ ...reply, kind: task === '' ? 'turn' : 'subagent', costUsd: null, durationMs: null, isInferred: false, isMissing: true }]
  })
}

export async function sumCosts(requests: readonly (StoredRequest | MissedRequest)[], filter: CostFilter, by: readonly CostKey[], sources: CostSources): Promise<readonly CostRow[]> {
  const since = requests.reduce((earliest, { at }) => (at < earliest ? at : earliest), new Date().toISOString())
  const turnAt = createTurns(sources, since)
  const needsTurns = filter.task !== undefined || filter.commit !== undefined || by.includes('task') || by.includes('commit')
  const committed = new Map<string, { readonly at: string; readonly label: string; readonly shas: string[] }[]>()
  if (filter.commit !== undefined || by.includes('commit')) {
    for (const { session, at, sha } of sources.commits(since)) {
      const turn = await turnAt(session, at)
      if (turn === undefined) continue
      const turns = committed.get(turn.session) ?? []
      const held = turns.find((each) => each.at === turn.at)
      if (held === undefined) turns.push({ at: turn.at, label: turn.tasks.join(), shas: [sha] })
      else held.shas.push(sha)
      committed.set(turn.session, turns)
    }
    for (const turns of committed.values()) turns.sort((one, other) => one.at.localeCompare(other.at))
  }
  const commitsOf = (turn: Turn | undefined): readonly string[] => (turn === undefined ? [] : (committed.get(turn.session)?.find((each) => each.at >= turn.at && each.label === turn.tasks.join())?.shas ?? []))
  const places = new Map<string, ReturnType<CostSources['placeOf']>>()
  const placeOf = (session: string) => {
    const place = places.get(session) ?? sources.placeOf(session)
    places.set(session, place)
    return place
  }
  const task = filter.task === undefined ? undefined : canonicalId(filter.task)
  type Group = { readonly group: CostRow['group']; readonly held: (StoredRequest | MissedRequest)[] }
  const groups = new Map<string, Group>()
  for (const request of requests) {
    const turn = needsTurns ? await turnAt(request.session, request.at) : undefined
    const { agent, project } = await placeOf(turn?.session ?? request.session)
    const commits = commitsOf(turn)
    if (task !== undefined && labelOf(turn?.tasks ?? []) !== task) continue
    if (filter.agent !== undefined && agent !== filter.agent) continue
    if (filter.project !== undefined && project !== filter.project) continue
    if (filter.commit !== undefined && !commits.some((sha) => sha.startsWith(filter.commit as string))) continue
    const labels: Readonly<Record<CostKey, string>> = { task: labelOf(turn?.tasks ?? []), agent: agent ?? 'none', project: project ?? 'none', commit: commits.join(', ') || 'none', session: request.session, model: request.model, kind: request.kind, day: dayOf(request.at) }
    const group = Object.fromEntries(by.map((key) => [key, labels[key]]))
    const key = JSON.stringify(group)
    const found: Group = groups.get(key) ?? { group, held: [] }
    found.held.push(request)
    groups.set(key, found)
  }
  const total = (held: readonly StoredRequest[], count: (request: StoredRequest) => number) => held.reduce((sum, request) => sum + count(request), 0)
  return [...groups.values()]
    .map(({ group, held }) => ({
      group,
      costUsd: total(held, (each) => each.costUsd ?? 0),
      isInferred: held.some((each) => each.isInferred),
      input: total(held, (each) => each.input),
      output: total(held, (each) => each.output),
      cacheRead: total(held, (each) => each.cacheRead),
      cacheCreation: total(held, (each) => each.cacheCreation),
      requests: held.filter((each) => !('isMissing' in each)).length,
      missing: held.filter((each) => 'isMissing' in each).length,
      activeMs: lengthOfUnion(held.map((each) => [Date.parse(each.at) - (each.durationMs ?? 0), Date.parse(each.at)])),
    }))
    .toSorted((one, other) => other.costUsd - one.costUsd)
}

export function mergedRows(rows: readonly CostRow[]): readonly CostRow[] {
  const merged = new Map<string, CostRow>()
  for (const row of rows) {
    const key = JSON.stringify(row.group)
    const held = merged.get(key)
    merged.set(key, held === undefined ? row : { group: row.group, costUsd: held.costUsd + row.costUsd, isInferred: held.isInferred || row.isInferred, input: held.input + row.input, output: held.output + row.output, cacheRead: held.cacheRead + row.cacheRead, cacheCreation: held.cacheCreation + row.cacheCreation, requests: held.requests + row.requests, missing: held.missing + row.missing, activeMs: held.activeMs + row.activeMs })
  }
  return [...merged.values()].toSorted((one, other) => other.costUsd - one.costUsd)
}
