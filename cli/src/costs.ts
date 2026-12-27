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

export type HandedMail = { readonly at: string; readonly text: string; readonly from: string; readonly tasks: readonly string[] }

export type CostSources = {
  openings(session: string, since: string, isAsIndexed?: boolean): Promise<readonly Opening[]>
  tasksOfMail(id: number): readonly string[] | undefined
  handedMails(session: string): readonly HandedMail[]
  startOf(session: string): { readonly task?: string; readonly startedBy?: string; readonly parent?: string; readonly openedBy?: string; readonly openedAt?: string }
  placeOf(session: string): Promise<{ readonly agent?: string; readonly project?: string }>
  commits(since: string): Promise<readonly (Commit & { readonly turn: Turn | undefined })[]>
  replies(within: { readonly since: string; readonly until: string; readonly limit?: number }): Promise<readonly ReplyUsage[]>
  readEverySession(): Promise<unknown>
}

export type MissedRequest = StoredRequest & { readonly isMissing: true }

export type Turn = { readonly session: string; readonly at: string; readonly tasks: readonly string[] }

export const otherWork = () => new Promise<void>((resolve) => setImmediate(resolve))

const openingsAtOnce = 100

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

export function createTurns(sources: CostSources, since: string) {
  const known = new Map<string, Promise<readonly Turn[]>>()
  const subagentOf = (session: string) => {
    const { parent, openedBy, openedAt } = sources.startOf(session)
    return parent === undefined || openedBy === undefined || openedAt === undefined ? undefined : { parent, openedAt }
  }
  const turnIn = (turns: readonly Turn[], at: string) => {
    let [from, to] = [0, turns.length]
    while (from < to) {
      const middle = (from + to) >> 1
      if ((turns[middle] as Turn).at <= at) from = middle + 1
      else to = middle
    }
    return turns[from - 1]
  }
  const handed = new Map<string, readonly HandedMail[]>()
  const handedIn = (session: string, { at, text }: { readonly at: string; readonly text: string }): HandedMail | undefined => {
    const mails = handed.get(session) ?? sources.handedMails(session)
    handed.set(session, mails)
    const away = (mail: HandedMail) => Math.abs(Date.parse(mail.at) - Date.parse(at))
    return mails.filter((mail) => text.includes(mail.text)).toSorted((one, other) => away(one) - away(other))[0]
  }
  const tasksOf = ({ prompt, isFirst }: Opening['prompts'][number], session: string, earlier: readonly Turn[]): readonly string[] => {
    const start = isFirst ? sources.startOf(session) : {}
    if (start.task !== undefined) return [start.task]
    const orOfOpener = (named: readonly string[], from: string | undefined) => {
      const child = from === undefined ? undefined : subagentOf(from)
      return named.length === 0 && child?.parent === session ? (turnIn(earlier, child.openedAt)?.tasks ?? []) : named
    }
    const mail = prompt.from.type === 'session' ? handedIn(session, prompt) : undefined
    if (mail !== undefined) return orOfOpener(mail.tasks, mail.from)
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
      sources.openings(session, from).then(async (openings) => {
        const turns: Turn[] = []
        for (const { at, prompts } of openings) {
          turns.push({ session, at, tasks: [...new Set(prompts.flatMap((each) => tasksOf(each, session, turns)).map(canonicalId))] })
          if (turns.length % openingsAtOnce === 0) await otherWork()
        }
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

export const kindOfReply = (task: string) => (task === '' ? 'turn' : 'subagent')

export function missedReplies(replies: readonly ReplyUsage[], requests: readonly StoredRequest[]): readonly MissedRequest[] {
  const keyOf = ({ session, model, input, output, cacheRead, cacheCreation }: ReplyUsage | StoredRequest) => [session, model, input, output, cacheRead, cacheCreation].join(' ')
  const sent = new Map<string, number>()
  for (const request of requests) sent.set(keyOf(request), (sent.get(keyOf(request)) ?? 0) + 1)
  return replies.flatMap(({ task, ...reply }) => {
    const left = sent.get(keyOf({ task, ...reply })) ?? 0
    sent.set(keyOf({ task, ...reply }), left - 1)
    return left > 0 ? [] : [{ ...reply, kind: kindOfReply(task), costUsd: null, durationMs: null, isInferred: false, isMissing: true }]
  })
}

export const needsTurns = (filter: CostFilter, by: readonly CostKey[]) => filter.task !== undefined || filter.commit !== undefined || by.includes('task') || by.includes('commit')

type Sum = { readonly group: CostRow['group']; readonly spans: (readonly [number, number])[]; costUsd: number; isInferred: boolean; input: number; output: number; cacheRead: number; cacheCreation: number; requests: number; missing: number }

export async function sumCosts(pages: AsyncIterable<readonly (StoredRequest | MissedRequest)[]>, filter: CostFilter, by: readonly CostKey[], sources: CostSources): Promise<readonly CostRow[]> {
  const committed = new Map<string, { readonly at: string; readonly label: string; readonly shas: string[] }[]>()
  const isByCommit = filter.commit !== undefined || by.includes('commit')
  if (isByCommit) {
    for (const { turn, sha } of await sources.commits(filter.since ?? new Date(0).toISOString())) {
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
  const isByPlace = filter.agent !== undefined || filter.project !== undefined || by.includes('agent') || by.includes('project')
  const places = new Map<string, Awaited<ReturnType<CostSources['placeOf']>>>()
  const placeOf = async (session: string) => {
    const place = places.get(session) ?? (await sources.placeOf(session))
    places.set(session, place)
    return place
  }
  const task = filter.task === undefined ? undefined : canonicalId(filter.task)
  const sums = new Map<string, Sum>()
  for await (const page of pages) {
    for (const request of page) {
      const { turn } = request
      const { agent, project } = isByPlace ? await placeOf(turn?.session ?? request.session) : {}
      const commits = isByCommit ? commitsOf(turn) : []
      if (task !== undefined && labelOf(turn?.tasks ?? []) !== task) continue
      if (filter.agent !== undefined && agent !== filter.agent) continue
      if (filter.project !== undefined && project !== filter.project) continue
      if (filter.commit !== undefined && !commits.some((sha) => sha.startsWith(filter.commit as string))) continue
      const labels: Readonly<Record<CostKey, () => string>> = { task: () => labelOf(turn?.tasks ?? []), agent: () => agent ?? 'none', project: () => project ?? 'none', commit: () => commits.join(', ') || 'none', session: () => request.session, model: () => request.model, kind: () => request.kind, day: () => dayOf(request.at) }
      const group = by.map((key) => [key, labels[key]()] as const)
      const key = group.map(([, label]) => label).join('\0')
      const sum: Sum = sums.get(key) ?? { group: Object.fromEntries(group), spans: [], costUsd: 0, isInferred: false, input: 0, output: 0, cacheRead: 0, cacheCreation: 0, requests: 0, missing: 0 }
      sums.set(key, sum)
      sum.costUsd += request.costUsd ?? 0
      sum.isInferred ||= request.isInferred
      sum.input += request.input
      sum.output += request.output
      sum.cacheRead += request.cacheRead
      sum.cacheCreation += request.cacheCreation
      if ('isMissing' in request) sum.missing += 1
      else sum.requests += 1
      if (request.durationMs !== null) sum.spans.push([Date.parse(request.at) - request.durationMs, Date.parse(request.at)])
    }
  }
  return [...sums.values()].map(({ spans, ...sum }) => ({ ...sum, activeMs: lengthOfUnion(spans) })).toSorted((one, other) => other.costUsd - one.costUsd)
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
