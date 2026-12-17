import type {
  AskOptions,
  CmodDependencies,
  CmodInterfaces,
  ConfigRow as ClaudeConfigRow,
  FsStatOptions,
  HookStream,
  HttpInit,
  HttpResponse,
  ModelCompleteOptions,
  ModelCompleteRequest,
  ModelCompleteResult,
  ProcessRunInit,
  ProcessRunResult,
  ProcessSpawnChunk,
  ProcessSpawnRequest,
  ProcessSpawnResult,
  Settings,
} from 'claude-code'
import { checkHotkeys, type Hotkey, type HotkeyInit, type Hotkeys } from './hotkeys.js'
import { checkSteps, type Step } from './installer.js'
import { checkOptions, type Option, type Options, type OptionValues } from './options.js'
import { bound } from './runtime/bound.js'
import type { Device } from './session/context/turn/device.js'
import { Mod as modSender } from './session/context/turn/message/sender.js'
import type { BeforeMethod, CommandRun, CommandRunAnswer, HarnessRunning, Job as SessionJob, JsonValue, LaunchIntent, OnMethod, ProcessRunner, ProcessStatus, ReleasePolicy, SessionEnd, Sessions, SessionStart, TaskStartArgs } from './session/session.js'
import type { Widget, WidgetInit } from './ui/areas.js'
import type { Page, PageInit, Pane, PaneInit, View, ViewInit } from './ui/panes.js'
import type { Resource, ResourceInit } from './ui/resources.js'
import type { Kind, Style, StyleInit } from './ui/styles.js'
import type { Matcher } from './utils/matcher.js'
import type { Subscription } from './utils/subscription.js'

export type { Subscription }

export type { AskOptions, HttpResponse, ModelCompleteOptions, ModelCompleteRequest, ModelCompleteResult, ProcessRunResult, Settings }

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

export type AgentInfo = { readonly name: string; readonly description: string; readonly path?: string; readonly metadata: Metadata; readonly error?: string }

export type SkillInfo = { readonly name: string; readonly description: string; readonly path: string; readonly metadata: Metadata; readonly error?: string }

type SessionWire = { id: string; title: string; color?: string; project: string; cwd: string; repository?: string; repositoryUrl?: string; root?: string; model: string; startedAt: string; lastAt: string; harness: string; parent?: string; isHeadless: boolean; metadata: Record<string, JsonValue>; forkedFrom?: string; isRunning: boolean; agentType?: string; effort?: string; visitedAt?: string; device?: { id: string; name: string }; process?: { id?: string; pid: number; startedAt: string; status?: ProcessStatus; statusSince?: string; jobs?: readonly SessionJob[]; hasBackgroundWork?: boolean; runner?: ProcessRunner; isOwned?: boolean }; release?: Partial<ReleasePolicy>; waitingFor?: { dialog: string; tool?: string; input?: Record<string, unknown>; question?: string }; contextPercent?: number; lastTurn?: { reason: 'answered' | 'stopped' | 'failed'; at: string; failure?: string; reply?: string }; openCall?: { tool: string; summary: string }; end?: SessionEnd }

export type BoardActor = { actor: string; principal: string; profile: string | null }

export type BoardAttachment = { id: string; name: string; type: string; size: number }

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
  task?: Record<string, JsonValue>
}

export type BoardPost = string | { text: string; labels?: Record<string, string>; noSync?: boolean; id?: string; attachments?: (string | BoardAttachment)[] }

export type BoardReply = string | { text: string; labels?: Record<string, string>; noSync?: boolean; id?: string; attachments?: (string | BoardAttachment)[]; after?: string }

export type BoardFilters = { channel?: string; label?: Record<string, string> | string[]; [filter: string]: JsonValue | undefined }

export type BoardThread = { message: BoardMessage; replies: BoardMessage[]; cursor: string }

export type BoardThreads = { threads: { message: BoardMessage; replies: number; last: BoardMessage | null }[]; cursor: string; older: string | null; unreached?: string[] }

export type BoardEvent = { cursor: string; type: string; createdAt: string; payload: Record<string, JsonValue>; message?: BoardMessage; actor: { id: string; kind: string; handle: string; name: string; avatar: string | null } }

export type BoardEvents = { events: BoardEvent[]; cursor: string; unreached?: string[] }

export type BoardChange = { holder: string; seq: number }

export type BoardWrite = { session: string; action: 'post' | 'reply' | 'edit'; target: string; text: string; labels?: Record<string, string> }

export type BoardWriteAnswer = { text?: string; labels?: Record<string, string> } | { refuse: string }

export type BoardWriteListener = (write: BoardWrite, signal: AbortSignal) => BoardWriteAnswer | void | Promise<BoardWriteAnswer | void>

export type BoardClaim = { task: BoardMessage; epoch: number; token: string; until: string }

export type BoardTaskOptions = { needs?: string[]; for?: string | null; claim?: boolean; lease?: number; token?: string }

export type BoardTasks = { tasks: BoardMessage[]; cursor: string | null; [field: string]: JsonValue | BoardMessage[] | null | undefined }

export type BoardInboxItem = { id: string; [field: string]: JsonValue }

export type BoardInboxPage = { items: BoardInboxItem[]; older: string | null; [field: string]: JsonValue }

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

export type BoardThreadsQuery = BoardFilters & { limit?: number; before?: string }

export type BoardTaskInput = string | ({ text?: string; labels?: Record<string, string>; noSync?: boolean; id?: string; attachments?: (string | BoardAttachment)[] } & BoardTaskOptions)

export type BoardTasksQuery = { channel?: string; state?: string; owner?: string; for?: string; needs?: string; label?: Record<string, string> | string[]; limit?: number; cursor?: string; latest?: boolean }

export type BoardClaimTarget = string | { channel: string; label?: Record<string, string> | string[]; from?: string[]; wait?: number; lease?: number; token?: string }

export type BoardEventsQuery = BoardFilters & { after?: string; wait?: number; all?: boolean; last?: number }


export type BoardChannelRule = { channels: string[]; labels: string[] }

export type BoardChannel = { path: string; lastIndex?: number; messages?: number; threads?: number; rules?: BoardChannelRule[] }

export type BoardChannels = { channels: BoardChannel[]; cursor: string | null; unreached?: string[] }

export type BoardChannelsQuery = { prefix?: string; limit?: number; after?: string }

export type BoardChannelOptions = { rules?: BoardChannelRule[] }

export type BoardInboxQuery = { unread?: boolean; read?: boolean; snoozed?: boolean; label?: Record<string, string> | string[]; before?: string; limit?: number }


declare module 'claude-code' {
  interface CmodInterfaces {
    'cmod/Board': {
      methods: {
        upload(as: string | null, file: { data: string; name: string; type?: string }): BoardAttachment
        download(as: string | null, id: string): BoardAttachment & { data: string }
        post(as: string | null, channel: string, input: BoardPost): BoardMessage
        reply(as: string | null, id: string, input: BoardReply): BoardMessage
        edit(as: string | null, id: string, text: string, options?: { revision?: number }): { ok: true }
        label(as: string | null, id: string, change: { set?: Record<string, string>; unset?: string[]; if?: Record<string, string | null> }): { ok: true }
        react(as: string | null, id: string, emoji: string, options?: { remove?: boolean }): { ok: true }
        schedule(as: string | null, target: string | { re: string }, input: BoardSchedule): BoardScheduleView
        schedules(as: string | null, query?: BoardSchedulesQuery): BoardScheduleView[]
        cancelSchedule(as: string | null, id: string): { schedule: BoardScheduleView; canceled: boolean }
        pauseSchedule(as: string | null, id: string): BoardScheduleView
        resumeSchedule(as: string | null, id: string): BoardScheduleView
        thread(as: string | null, id: string, range?: { after?: string; limit?: number }): BoardThread
        threads(as: string | null, query?: BoardThreadsQuery): BoardThreads
        channels(as: string | null, query?: BoardChannelsQuery): BoardChannels
        createChannel(as: string | null, path: string, options?: BoardChannelOptions): { channel: BoardChannel; created: boolean }
        renameChannel(as: string | null, path: string, to: string): BoardChannel
        archiveChannel(as: string | null, path: string): BoardChannel
        unarchiveChannel(as: string | null, path: string): BoardChannel
        deleteChannel(as: string | null, path: string): { ok: true }
        tasksCreate(as: string | null, target: string | { re: string }, input?: BoardTaskInput): { task: BoardMessage; claim?: BoardClaim }
        tasksList(as: string | null, query?: BoardTasksQuery): BoardTasks
        tasksClaim(as: string | null, target: BoardClaimTarget, options?: { lease?: number; token?: string }): BoardClaim | null
        tasksRenew(as: string | null, id: string, proof: { epoch: number; token: string }, lease?: number): BoardClaim | null
        tasksComplete(as: string | null, id: string, proof: { epoch: number; token: string }, result?: string): BoardMessage
        tasksFail(as: string | null, id: string, proof: { epoch: number; token: string }, reason: string): BoardMessage
        tasksBlock(as: string | null, id: string, reason: string, options?: { kind?: string; proof?: { epoch: number; token: string } }): BoardMessage
        tasksUnblock(as: string | null, id: string): BoardMessage
        tasksCancel(as: string | null, id: string, reason: string): BoardMessage
        tasksAssign(as: string | null, id: string, actor: string | null): BoardMessage
        poll(as: string | null, query?: BoardEventsQuery): BoardEvents
        inboxItems(as: string | null, query?: BoardInboxQuery): BoardInboxPage
        inboxMark(as: string | null, id: string, options?: { unread?: boolean }): BoardInboxItem
        inboxSnooze(as: string | null, id: string, until: string | null): BoardInboxItem
        inboxFollow(as: string | null, target: string | { channel?: string; id?: string }): Record<string, JsonValue>
      }
      events: { Change: BoardChange; Event: BoardEvent; Post: BoardWrite }
    }
    'cmod/Sessions': {
      methods: {
        sessions(scope?: { project?: string; everyProject?: boolean; running?: boolean; since?: string; metadata?: Record<string, JsonValue> }):SessionWire[]
        session(session: string): SessionWire
        search(text: string, options?: { project?: string; everyProject?: boolean; running?: boolean; since?: string; metadata?: Record<string, JsonValue>; limit?: number; before?: { session: string; id: string }; record?: { session?: string; task?: string; turn?: string; context?: number; isAgent?: true } }): unknown[]
        read(session: string, part: 'messages' | 'turns' | 'contexts' | 'tasks' | 'goal' | 'usage' | 'state' | 'mail', options?: { project?: string; task?: string; turn?: string; context?: number; after?: string; last?: number; all?: true; exports?: string[] }): unknown
        export(session: string, to: { path: string; since?: string }, context?: { project?: string; caller?: string }): { cursor: string }
        import: (from: { paths: string[]; cwd?: string; id?: string; title?: string }, context?: { project?: string; caller?: string }) => { session: string }
        send(session: string, message: { type: 'prompt' | 'note'; text: string; as?: 'person'; from?: { session: string; title: string }; replyTo?: number }, context?: { project?: string; caller?: string; task?: string }): { id?: number; state: 'queued' | 'delivered' }
        abort(session: string, input: { turn?: string } | null, context?: { project?: string; caller?: string; task?: string }): void
        end(session: string, input: { message?: string } | null, context?: { project?: string; caller?: string }): void
        startTask(session: string, task: TaskStartArgs, context?: { project?: string; caller?: string }): { id: string; title: string; openedBy: string; openedAt: string; agentType?: string; model?: string; forkedFrom?: string; isBackground?: true }
        start(task: SessionStart): ReturnType<CmodInterfaces['cmod/Sessions']['methods']['session']>
        update(session: string, input: { title?: string; color?: string; metadata?: JsonValue | null; release?: Partial<ReleasePolicy> | null; repositoryUrl?: string | null; tools?: string[] | null; agentTypes?: string[] | null; skills?: string[] | null }, context?: { project?: string; caller?: string; task?: string }): void
        open(session: string, input?: null, context?: { project?: string; caller?: string }): { id: string; pid: number; startedAt: string; status: ProcessStatus; statusSince?: string; jobs: readonly SessionJob[]; hasBackgroundWork: boolean; runner: ProcessRunner; isOwned: boolean }
        release(session: string, input?: null, context?: { project?: string; caller?: string }): void
        callTool(session: string, call: { name: string; input: Record<string, unknown> }, context?: { project?: string; caller?: string }): unknown
        usage(session: string, input: null, context?: { project?: string; caller?: string; task?: string }): { model: string; contextWindow: { tokenCount?: number; size?: number; percent?: number } }
        surfaces(session: string, input: null, context?: { project?: string; caller?: string; task?: string }): ('terminal' | 'desktop' | 'mobile' | 'vscode')[]
        visit(session: string, at?: string): void
        repository(folder: string): { repository?: string; repositoryUrl?: string; root?: string; isGuarded?: true } | null
        delete(session: string, input?: null, context?: { project?: string; caller?: string }): void
      }
      events: { Change: { readonly session: string; readonly part: 'visit' | 'running' | 'tasks' | 'goal' | 'status' | 'title' | 'metadata' | 'deleted' | 'messages' | 'indexed' | 'mail' | 'release'; readonly data?: SessionWire; readonly status?: Pick<SessionWire, 'process' | 'waitingFor' | 'contextPercent' | 'lastTurn' | 'openCall'> } }
    }
    'cmod/Harness': {
      methods: {
        capabilities(): { harness: string; canFork: boolean; canResume: boolean }
        stop(native: string): { isStopped: boolean }
        list(): HarnessRunning[]
        launch(intent: LaunchIntent): { program: string; args: string[]; env: Record<string, string>; cwd: string; isDetached?: boolean }
        fork(source: string, options?: { at?: string; native?: string }): string
        agentType(name: string, cwd: string): Record<string, JsonValue> | null
        exportSession(native: string, to: { path: string; since?: string }): { cursor: string }
        importSession(from: { paths: string[]; cwd?: string; native?: string; title?: string }): { native: string }
        readExports(exports: string[], part: 'messages' | 'turns' | 'contexts' | 'tasks' | 'goal' | 'usage' | 'state', options?: { project?: string; task?: string; turn?: string; context?: number; after?: string; last?: number; around?: string; surrounding?: number; all?: true }): unknown
      }
      events: { Change: { readonly native: string; readonly part: 'discovered' | 'messages' | 'status' | 'ended' | 'running' } }
    }
    'cmod/Store': {
      methods: { changed(part: 'plugins' | 'widgets' | 'buildFailures' | 'preferences' | 'links' | 'pluginsOff'): void }
      events: { Change: { readonly part: 'plugins' | 'widgets' | 'buildFailures' | 'preferences' | 'links' | 'pluginsOff' } }
    }
    'cmod/Programs': {
      methods: {
        changed(mod: string, program: string): void
        running(mod: string, program: string): boolean
        fetch(mod: string, program: string, request: { method: string; path: string; headers: Record<string, string>; body?: string }): { status: number; text: string }
        devices(mod: string, program: string): { id: string; name: string }[]
        forward(mod: string, program: string, device: string): { url: string; socketPath?: string }
      }
      events: { Change: { readonly mod: string; readonly program: string } }
    }
    'cmod/Files': {
      methods: {
        find(patterns: string[]): { path: string; name?: string; description?: string; body?: string; metadata: Record<string, JsonValue>; data: Record<string, JsonValue>; error?: string; errorLine?: number }[]
        read(path: string): { metadata: Record<string, JsonValue>; signature: string }
        write(path: string, mod: string, value: JsonValue | null, signature: string): { isWritten: boolean }
      }
      events: {}
    }
    'cmod/Devices': {
      methods: {
        devices(): { id: string; name: string; address?: string }[]
        send(device: string, message: unknown): void
      }
      events: { Change: { readonly device: string }; Message: { readonly device: string; readonly message: unknown } }
    }
    'cmod/Repository': {
      methods: {
        list(prefix: string): { name: string; size: number; etag: string }[]
        read(name: string, into: { path: string; range?: { position: number; length: number } }): void
        write(name: string, from: { path: string; ifAbsent?: boolean }): void
        delete(names: string[]): void
      }
      events: {}
    }
    'cmod/Terminal': {
      methods: {
        screen(session: string): string
        press(session: string, keys: string): void
        show(session: string, place: 'focus' | 'peek' | 'tab' | 'right' | 'down' | 'hide'): void
      }
      events: { Shown: { readonly session: string; readonly place: 'focus' | 'peek' | 'tab' | 'right' | 'down' | 'hide' }; Pressed: { readonly session: string } }
    }
    'cmod/Providers': {
      methods: {}
      events: { Change: { readonly interface: string; readonly device: { id: string; name: string } } }
    }
    'cmod/ComputerViews': {
      methods: {
        views(): { mod: string; id: string; title: string }[]
        draw(id: string, at: { columns: number; surface: 'terminal' | 'desktop' | 'mobile' | 'vscode' | 'browser' | 'herdr' }): unknown
        press(handler: number, input: { surface: 'terminal' | 'desktop' | 'mobile' | 'vscode' | 'browser' | 'herdr'; key?: string; value?: string; kind?: 'change' | 'submit'; link?: { href: string } }): void
      }
      events: { Redraw: { readonly id: string }; Notify: { readonly id: string; readonly title: string; readonly text: string }; Change: Record<never, never> }
    }
    'cmod/UI': {
      methods: {
        widgets(session: string): { mod: string; id: string; areas: ('abovePrompt' | 'belowPrompt' | 'working' | 'turnEnd' | 'dashboard')[] }[]
        views(session: string): { mod: string; id: string; title: string }[]
        pages(session: string): { mod: string; id: string; title: string }[]
        draw(session: string, part: { mod: string; id: string }, at: { columns: number; surface: 'terminal' | 'desktop' | 'mobile' | 'vscode' | 'browser' | 'herdr' }): unknown
        press(session: string, handler: number, input: { surface: 'terminal' | 'desktop' | 'mobile' | 'vscode' | 'browser' | 'herdr'; key?: string; value?: string; kind?: 'change' | 'submit'; link?: { href: string } }): void
        open(session: string, part: { mod: string; id: string }): void
        close(session: string, part: { mod: string; id: string }): void
        readResource(session: string, uri: string): { contents: { uri: string; mimeType: string; text: string; _meta?: { ui?: { csp?: object; permissions?: object; prefersBorder?: boolean } } }[] }
        show(session: string, client: string, parts: { mod: string; id: string }[], options?: { isHost?: boolean }): void
      }
      events: { Change: { readonly session: string; readonly part: 'widgets' | 'views' | 'pages' } | { readonly session: string; readonly part: 'resources'; readonly uri: string }; Redraw: { readonly session: string; readonly mod: string; readonly id: string }; Open: { readonly session: string; readonly mod: string; readonly id: string; readonly isAsked?: true }; Close: { readonly session: string; readonly mod: string; readonly id: string }; Notify: { readonly session: string; readonly mod: string; readonly id: string; readonly title: string; readonly text: string } }
    }
  }
}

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

export type Provided<Name extends InterfaceName> = Subscription & {
  readonly ready: Promise<void>
  tell<Event extends keyof EventsOf<Name> & string>(event: Event, payload: EventsOf<Name>[Event]): void
  ask<Event extends keyof EventsOf<Name> & string>(event: Event, payload: EventsOf<Name>[Event]): Promise<unknown[]>
}

export type InterfaceProvider<Name extends InterfaceName> = { readonly mod: string; readonly program?: string; readonly device: { readonly id: string; readonly name: string } } & {
  readonly [Method in keyof MethodsOf<Name>]: MethodsOf<Name>[Method] extends (...args: infer Args) => infer Result ? (...args: Args) => Promise<Awaited<Result>> : never
} & { readonly [Event in keyof EventsOf<Name> & string as `on${Event}`]: ProviderOn<EventsOf<Name>[Event]> } & { readonly [Event in keyof EventsOf<Name> & string as `before${Event}`]: ProviderBefore<EventsOf<Name>[Event]> }

export type Imports = {
  readonly sessions: Sessions
  readonly commands: {
    list(): Promise<CommandInfo[]>
    run(name: string, args?: string): Promise<CommandRunResult>
    readonly beforeRun: BeforeMethod<CommandRun, CommandRunAnswer>
    readonly onRun: OnMethod<CommandRun>
  }
  readonly tools: { list(): Promise<ToolInfo[]>; onChange(listener: () => unknown): Subscription }
  readonly agents: { list(): Promise<AgentInfo[]>; onChange(listener: () => unknown): Subscription }
  readonly skills: { list(): Promise<SkillInfo[]>; onChange(listener: () => unknown): Subscription }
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
  readonly device: { read(): Promise<Device> }
  readonly clipboard: { write(text: string): Promise<void> }
  readonly mods: { isLoaded(name: string): Promise<boolean> }
  readonly board: {
    upload(file: { data: Uint8Array; name: string; type?: string }): Promise<BoardAttachment>
    download(id: string): Promise<BoardAttachment & { data: Uint8Array }>
    post(channel: string, input: BoardPost): Promise<BoardMessage>
    reply(id: string, input: BoardReply): Promise<BoardMessage>
    edit(id: string, text: string, options?: { revision?: number }): Promise<{ ok: true }>
    label(id: string, change: { set?: Record<string, string>; unset?: string[]; if?: Record<string, string | null> }): Promise<{ ok: true }>
    react(id: string, emoji: string, options?: { remove?: boolean }): Promise<{ ok: true }>
    schedule(target: string | { re: string }, input: BoardSchedule): Promise<BoardScheduleView>
    schedules(query?: BoardSchedulesQuery): Promise<BoardScheduleView[]>
    cancelSchedule(id: string): Promise<{ schedule: BoardScheduleView; canceled: boolean }>
    pauseSchedule(id: string): Promise<BoardScheduleView>
    resumeSchedule(id: string): Promise<BoardScheduleView>
    thread(id: string, range?: { after?: string; limit?: number }): Promise<BoardThread>
    threads(query?: BoardThreadsQuery): Promise<BoardThreads>
    channels(query?: BoardChannelsQuery): Promise<BoardChannels>
    createChannel(path: string, options?: BoardChannelOptions): Promise<{ channel: BoardChannel; created: boolean }>
    renameChannel(path: string, to: string): Promise<BoardChannel>
    archiveChannel(path: string): Promise<BoardChannel>
    unarchiveChannel(path: string): Promise<BoardChannel>
    deleteChannel(path: string): Promise<{ ok: true }>
    readonly tasks: {
      create(target: string | { re: string }, input?: BoardTaskInput): Promise<{ task: BoardMessage; claim?: BoardClaim }>
      list(query?: BoardTasksQuery): Promise<BoardTasks>
      claim(target: BoardClaimTarget, options?: { lease?: number; token?: string }): Promise<BoardClaim | null>
      renew(claim: BoardClaim, lease?: number): Promise<BoardClaim | null>
      complete(claim: BoardClaim, result?: string): Promise<BoardMessage>
      fail(claim: BoardClaim, reason: string): Promise<BoardMessage>
      block(target: string | BoardClaim, reason: string, options?: { kind?: string }): Promise<BoardMessage>
      unblock(id: string): Promise<BoardMessage>
      cancel(id: string, reason: string): Promise<BoardMessage>
      assign(id: string, actor: string | null): Promise<BoardMessage>
    }
    readonly inbox: {
      items(query?: BoardInboxQuery): Promise<BoardInboxPage>
      mark(id: string, options?: { unread?: boolean }): Promise<BoardInboxItem>
      snooze(id: string, until: string | null): Promise<BoardInboxItem>
      follow(target: string | { channel?: string; id?: string }): Promise<Record<string, JsonValue>>
    }
    poll(query?: BoardEventsQuery): Promise<BoardEvents>
    onEvent: ProviderOn<BoardEvent>
    beforePost: {
      (listener: BoardWriteListener, options?: ProviderListenOptions): Subscription
      (matcher: Matcher<BoardWrite>, listener: BoardWriteListener, options?: ProviderListenOptions): Subscription
    }
  }
  provide<Name extends InterfaceName>(name: Name, methods: Partial<InterfaceMethods<Name>>): Provided<Name>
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
  onChange: (listener) => bound().agents.onChange(listener),
}

export const skills: Imports['skills'] = {
  list: () => bound().skills.list(),
  onChange: (listener) => bound().skills.onChange(listener),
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

export const board: Imports['board'] = {
  upload: (file) => bound().board.upload(file),
  download: (id) => bound().board.download(id),
  post: (channel, input) => bound().board.post(channel, input),
  reply: (id, input) => bound().board.reply(id, input),
  edit: (id, text, options) => bound().board.edit(id, text, options),
  label: (id, change) => bound().board.label(id, change),
  react: (id, emoji, options) => bound().board.react(id, emoji, options),
  schedule: (target, input) => bound().board.schedule(target, input),
  schedules: (query) => bound().board.schedules(query),
  cancelSchedule: (id) => bound().board.cancelSchedule(id),
  pauseSchedule: (id) => bound().board.pauseSchedule(id),
  resumeSchedule: (id) => bound().board.resumeSchedule(id),
  thread: (id, range) => bound().board.thread(id, range),
  threads: (query) => bound().board.threads(query),
  channels: (query) => bound().board.channels(query),
  createChannel: (path, options) => bound().board.createChannel(path, options),
  renameChannel: (path, to) => bound().board.renameChannel(path, to),
  archiveChannel: (path) => bound().board.archiveChannel(path),
  unarchiveChannel: (path) => bound().board.unarchiveChannel(path),
  deleteChannel: (path) => bound().board.deleteChannel(path),
  tasks: {
    create: (target, input) => bound().board.tasks.create(target, input),
    list: (query) => bound().board.tasks.list(query),
    claim: (target, options) => bound().board.tasks.claim(target, options),
    renew: (claim, lease) => bound().board.tasks.renew(claim, lease),
    complete: (claim, result) => bound().board.tasks.complete(claim, result),
    fail: (claim, reason) => bound().board.tasks.fail(claim, reason),
    block: (target, reason, options) => bound().board.tasks.block(target, reason, options),
    unblock: (id) => bound().board.tasks.unblock(id),
    cancel: (id, reason) => bound().board.tasks.cancel(id, reason),
    assign: (id, actor) => bound().board.tasks.assign(id, actor),
  },
  inbox: {
    items: (query) => bound().board.inbox.items(query),
    mark: (id, options) => bound().board.inbox.mark(id, options),
    snooze: (id, until) => bound().board.inbox.snooze(id, until),
    follow: (target) => bound().board.inbox.follow(target),
  },
  poll: (query) => bound().board.poll(query),
  onEvent: ((...args: Parameters<Imports['board']['onEvent']>) => bound().board.onEvent(...(args as [never, never]))) as Imports['board']['onEvent'],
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
}

export const clipboard: Imports['clipboard'] = {
  write: (text) => bound().clipboard.write(text),
}

export const mods: Imports['mods'] = {
  isLoaded: (name) => bound().mods.isLoaded(name),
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
export type { Tool } from './jobs/tool.js'
export { Session, type AnswerOptions, type BeforeMethods, type Surface, type Listener, type ListenerTime, type OnMethods, type ReadOptions, type RecordPart, type Refusal, type SearchOptions, type ListOptions, type JsonValue, type HarnessCapabilities, type HarnessChange, type HarnessRunning, type LaunchIntent, type LaunchSpec, type Mail, type SessionSend, type SendReceipt, type CommandRunsAt, type Sessions, type CurrentSession, type Placement, type ProjectSetup, type SessionStartAsked, type SessionStarted, type SessionEnded, type ModelChange, type CwdChange, type DirectoryAdd, type Worktree, type Notification, type Elicitation, type ElicitationResponse, type McpServer, type PermissionUpdate, type PermissionCheck, type PermissionRequest, type PermissionDenial, type BatchedCall, type ToolBatch, type Todo, type ReplyDisplay, type Offer, type SubagentOwner, type SessionStart, type ToolCallArgs, type Usage, type RateLimit, type CommandRun, type CommandRunAnswer, type ProcessStatus, type SessionProcess, type Job as SessionJob, type ProcessRunner, type ReleasePolicy, type SessionEvent, type SessionPart } from './session/session.js'
export { AgentId, DeviceId, HarnessId, MailId, MessageId, NativeId, ProcessId, Sequence, SessionId, SubagentId, type HarnessRef } from './ids.js'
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
export { longestMs } from './runtime/deadline.js'
export { notInstalled } from './runtime/dependencies.js'
export { messageOf } from './utils/text.js'
