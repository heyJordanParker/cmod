import type { Opening, ReplyUsage } from './history.js'
import { contextOf } from '@cmodjs/core/src/runtime/mail-context.js'
import { Person } from '@cmodjs/core/src/session/context/turn/message/sender.js'
import { canonicalId } from './board/aliases.js'
import type { StoredRequest } from './telemetry.js'

export const costKeys = ['task', 'agent', 'project', 'commit', 'session', 'model', 'kind', 'day'] as const

export type CostKey = (typeof costKeys)[number]

export type CostFilter = { readonly since?: string; readonly until?: string; readonly sessions?: readonly string[]; readonly roles?: readonly string[]; readonly task?: string; readonly agent?: string; readonly project?: string; readonly commit?: string }

export type Total = { readonly costUsd: number; readonly input: number; readonly output: number; readonly cacheRead: number; readonly cacheCreation: number; readonly requests: number; readonly activeMs: number }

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
  readonly shared?: Total & { readonly with: readonly string[] }
  readonly leftOut?: Total
}

export type Claim = { readonly task: string; readonly actor: string; readonly from: string; readonly until: string; readonly to?: string }

export type HandedMail = { readonly at: string; readonly text: string; readonly from: string; readonly tasks: readonly string[] }

export type CostSources = {
  openings(session: string, since: string): Promise<readonly Opening[]>
  tasksOfMail(id: number): readonly string[] | undefined
  handedMails(session: string): readonly HandedMail[]
  startOf(session: string): { readonly task?: string; readonly startedBy?: string; readonly parent?: string; readonly openedBy?: string; readonly openedAt?: string }
  placeOf(session: string): Promise<{ readonly agent?: string; readonly project?: string }>
  claims(since: string): readonly Claim[]
  sessionsOf(actor: string): readonly string[]
  indexedUpto(session: string): Promise<string | undefined>
  replies(within: { readonly since: string; readonly until: string; readonly limit?: number }): Promise<readonly ReplyUsage[]>
  readEverySession(): Promise<unknown>
}

export type MissedRequest = StoredRequest & { readonly isMissing: true }

export type Turn = { readonly session: string; readonly at: string; readonly tasks: readonly string[] }

export type StoredTurn = Turn & { readonly id?: number; readonly commits?: readonly { readonly sha: string; readonly at: string }[] }

export const otherWork = () => new Promise<void>((resolve) => setImmediate(resolve))

const openingsAtOnce = 100

const mailTag = /<cmod-message (?:id="(\d+)"|from="([^"]+)")[^>]*>\n?([\s\S]*?)(?:<\/cmod-message>|$)/g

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

export function missedReplies(replies: readonly ReplyUsage[], requests: readonly Pick<StoredRequest, 'session' | 'model' | 'input' | 'output' | 'cacheRead' | 'cacheCreation'>[]): readonly (MissedRequest & { readonly id: string })[] {
  const keyOf = ({ session, model, input, output, cacheRead, cacheCreation }: ReplyUsage | (typeof requests)[number]) => [session, model, input, output, cacheRead, cacheCreation].join(' ')
  const sent = new Map<string, number>()
  for (const request of requests) sent.set(keyOf(request), (sent.get(keyOf(request)) ?? 0) + 1)
  return replies.flatMap(({ task, ...reply }) => {
    const left = sent.get(keyOf({ task, ...reply })) ?? 0
    sent.set(keyOf({ task, ...reply }), left - 1)
    return left > 0 ? [] : [{ ...reply, kind: kindOfReply(task), costUsd: null, durationMs: null, isInferred: false, isMissing: true }]
  })
}

type Part = { costUsd: number; input: number; output: number; cacheRead: number; cacheCreation: number; requests: number; readonly spans: (readonly [number, number])[] }

const emptyPart = (): Part => ({ costUsd: 0, input: 0, output: 0, cacheRead: 0, cacheCreation: 0, requests: 0, spans: [] })

const addTo = (part: Part, request: StoredRequest | MissedRequest) => {
  part.costUsd += request.costUsd ?? 0
  part.input += request.input
  part.output += request.output
  part.cacheRead += request.cacheRead
  part.cacheCreation += request.cacheCreation
  part.requests += 1
  if (request.durationMs !== null) part.spans.push([Date.parse(request.at) - request.durationMs, Date.parse(request.at)])
}

export const totalOf = ({ spans, ...part }: Part): Total => ({ ...part, activeMs: lengthOfUnion(spans) })

type Sum = { readonly group: CostRow['group']; readonly own: Part; readonly shared: Part; readonly others: Set<string>; isInferred: boolean; missing: number }

const noOne = ['none'] as const

export async function sumCosts(pages: AsyncIterable<readonly (StoredRequest | MissedRequest)[]>, filter: CostFilter, by: readonly CostKey[], sources: Pick<CostSources, 'placeOf'>): Promise<readonly CostRow[]> {
  const isByPlace = filter.agent !== undefined || filter.project !== undefined || by.includes('agent') || by.includes('project')
  const places = new Map<string, Awaited<ReturnType<CostSources['placeOf']>>>()
  const placeOf = async (session: string) => {
    const place = places.get(session) ?? (await sources.placeOf(session))
    places.set(session, place)
    return place
  }
  const task = filter.task === undefined ? undefined : canonicalId(filter.task)
  const isTasked = task !== undefined || by.includes('task')
  const isCommitted = filter.commit !== undefined || by.includes('commit')
  const sums = new Map<string, Sum>()
  for await (const page of pages) {
    for (const request of page) {
      const { turn } = request
      const tasks = turn?.tasks ?? []
      const shas = [...new Set((turn?.commits ?? []).filter((commit) => filter.commit !== undefined || ((filter.since === undefined || commit.at >= filter.since) && (filter.until === undefined || commit.at < filter.until))).map((commit) => commit.sha))]
      if (isCommitted && shas.length === 0 && (turn?.commits?.length ?? 0) > 0 && filter.commit === undefined) continue
      const named = filter.commit === undefined ? shas : shas.filter((sha) => sha.startsWith(filter.commit as string))
      if ((task !== undefined && !tasks.includes(task)) || (filter.commit !== undefined && named.length === 0)) continue
      const { agent, project } = isByPlace ? await placeOf(turn?.session ?? request.session) : {}
      if ((filter.agent !== undefined && agent !== filter.agent) || (filter.project !== undefined && project !== filter.project)) continue
      const allTasks = tasks.length === 0 ? noOne : tasks
      const allCommits = shas.length === 0 ? noOne : shas
      const isShared = (isTasked && allTasks.length > 1) || (isCommitted && allCommits.length > 1)
      for (const taskLabel of isTasked ? (task === undefined ? allTasks : [task]) : [undefined]) {
        for (const commitLabel of isCommitted ? (filter.commit === undefined ? allCommits : named) : [undefined]) {
          const labels: Readonly<Record<CostKey, () => string>> = { task: () => taskLabel ?? 'none', agent: () => agent ?? 'none', project: () => project ?? 'none', commit: () => commitLabel ?? 'none', session: () => request.session, model: () => request.model, kind: () => request.kind, day: () => dayOf(request.at) }
          const group = by.map((key) => [key, labels[key]()] as const)
          const key = group.map(([, label]) => label).join('\0')
          const sum: Sum = sums.get(key) ?? { group: Object.fromEntries(group), own: emptyPart(), shared: emptyPart(), others: new Set(), isInferred: false, missing: 0 }
          sums.set(key, sum)
          sum.isInferred ||= request.isInferred
          if (isShared) {
            addTo(sum.shared, request)
            for (const other of [...(isTasked ? allTasks.filter((label) => label !== taskLabel) : []), ...(isCommitted ? allCommits.filter((label) => label !== commitLabel) : [])]) sum.others.add(other)
          } else {
            addTo(sum.own, request)
            if (request.isMissing === true) sum.missing += 1
          }
        }
      }
    }
  }
  return [...sums.values()]
    .map(({ group, own, shared, others, isInferred, missing }): CostRow => {
      const total = totalOf(own)
      return { group, ...total, requests: total.requests - missing, isInferred, missing, ...(shared.requests === 0 ? {} : { shared: { ...totalOf(shared), with: [...others] } }) }
    })
    .toSorted((one, other) => other.costUsd - one.costUsd)
}

const sumOf = (one: Total, other: Total): Total => ({ costUsd: one.costUsd + other.costUsd, input: one.input + other.input, output: one.output + other.output, cacheRead: one.cacheRead + other.cacheRead, cacheCreation: one.cacheCreation + other.cacheCreation, requests: one.requests + other.requests, activeMs: one.activeMs + other.activeMs })

export function mergedRows(rows: readonly CostRow[]): readonly CostRow[] {
  const merged = new Map<string, CostRow>()
  for (const row of rows) {
    const key = JSON.stringify(row.group)
    const held = merged.get(key)
    if (held === undefined) {
      merged.set(key, row)
      continue
    }
    const shared = held.shared === undefined ? row.shared : row.shared === undefined ? held.shared : { ...sumOf(held.shared, row.shared), with: [...new Set([...held.shared.with, ...row.shared.with])] }
    const leftOut = held.leftOut === undefined ? row.leftOut : row.leftOut === undefined ? held.leftOut : sumOf(held.leftOut, row.leftOut)
    merged.set(key, { group: row.group, ...sumOf(held, row), isInferred: held.isInferred || row.isInferred, missing: held.missing + row.missing, ...(shared === undefined ? {} : { shared }), ...(leftOut === undefined ? {} : { leftOut }) })
  }
  return [...merged.values()].toSorted((one, other) => other.costUsd - one.costUsd)
}
