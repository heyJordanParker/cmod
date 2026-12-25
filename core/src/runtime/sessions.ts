import type { ActingAccount, CommandInfo } from '../mod.js'
import type { Device } from '../session/context/turn/device.js'
import { AgentId, nativeOf, noSession, Sequence, SessionId, unsavedMessage, unsavedTask, type MailId, type MessageId, type SubagentId } from '../ids.js'
import { heldFor } from './holds.js'
import type { CommandRunResult, EventInput, EventAnswer, SessionCompactResult } from '../harness.js'
import type { Subscription } from '../utils/subscription.js'
import { ContextEnd, ContextStart, type Context } from '../session/context/context.js'
import { Message, noFiles } from '../session/context/turn/message/message.js'
import { modNote, Note } from '../session/context/turn/message/note.js'
import { Person, senderOf } from '../session/context/turn/message/sender.js'
import { ToolCall } from '../session/context/turn/message/tool-call.js'
import { ToolResult } from '../session/context/turn/message/tool-result.js'
import { TurnEnd, TurnStart, type Turn } from '../session/context/turn/turn.js'
import { forkAgentType, GoalChange, searchLimit, type ContextData, type SessionChange, type SessionData, type TaskData, type TurnData } from '../session/conversation.js'
import { SubagentEnd, SubagentStart, type Subagent } from '../session/subagent.js'
import { beforeEvents, Offer, processEvents, Session, sessionEvents, type BeforeEvent, type Placement, type BeforeMethods, type Surface, type OnMethods, type ProcessBeforeMethods, type ProcessName, type ProcessOnMethods, type RecordPart, type SearchOptions, type SendReceipt, type Mail, type RecordEvent, type SessionEvent, type ListOptions, type SessionSend, type CommandRunsAt, type EveryAgent, type Sessions, type SubagentOwner, type TaskStartArgs, type ToolCallArgs, type Usage } from '../session/session.js'
import { matches, sentMatcher, type Matcher, type SentMatcher } from '../utils/matcher.js'
import { beforeAnswerKeys, foldAnswers, foldBefore, methodOf, takenAnswer, type Answers, type Place } from './before.js'
import { claudeCodeHarness, updateOf, withMetadataEntry, type Metadata, type SessionMetadata, type SessionUpdate } from '../records.js'
import type { ModSession } from '../harness.js'
import type { Redraw } from './redraw.js'
import { processOf } from './claude-code-process.js'
import { defaultReleasePolicy } from './release-policy.js'
import type { SessionEndRequest, SessionProcess, SessionStart, SessionStartWire, WaitOptions } from '../session/session.js'
import { cmodPluginName, whileCmodInstalls } from './dependencies.js'
import { messageOf } from '../utils/text.js'
import { callDeadline, listenerOf, PassedTimeout, withinTime, type ListenOptions, type ListenTime } from './deadline.js'
import { callFiles, type HomeFolders, type HookFields } from './hooks.js'
import type { PermissionRoutes } from './permission-check.js'
import type { ProviderIdentity, Registering, SequencedChange, SessionStatusData, SessionSubscribed } from './interfaces.js'

type Timer = ReturnType<ModSession['clock']['after']>

export type Listened = { readonly event: RecordEvent; readonly matcher: SentMatcher | undefined; readonly onFailure?: 'refuse'; readonly scope?: Scope; readonly timeoutMs?: number }

export const everySession = '*'

export const sessionMark = Symbol.for('cmod.session')

export const conversationMethods = {
  sessions: 'cmod:sessions',
  session: 'cmod:session',
  search: 'cmod:search',
  messages: 'cmod:messages',
  turns: 'cmod:turns',
  contexts: 'cmod:contexts',
  tasks: 'cmod:tasks',
  goal: 'cmod:goal',
  mail: 'cmod:mail',
  updateGoal: 'cmod:updateGoal',
  subscribe: 'cmod:subscribe',
  subscribeSession: 'cmod:subscribeSession',
  watchBefore: 'cmod:watchBefore',
  invalidateOffers: 'cmod:invalidateOffers',
  hold: 'cmod:hold',
  act: 'cmod:act',
  changed: 'cmod:changed',
  before: 'cmod:before',
  reply: 'cmod:reply',
  cancel: 'cmod:cancel',
  sessionColor: 'cmod:sessionColor',
  sessionMetadata: 'cmod:sessionMetadata',
  currentSession: 'cmod:currentSession',
  harnesses: 'cmod:harnesses',
  start: 'cmod:start',
  starter: 'cmod:starter',
} as const

export type ToldMetadata = SessionMetadata & Pick<SessionData, 'parent' | 'roles' | 'roleSettings'> & { readonly session: SessionId; readonly agent?: string }

export type SessionColor = { readonly session: SessionId; readonly color?: string }

const resetColors: readonly string[] = ['default', 'reset', 'none', 'gray', 'grey']

const sessionFields: Readonly<Record<Exclude<keyof SessionData, 'harness' | 'process' | 'release' | 'end' | 'roles' | 'roleSettings'>, true>> = { id: true, agent: true, instance: true, title: true, color: true, project: true, cwd: true, model: true, parent: true, startedBy: true, openedBy: true, isHeadless: true, metadata: true, startedAt: true, lastAt: true, forkedFrom: true, isRunning: true, pinned: true, resting: true, activity: true, agentType: true, repository: true, repositoryUrl: true, root: true, effort: true, profile: true, contextPercent: true, visitedAt: true, device: true, waitingFor: true, lastTurn: true, openCall: true, restore: true, task: true }

export function pickedColor(args: string): string | undefined {
  const picked = args.trim().toLowerCase()
  return resetColors.includes(picked) ? undefined : picked
}

const acts = ['send', 'startTask', 'fork', 'clone', 'startBackgroundTask', 'callTool', 'usage', 'surfaces', 'commands', 'abort', 'end', 'visit', 'delete', 'compact', 'reload', 'restart', 'rename', 'forkSession', 'update', 'open', 'release', 'move', 'draft', 'hooks', 'askMail', 'askMails', 'askSend', 'askHeld', 'tellMail'] as const

export type Act = (typeof acts)[number]

export const isAct = (action: string): action is Act => (acts as readonly string[]).includes(action)

export type Scope = { readonly session?: SessionId; readonly context?: number; readonly turn?: MessageId; readonly task?: SubagentId; readonly isAgent?: true; readonly isEveryAgent?: true }

export type SessionsClient = {
  readonly sessions: Sessions
  subscribed(): Promise<void>
  changed(session: SessionId, change: SessionChange, cancel: AbortSignal): void
  answerBefore(session: SessionId, event: BeforeEvent, change: SessionChange, cancel: AbortSignal, process?: SessionData['process']): Promise<unknown>
  failedBefore(session: SessionId, event: BeforeEvent, change: SessionChange, error: Error): { readonly refuse: string } | undefined
  raise(method: string, payload: Readonly<Record<string, unknown>>, cancel: AbortSignal): Promise<unknown>
  listen(method: string, args: readonly unknown[]): Subscription
  turn(data: TurnData): Turn
  /** An empty title keeps the title the session already has, and the metadata the cmod plugin told for the session wins. */
  follow(current: Omit<SessionData, 'isRunning' | 'lastAt' | 'color'>): void
  recolor(told: SessionColor): void
  redescribe(told: ToldMetadata): void
}

type Listening = { scope: Scope; readonly event: RecordEvent; readonly method: string; readonly matcher: unknown; readonly listener: (payload: never, time: ListenTime) => unknown; readonly options: ListenOptions }

type Owned = { readonly session: SessionId; readonly task: SubagentId }

export async function commandsOf(claude: Pick<ModSession, 'command'>): Promise<CommandInfo[]> {
  return (await claude.command.list()).map(({ name, description, source, plugin }) => ({ name, description, source, ...(plugin === undefined ? {} : { plugin }) }))
}

export async function usageOf(claude: Pick<ModSession, 'session'>): Promise<Usage> {
  const [model, usage] = await Promise.all([claude.session.model(), claude.session.usage()])
  const { tokens, window, percent } = usage.context
  const rateLimits = usage.rateLimits.map(({ kind, percentUsed, resetsAt }) => ({ type: kind, percent: percentUsed, ...(resetsAt === undefined ? {} : { resetsAt }) }))
  return { model, contextWindow: { ...(tokens === undefined ? {} : { tokenCount: tokens }), size: window, ...(percent === undefined ? {} : { percent }) }, rateLimits, ...(usage.cost === undefined ? {} : { cost: { usd: usage.cost.usd } }) }
}

export function payloadOf(change: SessionChange): unknown {
  if (change.type === Message) return change.message
  if ('turn' in change) return change.turn
  if ('context' in change) return change.context
  if ('task' in change) {
    const { id, title, agentType, model, openedBy, openedAt, closedAt, isBackground, forkedFrom } = change.task
    const owner = { id, title, ...(agentType === undefined ? {} : { agentType }), ...(model === undefined ? {} : { model }), ...(forkedFrom === undefined ? {} : { forkedFrom }), startedAt: openedAt }
    return { id, title, openedBy, openedAt, ...(closedAt === undefined ? {} : { closedAt }), ...(isBackground === true ? { isBackground } : {}), owner }
  }
  if ('usage' in change) return change.usage
  if ('mail' in change) return change.mail
  if ('offer' in change) return change.offer
  return change.goal
}

export function isHeardBy(event: RecordEvent, matcher: unknown, change: SessionChange): boolean {
  const named = change.type === Message ? event === Message || event === change.message.type : event === change.type
  return named && (matcher === undefined || matches(payloadOf(change), matcher))
}

function ownedSession(data: TaskData): SessionId {
  return data.id === unsavedTask ? noSession : SessionId.parse(data.id)
}

function taskOfChange(change: SessionChange): SubagentId | undefined {
  if (change.type === Message) return change.message.task
  if (change.type === SubagentStart || change.type === SubagentEnd) return change.task.id === '' ? change.task.parent : change.task.id
  if (change.type === TurnStart || change.type === TurnEnd) return change.turn.prompt.task
  if (change.type === ContextStart || change.type === ContextEnd) return change.context.task
  if (change.type === GoalChange) return change.goal.task
  if (change.type === Offer) return change.offer.task
  return undefined
}

function ownerOfChange(change: SessionChange): SubagentId | undefined {
  if (change.type === SubagentStart || change.type === SubagentEnd) return change.task.parent
  return taskOfChange(change)
}

function contextOfChange(change: SessionChange): number | undefined {
  if (change.type === Message) return change.message.context
  if (change.type === TurnStart || change.type === TurnEnd) return change.turn.context
  if (change.type === ContextStart || change.type === ContextEnd) return change.context.number
  if (change.type === SubagentStart || change.type === SubagentEnd) return change.task.context
  return undefined
}

export function isInScope(scope: Scope, session: SessionId, change: SessionChange, isUnder: (task: SubagentId, ancestor: SubagentId) => boolean): boolean {
  if (scope.session !== undefined && scope.session !== session) return false
  const task = taskOfChange(change)
  if (scope.isAgent === true) return (change.type === SubagentStart || change.type === SubagentEnd ? change.task.parent : task) === scope.task
  if (scope.task !== undefined && (task === undefined || !isUnder(task, scope.task))) return false
  if (scope.context !== undefined && (contextOfChange(change) !== scope.context || ownerOfChange(change) !== scope.task)) return false
  if (scope.turn === undefined) return true
  if (change.type === Message) return change.message.turn === scope.turn
  return (change.type === TurnStart || change.type === TurnEnd) && change.turn.prompt.id === scope.turn
}

export function withoutPermissionCheck(name: string, hearer: string): string {
  return `${name}: ${hearer} hears Claude Code's permission check, so hooks/register.ts must call registerPermissionCheck(addHook) after registerMod.`
}

export type HookOn = (hook: string, listener: (input: unknown, signal: AbortSignal) => HookFields | undefined | Promise<HookFields | undefined>, failed?: (input: unknown, error: Error) => HookFields | undefined) => Subscription

export function createSessionsClient({ name, claude, report, hearChanges, hookOn, routeOn, permissionRoutes, pace, account = async () => undefined }: { readonly name: string; readonly account?: () => Promise<ActingAccount | undefined>; readonly claude: ModSession; readonly pace?: Redraw; readonly report: (id: string, message: string, error: unknown) => void; readonly hearChanges?: (matcher: unknown, provider: ProviderIdentity | undefined, heard: (change: SequencedChange) => void) => Registering; readonly hookOn?: HookOn; readonly routeOn?: RouteOn; readonly permissionRoutes?: () => PermissionRoutes | undefined }): SessionsClient {
  const call = async <Answer>(method: string, input: unknown): Promise<Answer> => (await claude.cmod.call({ to: cmodPluginName, method, input })) as Answer
  const listening = new Map<string, Set<Listening>>()
  const deciding = new Map<string, Set<Listening>>()
  const queued = new Set<string>()
  const parents = new Map<string, Map<string, string | undefined>>()
  const readingParents = new Map<string, Promise<Map<string, string | undefined>>>()
  const known = new Map<string, SessionData>()
  let current: SessionData = { id: noSession, title: '', project: '', cwd: '', model: '', harness: claudeCodeHarness, isHeadless: false, metadata: {}, startedAt: '', lastAt: '', isRunning: true }
  let told: SessionColor = { session: noSession }
  let described: ToldMetadata | undefined

  const ownOnly = (method: string) => new Error(`${name}: ${method} works only in a mod's own session.`)

  const colored = ({ color: _color, ...data }: SessionData): SessionData => (told.session === data.id && told.color !== undefined ? { ...data, color: told.color } : data)

  const describedAs = ({ parent: _replaced, ...data }: SessionData, { session: _session, ...metadata }: ToldMetadata): SessionData => ({ ...data, ...metadata })

  const withMetadata = (data: SessionData): SessionData => (described?.session === data.id ? describedAs(data, described) : data)

  const relist = (told: ToldMetadata) => {
    const listed = known.get(told.session)
    if (listed !== undefined) known.set(told.session, describedAs(listed, told))
  }

  const redescribe = (next: ToldMetadata) => {
    described = next
    current = withMetadata(current)
    relist(next)
  }

  const keyOf = (scope: Scope) => scope.session ?? current.id

  const tellings = new Set<Promise<void>>()

  const subscribe = (key: string) => {
    if (queued.has(key)) return
    queued.add(key)
    const telling = Promise.resolve().then(async () => {
      queued.delete(key)
      const heard = (from: Map<string, Set<Listening>>): Listened[] =>
        [...(from.get(key) ?? [])].map(({ event, matcher, options, scope }) => ({ event, matcher: matcher === undefined ? undefined : sentMatcher(matcher), scope, ...(options.onFailure === 'refuse' ? { onFailure: 'refuse' as const } : {}), ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }) }))
      const tracksTasks = [...(listening.get(key) ?? []), ...(deciding.get(key) ?? [])].some(({ scope }) => scope.task !== undefined || scope.isEveryAgent === true)
      const subscriptions = [...heard(listening), ...(tracksTasks ? [{ event: SubagentStart }] : [])]
      await call(conversationMethods.subscribe, { session: key, subscriptions }).catch((error: unknown) => report(`sessions:${key}`, `Hears nothing from session ${key}`, error))
      await call(conversationMethods.watchBefore, { session: key, subscriptions: heard(deciding) }).catch((error: unknown) => report(`before:${key}`, `Changes nothing in session ${key}`, error))
      if (tracksTasks) await Promise.resolve(parentsOf(SessionId.parse(key))).catch((error: unknown) => report(`tasks:${key}`, 'Could not read the tasks it listens under', error))
    })
    tellings.add(telling)
    void telling.finally(() => tellings.delete(telling))
  }

  const subscribed = async (): Promise<void> => {
    while (tellings.size > 0) await Promise.all(tellings)
  }

  const parentsOf = (session: SessionId) => {
    const known = parents.get(session)
    if (known !== undefined) return known
    const reading = readingParents.get(session)
    if (reading !== undefined) return reading
    const read = whileCmodInstalls(() => call<TaskData[]>(conversationMethods.tasks, { session, all: true }), claude.clock.after, callDeadline.ms)
      .then((tasks) => {
        const tree = new Map(tasks.map((task) => [task.id, task.parent]))
        parents.set(session, tree)
        return tree
      })
      .finally(() => readingParents.delete(session))
    readingParents.set(session, read)
    return read
  }

  const isUnderIn = (tree: ReadonlyMap<string, string | undefined> | undefined) => (task: SubagentId, ancestor: string) => {
    for (let at: string | undefined = task, steps = 0; at !== undefined && steps < 64; at = tree?.get(at), steps += 1) if (at === ancestor) return true
    return false
  }

  const inScope = ({ scope }: Listening, session: SessionId, change: SessionChange): boolean | Promise<boolean> => {
    if (scope.task === undefined || scope.isAgent === true) return isInScope(scope, session, change, isUnderIn(undefined))
    const tree = parentsOf(session)
    if (tree instanceof Map) return isInScope(scope, session, change, isUnderIn(tree))
    return tree.then(
      (read) => isInScope(scope, session, change, isUnderIn(read)),
      (error: unknown) => {
        report(`tasks:${session}`, 'Could not read the tasks it listens under', error)
        return false
      },
    )
  }

  const remember = (session: SessionId, change: SessionChange) => {
    if (change.type !== SubagentStart) return
    parents.get(session)?.set(change.task.id, change.task.parent)
    void readingParents.get(session)?.then(
      (tree) => tree.set(change.task.id, change.task.parent),
      (error: unknown) => claude.ui.warn('tasks:read', `${name}: the tasks of ${session} stay unread until the next change: ${messageOf(error)}`),
    )
  }

  const add = (into: Map<string, Set<Listening>>, scope: Scope, event: RecordEvent, method: string, args: readonly unknown[], onChange: (key: string) => void): Subscription => {
    const key = keyOf(scope)
    const entry: Listening = { scope, event, method, ...listenerOf(name, method, args) }
    const set = into.get(key) ?? new Set()
    set.add(entry)
    into.set(key, set)
    onChange(key)
    return {
      remove() {
        for (const [at, held] of into) {
          if (!held.delete(entry)) continue
          if (held.size === 0) into.delete(at)
          onChange(at)
          return
        }
      },
    }
  }

  const refusalOf = (options: ListenOptions, takes: readonly string[], error: unknown) => (options.onFailure === 'refuse' && takes.includes('refuse') ? { refuse: `${name}: ${messageOf(error)}` } : undefined)

  const invoke = (method: string, options: ListenOptions, cancel: AbortSignal, run: (time: ListenTime) => unknown, takes: readonly string[] = []): Promise<unknown> =>
    withinTime(claude.clock, method, options, cancel, (time) => heldFor(claude.ui, name, method, () => run(time))).catch((error: unknown) => {
      if (cancel.aborted || (error instanceof PassedTimeout && !method.startsWith('before'))) return undefined
      report(`session:${method}`, `The ${method} listener failed`, error)
      return refusalOf(options, takes, error)
    })

  const decidersOf = (session: SessionId, event: BeforeEvent) => [...(deciding.get(session) ?? [])].filter((entry) => entry.event === event)

  const decides = async (entry: Listening, session: SessionId, change: SessionChange) => (entry.matcher === undefined || matches(payloadOf(change), entry.matcher)) && (await inScope(entry, session, change))

  const combined = async (session: SessionId, event: BeforeEvent, change: SessionChange, cancel: AbortSignal): Promise<Partial<Answers> | undefined> => {
    const askers = decidersOf(session, event)
      .map((entry) => async (latest: SessionChange) => {
        if (!(await decides(entry, session, latest))) return undefined
        const payload = await payloadFor(session, latest)
        return invoke(entry.method, entry.options, cancel, async (time) => takenAnswer(entry.method, beforeAnswerKeys[event], await entry.listener(payload as never, time)), beforeAnswerKeys[event])
      })
    const answer = await foldBefore(event, change, askers, (error) => report(`session:${methodOf('before', event)}`, `The ${methodOf('before', event)} listener failed`, error))
    return answer?.note === undefined ? answer : { ...answer, note: modNote(name, answer.note) }
  }

  const eventMethods = (scopeOf: () => Scope, hasBefore: boolean, ended?: string): OnMethods & Partial<BeforeMethods> => {
    const method = (into: Map<string, Set<Listening>>, named: string, event: RecordEvent) => (...args: unknown[]) => {
      if (ended !== undefined) throw new Error(`${name}: ${ended} has ended, so its ${named} never fires. Listen on its Session.`)
      const scope = scopeOf()
      if (routeOn === undefined || keyOf(scope) !== current.id) throw ownOnly(named)
      return add(into, scope, event, named, args, subscribe)
    }
    return Object.fromEntries([
      ...Object.entries(sessionEvents).filter(([named]) => named !== 'Offer' && named !== 'Send').map(([named, event]) => [`on${named}`, method(listening, `on${named}`, event)]),
      ...(hasBefore ? beforeEvents.map((named) => [`before${named}`, method(deciding, `before${named}`, sessionEvents[named])]) : []),
    ]) as OnMethods & Partial<BeforeMethods>
  }

  let folders: Promise<HomeFolders> | undefined
  const withFiles = async (message: Message): Promise<Message> => {
    if (message.type !== ToolCall && message.type !== ToolResult) return message
    folders ??= Promise.all([claude.env.home(), claude.env.configHome()]).then(([home, configRoot]) => ({ home, configRoot }))
    return { ...message, files: await callFiles(name, claude, folders, { tool: message.name, input: message.input }, message.cwd) }
  }

  const messagesFrom = async (method: string, input: unknown) => Promise.all((await call<Message[]>(method, input)).map(withFiles))

  const searched = (request: Readonly<Record<string, unknown>>, matcher: unknown): AsyncIterable<Message> => ({
    async *[Symbol.asyncIterator]() {
      let before = request['before']
      for (;;) {
        const page = await messagesFrom(conversationMethods.search, { ...request, ...(before === undefined ? {} : { before }) })
        for (const message of page) if (matcher === undefined || matches(message, matcher)) yield message
        const last = page.at(-1)
        if (last === undefined || page.length < searchLimit) return
        before = { session: last.session, id: last.id }
      }
    },
  })

  const recordPart = (scope: Scope, ended?: string): RecordPart =>
    ({
      search: (text: string, matcher?: unknown) => searched({ text, ...scope }, matcher),
      ...eventMethods(() => scope, true, ended),
    }) as RecordPart

  const turnOf = (scope: Scope, data: TurnData): Turn => {
    const task = data.prompt.task ?? scope.task
    return {
      ...data,
      ...recordPart({ ...scope, ...(task === undefined ? {} : { task }), turn: data.prompt.id }, data.closedAt === undefined ? undefined : `turn ${data.prompt.id}`),
      messages: () => messagesFrom(conversationMethods.messages, { session: scope.session, turn: data.prompt.id, ...(task === undefined ? {} : { task }) }),
      stop: async () => {
        if (data.closedAt !== undefined) throw new Error(`${name}: turn ${data.prompt.id} has ended, so there is nothing to stop.`)
        const session = scope.session ?? current.id
        await act(session, 'abort', { turn: data.prompt.id }, task === undefined ? undefined : { session, task })
      },
    }
  }

  const contextOf = (scope: Scope, data: ContextData): Context => {
    const owned: Scope = { ...(scope.session === undefined ? {} : { session: scope.session }), ...(data.task === undefined ? {} : { task: data.task }) }
    return {
      ...data,
      ...recordPart({ ...owned, context: data.number }, data.closedAt === undefined ? undefined : `context ${data.number}`),
      turns: async () => (await call<TurnData[]>(conversationMethods.turns, { ...owned, context: data.number })).map((turn) => turnOf(owned, turn)),
    }
  }

  const subagentOf = (session: SessionId, data: TaskData): Subagent => {
    const record = data.isBackground === true ? { session: ownedSession(data) } : { session, task: data.id }
    return {
      id: data.id,
      title: data.title,
      openedBy: data.openedBy,
      openedAt: data.openedAt,
      ...(data.closedAt === undefined ? {} : { closedAt: data.closedAt }),
      ...(data.status === undefined ? {} : { status: data.status }),
      ...(data.name === undefined ? {} : { name: data.name }),
      ...(data.spawnedBy === undefined ? {} : { spawnedBy: data.spawnedBy }),
      ...(data.isBackground === true ? { isBackground: true } : {}),
      owner: ownerOf(session, data),
      ...recordPart({ session, task: data.id }),
      search: (text: string, matcher?: unknown) => searched({ text, ...record }, matcher),
      subagents: async () => (await call<TaskData[]>(conversationMethods.tasks, record)).map((task) => subagentOf(record.session, task)),
      messages: () => messagesFrom(conversationMethods.messages, record),
    }
  }

  const payloadFor = async (session: SessionId, change: SessionChange): Promise<unknown> => {
    const scope = { session }
    if (change.type === Message) return withFiles(change.message)
    if ('turn' in change) return turnOf(scope, change.turn)
    if ('context' in change) return contextOf(scope, change.context)
    if ('task' in change) return subagentOf(session, change.task)
    if ('usage' in change) return change.usage
    if ('mail' in change) return change.mail
    if ('offer' in change) return change.offer
    return change.goal
  }

  const actor = async (): Promise<{ readonly as?: ActingAccount }> => {
    const as = await account()
    return as === undefined ? {} : { as }
  }

  const act = async <Answer>(session: SessionId, action: Act, input: unknown, owned?: Owned) =>
    call<Answer>(conversationMethods.act, { session: owned?.session ?? session, action, input, ...(owned === undefined ? {} : { task: owned.task }), ...(await actor()) })

  const sendHere = async ({ type, text, as }: SessionSend) => {
    if (type === Note) {
      if (as !== undefined) throw new Error(`${name}: a Note is always from this mod, so it takes no as.`)
      const added = await claude.session.append({ message: { type: 'user', content: [{ type: 'text', text: modNote(name, text) }] } })
      if (added.deny !== undefined) throw new Error(`${name}: Claude Code refused the note: ${added.deny}`)
      return
    }
    const submitted = await claude.prompt.submit({ text, ...(as === Person ? { asUser: true } : {}) })
    if ('drop' in submitted && typeof submitted.drop === 'string') throw new Error(`${name}: Claude Code dropped the prompt: ${submitted.drop}`)
  }

  const surfacesHere = async (): Promise<Surface[]> => [...(await claude.session.surfaces())]

  const isPast = (sequence: Sequence, last: Sequence) => Sequence.epochOf(sequence) !== Sequence.epochOf(last) || Sequence.countOf(sequence) > Sequence.countOf(last)

  const statusOf = ({ process, ...status }: SessionStatusData) => ({ ...status, ...(process === undefined ? {} : { process: processOf({ process }) }) }) as Pick<Session, keyof SessionStatusData>

  const subscribeTo = (session: SessionId, after: Sequence | undefined, stop?: AbortSignal): AsyncIterable<SessionEvent> => ({
    async *[Symbol.asyncIterator]() {
      if (hearChanges === undefined) throw new Error(`${name}: subscribe needs a connection to cmod serve, which this code lacks.`)
      const heard: SequencedChange[] = []
      let wake: (() => void) | undefined
      stop?.addEventListener('abort', () => wake?.(), { once: true })
      const subscribed = (since: Sequence | undefined) => call<SessionSubscribed>(conversationMethods.subscribeSession, { session, ...(since === undefined ? {} : { after: since }) })
      const first = await subscribed(after)
      const hear = (change: SequencedChange) => {
        heard.push(change)
        wake?.()
      }
      const listening = [{ session }, { session, part: 'status' }].map((matcher) => hearChanges(matcher, first.provider, hear))
      try {
        await Promise.all(listening.map((each) => each.ready))
        const caught = await subscribed(first.sequence)
        let last = first.sequence
        for (const answer of [first, caught]) {
          if (answer.snapshot !== undefined) {
            const snapshot = answer.snapshot
            yield { kind: 'snapshot', sequence: answer.sequence, session: sessionOf(() => snapshot, undefined, false, false) as unknown as Session }
            last = answer.sequence
          } else
            for (const { sequence, part } of answer.changes) {
              if (!isPast(sequence, last) && answer === caught) continue
              yield { kind: 'change', sequence, part }
              last = sequence
            }
        }
        for (;;) {
          if (stop?.aborted === true) return
          const next = heard.shift()
          if (next === undefined) {
            await new Promise<void>((resolve) => (wake = resolve))
            wake = undefined
            continue
          }
          if (!isPast(next.sequence, last)) continue
          last = next.sequence
          yield { kind: 'change', sequence: next.sequence, part: next.part, ...(next.status === undefined ? {} : { status: statusOf(next.status) }) }
        }
      } finally {
        for (const each of listening) each.remove()
      }
    },
  })

  const sessionOf = (read: () => SessionData, owned?: Owned, isOwner = owned !== undefined, hears = true) => {
    const id = () => read().id
    const isHere = () => owned === undefined && id() === current.id
    const scope = (): Scope => (owned === undefined ? { session: id(), isAgent: true } : { session: owned.session, task: owned.task, isAgent: true })
    const where = () => (owned === undefined ? { session: id() } : { session: owned.session, task: owned.task })
    const turnsOf = async (options: { readonly last?: number } = {}): Promise<Turn[]> => (await call<TurnData[]>(conversationMethods.turns, { ...where(), ...options })).map((turn) => turnOf(where(), turn))
    const contextsOf = async (): Promise<Context[]> => (await call<ContextData[]>(conversationMethods.contexts, where())).map((context) => contextOf(where(), context))
    const field = (get: () => unknown) => ({ get, enumerable: true, configurable: true })
    const data = Object.defineProperties(
      {},
      {
        ...Object.fromEntries(Object.keys(sessionFields).map((key) => [key, field(() => read()[key as keyof SessionData])])),
        native: field(() => nativeOf(read().harness, read().id)),
        process: field(() => processOf(read())),
        releasePolicy: field(() => read().release ?? defaultReleasePolicy),
        roles: field(() => read().roles ?? []),
      },
    ) as Record<string, unknown>
    Object.defineProperty(data, sessionMark, { value: true })
    const session = Object.assign(data, {
      search: (text: string, matcher?: Matcher<Message>) => recordPart(scope()).search(text, matcher),
      settings: (system: string): Metadata => read().roleSettings?.[system] ?? {},
      ...(hears ? eventMethods(scope, true) : {}),
      context: async () => {
        const all = await contextsOf()
        const last = all.at(-1)
        if (last === undefined) throw new Error(`${name}: session ${id()} has no context yet.`)
        return last
      },
      contexts: contextsOf,
      turn: async () => {
        const [last] = await turnsOf({ last: 1 })
        return last?.closedAt === undefined ? last : undefined
      },
      turns: turnsOf,
      messages: (options: { readonly after?: string; readonly last?: number } = {}) => messagesFrom(conversationMethods.messages, { ...where(), ...options }),
      subagents: async (): Promise<Subagent[]> => (await call<TaskData[]>(conversationMethods.tasks, where())).map((each) => subagentOf(id(), each)),
      subagent: async (subagentId: string): Promise<Subagent | undefined> => {
        const found = (await call<TaskData[]>(conversationMethods.tasks, where())).find((each) => each.id === subagentId)
        return found === undefined ? undefined : subagentOf(id(), found)
      },
      update: async (changes: SessionUpdate): Promise<void> => {
        try {
          updateOf(changes)
          if (changes.metadata !== undefined) withMetadataEntry(read().metadata, name, changes.metadata)
        } catch (error) {
          throw new Error(`${name}: ${messageOf(error)}`)
        }
        const told = await act<ToldMetadata | null>(id(), 'update', changes, owned)
        if (changes.pinned !== undefined || changes.resting !== undefined) listed(await call<SessionData>(conversationMethods.session, { session: id() }))
        if (told === null) return
        if (told.session === current.id) redescribe(told)
        else relist(told)
      },
      usage: async (): Promise<Usage> => (isHere() ? usageOf(claude) : act<Usage>(id(), 'usage', null, owned)),
      surfaces: async (): Promise<Surface[]> => (isHere() ? surfacesHere() : act<Surface[]>(id(), 'surfaces', null, owned)),
      commands: async (): Promise<CommandInfo[]> => (isHere() ? commandsOf(claude) : act<CommandInfo[]>(id(), 'commands', null, owned)),
      async send(message: SessionSend): Promise<SendReceipt> {
        if (message.text.trim() === '') throw new Error(`${name}: send needs text.`)
        if (message.as === Session && isHere()) throw new Error(`${name}: session ${id()} cannot send as itself to itself.`)
        if (message.as === Session && current.id === '') throw new Error(`${name}: as: Session sends from the session the code runs in, and a cmod run script runs in none.`)
        if (message.task !== undefined && isHere()) throw new Error(`${name}: send takes task only for a message to another session, and ${id()} is this one.`)
        if (isHere()) {
          await sendHere(message)
          return { state: 'delivered' }
        }
        return (await act<SendReceipt | null>(id(), 'send', message, owned)) ?? { state: 'delivered' }
      },
      mail: async (options: { readonly id?: MailId; readonly last?: number } = {}): Promise<Mail[]> => call<Mail[]>(conversationMethods.mail, { session: id(), ...options }),
      async end(request: SessionEndRequest = {}) {
        await act(id(), 'end', request.message === undefined ? null : { message: request.message }, owned)
      },
      async wait({ condition = ['ended'], heldMs = 0, timeoutMs }: WaitOptions = {}): Promise<Session> {
        const goal = condition.join(' or ')
        const fixed = (data: SessionData) => sessionOf(() => data, undefined, false, false) as unknown as Session
        const stop = new AbortController()
        const timers: Timer[] = []
        let status = 'unread'
        let reached: Session | Error | undefined
        let matched: Session | undefined
        let held: Timer | undefined
        const finish = (result: Session | Error) => {
          reached ??= result
          stop.abort()
        }
        if (timeoutMs !== undefined) timers.push(claude.clock.after(timeoutMs, () => finish(new Error(`${name}: session ${id()} did not reach ${goal} within ${timeoutMs} ms, and its status is ${status}.`))))
        try {
          for await (const event of subscribeTo(id(), undefined, stop.signal)) {
            const read = event.kind === 'snapshot' ? event.session : fixed(await call<SessionData>(conversationMethods.session, { session: id() }))
            if (stop.signal.aborted) break
            status = read.isRunning ? (read.process?.status ?? 'starting') : 'ended'
            if (!(condition as readonly string[]).includes(status)) {
              held?.cancel()
              held = undefined
              if (status === 'ended') finish(new Error(`${name}: session ${id()} ended before it reached ${goal}.`))
              continue
            }
            matched = read
            if (held !== undefined) continue
            if (heldMs === 0) finish(read)
            else timers.push((held = claude.clock.after(heldMs, () => finish(matched ?? read))))
          }
        } finally {
          for (const timer of timers) timer.cancel()
        }
        if (reached instanceof Error) throw reached
        if (reached === undefined) throw new Error(`${name}: waiting on session ${id()} ended with no answer.`)
        return reached
      },
      open: () => act<SessionProcess>(id(), 'open', null, owned),
      subscribe: (options: { readonly after?: Sequence } = {}) => subscribeTo(id(), options.after),
      async release() {
        await act(id(), 'release', null, owned)
      },
      async move(options: { readonly to: Pick<Device, 'id' | 'name'> }) {
        await act(id(), 'move', { to: { id: options.to.id, name: options.to.name } }, owned)
      },
      async visit(at?: string) {
        await act(id(), 'visit', at ?? new Date().toISOString(), owned)
      },
    })
    if (isOwner) return session as unknown as Sessions['current']
    return Object.assign(session, {
      delete: async () => {
        await act(id(), 'delete', null)
      },
      compact: async (options: { readonly keep?: string } = {}): Promise<CommandRunsAt> => {
        const isTurning = (await session.turn()) !== undefined
        await act(id(), 'compact', options)
        return { runs: isTurning ? 'afterTurn' : 'now' }
      },
      reload: () => act<CommandRunsAt>(id(), 'reload', null),
      restart: () => act<CommandRunsAt>(id(), 'restart', null),
      callTool: async (toolCall: ToolCallArgs): Promise<ToolResult> => (await withFiles(await act<ToolResult>(id(), 'callTool', toolCall))) as ToolResult,
    }) as unknown as Sessions['current']
  }

  const ownerOf = (session: SessionId, data: TaskData): SubagentOwner => {
    const parent = session === current.id ? current : known.get(session)
    const isBackground = data.isBackground === true
    return sessionOf(
      () => {
        return {
        id: ownedSession(data),
        title: data.title,
        project: parent?.project ?? '',
        ...(data.agentType === undefined ? {} : { agentType: data.agentType }),
        model: data.model ?? '',
        harness: claudeCodeHarness,
        ...(isBackground ? { parent: session } : {}),
        isHeadless: isBackground ? (known.get(data.id)?.isHeadless ?? false) : (parent?.isHeadless ?? false),
        metadata: (isBackground ? known.get(data.id)?.metadata : undefined) ?? {},
        cwd: parent?.cwd ?? '',
        isRunning: data.closedAt === undefined && (isBackground || (parent?.isRunning ?? true)),
        startedAt: data.openedAt,
        lastAt: data.closedAt ?? data.openedAt,
        ...(data.forkedFrom === undefined ? {} : { forkedFrom: data.forkedFrom }),
        }
      },
      isBackground ? undefined : { session, task: data.id },
      true,
    )
  }

  type ProcessListener = { readonly matcher: unknown; readonly listener: (payload: HookFields, time: ListenTime) => unknown; readonly options: ListenOptions; readonly isEveryAgent: boolean }
  const processListeners = new Map<string, Set<ProcessListener>>()

  const processHearers = (method: string, payload: HookFields) => [...(processListeners.get(method) ?? [])].filter(({ matcher, isEveryAgent }) => (payload['task'] === undefined || isEveryAgent) && (matcher === undefined || matches(payload, matcher)))

  const raise = async (method: string, payload: HookFields, cancel: AbortSignal): Promise<HookFields | undefined> => {
    const heard = processHearers(method, payload)
    if (!method.startsWith('before')) {
      await Promise.all(heard.map(({ listener, options }) => invoke(method, options, cancel, (time) => listener(payload, time))))
      return undefined
    }
    const takes = takesOf(method)
    const askers = heard.map(({ listener, options }) => () => invoke(method, options, cancel, async (time) => takenAnswer(method, takes, await listener(payload, time)), takes))
    return foldAnswers<undefined, HookFields>(method, takes, ['refuse'], undefined, askers, (error) => report(`session:${method}`, `The ${method} listener failed`, error))
  }

  const takesOf = (method: string) => answerKeys[method.slice('before'.length)] ?? []

  const refusalFor = (method: string, payload: HookFields, error: Error) => processHearers(method, payload).map((entry) => refusalOf(entry.options, takesOf(method), error)).find((answer) => answer !== undefined)

  const commandRun = async (e: EventInput<'command.run'>): Promise<HookFields> => {
    const source = (await claude.command.list()).find((command) => command.name === e.command)?.source
    return { session: current.id, cwd: current.cwd, name: e.command, args: e.args, ...defined({ source }), from: senderOf(e.origin, false) }
  }

  const commandListeners = { beforeRun: new Set<ProcessListener>(), onRun: new Set<ProcessListener>() }
  for (const [method, held] of Object.entries(commandListeners)) processListeners.set(method, held)
  routeOn?.('command.run', async (e, next) => {
    if (commandListeners.beforeRun.size === 0 && commandListeners.onRun.size === 0) return next(e)
    const run = await commandRun(e)
    const answer = commandListeners.beforeRun.size === 0 ? undefined : await raise('beforeRun', run, next.signal)
    if (typeof answer?.['refuse'] === 'string') return { text: answer['refuse'] }
    if (typeof answer?.['result'] === 'string') return { text: answer['result'], ...(typeof answer['exitCode'] === 'number' ? { exitCode: answer['exitCode'] } : {}) }
    const args = typeof answer?.['args'] === 'string' ? answer['args'] : e.args
    const ran = await next(args === e.args ? e : { ...e, args })
    void raise('onRun', { ...run, args }, next.signal)
    return typeof answer?.['note'] === 'string' ? { ...ran, context: [...(ran.context ?? []), modNote(name, answer['note'])] } : ran
  }, async (e, error) => {
    const refusal = commandListeners.beforeRun.size === 0 ? undefined : refusalFor('beforeRun', await commandRun(e), error)
    return refusal === undefined ? undefined : { text: refusal.refuse }
  })

  const listenTo = (method: string, named: string) => {
    if (hookOn === undefined || routeOn === undefined) throw ownOnly(method)
    const isBefore = method.startsWith('before')
    if (named === 'PermissionCheck' || named === 'PermissionRequest') {
      const routes = permissionRoutes?.()
      if (routes === undefined) throw new Error(withoutPermissionCheck(name, method))
      return routes(method, { name, raise, refusalFor, hookOn, routeOn, current: () => current })
    }
    const event: { readonly on: string; readonly before?: string } = processEvents[named as ProcessName]
    const hook = (isBefore ? event.before : undefined) ?? event.on
    if (method === 'beforeSessionStart') routeOn('session.compact', trackCompaction)
    if (method === 'beforeModelChange') hookOn(event.on, () => {
      const notes = modelNotes.splice(0)
      return notes.length === 0 ? undefined : { additionalContext: notes }
    })
    const failed = (input: unknown, error: Error) => {
      const refusal = refusalFor(method, processPayloadOf(named as ProcessFieldsName, input), error)
      return refusal === undefined ? undefined : hookAnswerOf(name, named, refusal)
    }
    return hookOn(
      hook,
      async (input: unknown, signal: AbortSignal) => {
        const payload = processPayloadOf(named as ProcessFieldsName, input)
        if (named === 'SessionStart' && payload['source'] === 'compact') {
          if (!isBefore) return undefined
          const task = compacting?.agentId
          const model = task === undefined ? await claude.session.model() : undefined
          const answer = await raise(method, { ...payload, ...defined({ task, model, title: current.title || undefined }) }, signal)
          if (answer === undefined) return undefined
          return hookAnswerOf(name, named, task === undefined ? answer : defined({ note: answer['note'] }))
        }
        if (!isBefore) {
          void raise(method, payload, signal)
          return undefined
        }
        if (named === 'ModelChange') modelNotes.splice(0)
        const answer = await raise(method, payload, signal)
        if (answer === undefined) return undefined
        if (named === 'ModelChange' && typeof answer['note'] === 'string' && answer['refuse'] === undefined) modelNotes.push(modNote(name, answer['note']))
        return hookAnswerOf(name, named, answer)
      },
      isBefore ? failed : undefined,
    )
  }

  const modelNotes: string[] = []

  let compacting: EventInput<'session.compact'> | undefined

  const trackCompaction = async (e: EventInput<'session.compact'>, next: (e: EventInput<'session.compact'>) => Promise<SessionCompactResult>): Promise<SessionCompactResult> => {
    compacting = e
    try {
      return await next(e)
    } finally {
      if (compacting === e) compacting = undefined
    }
  }

  const listen = (method: string, args: readonly unknown[], isEveryAgent = false): Subscription => {
    const heard = listenerOf(name, method, args)
    const entry = { ...heard, options: method === 'beforePermissionRequest' ? { ...heard.options, onFailure: 'refuse' } : heard.options, isEveryAgent } as ProcessListener
    const held = processListeners.get(method) ?? new Set()
    if (!processListeners.has(method)) {
      listenTo(method, method.replace(/^(on|before)/, ''))
      processListeners.set(method, held)
    }
    held.add(entry)
    return { remove: () => void held.delete(entry) }
  }

  const processMethods = (): ProcessOnMethods & ProcessBeforeMethods =>
    Object.fromEntries(
      Object.entries(processEvents).flatMap(([named, event]) => [`on${named}`, ...('before' in event ? [`before${named}`] : [])]).map((method) => [method, (...args: unknown[]) => listen(method, args)]),
    ) as ProcessOnMethods & ProcessBeforeMethods

  const here = sessionOf(() => current)
  const everyAgent = Object.assign(
    { search: (text: string, matcher?: Matcher<Message>) => recordPart({ session: current.id }).search(text, matcher) },
    eventMethods(() => ({ session: current.id, isEveryAgent: true }), true),
    { beforeSessionStart: (...args: unknown[]) => listen('beforeSessionStart', args, true) },
  ) as unknown as EveryAgent
  const currentSession = Object.assign(here, processMethods(), {
    agents: everyAgent,
    async scrollTo(message: Message, options?: { readonly block?: 'start' | 'center' | 'end' | 'nearest' }) {
      const { deny } = await claude.ui.scroll({ to: { requestId: message.id }, ...(options?.block === undefined ? {} : { block: options.block }) })
      if (deny !== undefined) throw new Error(`${name}: Claude Code did not scroll to the message: ${deny}`)
    },
    caption: (toolCall: Message & { readonly type: typeof ToolCall }, text: string | undefined) => claude.ui.notice(toolCall.callId, text),
    async invalidateOffers(options: { readonly breakPromptCache?: boolean } = {}) {
      await call(conversationMethods.invalidateOffers, { breakPromptCache: options.breakPromptCache === true })
    },
    onActiveChange: (listener: (isActive: boolean) => unknown): Subscription =>
      pace?.onActiveChange(listener, (error) => report('session:onActiveChange', 'The onActiveChange listener failed', error)) ?? { remove: () => undefined },
    onVisibleChange: (listener: (isVisible: boolean) => unknown): Subscription =>
      pace?.onVisibleChange(listener, (error) => report('session:onVisibleChange', 'The onVisibleChange listener failed', error)) ?? { remove: () => undefined },
    waitUntil(promise: Promise<unknown>) {
      const id = globalThis.crypto.randomUUID()
      const hold = (isHeld: boolean) => call(conversationMethods.hold, { id, isHeld }).catch((error: unknown) => report(`session:hold`, isHeld ? 'Cannot hold its session awake' : 'Cannot let its session go', error))
      const holding = hold(true)
      const letGo = () => holding.then(() => hold(false))
      promise.then(letGo, letGo)
    },
  })
  Object.defineProperties(currentSession, { isActive: { get: () => pace?.isActive ?? true, enumerable: true }, isVisible: { get: () => pace?.isVisible ?? true, enumerable: true } })
  const failedBefore = (session: SessionId, event: BeforeEvent, change: SessionChange, error: Error) => {
    const asked = decidersOf(session, event).filter((entry) => isInScope(entry.scope, session, change, isUnderIn(parents.get(session))) && (entry.matcher === undefined || matches(payloadOf(change), entry.matcher)))
    return asked.map((entry) => refusalOf(entry.options, beforeAnswerKeys[event], error)).find((answer) => answer !== undefined)
  }

  const listed = (data: SessionData) => {
    if (data.id !== current.id) {
      known.set(data.id, data)
      return sessionOf(() => known.get(data.id) ?? data, undefined, false, false)
    }
    current = { ...current, title: current.title || data.title, device: data.device, ...(data.agent === undefined ? {} : { agent: data.agent }), ...(data.parent === undefined ? {} : { parent: data.parent }), ...(data.forkedFrom === undefined ? {} : { forkedFrom: data.forkedFrom }), ...(data.effort === undefined ? {} : { effort: data.effort }), ...(data.release === undefined ? {} : { release: data.release }), ...(data.process === undefined ? {} : { process: data.process }), ...(data.roles === undefined ? {} : { roles: data.roles }), ...(data.roleSettings === undefined ? {} : { roleSettings: data.roleSettings }) }
    return currentSession
  }

  return {
    subscribed,
    sessions: {
      get current() {
        return currentSession
      },
      list: async (options: ListOptions = {}) => (await call<SessionData[]>(conversationMethods.sessions, options)).map(listed),
      harnesses: () => call<string[]>(conversationMethods.harnesses, {}),
      start: async (start) => listed(await call<SessionData>(conversationMethods.start, { ...(await actor()), ...startWireOf(start), ...(start.metadata === undefined ? {} : { metadata: withMetadataEntry({}, name, start.metadata) }) }).catch((error: unknown) => Promise.reject(new Error(`${name}: ${messageOf(error)}`)))),
      get: async (id: string) => listed(await call<SessionData>(conversationMethods.session, { session: id })),
      search: (text, matcher, options = {}) => searched({ text, ...searchOptionsOf(options) }, matcher),
    },
    changed(session, change, cancel) {
      remember(session, change)
      let payload: Promise<unknown> | undefined
      for (const entry of listening.get(session) ?? []) {
        const { event, method, matcher, listener, options } = entry
        const deliver = () => {
          payload ??= payloadFor(session, change)
          void payload
            .then((heard) => invoke(method, options, cancel, (time) => listener(heard as never, time)))
            .catch((error: unknown) => report(`session:${method}`, `The ${method} listener failed`, error))
        }
        const isHeard = isHeardBy(event, matcher, change) && inScope(entry, session, change)
        if (isHeard === true) deliver()
        else if (isHeard !== false) void isHeard.then((isIn) => isIn && deliver())
      }
    },
    answerBefore(session, event, change, cancel, process) {
      if (process !== undefined && session === current.id) current = { ...current, process }
      return combined(session, event, change, cancel)
    },
    failedBefore,
    raise,
    listen,
    turn: (data) => turnOf({ session: current.id }, data),
    follow(next) {
      const moved = next.id !== current.id && current.id !== ''
      const previous = current.id
      current = withMetadata(colored({ device: current.device, ...(moved || current.release === undefined ? {} : { release: current.release }), ...next, title: next.title || (next.id === current.id ? current.title : ''), isRunning: true, lastAt: new Date().toISOString() }))
      if (!moved) return
      for (const into of [listening, deciding]) {
        const kept = into.get(previous)
        if (kept === undefined) continue
        into.delete(previous)
        for (const entry of kept) if (entry.scope.session === previous) entry.scope = { ...entry.scope, session: current.id }
        into.set(current.id, new Set([...(into.get(current.id) ?? []), ...kept]))
      }
      parents.delete(previous)
      subscribe(previous)
      subscribe(current.id)
    },
    recolor(next) {
      told = next
      current = colored(current)
    },
    redescribe,
  }
}

export type ToolCheck = { readonly tool: string; readonly input: unknown; readonly tool_use_id?: string; readonly agentId?: string; readonly ceiling?: 'allow' | 'ask' | 'deny' }

export type RouteOn = {
  (event: 'tool.check', hook: (e: ToolCheck, next: ((e: ToolCheck) => Promise<unknown>) & { readonly signal: AbortSignal }) => Promise<unknown>, failed?: (e: ToolCheck, error: Error, next: (e: ToolCheck) => Promise<unknown>) => Promise<{ readonly decision: 'deny'; readonly reason: string } | undefined>): Subscription
  (event: 'command.run', hook: (e: EventInput<'command.run'>, next: ((e: EventInput<'command.run'>) => Promise<CommandRunResult>) & { readonly signal: AbortSignal }) => Promise<CommandRunResult>, failed?: (e: EventInput<'command.run'>, error: Error) => Promise<CommandRunResult | undefined>): Subscription
  (event: 'tool.call', hook: (e: EventInput<'tool.call'>, next: (e: EventInput<'tool.call'>) => Promise<EventAnswer<'tool.call'>>) => Promise<EventAnswer<'tool.call'>>): Subscription
  (event: 'session.compact', hook: (e: EventInput<'session.compact'>, next: (e: EventInput<'session.compact'>) => Promise<SessionCompactResult>) => Promise<SessionCompactResult>): Subscription
}

export const recordOf = (value: unknown): Readonly<Record<string, unknown>> => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {})

export const defined = (fields: HookFields): HookFields => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))

const placementOf = (input: HookFields): Placement => defined({ session: input['session_id'], task: input['agent_id'], agentType: input['agent_type'], cwd: input['cwd'], permissionMode: input['permission_mode'] }) as Placement

const mcpServerOf = (server: unknown) => (server === undefined ? undefined : { name: String(recordOf(server)['name']), source: String(recordOf(server)['source']) })

const modelChangeOf = (input: HookFields) => ({
  model: input['to_model'],
  previous: input['from_model'],
  requested: input['requested_model'] ?? undefined,
  source: input['source'],
  contextTokenCount: input['context_tokens'],
  isCacheWarm: input['prompt_cache_warm'],
  cacheTtl: input['cache_ttl'],
  cacheWriteUsd: input['estimated_cache_write_usd'],
  pricing: input['pricing'],
})

const answerKeys: Readonly<Record<string, readonly string[]>> = {
  Run: ['args', 'note', 'result', 'exitCode', 'refuse'],
  ProjectSetup: ['note'],
  SessionStart: ['note', 'title', 'reloadSkills', 'firstPrompt'],
  ModelChange: ['ask', 'refuse', 'note'],
  WorktreeCreate: ['result'],
  Elicitation: ['refuse'],
  ElicitationResponse: ['refuse'],
  PermissionCheck: ['allow', 'ask', 'refuse', 'note'],
  PermissionRequest: ['allow', 'input', 'updates', 'refuse', 'interrupt'],
  PermissionDenial: ['retry'],
  ToolBatch: ['note'],
  TodoCreate: ['refuse'],
  TodoComplete: ['refuse'],
  ReplyDisplay: ['text'],
}

const todoOf = (input: HookFields) => ({ id: input['task_id'], subject: input['task_subject'], description: input['task_description'], teammate: input['teammate_name'] })

type ProcessFieldsName = Exclude<ProcessName, 'PermissionCheck'>

const processFields: { readonly [Name in ProcessFieldsName]: (input: HookFields) => HookFields } = {
  ProjectSetup: (input) => ({ trigger: input['trigger'] }),
  SessionStart: (input) => ({
    source: input['source'],
    model: input['model'],
    title: input['session_title'] || undefined,
    idleSeconds: input['seconds_since_last_response'],
    contextTokenCount: input['context_tokens'],
    isCacheWarm: input['prompt_cache_likely_expired'] === undefined ? undefined : input['prompt_cache_likely_expired'] !== true,
    cacheWriteUsd: input['estimated_cache_write_usd'],
  }),
  SessionEnd: (input) => ({ reason: input['reason'] === 'prompt_input_exit' ? 'exit' : input['reason'] }),
  ModelChange: modelChangeOf,
  CwdChange: (input) => ({ cwd: input['new_cwd'] ?? input['cwd'], previous: input['old_cwd'] }),
  DirectoryAdd: (input) => ({ directory: input['directory'], source: input['source'] === 'slash_command' ? 'command' : 'sdk' }),
  WorktreeCreate: (input) => ({ name: input['name'] }),
  WorktreeRemove: (input) => ({ path: input['worktree_path'] }),
  Notification: (input) => ({ text: input['message'], title: input['title'], type: input['notification_type'] }),
  Elicitation: (input) => ({ id: input['elicitation_id'], server: input['mcp_server_name'], text: input['message'], mode: input['mode'], url: input['url'], schema: input['requested_schema'] }),
  ElicitationResponse: (input) => ({ id: input['elicitation_id'], server: input['mcp_server_name'], mode: input['mode'], action: input['action'], content: input['content'] }),
  PermissionRequest: (input) => ({ name: input['tool_name'], input: recordOf(input['tool_input']), suggestions: input['permission_suggestions'] ?? [], mcpServer: mcpServerOf(input['mcp_server']) }),
  PermissionDenial: (input) => ({ name: input['tool_name'], input: recordOf(input['tool_input']), callId: input['tool_use_id'], reason: input['reason'], mcpServer: mcpServerOf(input['mcp_server']) }),
  ToolBatch: (input) => ({
    calls: (Array.isArray(input['tool_calls']) ? input['tool_calls'] : []).map((call: unknown) => {
      const fields = recordOf(call)
      return defined({ callId: fields['tool_use_id'], name: fields['tool_name'], input: recordOf(fields['tool_input']), output: fields['tool_response'] })
    }),
  }),
  TodoCreate: todoOf,
  TodoComplete: todoOf,
  ReplyDisplay: (input) => ({ replyId: input['message_id'], index: input['index'], isLast: input['final'], text: input['delta'] }),
}

export function startWireOf({ agent, ...start }: SessionStart): SessionStartWire {
  if (agent === undefined) return start
  return { ...start, agentType: agent.name, ...('definedBy' in agent ? {} : { definition: agent }) }
}

export async function spawnTask(claude: Pick<ModSession, 'agent'>, task: TaskStartArgs, forkedFrom?: SessionId): Promise<TaskData> {
  if (task.title.trim() === '') throw new Error('a task needs a title.')
  if (task.metadata !== undefined) throw new Error('metadata belongs to a session, so a task with metadata runs as a background session. Add isBackground: true.')
  const { agentType, model, cwd }: TaskStartArgs = forkedFrom === undefined ? task : { prompt: task.prompt, title: task.title, agentType: forkAgentType }
  const started = await claude.agent.spawn({
    prompt: task.prompt,
    description: task.title,
    ...(agentType === undefined ? {} : { subagentType: agentType }),
    ...(model === undefined ? {} : { model }),
    ...(cwd === undefined ? {} : { cwd }),
  })
  if (started.deny !== undefined) throw new Error(`Claude Code refused the task: ${started.deny}`)
  if (started.agentId === undefined) throw new Error('Claude Code answered without starting a task.')
  return { id: AgentId.parse(started.agentId), title: task.title, ...(forkedFrom === undefined ? { agentType: agentType ?? 'general-purpose' } : { forkedFrom }), model: started.model, openedBy: '', openedAt: new Date().toISOString() }
}

export function processPayloadOf(named: ProcessFieldsName, input: unknown): HookFields {
  const fields = recordOf(input)
  return { ...placementOf(fields), ...defined(processFields[named](fields)) }
}

function hookAnswerOf(name: string, named: string, answer: HookFields): HookFields | undefined {
  const refuse = typeof answer['refuse'] === 'string' ? answer['refuse'] : undefined
  const note = typeof answer['note'] === 'string' ? [modNote(name, answer['note'])] : undefined
  if (named === 'SessionStart') return defined({ additionalContext: note, sessionTitle: answer['title'], reloadSkills: answer['reloadSkills'] === true ? true : undefined, initialUserMessage: answer['firstPrompt'] })
  if (named === 'ModelChange') {
    if (refuse !== undefined) return { permissionDecision: 'deny', permissionDecisionReason: refuse }
    return typeof answer['ask'] === 'string' ? { permissionDecision: 'ask', permissionDecisionReason: answer['ask'] } : undefined
  }
  if (named === 'ProjectSetup') return defined({ additionalContext: note })
  if (named === 'WorktreeCreate') return defined({ worktreePath: answer['result'] })
  if (named === 'PermissionDenial') return answer['retry'] === true ? { retry: true } : undefined
  if (named === 'ToolBatch') return defined({ additionalContext: note })
  if (named === 'ReplyDisplay') return defined({ displayContent: answer['text'] })
  return refuse === undefined ? undefined : { block: refuse }
}

export function resultOf(where: Pick<Place, 'session' | 'context' | 'turn'>, call: ToolCallArgs & { readonly cwd: string }, answered: Awaited<ReturnType<ModSession['tool']['call']>>): ToolResult {
  const base: Omit<ToolResult, 'output' | 'isError'> = { id: unsavedMessage, type: ToolResult, at: new Date().toISOString(), session: where.session, context: where.context, ...(where.turn === undefined ? {} : { turn: where.turn.prompt.id }), callId: '', name: call.name, input: call.input, cwd: call.cwd, files: noFiles, images: [], loadedTools: [] }
  if (answered.deny !== undefined) return { ...base, output: answered.deny, isError: true }
  return { ...base, output: answered.result ?? answered.text, isError: answered.isError === true }
}

function searchOptionsOf({ running, since, everyProject, metadata, before }: SearchOptions): Readonly<Record<string, unknown>> {
  return {
    ...(running === undefined ? {} : { running }),
    ...(since === undefined ? {} : { since }),
    ...(everyProject === undefined ? {} : { everyProject }),
    ...(metadata === undefined ? {} : { metadata }),
    ...(before === undefined ? {} : { before: { session: before.session, id: before.id } }),
  }
}
