import { messagePages } from './messages.js'
import { hookTimes, recordAsk } from './hook-times.js'
import { agentOf, AgentId, noDevice, noSession, SessionId, SubagentId, unsavedTask } from '../ids.js'
import type { EventInput, EventAnswer } from '../harness.js'
import { chosenOf, claudeCodeHarness, coreVersion, dataFolder, hookTimesMethod, isObject, mailLineOf, serveSocketPath, sessionMetadataText, settingCommands, updateOf, withMetadataEntry, type JsonValue, type SessionMetadata } from '../records.js'
import { Message, rowOfAppend, tagOf, textOf, type Row } from '../session/context/turn/message/message.js'
import { modNote, Note } from '../session/context/turn/message/note.js'
import { Prompt } from '../session/context/turn/message/prompt.js'
import { Person, senderOf } from '../session/context/turn/message/sender.js'
import { sessionAccount } from './account.js'
import { createConversation, emptyConversation, historyOf, ownerOfSpawn, startedColor, startedMetadata, tasksWithAgents, type Conversation, type ConversationState, type ContextData, type SessionChange, type SessionData, type TaskData, type TurnData, type TurnEnding } from '../session/conversation.js'
import { Mail, Send, Session, UsageChange, type BeforeEvent, type DeliveryTimes, type Job, type Surface, type SessionSend, type TaskStartArgs, type ToolCallArgs } from '../session/session.js'
import { GoalChange } from '../session/conversation.js'
import { TurnEnd, TurnStart } from '../session/context/turn/turn.js'
import { SubagentEnd, SubagentStart } from '../session/subagent.js'
import { matches, receivedMatcher } from '../utils/matcher.js'
import { resolve } from '../vendor.js'
import { ifMissing } from '../utils/paths.js'
import { callSummary, messageOf, questionOf, replyPreview } from '../utils/text.js'
import { beforeAnswerKeys, foldBefore, installBefore, relayOf, type Decide, type Place } from './before.js'
import type { ModSession } from '../harness.js'
import { heldInput } from './held.js'
import type { ToldWire } from './claude-code-process.js'
import { beforeDeadline, callDeadline, deviceWaitMs, listenerMs, longestMs } from './deadline.js'
import { cmodPluginName, isInstalling, isNoMethod, isNotInstalled, whileInstalling } from './dependencies.js'
import { MissingMachineId } from './device.js'
import { findSession, harnessInterface, harnessSessionInterface, interfaceListeners, interfaceMethods, providerActs, providerPeer, serveProviders, sessionActs, sessionsInterface, uiInterface, type HarnessAct, type SessionSubscribed, type Implementation, type Provided, type KeptListen, type ProvidedHeard, type ProviderIdentity, type SessionsChange, type RegisteredSession, type SessionEnded, storeInterface, methodName, listeningOf, type StoreChange, type StorePart } from './interfaces.js'
import { sessionFiles } from './session-files.js'
import { addressCall, connectRpc, isConnectionGone, longestPollMs, RpcError, rpcCodes, streamingGets, type RpcClient } from './rpc.js'
import type { RoutedHook, Router } from './router.js'
import { toolInputOf } from './tool-calls.js'
import { heldMail } from './held-mail.js'
import { commandsOf, conversationMethods, everySession, isAct, isHeardBy, isInScope, payloadOf, pickedColor, resultOf, spawnTask, usageOf, type Act, type Listened, type SessionColor, type ToldMetadata } from './sessions.js'

type Request = Readonly<Record<string, unknown>>

type Heard = { readonly event: Listened['event']; readonly matcher: unknown }

type Watch = { readonly mod: string; readonly target: string; readonly list: readonly Listened[] }

type Relay =
  | { readonly kind: 'act'; readonly id: string; readonly from: string; readonly caller: string; readonly action: Act; readonly input: unknown; readonly task?: SubagentId }
  | { readonly kind: 'goal'; readonly task?: SubagentId; readonly text: string }
  | { readonly kind: 'taskEnd'; readonly task: TaskData }

const relayKinds: ReadonlySet<unknown> = new Set(['act', 'goal', 'taskEnd'] satisfies Relay['kind'][])

const isRelay = (value: unknown): value is Relay => isObject(value) && relayKinds.has(value['kind'])

const bufferedTaskRows = 200

const describeWaitMs = 4_000


const questionTool = 'AskUserQuestion'

const permissionPrompt = 'permission prompt'

const renameCommand = 'rename'

type DevCommand = 'reload' | 'restart'

const unrun = (command: DevCommand) => (command === 'reload' ? 'Could not reload the plugins and skills' : 'Could not run /restart')

type Reply = { readonly replyTo: string; readonly value?: unknown; readonly error?: string }

type Expected = { readonly mod: string; reply?: Reply; settle?: (reply: Reply) => void }

export type Replies = {
  ask(mod: string, method: string, ms: number, cancel: AbortSignal | undefined, call: (replyTo: string) => Promise<unknown>): Promise<unknown>
  take(caller: string | undefined, input: unknown): void
}

export const isReplying = (answer: unknown) => isObject(answer) && answer['isReplying'] === true

export function createReplies(after: ModSession['clock']['after'], cancelled: (mod: string, replyTo: string) => void): Replies {
  const expected = new Map<string, Expected>()
  const waited = (slot: Expected, mod: string, method: string, ms: number, cancel: AbortSignal | undefined) => {
    let timer: { cancel(): void } | undefined
    let stop: () => void = () => undefined
    return new Promise<Reply>((resolve, reject) => {
      timer = after(ms, () => reject(new Error(`${mod} did not reply to ${method} within ${ms / 1000} s.`)))
      stop = () => reject(cancel?.reason)
      if (cancel?.aborted === true) stop()
      else cancel?.addEventListener('abort', stop, { once: true })
      slot.settle = resolve
    }).finally(() => {
      timer?.cancel()
      cancel?.removeEventListener('abort', stop)
    })
  }
  return {
    async ask(mod, method, ms, cancel, call) {
      const replyTo = globalThis.crypto.randomUUID()
      const slot: Expected = { mod }
      expected.set(replyTo, slot)
      try {
        const answered = await call(replyTo)
        if (!isReplying(answered)) return answered
        const reply =
          slot.reply ??
          (await waited(slot, mod, method, ms, cancel).catch((error: unknown) => {
            cancelled(mod, replyTo)
            throw error
          }))
        if (reply.error !== undefined) throw new Error(reply.error)
        return reply.value ?? null
      } finally {
        expected.delete(replyTo)
      }
    },
    take(caller, input) {
      if (!isObject(input) || typeof input['replyTo'] !== 'string') throw new Error('cmod:reply takes { replyTo, value } or { replyTo, error }.')
      const slot = expected.get(input['replyTo'])
      if (slot === undefined || slot.mod !== caller) return
      const reply: Reply = { replyTo: input['replyTo'], ...(input['value'] === undefined ? {} : { value: input['value'] }), ...(typeof input['error'] === 'string' ? { error: input['error'] } : {}) }
      if (slot.settle === undefined) slot.reply = reply
      else slot.settle(reply)
    },
  }
}

export type Conversations = {
  answer(e: EventInput<'cmod.call'> & { readonly caller?: string }): Promise<EventAnswer<'cmod.call'> | undefined>
  moved(): void
  turnClosedBy(rowId: string): TurnData | undefined
  onTurnClosed(listener: (turn: TurnData) => void): void
  color(): SessionColor
  onColor(listener: (told: SessionColor) => void): void
  metadata(): ToldMetadata | undefined
  describedMetadata(): Promise<ToldMetadata | undefined>
  onMetadata(listener: (told: ToldMetadata) => void): void
  onUnreached(listener: () => void): void
  onStoreChange(listener: (part: StorePart | undefined) => void): void
  readonly reloadSession: () => Promise<void>
  onReload(reload: () => Promise<void>): void
  holdMailUntil(started: (deciders: ReadonlySet<string>) => Promise<void>): void
  ready(): void
  tellStore(part: StorePart): void
  serveUi(methods: Implementation): void
  tellUi(event: string, payload: object): void
  tellProviders(names: readonly string[]): void
  provide(name: string, methods: Implementation): Provided
  close(): Promise<void>
}

const keptTimes = 1000
const keptClosings = 200

const keptMessages = 200

type Kept = { readonly subscribed: Readonly<Record<string, Readonly<Record<string, readonly Listened[]>>>>; readonly watched: Readonly<Record<string, Readonly<Record<string, readonly Listened[]>>>>; readonly provided?: readonly KeptListen[] }

const noneKept: Kept = { subscribed: {}, watched: {}, provided: [] }

type Registered = { remove(): void }

type OtherProvider = { readonly identity: ProviderIdentity; readonly peer: Pick<RpcClient, 'request'> }
type SessionsProvider = { readonly identity?: ProviderIdentity; readonly peer: Pick<RpcClient, 'request'> }

export function serveConversations({
  claude,
  router,
  store,
  project,
  report,
  clear,
  keepsConnecting = true,
  initialize,
  random,
  sessionCode = () => [],
  provider,
  tell: toldBy,
  replies: given,
}: {
  readonly claude: ModSession
  readonly router: Router
  readonly store: string
  readonly project: () => string
  readonly report: (id: string, message: string, error: unknown) => void
  readonly clear: (id: string) => void
  readonly keepsConnecting?: boolean
  readonly initialize?: { readonly processId: number; readonly clientInfo: { readonly name: string; readonly version: string } }
  readonly random?: () => number
  readonly sessionCode?: (name: string) => readonly string[]
  readonly provider?: ProviderIdentity
  readonly tell?: (caller: string, heard: ProvidedHeard, signal: AbortSignal) => Promise<unknown>
  readonly replies?: Replies
}): Conversations {
  const folder = dataFolder(store, cmodPluginName)
  const goals = `${folder}/goals`
  const listeners = `${folder}/listeners`
  const mailTimes = new Map<number, DeliveryTimes>()
  const mail = heldMail(claude, `${folder}/mail`, () => processId(), (at, ids) => {
    const times = ids.flatMap((id) => (mailTimes.has(id) ? [[id, mailTimes.get(id)] as const] : []))
    local.client.notify(sessionActs.took, { session: at, ids, ...(times.length === 0 ? {} : { times: Object.fromEntries(times) }) })
  })
  const replies =
    given ??
    createReplies(
      (ms, run) => claude.clock.after(ms, run),
      (mod, replyTo) =>
        void claude.cmod.call({ to: mod, method: conversationMethods.cancel, input: { replyTo } }).catch((error: unknown) => {
          if (!isNotInstalled(mod, error) && !isNoMethod(mod, conversationMethods.cancel, error)) report(`cancel:${mod}`, `Could not cancel a listener of ${mod}`, error)
        }),
    )
  const tell = toldBy ?? ((caller: string, heard: ProvidedHeard, signal: AbortSignal) => askMod(caller, interfaceMethods.heard, heard, signal))
  const heard = new Map<string, Map<string, readonly Heard[]>>()
  const subscribed = new Map<string, Map<string, readonly Listened[]>>()
  const watched = new Map<string, Watch>()
  let listenerFiles: Promise<unknown> = Promise.resolve()
  let session = noSession
  let conversation: Conversation = createConversation(emptyConversation(noSession))
  let starting: Promise<void> = Promise.resolve()
  let listening: Promise<void> = Promise.resolve()
  let hasHeardListeners = false
  let live: Message[] = []
  const liveIds = new Set<string>()
  const waitingRows = new Map<string, Row[]>()
  const engineTurns = new Map<string, string>()
  let endsAfterTurn = false
  let compactsAfterTurn: { readonly keep?: string } | undefined
  const commandsAfterTurn = new Set<DevCommand>()
  const settingsAfterTurn = new Map<string, string>()
  const askMod = (mod: string, method: string, input: object, cancel?: AbortSignal) =>
    replies.ask(mod, method, longestMs + callDeadline.ms, cancel, (replyTo) => whileInstalling(mod, () => new Promise((resolve) => claude.clock.after(0, () => resolve(claude.cmod.call({ to: mod, method, input: { ...input, replyTo } })))), claude.clock.after, callDeadline.ms))
  const harnessMods = async (): Promise<readonly string[]> => {
    const here = sessionCode(harnessSessionInterface)
    if (here.length > 0) return here
    const programs = await local.client.request<ProviderIdentity[]>(providerActs.providers, { interface: harnessInterface })
    return [...new Set(programs.map(({ mod }) => mod))].filter((mod) => mod !== cmodPluginName)
  }
  const askHarness = async (act: HarnessAct, ...args: readonly unknown[]): Promise<unknown> => {
    const mods = await harnessMods()
    for (const mod of mods) {
      try {
        return await askMod(mod, interfaceMethods.provided, { interface: harnessSessionInterface, method: act, args, mod })
      } catch (error) {
        if (!isNotInstalled(mod, error)) throw error
      }
    }
    const [mod] = mods
    throw new RpcError(
      rpcCodes.notHeld,
      mod === undefined
        ? `No mod runs the harness of session ${session}, so the session takes no ${act}.`
        : `${mod} does not run in session ${session}, so the session takes no ${act}. Turn it on with cmod enable ${mod}, then restart the session with cmod sessions restart ${session}.`,
    )
  }
  const reloadSession = async (): Promise<void> => {
    await askHarness('reload')
  }
  let reload = reloadSession
  let markReady = () => {}
  const isReady = new Promise<void>((resolve) => (markReady = resolve))
  let modsStarted: (deciders: ReadonlySet<string>) => Promise<void> = async () => undefined
  const decidersKey = `${cmodPluginName}.mailDeciders`
  const decidesMail = (list: readonly Listened[]) => list.some(({ event }) => event === Mail || event === Prompt)
  let keptDeciders: Promise<readonly string[]> | undefined
  const deciderMods = () => (keptDeciders ??= claude.store.get(decidersKey).then((kept) => (Array.isArray(kept) ? kept.filter((each): each is string => typeof each === 'string') : []), (error: unknown) => (report('listeners', 'Holds mail for no mod it learned from earlier sessions', error), [])))
  const keepDecider = async (mod: string) => {
    const kept = await deciderMods()
    if (kept.includes(mod)) return
    keptDeciders = Promise.resolve([...kept, mod])
    await claude.store.set(decidersKey, [...kept, mod]).catch((error: unknown) => report('listeners', `Holds mail for ${mod} in this session alone`, error))
  }
  const mailDeciders = async (): Promise<ReadonlySet<string>> => new Set([...(await deciderMods()), ...[...watched.values()].filter((each) => decidesMail(each.list)).map((each) => each.mod)])
  let isWorking = false
  let waitingFor: ToldWire['waitingFor']
  let waitingOn: string | undefined
  let contextPercent: number | undefined
  let endedTurn: ToldWire['lastTurn']
  let failedWith: string | undefined
  let repliedWith: string | undefined
  let permissionMode: string | undefined
  const openCalls = new Map<string, ToolCallArgs>()
  const intoTurn: (SessionSend & { readonly mail?: number })[] = []
  const handed: typeof intoTurn = []
  const undelivered = (error: unknown) => report('send', 'Could not deliver a message to this session', error)
  let enteringPrompts = 0
  const whileEntering = async <Entered>(entered: () => Promise<Entered>): Promise<Entered> => {
    enteringPrompts += 1
    try {
      return await entered()
    } finally {
      enteringPrompts -= 1
      if (endsAfterTurn && !hasTurnToRun()) endSoon()
    }
  }
  const hasTurnToRun = () => engineTurns.has('') || enteringPrompts > 0 || intoTurn.length > 0
  const enter = async ({ text, as }: SessionSend): Promise<void> => {
    const line = as === Person ? undefined : mailLineOf(text)
    if (line !== undefined) {
      const appended = await claude.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })
      if ('deny' in appended && typeof appended.deny === 'string') throw new Error(`Claude Code refused the message: ${appended.deny}`)
      mail.note(text)
      void take(rowOfAppend({ uuid: appended.uuid, door: 'note', origin: { kind: 'plugin', name: cmodPluginName }, message: appended.message }, new Date().toISOString(), ''), undefined).catch((error: unknown) => report('append', 'Missed a message', error))
    }
    const entered = await claude.prompt.submit({ text: line ?? text, ...(as === Person ? { asUser: true } : {}) })
    if ('drop' in entered && typeof entered.drop === 'string') throw new Error(`Claude Code dropped the prompt: ${entered.drop}`)
  }
  const promptWith = (message: SessionSend) => whileEntering(() => enter(message)).catch(undelivered)

  const commandIn = async (text: string): Promise<{ readonly command: string; readonly args: string } | undefined> => {
    const [, command, args = ''] = /^\s*\/(\S*)\s*([\s\S]*)$/.exec(text) ?? []
    if (command === undefined) return undefined
    if (!(await claude.command.list()).some(({ name }) => name === command)) throw new RpcError(rpcCodes.refused, `session ${session} has no command /${command}, and a prompt that opens with / runs one.`)
    return { command, args }
  }
  type BackgroundTaskSummary = NonNullable<EventInput<'classic.Stop'>['background_tasks']>[number]
  let reportedJobs: readonly Job[] = []
  const heldJobs = new Map<string, Job>()
  const jobOf = (summary: BackgroundTaskSummary): Job => ({
    id: summary.id,
    type: summary.type,
    status: summary.status,
    description: summary.description,
    ...(summary.command === undefined ? {} : { command: summary.command }),
    ...(summary.agent_type === undefined ? {} : { agentType: summary.agent_type }),
    ...(summary.server === undefined ? {} : { server: summary.server }),
    ...(summary.tool === undefined ? {} : { tool: summary.tool }),
    ...(summary.name === undefined ? {} : { name: summary.name }),
  })
  const jobsNow = (): readonly Job[] => {
    const reported = [...reportedJobs, ...heldJobs.values()]
    const known = new Set(reported.map((job) => job.id))
    const tracked = openTasks()
      .filter((task) => !known.has(task.id))
      .map((task): Job => ({ id: task.id, type: 'subagent', status: 'running', description: task.title, ...(task.agentType === undefined ? {} : { agentType: task.agentType }), startedAt: task.openedAt }))
    return [...reported, ...tracked]
  }
  const reportJobs = (summaries: readonly BackgroundTaskSummary[] | undefined) => {
    if (summaries === undefined) return
    reportedJobs = summaries.map(jobOf)
    tellStatus()
  }
  const endJobOf = (row: Row) => {
    const text = textOf(row.content).trim()
    if (!text.startsWith('<task-notification')) return
    const id = tagOf(text, 'task-id')
    if (id === undefined || tagOf(text, 'status') === undefined) return
    reportedJobs = reportedJobs.filter((job) => job.id !== id)
    tellStatus()
  }
  let askedTimes = 0
  const tellStatus = () => {
    if (session === '') return
    const open = [...openCalls.values()].at(-1)
    const openCall = open === undefined ? undefined : { tool: open.name, summary: callSummary(open.input) }
    const jobs = jobsNow()
    const lag = { ...posts }
    Object.assign(posts, { waitedMs: 0, hopMs: 0, fetchMs: 0 })
    local.client.notify(sessionActs.status, { session, sentAt: new Date().getTime(), lag, status: waitingFor !== undefined ? 'waiting' : isWorking ? 'busy' : 'idle', hasBackgroundWork: jobs.length > 0, jobs,...(waitingFor === undefined ? {} : { waitingFor }), ...(contextPercent === undefined ? {} : { contextPercent }), ...(endedTurn === undefined ? {} : { lastTurn: endedTurn }), ...(openCall === undefined ? {} : { openCall }), ...(permissionMode === undefined ? {} : { permissionMode }), ...(askedTimes === 0 ? {} : { askedTimes }), ...(repositoryUrl === undefined ? {} : { repositoryUrl }), ...(repositoryRoot === undefined ? {} : { repositoryRoot }) } satisfies ToldWire & { readonly session: string; readonly sentAt: number; readonly lag: typeof lag; readonly repositoryUrl?: string; readonly repositoryRoot?: string })
  }
  let repositoryUrl: string | undefined
  let repositoryRoot: string | undefined
  let repositoryFolder = ''
  const repositoryUrls = new Map<string, { readonly url?: string; readonly root?: string }>()
  const readingRepositories = new Set<string>()
  const readRepository = (folder: string) => {
    repositoryFolder = folder
    const known = repositoryUrls.get(folder)
    if (known !== undefined) {
      repositoryUrl = known.url
      repositoryRoot = known.root
      return tellStatus()
    }
    if (readingRepositories.has(folder)) return
    readingRepositories.add(folder)
    void (async () => {
      const inside = await claude.process.run(['git', 'rev-parse', '--is-inside-work-tree', '--is-bare-repository'], { cwd: folder })
      const [isWorkTree, isBare] = inside.stdout.trim().split('\n')
      const origin = inside.exitCode === 0 && (isWorkTree === 'true' || isBare === 'true') ? await claude.process.run(['git', 'config', '--get', 'remote.origin.url'], { cwd: folder }) : undefined
      const url = origin?.exitCode === 0 && origin.stdout.trim() !== '' ? origin.stdout.trim() : undefined
      const top = url !== undefined && isWorkTree === 'true' ? await claude.process.run(['git', 'rev-parse', '--show-toplevel'], { cwd: folder }) : undefined
      const root = top?.exitCode === 0 && top.stdout.trim() !== '' ? top.stdout.trim() : undefined
      repositoryUrls.set(folder, { ...(url === undefined ? {} : { url }), ...(root === undefined ? {} : { root }) })
      readingRepositories.delete(folder)
      if (repositoryFolder !== folder) return
      repositoryUrl = url
      repositoryRoot = root
      tellStatus()
    })().catch((error: unknown) => {
      readingRepositories.delete(folder)
      claude.ui.warn('repository', `cmod: this session keeps its last repository, because Git read no remote of its folder: ${messageOf(error)}`)
    })
  }
  router.add('classic.CwdChanged', async (e, next) => {
    if (session !== '') readRepository(await claude.session.cwd())
    return next(e)
  })
  const heardMode = (e: { readonly permission_mode?: string; readonly agent_id?: string }) => {
    if (e.agent_id !== undefined || e.permission_mode === undefined || e.permission_mode === permissionMode) return
    permissionMode = e.permission_mode
    tellStatus()
  }
  router.add('classic.UserPromptSubmit', async (e, next) => {
    heardMode(e)
    return next(e)
  })
  const waitFor = (callId: string) => {
    const call = openCalls.get(callId)
    if (call === undefined) return
    const question = call.name === questionTool ? questionOf(call.input) : undefined
    waitingFor = question !== undefined ? { dialog: permissionPrompt, question } : { dialog: permissionPrompt, tool: call.name, input: call.input }
    waitingOn = callId
    tellStatus()
  }
  const turnMoved = (isStarted: boolean) => {
    isWorking = isStarted
    if (isStarted) {
      endedTurn = undefined
      failedWith = undefined
      repliedWith = undefined
    }
    waitingFor = undefined
    waitingOn = undefined
    openCalls.clear()
    tellStatus()
  }
  router.add('turn.start', async (e, next) => {
    const agent = (e as typeof e & { readonly agentId?: string }).agentId ?? ''
    engineTurns.set(agent, e.turnId)
    if (agent === '') {
      endWaitsSince = undefined
      turnMoved(true)
    }
    return next(e)
  })
  router.add('turn.step', async (e, next) => {
    if (e.agentId === undefined && session !== '') local.client.notify(sessionActs.answering, { session, unsent: intoTurn.map(({ text }) => text) })
    if (e.agentId === undefined) void mail.check().catch((error: unknown) => report('mail', 'Could not check which messages entered the conversation', error))
    return next(e)
  })
  router.add('session.end', async (e, next) => {
    if (session !== '') local.client.notify(sessionActs.end, { session, reason: e.reason } satisfies SessionEnded)
    return next(e)
  })
  router.add('turn.complete', async (e, next) => {
    const completed = await next(e)
    if (e.agentId !== undefined) return completed
    const reason = e.reason === 'answer' ? 'answered' : e.reason === 'aborted' ? 'stopped' : 'failed'
    const failure = e.reason === 'refusal' ? (e.refusal.explanation ?? e.refusal.category ?? 'Claude refused to answer.') : failedWith
    endedTurn = { reason, at: new Date().toISOString(), ...(reason === 'failed' && failure !== undefined ? { failure } : {}), ...(reason === 'answered' && repliedWith !== undefined ? { reply: repliedWith } : {}) }
    turnMoved(false)
    if (reason !== 'failed' || endedTurn.failure !== undefined) dispatch(conversation.endTurn(endedTurn.at, { reason, ...(endedTurn.failure === undefined ? {} : { failure: endedTurn.failure }) }))
    if (engineTurns.has('')) endTurn({ reason: 'stopped' })({}, true)
    const unseen = handed.splice(0).filter(({ mail: id }) => id !== undefined && !mail.isSeen(id))
    intoTurn.unshift(...unseen)
    if (endWork === undefined) enterWaiting()
    else void endWork.then(enterWaiting)
    return completed
  })
  router.add('tool.call', async (e, next) => {
    if (e.agentId !== undefined) return next(e)
    openCalls.set(e.tool_use_id, { name: e.tool, input: toolInputOf(e) })
    if (e.tool === questionTool) waitFor(e.tool_use_id)
    else tellStatus()
    try {
      const result = await next(e)
      if (result.deny !== undefined || endWork !== undefined) return result
      // What a person sends is their own prompt, never context of a tool's result.
      const taken = intoTurn.filter(({ as }) => as !== Person)
      if (taken.length === 0) return result
      intoTurn.splice(0, intoTurn.length, ...intoTurn.filter(({ as }) => as === Person))
      handed.push(...taken)
      return { ...result, context: [...(result.context ?? []), ...taken.map(({ text }) => text)] }
    } finally {
      openCalls.delete(e.tool_use_id)
      if (waitingOn === e.tool_use_id) {
        waitingFor = undefined
        waitingOn = undefined
      }
      tellStatus()
    }
  })
  router.add('classic.Notification', async (e, next) => {
    heardMode(e)
    const last = [...openCalls.keys()].at(-1)
    if (e.notification_type === 'permission_prompt' && last !== undefined) waitFor(last)
    return next(e)
  })
  const endTurn = (ending: TurnEnding, task?: SubagentId) => <Below extends { readonly block?: string }>(below: Below, isInterrupted = false): Below => {
    if (below.block !== undefined) return below
    engineTurns.delete(task ?? '')
    if (!isInterrupted) dispatch(conversation.endTurn(new Date().toISOString(), ending, task))
    if (task === undefined && endsAfterTurn) endSoon()
    if (task === undefined && hasAskedForEnd() && !isInterrupted) endWork = new Promise<void>((done) => claude.clock.after(1, () => void runAskedForEnd().finally(done))).finally(() => (endWork = undefined))
    return below
  }
  // Claude Code takes a prompt before a command, so the messages wait until what was asked for the turn's end has run.
  let endWork: Promise<unknown> | undefined
  const hasAskedForEnd = () => compactsAfterTurn !== undefined || settingsAfterTurn.size > 0 || commandsAfterTurn.size > 0
  const runAskedForEnd = async () => {
    await compactNow()
    await changeSettings()
    await runAfterTurn()
  }
  const enterWaiting = () => {
    // A session that restarts takes none: cmod serve still holds them for the one that runs again.
    if (!isRestarting) for (const message of intoTurn.splice(0)) void promptWith(message)
  }
  const compaction: { refused: string | undefined } = { refused: undefined }
  const refusedBy = () => compaction.refused
  const compactNow = async () => {
    const asked = compactsAfterTurn
    compactsAfterTurn = undefined
    if (asked === undefined) return
    compaction.refused = undefined
    try {
      await askHarness('compact', asked)
      const refusal = refusedBy()
      if (refusal !== undefined) throw new Error(refusal)
    } catch (error) {
      report('compact', 'Could not compact the conversation', error)
    }
  }
  const values = sessionFiles(claude, folder)
  const restart = async () => {
    const { text } = await claude.prompt.read()
    if (text !== '') {
      await values.set(session, 'draft', text)
      await claude.prompt.fill({ text: '', mode: 'replace' })
    }
    try {
      await local.client.request(sessionActs.restart, { session })
    } catch (error) {
      if (text !== '') await Promise.all([claude.prompt.fill({ text, mode: 'replace' }), values.set(session, 'draft', undefined)])
      throw error
    }
  }
  const restoreDraft = async () => {
    const text = await values.get(session, 'draft')
    if (typeof text !== 'string') return
    await claude.prompt.fill({ text, mode: 'replace' })
    await values.set(session, 'draft', undefined)
  }
  let isRestarting = false
  const runCommand = async (command: DevCommand) => {
    if (command === 'reload') return reload()
    isRestarting = true
    try {
      await restart()
    } catch (error) {
      isRestarting = false
      throw error
    }
  }
  const changeSettings = async () => {
    const asked = [...settingsAfterTurn]
    settingsAfterTurn.clear()
    for (const [command, args] of asked) await claude.command.run({ command, args }).catch((error: unknown) => report(command, `Could not run /${command}`, error))
  }
  const runAfterTurn = async () => {
    const asked = [...commandsAfterTurn]
    commandsAfterTurn.clear()
    for (const command of asked) await runCommand(command).catch((error: unknown) => report(command, unrun(command), error))
  }
  router.add('classic.Stop', async (e, next) => {
    reportJobs(e.background_tasks)
    return endTurn({ reason: 'answered', ...(e.last_assistant_message === undefined ? {} : { answer: e.last_assistant_message }) })(await next(e), next.signal.aborted)
  })
  router.add('classic.StopFailure', async (e, next) => {
    const text = e.error_details ?? e.last_assistant_message ?? String(e.error)
    failedWith = text
    if (endedTurn?.reason === 'failed' && endedTurn.failure === undefined) {
      endedTurn = { ...endedTurn, failure: text }
      tellStatus()
    }
    return endTurn({ reason: 'failed', failure: text })(await next(e))
  })
  router.add('classic.SubagentStop', async (e, next) => {
    reportJobs(e.background_tasks)
    return endTurn({ reason: 'answered', ...(e.last_assistant_message === undefined ? {} : { answer: e.last_assistant_message }) }, AgentId.parse(e.agent_id))(await next(e), next.signal.aborted)
  })
  router.add('classic.Stop', async (e, next) => {
    const below = await next(e)
    if (below.block === undefined && !next.signal.aborted) {
      repliedWith = replyPreview(e.last_assistant_message ?? '') || undefined
    }
    return below
  })

  const ended = (id: string) => new Error(`session ${id} has ended`)

  const posts = { waitedMs: 0, hopMs: 0, fetchMs: 0 }
  const call = (address: string) =>
    addressCall((url, init) => {
      const askedAt = performance.now()
      return new Promise((resolve, reject) =>
        void claude.clock.after(0, () => {
          const startedAt = performance.now()
          if (init.method === 'POST') posts.hopMs = Math.max(posts.hopMs, startedAt - askedAt)
          void streamingGets(claude.http)(url, init).then(
            (answer) => (init.method === 'POST' && (posts.fetchMs = Math.max(posts.fetchMs, performance.now() - startedAt)), resolve(answer)),
            reject,
          )
        }),
      )
    }, address)

  const held = interfaceListeners({ report: (error) => report('listen', 'Missed a change a sessions provider told', error), ...(keepsConnecting ? { clock: claude.clock } : {}) })

  let ui: Implementation = {}

  const liveTasksOver = async (saved: readonly TaskData[], request: Readonly<Record<string, unknown>>): Promise<TaskData[]> => {
    await starting
    const closed = new Map(saved.flatMap((task) => (task.closedAt === undefined ? [] : [[task.id, task] as const])))
    const kept = liveTasks()
      .filter((task) => request['all'] === true || task.parent === request['task'])
      .map((task) => (task.closedAt === undefined ? (closed.get(task.id) ?? task) : task))
    const running = await claude.agent.list().catch((error: unknown) => (claude.ui.warn('tasks:status', `cmod: the tasks show no status, because Claude Code listed no agents: ${messageOf(error)}`), []))
    const endedHere = new Map(kept.flatMap((task) => (task.closedAt === undefined || task.status === undefined ? [] : [[task.id, task.status] as const])))
    const background = saved.flatMap(({ id, status, isBackground }) => (status === undefined || isBackground !== true ? [] : [{ id, status: endedHere.get(id) ?? status }]))
    return tasksWithAgents(merged(saved, kept, (task) => task.id), [...running, ...background])
  }

  const answeringMail = new Map<number, Promise<unknown>>()
  const handle = async (method: string, params: unknown, signal: AbortSignal): Promise<unknown> => {
    const answered = await held.handler(method, params, signal)
    if (answered !== undefined) return answered.result
    if (method === sessionActs.tasks) {
      const { saved, options } = (isObject(params) ? params : {}) as { readonly saved?: unknown; readonly options?: unknown }
      return liveTasksOver(Array.isArray(saved) ? (saved as TaskData[]) : [], isObject(options) ? options : {})
    }
    if (method === sessionActs.message) {
      const { to, text } = (isObject(params) ? params : {}) as { readonly to?: unknown; readonly text?: unknown }
      if (typeof to !== 'string' || typeof text !== 'string') throw new RpcError(rpcCodes.invalidParams, `${sessionActs.message} takes the session to message and the text.`)
      const sent = await claude.session.send({ to: { sessionId: to }, text }).catch((error: unknown) => ({ isDelivered: false, reason: messageOf(error) }))
      if (sent.isDelivered !== true) throw new RpcError(rpcCodes.notHeld, `Claude Code delivered nothing to session ${to}: ${sent.reason}`)
      return null
    }
    if (method === sessionActs.act) {
      const { action, input, caller, task, mail: id, sentAt } = params as { readonly action: string; readonly input: unknown; readonly caller?: string; readonly task?: string; readonly mail?: number; readonly sentAt?: string }
      if (!isAct(action)) throw new RpcError(rpcCodes.methodNotFound, (await unknownTo(`"${action}" action`)).message)
      if (action === 'update' && caller === undefined && isObject(input) && input['metadata'] !== undefined) throw new RpcError(rpcCodes.invalidParams, 'update takes the calling mod as its caller, the name of the metadata entry it sets.')
      if (id === undefined) return perform(caller ?? cmodPluginName, action, input, task)
      const { text = '', type } = (isObject(input) ? input : {}) as Partial<SessionSend>
      await whileEntering(() => mail.enter(id, text, () => perform(caller ?? cmodPluginName, action, input, task, id), { ...(sentAt === undefined ? {} : { sentAt }), ...(type === undefined ? {} : { type }) }))
      return null
    }
    if (method === sessionActs.ui) {
      const { method: called, args } = params as { readonly method: string; readonly args: readonly unknown[] }
      if (args[0] !== session) throw new RpcError(rpcCodes.notHeld, `The cmod plugin of session ${session} shows no UI of session ${String(args[0])}.`)
      const run = Object.hasOwn(ui, called) ? (ui[called] as (...each: readonly unknown[]) => unknown) : undefined
      if (run === undefined) throw new RpcError(rpcCodes.methodNotFound, `The cmod plugin of session ${session} answers no ${uiInterface}.${called}.`)
      return run(...args)
    }
    const provided = served.handler(method, params, signal)
    if (provided !== undefined) return provided
    throw new RpcError(rpcCodes.methodNotFound, `The cmod plugin of session ${session} answers no ${method}.`)
  }

  let ownPid: Promise<number | undefined> | undefined
  const processId = () =>
    (ownPid ??= claude.process.hookEnv().then((env) => {
      const pid = Number(env['CLAUDE_PID'])
      return Number.isInteger(pid) && pid > 0 ? pid : undefined
    }))
  let lineage: { readonly replaces?: SessionId; readonly forkedFrom?: SessionId; readonly agentType?: string } = {}
  const registerSession = async (client: RpcClient) => {
    if (session === '') return
    const id = session
    const pid = await processId()
    const isHeadless = !(await claude.session.isInteractive())
    const { forkedFrom } = startedMetadata((await claude.settings.read())['env'], isHeadless)
    const forked = lineage.replaces === undefined && lineage.forkedFrom === undefined && forkedFrom !== undefined && forkedFrom !== id ? { forkedFrom } : {}
    await client.request(sessionActs.register, { session: id, project: project(), cwd: await claude.session.cwd(), acceptsMail: true, asksMail: true, tellsTook: true, tellsHeld: true, ...lineage, ...forked, ...(isHeadless ? { isHeadless } : {}), ...(pid === undefined ? {} : { pid }) } satisfies RegisteredSession)
    readRepository(await claude.session.cwd())
  }

  let serveChanges: Registered | undefined
  let isUnreached = false
  let unreached: () => void = () => undefined
  let storeChanged: (part: StorePart | undefined) => void = () => undefined
  const local: { readonly client: RpcClient } = {
    client: connectRpc({
      call: call(`unix:${serveSocketPath(store)}`),
      pollWaitMs: longestPollMs,
      handle,
      beacons: [sessionActs.status, sessionActs.end],
      onPosted: ({ waitedMs }) => void (posts.waitedMs = Math.max(posts.waitedMs, waitedMs)),
      onConnect: async (client) => {
        isUnreached = false
        if (initialize !== undefined) client.notify(sessionActs.initialize, initialize)
        await registerSession(client)
        tellStatus()
        await served.replay()
        await held.replay(client)
        storeChanged(undefined)
        await readEndedTasks()
      },
      onError: (error) => {
        if (!isUnreached) claude.ui.warn('serve:connect', `cmod: this session waits for cmod serve: ${messageOf(error)}`)
        isUnreached = true
        unreached()
      },
      clock: claude.clock,
      keepsConnecting,
      ...(random === undefined ? {} : { random }),
    }),
  }
  let isFollowingServe = false
  const followServe = () => {
    if (isFollowingServe) return
    isFollowingServe = true
    held.followProviders(local.client)
    held.listen(local.client, listeningOf(storeInterface, 'on', 'Change', [], undefined), (told: StoreChange) => storeChanged(told.part))
  }
  if (keepsConnecting) followServe()
  const listened: typeof held = {
    ...held,
    listen: (...args) => {
      followServe()
      return held.listen(...args)
    },
  }

  const waiting: (() => void)[] = []
  let wake: () => void = () => undefined
  const runWaiting = async () => {
    for (;;) {
      while (waiting.length > 0) waiting.shift()?.()
      await new Promise<void>((resolve) => (wake = resolve))
    }
  }
  void runWaiting()
  const outsideThisCall = <Answer>(ask: () => Promise<Answer>) =>
    new Promise<Answer>((resolve, reject) => {
      waiting.push(() => void ask().then(resolve, reject))
      wake()
    })

  const served = serveProviders({
    serve: local.client,
    listeners: listened,
    ...(provider === undefined ? {} : { provider }),
    tell,
    listened: (mod, event) => outsideThisCall(() => askMod(mod, interfaceMethods.listened, event)),
    sessionCode,
    session: () => (session === noSession ? undefined : session),
    device: async () => {
      const { id, name } = await claude.device.read().catch((error: unknown) => {
        if (error instanceof MissingMachineId) return { id: noDevice, name: '' }
        throw error
      })
      return { id, name }
    },
    after: (ms, run) => claude.clock.after(ms, run),
    report: (error) => report('providers', 'A provider listener failed', error),
    changed: () => void saveListeners().catch((error: unknown) => report('listeners', 'Could not keep the provider listeners of this session', error)),
  })

  const otherProviders = async (): Promise<OtherProvider[]> => (await local.client.request<ProviderIdentity[]>(providerActs.providers, { interface: sessionsInterface })).map((identity) => ({ identity, peer: providerPeer(local.client, identity) }))

  async function* serveFirst(): AsyncGenerator<SessionsProvider> {
    yield { peer: local.client }
    yield* await otherProviders()
  }

  const isNotHeld = (error: unknown): error is RpcError => error instanceof RpcError && error.code === rpcCodes.notHeld
  const isUnknownMethod = (error: unknown): error is RpcError => error instanceof RpcError && error.code === rpcCodes.methodNotFound
  const isCmodServe = ({ identity }: SessionsProvider) => identity === undefined || identity.mod === cmodPluginName

  const sessionsAsk = (client: Pick<RpcClient, 'request'>) => (method: string, args: readonly unknown[]) => client.request(`${sessionsInterface}.${method}`, args)

  const firstHolding = async <Item extends SessionsProvider, Value>(items: Iterable<Item> | AsyncIterable<Item>, ask: (item: Item) => Promise<Value>): Promise<Value> => {
    let last = new RpcError(rpcCodes.notHeld, 'No sessions provider answers.')
    let lacked: RpcError | undefined
    for await (const item of items) {
      try {
        return await ask(item)
      } catch (error) {
        if (isNotHeld(error)) last = error
        else if (!isUnknownMethod(error)) throw error
        else if (isCmodServe(item)) lacked ??= error
      }
    }
    throw lacked ?? last
  }

  const read = async <Value>(id: string, part: string, options: Request = {}): Promise<Value> =>
    firstHolding(serveFirst(), ({ peer }) => peer.request<Value>(`${sessionsInterface}.read`, [id, part, { project: project(), ...options }])).catch((error: unknown) => {
      throw isNotHeld(error) ? new Error(`no session ${id} on any of your devices.`) : error
    })

  const timeoutOf = (request: Request) => (typeof request['timeoutMs'] === 'number' ? request['timeoutMs'] : undefined)

  const listDevice = async (device: string, scope: Request): Promise<SessionData[]> => {
    const holders = [{ peer: local.client }, ...(await otherProviders()).filter(({ identity }) => identity.mod === cmodPluginName && (identity.device?.id === device || identity.device?.name === device))]
    return firstHolding(holders, ({ peer }) => peer.request<SessionData[]>(`${sessionsInterface}.sessions`, [scope])).catch((error: unknown) => {
      throw isNotHeld(error) ? new Error(`cmod serve reaches no device ${device}. cmod sessions list lists each session's device.`) : error
    })
  }

  const againOnReconnect = <Value>(ask: () => Promise<Value>): Promise<Value> =>
    ask().catch(async (error: unknown) => {
      if (!isConnectionGone(error)) throw error
      return ask()
    })

  const providedAgain = ({ mod, program, session, device }: ProviderIdentity) => () => beforeDeadline(claude.clock, callDeadline, providerActs.provider, (signal) => local.client.request(providerActs.provider, { interface: sessionsInterface, mod, program: program ?? mod, ...(session === undefined ? {} : { session }), ...(device === undefined ? {} : { device }) }, signal))

  type Skipped = { readonly device: string; readonly reason: 'timeout' }

  const late = Symbol('late')

  const deviceOf = ({ device, mod }: ProviderIdentity) => device?.name ?? device?.id ?? mod

  const within = <Value>(timeoutMs: number | undefined, ask: Promise<Value>): Promise<Value | typeof late> => {
    return new Promise((resolve, reject) => {
      const timer = claude.clock.after(timeoutMs ?? deviceWaitMs, () => resolve(late))
      ask.then(
        (value) => (timer.cancel(), resolve(value)),
        (error: unknown) => (timer.cancel(), reject(error)),
      )
    })
  }

  const askOthers = async <Item>(timeoutMs: number | undefined, others: readonly OtherProvider[], ask: (peer: Pick<RpcClient, 'request'>) => Promise<readonly Item[]>, failed: (error: unknown) => void) => {
    const skipped: Skipped[] = []
    const items = await Promise.all(
      others.map(async ({ identity, peer }) => {
        const asked = within(timeoutMs, ask(peer)).catch(async (error: unknown) => {
          if (!isConnectionGone(error) || local.client.isConnected) throw error
          await providedAgain(identity)()
          return within(timeoutMs, ask(peer))
        })
        const answered = await asked.catch((error: unknown) => {
          if (error instanceof RpcError && error.code === rpcCodes.unreached) return late
          failed(error)
          return []
        })
        if (answered !== late) return answered
        skipped.push({ device: deviceOf(identity), reason: 'timeout' })
        return []
      }),
    )
    return { items, skipped }
  }

  const listAll = async (scope: Request, timeoutMs?: number): Promise<{ readonly sessions: SessionData[]; readonly skipped: readonly Skipped[] }> => {
    if (typeof scope['device'] === 'string') return { sessions: await listDevice(scope['device'], scope), skipped: [] }
    const listedBy = (peer: Pick<RpcClient, 'request'>) => peer.request<SessionData[]>(`${sessionsInterface}.sessions`, [scope])
    const others = await againOnReconnect(otherProviders)
    const [here, there] = await Promise.all([againOnReconnect(() => listedBy(local.client)), askOthers(timeoutMs, others, listedBy, (error) => report('store', 'Lists no sessions of another sessions provider', error))])
    const seen = new Set<string>()
    return { sessions: [here, ...there.items].flat().filter((each) => !seen.has(each.id) && Boolean(seen.add(each.id))), skipped: there.skipped }
  }

  const actOn = async (target: string, action: Act, input: unknown, context: Request) => firstHolding(serveFirst(), ({ peer }) => peer.request(`${sessionsInterface}.${action}`, [target, input, { project: project(), ...context }]))

  let color: SessionColor = { session: noSession }
  let onColor: (told: SessionColor) => void = () => undefined

  const recolor = (id: SessionId, picked: string | undefined) => {
    if (session !== id) return
    color = { session: id, ...(picked === undefined ? {} : { color: picked }) }
    onColor(color)
  }

  const readColor = (id: SessionId) =>
    void listAll({ project: project(), everyProject: true, running: true })
      .then(({ sessions: running }) => recolor(id, running.find((each) => each.id === id)?.color))
      .catch((error: unknown) => report('color', `Could not read the color of session ${id}`, error))

  router.add('command.run', async (e, next) => {
    const answer = await next(e)
    if (e.command !== 'color' || session === '') return answer
    if (e.args.trim() === '') readColor(session)
    else recolor(session, pickedColor(e.args))
    return answer
  })

  const isUnderHere = (task: string, ancestor: string) => {
    for (let at: string | undefined = task, steps = 0; at !== undefined && steps < 64; at = conversation.state.tasks[at]?.parent, steps += 1) if (at === ancestor) return true
    return false
  }

  let lastTurn: TurnData | undefined
  const closings = new Map<string, TurnData>()
  let onTurnClosed: (turn: TurnData) => void = () => undefined
  const dispatch = (changes: readonly SessionChange[]) => {
    if (session !== '' && changes.some((change) => change.type === SubagentStart || change.type === SubagentEnd)) {
      local.client.notify(sessionActs.changed, { session, part: 'tasks' })
      tellStatus()
    }
    for (const change of changes) {
      if ((change.type === TurnStart || change.type === TurnEnd) && change.turn.prompt.task === undefined) lastTurn = change.turn
      if (change.type === Message && !liveIds.has(change.message.id)) {
        live.push(change.message)
        liveIds.add(change.message.id)
        if (live.length > keptMessages) liveIds.delete(live.shift()?.id ?? '')
      }
      for (const [mod, sessions] of heard) {
        const subscriptions = [...(sessions.get(session) ?? []), ...(sessions.get(everySession) ?? [])]
        if (!subscriptions.some(({ event, matcher }) => isHeardBy(event, matcher, change))) continue
        void whileInstalling(mod, () => claude.cmod.call({ to: mod, method: conversationMethods.changed, input: { session, change, isInProject: true } }), claude.clock.after, callDeadline.ms).then(
          () => clear(`changed:${mod}`),
          (error: unknown) => (isNotInstalled(mod, error) ? forgetMod(mod) : report(`changed:${mod}`, `Could not tell ${mod} about session ${session}`, error)),
        )
      }
    }
  }

  const post = async (to: string, relay: unknown) => {
    const sent = await claude.session.send({ to: { sessionId: to }, text: `<cmod-relay>${JSON.stringify(relay)}</cmod-relay>` })
    if (sent.isDelivered !== true) throw ended(to)
  }

  const onListenerFiles = <Value>(work: () => Promise<Value>) => {
    const next = listenerFiles.then(work)
    listenerFiles = next.catch((error: unknown) => claude.ui.warn('listeners:files', `cmod: reading or writing the mods' listeners failed: ${messageOf(error)}`))
    return next
  }

  const keptOf = (): Kept => ({
    subscribed: Object.fromEntries([...subscribed].map(([caller, lists]) => [caller, Object.fromEntries(lists)])),
    watched: [...watched.values()].reduce<Record<string, Record<string, readonly Listened[]>>>((all, watch) => ({ ...all, [watch.mod]: { ...all[watch.mod], [watch.target]: watch.list } }), {}),
    provided: served.listened(),
  })

  const saveListeners = (isEnding = false) => {
    const at = session
    if (at === '') return Promise.resolve()
    return onListenerFiles(() => claude.fs.write(`${listeners}/${at}.json`, JSON.stringify(isEnding ? noneKept : keptOf())))
  }

  const restoreListeners = () => {
    const at = session
    return onListenerFiles(async () => {
      const read = JSON.parse(await claude.fs.read(`${listeners}/${at}.json`).catch(ifMissing('{}'))) as Partial<Kept>
      for (const [caller, lists] of Object.entries(read.subscribed ?? {})) if (!subscribed.has(caller)) for (const [id, list] of Object.entries(lists)) hear(caller, id, list)
      for (const [caller, targets] of Object.entries(read.watched ?? {})) for (const [target, list] of Object.entries(targets)) if (!watched.has(`${caller}\n${target}`)) watch(caller, target, list)
      const listening = served.listened()
      for (const { caller, listen } of read.provided ?? []) if (!listening.some((each) => each.caller === caller && each.listen.id === listen.id)) void served.restore(caller, listen)?.catch((error: unknown) => report('listeners', `Could not listen again for ${caller} on ${listen.interface}`, error))
    })
  }

  const hear = (caller: string, id: string, list: readonly Listened[]) => {
    const sessions = heard.get(caller) ?? new Map<string, readonly Heard[]>()
    sessions.set(id, list.map(({ event, matcher }) => ({ event, matcher: matcher === undefined ? undefined : receivedMatcher(matcher) })))
    heard.set(caller, sessions)
    const lists = subscribed.get(caller) ?? new Map<string, readonly Listened[]>()
    lists.set(id, list)
    subscribed.set(caller, lists)
  }

  const watch = (caller: string, target: string, list: readonly Listened[]) => {
    const key = `${caller}\n${target}`
    if (list.length === 0) watched.delete(key)
    else watched.set(key, { mod: caller, target, list })
  }

  const forgetMod = (mod: string) => {
    const wasProvided = served.listened().some((each) => each.caller === mod)
    served.forget(mod)
    const wasHeard = heard.delete(mod) || wasProvided
    subscribed.delete(mod)
    clear(`changed:${mod}`)
    const wasWatching = [...watched.keys()].filter((key) => key.startsWith(`${mod}\n`))
    for (const key of wasWatching) watched.delete(key)
    if (wasHeard || wasWatching.length > 0) void saveListeners().catch((error: unknown) => report('listeners', `Kept the listeners of ${mod}, which left this session`, error))
  }

  const changeGoal = (task: SubagentId | undefined, text: string) => dispatch(task === undefined ? conversation.changeGoal(text) : [{ type: GoalChange, goal: { text, task } }])

  const place = (): Place => {
    const { agentType, context, contextOpenedAt, turn, tasks, taskTurns, openCalls } = conversation.state
    return { session, agentType, context, contextOpenedAt, ...(turn === undefined ? {} : { turn }), tasks, taskTurns, ...(openCalls === undefined ? {} : { openCalls }) }
  }

  type Decider = { readonly mod: string; readonly list: readonly Listened[] }

  const deciders = (event: string): Decider[] => {
    const own = [...watched.values()].filter((each) => (each.target === session || each.target === everySession) && each.list.some((listened) => listened.event === event))
    return [...new Set(own.map((each) => each.mod))].map((mod) => ({ mod, list: own.filter((each) => each.mod === mod).flatMap((each) => each.list) }))
  }

  const fits = ({ list }: Decider, event: BeforeEvent, change: SessionChange) =>
    list.some((listened) => listened.event === event && (listened.matcher === undefined || matches(payloadOf(change), receivedMatcher(listened.matcher))))

  const waitsFor = (list: readonly Listened[], event: BeforeEvent) => Math.max(...list.filter((listened) => listened.event === event).map(({ timeoutMs = listenerMs }) => timeoutMs)) + callDeadline.ms

  const askHere = async ({ mod, list }: Decider, event: BeforeEvent, change: SessionChange, cancel: AbortSignal | undefined, process: SessionData['process']) => {
    const input = { session, event, change, isInProject: true, ...(process === undefined ? {} : { process }) }
    const asked = recordAsk(`before:${event} ${mod}`, () => performance.now(), () => replies.ask(mod, conversationMethods.before, waitsFor(list, event), cancel, (replyTo) => claude.cmod.call({ to: mod, method: conversationMethods.before, input: { ...input, replyTo } })))
    return asked.catch((error: unknown) => {
      if (!isNotInstalled(mod, error)) throw error
      forgetMod(mod)
      return undefined
    })
  }

  const refuses = (decider: Decider, event: BeforeEvent, change: SessionChange | undefined) => {
    if (!beforeAnswerKeys[event].includes('refuse')) return false
    return decider.list.some(({ event: heardEvent, matcher, scope, onFailure }) => onFailure === 'refuse' && (change === undefined ? heardEvent === event : isInScope(scope ?? {}, session, change, isUnderHere) && isHeardBy(heardEvent, matcher === undefined ? undefined : receivedMatcher(matcher), change)))
  }

  const wants = async (event: BeforeEvent) => {
    await listening
    return deciders(event).length > 0
  }

  const failedBefore = (event: BeforeEvent, change: (where: Place) => SessionChange | undefined, error: Error) => {
    if (!hasHeardListeners) return { refuse: `${cmodPluginName}: ${error.message}` }
    const changed = change(place())
    const refusing = deciders(event).find((decider) => refuses(decider, event, changed))
    return refusing === undefined ? undefined : { refuse: `${refusing.mod}: ${error.message}` }
  }

  const decide = (cancel?: AbortSignal, process?: SessionData['process'], timed?: (mod: string, ms: number) => void): Decide => {
    return (event, change) =>
      foldBefore(
        event,
        change,
        deciders(event).map((decider) => async (latest: SessionChange) => {
          if (cancel?.aborted === true || !fits(decider, event, latest)) return undefined
          const from = performance.now()
          try {
            return await askHere(decider, event, latest, cancel, process)
          } finally {
            timed?.(decider.mod, Math.round(performance.now() - from))
          }
        }),
        (error) => {
          if (cancel?.aborted !== true && !isInstalling(error)) report(`before:${event}`, `Passed the ${event} on without a mod's answer`, error)
        },
      )
  }

  const recordCompaction: RoutedHook<'session.compact'> = async (e, next) => {
    const compacted = await next(e)
    if (e.trigger !== 'precompute' && compacted.skip !== undefined) compaction.refused = compacted.skip
    return compacted
  }
  router.add('session.compact', recordCompaction, (e, _error, next) => recordCompaction(e, next))

  const offers = installBefore({
    claude,
    router,
    hooks: {
      place: async () => {
        await starting
        return place()
      },
      wants,
      fold: decide,
      failedBefore,
    },
  })

  const listenToServe = () => {
    serveChanges?.remove()
    serveChanges = listened.listen(local.client, listeningOf(sessionsInterface, 'on', 'Change', [session], { part: ['tasks', 'goal', 'metadata'] }), (change: SessionsChange) => {
      if (change.part === 'metadata') void retell(session).catch((error: unknown) => report('metadata', `Could not read the parent of session ${session}`, error))
      if (change.part === 'tasks') void readEndedTasks()
      if (change.part === 'goal') void rereadGoal()
    })
  }

  const start = (id: SessionId, source: string, agentType: string | undefined) => {
    if (id === session) return
    const previous = session
    session = id
    void mail.start(id)
    lineage = { ...(previous === '' ? {} : source === 'clear' ? { replaces: previous } : source === 'fork' ? { forkedFrom: previous } : {}), ...(agentType === undefined ? {} : { agentType }) }
    live = []
    liveIds.clear()
    waitingRows.clear()
    const runsAs = agentType === undefined ? {} : { agentType }
    conversation = createConversation({ ...emptyConversation(id), ...runsAs })
    contextPercent = undefined
    endedTurn = undefined
    failedWith = undefined
    turnMoved(false)
    const isNew = source === 'startup' || source === 'clear'
    isStateUnread = false
    const enteredAt = new Date().toISOString()
    if (!isNew) readColor(id)
    starting = isNew
      ? Promise.resolve(dispatch(conversation.startContext(new Date().toISOString())))
      : Promise.all([read<ConversationState | null>(id, 'state'), claude.settings.read()]).then(
          ([state, { env }]) => {
            if (session !== id || state === null) return
            const { forkedFrom } = startedMetadata(env, false)
            const isFork = source === 'fork' || (forkedFrom !== undefined && state.metadata?.forkedFrom !== forkedFrom)
            conversation = createConversation({ ...emptyConversation(id), ...(isFork ? historyOf(state) : state), ...runsAs })
          },
          (error: unknown) => {
            isStateUnread = true
            report('state', `Starts session ${id} without its earlier turns`, error)
          },
        )
    const restored = restoreListeners().catch((error: unknown) => report('listeners', "Could not read back the mods' listeners of this session", error))
    starting = Promise.all([starting, restored]).then(() => undefined)
    if (!isNew) void starting.then(() => {
      if (session === id && conversation.state.context > 1) claude.ui.invalidate('ui.render')
    })
    hasHeardListeners = false
    const registering = registerSession(local.client).then(
      () => {
        if (session !== id) return
        hasHeardListeners = true
        tellStatus()
      },
      (error: unknown) => claude.ui.warn('serve:register', `cmod: other sessions reach session ${id} once cmod serve answers: ${messageOf(error)}`),
    )
    listening = Promise.all([restored, registering]).then(() => undefined)
    listenToServe()
    void readEndedTasks()
    if (!isNew) void starting.then(() => endTasksOfEarlierProcess(id, enteredAt)).catch((error: unknown) => report('tasks', 'Could not end the background tasks of its earlier process', error))
    void starting.then(restoreDraft).catch((error: unknown) => report('draft', 'Could not put the draft back in the prompt box after a restart', error))
    describedAtStart = starting.then(() => describeStart(id, isNew || source === 'fork')).catch((error: unknown) => report('metadata', `Could not record who started session ${id} and its metadata`, error))
    if (heard.size === 0 && watched.size === 0 && served.listened().length === 0) return
    void Promise.all([previous === '' ? undefined : onListenerFiles(() => claude.fs.write(`${listeners}/${previous}.json`, JSON.stringify(noneKept))), saveListeners()]).catch((error: unknown) => report('follow', 'Kept telling the mods about the session from before', error))
  }

  let described: ToldMetadata | undefined
  let isStateUnread = false
  let describedAtStart: Promise<unknown> = Promise.resolve()
  let onMetadata: (told: ToldMetadata) => void = () => undefined
  const describedWaiters = new Set<(told: ToldMetadata | undefined) => void>()

  const heldMetadata = async (): Promise<SessionMetadata> => conversation.state.metadata ?? { harness: claudeCodeHarness, isHeadless: !(await claude.session.isInteractive()), metadata: {} }

  const records = new Map<SessionId, Promise<Pick<ToldMetadata, 'agent' | 'parent' | 'roles' | 'roleSettings'>>>()

  const recordOfSession = (id: SessionId) => {
    const known = records.get(id)
    if (known !== undefined) return known
    const asked = findSession(sessionsAsk(local.client), id).then(
      (found) => ({ ...(found?.parent === undefined ? {} : { parent: found.parent }), ...(found?.agent === undefined ? {} : { agent: found.agent }), ...(found?.roles === undefined ? {} : { roles: found.roles }), ...(found?.roleSettings === undefined ? {} : { roleSettings: found.roleSettings }) }),
      (error: unknown) => (report('agent', `Could not read the agent of session ${id} from cmod serve`, error), {}),
    )
    records.set(id, asked)
    return asked
  }

  const tellMetadata = async (id: SessionId) => {
    const [metadata, record] = await Promise.all([heldMetadata(), recordOfSession(id)])
    if (session !== id) return
    described = { session: id, ...metadata, ...record }
    for (const waiter of describedWaiters) waiter(described)
    describedWaiters.clear()
    onMetadata(described)
    return described
  }

  const retell = async (id: SessionId) => {
    records.delete(id)
    await describedAtStart
    await tellMetadata(id)
  }

  let describing: Promise<unknown> = Promise.resolve()
  const describe = (change: (metadata: SessionMetadata) => SessionMetadata) => {
    const written = describing.then(async () => {
      const id = session
      if (isStateUnread) {
        const stored = await read<ConversationState | null>(id, 'state')
        if (stored?.metadata !== undefined) conversation.changeMetadata(stored.metadata)
        isStateUnread = false
      }
      const metadata = change(await heldMetadata())
      const appended = await claude.session.append({ message: { type: 'system', content: [{ type: 'text', text: sessionMetadataText(metadata) }] } })
      if ('deny' in appended && typeof appended.deny === 'string') throw new Error(`Claude Code refused the session's metadata row: ${appended.deny}`)
      conversation.changeMetadata(metadata)
      local.client.notify(sessionActs.changed, { session: id, part: 'metadata' })
      return (await tellMetadata(id)) ?? { session: id, ...metadata }
    })
    describing = Promise.allSettled([written])
    return written
  }

  const starter = async (pid: unknown) => (await local.client.request<SessionId | null>(sessionActs.starter, { pid })) ?? undefined

  const describeStart = async (id: SessionId, isNew: boolean) => {
    const [{ env }, isInteractive] = await Promise.all([claude.settings.read(), claude.session.isInteractive()])
    const started = startedMetadata(env, !isInteractive)
    const isUnwritten = !isStateUnread && conversation.state.metadata === undefined && Object.keys(started.metadata).length > 0
    if (isNew || isUnwritten || (started.forkedFrom !== undefined && (await heldMetadata()).forkedFrom !== started.forkedFrom)) {
      if (session === id) await describe(() => started)
      const color = startedColor(env)
      if (session === id && color !== undefined) await claude.command.run({ command: settingCommands.color, args: color })
    } else await recordFork(id).catch((error: unknown) => report('lineage', `Could not read which session ${id} was forked from`, error))
    await tellMetadata(id)
  }

  const recordFork = async (id: SessionId) => {
    if ((await heldMetadata()).forkedFrom !== undefined) return
    const forkedFrom = (await findSession(sessionsAsk(local.client), id))?.forkedFrom
    if (session === id && forkedFrom !== undefined) await describe((metadata) => ({ ...metadata, forkedFrom }))
  }

  const update = async (caller: string, input: unknown) => {
    const changes = updateOf(input)
    const { metadata, profile } = changes
    const served = { ...chosenOf(changes), ...(profile === undefined ? {} : { profile }) }
    if (Object.keys(served).length > 0) await actOn(session, 'update', served, { caller, as: sessionAccount(session) })
    if (metadata !== undefined) withMetadataEntry((await heldMetadata()).metadata, caller, metadata)
    for (const [setting, command] of Object.entries(settingCommands)) {
      const value = changes[setting as keyof typeof settingCommands]
      if (value === undefined) continue
      if (engineTurns.has('')) settingsAfterTurn.set(command, value)
      else await claude.command.run({ command, args: value })
    }
    if (changes.parent === null) await retell(session)
    if (metadata === undefined) return null
    return describe((held) => ({ ...held, metadata: withMetadataEntry(held.metadata, caller, metadata) }))
  }

  const openTasks = () => liveTasks().filter((task) => task.isBackground === true && task.closedAt === undefined)
  const openTask = (id: string) => openTasks().find((task) => task.id === id)

  const endTasksOfEarlierProcess = async (id: SessionId, enteredAt: string) => {
    const earlier = openTasks().filter((task) => task.openedAt < enteredAt)
    if (earlier.length === 0) return
    const running = new Set((await claude.agent.list()).map((agent) => agent.id))
    if (session !== id) return
    for (const task of earlier) if (!running.has(task.id)) dispatch(conversation.endSubagent({ ...task, status: 'killed' }, enteredAt))
  }

  const readEndedTasks = async () => {
    if (session === '') return
    await starting
    if (openTasks().length === 0) return
    const saved = await read<TaskData[]>(session, 'tasks').catch((error: unknown) => (report('tasks', 'Could not read whether its background tasks ended', error), []))
    for (const task of saved) if (task.closedAt !== undefined && openTask(task.id) !== undefined) dispatch(conversation.endSubagent(task, task.closedAt))
  }

  const rereadGoal = async () => {
    const { text } = await read<{ readonly text: string }>(session, 'goal')
    if (text !== conversation.state.goal) changeGoal(undefined, text)
  }

  const take = async (row: Row, task: SubagentId | undefined) => {
    await starting
    if (task !== undefined && conversation.state.tasks[task] === undefined) {
      const waiting = waitingRows.get(task) ?? []
      waiting.push(row)
      waitingRows.set(task, waiting)
      if (waiting.length < bufferedTaskRows) return
      waitingRows.delete(task)
      dispatch(conversation.startSubagent({ id: task, title: '', agentType: 'general-purpose', openedBy: '', openedAt: row.at }))
      for (const each of waiting) dispatch(conversation.add(each, task))
      return
    }
    endJobOf(row)
    dispatch(conversation.add(row, task))
    if (task !== undefined || row.type !== 'system' || row.name !== 'turn_duration' || lastTurn === undefined) return
    closings.set(row.id, lastTurn)
    if (closings.size > keptClosings) closings.delete(closings.keys().next().value as string)
    onTurnClosed(lastTurn)
  }

  router.add('classic.SessionStart', async (e, next) => {
    start(SessionId.parse(e.session_id), e.source, e.agent_type)
    await mail.start(session)
    return next(e)
  })
  void (async () => {
    const id = await claude.session.id()
    if (id === '') return
    const info = await claude.session.info()
    const isRunning = await claude.fs.exists(info.transcriptPath)
    if (session === '' && isRunning) start(SessionId.parse(id), 'resume', info.agentType)
  })().catch((error: unknown) => claude.ui.warn('serve:register', `cmod: other sessions reach this one after its next prompt: ${messageOf(error)}`))
  router.add('classic.SessionEnd', async (e, next) => {
    if (subscribed.size > 0 || watched.size > 0 || served.listened().length > 0) await saveListeners(true).catch((error: unknown) => report('follow', 'Left its listeners registered', error))
    return next(e)
  })

  const recordAppend: RoutedHook<'session.append'> = async (e, next) => {
    const kept = await next(e)
    if (kept.deny !== undefined || session === '' || e.door === 'queue') return kept
    const cwd = e.message.type === 'assistant' ? await claude.session.cwd() : ''
    const row = rowOfAppend({ uuid: kept.uuid, door: e.door, origin: e.origin, message: kept.message }, new Date().toISOString(), cwd)
    if (e.door !== 'note' && e.agentId === undefined) void mail.appended(row).catch((error: unknown) => report('mail', 'Could not check which messages entered the conversation', error))
    void take(row, agentOf(e.agentId)).catch((error: unknown) => report('append', 'Missed a message', error))
    return kept
  }
  router.add('session.append', recordAppend, (e, _error, next) => recordAppend(e, next))

  router.add('session.measure', async (e, next) => {
    const measured = await next(e)
    if (session === '') return measured
    const usage = await usageOf(claude)
    dispatch([{ type: UsageChange, usage }])
    if (usage.contextWindow.percent !== contextPercent) {
      contextPercent = usage.contextWindow.percent
      tellStatus()
    }
    return measured
  })

  const recordSpawn: RoutedHook<'agent.spawn'> = async (e, next) => {
    const spawned = await next(e)
    if (spawned.deny !== undefined || spawned.agentId === undefined) return spawned
    const id = AgentId.parse(spawned.agentId)
    await starting
    const opened: TaskData = { id, title: e.description, ...ownerOfSpawn(e.subagentType, session), model: spawned.model, openedBy: e.tool_use_id, openedAt: new Date().toISOString(), ...(e.parentAgentId === undefined ? {} : { parent: AgentId.parse(e.parentAgentId) }) }
    dispatch(conversation.startSubagent(opened))
    const waiting = waitingRows.get(id) ?? []
    waitingRows.delete(id)
    for (const row of waiting) dispatch(conversation.add(row, id))
    return spawned
  }
  router.add('agent.spawn', recordSpawn, (e, _error, next) => recordSpawn(e, next))

  router.add('prompt.submit', async (e, next) => {
    if (e.origin.kind === 'peer' && session !== '' && !(await mail.arrive(e.text))) return { drop: 'cmod already gave this session the message.' }
    // Claude Code also prompts the session itself, such as at a command's end, and nobody asks for that turn.
    const sender = senderOf(e.origin, false).type
    if (sender === Person || sender === 'session') {
      askedTimes += 1
      tellStatus()
    }
    return whileEntering(() => next(e))
  })

  router.add('session.receive', async (e, next) => {
    const sent = relayOf(e)
    if (sent === undefined) return next(e)
    const relay = JSON.parse(sent) as unknown
    claude.clock.after(0, () => void (isRelay(relay) ? received(relay) : refuse(relay)).catch((error: unknown) => report('relay', 'Could not answer another session', error)))
    return { consumed: 'cmod relay' }
  })

  const unknownTo = async (what: string) => new Error(`Session ${await claude.session.id()} runs cmod ${coreVersion}, which has no ${what}.`)

  const refuse = async (relay: unknown) => {
    if (!isObject(relay) || typeof relay['id'] !== 'string' || typeof relay['from'] !== 'string') return
    await post(relay['from'], { kind: 'answer', id: relay['id'], deny: (await unknownTo(`"${String(relay['kind'])}" relay`)).message })
  }

  const received = async (relay: Relay) => {
    if (relay.kind === 'goal') {
      await starting
      changeGoal(relay.task, relay.text)
      return
    }
    if (relay.kind === 'taskEnd') {
      await starting
      dispatch(conversation.endSubagent(relay.task, relay.task.closedAt ?? new Date().toISOString()))
      return
    }
    try {
      if (!isAct(relay.action)) throw await unknownTo(`"${String(relay.action)}" action`)
      const value = await perform(relay.caller, relay.action, relay.input, relay.task)
      await post(relay.from, { kind: 'answer', id: relay.id, value: value ?? null })
    } catch (error) {
      await post(relay.from, { kind: 'answer', id: relay.id, deny: messageOf(error) })
    }
  }

  let endMessage: string | undefined
  let endWaitsSince: number | undefined
  const exitNow = async (): Promise<void> => {
    endsAfterTurn = hasTurnToRun()
    if (endsAfterTurn) return
    const now = await claude.clock.now()
    endWaitsSince ??= now
    const { isStopped, isTakingMail } = await local.client.request<{ readonly isStopped: boolean; readonly isTakingMail?: true }>(sessionActs.stop, { session, takesMail: true, waitedMs: now - endWaitsSince, ...(endMessage === undefined ? {} : { message: endMessage }) })
    if (isTakingMail === true) return exitNow()
    if (!isStopped) throw new Error(`cmod serve stopped no process of session ${session}, so it still runs.`)
  }
  const endSoon = () => claude.clock.after(0, () => void exitNow().catch((error: unknown) => report('end', `Could not end session ${session}`, error)))

  const hooksOf = async (input: unknown) => {
    const names = isObject(input) && Array.isArray(input['mods']) ? input['mods'].filter((name): name is string => typeof name === 'string') : []
    const asked = await Promise.all(
      names.map(async (name) => {
        try {
          return [name, await claude.cmod.call({ to: name, method: hookTimesMethod, input: null })] as const
        } catch (error) {
          return [name, isNotInstalled(name, error) || isInstalling(error) || isNoMethod(name, hookTimesMethod, error) ? null : new Error(messageOf(error))] as const
        }
      }),
    )
    return {
      cmod: hookTimes(),
      mods: Object.fromEntries(asked.filter(([, times]) => times !== null && !(times instanceof Error))),
      unanswered: Object.fromEntries(asked.flatMap(([name, times]) => (times instanceof Error ? [[name, times.message]] : []))),
    }
  }

  const perform = async (caller: string, action: Act, input: unknown, task: string | undefined, id?: number): Promise<unknown> => {
    await starting
    if (action === 'abort') return abortTurn(input, task)
    if (task !== undefined) {
      const done = await performInTask(caller, action, input, task)
      if (id !== undefined) await mail.mark([id])
      return done
    }
    if (action === 'usage') return usageOf(claude)
    if (action === 'hooks') return hooksOf(input)
    if (action === 'draft') return { isHeld: (await claude.prompt.read()).text.trim() !== '' }
    if (action === 'surfaces') return [...(await claude.session.surfaces())] satisfies Surface[]
    if (action === 'commands') return commandsOf(claude)
    if (action === 'update') return update(caller, input)
    if (action === 'end') {
      endMessage = isObject(input) && typeof input['message'] === 'string' ? input['message'] : undefined
      if (hasTurnToRun()) {
        endsAfterTurn = true
        return { ends: 'afterTurn' }
      }
      endSoon()
      return { ends: 'now' }
    }
    if (action === 'compact') {
      const { keep } = (isObject(input) ? input : {}) as { readonly keep?: string }
      compactsAfterTurn = typeof keep === 'string' && keep.trim() !== '' ? { keep } : {}
      if (!engineTurns.has('')) claude.clock.after(0, () => void compactNow())
      return null
    }
    if (action === 'rename') {
      if (typeof input !== 'string' || input.trim() === '') throw new Error('rename takes the new title as text.')
      if (engineTurns.has('')) settingsAfterTurn.set(renameCommand, input)
      else
        await claude.command.run({ command: renameCommand, args: input }).catch((error: unknown) => {
          if (!messageOf(error).endsWith(heldInput)) throw error
          settingsAfterTurn.set(renameCommand, input)
        })
      return null
    }
    if (action === 'reload' || action === 'restart') {
      if (engineTurns.has('')) {
        commandsAfterTurn.add(action)
        return { runs: 'afterTurn' }
      }
      isRestarting = action === 'restart'
      claude.clock.after(0, () => void runCommand(action).catch((error: unknown) => report('command', unrun(action), error)))
      return { runs: 'now' }
    }
    if (action === 'send') {
      if (isRestarting) throw new RpcError(rpcCodes.closed, `session ${session} restarts, so it takes no message until it runs again.`)
      const { type, text, as } = input as SessionSend
      if (as === Session) throw new Error(`session ${session} cannot send as itself to itself.`)
      if (type === Note) {
        const appended = await claude.session.append({ message: { type: 'user', content: [{ type: 'text', text: modNote(caller, text) }] } })
        if ('deny' in appended && typeof appended.deny === 'string') throw new Error(`Claude Code refused the note: ${appended.deny}`)
        if (id !== undefined) void mail.written([id], appended.uuid).catch((error: unknown) => report('mail', 'Could not check which messages entered the conversation', error))
        return null
      }
      const entering: SessionSend = { type, text, ...(as === Person ? { as } : {}) }
      const typed = as === Person ? await commandIn(text) : undefined
      if (typed !== undefined) {
        void whileEntering(() => claude.command.run(typed)).catch(undelivered)
        if (id !== undefined) await mail.mark([id])
      } else if (as === Person && endWork === undefined && !(engineTurns.has('') && hasAskedForEnd())) void promptWith(entering)
      else if (engineTurns.has('') || intoTurn.length > 0 || endWork !== undefined) intoTurn.push({ ...entering, ...(id === undefined ? {} : { mail: id }) })
      else void whileEntering(() => isReady.then(async () => modsStarted(await mailDeciders())).then(() => promptWith(entering), undelivered))
      return null
    }
    if (action === 'askMail' || action === 'askMails') {
      const heardAt = new Date().toISOString()
      const answerAsk = async ({ mail: asked, process, send }: { readonly mail: Mail; readonly process?: SessionData['process']; readonly send?: unknown }) => {
        if (send !== undefined && mail.answeredAgain(asked.id)) return { sent: true, times: mailTimes.get(asked.id) }
        const beforeMail: DeliveryTimes['beforeMail'][number][] = []
        const answer = await askMail(asked, process, (mod, ms) => beforeMail.push({ mod, ms }))
        const times = mailTimes.get(asked.id) ?? { heardAt, beforeMail, turnAt: new Date().toISOString() }
        mailTimes.set(asked.id, times)
        if (mailTimes.size > keptTimes) mailTimes.delete(mailTimes.keys().next().value!)
        if (send === undefined || (answer !== null && Object.keys(answer).length > 0)) return { ...answer, times }
        const { text, type } = send as SessionSend
        await whileEntering(() => mail.enter(asked.id, text, () => perform(caller, 'send', send, task, asked.id), { sentAt: asked.sentAt, type }))
        return { sent: true, times }
      }
      const answerOnce = (ask: Parameters<typeof answerAsk>[0]) => {
        const known = answeringMail.get(ask.mail.id)
        if (known !== undefined) return known
        const answering = answerAsk(ask).finally(() => answeringMail.delete(ask.mail.id))
        answeringMail.set(ask.mail.id, answering)
        return answering
      }
      if (action === 'askMail') return answerOnce(input as Parameters<typeof answerAsk>[0])
      const answers: unknown[] = []
      for (const ask of (input as { readonly asks: Parameters<typeof answerAsk>[0][] }).asks) answers.push(await answerOnce(ask))
      return answers
    }
    if (action === 'askHeld') return mail.answer((input as { readonly mails: Parameters<typeof mail.answer>[0] }).mails)
    if (action === 'askSend') return askSend((input as { readonly mail: Mail }).mail)
    if (action === 'tellMail') {
      dispatch([{ type: Mail, mail: (input as { readonly mail: Mail }).mail }])
      return null
    }
    if (action === 'startTask') return spawnTask(claude, input as TaskStartArgs)
    if (action === 'startBackgroundTask') return startBackground(taskStartArgsOf(input))
    if (action === 'forkSession') {
      const fork = input as TaskStartArgs & { readonly at?: string; readonly source: string }
      return startBackground(fork, SessionId.parse(fork.source), fork.at)
    }
    if (action === 'fork' || action === 'clone') {
      const fork = input as TaskStartArgs & { readonly at?: string }
      if (action === 'clone' || fork.isBackground === true) return startBackground(fork, session, fork.at)
      if (fork.at !== undefined) throw new Error('a fork through a message runs as a background session. Add isBackground: true.')
      return spawnTask(claude, fork, session)
    }
    if (action === 'callTool') {
      const { name, input: toolInput } = input as ToolCallArgs
      return resultOf(place(), { name, input: toolInput, cwd: await claude.session.cwd() }, await askHarness('callTool', { name }, toolInput).then((result) => ({ result: result as JsonValue }), (error: unknown) => {
        if (isNotHeld(error) || isConnectionGone(error)) throw error
        return { deny: messageOf(error) }
      }))
    }
    return actOn(session, action satisfies 'visit' | 'delete' | 'open' | 'release' | 'move', input, { caller, as: sessionAccount(session) })
  }

  const abortTurn = async (input: unknown, task: string | undefined) => {
    if (!engineTurns.has(task ?? '')) throw new Error(`no turn is running in ${task === undefined ? `session ${session}` : `task ${task}`}.`)
    const asked = isObject(input) ? input['turn'] : undefined
    const open = task === undefined ? conversation.state.turn : conversation.state.taskTurns[task]
    if (asked !== undefined && open?.prompt.id !== asked) throw new Error(`turn ${String(asked)} has ended, so there is nothing to stop.`)
    await askHarness('abort', ...(task === undefined ? [] : [{ task }]))
    return null
  }

  const performInTask = async (caller: string, action: Act, input: unknown, task: string): Promise<unknown> => {
    const running = conversation.state.tasks[task]
    if (action === 'usage') return read(session, 'usage', { task })
    if (action === 'surfaces') return running === undefined || running.closedAt !== undefined ? [] : [...(await claude.session.surfaces())]
    if (action !== 'send') throw new Error(`cmod: ${action} runs only on a session's own main loop.`)
    if (running === undefined || running.closedAt !== undefined) throw ended(task)
    const { type, text } = input as SessionSend
    const sent = await claude.session.send({ to: { agentId: task }, text: type === Note ? modNote(caller, text) : text })
    if (sent.isDelivered !== true) throw ended(task)
    return null
  }

  const startBackground = async (task: TaskStartArgs, forkedFrom?: SessionId, at?: string): Promise<TaskData> => {
    if (task.title.trim() === '') throw new Error('a task needs a title.')
    const fresh: Partial<TaskStartArgs> = task
    const asked = askedSubagent(task.title, fresh, forkedFrom)
    const answer = await beforeSubagent(asked)
    const owner = forkedFrom === undefined ? (answer?.owner ?? {}) : {}
    const settings: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries({ ...fresh, ...owner }).filter(([key]) => !forkKeys.has(key)))
    const folder = typeof settings['cwd'] === 'string' ? settings['cwd'] : undefined
    const here = await claude.session.cwd()
    const fork = forkedFrom === undefined ? undefined : { source: forkedFrom, ...(at === undefined ? {} : { at }) }
    const opened = (await sessionsAsk(local.client)('start', [{ as: sessionAccount(session), ...settings, title: answer?.title ?? task.title, prompt: answer?.prompt ?? task.prompt, ...(task.device === undefined ? { cwd: folder === undefined ? here : resolve(here, folder) } : folder === undefined ? {} : { cwd: folder }), parent: session, startedBy: session, ...(fork === undefined ? {} : { fork }) }])) as SessionData
    return startedSubagent(asked, opened)
  }

  const askedSubagent = (title: string, fresh: Partial<Pick<TaskData, 'agentType' | 'model'>>, forkedFrom: SessionId | undefined): TaskData => ({ id: unsavedTask, title, ...(forkedFrom === undefined ? {} : { forkedFrom }), ...(fresh.agentType === undefined ? {} : { agentType: fresh.agentType }), ...(fresh.model === undefined ? {} : { model: fresh.model }), openedBy: '', openedAt: new Date().toISOString(), isBackground: true })

  const beforeSubagent = async (asked: TaskData) => {
    const answer = (await wants(SubagentStart)) ? await decide()(SubagentStart, { type: SubagentStart, task: { ...asked, context: conversation.state.context } }) : undefined
    if (answer?.refuse !== undefined) throw new Error(`a beforeSubagentStart listener refused the subagent: ${answer.refuse}`)
    return answer
  }

  const askMail = async (mail: Mail, process: SessionData['process'], timed: (mod: string, ms: number) => void) => {
    const answer = (await wants(Mail)) ? await decide(undefined, process, timed)(Mail, { type: Mail, mail }) : undefined
    return answer === undefined ? null : picked(answer, ['text', 'type', 'session', 'refuse', 'discard'])
  }

  const askSend = async (mail: Mail) => {
    const answer = (await wants(Send)) ? await decide()(Send, { type: Send, mail }) : undefined
    return answer === undefined ? null : picked(answer, ['text', 'type', 'from', 'refuse'])
  }

  const startedSubagent = (asked: TaskData, opened: SessionData): TaskData => {
    const started: TaskData = { ...asked, id: SubagentId.parse(opened.id), title: opened.title, ...(opened.model === '' ? {} : { model: opened.model }), ...(opened.startedAt === '' ? {} : { openedAt: opened.startedAt }) }
    dispatch(conversation.startSubagent(started))
    return started
  }

  const startSession = async (request: Request): Promise<SessionData> => {
    const asking = { cwd: project(), ...request }
    if (request['parent'] !== session) return local.client.request<SessionData>(`${sessionsInterface}.start`, [asking])
    const fork = isObject(request['fork']) ? request['fork'] : undefined
    const { title, agentType, model } = request
    const forkedFrom = fork === undefined ? undefined : SessionId.parse(fork['source'])
    const asked = askedSubagent(typeof title === 'string' ? title : '', { ...(typeof agentType === 'string' ? { agentType } : {}), ...(typeof model === 'string' ? { model } : {}) }, forkedFrom)
    const answer = await beforeSubagent(asked)
    const owner = forkedFrom === undefined ? (answer?.owner ?? {}) : {}
    const opened = await local.client.request<SessionData>(`${sessionsInterface}.start`, [{ ...asking, ...owner, ...(answer?.title === undefined ? {} : { title: answer.title }), ...(answer?.prompt === undefined ? {} : { prompt: answer.prompt }) }])
    startedSubagent(asked, opened)
    return opened
  }

  const merged = <Item>(saved: readonly Item[], kept: readonly Item[], key: (item: Item) => string): Item[] => {
    const live = new Map(kept.map((item) => [key(item), item]))
    const savedKeys = new Set(saved.map(key))
    const leading: Item[] = []
    const following = new Map<string, Item[]>()
    let group = leading
    let firstShared: string | undefined
    for (const item of kept) {
      const id = key(item)
      if (!savedKeys.has(id)) {
        group.push(item)
        continue
      }
      firstShared ??= id
      group = []
      following.set(id, group)
    }
    const ordered = saved.flatMap((item) => {
      const id = key(item)
      const held = live.get(id)
      return held === undefined ? [item] : [...(id === firstShared ? leading : []), held, ...(following.get(id) ?? [])]
    })
    return firstShared === undefined ? [...ordered, ...leading] : ordered
  }

  const liveTurns = (task: unknown): TurnData[] => {
    const turn = typeof task === 'string' ? conversation.state.taskTurns[task] : conversation.state.turn
    return turn === undefined ? [] : [turn]
  }

  const openSubagents = (): string[] => Object.values(conversation.state.tasks).filter((task) => task.closedAt === undefined).map((task) => task.id)

  const liveTasks = (): TaskData[] =>
    Object.values(conversation.state.tasks).map((task) => ({
      id: task.id,
      title: task.title,
      ...(task.agentType === undefined ? {} : { agentType: task.agentType }),
      ...(task.model === undefined ? {} : { model: task.model }),
      openedBy: task.openedBy,
      openedAt: task.openedAt,
      ...(task.closedAt === undefined ? {} : { closedAt: task.closedAt }),
      ...(task.status === undefined ? {} : { status: task.status }),
      ...(task.parent === undefined ? {} : { parent: task.parent }),
      ...(task.forkedFrom === undefined ? {} : { forkedFrom: task.forkedFrom }),
      ...(task.isBackground === true ? { isBackground: true as const } : {}),
    }))

  const liveContext = (task: unknown): ContextData[] => {
    if (SubagentId.is(task)) {
      const running = conversation.state.tasks[task]
      return running === undefined ? [] : [{ number: running.context, openedAt: running.contextOpenedAt ?? running.openedAt, task, ...(running.closedAt === undefined ? {} : { closedAt: running.closedAt }) }]
    }
    const { context, contextOpenedAt } = conversation.state
    return context === 0 ? [] : [{ number: context, openedAt: contextOpenedAt }]
  }

  const lastOf = <Item>(items: readonly Item[], last: unknown): Item[] => (typeof last === 'number' ? items.slice(-last) : [...items])

  const isHeld = (kept: readonly unknown[], last: unknown) => typeof last === 'number' && kept.length >= last

  const fields = (request: Request, keys: readonly string[]) => Object.fromEntries(keys.flatMap((key) => (request[key] === undefined ? [] : [[key, request[key]]])))

  const asHeld = (found: SessionData): SessionData => {
    if (found.id !== session) return found
    if (described?.session !== session) return { ...found, isRunning: true }
    const { session: _session, ...metadata } = described
    return { ...found, ...metadata, isRunning: true }
  }

  const sessionNamed = async (id: string, asking?: string): Promise<SessionData> => {
    for await (const { peer } of serveFirst()) {
      const ask = sessionsAsk(peer)
      const found = await findSession((method, args) => ask(method, asking === undefined ? args : [...args, { asking }]), id)
      if (found !== undefined) return asHeld(found)
    }
    throw new Error(`no session ${id} on any of your devices.`)
  }

  const methods: Readonly<Record<string, (request: Request, caller: string | undefined) => Promise<unknown>>> = {
    async [conversationMethods.sessions](request) {
      const asked = fields(request, ['since', 'everyProject', 'running', 'metadata', 'device', 'parent', 'project'])
      const isEveryProject = asked['everyProject'] === undefined && asked['running'] === true && asked['project'] === undefined
      const { sessions: found, skipped } = await listAll({ project: project(), ...asked, ...(isEveryProject ? { everyProject: true } : {}) }, timeoutOf(request))
      const listed = found.map(asHeld)
      return request['isReported'] === true ? { sessions: listed, skipped } : listed
    },
    [conversationMethods.harnesses]: () => local.client.request<string[]>(`${sessionsInterface}.harnesses`, []),
    [conversationMethods.start]: (request) => startSession(request),
    [conversationMethods.starter]: (request) => starter(request['pid']),
    [conversationMethods.session]: (request, caller) => sessionNamed(String(request['session']), caller),
    async [conversationMethods.subscribeSession](request) {
      const id = String(request['session'])
      const subscribed = await firstHolding(serveFirst(), async ({ peer, identity }) => ({
        ...(await peer.request<SessionSubscribed>(`${sessionsInterface}.subscribe`, [id, ...(request['after'] === undefined ? [] : [request['after']])])),
        ...(identity === undefined ? {} : { provider: identity }),
      })).catch((error: unknown) => {
        throw isNotHeld(error) ? new Error(`no session ${id} on any of your devices.`) : error
      })
      return subscribed.snapshot === undefined ? subscribed : { ...subscribed, snapshot: asHeld(subscribed.snapshot) }
    },
    async [conversationMethods.search](request) {
      const record = fields(request, ['session', 'task', 'turn', 'context', 'isAgent'])
      const options = { project: project(), ...fields(request, ['since', 'everyProject', 'running', 'metadata', 'before', 'limit']), record }
      const searchedBy = (peer: Pick<RpcClient, 'request'>) => peer.request<Searched[]>(`${sessionsInterface}.search`, [String(request['text']), options])
      const [here, there] = await Promise.all([searchedBy(local.client), askOthers(timeoutOf(request), await otherProviders(), searchedBy, () => undefined)])
      const fused = fusedRanks([here, ...there.items])
      const found = typeof request['limit'] === 'number' ? fused.slice(0, request['limit']) : fused
      return request['isReported'] === true ? { messages: found, skipped: there.skipped } : found
    },
    async [conversationMethods.messages](request) {
      const id = String(request['session'])
      const options = fields(request, ['turn', 'task', 'after', 'limit', 'last', 'around', 'surrounding', 'reader'])
      const saved = async (asked: Request) => {
        if (['limit', 'last', 'around'].some((key) => asked[key] !== undefined)) return read<Message[]>(id, 'messages', asked)
        const messages: Message[] = []
        for await (const page of messagePages((paged) => read<Message[]>(id, 'messages', paged), asked)) messages.push(...page)
        return messages
      }
      if (id !== session || request['around'] !== undefined || request['limit'] !== undefined) return saved(options)
      await starting
      const fits = (message: Message) => (request['turn'] === undefined || message.turn === request['turn']) && message.task === request['task']
      const named = typeof request['after'] === 'string' ? request['after'] : undefined
      const at = named === undefined ? -1 : live.findIndex((message) => message.id === named)
      const sinceNamed = live.slice(at + 1).filter(fits)
      if (at >= 0 || (named === undefined && isHeld(sinceNamed, request['last']))) return lastOf(sinceNamed, request['last'])
      const older = await saved(options)
      const kept = live.filter(fits)
      const key = (message: Message) => message.id
      const oldest = kept[0]
      if (named === undefined || oldest === undefined) return lastOf(merged(older, kept, key), request['last'])
      const liveAfterNamed = async () => {
        const olderKeys = new Set(older.map(key))
        const shared = kept.findIndex((message) => olderKeys.has(message.id))
        if (shared >= 0) return kept.slice(shared)
        const sinceOldest = await saved({ ...fields(request, ['turn', 'task', 'reader']), after: oldest.id })
        const found = sinceOldest.findIndex((message) => message.id === named)
        if (found < 0) return kept
        const before = new Set([oldest, ...sinceOldest.slice(0, found)].map(key))
        return kept.slice(kept.findLastIndex((message) => before.has(message.id)) + 1)
      }
      return lastOf(merged(older, await liveAfterNamed(), key), request['last'])
    },
    async [conversationMethods.turns](request) {
      const id = String(request['session'])
      const saved = () => read<TurnData[]>(id, 'turns', fields(request, ['task', 'context', 'last', 'reader']))
      if (id !== session) return saved()
      await starting
      const kept = liveTurns(request['task']).filter((turn) => request['context'] === undefined || turn.context === request['context'])
      if (isHeld(kept, request['last'])) return lastOf(kept, request['last'])
      return lastOf(merged(await saved(), kept, (turn) => turn.prompt.id), request['last'])
    },
    async [conversationMethods.contexts](request) {
      const id = String(request['session'])
      const saved = await read<ContextData[]>(id, 'contexts', fields(request, ['task'])).catch((error: unknown) => {
        if (id === session && typeof request['task'] === 'string') return []
        throw error
      })
      if (id !== session) return saved
      await starting
      return merged(saved, liveContext(request['task']), (context) => String(context.number))
    },
    async [conversationMethods.tasks](request) {
      const id = String(request['session'])
      return read<TaskData[]>(id, 'tasks', request['all'] === true ? { all: true } : fields(request, ['task']))
    },
    async [conversationMethods.goal](request) {
      const id = String(request['session'])
      const task = typeof request['task'] === 'string' ? request['task'] : undefined
      if (id === session && task === undefined) {
        await starting
        const text = conversation.state.goal
        if (text !== undefined) return { text }
      }
      return read(id, 'goal', task === undefined ? {} : { task })
    },
    async [conversationMethods.mail](request) {
      return read(String(request['session']), 'mail', fields(request, ['last', 'id']))
    },
    async [conversationMethods.updateGoal](request) {
      const id = String(request['session'])
      const task = SubagentId.is(request['task']) ? request['task'] : undefined
      const text = String(request['text'])
      await claude.fs.write(`${goals}/${task ?? id}.txt`, text)
      await starting
      if (id === session) changeGoal(task, text)
      else local.client.notify(sessionActs.changed, { session: id, part: 'goal' })
      return null
    },
    async [conversationMethods.subscribe](request, caller) {
      if (caller === undefined) throw new Error('cmod hears no caller for this subscription.')
      const id = String(request['session'])
      const list = Array.isArray(request['subscriptions']) ? (request['subscriptions'] as readonly Listened[]) : []
      hear(caller, id, list)
      await saveListeners()
      return null
    },
    async [conversationMethods.watchBefore](request, caller) {
      if (caller === undefined) throw new Error('cmod hears no caller for this before listener.')
      const target = String(request['session'])
      const list = Array.isArray(request['subscriptions']) ? (request['subscriptions'] as readonly Listened[]) : []
      watch(caller, target, list)
      if (decidesMail(list)) await keepDecider(caller)
      await saveListeners()
      return null
    },
    async [conversationMethods.reply](request, caller) {
      replies.take(caller, request)
      return null
    },
    async [conversationMethods.hold](request, caller) {
      const id = `${caller ?? ''}:${String(request['id'])}`
      if (request['isHeld'] === true) heldJobs.set(id, { id, type: 'mod', status: 'running', description: `${caller ?? 'A mod'} holds the session awake` })
      else heldJobs.delete(id)
      tellStatus()
      return null
    },
    async [conversationMethods.invalidateOffers](request) {
      offers.invalidateOffers(openSubagents(), request['breakPromptCache'] === true)
      return null
    },
    async [conversationMethods.act](request, caller) {
      if (caller === undefined) throw new Error('cmod hears no caller for this action.')
      const target = String(request['session'])
      const action = String(request['action'])
      const task = typeof request['task'] === 'string' ? request['task'] : undefined
      if (action === replacedLabel) throw new Error(`${caller}: cmod 10.0.0 replaced labels with metadata. Call session.update({ metadata }) instead.`)
      if (!isAct(action)) throw new Error(`cmod takes no action named ${action}.`)
      if (target === (await claude.session.id())) return perform(caller, action, request['input'], task)
      const input = action === 'send' && task === undefined ? await fromHere(request['input']) : request['input']
      return actOn(target, action, signedSend(input, request['as']), { caller, ...(task === undefined ? {} : { task }), ...(request['as'] === undefined ? {} : { as: request['as'] }) })
    },
  }

  const signedSend = (input: unknown, as: unknown): unknown => (isObject(input) && input['as'] === Person && isObject(as) && as['account'] === Person ? { ...input, as } : input)

  const fromHere = async (input: unknown): Promise<unknown> => {
    if (!isObject(input) || input['as'] !== Session || input['from'] !== undefined) return input
    const sender = await sessionNamed(session)
    return { ...input, from: { session, title: sender.title, ...(sender.agentType === undefined ? {} : { agentType: sender.agentType }) } }
  }

  return {
    onUnreached(listener) {
      unreached = listener
      if (isUnreached) listener()
    },
    onStoreChange(listener) {
      storeChanged = listener
    },
    reloadSession,
    onReload(asked) {
      reload = asked
    },
    holdMailUntil(started) {
      modsStarted = started
    },
    ready() {
      markReady()
    },
    tellStore(part) {
      void local.client.request(methodName(storeInterface, 'changed'), [part]).catch((error: unknown) => {
        if (!isConnectionGone(error) && !(error instanceof RpcError && error.code === rpcCodes.methodNotFound)) report('store', `Could not tell the other sessions that ${part} changed`, error)
      })
    },
    async close() {
      serveChanges?.remove()
      await local.client.close()
    },
    turnClosedBy: (rowId) => closings.get(rowId),
    onTurnClosed(listener) {
      onTurnClosed = listener
    },
    color: () => color,
    onColor(listener) {
      onColor = listener
    },
    metadata: () => described,
    // Every mod's start waits for this answer, so the limit covers the read from cmod serve too. Past it the session's own record answers, and cmod:sessionMetadata tells the rest once serve does.
    describedMetadata: () =>
      new Promise((resolve) => {
        const answer = (told: ToldMetadata | undefined) => {
          limit.cancel()
          describedWaiters.delete(answer)
          resolve(told)
        }
        const limit = claude.clock.after(describeWaitMs, () => answer(described?.session === session ? described : conversation.state.metadata === undefined ? undefined : { session, ...conversation.state.metadata }))
        void describedAtStart.then(() => (described?.session === session ? answer(described) : void describedWaiters.add(answer)))
      }),
    onMetadata(listener) {
      onMetadata = listener
    },
    moved() {
      void registerSession(local.client).catch((error: unknown) => report('register', 'Other sessions see this session in its old project until cmod serve answers', error))
    },
    serveUi(methods) {
      ui = methods
    },
    tellUi(event, payload) {
      if (session !== '') local.client.notify(sessionActs.uiEvent, { event, payload })
    },
    tellProviders(names) {
      for (const name of names) void served.providersChanged(name).catch((error: unknown) => report('providers', `Could not tell the mods that a provider of ${name} came or went`, error))
    },
    provide: (name, methods) => served.provide(name, methods),
    async answer(e) {
      const method = methods[e.method]
      const forProviders = method === undefined ? served.answer(e.method, e.input, e.caller) : undefined
      if (method === undefined && forProviders === undefined) return undefined
      try {
        return await recordAsk(`call ${e.method} ${e.caller ?? ''}`.trimEnd(), () => performance.now(), async () => ({ value: method === undefined ? await forProviders : await method(isObject(e.input) ? e.input : {}, e.caller) }))
      } catch (error) {
        return { deny: messageOf(error) }
      }
    },
  }
}

function picked(answer: Readonly<Record<string, unknown>>, keys: readonly string[]): Readonly<Record<string, unknown>> {
  return Object.fromEntries(keys.filter((key) => answer[key] !== undefined).map((key) => [key, answer[key]]))
}

function taskStartArgsOf(sent: unknown): TaskStartArgs {
  const { machine, ...task } = sent as TaskStartArgs & { readonly machine?: string }
  return machine === undefined || task.device !== undefined ? task : { ...task, device: machine }
}

const replacedLabel = 'label'

const forkKeys: ReadonlySet<string> = new Set(['fork', 'isBackground', 'at', 'source'])

const fusionK = 60

export type Searched = Message & { readonly isPartial?: boolean }

function fusedRanks(pages: readonly (readonly Searched[])[]): Message[] {
  const fused = new Map<string, { readonly message: Searched; score: number }>()
  for (const page of pages)
    page.forEach((message, rank) => {
      const key = `${message.session}\n${message.id}`
      const kept = fused.get(key) ?? { message, score: 0 }
      kept.score += 1 / (fusionK + rank + 1)
      fused.set(key, kept)
    })
  const stepOf = ({ near, isPartial }: Searched) => (isPartial === true ? 2 : near === undefined ? 0 : 1)
  return [...fused.values()].sort((first, second) => stepOf(first.message) - stepOf(second.message) || second.score - first.score || second.message.at.localeCompare(first.message.at)).map(({ message: { isPartial, ...message } }) => message as Message)
}
