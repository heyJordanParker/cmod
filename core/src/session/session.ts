import type { Agent, AgentDefinition, Folder } from '../agent.js'
import type { CommandInfo } from '../mod.js'
import type { Subscription } from '../utils/subscription.js'
import type { Matcher } from '../utils/matcher.js'
import type { Sender } from './context/turn/message/sender.js'
import type { Context, ContextEnd, ContextStart } from './context/context.js'
import type { Device } from './context/turn/device.js'
import type { AttachedFile } from './context/turn/message/attached-file.js'
import type { InstructionFile } from './context/turn/message/instruction-file.js'
import type { Message, MessageType } from './context/turn/message/message.js'
import type { Note } from './context/turn/message/note.js'
import type { Notice } from './context/turn/message/notice.js'
import type { Prompt } from './context/turn/message/prompt.js'
import type { Reply } from './context/turn/message/reply.js'
import type { Person } from './context/turn/message/sender.js'
import type { Skill } from './context/turn/message/skill.js'
import type { ToolCall } from './context/turn/message/tool-call.js'
import type { ToolResult } from './context/turn/message/tool-result.js'
import type { Turn, TurnEnd, TurnStart } from './context/turn/turn.js'
import type { ConversationState, SessionChange } from './conversation.js'
import type { Request } from '../telemetry.js'
import type { Subagent, SubagentEnd, SubagentStart } from './subagent.js'
import type { BoardThread, Role, RolePermissions } from '../mod.js'
import type { JsonValue, Metadata, SessionMetadata, SessionUpdate } from '../records.js'
import type { HarnessId, HarnessRef, MailId, NativeId, ProcessId, Sequence, SessionId, SubagentId } from '../ids.js'

export type { JsonValue, SessionUpdate } from '../records.js'

export const Session = 'session'

export const UsageChange = 'usageChange'

export const Mail = 'mail'

export const Send = 'send'

export const Offer = 'offer'

export type Offer = { readonly session: SessionId; readonly task?: SubagentId; readonly agentType?: string; readonly kind: 'tool' | 'skill' | 'agentType'; readonly name: string }

export type RecordEvent = typeof Message | MessageType | typeof ContextStart | typeof ContextEnd | typeof TurnStart | typeof TurnEnd | typeof SubagentStart | typeof SubagentEnd | typeof UsageChange | typeof Mail | typeof Send | typeof Offer

export type SessionPayload = {
  readonly message: Message
  readonly prompt: Prompt
  readonly note: Note
  readonly reply: Reply
  readonly toolCall: ToolCall
  readonly toolResult: ToolResult
  readonly skill: Skill
  readonly instructionFile: InstructionFile
  readonly attachedFile: AttachedFile
  readonly notice: Notice
  readonly contextStart: Context
  readonly contextEnd: Context
  readonly turnStart: Turn
  readonly turnEnd: Turn
  readonly taskStart: Subagent
  readonly taskEnd: Subagent
  readonly usageChange: Usage
  readonly mail: Mail
  readonly send: Mail
  readonly offer: Offer
}

export type Refusal = { readonly refuse: string }

export type BeforeAnswer = {
  readonly prompt: { readonly text?: string; readonly note?: string; readonly title?: string } | Refusal
  readonly note: { readonly text: string }
  readonly skill: { readonly text: string }
  readonly instructionFile: { readonly text: string } | Refusal
  readonly attachedFile: { readonly text: string } | Refusal
  readonly reply: { readonly text: string }
  readonly toolCall: { readonly input?: Readonly<Record<string, unknown>>; readonly note?: string } | { readonly result: unknown; readonly note?: string } | Refusal
  readonly toolResult: { readonly output?: unknown; readonly isError?: true; readonly note?: string }
  readonly notice: { readonly text: string }
  readonly taskStart: { readonly prompt?: string; readonly title?: string; readonly owner?: { readonly agentType?: string; readonly model?: string; readonly cwd?: string }; readonly isAsync?: boolean } | Refusal
  readonly turnEnd: { readonly note: string } | Refusal
  readonly contextEnd: { readonly summary: string } | Refusal
  readonly mail: { readonly text?: string; readonly type?: typeof Prompt | typeof Note; readonly session?: SessionId } | Refusal | { readonly discard: string }
  readonly send: { readonly text?: string; readonly type?: typeof Prompt | typeof Note; readonly from?: SessionId } | Refusal
  readonly offer: Refusal
}

export type BeforeEvent = keyof BeforeAnswer

export type Usage = {
  readonly model: string
  readonly contextWindow: { readonly tokenCount?: number; readonly size?: number; readonly percent?: number }
  readonly rateLimits?: readonly RateLimit[]
  readonly cost?: { readonly usd: number }
}

export type RateLimit = { readonly type: string; readonly percent: number; readonly resetsAt?: string }

export const surfaces = ['terminal', 'desktop', 'mobile', 'vscode', 'browser', 'herdr'] as const

export type Surface = (typeof surfaces)[number]

export const sessionEvents = {
  Message: 'message',
  Prompt: 'prompt',
  Note: 'note',
  Reply: 'reply',
  ToolCall: 'toolCall',
  ToolResult: 'toolResult',
  Skill: 'skill',
  InstructionFile: 'instructionFile',
  AttachedFile: 'attachedFile',
  Notice: 'notice',
  ContextStart: 'contextStart',
  ContextEnd: 'contextEnd',
  TurnStart: 'turnStart',
  TurnEnd: 'turnEnd',
  SubagentStart: 'taskStart',
  SubagentEnd: 'taskEnd',
  UsageChange: 'usageChange',
  Mail: 'mail',
  Send: 'send',
  Offer: 'offer',
} as const satisfies Readonly<Record<string, RecordEvent>>

export const beforeEvents = ['Prompt', 'Note', 'Skill', 'InstructionFile', 'AttachedFile', 'Reply', 'ToolCall', 'ToolResult', 'Notice', 'SubagentStart', 'TurnEnd', 'ContextEnd', 'Mail', 'Send', 'Offer'] as const satisfies readonly (keyof typeof sessionEvents)[]

export type EventName = keyof typeof sessionEvents

export type BeforeName = (typeof beforeEvents)[number]

export type PayloadOf<Name extends EventName> = SessionPayload[(typeof sessionEvents)[Name]]

export type AnswerOf<Name extends BeforeName> = (typeof sessionEvents)[Name] extends BeforeEvent ? BeforeAnswer[(typeof sessionEvents)[Name]] : never

export type ReadOptions = { readonly timeoutMs?: number }

export type AnswerOptions = ReadOptions & { readonly onFailure?: 'pass' | 'refuse' }

export type ListenerTime = { readonly deadline: number; readonly signal: AbortSignal }

export type Listener<Payload, Answer = void> = (payload: Payload, time: ListenerTime) => Answer | void | Promise<Answer | void>

export type OnMethod<Payload> = {
  (listener: Listener<Payload, unknown>, options?: ReadOptions): Subscription
  (matcher: Matcher<Payload>, listener: Listener<Payload, unknown>, options?: ReadOptions): Subscription
}

export type BeforeMethod<Payload, Answer> = {
  (listener: Listener<Payload, Answer>, options?: AnswerOptions): Subscription
  (matcher: Matcher<Payload>, listener: Listener<Payload, Answer>, options?: AnswerOptions): Subscription
}

export type OnMethods = { readonly [Name in Exclude<EventName, 'Offer' | 'Send'> as `on${Name}`]: OnMethod<PayloadOf<Name>> }

export type BeforeMethods = { readonly [Name in BeforeName as `before${Name}`]: BeforeMethod<PayloadOf<Name>, AnswerOf<Name>> }

export type RecordPart = OnMethods &
  BeforeMethods & {
    search(text: string, matcher?: Matcher<Message>): AsyncIterable<Message>
  }

export type SessionSend = {
  readonly type: typeof Prompt | typeof Note
  readonly text: string
  readonly as?: typeof Person | typeof Session
  readonly task?: string
  readonly id?: string
}

export type MailContext = { readonly tasks: readonly string[] }

export type MailState = 'queued' | 'sent' | 'starting' | 'held' | 'taken' | 'withdrawn' | 'failed'

export type DeliveryTimes = { readonly heardAt: string; readonly beforeMail: readonly { readonly mod: string; readonly ms: number }[]; readonly turnAt: string }

export type Mail = Partial<DeliveryTimes> & {
  readonly id: MailId
  readonly session: SessionId
  readonly to: SessionId
  readonly from?: SessionId
  readonly sender?: SessionId
  readonly fromTitle?: string
  readonly fromAgent?: string
  readonly caller?: string
  readonly type: typeof Prompt | typeof Note
  readonly text: string
  readonly replyTo?: MailId
  readonly via: readonly SessionId[]
  readonly asUser: boolean
  readonly post?: string
  readonly context: MailContext
  readonly sentAt: string
  readonly askedAt?: string
  readonly state?: MailState
  readonly stateAt?: string
  readonly handedAt?: string
  readonly handedTo?: number
  readonly tries?: number
  readonly nextAt?: string
  readonly alarmedAt?: string
  readonly key?: string
  readonly byPerson?: true
  readonly history?: string
  readonly deliveredAt?: string
  readonly failure?: string
  readonly discarded?: string
  readonly task?: SessionId
}

export type SessionExport = { readonly session: SessionId; readonly path: string; readonly at: string; readonly cursor: string }

export type ExportOptions = { readonly to: string; readonly after?: SessionExport; readonly isAll?: boolean }

export type SendReceipt = { readonly id?: MailId; readonly state: 'queued' | 'delivered'; readonly isConnected?: boolean }

export type ProcessStatus = 'starting' | 'ready' | 'running' | 'waiting' | 'stopped' | 'error'

export type ProcessRunner = { readonly kind: 'terminal'; readonly terminal: string } | { readonly kind: 'detached' }

export type Job = {
  readonly id: string
  readonly type: string
  readonly status: string
  readonly description: string
  readonly command?: string
  readonly agentType?: string
  readonly server?: string
  readonly tool?: string
  readonly name?: string
  readonly startedAt?: string
}

export type SessionProcess = {
  readonly id: ProcessId
  readonly pid: number
  readonly startedAt: string
  readonly status: ProcessStatus
  readonly statusSince?: string
  readonly jobs: readonly Job[]
  readonly hasBackgroundWork: boolean
  readonly runner: ProcessRunner
  readonly isOwned: boolean
}

export type EndReason = 'quit' | 'end' | 'release' | 'idle' | 'lost' | 'shutdown'

export type SessionEnd = { readonly reason: EndReason; readonly at: string; readonly by?: string; readonly message?: string; readonly exitCode: number | null; readonly signal: string | null }

export type SessionEndRequest = { readonly message?: string }

export type WaitCondition = ProcessStatus | 'ended'

export const waitConditions: readonly WaitCondition[] = ['starting', 'ready', 'running', 'waiting', 'stopped', 'error', 'ended']

export type WaitOptions = { readonly condition?: readonly WaitCondition[]; readonly heldMs?: number; readonly timeoutMs?: number }

export type SessionPart = 'visit' | 'running' | 'tasks' | 'goal' | 'status' | 'title' | 'metadata' | 'deleted' | 'messages' | 'indexed' | 'mail' | 'release'

export type SessionEvent = { readonly kind: 'snapshot'; readonly sequence: Sequence; readonly session: Session } | { readonly kind: 'change'; readonly sequence: Sequence; readonly part: SessionPart; readonly status?: Pick<Session, 'process' | 'waitingFor' | 'contextPercent' | 'lastTurn' | 'openCall' | 'activity'> }

export type ReleasePolicy = { readonly idleAfterMs: number | 'never'; readonly holdWhileShownMs: number | false; readonly maxBackgroundHoldMs: number; readonly restingAfterMs: number }

export type HarnessCapabilities = { readonly harness: HarnessId; readonly canFork: boolean; readonly canResume: boolean; readonly sessionVariable?: string }

export type LaunchIntent = {
  readonly kind: 'start' | 'resume'
  readonly native: NativeId
  readonly cwd: string
  readonly prompt?: string
  readonly title?: string
  readonly model?: string
  readonly effort?: string
  readonly agentType?: string
  readonly agent?: Pick<AgentDefinition, 'name' | 'description' | 'color' | 'tools' | 'settings'>
  readonly instructions?: string
  readonly permissions?: RolePermissions
  readonly telemetry?: { readonly endpoint: string }
  readonly parent?: SessionId
  readonly forkedFrom?: SessionId
  readonly metadata?: JsonValue
  readonly color?: string
  readonly profile?: string
  readonly options?: Readonly<Record<string, string>>
  readonly pluginDirs?: readonly string[]
  readonly args?: readonly string[]
  readonly disablesInstalledPlugins?: boolean
  readonly isBackground?: boolean
  readonly trial?: { readonly settingsFrom: Folder }
}

export type LaunchSpec = { readonly program: string; readonly args: readonly string[]; readonly env: Readonly<Record<string, string>>; readonly cwd: string; readonly isDetached?: boolean }

export type Model = { readonly name: string }

export type HarnessChange = { readonly harness: HarnessId; readonly native: NativeId; readonly part: 'discovered' | 'messages' | 'status' | 'ended' | 'running'; readonly paths?: readonly string[] }

export type HeldSession = { readonly native: NativeId; readonly revision: string }

export type SessionFacts = {
  readonly title: string | null
  readonly model: string | null
  readonly color: string | null
  readonly agentType: string | null
  readonly cwd: string | null
  readonly forkedFrom: NativeId | null
  readonly effort: string | null
  readonly metadata: SessionMetadata
  readonly goal: string | null
}

export type PlacedChange = { readonly change: SessionChange; readonly place: string | null }

// A request to the model, priced, as a page lists it. The same `id` can come again on a later page with newer counts.
export type PageRequest = Request & { readonly id: string; readonly task?: SubagentId; readonly at: string; readonly cacheCreationHour?: number; readonly isFast?: boolean }

export type ChangePage = {
  readonly changes: readonly PlacedChange[]
  readonly requests: readonly PageRequest[]
  readonly places?: string
  readonly session: SessionFacts
  readonly cursor: string
  readonly isRestart: boolean
  readonly isLast: boolean
}

// What the first `changes` of a session takes as JSON in `after` when the session switches harness. `messages` has one line per message: <index in files>:<offset>:<length>:<part>.
export type Handover = {
  readonly files: readonly { readonly path: string; readonly offset: number }[]
  readonly state: ConversationState
  readonly session: SessionFacts
  readonly messages: string
}

export type HarnessRunning = {
  readonly native: HarnessRef
  readonly carries?: HarnessRef
  readonly pid: number
  readonly startedAt: string
  readonly status: ProcessStatus
  readonly statusSince?: string
  readonly hasBackgroundWork: boolean
  readonly waitingFor?: { readonly dialog: string }
  readonly cwd: string
  readonly title?: string
  readonly isHosted: boolean
}

export type HarnessQuestion = { readonly text: string; readonly choices: readonly { readonly label: string; readonly keys: string }[]; readonly decline: string }

export type QuestionAnswer = { readonly question: string } & ({ readonly choice: number } | { readonly text: string })

type StartSettings = {
  readonly model?: string
  readonly effort?: string
  readonly agentType?: string
  readonly metadata?: JsonValue
  readonly color?: string
  readonly options?: Readonly<Record<string, string>>
}

export type SessionStart = Omit<StartSettings, 'agentType'> & SessionPlace & { readonly agent?: Agent | AgentDefinition }

export type SessionStartWire = StartSettings & SessionPlace & { readonly agent?: string; readonly definition?: AgentDefinition; readonly profile?: string }

type SessionPlace = { readonly id?: SessionId; readonly prompt?: string; readonly title?: string; readonly harness?: string; readonly cwd?: string; readonly device?: string; readonly parent?: SessionId; readonly isForeground?: true; readonly openedBy?: string; readonly task?: string; readonly fork?: { readonly source: SessionId; readonly at?: string }; readonly claims?: readonly string[]; readonly asAgent?: boolean; readonly forkedFrom?: SessionId; readonly pluginDirs?: readonly string[]; readonly args?: readonly string[]; readonly disablesInstalledPlugins?: boolean }

export type TaskStartArgs = StartSettings & { readonly prompt: string; readonly title: string; readonly isBackground?: boolean } & (
    | { readonly harness?: string; readonly cwd?: string; readonly device?: string; readonly fork?: never }
    | { readonly fork: true | { readonly at: string }; readonly device?: string; readonly harness?: never; readonly cwd?: never }
  )

export type ToolCallArgs = {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
}

type SessionCore = Pick<RecordPart, 'search'> & {
  readonly id: SessionId
  readonly agent?: string
  readonly title: string
  readonly color?: string
  readonly project: string
  readonly repository?: string
  readonly repositoryUrl?: string
  readonly root?: string
  readonly pinned?: boolean
  readonly resting?: boolean
  readonly activity?: string
  readonly agentType?: string
  readonly roles: readonly Role[]
  readonly effort?: string
  readonly profile?: string
  readonly contextPercent?: number
  readonly model: string
  readonly parent?: SessionId
  readonly openedBy?: string
  readonly isHeadless: boolean
  readonly metadata: Metadata
  readonly cwd: string
  readonly isRunning: boolean
  readonly startedAt: string
  readonly lastAt: string
  readonly forkedFrom?: SessionId
  readonly visitedAt?: string
  readonly device?: Pick<Device, 'id' | 'name'>
  readonly process?: SessionProcess
  readonly waitingFor?: { readonly dialog: string; readonly tool?: string; readonly input?: Readonly<Record<string, unknown>>; readonly question?: string; readonly choices?: readonly string[] }
  readonly lastTurn?: { readonly reason: 'answered' | 'stopped' | 'failed'; readonly at: string; readonly failure?: string; readonly reply?: string }
  readonly openCall?: { readonly tool: string; readonly summary: string }
  readonly restore?: { readonly continuesTurn: boolean; readonly pausedWith?: SessionId }
  readonly task?: BoardThread
  readonly releasePolicy: ReleasePolicy
  open(): Promise<SessionProcess>
  release(): Promise<void>
  move(options: { readonly to: Pick<Device, 'id' | 'name'> }): Promise<void>
  subscribe(options?: { readonly after?: Sequence }): AsyncIterable<SessionEvent>
  context(): Promise<Context>
  contexts(): Promise<Context[]>
  turn(): Promise<Turn | undefined>
  turns(options?: { readonly last?: number }): Promise<Turn[]>
  messages(options?: { readonly after?: string; readonly last?: number }): Promise<Message[]>
  send(message: SessionSend): Promise<SendReceipt>
  mail(options?: { readonly id?: MailId; readonly last?: number }): Promise<Mail[]>
  subagents(): Promise<Subagent[]>
  subagent(id: string): Promise<Subagent | undefined>
  settings(system: string): Metadata
  update(changes: SessionUpdate): Promise<void>
  compact(options?: { readonly keep?: string }): Promise<CommandRunsAt>
  callTool(call: ToolCallArgs): Promise<ToolResult>
  usage(): Promise<Usage>
  surfaces(): Promise<Surface[]>
  commands(): Promise<CommandInfo[]>
  end(request?: SessionEndRequest): Promise<void>
  wait(options?: WaitOptions): Promise<Session>
  visit(at?: string): Promise<void>
  delete(): Promise<void>
  restart(): Promise<CommandRunsAt>
  reload(): Promise<CommandRunsAt>
}

export type Session = SessionCore & { readonly native: HarnessRef }

export type CommandRunsAt = { readonly runs: 'now' | 'afterTurn' | 'atWake' }

export type SubagentOwner = Omit<Session, 'callTool' | 'commands' | 'delete' | 'reload' | 'restart' | 'subagent' | 'compact' | 'open' | 'release' | 'move' | 'subscribe' | 'wait'> & OnMethods & BeforeMethods

type ProcessEvent = { readonly on: string; readonly before?: string }

export const processEvents = {
  ProjectSetup: { on: 'Setup', before: 'Setup' },
  SessionStart: { on: 'SessionStart', before: 'SessionStart' },
  SessionEnd: { on: 'SessionEnd' },
  ModelChange: { on: 'PostModelSwitch', before: 'PreModelSwitch' },
  CwdChange: { on: 'CwdChanged' },
  DirectoryAdd: { on: 'DirectoryAdded' },
  WorktreeCreate: { on: 'WorktreeCreate', before: 'WorktreeCreate' },
  WorktreeRemove: { on: 'WorktreeRemove' },
  Notification: { on: 'Notification' },
  Elicitation: { on: 'Elicitation', before: 'Elicitation' },
  ElicitationResponse: { on: 'ElicitationResult', before: 'ElicitationResult' },
  PermissionCheck: { on: 'tool.check', before: 'tool.check' },
  PermissionRequest: { on: 'PermissionRequest', before: 'PermissionRequest' },
  PermissionDenial: { on: 'PermissionDenied', before: 'PermissionDenied' },
  ToolBatch: { on: 'PostToolBatch', before: 'PostToolBatch' },
  TodoCreate: { on: 'TaskCreated', before: 'TaskCreated' },
  TodoComplete: { on: 'TaskCompleted', before: 'TaskCompleted' },
  ReplyDisplay: { on: 'MessageDisplay', before: 'MessageDisplay' },
} as const satisfies Readonly<Record<string, ProcessEvent>>

export type Placement = {
  readonly session: SessionId
  readonly task?: SubagentId
  readonly agentType?: string
  readonly cwd: string
  readonly permissionMode?: string
}

export type SessionStartAsked = Placement & {
  readonly source: 'startup' | 'resume' | 'clear' | 'fork' | 'compact'
  readonly model?: string
  readonly title?: string
  readonly idleSeconds?: number
  readonly contextTokenCount?: number
  readonly isCacheWarm?: boolean
  readonly cacheWriteUsd?: number
}

export type SessionStarted = Omit<SessionStartAsked, 'source'> & { readonly source: 'startup' | 'resume' | 'clear' | 'fork' }

export type ProjectSetup = Placement & { readonly trigger: 'init' | 'maintenance' }

export type SessionEnded = Placement & { readonly reason: 'clear' | 'resume' | 'logout' | 'exit' | 'other' }

export type ModelChange = Placement & {
  readonly model: string
  readonly previous: string
  readonly requested?: string
  readonly source: 'command' | 'picker' | 'sdk' | 'auto' | 'resume'
  readonly contextTokenCount: number
  readonly isCacheWarm: boolean
  readonly cacheTtl: '5m' | '1h'
  readonly cacheWriteUsd: number
  readonly pricing?: 'configured' | 'catalog' | 'default'
}

export type CwdChange = Placement & { readonly previous: string }

export type DirectoryAdd = Placement & { readonly directory: string; readonly source: 'command' | 'sdk' }

export type Worktree = Placement & { readonly name?: string; readonly path?: string }

export type Notification = Placement & { readonly text: string; readonly title?: string; readonly type: string }

export type Elicitation = Placement & { readonly id?: string; readonly server: string; readonly text: string; readonly mode?: 'form' | 'url'; readonly url?: string; readonly schema?: Readonly<Record<string, unknown>> }

export type ElicitationResponse = Placement & { readonly id?: string; readonly server: string; readonly mode?: 'form' | 'url'; readonly action: 'accept' | 'decline' | 'cancel'; readonly content?: Readonly<Record<string, unknown>> }

export type McpServer = { readonly name: string; readonly source: string }

type PermissionRules = { readonly rules: readonly { readonly toolName: string; readonly ruleContent?: string }[]; readonly behavior: 'allow' | 'deny' | 'ask' }

type PermissionDestination = { readonly destination: 'userSettings' | 'projectSettings' | 'localSettings' | 'session' | 'cliArg' }

export type PermissionUpdate = PermissionDestination &
  (
    | (PermissionRules & { readonly type: 'addRules' | 'replaceRules' | 'removeRules' })
    | { readonly type: 'setMode'; readonly mode: 'default' | 'acceptEdits' | 'bypassPermissions' | 'plan' | 'dontAsk' | 'auto' }
    | { readonly type: 'addDirectories' | 'removeDirectories'; readonly directories: readonly string[] }
  )

export type PermissionCheck = Placement & {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
  readonly callId?: string
  readonly decision: 'allow' | 'ask' | 'refuse'
  readonly reason?: string
  readonly rule?: string
  readonly ceiling?: 'allow' | 'ask' | 'refuse'
}

export type PermissionRequest = Placement & { readonly name: string; readonly input: Readonly<Record<string, unknown>>; readonly suggestions: readonly PermissionUpdate[]; readonly mcpServer?: McpServer }

export type PermissionDenial = Placement & { readonly name: string; readonly input: Readonly<Record<string, unknown>>; readonly callId: string; readonly reason: string; readonly mcpServer?: McpServer }

export type BatchedCall = { readonly callId: string; readonly name: string; readonly input: Readonly<Record<string, unknown>>; readonly output?: unknown }

export type ToolBatch = Placement & { readonly calls: readonly BatchedCall[] }

export type Todo = Placement & { readonly id: string; readonly subject: string; readonly description?: string; readonly teammate?: string }

export type ReplyDisplay = Placement & { readonly replyId: string; readonly index: number; readonly isLast: boolean; readonly text: string }

export type CommandRun = Placement & { readonly name: string; readonly args: string; readonly source?: 'builtin' | 'plugin' | 'user' | 'mcp'; readonly from: Sender }

export type CommandRunAnswer = { readonly args?: string; readonly note?: string } | { readonly result: string; readonly exitCode?: number } | Refusal

export type ProcessPayload = {
  readonly ProjectSetup: ProjectSetup
  readonly SessionStart: SessionStarted
  readonly SessionEnd: SessionEnded
  readonly ModelChange: ModelChange
  readonly CwdChange: CwdChange
  readonly DirectoryAdd: DirectoryAdd
  readonly WorktreeCreate: Worktree
  readonly WorktreeRemove: Worktree
  readonly Notification: Notification
  readonly Elicitation: Elicitation
  readonly ElicitationResponse: ElicitationResponse
  readonly PermissionCheck: PermissionCheck
  readonly PermissionRequest: PermissionRequest
  readonly PermissionDenial: PermissionDenial
  readonly ToolBatch: ToolBatch
  readonly TodoCreate: Todo
  readonly TodoComplete: Todo
  readonly ReplyDisplay: ReplyDisplay
}

export type ProcessAsked = Omit<ProcessPayload, 'SessionStart'> & { readonly SessionStart: SessionStartAsked }

export type ProcessAnswer = {
  readonly ProjectSetup: { readonly note: string }
  readonly SessionStart: { readonly note?: string; readonly title?: string; readonly reloadSkills?: true; readonly firstPrompt?: string }
  readonly ModelChange: { readonly ask: string } | { readonly note: string } | Refusal
  readonly WorktreeCreate: { readonly result: string }
  readonly Elicitation: Refusal
  readonly ElicitationResponse: Refusal
  readonly PermissionCheck: { readonly allow: true; readonly note?: string } | { readonly ask: string; readonly note?: string } | Refusal | { readonly note: string }
  readonly PermissionRequest: { readonly allow: true; readonly input?: Readonly<Record<string, unknown>>; readonly updates?: readonly PermissionUpdate[] } | (Refusal & { readonly interrupt?: true })
  readonly PermissionDenial: { readonly retry: true }
  readonly ToolBatch: { readonly note: string }
  readonly TodoCreate: Refusal
  readonly TodoComplete: Refusal
  readonly ReplyDisplay: { readonly text: string }
}

export type ProcessName = keyof typeof processEvents

export type ProcessOnMethods = { readonly [Name in ProcessName as `on${Name}`]: OnMethod<ProcessPayload[Name]> }

export type ProcessBeforeMethods = { readonly [Name in keyof ProcessAnswer as `before${Name}`]: BeforeMethod<ProcessAsked[Name], ProcessAnswer[Name]> }

export type EveryAgent = RecordPart & Pick<ProcessBeforeMethods, 'beforeSessionStart'>

export type CurrentSession = Session & OnMethods & BeforeMethods & ProcessOnMethods & ProcessBeforeMethods & {
  readonly agents: EveryAgent
  scrollTo(message: Message, options?: { readonly block?: 'start' | 'center' | 'end' | 'nearest' }): Promise<void>
  caption(toolCall: Message & { readonly type: typeof ToolCall }, text: string | undefined): void
  invalidateOffers(options?: { readonly breakPromptCache?: boolean }): Promise<void>
  waitUntil(promise: Promise<unknown>): void
  readonly isActive: boolean
  onActiveChange(listener: (isActive: boolean) => unknown): Subscription
  readonly isVisible: boolean
  onVisibleChange(listener: (isVisible: boolean) => unknown): Subscription
}

export type ListOptions = {
  readonly running?: boolean
  readonly since?: string
  readonly everyProject?: boolean
  readonly metadata?: Metadata
  readonly parent?: SessionId
  readonly project?: string
  readonly device?: string
}

export type SearchOptions = Omit<ListOptions, 'project' | 'device'> & { readonly before?: Pick<Message, 'session' | 'id'> }

export type Sessions = {
  readonly current: CurrentSession
  list(options?: ListOptions): Promise<Session[]>
  harnesses(): Promise<string[]>
  start(start: SessionStart): Promise<Session>
  get(id: SessionId): Promise<Session>
  search(text: string, matcher?: Matcher<Message>, options?: SearchOptions): AsyncIterable<Message>
}
