import type { BoardBlocker } from '@cmodjs/core/src/mod.js'
import { isActor, person } from './identity.js'
import type { Blocker, Cause, Log, Message, Task } from './record.js'
import { mentionsOf, refuse, type Author } from './views.js'

export const checkEveryMs = 600_000
const checkEveryMin = 60_000
const blockersMax = 20

export type Canon = (actor: string) => string

export const isFinished = (state: Task['state']) => state === 'completed' || state === 'failed' || state === 'canceled'

export const isClosed = (root: Message) => root.closed !== undefined || (root.task !== undefined && isFinished(root.task.state))

export const keyOf = (cause: Cause): string => {
  switch (cause.kind) {
    case 'person':
      return person
    case 'agent':
      return cause.agent
    case 'thread':
      return cause.thread
    case 'reply':
      return cause.reply
    case 'check':
      return `check:${cause.command}`
  }
}

export const nameOf = (cause: Cause, authorOf: (actor: string) => Author): string => {
  switch (cause.kind) {
    case 'person':
      return cause.person
    case 'agent':
      return authorOf(cause.agent).name
    case 'thread':
      return `#${cause.thread}`
    case 'reply':
      return `#${cause.reply}`
    case 'check':
      return cause.command
  }
}

export const viewOf = ({ by, since, isAsked: _isAsked, ...cause }: Blocker, authorOf: (actor: string) => Author): BoardBlocker => ({
  ...cause,
  ...(cause.kind === 'person' ? { author: authorOf(person) } : cause.kind === 'agent' ? { author: authorOf(cause.agent) } : {}),
  by,
  since,
}) as BoardBlocker

export type CauseContext = {
  readonly log: Log
  readonly device: string
  readonly authorOf: (actor: string) => Author
  readonly actorOf: (named: string) => string
  readonly endOf: (thread: string) => string | undefined
}

const everyOf = (value: unknown): number => {
  if (value === undefined) return checkEveryMs
  if (typeof value !== 'number' || !Number.isFinite(value) || value < checkEveryMin) return refuse('invalid_request', 400, `every: a check runs at most once every ${checkEveryMin / 1000} seconds`)
  return value
}

function causeOf(value: unknown, self: string | null, { log, device, authorOf, actorOf, endOf }: CauseContext): Cause {
  if (typeof value === 'object' && value !== null) {
    const { check, folder, every } = value as Readonly<Record<string, unknown>>
    if (typeof check !== 'string' || check.trim() === '') return refuse('invalid_request', 400, 'by: a check is { check, folder, every? }, with the command it runs')
    if (typeof folder !== 'string' || !folder.startsWith('/')) return refuse('invalid_request', 400, 'folder: a check names the folder its command runs in, as a whole path')
    return { kind: 'check', command: check, folder, every: everyOf(every), device, exit: null }
  }
  if (typeof value !== 'string' || value.trim() === '') return refuse('invalid_request', 400, 'by: name a person, an agent, a thread, a reply, or a check')
  const named = value.trim().replace(/^[#@]/, '')
  const message = log.messages.get(named)
  if (message !== undefined) {
    const root = message.re ?? message.id
    if (message.id === self) return refuse('invalid_blocker', 400, `#${named} can't block itself`)
    if (message.deleted) return refuse('invalid_blocker', 400, `#${named} was deleted, so it blocks nothing`)
    const end = endOf(root)
    if (end !== undefined) return refuse('invalid_blocker', 400, `#${root} ${end}, so it blocks nothing`)
    if (message.re !== null) return { kind: 'reply', reply: message.id }
    if (message.task === undefined) return refuse('invalid_blocker', 400, `#${named} is no task, so it never ends: name the reply or the person you wait for`)
    return { kind: 'thread', thread: message.id }
  }
  if (named.startsWith('th_')) return refuse('message_not_found', 404, `message not found: #${named}`)
  const { handle } = authorOf(person)
  if (named === person || named.toLowerCase() === handle.toLowerCase()) return { kind: 'person', person: handle }
  return { kind: 'agent', agent: actorOf(named) }
}

export function causesOf(value: unknown, self: string | null, context: CauseContext): Cause[] {
  if (value === undefined) return []
  const causes = new Map((Array.isArray(value) ? value : [value]).map((each) => causeOf(each, self, context)).map((cause) => [keyOf(cause), cause]))
  if (causes.size > blockersMax) return refuse('invalid_request', 400, `by: a task is blocked by at most ${blockersMax} things`)
  return [...causes.values()]
}

export type Post = { readonly id: string; readonly root: string; readonly actor: string; readonly replyTo: string | null }

const askedOf = (asked: Message, canon: Canon, handled: (named: string) => readonly string[]): Set<string> => new Set([...mentionsOf(asked.text)].flatMap((named) => (named.startsWith(person) ? [canon(named)] : handled(named).map(canon))).filter(isActor))

export function isAnswer(log: Log, asked: Message, post: Post, canon: Canon, handled: (named: string) => readonly string[] = () => []): boolean {
  if ((asked.re ?? asked.id) !== post.root || asked.id === post.id || asked.deleted) return false
  const writer = canon(post.actor)
  if (writer === canon(asked.by.actor)) return false
  if (post.replyTo === asked.id) return true
  const thread = [post.root, ...(log.threads.get(post.root) ?? [])]
  const from = thread.indexOf(asked.id) + 1
  const to = thread.indexOf(post.id)
  const between = thread.slice(from, to === -1 ? undefined : to)
  if (between.some((id) => canon(log.messages.get(id)?.by.actor ?? '') === writer)) return false
  const wanted = askedOf(asked, canon, handled)
  if (wanted.size > 0) return wanted.has(writer)
  const assignee = log.messages.get(post.root)?.task?.for
  return assignee !== undefined && assignee !== null && canon(assignee) === writer
}

export type Ran = { readonly exit: number; readonly output: string }

export type CheckOptions = {
  readonly device: string
  readonly after: (ms: number, run: () => unknown) => void
  readonly run: (command: string, folder: string, limitMs: number) => Promise<Ran>
  readonly blocked: () => Iterable<{ readonly id: string; readonly blockers: readonly Blocker[] }>
  readonly checked: (id: string, command: string, exit: number) => Promise<unknown>
  readonly report: (error: unknown) => void
}

export function createChecks({ device, after, run, blocked, checked, report }: CheckOptions) {
  const armed = new Set<string>()
  let isClosed = false
  const checkOf = (id: string, command: string) => {
    for (const task of blocked()) if (task.id === id) for (const blocker of task.blockers) if (blocker.kind === 'check' && blocker.command === command && blocker.device === device) return blocker
    return undefined
  }
  const arm = (id: string, command: string, ms: number) => {
    const key = `${id}\n${command}`
    if (isClosed || armed.has(key)) return
    armed.add(key)
    after(ms, async () => {
      const check = isClosed ? undefined : checkOf(id, command)
      if (check === undefined) return armed.delete(key)
      const result = await run(command, check.folder, check.every).catch((error: unknown) => (report(error), undefined))
      if (result !== undefined && !isClosed && checkOf(id, command) !== undefined && (result.exit === 0 || result.exit !== check.exit)) await checked(id, command, result.exit).catch(report)
      armed.delete(key)
      const next = checkOf(id, command)
      if (next !== undefined) arm(id, command, next.every)
      return undefined
    })
  }
  return {
    look() {
      for (const { id, blockers } of blocked()) for (const blocker of blockers) if (blocker.kind === 'check' && blocker.device === device) arm(id, blocker.command, 0)
    },
    close() {
      isClosed = true
    },
  }
}
