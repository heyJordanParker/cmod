import type { AgentSettings, CmodDependencies, CmodInterfaces, ConfigRow as ClaudeConfigRow, FsStatOptions, HookStream, HttpInit, HttpResponse, ModelCompleteOptions, ModelCompleteRequest, ModelCompleteResult, ModelTextBlock, ProcessRunInit, ProcessRunResult, ProcessSpawnChunk, ProcessSpawnRequest, ProcessSpawnResult, Settings } from './harness.js'
import type { AskOptions } from './ui/types.js'
export type {} from './claude-code/types.js'
import type { Agent, AgentDefinition, Effort, File, Hook, Listed, Project, SkillDefinition, Tool } from './agent.js'
import { checkHotkeys, type Hotkey, type HotkeyInit, type Hotkeys } from './hotkeys.js'
import { checkSteps, type Step } from './installer.js'
import { checkOptions, type Option, type Options, type OptionValues } from './options.js'
import { bound } from './runtime/bound.js'
import type { ArtifactId, ArtifactType } from './artifacts.js'
import type { FoundReference } from './references.js'
import type { Device } from './session/context/turn/device.js'
import type { SessionId } from './ids.js'
import { Mod as modSender } from './session/context/turn/message/sender.js'
import type { BeforeMethod, CommandRun, CommandRunAnswer, Job as SessionJob, JsonValue, Model, OnMethod, ProcessRunner, ProcessStatus, ReleasePolicy, SessionEnd, Sessions } from './session/session.js'
import type { Widget, WidgetInit } from './ui/areas.js'
import type { Page, PageInit, Pane, PaneInit, View, ViewInit, ViewProps } from './ui/panes.js'
import type { Resource, ResourceInit } from './ui/resources.js'
import type { Kind, Style, StyleInit } from './ui/styles.js'
import type { Matcher } from './utils/matcher.js'
import type { Subscription } from './utils/subscription.js'
import type { ModRow } from './plugins.js'

export type { Subscription }

export type { AskOptions, HttpResponse, ModelCompleteOptions, ModelCompleteRequest, ModelCompleteResult, ModelTextBlock, ProcessRunResult, Settings }

export type ProcessRunOptions = ProcessRunInit

export type ProcessSpawnOptions = Omit<ProcessSpawnRequest, 'argv'>

export type Subprocess = HookStream<ProcessSpawnChunk, ProcessSpawnResult>

export type HttpOptions = HttpInit

export type StatOptions = FsStatOptions

export type Timer = { readonly isRunning: boolean; stop(): void }

export type Reservation = { remove(): void }

export type ToastId = string | number

export type ToastType = 'default' | 'success' | 'info' | 'warning' | 'error' | 'loading'

export type ToastOptions = {
  readonly id?: ToastId
  readonly description?: string | JSX.Element
  readonly action?: { readonly label: string; readonly onClick: () => unknown }
  readonly duration?: number
}

type ToastMessage<Value> = string | ((value: Value) => string)

export type Toast = {
  (message: string, options?: ToastOptions): ToastId
  success(message: string, options?: ToastOptions): ToastId
  info(message: string, options?: ToastOptions): ToastId
  warning(message: string, options?: ToastOptions): ToastId
  error(message: string, options?: ToastOptions): ToastId
  loading(message: string, options?: ToastOptions): ToastId
  promise<T>(task: Promise<T> | (() => Promise<T>), messages: { readonly id?: ToastId; readonly loading: string; readonly success: ToastMessage<T>; readonly error: ToastMessage<unknown> }): ToastId
  dismiss(id?: ToastId): void
}

export type Metadata = Readonly<Record<string, JsonValue>>

export type FileMatch = {
  readonly path: string
  readonly name?: string
  readonly description?: string
  readonly body?: string
  readonly metadata: Metadata
  readonly data: Metadata
  readonly error?: string
}

export type Entry = {
  readonly name: string
  readonly isFile: boolean
  readonly isFolder: boolean
  readonly isLink: boolean
  readonly size: number
  readonly modifiedAt: number
}

export type Stat = Omit<Entry, 'name'> & {
  readonly realPath?: string
}

export type FileChange = { readonly path: string; readonly type: 'change' | 'add' | 'unlink' }

export type SettingsFile = {
  read(): Promise<Settings>
  update(values: Readonly<Record<string, unknown>>): Promise<void>
}

export type SettingsFileChange = { readonly source: 'user' | 'project' | 'local' | 'policy' | 'skills'; readonly path?: string }

export type SettingsFileChangeListener = (change: SettingsFileChange) => { readonly refuse: string } | void | Promise<{ readonly refuse: string } | void>

export type ConfigRow = Pick<ClaudeConfigRow, 'key' | 'label' | 'kind' | 'value' | 'isLocked'> & {
  readonly description?: string
  readonly options?: readonly string[]
  readonly plugin?: string
}

export type CommandInfo = { readonly name: string; readonly description: string; readonly source: 'builtin' | 'plugin' | 'user' | 'mcp'; readonly plugin?: string }

export type CommandRunResult = { readonly text?: string; readonly note?: string }

export type ToolInfo = { readonly name: string; readonly description: string; readonly inputSchema?: JsonValue }

export type RolePermissions = { readonly deny: readonly string[]; readonly ask: readonly string[] }

export type Role = { readonly name: string; readonly description: string; readonly color: string; readonly instructions: string; readonly permissions: RolePermissions; readonly model: Model | null; readonly effort: Effort | null; readonly tools: readonly Tool[] | null; readonly settings: AgentSettings }

export type SshTarget = { readonly host: string; readonly user?: string; readonly port?: number }

export type DeviceListing = { readonly device: Device; readonly isReachable: boolean }

export type Span = {
  readonly trace: string
  readonly id: string
  readonly parent: string | null
  readonly name: string
  readonly session: SessionId | null
  readonly device: Pick<Device, 'id' | 'name'>
  readonly start: string
  readonly end: string
  readonly attributes: Readonly<Record<string, JsonValue>>
}

export type TelemetryFilter = { readonly since?: string; readonly sessions?: readonly SessionId[]; readonly roles?: readonly string[]; readonly name?: string; readonly attributes?: Readonly<Record<string, JsonValue>>; readonly limit?: number }

export type CostFilter = { readonly since?: string; readonly until?: string; readonly sessions?: readonly SessionId[]; readonly roles?: readonly string[]; readonly task?: string; readonly agent?: string; readonly project?: string; readonly commit?: string }

export type CostKey = 'task' | 'agent' | 'project' | 'commit' | 'session' | 'model' | 'kind' | 'day'

export type CostTotal = {
  readonly costUsd: number
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheCreation: number
  readonly requests: number
  readonly activeMs: number
}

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
  readonly shared?: CostTotal & { readonly with: readonly string[] }
  readonly leftOut?: CostTotal
}

export type CostPage = { readonly rows: readonly CostRow[]; readonly unreached: readonly Pick<Device, 'id' | 'name'>[] }

export type TelemetryPage = { readonly spans: readonly Span[]; readonly unreached: readonly Pick<Device, 'id' | 'name'>[] }

export type SessionWire = { id: string; title: string; color?: string; project: string; cwd: string; repository?: string; repositoryUrl?: string; root?: string; pinned?: boolean; resting?: boolean; activity?: string; model: string; startedAt: string; lastAt: string; harness: string; parent?: string; startedBy?: string; openedBy?: string; isHeadless: boolean; metadata: Record<string, JsonValue>; forkedFrom?: string; isRunning: boolean; agentType?: string; effort?: string; visitedAt?: string; device?: { id: string; name: string }; process?: { id?: string; pid: number; startedAt: string; status?: ProcessStatus; statusSince?: string; jobs?: readonly SessionJob[]; hasBackgroundWork?: boolean; runner?: ProcessRunner; isOwned?: boolean }; release?: Partial<ReleasePolicy>; waitingFor?: { dialog: string; tool?: string; input?: Record<string, unknown>; question?: string; choices?: readonly string[] }; contextPercent?: number; lastTurn?: { reason: 'answered' | 'stopped' | 'failed'; at: string; failure?: string; reply?: string }; openCall?: { tool: string; summary: string }; end?: SessionEnd }

export type BoardActor = { actor: string; principal: string; profile: string | null }

export type BoardAccount = { id: string; kind: string; name: string; createdAt: string }

export type ActingAccount = { account: string; by?: 'press' | 'type' | 'view' }

export type BoardAttachment = { id: string; name: string; type: string; size: number }

export type BoardArtifact = { id: ArtifactId; title: string; type: ArtifactType; version: number }

export type Artifact = BoardArtifact & { by: BoardMessage['author']; createdAt: string; updatedAt: string }

export type ArtifactVersion = { version: number; by: BoardMessage['author']; createdAt: string }

export type ArtifactRead = BoardArtifact & { text: string }

/** An answer a person gave in an artifact, which the Board keeps as no message. `text` is the answer in words, `items` what the page held, or what `wordsOf` reads for a file of options, and `on` the post or the session whose reply placed the artifact. */
export type ArtifactAnswer = { id: string; artifact: ArtifactId; version: number; text: string; items: Record<string, string>; on: { post: string } | { session: string }; by: BoardMessage['author']; createdAt: string }

export type BoardMessage = {
  id: string
  channel: string
  text: string
  re: string | null
  replyTo: string | null
  thread: string
  labels: Record<string, string>
  reactions: Record<string, JsonValue>
  by: BoardActor
  noSync: boolean
  createdAt: string
  editedAt: string | null
  deleted: boolean
  attachments: BoardAttachment[]
  links: JsonValue[]
  version: number
  revision: number
  author: { kind: string; handle: string; name: string; avatar: string | null }
  references: BoardReference[]
  title: string
  artifacts?: BoardArtifact[]
  answers?: Omit<ArtifactAnswer, 'items'>[]
  task?: Record<string, JsonValue>
  closed?: { at: string; by: string; as: 'completed' | 'canceled' }
}

export type BoardReference = FoundReference & { label: string }

export type BoardPost = string | { text: string; labels?: Record<string, string>; noSync?: boolean; id?: string; attachments?: (string | BoardAttachment)[]; answers?: string[] }

export type BoardReply = string | { text: string; labels?: Record<string, string>; noSync?: boolean; id?: string; attachments?: (string | BoardAttachment)[]; answers?: string[]; after?: string }

export type BoardFilters = { channel?: string; label?: Record<string, string> | string[]; [filter: string]: JsonValue | undefined }

export type BoardLabelChange = { label: string; value: string | null; by: BoardActor; at: string }

export type BoardThreadStatus = { actor: string; status: 'thinking'; since: string }

export type BoardThread = { message: BoardMessage; replies: BoardMessage[]; labelChanges: BoardLabelChange[]; statuses: BoardThreadStatus[]; cursor: string; unread?: string[] }

export type BoardUnreached = { device: string; asOf: string | null }

export type BoardThreads = { threads: { message: BoardMessage; replies: number; last: BoardMessage | null; statuses: BoardThreadStatus[] }[]; cursor: string; older: string | null; unreached?: BoardUnreached[] }

export type BoardEvent = { cursor: string; type: string; createdAt: string; payload: Record<string, JsonValue>; message?: BoardMessage; actor: { id: string; kind: string; handle: string; name: string; avatar: string | null } }

export type BoardVersion = { text: string; at: string; author: BoardMessage['author'] }

export type BoardLabels = { threads: Record<string, string>; messages: Record<string, string>; agents: Record<string, string>; channels: Record<string, string>; projects: Record<string, string>; people: Record<string, string>; names: Record<string, string> }
export type BoardEvents = { events: BoardEvent[]; cursor: string; unreached?: BoardUnreached[] }

export type BoardChange = { holder: string; seq: number }

export type BoardWrite = { session: string; action: 'post' | 'reply' | 'edit'; target: string; text: string; labels?: Record<string, string> }

export type BoardWriteAnswer = { text?: string; labels?: Record<string, string> } | { refuse: string }

export type BoardWriteListener = (write: BoardWrite, signal: AbortSignal) => BoardWriteAnswer | void | Promise<BoardWriteAnswer | void>

type BoardMethods = Omit<CmodInterfaces['cmod/Board']['methods'], 'versions' | 'inboxRestoreFollows' | 'inboxMarkPosts' | 'tasksBlockedBy' | 'accountsList' | 'accountsCreate' | 'accountsDelete'>

type BoardMethodName = Extract<keyof BoardMethods, string>

export type BoardCallMethod = { [Name in BoardMethodName]: Name extends `tasks${infer Rest}` ? `tasks.${Uncapitalize<Rest>}` : Name extends `inbox${infer Rest}` ? `inbox.${Uncapitalize<Rest>}` : Name }[BoardMethodName]

export type BoardCall = { session: string; method: BoardCallMethod; args: JsonValue[] }

export type BoardCallAnswer = { args: JsonValue[] } | { result: unknown } | { refuse: string }

export type BoardCallListener = (call: BoardCall, signal: AbortSignal) => BoardCallAnswer | void | Promise<BoardCallAnswer | void>

export type BoardClaim = { task: BoardMessage; epoch: number; token: string; until: string }

export type BoardBlocker = { by: string; since: string } & (
  | { kind: 'person'; person: string; author: BoardMessage['author'] }
  | { kind: 'agent'; agent: string; author: BoardMessage['author'] }
  | { kind: 'thread'; thread: string }
  | { kind: 'reply'; reply: string }
  | { kind: 'check'; command: string; folder: string; every: number; device: string; exit: number | null }
)

export type BoardCheck = { check: string; folder: string; every?: number }

export type BoardBlockedBy = string | BoardCheck | readonly (string | BoardCheck)[]

export type BoardTaskOptions = { blockedBy?: BoardBlockedBy; needs?: string[]; for?: string | null; claim?: boolean; lease?: number; token?: string }

export type BoardTasks<Task = BoardMessage> = { tasks: Task[]; cursor: string | null; [field: string]: JsonValue | Task[] | null | undefined }

export type BoardInboxItem = { id: string; why?: 'question' | 'tag' | 'follow' | null; post?: BoardMessage; isUnread?: boolean; isAnswered?: boolean; question?: { label: 'proposal' | 'question' | 'options'; since: string } | null; [field: string]: JsonValue | BoardMessage | undefined }

export type BoardInboxSettings = { paused: string | null; levels: Record<string, 'all' | 'mentions' | 'mute'>; threads: Record<string, 'all' | 'nothing'> }

export type BoardInboxPage<Item = BoardInboxItem> = { items: Item[]; older: string | null; questions?: number; [field: string]: JsonValue | Item[] | undefined }

export type BoardScheduleEdit = { text?: string; in?: string; at?: string; every?: string; cron?: string }

export type BoardSchedule = { text?: string; run?: string; folder?: string; in?: string; at?: string; every?: string; cron?: string; until?: string; for?: string; times?: number; labels?: Record<string, string>; noSync?: boolean; attachments?: (string | BoardAttachment)[] }

export type BoardScheduleView = {
  id: string
  channel: string
  re: string | null
  text: string | null
  run: string | null
  folder: string | null
  labels: Record<string, string>
  noSync: boolean
  attachments: BoardAttachment[]
  first: string
  every: number | null
  cron: string | null
  until: string | null
  times: number | null
  sent: number
  skipped: number
  next: string | null
  last: string | null
  paused: boolean
  state: 'pending' | 'paused' | 'done' | 'canceled'
  canceled: { by: BoardActor | null; reason: 'canceled' | 'thread_deleted' } | null
  by: BoardActor
  author: BoardMessage['author']
  createdAt: string
}

export type BoardSchedulesQuery = { re?: string; channel?: string; all?: boolean }

export type BoardThreadsQuery = BoardFilters & { unread?: boolean; limit?: number; before?: string }

export type BoardTaskInput = string | ({ text?: string; labels?: Record<string, string>; noSync?: boolean; id?: string; attachments?: (string | BoardAttachment)[] } & BoardTaskOptions)

export type BoardTasksQuery = { channel?: string; state?: string; owner?: string; for?: string; mine?: boolean; blockedBy?: string | string[]; needs?: string; label?: Record<string, string> | string[]; limit?: number; cursor?: string; latest?: boolean; fields?: string[] }

export type BoardClaimTarget = string | { channel: string; label?: Record<string, string> | string[]; from?: string[]; wait?: number; lease?: number; token?: string }

export type BoardEventsQuery = BoardFilters & { after?: string; wait?: number; all?: boolean; last?: number }


export type BoardChannelRule = { channels: string[]; labels: string[] }

export type BoardChannel = { path: string; members?: string[]; lastIndex?: number; messages?: number; threads?: number; rules?: BoardChannelRule[] }

export type BoardChannels = { channels: BoardChannel[]; cursor: string | null; unreached?: BoardUnreached[] }

export type BoardChannelsQuery = { prefix?: string; limit?: number; after?: string }

export type BoardDirect = { agent: string } | { agentType: string; cwd: string }

export type BoardChannelOptions = { rules?: BoardChannelRule[] }

export type BoardInboxQuery = { unread?: boolean; read?: boolean; snoozed?: boolean; cleared?: boolean; saved?: boolean; label?: Record<string, string> | string[]; before?: string; limit?: number; fields?: string[] }




export type InterfaceName = Extract<keyof CmodInterfaces, string>

type MethodsOf<Name extends InterfaceName> = CmodInterfaces[Name] extends { readonly methods: infer Methods } ? Methods : Record<never, never>

type EventsOf<Name extends InterfaceName> = CmodInterfaces[Name] extends { readonly events: infer Events } ? Events : Record<never, never>

export type ProviderListenOptions = { readonly timeoutMs?: number; readonly onFailure?: 'pass' | 'refuse' }

export type ProviderOn<Payload> = {
  (listener: (payload: Payload, signal: AbortSignal) => unknown, options?: ProviderListenOptions): Subscription
  (matcher: Matcher<Payload>, listener: (payload: Payload, signal: AbortSignal) => unknown, options?: ProviderListenOptions): Subscription
}

export type ProviderBefore<Payload> = {
  (listener: (payload: Payload, signal: AbortSignal) => unknown, options?: ProviderListenOptions): Subscription
  (matcher: Matcher<Payload>, listener: (payload: Payload, signal: AbortSignal) => unknown, options?: ProviderListenOptions): Subscription
}

export type InterfaceMethods<Name extends InterfaceName> = { readonly [Method in keyof MethodsOf<Name>]: MethodsOf<Name>[Method] extends (...args: infer Args) => infer Result ? (...args: Args) => Result | Promise<Awaited<Result>> : never }

type HeldMethods<Name extends InterfaceName> = { readonly [Method in keyof MethodsOf<Name>]: MethodsOf<Name>[Method] extends (...args: infer Args) => infer Result ? (...args: Name extends 'cmod/Board' ? HeldArgs<Args> : Args) => Result | Promise<Awaited<Result>> : never }

type HeldArgs<Args extends unknown[]> = Args extends [as: ActingAccount | null, ...rest: infer Rest] ? [as: string | null, ...rest: Rest] : Args

export type Provided<Name extends InterfaceName> = Subscription & {
  readonly ready: Promise<void>
  tell<Event extends keyof EventsOf<Name> & string>(event: Event, payload: EventsOf<Name>[Event]): void
  ask<Event extends keyof EventsOf<Name> & string>(event: Event, payload: EventsOf<Name>[Event]): Promise<unknown[]>
}

export type InterfaceProvider<Name extends InterfaceName> = { readonly mod: string; readonly program?: string; readonly device: { readonly id: string; readonly name: string } } & {
  readonly [Method in keyof MethodsOf<Name>]: MethodsOf<Name>[Method] extends (...args: infer Args) => infer Result ? (...args: Args) => Promise<Awaited<Result>> : never
} & { readonly [Event in keyof EventsOf<Name> & string as `on${Event}`]: ProviderOn<EventsOf<Name>[Event]> } & { readonly [Event in keyof EventsOf<Name> & string as `before${Event}`]: ProviderBefore<EventsOf<Name>[Event]> }

export type BoardInbox = {
  items(query: BoardInboxQuery & { fields: string[] }): Promise<BoardInboxPage<Partial<BoardInboxItem>>>
  items(query?: BoardInboxQuery): Promise<BoardInboxPage>
  mark(id: string, options?: { unread?: boolean }): Promise<BoardInboxItem | null>
  markAll(): Promise<{ marked: number }>
  catchUp(options?: { keep?: boolean }): Promise<{ item: BoardInboxItem | null; left: number }>
  pause(until: string | null): Promise<{ until: string | null }>
  level(target: string, level: 'all' | 'mentions' | 'mute' | 'nothing'): Promise<{ channel: string; level: string } | { thread: string; level: string }>
  snooze(id: string, until: string | null): Promise<BoardInboxItem>
  done(id: string): Promise<{ ok: true }>
  save(id: string): Promise<BoardInboxItem>
  unsave(id: string): Promise<{ ok: true }>
  settings(): Promise<BoardInboxSettings>
  follow(target: string | { channel?: string; id?: string }): Promise<Record<string, JsonValue>>
  unfollow(id: string): Promise<{ ok: true }>
}

export type Imports = {
  readonly sessions: Sessions
  readonly commands: {
    list(): Promise<CommandInfo[]>
    run(name: string, args?: string): Promise<CommandRunResult>
    readonly beforeRun: BeforeMethod<CommandRun, CommandRunAnswer>
    readonly onRun: OnMethod<CommandRun>
  }
  readonly tools: { list(): Promise<ToolInfo[]>; onChange(listener: () => unknown): Subscription }
  readonly agents: {
    list(): Promise<readonly Agent[]>
    get(name: string, project: Project | null): Promise<Agent | null>
    register(agents: readonly AgentDefinition[]): Promise<void>
    onChange(listener: () => unknown): Subscription
  }
  readonly roles: { list(): Promise<readonly Role[]>; onChange(listener: () => unknown): Subscription }
  readonly skills: { list(): Promise<readonly Listed<SkillDefinition>[]>; register(skills: readonly SkillDefinition[]): Promise<void>; onChange(listener: () => unknown): Subscription }
  readonly hooks: { list(): Promise<readonly Listed<Hook>[]>; register(hooks: readonly Hook[]): Promise<void>; onChange(listener: () => unknown): Subscription }
  readonly instructions: { list(): Promise<readonly File[]>; register(files: readonly File[]): Promise<void>; onChange(listener: () => unknown): Subscription }
  readonly config: { list(): Promise<ConfigRow[]> }
  readonly settings: {
    readonly user: SettingsFile
    readonly project: SettingsFile
    readonly local: SettingsFile
    beforeChange(listener: SettingsFileChangeListener): Subscription
    beforeChange(matcher: Matcher<SettingsFileChange>, listener: SettingsFileChangeListener): Subscription
    onChange(listener: (change: SettingsFileChange) => unknown): Subscription
    onChange(matcher: Matcher<SettingsFileChange>, listener: (change: SettingsFileChange) => unknown): Subscription
  }
  readonly model: { complete(request: ModelCompleteRequest, options?: ModelCompleteOptions): Promise<ModelCompleteResult> }
  readonly fs: {
    read(path: string): Promise<string>
    write(path: string, text: string): Promise<void>
    exists(path: string): Promise<boolean>
    find(glob: string | readonly string[]): Promise<readonly FileMatch[]>
    list(path?: string): Promise<Entry[]>
    stat(path: string, options?: StatOptions): Promise<Stat>
    onChange(matcher: { readonly path: string | readonly string[] }, listener: (change: FileChange) => unknown): Subscription
  }
  readonly metadata: {
    read(path: string): Promise<Metadata>
    update(path: string, change: (entry: JsonValue | undefined) => JsonValue | undefined): Promise<void>
  }
  readonly process: {
    run(argv: readonly string[], options?: ProcessRunOptions): Promise<ProcessRunResult>
    spawn(argv: readonly string[], options?: ProcessSpawnOptions): Subprocess
  }
  readonly http: { fetch(url: string, options?: HttpOptions): Promise<HttpResponse> }
  readonly device: { read(): Promise<Device>; list(): Promise<readonly DeviceListing[]>; add(target: SshTarget): Promise<Device>; remove(device: Device): Promise<void> }
  readonly clipboard: { write(text: string): Promise<void> }
  readonly mods: {
    isLoaded(name: string): Promise<boolean>
    list(options?: { folder?: string }): Promise<readonly ModRow[]>
    onChange(listener: () => unknown): Subscription
    pendingSteps(name: string): Promise<readonly string[]>
    finishSteps(name: string): Promise<void>
    openSteps(): Promise<readonly string[]>
    needsReload(): Promise<readonly string[]>
    onAsk(listener: (asked: ModAsk) => unknown): Subscription
    drawStep(name: string, props: ViewProps<undefined>): Promise<JSX.Element>
    closeStep(name: string): Promise<void>
  }
  readonly telemetry: {
    query(filter: TelemetryFilter, options?: { on?: 'every' }): Promise<TelemetryPage>
    sum(filter: CostFilter, options: { by: readonly CostKey[]; on?: 'every' }): Promise<CostPage>
    onChange(listener: (change: { readonly session: SessionId }) => unknown): Subscription
  }
  readonly artifacts: {
    publish(file: { data: Uint8Array; name: string }, options?: { title?: string; to?: ArtifactId; from?: number }): Promise<Artifact>
    get(id: ArtifactId): { read(options?: { version?: number }): Promise<string>; versions(): Promise<ArtifactVersion[]>; answer(answer: Pick<ArtifactAnswer, 'id' | 'version' | 'text' | 'items' | 'on'>): Promise<ArtifactAnswer>; answers(): Promise<ArtifactAnswer[]>; delete(): Promise<void> }
    list(): Promise<Artifact[]>
    onPublish(listener: (artifact: BoardArtifact) => unknown): Subscription
    onAnswer(listener: (answer: Omit<ArtifactAnswer, 'items'>) => unknown): Subscription
  }
  readonly board: {
    upload(file: { data: Uint8Array; name: string; type?: string }): Promise<BoardAttachment>
    download(id: string): Promise<BoardAttachment & { data: Uint8Array }>
    post(channel: string, input: BoardPost): Promise<BoardMessage>
    reply(id: string, input: BoardReply): Promise<BoardMessage>
    edit(id: string, text: string, options?: { revision?: number }): Promise<{ ok: true }>
    delete(id: string): Promise<{ ok: true }>
    versions(id: string): Promise<readonly BoardVersion[]>
    move(id: string, channel: string): Promise<BoardMessage>
    label(id: string, change: { set?: Record<string, string>; unset?: string[]; if?: Record<string, string | null> }): Promise<{ ok: true }>
    react(id: string, emoji: string, options?: { remove?: boolean }): Promise<{ ok: true }>
    schedule(target: string | { re: string }, input: BoardSchedule): Promise<BoardScheduleView>
    schedules(query?: BoardSchedulesQuery): Promise<BoardScheduleView[]>
    cancelSchedule(id: string): Promise<{ schedule: BoardScheduleView; canceled: boolean }>
    pauseSchedule(id: string): Promise<BoardScheduleView>
    resumeSchedule(id: string): Promise<BoardScheduleView>
    editSchedule(id: string, changes: BoardScheduleEdit): Promise<BoardScheduleView>
    thread(id: string, range?: { after?: string; limit?: number }): Promise<BoardThread>
    threads(query?: BoardThreadsQuery): Promise<BoardThreads>
    typing(thread: string): Promise<{ ok: true }>
    channels(query?: BoardChannelsQuery): Promise<BoardChannels>
    profile(change: { name: string }): Promise<{ name: string }>
    createChannel(path: string, options?: BoardChannelOptions): Promise<{ channel: BoardChannel; created: boolean }>
    renameChannel(path: string, to: string): Promise<BoardChannel>
    archiveChannel(path: string): Promise<BoardChannel>
    unarchiveChannel(path: string): Promise<BoardChannel>
    openDirect(direct: BoardDirect): Promise<BoardChannel>
    deleteChannel(path: string): Promise<{ ok: true }>
    readonly tasks: {
      create(target: string | { re: string }, input?: BoardTaskInput): Promise<{ task: BoardMessage; claim?: BoardClaim }>
      list(query: BoardTasksQuery & { fields: string[] }): Promise<BoardTasks<Partial<BoardMessage>>>
      list(query?: BoardTasksQuery): Promise<BoardTasks>
      claim(target: BoardClaimTarget, options?: { lease?: number; token?: string }): Promise<BoardClaim | null>
      renew(claim: BoardClaim, lease?: number): Promise<BoardClaim | null>
      release(claim: BoardClaim): Promise<BoardMessage>
      complete(target: string | BoardClaim, result?: string): Promise<BoardMessage>
      fail(claim: BoardClaim, reason: string): Promise<BoardMessage>
      block(target: string | BoardClaim, by: { by: BoardBlockedBy }): Promise<BoardMessage>
      block(target: string | BoardClaim, reason: string, options?: { kind?: string; message?: string }): Promise<BoardMessage>
      unblock(id: string, options?: { by?: BoardBlockedBy }): Promise<BoardMessage>
      cancel(id: string, reason?: string): Promise<BoardMessage>
      reopen(id: string, reason?: string): Promise<BoardMessage>
      assign(id: string, actor: string | null): Promise<BoardMessage>
    }
    readonly inbox: BoardInbox
    labels(): Promise<BoardLabels>
    poll(query?: BoardEventsQuery): Promise<BoardEvents>
    onEvent: ProviderOn<BoardEvent>
    beforeCall(matcher: Matcher<BoardCall> & { readonly method: string | RegExp }, listener: BoardCallListener, options?: ProviderListenOptions): Subscription
    beforePost: {
      (listener: BoardWriteListener, options?: ProviderListenOptions): Subscription
      (matcher: Matcher<BoardWrite>, listener: BoardWriteListener, options?: ProviderListenOptions): Subscription
    }
  }
  provide<Name extends InterfaceName>(name: Name, methods: Partial<HeldMethods<Name>>): Provided<Name>
  providers<Name extends InterfaceName>(name: Name): Promise<InterfaceProvider<Name>[]>
}

export const sessions: Imports['sessions'] = {
  get current() {
    return bound().sessions.current
  },
  list: (options) => bound().sessions.list(options),
  harnesses: () => bound().sessions.harnesses(),
  start: (start) => bound().sessions.start(start),
  get: (id) => bound().sessions.get(id),
  search: (text, matcher, options) => bound().sessions.search(text, matcher, options),
}

export const settings: Imports['settings'] = {
  user: { read: () => bound().settings.user.read(), update: (values) => bound().settings.user.update(values) },
  project: { read: () => bound().settings.project.read(), update: (values) => bound().settings.project.update(values) },
  local: { read: () => bound().settings.local.read(), update: (values) => bound().settings.local.update(values) },
  beforeChange: ((matcherOrListener: never, listener?: never) => bound().settings.beforeChange(matcherOrListener, listener as never)) as Imports['settings']['beforeChange'],
  onChange: ((matcherOrListener: never, listener?: never) => bound().settings.onChange(matcherOrListener, listener as never)) as Imports['settings']['onChange'],
}

export const commands: Imports['commands'] = {
  list: () => bound().commands.list(),
  run: (name, args) => bound().commands.run(name, args),
  beforeRun: ((...args: never[]) => (bound().commands.beforeRun as (...each: never[]) => Subscription)(...args)) as Imports['commands']['beforeRun'],
  onRun: ((...args: never[]) => (bound().commands.onRun as (...each: never[]) => Subscription)(...args)) as Imports['commands']['onRun'],
}

export const tools: Imports['tools'] = {
  list: () => bound().tools.list(),
  onChange: (listener) => bound().tools.onChange(listener),
}

export const agents: Imports['agents'] = {
  list: () => bound().agents.list(),
  get: (name, project) => bound().agents.get(name, project),
  register: (definitions) => bound().agents.register(definitions),
  onChange: (listener) => bound().agents.onChange(listener),
}

export const roles: Imports['roles'] = {
  list: () => bound().roles.list(),
  onChange: (listener) => bound().roles.onChange(listener),
}

export const skills: Imports['skills'] = {
  list: () => bound().skills.list(),
  register: (listed) => bound().skills.register(listed),
  onChange: (listener) => bound().skills.onChange(listener),
}

export const hooks: Imports['hooks'] = {
  list: () => bound().hooks.list(),
  register: (listed) => bound().hooks.register(listed),
  onChange: (listener) => bound().hooks.onChange(listener),
}

export const instructions: Imports['instructions'] = {
  list: () => bound().instructions.list(),
  register: (files) => bound().instructions.register(files),
  onChange: (listener) => bound().instructions.onChange(listener),
}

export const config: Imports['config'] = {
  list: () => bound().config.list(),
}

export const model: Imports['model'] = {
  complete: (request, options) => bound().model.complete(request, options),
}

export const fs: Imports['fs'] = {
  read: (path) => bound().fs.read(path),
  write: (path, text) => bound().fs.write(path, text),
  exists: (path) => bound().fs.exists(path),
  find: (glob) => bound().fs.find(glob),
  list: (path) => bound().fs.list(path),
  stat: (path, options) => bound().fs.stat(path, options),
  onChange: (matcher, listener) => bound().fs.onChange(matcher, listener),
}

export const telemetry: Imports['telemetry'] = {
  query: (filter, options) => bound().telemetry.query(filter, options),
  sum: (filter, options) => bound().telemetry.sum(filter, options),
  onChange: (listener) => bound().telemetry.onChange(listener),
}

function boundInbox(inbox: () => BoardInbox): BoardInbox {
  return {
    items: (query) => inbox().items(query),
    mark: (id, options) => inbox().mark(id, options),
    markAll: () => inbox().markAll(),
    catchUp: (options) => inbox().catchUp(options),
    pause: (until) => inbox().pause(until),
    level: (channel, level) => inbox().level(channel, level),
    snooze: (id, until) => inbox().snooze(id, until),
    done: (id) => inbox().done(id),
    save: (id) => inbox().save(id),
    unsave: (id) => inbox().unsave(id),
    settings: () => inbox().settings(),
    follow: (target) => inbox().follow(target),
    unfollow: (id) => inbox().unfollow(id),
  }
}

export const artifacts: Imports['artifacts'] = {
  publish: (file, options) => bound().artifacts.publish(file, options),
  get: (id) => bound().artifacts.get(id),
  list: () => bound().artifacts.list(),
  onPublish: (listener) => bound().artifacts.onPublish(listener),
  onAnswer: (listener) => bound().artifacts.onAnswer(listener),
}

export const board: Imports['board'] = {
  upload: (file) => bound().board.upload(file),
  download: (id) => bound().board.download(id),
  post: (channel, input) => bound().board.post(channel, input),
  reply: (id, input) => bound().board.reply(id, input),
  edit: (id, text, options) => bound().board.edit(id, text, options),
  delete: (id) => bound().board.delete(id),
  versions: (id) => bound().board.versions(id),
  move: (id, channel) => bound().board.move(id, channel),
  label: (id, change) => bound().board.label(id, change),
  react: (id, emoji, options) => bound().board.react(id, emoji, options),
  schedule: (target, input) => bound().board.schedule(target, input),
  schedules: (query) => bound().board.schedules(query),
  cancelSchedule: (id) => bound().board.cancelSchedule(id),
  pauseSchedule: (id) => bound().board.pauseSchedule(id),
  resumeSchedule: (id) => bound().board.resumeSchedule(id),
  editSchedule: (id, changes) => bound().board.editSchedule(id, changes),
  thread: (id, range) => bound().board.thread(id, range),
  threads: (query) => bound().board.threads(query),
  typing: (thread) => bound().board.typing(thread),
  channels: (query) => bound().board.channels(query),
  profile: (change) => bound().board.profile(change),
  createChannel: (path, options) => bound().board.createChannel(path, options),
  renameChannel: (path, to) => bound().board.renameChannel(path, to),
  archiveChannel: (path) => bound().board.archiveChannel(path),
  unarchiveChannel: (path) => bound().board.unarchiveChannel(path),
  openDirect: (direct) => bound().board.openDirect(direct),
  deleteChannel: (path) => bound().board.deleteChannel(path),
  tasks: {
    create: (target, input) => bound().board.tasks.create(target, input),
    list: (query) => bound().board.tasks.list(query),
    claim: (target, options) => bound().board.tasks.claim(target, options),
    renew: (claim, lease) => bound().board.tasks.renew(claim, lease),
    release: (claim) => bound().board.tasks.release(claim),
    complete: (target, result) => bound().board.tasks.complete(target, result),
    fail: (claim, reason) => bound().board.tasks.fail(claim, reason),
    block: (target: string | BoardClaim, given: string | { by: BoardBlockedBy }, options?: { kind?: string; message?: string }) => (typeof given === 'string' ? bound().board.tasks.block(target, given, options) : bound().board.tasks.block(target, given)),
    unblock: (id, options) => bound().board.tasks.unblock(id, options),
    cancel: (id, reason) => bound().board.tasks.cancel(id, reason),
    reopen: (id, reason) => bound().board.tasks.reopen(id, reason),
    assign: (id, actor) => bound().board.tasks.assign(id, actor),
  },
  get inbox() {
    return boundInbox(() => bound().board.inbox)
  },
  labels: () => bound().board.labels(),
  poll: (query) => bound().board.poll(query),
  onEvent: ((...args: Parameters<Imports['board']['onEvent']>) => bound().board.onEvent(...(args as [never, never]))) as Imports['board']['onEvent'],
  beforeCall: (matcher, listener, options) => bound().board.beforeCall(matcher, listener, options),
  beforePost: ((...args: Parameters<Imports['board']['beforePost']>) => bound().board.beforePost(...(args as [never, never]))) as Imports['board']['beforePost'],
}

export const metadata: Imports['metadata'] = {
  read: (path) => bound().metadata.read(path),
  update: (path, change) => bound().metadata.update(path, change),
}

export const process: Imports['process'] = {
  run: (argv, options) => bound().process.run(argv, options),
  spawn: (argv, options) => bound().process.spawn(argv, options),
}

export const http: Imports['http'] = {
  fetch: (url, options) => bound().http.fetch(url, options),
}

export const device: Imports['device'] = {
  read: () => bound().device.read(),
  list: () => bound().device.list(),
  add: (target) => bound().device.add(target),
  remove: (each) => bound().device.remove(each),
}

export const clipboard: Imports['clipboard'] = {
  write: (text) => bound().clipboard.write(text),
}

export const mods: Imports['mods'] = {
  isLoaded: (name) => bound().mods.isLoaded(name),
  list: (options) => bound().mods.list(options),
  onChange: (listener) => bound().mods.onChange(listener),
  pendingSteps: (name) => bound().mods.pendingSteps(name),
  finishSteps: (name) => bound().mods.finishSteps(name),
  openSteps: () => bound().mods.openSteps(),
  needsReload: () => bound().mods.needsReload(),
  onAsk: (listener) => bound().mods.onAsk(listener),
  drawStep: (name, props) => bound().mods.drawStep(name, props),
  closeStep: (name) => bound().mods.closeStep(name),
}

export const provide: Imports['provide'] = (name, methods) => bound().provide(name, methods)

export const providers: Imports['providers'] = (name) => bound().providers(name)

export type Mod<State extends object = Record<never, never>, Declared extends Options = Options, Keys extends Hotkeys = Hotkeys> = {
  readonly name: string
  readonly folder: string
  readonly dataFolder: string
  readonly cacheFolder: string
  readonly secrets: {
    get(key: string): Promise<string | undefined>
    store(key: string, value: string): Promise<void>
    delete(key: string): Promise<void>
  }
  readonly state: Readonly<State>
  readonly options: OptionValues<Declared>
  readonly hotkeys: { readonly [Key in keyof Keys]: Hotkey }
  every(ms: number, listener: () => unknown): Timer
  after(ms: number, listener: () => unknown): Timer
  use<Handle>(job: Job<Handle, State>): Handle
  log(text: string, options?: { readonly to?: 'debug' | 'transcript'; readonly level?: 'warning' | 'error' }): void
  readonly panes: { add<Params = undefined>(pane: PaneInit<State, Params>): Pane<Params> }
  readonly views: { add<Params = undefined>(view: ViewInit<State, Params>): View<Params> }
  readonly pages: { add<Params = undefined>(page: PageInit<State, Params>): Page<Params> }
  readonly resources: { add(resource: ResourceInit): Resource }
  readonly settings: {
    add<Params = undefined>(view: ViewInit<State, Params>): View<Params>
    open(): Promise<void>
  }
  readonly widgets: { add(widget: WidgetInit<State>): Widget }
  readonly styles: { add<K extends Kind>(style: StyleInit<K, State>): Style }
  readonly toast: Toast
  ask(question: string, options?: readonly string[] | AskOptions): Promise<string>
  readonly dependencies: CmodDependencies
}

export const Mod = modSender

type StateGroups = {
  readonly memory?: object
  readonly session?: object
  readonly project?: object
  readonly global?: object
}

type AnyApi = { readonly [method: string]: (input: never) => unknown } | void

type Api<Name extends string> = 0 extends 1 & CmodDependencies
  ? AnyApi
  : Name extends keyof CmodDependencies
    ? { readonly [Method in keyof CmodDependencies[Name]]: CmodDependencies[Name][Method] extends (input: infer Input) => infer Result ? (input: Input) => Result | Awaited<Result> : never }
    : AnyApi

export type ModDefinition<State extends StateGroups = Record<never, never>, Name extends string = string, Declared extends Options = Record<never, Option>, Keys extends Hotkeys = Record<never, HotkeyInit>> = {
  readonly name: Name
  readonly state?: State
  readonly options?: Declared
  readonly hotkeys?: Keys
  readonly installer?: readonly Step<State>[]
  setup(mod: Mod<State, Declared, Keys>): Api<Name> | Promise<Api<Name>>
}

export type JobContext<State extends object = Record<never, never>> = {
  readonly mod: Mod<State>
  announce(feature: string): void
  reserveName(type: string, name: string, taken: string): Reservation
}

export type Job<Handle, State extends object = Record<never, never>> = (context: JobContext<State>) => Handle

export function defineMod<State extends StateGroups = Record<never, never>, Name extends string = string, const Declared extends Options = Record<never, Option>, const Keys extends Hotkeys = Record<never, HotkeyInit>>(
  definition: ModDefinition<State, Name, Declared, Keys>,
): ModDefinition<State, Name, Declared, Keys> {
  if (definition.name.trim() === '') throw new Error('defineMod: the mod needs a name, such as the name in .claude-plugin/plugin.json.')
  if (definition.options !== undefined) checkOptions(definition.name, definition.options)
  if (definition.hotkeys !== undefined) checkHotkeys(definition.name, definition.hotkeys)
  if (definition.installer !== undefined) checkSteps(definition.name, definition.installer)
  return definition
}

export type { Matcher } from './utils/matcher.js'
export type { ModRow } from './plugins.js'
export type ModAsk =
  | { readonly mod: string; readonly asks: 'settings' }
  | { readonly mod: string; readonly asks: 'step'; readonly is: 'opened' | 'changed' | 'closed' }
  | { readonly mod: string; readonly asks: 'reload'; readonly is: 'opened' | 'closed' }
export type { Combo, Hotkey, HotkeyInit, Key } from './hotkeys.js'
export type { AppViewInit, DrawnViewInit } from './ui/panes.js'
export type { Resource, ResourceContents, ResourceInit, ResourceRead } from './ui/resources.js'
export type { OpenOptions, Page, PageInit, PageProps, Pane, PaneClose, PaneInit, PaneProps, PaneScroll, ScrollOptions, ScrollTarget, View, ViewInit, ViewProps } from './ui/panes.js'
export type { Kind, Row, Style, StyleInit, StyleProps } from './ui/styles.js'
export type { Block } from './ui/markdown.js'
export { AskUserQuestion, CommandOutput, ToolGroup, ToolProgress } from './ui/styles.js'
export { AbovePrompt, BelowPrompt, Dashboard, TurnEnd, Working, type Area, type Widget, type WidgetContext, type WidgetInit } from './ui/areas.js'
export type { Step } from './installer.js'
export type { SlashCommand } from './jobs/slash-command.js'
export type { AddedTool } from './jobs/tool.js'
export { AgentFile, AgentFolder, type Agent, type AgentDefinition, type AgentMod, type CatalogAnswer, type Color, type Effort, type File, type Folder, type Hook, type HookCommand, type HookEvent, type Instructions, type Listed, type Project, type SkillDefinition, type Tool } from './agent.js'
export type { AgentSettings } from './harness.js'
export type { BoundKey, LinkedRules, Plugin, PluginChange, PluginSource, SettingChange, TextFile } from './plugins.js'
export { Session, type AnswerOptions, type BeforeMethods, type Surface, type Listener, type ListenerTime, type OnMethods, type ReadOptions, type RecordPart, type Refusal, type SearchOptions, type ListOptions, type JsonValue, type HarnessCapabilities, type HarnessChange, type HarnessRunning, type HarnessQuestion, type QuestionAnswer, type HeldSession, type SessionFacts, type PlacedChange, type ChangePage, type Model, type LaunchIntent, type LaunchSpec, type Mail, type MailContext, type SessionSend, type SendReceipt, type CommandRunsAt, type Sessions, type CurrentSession, type Placement, type ProjectSetup, type SessionStartAsked, type SessionStarted, type SessionEnded, type ModelChange, type CwdChange, type DirectoryAdd, type Worktree, type Notification, type Elicitation, type ElicitationResponse, type McpServer, type PermissionUpdate, type PermissionCheck, type PermissionRequest, type PermissionDenial, type BatchedCall, type ToolBatch, type Todo, type ReplyDisplay, type Offer, type SubagentOwner, type SessionStart, type ToolCallArgs, type Usage, type RateLimit, type CommandRun, type CommandRunAnswer, type ProcessStatus, type SessionProcess, type Job as SessionJob, type ProcessRunner, type ReleasePolicy, type SessionEvent, type SessionPart } from './session/session.js'
export { AgentId, DeviceId, HarnessId, MailId, MessageId, NativeId, ProcessId, Sequence, SessionId, SubagentId, type HarnessRef } from './ids.js'
export type { Attributes, Request } from './telemetry.js'
export type { Context } from './session/context/context.js'
export type { Turn } from './session/context/turn/turn.js'
export type { Device } from './session/context/turn/device.js'
export type { Message, MessageType } from './session/context/turn/message/message.js'
export { Prompt, type Image } from './session/context/turn/message/prompt.js'
export { Command } from './session/context/turn/message/command.js'
export { Note } from './session/context/turn/message/note.js'
export { Reply } from './session/context/turn/message/reply.js'
export { ToolCall } from './session/context/turn/message/tool-call.js'
export { ToolResult } from './session/context/turn/message/tool-result.js'
export { Skill } from './session/context/turn/message/skill.js'
export { InstructionFile } from './session/context/turn/message/instruction-file.js'
export { AttachedFile, type AttachmentType } from './session/context/turn/message/attached-file.js'
export { Notice } from './session/context/turn/message/notice.js'
export { Channel, Engine, Person, Schedule, Sdk, type Sender, type SenderType } from './session/context/turn/message/sender.js'
export { Subagent, type SubagentStatus } from './session/subagent.js'
export { artifactColors, artifactPage, artifactsIn, optionsOf, wordsOf, type ArtifactId, type ArtifactMessage, type OptionsFile, type ArtifactTheme, type ArtifactThemeMessage, type ArtifactType } from './artifacts.js'
export { describe, open, references, timeLabel, type FoundReference, type Opened, type Reference, type ReferenceKind } from './references.js'
export { longestMs } from './runtime/deadline.js'
export { notInstalled } from './runtime/dependencies.js'
export { messageOf } from './utils/text.js'
