import { references } from '@cmodjs/core/src/references.js'
import { person } from './identity.js'
import type { Labels, Log, Message } from './record.js'
import { outsideCode } from './views.js'

export const askLabels = ['proposal', 'question', 'options'] as const

export type AskLabel = (typeof askLabels)[number]

export const hashtagValue = 'hashtag'

const hashtag = /(?<![\w#/&[])#([a-z][a-z0-9-]*)(?![\w:/-])/gi

export const hashtagsOf = (text: string): AskLabel[] => [...new Set([...outsideCode(text).matchAll(hashtag)].map((match) => (match[1] as string).toLowerCase()).filter((word): word is AskLabel => (askLabels as readonly string[]).includes(word)))]

export function hashtagChanges(text: string, labels: Labels): { readonly set: Labels; readonly unset: string[] } {
  const words = hashtagsOf(text)
  return {
    set: Object.fromEntries(words.filter((word) => labels[word] === undefined).map((word) => [word, hashtagValue])),
    unset: Object.entries(labels).flatMap(([key, value]) => (value === hashtagValue && !(words as string[]).includes(key) ? [key] : [])),
  }
}

export const askLabelOf = (message: Message): AskLabel | null => askLabels.find((label) => message.labels[label] !== undefined) ?? null

export const isTag = (message: Message): boolean => !message.deleted && message.by.actor !== person && message.mentions.includes(person)

export const asks = (message: Message): boolean => isTag(message) && askLabelOf(message) !== null

export type Question = { readonly post: string; readonly label: AskLabel; readonly since: string; readonly by: string; readonly isBlock?: true }

export type Answering = { readonly answers?: readonly string[]; readonly mayAnswer?: readonly string[] }

export const postsIn = (log: Log, root: Message): Message[] => [root, ...(log.threads.get(root.id) ?? []).flatMap((id) => log.messages.get(id) ?? [])]

export const isSettled = (log: Log, posts: readonly Message[], question: { readonly post: string; readonly by: string; readonly since: string }) =>
  log.settled.get(question.post)?.some(({ at, isPending }) => at >= question.since && (isPending !== true || posts.some((each) => each.id !== question.post && each.by.actor === question.by && each.createdAt >= at))) === true

const isAnsweredSince = (log: Log, posts: readonly Message[], post: Message, since: string) =>
  posts.some((each, index) => (each.by.actor === person && each !== posts[0] && each.saysAnswers !== true && (each.createdAt > since || (each.createdAt === since && index > posts.indexOf(post)))) || each.answers?.some((answer) => answer.by.actor === person && answer.saysAnswers !== true && answer.createdAt >= since) === true) ||
  isSettled(log, posts, { post: post.id, by: post.by.actor, since })

export const linksIn = (text: string) => references(text).flatMap(({ kind, id }) => (kind === 'thread' ? [id] : []))

export const isToAgent = (text: string): boolean => references(text).some(({ kind, start }) => kind === 'agent' && start === 0)

function askedIn(posts: readonly Message[], by: string, since: string, reason: string): Message {
  const [first] = posts as [Message, ...Message[]]
  const inThread = (id: string | undefined) => posts.find((each) => each.id === id && !each.deleted)
  const linked = posts.findLast((each) => isTag(each) && each.createdAt >= since && each.links.some((id) => inThread(id) !== undefined))
  const before = posts.filter((each) => each.createdAt <= since && !each.deleted)
  const answered = before.findLast((each) => each.by.actor === person && each !== first)?.createdAt ?? ''
  const agents = before.filter((each) => each.by.actor !== person)
  const changed = (each: Message) => each.editedAt ?? each.createdAt
  const theirs = agents.filter((each) => each.by.actor === by)
  return (
    inThread(linked?.links.findLast((id) => inThread(id) !== undefined)) ??
    inThread(linksIn(reason).find((id) => inThread(id) !== undefined)) ??
    agents.findLast((each) => askLabelOf(each) !== null && changed(each) > answered) ??
    (first.by.actor !== person && !first.deleted && (first.by.actor === by || first.editedAt !== null) && changed(first) > answered ? first : undefined) ??
    theirs.findLast((each) => !each.isToAgent) ??
    theirs.at(-1) ??
    agents.at(-1) ??
    first
  )
}

const isOver = (root: Message) => root.deleted || root.task?.state === 'completed' || root.task?.state === 'failed' || root.task?.state === 'canceled'

export function taggedQuestionsOf(log: Log, root: Message): Question[] {
  if (isOver(root)) return []
  const posts = postsIn(log, root)
  return posts.flatMap((post) => (post.asked !== undefined && asks(post) && !isAnsweredSince(log, posts, post, post.asked) ? [{ post: post.id, label: askLabelOf(post) as AskLabel, since: post.asked, by: post.by.actor }] : []))
}

export function questionsOf(log: Log, root: Message): Question[] {
  if (isOver(root)) return []
  const task = root.task
  const posts = postsIn(log, root)
  const tagged = taggedQuestionsOf(log, root)
  const blocker = task?.blockedBy.find((each) => each.kind === 'person' && each.isAsked !== true)
  const held = task?.state === 'blocked' && task.blocked?.kind === 'jordan' ? task.blocked : undefined
  if (blocker === undefined && held === undefined) return tagged
  const note = held?.message === undefined || held.message === null ? undefined : log.messages.get(held.message)
  const since = blocker?.since ?? note?.createdAt ?? root.createdAt
  const by = blocker?.by ?? note?.by.actor ?? root.by.actor
  const post = note ?? askedIn(posts, by, since, task?.blocked?.reason ?? '')
  return [...tagged.filter((each) => each.post !== post.id), { post: post.id, label: askLabelOf(post) ?? 'question', since, by, isBlock: true }]
}

export function questionAt(log: Log, id: string): Question | undefined {
  const message = log.messages.get(id)
  const root = message === undefined ? undefined : log.messages.get(message.re ?? message.id)
  return root === undefined ? undefined : questionsOf(log, root).find((each) => each.post === id)
}

export function answeringOf(log: Log, root: Message | undefined, replyTo: string | null, named: readonly string[] | undefined): Answering {
  if (named !== undefined) return { answers: named.filter((id) => questionAt(log, id) !== undefined) }
  if (root === undefined) return {}
  const open = questionsOf(log, root).map((each) => each.post)
  if (open.length <= 1) return { answers: open }
  for (let id = replyTo; id !== null; id = log.messages.get(id)?.replyTo ?? null) if (open.includes(id)) return { answers: [id] }
  return { answers: [], mayAnswer: open }
}
