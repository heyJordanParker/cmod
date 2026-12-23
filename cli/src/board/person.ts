import { isTag, postsIn, questionsOf, type Question } from './asks.js'
import { person } from './identity.js'
import type { Log, Message } from './record.js'

export type Why = 'question' | 'tag' | 'follow'

export type PersonActs = {
  readonly followedAt: string | undefined
  readonly doneAt: string | undefined
  readonly unreadAt: string | undefined
  readonly snooze: { readonly until: string; readonly at: string } | undefined
  readonly isSaved: boolean
}

export type PersonItem = {
  readonly thread: string
  readonly why: Why | null
  readonly post: string
  readonly question: Question | null
  readonly questions: readonly Question[]
  readonly isUnread: boolean
  readonly isReached: boolean
  readonly reached: readonly string[]
  readonly clearedAt: string | null
  readonly snooze: { readonly until: string; readonly at: string } | null
  readonly at: string
}

const latest = (...times: (string | undefined)[]): string => times.reduce<string>((found, each) => (each !== undefined && each > found ? each : found), '')

export function personItemOf(log: Log, root: Message, acts: PersonActs): PersonItem | undefined {
  const posts = postsIn(log, root)
  const questions = questionsOf(log, root).sort((left, right) => left.since.localeCompare(right.since))
  const closedAt = root.task?.closed?.at
  const settledAt = latest(acts.doneAt, closedAt)
  const lastAct = latest(settledAt, root.actedAt)
  const followedAt = acts.followedAt
  const tags = posts.filter((post) => post.tagged !== undefined && isTag(post)).map((post) => ({ post, why: 'tag' as const, at: post.tagged as string }))
  const replies = followedAt === undefined ? [] : posts.slice(1).filter((post) => !post.deleted && post.by.actor !== person && post.createdAt > followedAt && !tags.some((tag) => tag.post === post)).map((post) => ({ post, why: 'follow' as const, at: post.createdAt }))
  const reaches = [...tags, ...replies].sort((left, right) => left.at.localeCompare(right.at))
  const unread = reaches.filter((reach) => reach.at > lastAct && (closedAt === undefined || reach.why === 'tag')).at(-1)
  const isPutBack = latest(acts.unreadAt) > lastAct
  const shown = unread ?? reaches.at(-1)
  const [first] = questions
  if (first === undefined && shown === undefined && !acts.isSaved) return undefined
  const isBack = isPutBack && latest(acts.unreadAt) > settledAt
  // A person's Done clears every question asked before it, until the Unread act puts them back.
  const asking = acts.doneAt !== undefined && !(latest(acts.unreadAt) > acts.doneAt) ? questions.filter((each) => each.since > (acts.doneAt as string)) : questions
  const [question] = asking
  const isCleared = question === undefined && !isBack && settledAt !== '' && !reaches.some((reach) => reach.at > settledAt && (closedAt === undefined || reach.why === 'tag'))
  const post = question?.post ?? shown?.post.id ?? first?.post ?? posts.at(-1)?.id ?? root.id
  const snooze = acts.snooze !== undefined && !questions.some((each) => each.since > (acts.snooze as { readonly at: string }).at) ? acts.snooze : null
  return {
    thread: root.id,
    why: question !== undefined ? 'question' : unread !== undefined ? unread.why : first !== undefined ? 'question' : (shown?.why ?? null),
    post,
    question: question ?? first ?? null,
    questions,
    isUnread: question !== undefined || unread !== undefined || isPutBack,
    isReached: first !== undefined || shown !== undefined,
    reached: posts.filter((each) => asking.some((asked) => asked.post === each.id) || reaches.some((reach) => reach.post === each && reach.at > settledAt)).map((each) => each.id),
    clearedAt: isCleared ? settledAt : null,
    snooze,
    at: question?.since ?? shown?.at ?? first?.since ?? log.messages.get(post)?.createdAt ?? root.createdAt,
  }
}
