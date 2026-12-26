import { isTag, postsIn, questionsOf, type Question } from './asks.js'
import { directMembers } from './direct.js'
import { person } from './identity.js'
import type { Log, Message } from './record.js'

export type Why = 'question' | 'tag' | 'follow' | 'direct'

export type Period = { readonly from: string; readonly until: string | null }

export type PersonActs = {
  readonly follows: readonly Period[]
  // While a direct message stood on mentions or mute.
  readonly quiet: readonly Period[]
  // While the thread is on nothing, the moment it was set. Nothing that came after it reaches the item.
  readonly silencedAt: string | undefined
  readonly doneAt: string | undefined
  readonly unreadAt: string | undefined
  readonly snooze: { readonly until: string; readonly at: string } | undefined
  readonly isSaved: boolean
  // The moment the first computer ran this rule. What happened before it follows the old rule: a reply, a reaction, or the end of a thread cleared the item.
  readonly manualAt: string
}

export type PersonItem = {
  readonly thread: string
  readonly why: Why | null
  readonly post: string
  readonly question: Question | null
  readonly questions: readonly Question[]
  readonly isUnread: boolean
  readonly isAnswered: boolean
  readonly isReached: boolean
  readonly reached: readonly string[]
  readonly clearedAt: string | null
  readonly snooze: { readonly until: string; readonly at: string } | null
  readonly at: string
}

const latest = (...times: (string | undefined)[]): string => times.reduce<string>((found, each) => (each !== undefined && each > found ? each : found), '')

export function personItemOf(log: Log, root: Message, acts: PersonActs): PersonItem | undefined {
  const posts = postsIn(log, root)
  const isHeard = (at: string) => acts.silencedAt === undefined || at <= acts.silencedAt
  const questions = questionsOf(log, root).filter((each) => isHeard(each.since)).sort((left, right) => left.since.localeCompare(right.since))
  const closedAt = root.task?.closed?.at ?? root.closed?.at
  const before = (at: string | undefined) => (at !== undefined && at <= acts.manualAt ? at : undefined)
  const settledAt = latest(acts.doneAt, before(closedAt))
  const lastAct = latest(settledAt, before(root.acted?.findLast((at) => at <= acts.manualAt)))
  const isWithin = (periods: readonly Period[], at: string) => periods.some((period) => at > period.from && (period.until === null || at <= period.until))
  const tags = posts.filter((post) => post.tagged !== undefined && isTag(post) && isHeard(post.tagged)).map((post) => ({ post, why: 'tag' as const, at: post.tagged as string }))
  const agent = directMembers(root.channel)?.[1]
  const isUntaggedReach = (post: Message, index: number) => (agent === undefined ? index > 0 && post.by.actor !== person && isWithin(acts.follows, post.createdAt) : post.by.actor === agent && !isWithin(acts.quiet, post.createdAt))
  const untagged = posts.filter((post, index) => !post.deleted && isUntaggedReach(post, index) && !tags.some((tag) => tag.post === post)).map((post) => ({ post, why: agent === undefined ? ('follow' as const) : ('direct' as const), at: post.createdAt }))
  // A block on the person reaches them at its post, also once it is over, unless it was over before the moment.
  const blocks = (root.asks ?? []).flatMap((ask) => {
    const post = log.messages.get(ask.post)
    return post === undefined || post.deleted || post.asked !== undefined || (ask.endedAt !== undefined && ask.endedAt <= acts.manualAt) ? [] : [{ post, why: 'tag' as const, at: ask.since }]
  })
  const reaches = [...tags, ...untagged, ...blocks].filter((reach) => isHeard(reach.at)).sort((left, right) => left.at.localeCompare(right.at))
  const unread = reaches.filter((reach) => reach.at > lastAct).at(-1)
  const isPutBack = latest(acts.unreadAt) > lastAct
  const shown = unread ?? reaches.at(-1)
  const [first] = questions
  const answeredAt = latest(...(root.acted ?? []))
  const lastReachedAt = latest(...reaches.map((reach) => reach.at), ...questions.map((each) => each.since))
  if (first === undefined && shown === undefined && !acts.isSaved) return undefined
  const isBack = isPutBack && latest(acts.unreadAt) > settledAt
  // A person's Done clears every question asked before it, until the Unread act puts them back.
  const asking = acts.doneAt !== undefined && !(latest(acts.unreadAt) > acts.doneAt) ? questions.filter((each) => each.since > (acts.doneAt as string)) : questions
  const [question] = asking
  const isCleared = question === undefined && !isBack && settledAt !== '' && !reaches.some((reach) => reach.at > settledAt)
  const post = question?.post ?? shown?.post.id ?? first?.post ?? posts.at(-1)?.id ?? root.id
  const snooze = acts.snooze !== undefined && !questions.some((each) => each.since > (acts.snooze as { readonly at: string }).at) ? acts.snooze : null
  return {
    thread: root.id,
    why: question !== undefined ? 'question' : unread !== undefined ? unread.why : first !== undefined ? 'question' : (shown?.why ?? null),
    post,
    question: question ?? first ?? null,
    questions,
    isUnread: question !== undefined || unread !== undefined || isPutBack,
    // The person replied or reacted after what last reached them, and has not put the item back since.
    isAnswered: question === undefined && answeredAt > lastReachedAt && !(latest(acts.unreadAt) > answeredAt),
    isReached: first !== undefined || shown !== undefined,
    reached: posts.filter((each) => asking.some((asked) => asked.post === each.id) || reaches.some((reach) => reach.post === each && reach.at > settledAt)).map((each) => each.id),
    clearedAt: isCleared ? settledAt : null,
    snooze,
    at: question?.since ?? shown?.at ?? first?.since ?? log.messages.get(post)?.createdAt ?? root.createdAt,
  }
}
