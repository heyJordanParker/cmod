import { references } from '@cmodjs/core/src/references.js'
import { person } from './identity.js'
import type { Labels, Log, Message } from './record.js'
import { mentionsOf, outsideCode } from './views.js'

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

const personNamed = new RegExp(`@\\[?${person}`, 'i')

export const isTag = (message: Message): boolean => !message.deleted && message.by.actor !== person && personNamed.test(message.text) && mentionsOf(message.text).has(person)

export const asks = (message: Message): boolean => isTag(message) && askLabelOf(message) !== null

export type Question = { readonly post: string; readonly label: AskLabel; readonly since: string; readonly by: string }

export const postsIn = (log: Log, root: Message): Message[] => [root, ...(log.threads.get(root.id) ?? []).flatMap((id) => log.messages.get(id) ?? [])]

const isAnsweredSince = (posts: readonly Message[], post: Message, since: string) => posts.some((each, index) => each.by.actor === person && each !== posts[0] && (each.createdAt > since || (each.createdAt === since && index > posts.indexOf(post))))

const linksOf = (text: string) => references(text).flatMap(({ kind, id }) => (kind === 'thread' ? [id] : []))

const isToAgent = (message: Message) => references(message.text).some(({ kind, start }) => kind === 'agent' && start === 0)

function askedIn(posts: readonly Message[], by: string, since: string, reason: string): Message {
  const [first] = posts as [Message, ...Message[]]
  const inThread = (id: string | undefined) => posts.find((each) => each.id === id && !each.deleted)
  const linked = posts.findLast((each) => isTag(each) && each.createdAt >= since && linksOf(each.text).some((id) => inThread(id) !== undefined))
  const before = posts.filter((each) => each.createdAt <= since && !each.deleted)
  const answered = before.findLast((each) => each.by.actor === person && each !== first)?.createdAt ?? ''
  const agents = before.filter((each) => each.by.actor !== person)
  const changed = (each: Message) => each.editedAt ?? each.createdAt
  const theirs = agents.filter((each) => each.by.actor === by)
  return (
    inThread(linked === undefined ? undefined : linksOf(linked.text).findLast((id) => inThread(id) !== undefined)) ??
    inThread(linksOf(reason).find((id) => inThread(id) !== undefined)) ??
    agents.findLast((each) => askLabelOf(each) !== null && changed(each) > answered) ??
    (first.by.actor !== person && !first.deleted && (first.by.actor === by || first.editedAt !== null) && changed(first) > answered ? first : undefined) ??
    theirs.findLast((each) => !isToAgent(each)) ??
    theirs.at(-1) ??
    agents.at(-1) ??
    first
  )
}

const isOver = (root: Message) => root.deleted || root.task?.state === 'completed' || root.task?.state === 'failed' || root.task?.state === 'canceled'

export function taggedQuestionsOf(log: Log, root: Message): Question[] {
  if (isOver(root)) return []
  const posts = postsIn(log, root)
  return posts.flatMap((post) => (post.asked !== undefined && asks(post) && !isAnsweredSince(posts, post, post.asked) ? [{ post: post.id, label: askLabelOf(post) as AskLabel, since: post.asked, by: post.by.actor }] : []))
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
  return [...tagged.filter((each) => each.post !== post.id), { post: post.id, label: askLabelOf(post) ?? 'question', since, by }]
}
