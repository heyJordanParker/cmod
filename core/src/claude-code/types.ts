import type { AgentSettings as ClaudeAgentSettings, CmodDependencies as ClaudeDependencies, CmodInterfaces as ClaudeInterfaces } from 'claude-code'
import type { AgentDefinition, AgentRecord, File, Folder, Hook as HarnessHook, Listed, Project, SkillDefinition, Tool } from '../agent.js'
import type { ActingAccount, Artifact, ArtifactAnswer, ArtifactRead, ArtifactVersion, BoardAccount, BoardAttachment, BoardBlockedBy, BoardCall, BoardChange, BoardChannel, BoardChannelOptions, BoardDirect, BoardChannels, BoardChannelsQuery, BoardClaim, BoardClaimTarget, BoardEvent, BoardEvents, BoardLabels, BoardEventsQuery, BoardInboxItem, BoardInboxSettings, BoardInboxPage, BoardInboxQuery, BoardMessage, BoardPost, BoardReply, BoardSchedule, BoardScheduleEdit, BoardScheduleView, BoardSchedulesQuery, BoardTaskInput, BoardTasks, BoardTasksQuery, BoardThread, BoardThreads, BoardVersion, BoardThreadsQuery, BoardWrite, Role, SessionWire } from '../mod.js'
import type { Contact, SessionMetadata } from '../records.js'
import type { Change, DatabaseInfo, Document, DocumentWrite, Revision, RevisionsMissing, RevisionsOffered } from '../store.js'
import type { BoundKey, LinkedRules, ModRow, Plugin, PluginChange, Release, SettingChange, TextFile } from '../plugins.js'
import type { Device } from '../session/context/turn/device.js'
import type { Job as SessionJob, SessionStartWire, LaunchIntent, TaskStartArgs, ProcessRunner, HarnessRunning, HarnessQuestion, QuestionAnswer, HeldSession, ChangePage, ProcessStatus, Refusal } from '../session/session.js'
import type { Unplaced } from '../session/context/turn/message/message.js'
import type { ConversationState } from '../session/conversation.js'
import type { Attributes, Request } from '../telemetry.js'
import type { Workspace, WorkspaceAnswer, WorkspaceChange, WorkspaceChanged } from '../workspace.js'

declare module 'claude-code' {
  interface AgentSettings {}
  interface CmodInterfaces {
    'cmod/Agents': {
      methods: {
        list(project: string, profile?: string): { agents: AgentRecord[]; roles: Role[]; skills: Listed<SkillDefinition>[]; hooks: Listed<HarnessHook>[]; instructions: File[]; errors: string[] }
        register(mod: string, agents: AgentDefinition[]): null
        registerSkills(mod: string, skills: SkillDefinition[]): null
        registerHooks(mod: string, hooks: HarnessHook[]): null
        registerInstructions(mod: string, files: File[]): null
        changed(mod: string): null
      }
      events: { Change: Record<never, never>; List: { readonly project: Project; readonly profile?: string } }
    }
    'cmod/Board': {
      methods: {
        accountsList(as: ActingAccount | null): BoardAccount[]
        accountsCreate(as: ActingAccount | null, name: string, options?: { empty?: boolean }): { id: string }
        accountsDelete(as: ActingAccount | null, name: string): { ok: true }
        upload(as: ActingAccount | null, file: { data: string; name: string; type?: string }): BoardAttachment
        download(as: ActingAccount | null, id: string): BoardAttachment & { data: string }
        post(as: ActingAccount | null, channel: string, input: BoardPost): BoardMessage
        reply(as: ActingAccount | null, id: string, input: BoardReply): BoardMessage
        edit(as: ActingAccount | null, id: string, text: string, options?: { revision?: number }): { ok: true }
        delete(as: ActingAccount | null, id: string): { ok: true }
        versions(id: string): BoardVersion[]
        move(as: ActingAccount | null, id: string, channel: string): BoardMessage
        label(as: ActingAccount | null, id: string, change: { set?: Record<string, string>; unset?: string[]; if?: Record<string, string | null> }): { ok: true }
        react(as: ActingAccount | null, id: string, emoji: string, options?: { remove?: boolean }): { ok: true }
        schedule(as: ActingAccount | null, target: string | { re: string }, input: BoardSchedule): BoardScheduleView
        schedules(as: ActingAccount | null, query?: BoardSchedulesQuery): BoardScheduleView[]
        cancelSchedule(as: ActingAccount | null, id: string): { schedule: BoardScheduleView; canceled: boolean }
        pauseSchedule(as: ActingAccount | null, id: string): BoardScheduleView
        resumeSchedule(as: ActingAccount | null, id: string): BoardScheduleView
        editSchedule(as: ActingAccount | null, id: string, changes: BoardScheduleEdit): BoardScheduleView
        thread(as: ActingAccount | null, id: string, range?: { after?: string; limit?: number }): BoardThread
        threads(as: ActingAccount | null, query?: BoardThreadsQuery): BoardThreads
        typing(as: ActingAccount | null, thread: string): { ok: true }
        channels(as: ActingAccount | null, query?: BoardChannelsQuery): BoardChannels
        profile(as: ActingAccount | null, change: { name: string }): { name: string }
        artifactPublish(as: ActingAccount | null, input: { data: string; name: string; title?: string; to?: string; from?: number }): Artifact
        artifactRead(as: ActingAccount | null, id: string, options?: { version?: number }): ArtifactRead
        artifactVersions(as: ActingAccount | null, id: string): ArtifactVersion[]
        artifacts(as: ActingAccount | null): Artifact[]
        artifactDelete(as: ActingAccount | null, id: string): { ok: true }
        artifactAnswer(as: ActingAccount | null, id: string, answer: Pick<ArtifactAnswer, 'id' | 'version' | 'text' | 'items' | 'on'>): ArtifactAnswer
        artifactAnswers(as: ActingAccount | null, id: string): ArtifactAnswer[]
        createChannel(as: ActingAccount | null, path: string, options?: BoardChannelOptions): { channel: BoardChannel; created: boolean }
        renameChannel(as: ActingAccount | null, path: string, to: string): BoardChannel
        archiveChannel(as: ActingAccount | null, path: string): BoardChannel
        unarchiveChannel(as: ActingAccount | null, path: string): BoardChannel
        openDirect(as: ActingAccount | null, direct: BoardDirect): BoardChannel
        deleteChannel(as: ActingAccount | null, path: string): { ok: true }
        tasksCreate(as: ActingAccount | null, target: string | { re: string }, input?: BoardTaskInput): { task: BoardMessage; claim?: BoardClaim }
        tasksList(as: ActingAccount | null, query?: BoardTasksQuery): BoardTasks
        tasksClaim(as: ActingAccount | null, target: BoardClaimTarget, options?: { lease?: number; token?: string }): BoardClaim | null
        tasksRenew(as: ActingAccount | null, id: string, proof: { epoch: number; token: string }, lease?: number): BoardClaim | null
        tasksRelease(as: ActingAccount | null, id: string, proof: { epoch: number; token: string }): BoardMessage
        tasksComplete(as: ActingAccount | null, id: string, proof?: { epoch: number; token: string }, result?: string): BoardMessage
        tasksFail(as: ActingAccount | null, id: string, proof: { epoch: number; token: string }, reason: string): BoardMessage
        tasksBlock(as: ActingAccount | null, id: string, reason: string, options?: { kind?: string; message?: string; proof?: { epoch: number; token: string } }): BoardMessage
        tasksBlockedBy(as: ActingAccount | null, id: string, options: { by: BoardBlockedBy; proof?: { epoch: number; token: string } }): BoardMessage
        tasksUnblock(as: ActingAccount | null, id: string, options?: { by?: BoardBlockedBy }): BoardMessage
        tasksCancel(as: ActingAccount | null, id: string, reason?: string): BoardMessage
        tasksReopen(as: ActingAccount | null, id: string, reason?: string): BoardMessage
        tasksAssign(as: ActingAccount | null, id: string, actor: string | null): BoardMessage
        labels(as: ActingAccount | null): BoardLabels
        poll(as: ActingAccount | null, query?: BoardEventsQuery): BoardEvents
        inboxItems(as: ActingAccount | null, query?: BoardInboxQuery): BoardInboxPage
        inboxMark(as: ActingAccount | null, id: string, options?: { unread?: boolean }): BoardInboxItem | null
        inboxMarkPosts(as: ActingAccount | null, posts: string[]): null
        inboxSnooze(as: ActingAccount | null, id: string, until: string | null): BoardInboxItem
        inboxDone(as: ActingAccount | null, id: string): { ok: true }
        inboxSave(as: ActingAccount | null, id: string): BoardInboxItem
        inboxUnsave(as: ActingAccount | null, id: string): { ok: true }
        inboxSettings(as: ActingAccount | null): BoardInboxSettings
        inboxUnfollow(as: ActingAccount | null, id: string): { ok: true }
        inboxFollow(as: ActingAccount | null, target: string | { channel?: string; id?: string }): Record<string, JsonValue>
        inboxRestoreFollows(as: ActingAccount | null): { restored: number }
        inboxMarkAll(as: ActingAccount | null): { marked: number }
        inboxCatchUp(as: ActingAccount | null, options?: { keep?: boolean }): { item: BoardInboxItem | null; left: number }
        inboxPause(as: ActingAccount | null, until: string | null): { until: string | null }
        inboxLevel(as: ActingAccount | null, channel: string, level: string): { channel: string; level: string }
      }
      events: { Change: BoardChange; Event: BoardEvent; Post: BoardWrite; Call: BoardCall }
    }
    'cmod/Sessions': {
      methods: {
        sessions(scope?: { project?: string; everyProject?: boolean; running?: boolean; since?: string; metadata?: Record<string, JsonValue> }):SessionWire[]
        session(session: string): SessionWire
        search(text: string, options?: { project?: string; everyProject?: boolean; running?: boolean; since?: string; metadata?: Record<string, JsonValue>; limit?: number; before?: { session: string; id: string }; record?: { session?: string; task?: string; turn?: string; context?: number; isAgent?: true } }): unknown[]
        read(session: string, part: 'messages' | 'turns' | 'contexts' | 'tasks' | 'goal' | 'usage' | 'state' | 'mail', options?: { project?: string; task?: string; turn?: string; context?: number; after?: string; last?: number; all?: true; exports?: string[] }): unknown
        export(session: string, options: { to: string; after?: { session: string; path: string; at: string; cursor: string }; isAll?: boolean }, context?: { project?: string; caller?: string }): { session: string; path: string; at: string; cursor: string }
        import: (from: { paths: string[]; cwd?: string; id?: string; title?: string }, context?: { project?: string; caller?: string }) => { session: string }
        send(session: string, message: { type: 'prompt' | 'note'; text: string; as?: 'person'; from?: { session: string; title: string }; replyTo?: number }, context?: { project?: string; caller?: string; task?: string }): { id?: number; state: 'queued' | 'delivered' }
        abort(session: string, input: { turn?: string } | null, context?: { project?: string; caller?: string; task?: string }): void
        end(session: string, input: { message?: string } | null, context?: { project?: string; caller?: string }): void
        startTask(session: string, task: TaskStartArgs, context?: { project?: string; caller?: string }): { id: string; title: string; openedBy: string; openedAt: string; agentType?: string; model?: string; forkedFrom?: string; isBackground?: true }
        start(task: SessionStartWire): ReturnType<CmodInterfaces['cmod/Sessions']['methods']['session']>
        update(session: string, input: { title?: string; color?: string; metadata?: JsonValue | null; repositoryUrl?: string | null; tools?: string[] | null; agentTypes?: string[] | null; skills?: string[] | null; profile?: string }, context?: { project?: string; caller?: string; task?: string }): void
        open(session: string, input?: null, context?: { project?: string; caller?: string }): { id: string; pid: number; startedAt: string; status: ProcessStatus; statusSince?: string; jobs: readonly SessionJob[]; hasBackgroundWork: boolean; runner: ProcessRunner; isOwned: boolean }
        release(session: string, input?: null, context?: { project?: string; caller?: string }): void
        callTool(session: string, call: { name: string; input: Record<string, unknown> }, context?: { project?: string; caller?: string }): unknown
        usage(session: string, input: null, context?: { project?: string; caller?: string; task?: string }): { model: string; contextWindow: { tokenCount?: number; size?: number; percent?: number } }
        surfaces(session: string, input: null, context?: { project?: string; caller?: string; task?: string }): ('terminal' | 'desktop' | 'mobile' | 'vscode')[]
        commands(session: string, input: null, context?: { project?: string; caller?: string }): { name: string; description: string; source: 'builtin' | 'plugin' | 'user' | 'mcp'; plugin?: string }[]
        visit(session: string, at?: string): void
        repository(folder: string): { repository?: string; repositoryUrl?: string; root?: string; isGuarded?: true } | null
        delete(session: string, input?: null, context?: { project?: string; caller?: string }): void
        answer(session: string, answer: QuestionAnswer, context?: { project?: string; caller?: string }): void
      }
      events: { Change: { readonly session: string; readonly part: 'visit' | 'running' | 'tasks' | 'goal' | 'status' | 'title' | 'metadata' | 'deleted' | 'messages' | 'indexed' | 'mail' | 'release'; readonly data?: SessionWire; readonly status?: Pick<SessionWire, 'process' | 'waitingFor' | 'contextPercent' | 'lastTurn' | 'openCall' | 'activity'> } }
    }
    'cmod/Harness': {
      methods: {
        capabilities(): { harness: string; canFork: boolean; canResume: boolean; sessionVariable?: string }
        end(session: SessionWire): { isEnded: boolean }
        translate(record: Attributes): Request | null
        list(profile?: string): HarnessRunning[]
        question(screen: string): HarnessQuestion | null
        sessions(): HeldSession[]
        changes(native: string, options: { after: string | null }): ChangePage
        messages(native: string, places: string[]): (Unplaced | null)[]
        state(native: string): ConversationState | null
        update(native: string, changes: { title?: string; metadata?: SessionMetadata; model?: string; effort?: string; agentType?: string }): null
        delete(native: string): null
        launch(intent: LaunchIntent): { program: string; args: string[]; env: Record<string, string>; cwd: string; isDetached?: boolean }
        fork(source: string, options?: { at?: string; native?: string }): string
        exportSession(native: string, to: { path: string; since?: string; isAll?: boolean }): { cursor: string }
        importSession(from: { paths: string[]; cwd?: string; native?: string; title?: string }): { native: string }
        readExports(exports: string[], part: 'messages' | 'turns' | 'contexts' | 'tasks' | 'goal' | 'usage' | 'state', options?: { project?: string; task?: string; turn?: string; context?: number; after?: string; last?: number; around?: string; surrounding?: number; all?: true }): unknown
        plugins(folder?: Folder): Plugin[]
        changePlugin(change: PluginChange): Plugin | null
        configurePlugin(plugin: Plugin, options: Record<string, string | null>): null
        link(checkout: Folder): Plugin
        unlink(checkout: Folder): boolean
        validate(checkout: Folder, use: 'link' | 'release'): Refusal | null
        test(checkout: Folder): Refusal | { hasTests: boolean }
        types(checkout: Folder): TextFile[]
        pluginFiles(checkout: Folder, use: 'link' | 'release'): TextFile[]
        releaseFiles(release: Release): TextFile[]
        changeSettings(mod: Pick<Plugin, 'name'>, changes: SettingChange[]): File[]
        hotkeys(): BoundKey[]
        bindKeys(mod: Pick<Plugin, 'name'>, keys: BoundKey[]): { bound: BoundKey[]; kept: BoundKey[] }
        linkRules(project: Project, mods: { name: string; folder?: Folder }[]): { linked: LinkedRules[]; placed: string[]; removed: string[]; watched: (File | Folder)[] }
        configRoot(): Folder
      }
      events: { Change: { readonly native: string; readonly part: 'discovered' | 'messages' | 'status' | 'ended' | 'running' } }
    }
    'cmod/HarnessSession': {
      methods: {
        abort(options?: { task?: string }): void
        compact(options?: { keep?: string }): void
        reload(): void
        callTool(tool: Pick<Tool, 'name'>, input: JsonValue): JsonValue
      }
    }
    'cmod/Store': {
      methods: { changed(part: 'plugins' | 'widgets' | 'buildFailures' | 'preferences' | 'links' | 'pluginsOff' | 'mods'): void }
      events: { Change: { readonly part: 'plugins' | 'widgets' | 'buildFailures' | 'preferences' | 'links' | 'pluginsOff' | 'mods' } }
    }
    'cmod/Mods': {
      methods: { list(folder: string): readonly ModRow[] }
      events: { Change: { readonly folder: string } }
    }
    'cmod/Telemetry': {
      methods: {
        query(filter: { since?: string; sessions?: string[]; name?: string; attributes?: Record<string, JsonValue>; limit?: number }, options?: { on?: 'every' }): { spans: { trace: string; id: string; parent: string | null; name: string; session: string | null; device: { id: string; name: string }; start: string; end: string; attributes: Record<string, JsonValue> }[]; unreached: { id: string; name: string }[] }
        sum(filter: { since?: string; until?: string; sessions?: string[]; roles?: string[]; task?: string; agent?: string; project?: string; commit?: string }, options: { by: ('task' | 'agent' | 'project' | 'commit' | 'session' | 'model' | 'kind' | 'day')[]; on?: 'every' }): { rows: { group: Partial<Record<'task' | 'agent' | 'project' | 'commit' | 'session' | 'model' | 'kind' | 'day', string>>; costUsd: number; isInferred: boolean; input: number; output: number; cacheRead: number; cacheCreation: number; requests: number; missing: number; activeMs: number; shared?: { with: string[]; costUsd: number; input: number; output: number; cacheRead: number; cacheCreation: number; requests: number; activeMs: number }; leftOut?: { costUsd: number; input: number; output: number; cacheRead: number; cacheCreation: number; requests: number; activeMs: number } }[]; unreached: { id: string; name: string }[] }
      }
      events: { Change: { readonly session: string } }
    }
    'cmod/Move': {
      methods: {
        move(session: string, to: { id: string; name: string }): null
      }
    }
    'cmod/Workspace': {
      methods: {
        get(): Workspace
        change(change: WorkspaceChange): WorkspaceAnswer
      }
      events: { Change: WorkspaceChanged }
    }
    'cmod/Archive': {
      methods: {
        archive(session: string): null
        unarchive(session: string): null
        archived(): string[]
      }
      events: { Change: { readonly session: string; readonly isArchived: boolean } }
    }
    'cmod/Log': {
      methods: { add(entry: { mod: string; id: string; level: 'error' | 'warning'; message: string; details: string; at: string; version?: string; contact?: Contact; session?: string }): null }
    }
    'cmod/Database': {
      methods: {
        databases(): DatabaseInfo[]
        create(options: { name: string; isReplicated: boolean }): DatabaseInfo
        info(database: string): DatabaseInfo
        get(database: string, id: string): Document | null
        all(database: string, options?: { prefix?: string }): Document[]
        put(database: string, write: DocumentWrite): Document
        changes(database: string, options?: { since?: number; limit?: number; to?: Device; prefix?: string; style?: 'main_only' | 'all_docs' }): Change[]
        revsDiff(database: string, offered: RevisionsOffered[]): RevisionsMissing[]
        bulkGet(database: string, wanted: { id: string; revision: Revision }[]): Document[]
        bulkDocs(database: string, documents: Document[]): null
        conflicts(database: string, id: string): Document[]
        getLocal(database: string, name: string): JsonValue | null
        putLocal(database: string, name: string, body: JsonValue): null
        setRevisionLimit(database: string, limit: number): null
      }
      events: { Change: { readonly database: string; readonly sequence: number } }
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
        devices(): { id: string; name: string; os: 'darwin' | 'linux'; arch: 'arm64' | 'x64'; isReachable: boolean; address?: string }[]
        send(device: string, message: unknown): void
        add(target: { host: string; user?: string; port?: number }): { id: string; name: string; os: 'darwin' | 'linux'; arch: 'arm64' | 'x64' }
        remove(device: { id: string; name: string }): null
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
    'cmod/Opener': {
      methods: {
        kinds(): string[]
        open(reference: { kind: string; id: string }): { href: string } | { isOpened: true } | null
      }
      events: {}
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

declare module '../harness.js' {
  interface CmodDependencies extends ClaudeDependencies {}
  interface CmodInterfaces extends ClaudeInterfaces {}
  interface AgentSettings extends ClaudeAgentSettings {}
}
