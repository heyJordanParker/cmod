import type {
  SessionInfo,
  AgentInfo,
  AgentSpawnArgs,
  AgentSpawnResult,
  Args,
  EngineInterface,
  AskOptions,
  CommandInfo,
  CommandRunArgs,
  CommandRunResult,
  CommandSpec,
  ConfigRow,
  ElementTable,
  FsEntry,
  FsStat,
  FsStatOptions,
  HookStream,
  HttpInit,
  HttpResponse,
  InvalidatableEventName,
  PaneCloseArgs,
  PaneOpenArgs,
  ProcessRunInit,
  ProcessRunResult,
  ProcessSpawnChunk,
  ProcessSpawnRequest,
  ProcessSpawnResult,
  RenderSurface,
  ResolveInput,
  SessionUsage,
  SessionUsageArgs,
  Settings,
  SettingsReadArgs,
  Timer,
  ToastOptions,
  ToolInfo,
  ToolSpec,
  UiCopyArgs,
  UiFocusArgs,
  UiFocusResult,
  UiCopyResult,
  UiLogOptions,
  UiOpenResult,
  UiPane,
  UiScrollArgs,
  UiScrollResult,
} from 'claude-code'
import type { Device } from '../session/context/turn/device.js'
import type { TerminalVariables } from '../records.js'

export const heldLock = 'Lock file is already being held'

export const heldInput = 'the session was stopped and nobody has sent input since'

export type Claude = {
  readonly plugin: { readonly name: string; readonly root: string }
  readonly ui: {
    log(text: string, options?: UiLogOptions): void
    warn(id: string, text: string): void
    notice(toolUseId: string, text: string | undefined): void
    toast(text: string, options?: ToastOptions): void
    invalidate(event: InvalidatableEventName, loop?: { readonly agentId?: string }): void
    ask(question: string, options?: readonly string[] | AskOptions): Promise<string>
    open(pane: PaneOpenArgs): Promise<UiOpenResult>
    close(pane: PaneCloseArgs): Promise<void>
    panes(): Promise<readonly UiPane[]>
    scroll(args: UiScrollArgs): Promise<UiScrollResult>
    copy(args: UiCopyArgs): Promise<UiCopyResult>
    focus(args: UiFocusArgs): Promise<UiFocusResult>
    resolve(e: ResolveInput): ElementTable<RenderSurface>
  }
  readonly process: {
    run(argv: readonly string[], init?: ProcessRunInit): Promise<ProcessRunResult>
    spawn(request: ProcessSpawnRequest): HookStream<ProcessSpawnChunk, ProcessSpawnResult>
    hookEnv(): Promise<Readonly<Record<string, string>>>
  }
  readonly fs: {
    read(path: string): Promise<string>
    write(path: string, text: string): Promise<void>
    list(path?: string): Promise<FsEntry[]>
    exists(path: string): Promise<boolean>
    stat(path: string, options?: FsStatOptions): Promise<FsStat>
  }
  readonly http: { fetch(url: string, init?: HttpInit): Promise<HttpResponse> }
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
    info(): Promise<Pick<SessionInfo, 'transcriptPath' | 'agentType'>>
    messages: EngineInterface['session']['messages']
    append: EngineInterface['session']['append']
    send: EngineInterface['session']['send']
  }
  readonly prompt: { submit: EngineInterface['prompt']['submit']; read: EngineInterface['prompt']['read']; fill: EngineInterface['prompt']['fill'] }
  readonly turn: { abort: EngineInterface['turn']['abort'] }
  readonly model: { complete: EngineInterface['model']['complete'] }
  readonly command: { register(command: CommandSpec): Promise<{ command: string }>; list(): Promise<readonly CommandInfo[]>; run(args: CommandRunArgs): Promise<CommandRunResult> }
  readonly tool: { register(tool: ToolSpec): Promise<{ tool: string }>; list(): Promise<ToolInfo[]>; call: EngineInterface['tool']['call'] }
  readonly agent: {
    list(): Promise<AgentInfo[]>
    spawn(args: AgentSpawnArgs): Promise<AgentSpawnResult>
    call: EngineInterface['agent']['call']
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
  readonly cmod: { call(input: Args<'cmod.call'>): Promise<unknown> }
}
