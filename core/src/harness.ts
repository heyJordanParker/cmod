import type { ModDefinition } from './mod.js'
import type { Options } from './options.js'
import type { TerminalVariables } from './records.js'
import type { Device } from './session/context/turn/device.js'
import { settledAfterAbort } from './runtime/deadline.js'
import { createLifecycle, readPlugin, type Lifecycle, type ServeCmodPlugin } from './runtime/lifecycle.js'
import type { PermissionRoutes } from './runtime/permission-check.js'
import type { AgentInfo, AskOptions, CommandInfo, ElementTable, PaneCloseArgs, PaneOpenArgs, RenderElement, RenderSurface, ResolveInput, ToastOptions, UiCopyArgs, UiCopyResult, UiFocusArgs, UiFocusResult, UiLogOptions, UiOpenResult, UiPane, UiScrollArgs, UiScrollResult as UiScrollReply } from './ui/types.js'
import { hotkeyCommand } from './records.js'
import type { AgentOfferInput, AgentOfferResult, AgentSpawnInput, AgentSpawnResult as AgentSpawnAnswer, ClassicHookEvent, ClassicHookInputs, ClassicResultOf, CommandDescribeInput, CommandDescribeResult, CommandPresentation, CommandRunInput, PromptAttachmentInput, PromptAttachmentResult, PromptContextInput, PromptContextResult, PromptSubmitInput, PromptSubmitResult as PromptSubmitAnswer, SessionAppendInput, SessionAppendResult as SessionAppendAnswer, SessionCompactInput, SessionCompactResult, SessionEndInput, SessionEndResult, SessionMeasureInput, SessionMeasureResult, SessionReceiveInput, SessionReceiveResult, SessionStartInput, SessionStartResult, SkillPromptInput, SkillPromptResult, ToolCallEnvelope, ToolCallInput, ToolCallResult as ToolCallAnswer, ToolCheckInput, ToolCheckResult, ToolOfferInput, ToolOfferResult, TurnCompleteInput, TurnCompleteResult, TurnStartInput, TurnStartResult, TurnStepInput, UiPressResult, UiScrollInput, UiScrollResult } from './events.js'
import type { Frozen, PaneCloseInput, RenderInput, UiPressArgument } from './ui/types.js'
export type { ClassicHookEvent, ClassicHookInputs, CommandPresentation, SessionCompactResult }

export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue }

export type PluginOptions = Readonly<Record<string, string | number | boolean | readonly string[]>>

export type Timer = { cancel(): void }

export type HookStream<Chunk, Result> = AsyncGenerator<Chunk, Result> & { readonly result: Promise<Result> }

export type HookBudget = { readonly ms: 10000 | 40000; readonly catchMs: 1000 | 15000; readonly lingerMs: 5000 }

export type ProcessRunInit = { cwd?: string; env?: Record<string, string>; stdin?: string; timeoutMs?: number; terminal?: true; sandbox?: true }

export type ProcessRunResult = { exitCode: number; stdout: string; stderr: string; isStdoutTruncated: boolean; isStderrTruncated: boolean }

export type ProcessSpawnRequest = { argv: readonly string[]; cwd?: string; env?: Record<string, string>; input?: string; sandbox?: true }

export type ProcessSpawnChunk = { stream: 'stdout' | 'stderr'; text: string }

export type ProcessSpawnResult = { code: number | null; signal: string | null }

export type FsEntry = { name: string; kind: 'file' | 'dir' | 'other'; size: number; mtimeMs: number; isLink: boolean }

export type FsStat = { kind: 'file' | 'dir' | 'other'; size: number; mtimeMs: number; isLink: boolean; realPath?: string; version?: number }

export type FsStatOptions = { resolve: boolean }

export type HttpInit = {
  method?: string
  headers?: Record<string, string>
  body?: string | Uint8Array | Record<string, unknown>
  compress?: 'gzip' | 'br' | 'zstd'
  auth?: string
  socketPath?: string
  timeoutMs?: number
  redirect?: 'follow' | 'manual'
}

export type HttpResponse = { status: number; ok: boolean; headers: Record<string, string>; text: string; isStreaming?: true; sendIndex?: number }

export type Settings = Readonly<Record<string, unknown>>

export type SettingsReadArgs = { source?: 'user' | 'project' | 'local' | 'flag' | 'policy' }

export type ConfigRow = {
  key: string
  label: string
  description?: string
  kind: 'boolean' | 'choice' | 'text' | 'number'
  value: boolean | string | number | readonly string[]
  options?: readonly string[]
  provider: { plugin: string }
  isLocked: boolean
}

export type SkillSource = 'userSettings' | 'projectSettings' | 'policySettings' | 'plugin' | 'built-in' | 'mcp' | 'syncedSkills' | (string & {})

export type ContextBreakdown = {
  readonly agents: readonly { readonly agentType: string; readonly source: string }[]
  readonly skills?: { readonly skillFrontmatter: readonly { readonly name: string; readonly source: SkillSource; readonly pluginName?: string }[] }
}

export type SessionUsage = {
  startedAt: number
  context: { tokens?: number; window: number; percent?: number; breakdown?: ContextBreakdown }
  rateLimits: { kind: string; percentUsed: number; resetsAt?: string }[]
  cost?: { usd: number }
}

export type SessionUsageArgs = { breakdown?: 'summary' | 'full'; columns?: number }

export type SessionInfo = { transcriptPath: string; agentType?: string }

export type SessionMessage = { role: 'user' | 'assistant'; text: string; uuid?: string; name?: string; data?: unknown }

export type ContentBlock = { type: string; text?: string; [field: string]: unknown }

export type SessionAppendArgs = { message: { type: 'user' | 'system'; content: ContentBlock[]; name?: `${string}.${string}`; data?: JsonValue }; agentId?: string }

export type SessionAppendResult = { message: { type: 'user' | 'assistant' | 'attachment' | 'system'; name?: string; role?: 'user' | 'assistant'; isMeta?: true; content: ContentBlock[]; data?: unknown }; uuid: string; deny?: undefined } | { deny: string; message?: undefined; uuid?: undefined }

export type SessionSendArgs = { to: string | { sessionId: string } | { agentId: string }; text: string }

export type SessionSendResult = { isDelivered: true; reason?: undefined } | { isDelivered: false; reason: string }

export type PromptSubmitArgs = { text: string; asUser?: true; wait?: boolean; consent?: string }

export type PromptSubmitResult = { text: string; context?: readonly string[]; drop?: undefined } | { drop: string; text?: undefined; context?: undefined }

export type PromptFillArgs = { text: string; mode?: 'replace' | 'append' | 'insert'; cursor?: number }

export type PromptFillResult = { isFilled: boolean; refusal?: 'no_composer' | 'dialog' | 'unanswered' }

export type ModelUsage = Readonly<Record<string, unknown>>

export type ModelTextBlock = { readonly text: string; readonly cache?: true }

export type ModelCompleteRequest = {
  model: string
  prompt: string | readonly ModelTextBlock[] | readonly { readonly role: string; readonly content: unknown }[]
  tools?: readonly Readonly<Record<string, unknown>>[]
  from?: { agentId?: string; upTo?: string }
  system?: string | readonly ModelTextBlock[]
  maxTokens?: number
  effort?: string | number
  schema?: Record<string, unknown>
  thinking?: boolean
  timeoutMs?: number
}

export type ModelCompleteOptions = { signal?: AbortSignal }

export type ModelCompleteResult =
  | { isAnswered: true; text: string; content?: ContentBlock[]; usage: ModelUsage; effort?: string | number; model?: string; isSchemaApplied?: boolean }
  | { isAnswered: false; reason: 'api-error'; status: number | null; error: unknown; usage: ModelUsage; effort?: string | number; model?: string }
  | { isAnswered: false; reason: 'empty-reply' | 'aborted'; usage: ModelUsage; effort?: string | number; model?: string }

export type AgentCallArgs = { tool: string; input: Record<string, unknown>; agentId?: string }

export type AgentCallOptions = { signal?: AbortSignal }

export type ToolCallArgs = { tool: string; [field: string]: unknown }

export type ToolCallResult = { deny: string; result?: undefined } | { result: unknown; deny?: undefined; isError?: undefined; text?: string } | { isError: true; result: unknown; text?: string; deny?: undefined }

export type CommandSpec = {
  name: string
  description: string
  argumentHint?: string
  immediate?: true
  aliases?: readonly string[]
  isHidden?: true
  isTerminalOnly?: true
  isWorkspaceFree?: true
}

export type CommandRunArgs = { command: string; args?: string }

export type CommandRunResult = { text?: string; context?: readonly string[]; isTextDisplayOnly?: true; exitCode?: number; ref?: number }

export type ToolSpec = {
  name: string
  description: string
  inputSchema?: Record<string, unknown>
  isDeferred?: Readonly<Record<string, unknown>> | boolean
  isReadOnly?: true
  isConcurrencySafe?: true
  isDestructive?: true
  runsCode?: true
  searchHint?: string
  whenToUse?: string
  title?: string
}

export type ToolInfo = { name: string; description: string; mcp: boolean; inputSchema?: Record<string, unknown> }

export type AgentSpawnArgs = { prompt: string; description?: string; subagentType?: string; model?: string; name?: string; cwd?: string; parentAgentId?: string }

export type AgentSpawnResult = { model: string; agentId?: string; teammateId?: string; deny?: undefined } | { deny: string; model?: undefined; agentId?: undefined; teammateId?: undefined }

export type CmodCallArgs = { to: string; method: string; input: unknown; caller?: string }

export interface CmodDependencies {}

export interface CmodInterfaces {}

export interface AgentSettings {}

export type ByteRange = { readonly as: 'bytes'; readonly offset: number; readonly length: number }

export type ReadFile = {
  (path: string): Promise<string>
  (path: string, range: ByteRange): Promise<{ readonly base64: string }>
}

export type HarnessSession = {
  readonly plugin: { readonly name: string; readonly root: string }
  readonly process: {
    run(argv: readonly string[], init?: ProcessRunInit): Promise<ProcessRunResult>
    spawn(request: ProcessSpawnRequest): HookStream<ProcessSpawnChunk, ProcessSpawnResult>
    hookEnv(): Promise<Readonly<Record<string, string>>>
  }
  readonly fs: {
    read: ReadFile
    write(path: string, text: string): Promise<void>
    rename(from: string, to: string): Promise<void>
    list(path?: string): Promise<FsEntry[]>
    exists(path: string): Promise<boolean>
    stat(path: string, options?: FsStatOptions): Promise<FsStat>
  }
  readonly http: {
    fetch(url: string, init?: HttpInit): Promise<HttpResponse>
    stream(url: string, init?: HttpInit, options?: { readonly signal?: AbortSignal }): AsyncGenerator<{ readonly text?: string }, HttpResponse>
  }
  readonly settings: { read(args?: SettingsReadArgs): Promise<Settings> }
  readonly config: { list(): Promise<ConfigRow[]> }
  readonly store: {
    get(key: string): Promise<unknown>
    set(key: string, value: unknown): Promise<void>
    delete(key: string): Promise<void>
    keys(): Promise<string[]>
  }
  readonly clock: {
    now(): Promise<number>
    after(ms: number, fn: () => void): Timer
    every(ms: number, fn: () => void): Timer
  }
  readonly session: {
    id(): Promise<string>
    root(): Promise<string>
    cwd(): Promise<string>
    model(): Promise<string>
    usage(args?: SessionUsageArgs): Promise<SessionUsage>
    surfaces(): Promise<readonly RenderSurface[]>
    isInteractive(): Promise<boolean>
    version(): Promise<string>
    info(): Promise<SessionInfo>
    messages(args?: { readonly id?: string; readonly agentId?: string; readonly last?: number; readonly after?: string; readonly name?: string }): Promise<SessionMessage[]>
    append(args: SessionAppendArgs): Promise<SessionAppendResult>
    send(args: SessionSendArgs): Promise<SessionSendResult>
  }
  readonly prompt: {
    submit(args: PromptSubmitArgs): Promise<PromptSubmitResult>
    read(): Promise<{ readonly text: string }>
    fill(args: PromptFillArgs): Promise<PromptFillResult>
  }
  readonly turn: { abort(args: { readonly turnId?: string }): Promise<void> }
  readonly model: { complete(request: ModelCompleteRequest, options?: ModelCompleteOptions): Promise<ModelCompleteResult> }
  readonly command: { register(command: CommandSpec): Promise<{ command: string }>; list(): Promise<readonly CommandInfo[]>; run(args: CommandRunArgs): Promise<CommandRunResult> }
  readonly tool: { register(tool: ToolSpec): Promise<{ tool: string }>; list(): Promise<ToolInfo[]>; call(args: ToolCallArgs): Promise<ToolCallResult> }
  readonly agent: {
    list(): Promise<AgentInfo[]>
    spawn(args: AgentSpawnArgs): Promise<AgentSpawnResult>
    call(args: AgentCallArgs, options?: AgentCallOptions): Promise<ToolCallResult>
  }
  readonly env: {
    home(): Promise<string | undefined>
    dataHome(): Promise<string | undefined>
    cacheHome(): Promise<string | undefined>
    configHome(): Promise<string | undefined>
    browser(): Promise<string | undefined>
    sshConnection(): Promise<string | undefined>
    display(): Promise<string | undefined>
    waylandDisplay(): Promise<string | undefined>
    terminal(): Promise<TerminalVariables>
  }
  readonly device: { read(): Promise<Device> }
  readonly cmod: { call(input: CmodCallArgs): Promise<unknown> }
}

export type HarnessUi = {
  log(text: string, options?: UiLogOptions): void
  warn(id: string, text: string): void
  notice(toolUseId: string, text: string | undefined): void
  toast(text: string, options?: ToastOptions): void
  invalidate(event: string, loop?: { readonly agentId?: string }): void
  ask(question: string, options?: readonly string[] | AskOptions): Promise<string>
  open(pane: PaneOpenArgs): Promise<UiOpenResult>
  close(pane: PaneCloseArgs): Promise<void>
  panes(): Promise<readonly UiPane[]>
  scroll(args: UiScrollArgs): Promise<UiScrollReply>
  copy(args: UiCopyArgs): Promise<UiCopyResult>
  focus(args: UiFocusArgs): Promise<UiFocusResult>
  resolve(e: ResolveInput): ElementTable<RenderSurface>
}

export type ModSession = HarnessSession & { readonly ui: HarnessUi }

export type Fields = Readonly<Record<string, unknown>>

type EngineInputs = {
  'session.start': SessionStartInput
  'session.end': SessionEndInput
  'session.compact': SessionCompactInput
  'session.append': SessionAppendInput
  'session.receive': SessionReceiveInput
  'session.measure': SessionMeasureInput
  'prompt.submit': PromptSubmitInput
  'prompt.context': PromptContextInput
  'prompt.attachment': PromptAttachmentInput
  'skill.prompt': SkillPromptInput
  'turn.start': TurnStartInput
  'turn.step': TurnStepInput
  'turn.complete': TurnCompleteInput
  'tool.offer': ToolOfferInput
  'tool.call': ToolCallInput
  'tool.check': ToolCheckInput
  'agent.offer': AgentOfferInput
  'agent.spawn': AgentSpawnInput
  'command.describe': CommandDescribeInput
  'command.run': CommandRunInput
  'ui.render': RenderInput
  'ui.press': UiPressArgument
  'ui.scroll': UiScrollInput
  'ui.close': PaneCloseInput
  'cmod.call': CmodCallArgs
}

type EngineAnswers = {
  'session.start': SessionStartResult
  'session.end': SessionEndResult
  'session.compact': SessionCompactResult
  'session.append': SessionAppendAnswer
  'session.receive': SessionReceiveResult
  'session.measure': SessionMeasureResult
  'prompt.submit': PromptSubmitAnswer
  'prompt.context': PromptContextResult
  'prompt.attachment': PromptAttachmentResult
  'skill.prompt': SkillPromptResult
  'turn.start': TurnStartResult
  'turn.step': void
  'turn.complete': TurnCompleteResult
  'tool.offer': ToolOfferResult
  'tool.call': ToolCallAnswer
  'tool.check': ToolCheckResult
  'agent.offer': AgentOfferResult
  'agent.spawn': AgentSpawnAnswer
  'command.describe': CommandDescribeResult
  'command.run': CommandRunResult
  'ui.render': RenderElement
  'ui.press': UiPressResult
  'ui.scroll': UiScrollResult
  'ui.close': void
  'cmod.call': { readonly value?: unknown; readonly deny?: string }
}

export type EventInputs = EngineInputs & { readonly [E in ClassicHookEvent as `classic.${E}`]: E extends 'PreToolUse' ? ToolCallEnvelope : ClassicHookInputs[E] }

export type EventAnswers = EngineAnswers & ClassicResultOf

export type Hook = Exclude<ClassicHookEvent, 'PreToolUse'>

export const harnessEvents = {
  sessionStart: ['session.start', 'classic.SessionStart', 'classic.Setup'],
  sessionEnd: ['session.end', 'classic.SessionEnd'],
  compact: ['session.compact', 'classic.PreCompact', 'classic.PostCompact'],
  messageAppend: ['session.append'],
  mail: ['session.receive'],
  measure: ['session.measure'],
  prompt: ['prompt.submit', 'classic.UserPromptSubmit'],
  promptContext: ['prompt.context'],
  promptAttachment: ['prompt.attachment'],
  promptExpansion: ['classic.UserPromptExpansion', 'skill.prompt'],
  turnStart: ['turn.start'],
  turnStep: ['turn.step'],
  turnEnd: ['turn.complete', 'classic.Stop', 'classic.StopFailure'],
  toolOffer: ['tool.list', 'tool.offer'],
  toolCall: ['tool.call'],
  toolResult: ['classic.PostToolUse', 'classic.PostToolUseFailure', 'classic.PostToolBatch'],
  permission: ['tool.check', 'classic.PermissionRequest', 'classic.PermissionDenied'],
  agentOffer: ['agent.offer'],
  subagentStart: ['agent.spawn', 'classic.SubagentStart'],
  subagentEnd: ['classic.SubagentStop', 'classic.TeammateIdle'],
  todoCreate: ['classic.TaskCreated'],
  todoComplete: ['classic.TaskCompleted'],
  command: ['command.describe', 'command.run'],
  modelChange: ['classic.PreModelSwitch', 'classic.PostModelSwitch'],
  configChange: ['classic.ConfigChange'],
  directoryAdd: ['classic.DirectoryAdded'],
  instructionsLoad: ['classic.InstructionsLoaded'],
  worktree: ['classic.WorktreeCreate', 'classic.WorktreeRemove'],
  notification: ['classic.Notification'],
  elicitation: ['classic.Elicitation', 'classic.ElicitationResult'],
  call: ['cmod.call'],
} as const

export type HarnessEvents = { readonly [Name in keyof typeof harnessEvents]: (typeof harnessEvents)[Name][number] }

export type HarnessEventName = keyof HarnessEvents

export function harnessEventOf(variant: RoutedEvent): HarnessEventName | 'client' {
  const found = (Object.entries(harnessEvents) as [HarnessEventName, readonly string[]][]).find(([, variants]) => variants.includes(variant))
  return found?.[0] ?? 'client'
}

export type ClientEvent = 'ui.render' | 'ui.press' | 'ui.scroll' | 'ui.close' | 'classic.MessageDisplay'

export type RoutedEvent = HarnessEvents[keyof HarnessEvents] | ClientEvent | `classic.${ClassicHookEvent}`

export type EventInput<N extends RoutedEvent> = N extends keyof EventInputs ? Frozen<EventInputs[N]> : Fields

export type EventAnswer<N extends RoutedEvent> = N extends keyof EventAnswers ? EventAnswers[N] : Fields

export type Caught = { readonly error: { readonly kind: string; readonly message?: string }; readonly called: boolean }

export type EventNext<N extends RoutedEvent> = ((input: EventInput<N>) => Promise<EventAnswer<N>>) & { readonly signal: AbortSignal; readonly origin?: { readonly plugin: string } }

export type EventHandler<Variants extends RoutedEvent> = {
  <N extends Variants>(variant: N, input: EventInput<N>, next: EventNext<N>): Promise<EventAnswer<N>>
  failed<N extends Variants>(variant: N, input: EventInput<N>, next: EventNext<N> & Caught): Promise<EventAnswer<N>>
}

export type ModRuntime = { readonly [Name in keyof HarnessEvents]: EventHandler<HarnessEvents[Name]> } & { readonly client: EventHandler<ClientEvent>; readonly touch: () => void }

export type RuntimeParts = {
  readonly options?: PluginOptions
  readonly permissionRoutes?: () => PermissionRoutes | undefined
  readonly serve?: ServeCmodPlugin
}

const withCaller = (input: CmodCallArgs, next: EventNext<'cmod.call'>): CmodCallArgs => ({ ...input, caller: next.origin?.plugin ?? '' })

const withoutCaller = (next: EventNext<'cmod.call'>) => (passed: CmodCallArgs) => next(Object.fromEntries(Object.entries(passed).filter(([key]) => key !== 'caller')) as CmodCallArgs)

export function createModRuntime<State extends object, Declared extends Options>(session: HarnessSession, definition: ModDefinition<State, string, Declared>, ui: HarnessUi, parts: RuntimeParts = {}): ModRuntime {
  const modSession: ModSession = { ...session, ui }
  const lifecycle: Lifecycle<State> = createLifecycle(definition, parts.permissionRoutes ?? (() => undefined), parts.options ?? {}, true, parts.serve)
  const hotkeyCommands = new Set(Object.keys(definition.hotkeys ?? {}).map((hotkey) => hotkeyCommand(definition.name, hotkey)))

  const handle = (variant: RoutedEvent, input: unknown, next: EventNext<RoutedEvent>): Promise<unknown> => {
    const pass = (passed: unknown) => (next as (input: unknown) => Promise<unknown>)(passed)
    if (variant === 'session.start') return settledAfterAbort(Promise.all([lifecycle.start(modSession, readPlugin), pass(input)]), next.signal).then(([, answer]) => answer)
    if (variant === 'cmod.call') return lifecycle.route(variant, withCaller(input as CmodCallArgs, next as EventNext<'cmod.call'>), withoutCaller(next as EventNext<'cmod.call'>), next.signal)
    if (variant === 'command.describe' && hotkeyCommands.has((input as { readonly command: string }).command)) return pass(input).then((answer) => ({ ...(answer as Fields), isHidden: true }))
    return lifecycle.route(variant, input as never, pass as never, next.signal)
  }

  const failed = (variant: RoutedEvent, input: unknown, next: EventNext<RoutedEvent> & Caught): Promise<unknown> => {
    const pass = (passed: unknown) => (next as (input: unknown) => Promise<unknown>)(passed)
    if (variant === 'cmod.call') return lifecycle.caught(variant, withCaller(input as CmodCallArgs, next as EventNext<'cmod.call'>), withoutCaller(next as EventNext<'cmod.call'>), next)
    if (variant === 'command.describe') return hotkeyCommands.has((input as { readonly command: string }).command) ? pass(input).then((answer) => ({ ...(answer as Fields), isHidden: true })) : pass(input)
    return lifecycle.caught(variant, input as never, pass as never, next)
  }

  const handler = Object.assign(handle, { failed }) as unknown as EventHandler<RoutedEvent>
  const names = [...Object.keys(harnessEvents), 'client']
  return Object.assign(Object.fromEntries(names.map((name) => [name, handler])), { touch: () => lifecycle.touch() }) as unknown as ModRuntime
}
