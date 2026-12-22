import type { RenderSurface } from './ui/types.js'

export type ApiContentBlock = { type: string; text?: string; [field: string]: unknown }

export type ToolResultOf<Name extends string = string> = Name extends never ? never : unknown

export type BuiltinToolCallInput = { tool: string; tool_use_id: string; [field: string]: unknown }

export type McpToolCallInput = BuiltinToolCallInput

export type SessionContextUsage = Readonly<Record<string, unknown>>

export type SessionRateLimit = Readonly<Record<string, unknown>>

export type SessionCost = Readonly<Record<string, unknown>>

export type SessionPromptCache = Readonly<Record<string, unknown>>

export type UsageUnit = string

export type ModelUsage = Readonly<Record<string, unknown>>

export type TurnUsage = Readonly<Record<string, unknown>>

export type SessionMessage = { role: 'user' | 'assistant'; text: string; uuid?: string; name?: string; data?: unknown }

export type ToolUseSummary = Readonly<Record<string, unknown>>

export type ToolResultSummary = Readonly<Record<string, unknown>>

export type SessionStartInput = {
    cwd: string;
    surface: RenderSurface | null;
    isInteractive: boolean;
};

export type SessionStartResult = {
    cwd: string;
};

export type SessionEndInput = {
    reason: SessionEndReason;
    sessionId: string;
    resume: SessionResume;
};

export type SessionEndReason = ClassicHookInputs['SessionEnd']['reason'] | 'unload';

export type ClassicHookInputs = {
    [I in HookInput as I['hook_event_name']]: I;
};

export type HookInput = PreToolUseHookInput | PostToolUseHookInput | PostToolUseFailureHookInput | PostToolBatchHookInput | PermissionDeniedHookInput | NotificationHookInput | UserPromptSubmitHookInput | UserPromptExpansionHookInput | SessionStartHookInput | SessionEndHookInput | StopHookInput | StopFailureHookInput | InterruptHookInput | SubagentStartHookInput | SubagentStopHookInput | PreCompactHookInput | PostCompactHookInput | PreModelSwitchHookInput | PostModelSwitchHookInput | PermissionRequestHookInput | SetupHookInput | TeammateIdleHookInput | TaskCreatedHookInput | TaskCompletedHookInput | ElicitationHookInput | ElicitationResultHookInput | ConfigChangeHookInput | InstructionsLoadedHookInput | WorktreeCreateHookInput | WorktreeRemoveHookInput | CwdChangedHookInput | FileChangedHookInput | DirectoryAddedHookInput | MessageDisplayHookInput | PreSkillShellCommandHookInput;

export type PreToolUseHookInput = BaseHookInput & {
    hook_event_name: 'PreToolUse';
    tool_name: string;
    tool_input: unknown;
    tool_use_id: string;
    mcp_server?: McpServerProvenance;
};

export type BaseHookInput = {
    session_id: string;
    transcript_path: string;
    cwd: string;
    prompt_id?: string;
    permission_mode?: string;
    agent_id?: string;
    agent_type?: string;
    effort?: {
        level: string;
    };
    model?: string;
    context_window?: {
        context_window_size: number;
    };
};

export type McpServerProvenance = {
    name: string;
    source: string;
    built_in?: true;
};

export type PostToolUseHookInput = BaseHookInput & {
    hook_event_name: 'PostToolUse';
    tool_name: string;
    tool_input: unknown;
    tool_response: unknown;
    tool_use_id: string;
    duration_ms?: number;
    mcp_server?: McpServerProvenance;
};

export type PostToolUseFailureHookInput = BaseHookInput & {
    hook_event_name: 'PostToolUseFailure';
    tool_name: string;
    tool_input: unknown;
    tool_use_id: string;
    error: string;
    is_interrupt?: boolean;
    duration_ms?: number;
    mcp_server?: McpServerProvenance;
};

export type PostToolBatchHookInput = BaseHookInput & {
    hook_event_name: 'PostToolBatch';
    tool_calls: PostToolBatchToolCall[];
};

export type PostToolBatchToolCall = {
    tool_name: string;
    tool_input: unknown;
    tool_use_id: string;
    tool_response?: unknown;
};

export type PermissionDeniedHookInput = BaseHookInput & {
    hook_event_name: 'PermissionDenied';
    tool_name: string;
    tool_input: unknown;
    tool_use_id: string;
    reason: string;
    mcp_server?: McpServerProvenance;
};

export type NotificationHookInput = BaseHookInput & {
    hook_event_name: 'Notification';
    message: string;
    title?: string;
    notification_type: string;
};

export type UserPromptSubmitHookInput = BaseHookInput & {
    hook_event_name: 'UserPromptSubmit';
    prompt: string;
    source?: 'user' | 'sdk' | 'system' | 'loop_wakeup' | 'schedule_wakeup' | 'poll_event';
    session_title?: string;
};

export type UserPromptExpansionHookInput = BaseHookInput & {
    hook_event_name: 'UserPromptExpansion';
    expansion_type: 'slash_command' | 'mcp_prompt';
    command_name: string;
    command_args: string;
    command_source?: string;
    prompt: string;
};

export type SessionStartHookInput = BaseHookInput & {
    hook_event_name: 'SessionStart';
    source: 'startup' | 'resume' | 'clear' | 'compact' | 'fork';
    agent_type?: string;
    model?: string;
    session_title?: string;
    seconds_since_last_response?: number;
    context_tokens?: number;
    prompt_cache_likely_expired?: boolean;
    estimated_cache_write_usd?: number;
};

export type SessionEndHookInput = BaseHookInput & {
    hook_event_name: 'SessionEnd';
    reason: ExitReason;
};

export type ExitReason = 'clear' | 'resume' | 'logout' | 'prompt_input_exit' | 'other';

export type StopHookInput = BaseHookInput & {
    hook_event_name: 'Stop';
    stop_hook_active: boolean;
    last_assistant_message?: string;
    background_tasks?: BackgroundTaskSummary[];
    session_crons?: SessionCronSummary[];
};

export type BackgroundTaskSummary = {
    id: string;
    type: string;
    status: string;
    description: string;
    command?: string;
    agent_type?: string;
    server?: string;
    tool?: string;
    name?: string;
};

export type SessionCronSummary = {
    id: string;
    schedule: string;
    recurring: boolean;
    prompt: string;
};

export type StopFailureHookInput = BaseHookInput & {
    hook_event_name: 'StopFailure';
    error: SDKAssistantMessageError;
    error_details?: string;
    last_assistant_message?: string;
};

export type SDKAssistantMessageError = 'authentication_failed' | 'oauth_org_not_allowed' | 'account_on_hold' | 'verification_required' | 'billing_error' | 'rate_limit' | 'overloaded' | 'invalid_request' | 'model_not_found' | 'server_error' | 'unknown' | 'max_output_tokens' | 'cloud_credential_error';

export type InterruptHookInput = BaseHookInput & {
    hook_event_name: 'Interrupt';
    source: 'user' | 'session' | 'system';
    reason: 'stop' | 'permission_denied' | 'rewind' | 'other';
    via?: 'terminal' | 'client';
};

export type SubagentStartHookInput = BaseHookInput & {
    hook_event_name: 'SubagentStart';
    agent_id: string;
    agent_type: string;
};

export type SubagentStopHookInput = BaseHookInput & {
    hook_event_name: 'SubagentStop';
    stop_hook_active: boolean;
    agent_id: string;
    agent_transcript_path: string;
    agent_type: string;
    last_assistant_message?: string;
    background_tasks?: BackgroundTaskSummary[];
    session_crons?: SessionCronSummary[];
};

export type PreCompactHookInput = BaseHookInput & {
    hook_event_name: 'PreCompact';
    trigger: 'manual' | 'auto';
    custom_instructions: string | null;
};

export type PostCompactHookInput = BaseHookInput & {
    hook_event_name: 'PostCompact';
    trigger: 'manual' | 'auto';
    compact_summary: string;
};

export type PreModelSwitchHookInput = (BaseHookInput & {
    hook_event_name: 'PreModelSwitch';
}) & {
    from_model: string;
    to_model: string;
    requested_model: string | null;
    source: 'command' | 'picker' | 'sdk';
    context_tokens: number;
    prompt_cache_warm: boolean;
    cache_ttl: '5m' | '1h';
    estimated_cache_write_usd: number;
    pricing: 'configured' | 'catalog' | 'default';
};

export type PostModelSwitchHookInput = (BaseHookInput & {
    hook_event_name: 'PostModelSwitch';
}) & {
    from_model: string;
    to_model: string;
    requested_model: string | null;
    source: 'command' | 'picker' | 'sdk' | 'auto' | 'resume';
    context_tokens: number;
    prompt_cache_warm: boolean;
    cache_ttl: '5m' | '1h';
    estimated_cache_write_usd: number;
    pricing: 'configured' | 'catalog' | 'default';
};

export type PermissionRequestHookInput = BaseHookInput & {
    hook_event_name: 'PermissionRequest';
    tool_name: string;
    tool_input: unknown;
    permission_suggestions?: PermissionUpdate[];
    mcp_server?: McpServerProvenance;
};

export type PermissionUpdate = {
    type: 'addRules';
    rules: PermissionRuleValue[];
    behavior: PermissionBehavior;
    destination: PermissionUpdateDestination;
} | {
    type: 'replaceRules';
    rules: PermissionRuleValue[];
    behavior: PermissionBehavior;
    destination: PermissionUpdateDestination;
} | {
    type: 'removeRules';
    rules: PermissionRuleValue[];
    behavior: PermissionBehavior;
    destination: PermissionUpdateDestination;
} | {
    type: 'setMode';
    mode: PermissionMode;
    destination: PermissionUpdateDestination;
} | {
    type: 'addDirectories';
    directories: string[];
    destination: PermissionUpdateDestination;
} | {
    type: 'removeDirectories';
    directories: string[];
    destination: PermissionUpdateDestination;
};

export type PermissionRuleValue = {
    toolName: string;
    ruleContent?: string;
};

export type PermissionBehavior = 'allow' | 'deny' | 'ask';

export type PermissionUpdateDestination = 'userSettings' | 'projectSettings' | 'localSettings' | 'session' | 'cliArg';

export type PermissionMode = 'default' | 'acceptEdits' | 'bypassPermissions' | 'plan' | 'dontAsk' | 'auto';

export type SetupHookInput = BaseHookInput & {
    hook_event_name: 'Setup';
    trigger: 'init' | 'maintenance';
};

export type TeammateIdleHookInput = BaseHookInput & {
    hook_event_name: 'TeammateIdle';
    teammate_name: string;
    team_name: string;
};

export type TaskCreatedHookInput = BaseHookInput & {
    hook_event_name: 'TaskCreated';
    task_id: string;
    task_subject: string;
    task_description?: string;
    teammate_name?: string;
    team_name?: string;
};

export type TaskCompletedHookInput = BaseHookInput & {
    hook_event_name: 'TaskCompleted';
    task_id: string;
    task_subject: string;
    task_description?: string;
    teammate_name?: string;
    team_name?: string;
};

export type ElicitationHookInput = BaseHookInput & {
    hook_event_name: 'Elicitation';
    mcp_server_name: string;
    message: string;
    mode?: 'form' | 'url';
    url?: string;
    elicitation_id?: string;
    requested_schema?: Record<string, unknown>;
};

export type ElicitationResultHookInput = BaseHookInput & {
    hook_event_name: 'ElicitationResult';
    mcp_server_name: string;
    elicitation_id?: string;
    mode?: 'form' | 'url';
    action: 'accept' | 'decline' | 'cancel';
    content?: Record<string, unknown>;
};

export type ConfigChangeHookInput = BaseHookInput & {
    hook_event_name: 'ConfigChange';
    source: 'user_settings' | 'project_settings' | 'local_settings' | 'policy_settings' | 'skills';
    file_path?: string;
};

export type InstructionsLoadedHookInput = BaseHookInput & {
    hook_event_name: 'InstructionsLoaded';
    file_path: string;
    memory_type: 'User' | 'Project' | 'Local' | 'Managed';
    load_reason: 'session_start' | 'nested_traversal' | 'path_glob_match' | 'include' | 'compact';
    globs?: string[];
    trigger_file_path?: string;
    parent_file_path?: string;
};

export type WorktreeCreateHookInput = BaseHookInput & {
    hook_event_name: 'WorktreeCreate';
    name: string;
};

export type WorktreeRemoveHookInput = BaseHookInput & {
    hook_event_name: 'WorktreeRemove';
    worktree_path: string;
};

export type CwdChangedHookInput = BaseHookInput & {
    hook_event_name: 'CwdChanged';
    old_cwd: string;
    new_cwd: string;
};

export type FileChangedHookInput = BaseHookInput & {
    hook_event_name: 'FileChanged';
    file_path: string;
    event: 'change' | 'add' | 'unlink';
};

export type DirectoryAddedHookInput = BaseHookInput & {
    hook_event_name: 'DirectoryAdded';
    directory: string;
    source: 'slash_command' | 'register_repo_root';
};

export type MessageDisplayHookInput = BaseHookInput & {
    hook_event_name: 'MessageDisplay';
    turn_id: string;
    message_id: string;
    index: number;
    final: boolean;
    delta: string;
};

export type PreSkillShellCommandHookInput = BaseHookInput & {
    hook_event_name: 'PreSkillShellCommand';
    tool_name: string;
    tool_input: {
        command: string;
    };
    tool_use_id: string;
    command_name: string;
    command_source?: string;
    invoked_by: 'user' | 'claude' | 'other';
};

export type SessionResume = {
    id: string;
};

export type SessionEndResult = {
    sessionId: string;
};

export type SessionCompactInput = {
    trigger: SessionCompactTrigger;
    agentId?: string;
    instructions?: string;
    messages: readonly SessionMessage[];
};

export type SessionCompactTrigger = 'manual' | 'auto' | 'plugin' | 'precompute';

export type SessionCompactResult = SessionCompacted | SessionCompactSkipped;

export type SessionCompacted = {
    messages: readonly SessionMessage[];
    tokensBefore?: number;
    tokensAfter?: number;
    usage?: ModelUsage;
    skip?: undefined;
};

export type SessionCompactSkipped = {
    skip: string;
    messages?: undefined;
};

export type SessionAppendInput = {
    message: SessionAppendMessage;
    door: SessionAppendDoor;
    origin: SessionAppendOrigin;
    uuid: string;
    agentId?: string;
};

export type SessionAppendMessage = {
    type: 'user' | 'assistant' | 'attachment' | 'system';
    name?: string;
    role?: 'user' | 'assistant';
    isMeta?: true;
    content: ApiContentBlock[];
    data?: unknown;
};

export type SessionAppendDoor = 'prompt' | 'command' | 'response' | 'tool-result' | 'tool-message' | 'delivery' | 'attachment' | 'hook-context' | 'note' | 'compaction' | 'notice' | 'queue';

export type SessionAppendOrigin = PromptOrigin | PromptAttachmentOrigin | {
    kind: 'model';
    model: string;
} | {
    kind: 'tool';
    tool: string;
};

export type PromptOrigin = {
    kind: 'composer';
} | {
    kind: 'bridge';
} | {
    kind: 'sdk';
} | {
    kind: 'task-notification';
} | {
    kind: 'scheduled-trigger';
} | {
    kind: 'peer';
} | {
    kind: 'peer-send-message';
} | {
    kind: 'projects-relay';
} | {
    kind: 'channel';
    server: string;
} | {
    kind: 'coordinator';
} | {
    kind: 'observer';
} | {
    kind: 'observer-activity';
} | {
    kind: 'auto-continuation';
} | {
    kind: 'unclassified';
} | {
    kind: 'slack-ping';
} | {
    kind: 'plugin';
    name: string;
    asUser?: true;
};

export type PromptAttachmentOrigin = {
    kind: 'engine';
} | {
    kind: 'hook';
    event: string;
} | {
    kind: 'plugin';
    event: string;
};

export type SessionAppendResult = {
    message: SessionAppendMessage;
    uuid: string;
    deny?: undefined;
} | {
    deny: string;
    message?: undefined;
    uuid?: undefined;
};

export type SessionReceiveInput = {
    origin: SessionReceiveOrigin;
    text: string;
    event?: SessionReceiveEvent;
    agentId?: string;
};

export type SessionReceiveOrigin = {
    kind: 'bridge' | 'task-notification' | 'scheduled-trigger' | 'peer-send-message' | 'projects-relay' | 'slack-ping' | 'unclassified';
} | {
    kind: 'peer' | 'coordinator';
    plugin?: string;
} | {
    kind: 'peer' | 'coordinator';
    plugin?: string;
    teammate: string;
    isVerified: boolean;
};

export type SessionReceiveEvent = {
    source: string;
    kind: string;
    from?: string;
    data: Record<string, unknown>;
    untrustedKeys: readonly string[];
};

export type SessionReceiveResult = {
    text: string;
    consumed?: undefined;
} | {
    consumed: string;
    text?: undefined;
};

export type SessionMeasureInput = {
    context: SessionContextUsage;
    rateLimits: SessionRateLimit[];
    cost?: SessionCost;
    promptCache?: SessionPromptCache;
    changed: UsageUnit[];
};

export type SessionMeasureResult = {
    changed: UsageUnit[];
};

export type PromptSubmitInput = {
    text: string;
    command?: PromptSubmitCommand;
    isMeta?: true;
    attachments?: readonly PromptSubmitAttachment[];
    context?: readonly string[];
    turnId?: string;
    wait: boolean;
    origin: PromptOrigin;
};

export type PromptSubmitCommand = {
    name: string;
    args: string;
};

export type PromptSubmitAttachment = {
    type: 'image' | 'audio' | 'document';
    mediaType?: string;
    filename?: string;
    id?: string;
};

export type PromptSubmitResult = {
    text: string;
    context?: readonly string[];
    origin?: PromptOrigin;
    drop?: undefined;
} | {
    drop: string;
    text?: undefined;
    context?: undefined;
    origin?: undefined;
};

export type PromptContextInput = {
    blocks: readonly PromptContextBlock[];
    instructionFiles?: readonly InstructionFile[];
};

export type PromptContextBlock = {
    name: string;
    text: string;
};

export type InstructionFile = {
    path: string;
    kind: InstructionFileKind;
    content: string;
    parent?: string;
    isUnverified?: true;
};

export type InstructionFileKind = 'managed' | 'user' | 'project' | 'local' | 'memory';

export type PromptContextResult = {
    blocks: readonly PromptContextBlock[];
    instructionFiles?: readonly InstructionFile[];
};

export type PromptAttachmentInput = {
    [K in keyof PromptAttachmentDetailOf]: DeclaredAttachmentInput<K>;
}[keyof PromptAttachmentDetailOf] | UndeclaredAttachmentInput;

export type PromptAttachmentDetailOf = {
    plan_mode: PlanModeDetail;
    plan_mode_reentry: PlanModeReentryDetail;
    plan_mode_exit: PlanModeExitDetail;
};

export type PlanModeDetail = {
    reminder: 'full' | 'sparse';
    planFilePath: string;
    hasPlan: boolean;
};

export type PlanModeReentryDetail = {
    planFilePath: string;
};

export type PlanModeExitDetail = {
    planFilePath: string;
    hasPlan: boolean;
};

export type DeclaredAttachmentInput<K extends keyof PromptAttachmentDetailOf> = {
    type: K;
    text: string;
    origin: PromptAttachmentOrigin;
    agentId?: string;
    detail?: PromptAttachmentDetailOf[K];
};

export type UndeclaredAttachmentInput = {
    type: string;
    text: string;
    origin: PromptAttachmentOrigin;
    agentId?: string;
    detail?: undefined;
};

export type PromptAttachmentResult = {
    text: string | null;
};

export type SkillPromptInput = {
    skill: string;
    text: string;
    frontmatter: SkillFrontmatter;
    frontmatterProblem?: string;
    source: SkillSource;
    pluginName?: string;
    path?: string;
};

export interface SkillFrontmatter {
    readonly [key: string]: SkillFrontmatterValue;
}

export type SkillFrontmatterValue = null | boolean | number | string | SkillFrontmatterList | SkillFrontmatter;

export interface SkillFrontmatterList extends ReadonlyArray<SkillFrontmatterValue> {
}

export type SkillSource = 'userSettings' | 'projectSettings' | 'policySettings' | 'plugin' | 'built-in' | 'mcp' | 'syncedSkills' | (string & {});

export type SkillPromptResult = {
    text: string;
};

export type TurnStartInput = {
    text: string;
    turnId: string;
    agentId?: string;
};

export type TurnStepInput = {
    turnId: string;
    index: number;
    agentId?: string;
};

export type TurnStartResult = {
    turnId: string;
};

export type TurnCompleteInput = TurnCompleteFields & (TurnCompleteRefused | TurnCompleteUnrefused);

export type TurnCompleteFields = {
    answer: string;
    durationMs: number;
    isAborted: boolean;
    turnId: string;
    agentId?: string;
    usage?: TurnUsage;
};

export type TurnCompleteRefused = {
    reason: 'refusal';
    refusal: TurnRefusal;
};

export type TurnRefusal = {
    category: string | null;
    explanation: string | null;
};

export type TurnCompleteUnrefused = {
    reason: Exclude<TurnCompleteReason, 'refusal'>;
};

export type TurnCompleteReason = 'answer' | 'aborted' | 'refusal' | 'error';

export type TurnCompleteResult = {
    text: string;
    usage?: TurnUsage;
    by?: readonly string[];
};

export type ToolOfferInput = {
    tool: string;
    provider: Origin;
    for: 'list' | 'call';
    agentId?: string;
    subagentType?: string;
};

export type Origin = {
    readonly plugin: string;
    readonly tier: Tier;
};

export type Tier = 'prepend' | 'user' | 'append' | 'builtin' | 'core';

export type ToolOfferResult = {
    isOffered: boolean;
    breakPromptCache?: boolean;
};

export type ToolCallInput = ToolCallEnvelope & AgentLoop & ToolRequestMeta;

export type ToolCallEnvelope = BuiltinToolCallInput  ;

export type AgentLoop = {
    agentId?: string;
};

export type ToolRequestMeta = {
    requestMeta?: Record<string, string>;
};

export type ToolCallResult<Name extends string = string> = {
    deny: string;
    result?: undefined;
    context?: undefined;
    ref?: undefined;
    text?: undefined;
    isError?: undefined;
    isReadOnly?: undefined;
    content?: undefined;
    isEnd?: undefined;
} | {
    result: ToolResultOf<Name>;
    content?: readonly ApiContentBlock[];
    isEnd?: boolean;
    context?: readonly string[];
    ref?: number;
    text?: string;
    isReadOnly?: true;
    isError?: undefined;
    deny?: undefined;
} | {
    isError: true;
    result: unknown;
    text?: string;
    ref?: number;
    context?: readonly string[];
    isReadOnly?: true;
    content?: undefined;
    isEnd?: undefined;
    deny?: undefined;
};

export type ToolCheckInput = {
    tool: string;
    input: unknown;
    tool_use_id?: string;
    agentId?: string;
    ceiling?: ToolCheckDecision;
    isCeilingUnread?: true;
    op?: 'fs.read' | 'fs.list' | 'fs.stat' | 'fs.exists' | 'fs.write' | 'process.run' | 'process.spawn';
    approver?: ToolCheckApprover;
    isReadOnly?: true;
};

export type ToolCheckDecision = 'allow' | 'ask' | 'deny';

export type ToolCheckApprover = 'host' | 'person';

export type ToolCheckResult = {
    decision: ToolCheckDecision;
    reason?: string;
    rule?: string;
    hook?: string;
    setting?: string;
    plugin?: string;
    ceiling?: ToolCheckDecision;
};

export type AgentOfferInput = {
    agent: string;
    description: string;
    source: string;
    provider: Origin;
    agentId?: string;
};

export type AgentOfferResult = {
    isOffered: boolean;
};

export type AgentSpawnInput = {
    tool_use_id: string;
    prompt: string;
    description: string;
    subagentType: string;
    provider: Origin;
    model?: string;
    parentModel: string;
    parentAgentId?: string;
    permissionMode?: string;
    background: boolean;
    fork: boolean;
    isTeammate?: true;
    workflow?: {
        runId: string;
        agentIndex: number;
    };
    resume?: {
        agentId: string;
    };
    name?: string;
    cwd?: string;
};

export type AgentSpawnResult = {
    model: string;
    agentId?: string;
    teammateId?: string;
    deny?: undefined;
} | {
    deny: string;
    model?: undefined;
    agentId?: undefined;
    teammateId?: undefined;
};

export type CommandDescribeInput = {
    command: string;
    description: string;
    argumentHint?: string;
    isHidden: boolean;
    immediate: boolean;
    provider: Origin;
};

export type CommandDescribeResult = Omit<CommandDescribeInput, 'command' | 'immediate' | 'provider'>;

export type CommandRunInput = {
    command: string;
    args: string;
    origin: PromptOrigin;
    presentation: CommandPresentation;
};

export type CommandPresentation = {
    isFullscreen: boolean;
    columns: number;
    isColorless?: true;
};

export type CommandRunResult = {
    text?: string;
    context?: readonly string[];
    isTextDisplayOnly?: true;
    exitCode?: number;
    ref?: number;
};

export type ClassicResultOf = {
    [E in ClassicHookEvent as `classic.${E}`]: E extends 'PreToolUse' ? PreToolUseResult : Pick<ClassicResult, 'block' | 'preventContinuation' | 'stopReason' | (E extends keyof ClassicResultFields ? ClassicResultFields[E] : never)>;
};

export type ClassicHookEvent = HookInput['hook_event_name'];

export type PreToolUseResult = PreToolUseDecision & {
    updatedInput?: Record<string, unknown>;
    additionalContext?: string[];
};

export type PreToolUseDecision = {
    allow: true;
    ask?: undefined;
    deny?: undefined;
} | {
    ask: string;
    allow?: undefined;
    deny?: undefined;
} | {
    deny: string;
    allow?: undefined;
    ask?: undefined;
} | {
    allow?: undefined;
    ask?: undefined;
    deny?: undefined;
};

export type ClassicResult = {
    block?: string;
    preventContinuation?: true;
    stopReason?: string;
    additionalContext?: string[];
    sessionTitle?: string;
    suppressOriginalPrompt?: true;
    initialUserMessage?: string;
    watchPaths?: string[];
    reloadSkills?: true;
    permissionDecision?: 'allow' | 'deny' | 'ask';
    permissionDecisionReason?: string;
    decision?: PermissionRequestDecision;
    updatedToolOutput?: unknown;
    updatedMCPToolOutput?: unknown;
    retry?: true;
    displayContent?: string;
    worktreePath?: string;
};

export type PermissionRequestDecision = {
    behavior: 'allow';
    updatedInput?: Record<string, unknown>;
    updatedPermissions?: PermissionUpdates;
} | {
    behavior: 'deny';
    message?: string;
    interrupt?: true;
};

export type PermissionUpdates = NonNullable<ClassicHookInputs['PermissionRequest']['permission_suggestions']>;

export type ClassicResultFields = {
    UserPromptSubmit: 'additionalContext' | 'sessionTitle' | 'suppressOriginalPrompt';
    UserPromptExpansion: 'additionalContext' | 'suppressOriginalPrompt';
    SessionStart: 'additionalContext' | 'initialUserMessage' | 'sessionTitle' | 'watchPaths' | 'reloadSkills';
    Setup: 'additionalContext';
    PreModelSwitch: 'permissionDecision' | 'permissionDecisionReason';
    PostModelSwitch: 'additionalContext';
    SubagentStart: 'additionalContext';
    PostToolUse: 'additionalContext' | 'updatedToolOutput' | 'updatedMCPToolOutput';
    PostToolUseFailure: 'additionalContext';
    PostToolBatch: 'additionalContext';
    Stop: 'additionalContext';
    SubagentStop: 'additionalContext';
    PermissionDenied: 'retry';
    PermissionRequest: 'decision';
    MessageDisplay: 'displayContent';
    WorktreeCreate: 'worktreePath';
};

export type UiScrollInput = {
    component: UiScrollComponent;
    requestId: string;
    offset: number;
    by: number;
    bodyRows: number;
    contentRows: number;
    origin: UiScrollOrigin;
    pointer?: UiScrollPointer;
};

export type UiScrollComponent = 'Pane' | 'AbovePrompt';

export type UiScrollOrigin = {
    kind: 'person';
} | {
    kind: 'plugin';
    name: string;
};

export type UiScrollPointer = {
    column: number;
    row: number;
};

export type UiScrollResult = {
    deny?: string;
};

export type UiPressResult = {
    element: string;
};