import { asks, isTag, isToAgent, linksIn, questionAt, questionsOf, taggedQuestionsOf, type Answering, type Question } from './asks.js'
import { isFinished, keyOf } from './blockers.js'
import { person } from './identity.js'
import { mappedActors } from './canon.js'
import { aliasOfRoot } from './aliases.js'
import { mentionsOf } from './views.js'
import type { Stream, Streamed } from './stream.js'
import { titleOf } from '@cmodjs/core/src/references.js'
import type { BoardLabelChange, BoardLook } from '@cmodjs/core/src/mod.js'
import type { ArtifactType } from '@cmodjs/core/src/artifacts.js'
export const taskLabel = 'board.task'

export type TaskState = 'waiting' | 'ready' | 'claimed' | 'blocked' | 'completed' | 'failed' | 'canceled'

export type By = { readonly actor: string; readonly principal: string; readonly profile: string | null }

export type Labels = Record<string, string>

export type Attachment = { id: string; name: string; type: string; size: number }

export type Cause =
  | { readonly kind: 'person'; readonly person: string }
  | { readonly kind: 'agent'; readonly agent: string }
  | { readonly kind: 'thread'; readonly thread: string }
  | { readonly kind: 'reply'; readonly reply: string }
  | { readonly kind: 'check'; readonly command: string; readonly folder: string; readonly every: number; readonly device: string; readonly exit: number | null }

export type Blocker = Cause & { readonly by: string; readonly since: string; readonly isAsked?: true }

export type Task = {
  state: TaskState
  owner: string
  by: string
  for: string | null
  blockedBy: Blocker[]
  epoch: number
  claim: { actor: string; until: string; token: string } | null
  blocked: { kind: string | null; reason: string; message: string | null } | null
  result: string | null
  reason: string | null
  closed?: { at: string; by: string } | null
}

export type Message = {
  id: string
  key: string | null
  taskKey?: string
  channel: string
  textAt: number
  title: string
  mentions: readonly string[]
  links: readonly string[]
  isToAgent: boolean
  re: string | null
  replyTo: string | null
  labels: Labels
  reactions: Record<string, string[]>
  by: By
  noSync: boolean
  attachments: readonly Attachment[]
  createdAt: string
  editedAt: string | null
  schedule?: { id: string; n: number }
  task?: Task
  closed?: { at: string; by: string; as: 'completed' | 'canceled' }
  version: number
  revision: number
  deleted: boolean
  asked?: string
  hasAsked?: true
  tagged?: string
  acted?: string[]
  reacts?: { by: string; at: string; emoji: string }[]
  asks?: Ask[]
  answered?: readonly string[]
  saysAnswers?: true
  answersTo?: readonly string[]
  answers?: Answered[]
}

type AnswerData = { readonly id: string; readonly artifact: string; readonly version: number; readonly text: string; readonly items: Readonly<Record<string, string>> }

export type AnsweredOn = { readonly post: string } | { readonly session: string }

export type Answered = Omit<AnswerData, 'items'> & { readonly on: AnsweredOn; readonly by: By; readonly createdAt: string; readonly seq: number; readonly answered?: readonly string[]; readonly saysAnswers?: true }

export type Ask = Question & { endedAt?: string }

type Of<Type extends string, Payload> = { readonly seq: number; readonly at: string; readonly type: Type; readonly payload: Payload }

type OnMessage = { readonly id: string; readonly thread: string }
type OnTask = OnMessage
type ByWhom = { readonly by: By }

export type ThreadEntry =
  | Of<'message.posted', { readonly id: string; readonly key: string | null; readonly channel: string; readonly text: string; readonly re: string | null; readonly replyTo: string | null; readonly labels: Labels; readonly noSync: boolean; readonly attachments?: readonly Attachment[]; readonly by: By; readonly schedule?: { readonly id: string; readonly n: number } } & Answering>
  | Of<'message.edited', OnMessage & ByWhom & { readonly text: string }>
  | Of<'message.deleted', OnMessage & ByWhom>
  | Of<'thread.moved', OnMessage & ByWhom & { readonly from: string; readonly to: string }>
  | Of<'reaction.added' | 'reaction.removed', OnMessage & ByWhom & { readonly emoji: string }>
  | Of<'artifact.answered', OnMessage & ByWhom & { readonly answer: AnswerData } & Answering>
  | Of<'labels.changed', OnMessage & ByWhom & { readonly set: Labels; readonly unset: readonly string[] }>
  | Of<'task.created', OnTask & ByWhom & { readonly needs: readonly string[]; readonly for: string | null; readonly key?: string }>
  | Of<'task.assigned', OnTask & ByWhom & { readonly for: string | null }>
  | Of<'task.blockedByAdded', OnTask & ByWhom & { readonly added: readonly Cause[] }>
  | Of<'task.blockedByRemoved', OnTask & ByWhom & { readonly removed: readonly string[]; readonly because?: string }>
  | Of<'task.checked', OnTask & { readonly command: string; readonly exit: number }>
  | Of<'task.ready', OnTask & { readonly for: string | null; readonly because?: string }>
  | Of<'task.claimed', OnTask & ByWhom & { readonly epoch: number; readonly until: string; readonly token: string }>
  | Of<'task.renewed', OnTask & ByWhom & { readonly epoch: number; readonly until: string }>
  | Of<'task.expired', OnTask & { readonly epoch: number }>
  | Of<'task.completed', OnTask & ByWhom & { readonly epoch: number | null; readonly result: string | null }>
  | Of<'task.failed', OnTask & ByWhom & { readonly epoch: number; readonly reason: string }>
  | Of<'task.blocked', OnTask & ByWhom & { readonly kind: string | null; readonly reason: string; readonly message?: string | null }>
  | Of<'task.unblocked', OnTask & ByWhom>
  | Of<'task.canceled', OnTask & ByWhom & { readonly reason: string | null }>
  | Of<'task.reopened', OnTask & ByWhom & { readonly reason: string | null }>
  | Of<'thread.adopted', OnMessage & { readonly epoch: number; readonly from: string }>

export type PostedEntry = Extract<ThreadEntry, { readonly type: 'message.posted' }>

export type ChannelRule = { readonly channels: readonly string[]; readonly labels: readonly string[] }

type OnChannel = ByWhom & { readonly channel: string }

export type ChannelEntry =
  | Of<'channel.created', OnChannel & { readonly rules?: readonly ChannelRule[] }>
  | Of<'channel.renamed', OnChannel & { readonly to: string }>
  | Of<'channel.archived' | 'channel.unarchived' | 'channel.deleted', OnChannel>

export type Look = BoardLook

export type PersonEntry =
  | Of<'person.named', ByWhom & { readonly name?: string; readonly look?: Look | null }>
  | Of<'agent.named', ByWhom & { readonly name: string; readonly isExternal?: true }>

export type AgentProfile = { readonly name: string; readonly isExternal: boolean; readonly at: string }

export type ArtifactEntry =
  | Of<'artifact.answered', ByWhom & { readonly session: string; readonly answer: AnswerData }>
  | Of<'artifact.published', ByWhom & { readonly id: string; readonly version: number; readonly title: string; readonly type: ArtifactType; readonly file: string; readonly on: string; readonly text: string }>
  | Of<'artifact.deleted', ByWhom & { readonly id: string }>

export type BoardEntry = ThreadEntry | ChannelEntry | PersonEntry | ArtifactEntry

export type AnsweredEntry = Extract<BoardEntry, { readonly type: 'artifact.answered' }>

export const isThreadEntry = (entry: BoardEntry): entry is ThreadEntry => !entry.type.startsWith('channel.') && entry.type !== 'person.named' && entry.type !== 'agent.named' && (!entry.type.startsWith('artifact.') || 'thread' in entry.payload)

export const isChannelEntry = (entry: BoardEntry): entry is ChannelEntry => entry.type.startsWith('channel.')

export type EntryType = BoardEntry['type']

export type Thread = { readonly root: Message; readonly replies: Message[] }

export type ChannelState = { readonly rules: readonly ChannelRule[] | null; archived: boolean }

export type ArtifactState = { readonly id: string; title: string; kind: ArtifactType; text: string; readonly by: By; readonly createdAt: string; updatedAt: string; readonly versions: Map<number, { readonly file: string; readonly on: string; readonly by: By; readonly at: string }>; isDeleted: boolean }

export type Log = {
  readonly artifacts: Map<string, ArtifactState>
  readonly answers: Map<string, Answered>
  readonly channels: Map<string, ChannelState>
  readonly messages: Map<string, Message>
  readonly threads: Map<string, string[]>
  readonly threadSequences: Map<string, number[]>
  readonly edits: Map<string, readonly { readonly textAt: number; readonly at: string; readonly actor: string }[]>
  readonly adopted: Map<string, number>
  readonly labelChanges: Map<string, BoardLabelChange[]>
  readonly aliases: Map<string, string>
  readonly touched: Map<string, number>
  readonly claimed: Set<string>
  readonly settled: Map<string, readonly { readonly at: string; readonly isPending?: true }[]>
  person: string | null
  look: Look | null
  readonly agents: Map<string, AgentProfile>
  readonly canon?: (actor: string) => string
  seq: number
}

export const emptyLog = (canon?: (actor: string) => string): Log => ({ artifacts: new Map(), answers: new Map(), channels: new Map(), messages: new Map(), threads: new Map(), threadSequences: new Map(), edits: new Map(), adopted: new Map(), labelChanges: new Map(), aliases: new Map(), touched: new Map(), claimed: new Set(), settled: new Map(), person: null, look: null, agents: new Map(), ...(canon === undefined ? {} : { canon }), seq: 0 })

// threadOfEntry is the thread an entry belongs to. An entry of a channel belongs to no thread, and changes the posts of every thread in it.
export const threadOfEntry = (entry: BoardEntry): string | undefined => (!isThreadEntry(entry) ? undefined : entry.type === 'message.posted' ? (entry.payload.re ?? entry.payload.id) : entry.payload.thread)

export const textOfEntry = (entry: BoardEntry): string | undefined => (entry.type === 'message.posted' || entry.type === 'message.edited' ? entry.payload.text : undefined)

export type TextOf = (post: { readonly textAt: number }) => string

export function textsIn(entries: readonly Streamed<BoardEntry>[]): TextOf {
  const texts = new Map(entries.map(({ sequence, entry }) => [sequence, textOfEntry(entry)]))
  return (post) => texts.get(post.textAt) ?? ''
}

export const textsOf = (stream: Stream, posts: readonly { readonly textAt: number }[]): TextOf => textsIn(stream.get<BoardEntry>([...new Set(posts.flatMap(({ textAt }) => (textAt === 0 ? [] : [textAt])))]))

// A slice of a string keeps the whole string in memory, so what a post keeps of its text is a copy.
const copied = <Value>(value: Value): Value => JSON.parse(JSON.stringify(value)) as Value

const none: readonly string[] = []

const kept = (found: readonly string[]) => (found.length === 0 ? none : copied(found))

const readOf = (text: string, isRoot: boolean) => ({ title: isRoot && text !== '' ? copied(titleOf(text)) : '', mentions: kept([...mentionsOf(text)]), links: kept(linksIn(text)), isToAgent: isToAgent(text) })

export function foldEntry(log: Log, raw: BoardEntry): Message | undefined {
  const thread = threadOfEntry(raw) ?? ''
  const sequences = log.threadSequences.get(thread)
  if (sequences === undefined) log.threadSequences.set(thread, [raw.seq])
  else sequences.push(raw.seq)
  log.seq = Math.max(log.seq, raw.seq)
  noteLabelChanges(log, raw)
  const entry = log.canon === undefined ? raw : mappedActors(raw, log.canon)
  if (isChannelEntry(entry)) {
    foldChannel(log, entry)
    return undefined
  }
  if (entry.type === 'person.named') {
    if (entry.payload.name !== undefined) log.person = entry.payload.name
    if (entry.payload.look !== undefined) log.look = entry.payload.look
    return undefined
  }
  if (entry.type === 'agent.named') {
    const held = log.agents.get(entry.payload.by.actor)
    log.agents.set(entry.payload.by.actor, { name: entry.payload.name, isExternal: entry.payload.isExternal === true || held?.isExternal === true, at: entry.at })
    return undefined
  }
  if (entry.type === 'artifact.published') {
    const { id, version, title, type: kind, file, on, text, by } = entry.payload
    const held = log.artifacts.get(id)
    if (held === undefined) log.artifacts.set(id, { id, title, kind, text, by, createdAt: entry.at, updatedAt: entry.at, versions: new Map([[version, { file, on, by, at: entry.at }]]), isDeleted: false })
    else {
      held.versions.set(version, { file, on, by, at: entry.at })
      if (version >= Math.max(...held.versions.keys())) Object.assign(held, { title, kind, text, updatedAt: entry.at })
    }
    return undefined
  }
  if (entry.type === 'artifact.deleted') {
    const held = log.artifacts.get(entry.payload.id)
    if (held !== undefined) held.isDeleted = true
    return undefined
  }
  if (entry.type === 'artifact.answered') {
    const { answer, by } = entry.payload
    if (log.answers.has(answer.id)) return undefined
    const on = 'session' in entry.payload ? { session: entry.payload.session } : { post: entry.payload.id }
    const said = 'session' in entry.payload || entry.payload.answers === undefined ? {} : { saysAnswers: true as const, answered: askersOf(log, entry.payload) }
    log.answers.set(answer.id, copied({ id: answer.id, artifact: answer.artifact, version: answer.version, text: answer.text, on, by, createdAt: entry.at, seq: entry.seq, ...said }))
    if (!isThreadEntry(entry)) return undefined
  }
  if (entry.type === 'thread.adopted') {
    log.adopted.set(entry.payload.thread, entry.payload.epoch)
    return undefined
  }
  const changed = foldMessage(log, entry)
  if (changed === undefined) return undefined
  log.touched.set(rootOf(log, changed.id)?.id ?? changed.re ?? changed.id, entry.seq)
  if (changed.task?.claim) log.claimed.add(changed.id)
  else log.claimed.delete(changed.id)
  if (entry.type === 'message.posted' && changed.re === null) {
    const alias = aliasOfRoot(changed.id)
    if (!log.aliases.has(alias)) log.aliases.set(alias, changed.id)
  }
  noteActs(log, changed, entry)
  changed.version = entry.seq
  if (entry.type === 'message.posted' || entry.type === 'message.edited') changed.revision = entry.seq
  return changed
}

function noteLabelChanges(log: Log, entry: BoardEntry): void {
  if (entry.type !== 'message.posted' && entry.type !== 'labels.changed') return
  const { id, by } = entry.payload
  const changes = log.labelChanges.get(id) ?? []
  const made = (label: string, value: string | null): BoardLabelChange => ({ label, value, by: { ...by }, at: entry.at })
  if (entry.type === 'message.posted') changes.push(...Object.entries(entry.payload.labels).map(([label, value]) => made(label, value)))
  else changes.push(...Object.entries(entry.payload.set).map(([label, value]) => made(label, value)), ...entry.payload.unset.map((label) => made(label, null)))
  if (changes.length > 0) log.labelChanges.set(id, changes)
}

function noteActs(log: Log, changed: Message, entry: Exclude<ThreadEntry, { readonly type: 'thread.adopted' }>): void {
  const root = rootOf(log, changed.id)
  if (root === undefined) return
  if (entry.type === 'message.posted' || entry.type === 'message.edited' || entry.type === 'labels.changed') {
    if (changed.tagged === undefined && isTag(changed)) changed.tagged = entry.at
    if (changed.asked === undefined && asks(changed)) {
      changed.asked = entry.at
      root.hasAsked = true
    }
  }
  if ((entry.type === 'message.posted' || entry.type === 'reaction.added' || entry.type === 'artifact.answered') && entry.payload.by.actor === person) (root.acted ??= []).push(entry.at)
  if (entry.type === 'reaction.added' && entry.payload.by.actor !== person) (root.reacts ??= []).push({ by: entry.payload.by.actor, at: entry.at, emoji: entry.payload.emoji })
  if ((entry.type === 'message.posted' || entry.type === 'artifact.answered') && entry.payload.by.actor === person) settle(log, root, entry)
  noteAsks(log, root, entry.at)
  if (holdAsked(log, root)) root.version = entry.seq
}

function askersOf(log: Log, { answers = [], mayAnswer = [] }: Answering): string[] {
  return [...new Set([...answers, ...mayAnswer].flatMap((id) => questionAt(log, id)?.by ?? []))]
}

function settle(log: Log, own: Message, { at, seq, payload: { answers = [], mayAnswer = [] } }: { readonly at: string; readonly seq: number; readonly payload: Answering }): void {
  for (const id of answers) log.settled.set(id, [...(log.settled.get(id) ?? []), { at }])
  for (const id of mayAnswer) log.settled.set(id, [...(log.settled.get(id) ?? []), { at, isPending: true }])
  for (const id of answers) {
    const root = rootOf(log, id)
    if (root === undefined || root === own) continue
    ;(root.acted ??= []).push(at)
    noteAsks(log, root, at)
    holdAsked(log, root)
    root.version = seq
    log.touched.set(root.id, seq)
  }
}

// An ask reaches a person at its post, also once it is over, so the log keeps each one and when it ended.
function noteAsks(log: Log, root: Message, at: string): void {
  const task = root.task
  const isHeld = task !== undefined && (task.blockedBy.some((blocker) => blocker.kind === 'person') || task.blocked?.kind === 'jordan')
  const open = root.asks?.some((each) => each.endedAt === undefined) === true
  if (!isHeld && root.hasAsked !== true && !open) return
  const now = questionsOf(log, root)
  const is = (left: Question, right: Question) => left.post === right.post && left.since === right.since
  for (const question of now) if (root.asks?.some((each) => is(each, question)) !== true) (root.asks ??= []).push({ ...question })
  for (const each of root.asks ?? []) if (each.endedAt === undefined && !now.some((question) => is(question, each))) each.endedAt = at
}

function holdAsked(log: Log, root: Message): boolean {
  const task = root.task
  if (task === undefined || root.hasAsked !== true) return false
  const held = `${task.state} ${task.blockedBy.length}`
  const written = task.blockedBy.filter((blocker) => blocker.isAsked !== true)
  const wasAsked = written.length < task.blockedBy.length
  task.blockedBy = written
  const asked = written.some((blocker) => blocker.kind === 'person') ? undefined : taggedQuestionsOf(log, root)[0]
  if (asked !== undefined) task.blockedBy = [...written, { kind: 'person', person, by: asked.by, since: asked.since, isAsked: true }]
  if (task.state === 'ready' && asked !== undefined) task.state = 'waiting'
  else if (task.state === 'waiting' && wasAsked && task.blockedBy.length === 0) task.state = 'ready'
  labeled(root)
  return held !== `${task.state} ${task.blockedBy.length}`
}

function foldMessage(log: Log, entry: Exclude<ThreadEntry, { readonly type: 'thread.adopted' }>): Message | undefined {
  if (entry.type === 'message.posted') {
    const { payload } = entry
    if (log.messages.has(payload.id)) return undefined
    const root = payload.re === null ? undefined : log.messages.get(payload.re)
    const saysAnswers = payload.answers !== undefined
    const answered = payload.by.actor !== person ? [] : saysAnswers ? askersOf(log, payload) : root === undefined ? [] : [...new Set(questionsOf(log, root).map((question) => question.by))]
    const message: Message = {
      id: payload.id,
      key: payload.key,
      channel: payload.channel,
      textAt: entry.seq,
      ...readOf(payload.text, payload.re === null),
      re: payload.re,
      replyTo: payload.replyTo,
      labels: { ...payload.labels },
      reactions: {},
      by: payload.by,
      noSync: payload.noSync,
      attachments: payload.attachments ?? [],
      createdAt: entry.at,
      editedAt: null,
      ...(payload.schedule === undefined ? {} : { schedule: { ...payload.schedule } }),
      version: entry.seq,
      revision: entry.seq,
      deleted: false,
      ...(answered.length === 0 ? {} : { answered }),
      ...(saysAnswers ? { saysAnswers } : {}),
      ...(payload.answers === undefined || payload.answers.length === 0 ? {} : { answersTo: payload.answers }),
    }
    log.messages.set(message.id, message)
    if (payload.re === null) log.threads.set(message.id, [])
    else log.threads.get(payload.re)?.push(message.id)
    return message
  }
  const message = log.messages.get(entry.payload.id)
  if (message === undefined || message.deleted) return undefined
  switch (entry.type) {
    case 'thread.moved':
      message.channel = entry.payload.to
      for (const reply of log.threads.get(message.id) ?? []) {
        const found = log.messages.get(reply)
        if (found !== undefined) found.channel = entry.payload.to
      }
      return message
    case 'message.deleted':
      message.deleted = true
      Object.assign(message, { textAt: 0 }, readOf('', false))
      message.labels = {}
      message.reactions = {}
      message.attachments = []
      delete message.answers
      return message
    case 'message.edited':
      log.edits.set(message.id, [...(log.edits.get(message.id) ?? [{ textAt: message.textAt, at: message.createdAt, actor: message.by.actor }]), { textAt: entry.seq, at: entry.at, actor: entry.payload.by.actor }])
      Object.assign(message, { textAt: entry.seq }, readOf(entry.payload.text, message.re === null))
      message.editedAt = entry.at
      return message
    case 'artifact.answered':
      message.answers = [...(message.answers ?? []), log.answers.get(entry.payload.answer.id) as Answered]
      return message
    case 'reaction.added': {
      const actors = message.reactions[entry.payload.emoji]
      if (actors?.includes(entry.payload.by.actor)) return undefined
      message.reactions[entry.payload.emoji] = [...(actors ?? []), entry.payload.by.actor]
      return message
    }
    case 'reaction.removed': {
      const actors = message.reactions[entry.payload.emoji]
      if (actors?.includes(entry.payload.by.actor) !== true) return undefined
      const left = actors.filter((actor) => actor !== entry.payload.by.actor)
      if (left.length > 0) message.reactions[entry.payload.emoji] = left
      else delete message.reactions[entry.payload.emoji]
      return message
    }
    case 'labels.changed':
      for (const [key, value] of Object.entries(entry.payload.set)) message.labels[key] = value
      for (const key of entry.payload.unset) delete message.labels[key]
      return message
    case 'task.created': {
      if (message.re !== null || message.task !== undefined) return undefined
      delete message.closed
      const { needs, by, key } = entry.payload
      if (key !== undefined) message.taskKey = key
      message.task = { state: needs.length > 0 ? 'waiting' : 'ready', owner: by.principal, by: by.actor, for: entry.payload.for, blockedBy: needs.map((thread) => ({ kind: 'thread', thread, by: by.actor, since: entry.at })), epoch: 0, claim: null, blocked: null, result: null, reason: null }
      return labeled(message)
    }
    case 'task.completed':
    case 'task.canceled':
      if (message.task !== undefined) return foldTask(message.task, entry) ? labeled(message) : undefined
      if (message.closed !== undefined || message.re !== null) return undefined
      message.closed = { at: entry.at, by: entry.payload.by.actor, as: entry.type === 'task.completed' ? 'completed' : 'canceled' }
      return message
    case 'task.reopened':
      if (message.task !== undefined) return foldTask(message.task, entry) ? labeled(message) : undefined
      if (message.closed === undefined) return undefined
      delete message.closed
      return message
    default:
      return message.task !== undefined && foldTask(message.task, entry) ? labeled(message) : undefined
  }
}

function labeled(message: Message): Message {
  message.labels[taskLabel] = (message.task as Task).state
  return message
}

const holds = (task: Task, epoch: number) => task.state === 'claimed' && task.epoch === epoch

type TaskEntry = Exclude<Extract<BoardEntry, { readonly type: `task.${string}` }>, { readonly type: 'task.created' }>

function foldTask(task: Task, entry: TaskEntry): boolean {
  switch (entry.type) {
    case 'task.assigned':
      if (task.for === entry.payload.for) return false
      task.for = entry.payload.for
      return true
    case 'task.ready':
      if (task.state !== 'waiting') return false
      task.state = 'ready'
      task.blockedBy = []
      return true
    case 'task.blockedByAdded': {
      if (isFinished(task.state)) return false
      const held = new Set(task.blockedBy.filter((blocker) => blocker.isAsked !== true).map(keyOf))
      task.blockedBy = [...task.blockedBy, ...entry.payload.added.filter((cause) => !held.has(keyOf(cause))).map((cause) => ({ ...cause, by: entry.payload.by.actor, since: entry.at }))]
      if (task.state !== 'blocked') task.state = 'waiting'
      task.claim = null
      return true
    }
    case 'task.blockedByRemoved': {
      const left = task.blockedBy.filter((blocker) => !entry.payload.removed.includes(keyOf(blocker)))
      if (left.length === task.blockedBy.length) return false
      task.blockedBy = left
      return true
    }
    case 'task.checked':
      task.blockedBy = task.blockedBy.map((blocker) => (blocker.kind === 'check' && blocker.command === entry.payload.command ? { ...blocker, exit: entry.payload.exit } : blocker))
      return true
    case 'task.claimed': {
      const { epoch, until, token, by } = entry.payload
      if (task.state !== 'ready' || epoch !== task.epoch + 1) return false
      task.state = 'claimed'
      task.epoch = epoch
      task.claim = { actor: by.actor, until, token }
      return true
    }
    case 'task.renewed':
      if (!holds(task, entry.payload.epoch) || task.claim === null) return false
      task.claim.until = entry.payload.until
      return true
    case 'task.expired':
      if (!holds(task, entry.payload.epoch)) return false
      task.state = 'ready'
      task.claim = null
      return true
    case 'task.completed':
      if (entry.payload.epoch === null ? isFinished(task.state) : !holds(task, entry.payload.epoch)) return false
      task.state = 'completed'
      task.claim = null
      task.result = entry.payload.result
      task.closed = { at: entry.at, by: entry.payload.by.actor }
      return true
    case 'task.failed':
      if (!holds(task, entry.payload.epoch)) return false
      task.state = 'failed'
      task.claim = null
      task.reason = entry.payload.reason
      task.closed = { at: entry.at, by: entry.payload.by.actor }
      return true
    case 'task.blocked':
      if (task.state !== 'waiting' && task.state !== 'ready' && task.state !== 'claimed') return false
      task.state = 'blocked'
      task.claim = null
      task.blocked = { kind: entry.payload.kind, reason: entry.payload.reason, message: entry.payload.message ?? null }
      return true
    case 'task.unblocked':
      if (task.state !== 'blocked') return false
      task.state = task.blockedBy.length > 0 ? 'waiting' : 'ready'
      task.blocked = null
      return true
    case 'task.canceled':
      if (task.state === 'completed' || task.state === 'canceled') return false
      task.state = 'canceled'
      task.claim = null
      task.blocked = null
      task.blockedBy = []
      task.reason = entry.payload.reason
      task.closed = { at: entry.at, by: entry.payload.by.actor }
      return true
    case 'task.reopened':
      if (task.state !== 'completed' && task.state !== 'failed' && task.state !== 'canceled') return false
      task.state = 'ready'
      task.claim = null
      task.result = null
      task.reason = null
      task.closed = null
      return true
  }
}

export function foldChannel(log: Log, entry: ChannelEntry, upTo = Number.POSITIVE_INFINITY): void {
  const { channel } = entry.payload
  const state = log.channels.get(channel)
  const own = () => [...log.messages.values()].filter((message) => message.channel === channel && Date.parse(message.createdAt) <= upTo)
  switch (entry.type) {
    case 'channel.created':
      log.channels.set(channel, { rules: entry.payload.rules ?? null, archived: false })
      return
    case 'channel.renamed':
      if (state !== undefined) {
        log.channels.delete(channel)
        log.channels.set(entry.payload.to, state)
      }
      for (const message of own()) {
        message.channel = entry.payload.to
        log.touched.set(message.re ?? message.id, entry.seq)
      }
      return
    case 'channel.archived':
      log.channels.set(channel, { rules: state?.rules ?? null, archived: true })
      return
    case 'channel.unarchived':
      if (state !== undefined) state.archived = false
      return
    case 'channel.deleted':
      log.channels.delete(channel)
      for (const message of own()) {
        message.deleted = true
        Object.assign(message, { textAt: 0 }, readOf('', false))
        message.labels = {}
        message.reactions = {}
        message.attachments = []
        delete message.answers
        log.touched.set(message.re ?? message.id, entry.seq)
      }
  }
}

export function rootOf(log: Log, id: string): Message | undefined {
  const message = log.messages.get(id)
  return message === undefined ? undefined : message.re === null ? message : log.messages.get(message.re)
}

export function hasReplied(log: Log, root: Message, post: string, actor: string): boolean {
  const ids = log.threads.get(root.id) ?? []
  return ids.slice(ids.indexOf(post) + 1).some((id) => log.messages.get(id)?.by.actor === actor)
}

export function threadOf(log: Log, root: Message): Thread {
  return { root, replies: (log.threads.get(root.id) ?? []).map((id) => log.messages.get(id)).filter((reply): reply is Message => reply !== undefined) }
}
