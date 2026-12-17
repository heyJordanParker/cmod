export type RenderElement = StyledElement<'Box', BoxHoverProps> | StyledElement<'Text', TextHoverProps> | {
    type: 'Button';
    props: {
        key: string;
        label: string;
        hotkey?: string;
        action?: string;
        plain?: true;
        dimColor?: TextProps['dimColor'];
        variant?: ButtonProps['variant'];
        role?: ButtonProps['role'];
        autoFocus?: true;
    };
    press: {
        plugin: string;
        handle: number;
    };
    hover?: TextHoverProps;
    children?: RenderNode[];
} | {
    type: 'Input';
    props: {
        key: string;
        label?: string;
        placeholder?: string;
        value?: string;
        submitLabel?: string;
        rows?: number;
        autoFocus?: true;
    };
    press: {
        plugin: string;
        handle: number;
    };
    children?: undefined;
} | {
    type: 'Select';
    props: {
        key: string;
        label?: string;
        options: readonly SelectOption[];
        value?: string;
        autoFocus?: true;
    };
    press: {
        plugin: string;
        handle: number;
    };
    children?: undefined;
} | {
    type: 'Link';
    props: LinkProps;
    children?: RenderNode[];
} | {
    type: 'Code';
    props: CodeProps;
    children?: undefined;
} | {
    type: 'Markdown';
    props: MarkdownLeafProps;
    part?: PluginStamp;
    children?: undefined;
} | {
    type: 'Markdown';
    props: MarkdownLeafProps;
    press: {
        plugin: string;
        handle: number;
    };
    children?: undefined;
} | {
    type: 'Client';
    props: ClientProps;
    client: {
        plugin: string;
    };
    children?: undefined;
} | {
    type: 'Svg';
    props: SvgProps;
    children?: undefined;
} | {
    type: 'Shader';
    props: ShaderProps;
    shader?: PluginStamp;
    children?: RenderNode[];
} | {
    type: 'Progress';
    props: ProgressProps;
    children?: undefined;
} | {
    type: 'Raster';
    props: RasterProps;
    raster: {
        plugin: string;
    };
    children?: undefined;
} | {
    type: 'Image';
    props: ImageProps;
    image: {
        plugin: string;
    };
    children?: undefined;
} | {
    type: 'engine';
    ref: number;
};

export type StyledElement<Tag extends 'Box' | 'Text', Hover> = {
    type: Tag;
    props?: Record<string, string | number | boolean>;
    hover?: Hover;
    group?: PluginStamp;
    part?: PluginStamp;
    children?: RenderNode[];
};

export type PluginStamp = {
    plugin: string;
};

export type RenderNode = RenderElement | string;

export type BoxHoverProps = {
    scope?: string;
    borderStyle?: string;
    borderColor?: Color;
    borderDimColor?: boolean;
    backgroundColor?: Color;
    display?: 'flex';
    top?: number;
    left?: number;
    right?: number;
    bottom?: number;
};

export type Color = ThemeKey | (string & {});

export type ThemeKey = 'text' | 'inverseText' | 'inactive' | 'subtle' | 'suggestion' | 'remember' | 'success' | 'error' | 'warning' | 'merged' | 'claude' | 'permission' | 'planMode' | 'autoAccept' | 'promptBorder' | 'bashBorder' | 'ide' | 'diffAdded' | 'diffRemoved' | 'diffAddedDimmed' | 'diffRemovedDimmed' | 'diffAddedWord' | 'diffRemovedWord';

export type TextHoverProps = {
    scope?: string;
    color?: Color;
    backgroundColor?: Color;
    dimColor?: boolean;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strikethrough?: boolean;
    inverse?: boolean;
};

export type TextProps = {
    hover?: TextHoverProps;
    color?: Color;
    backgroundColor?: Color;
    dimColor?: boolean;
    size?: 'caption' | 'footnote' | 'body' | 'heading' | 'title';
    weight?: 'regular' | 'medium' | 'semibold' | 'bold';
    mono?: boolean;
    tabular?: boolean;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strikethrough?: boolean;
    inverse?: boolean;
    dir?: 'ltr' | 'rtl';
    wrap?: 'wrap' | 'end' | 'middle' | 'truncate' | 'truncate-start' | 'truncate-middle' | 'truncate-end' | 'clip';
    maxLines?: number;
};

export type ButtonProps = {
    key?: string;
    label?: string;
    hotkey?: string;
    action?: string;
    plain?: true;
    dimColor?: boolean;
    variant?: 'primary' | 'secondary';
    role?: 'dismiss';
    autoFocus?: true;
    hover?: TextHoverProps;
    onPress: ((e: UiPressArgument) => void) | ((e: UiPressArgument) => Promise<unknown>);
};

export type UiPressArgument = {
    plugin: string;
    element: string;
    component: RenderComponent;
    requestId: string;
    surface: RenderSurface;
    link?: PressedLink;
};

export type RenderComponent = 'AskUserQuestion' | 'Ask' | 'UserMessage' | 'AssistantMessage' | 'CodeBlock' | 'ToolUse' | 'ToolResult' | 'ToolGroup' | 'ToolProgress' | 'CommandOutput' | 'Spinner' | 'TurnDuration' | 'InfoNotice' | 'Welcome' | 'SessionMode' | 'PromptHint' | 'StatusLine' | 'Placeholder' | 'AbovePrompt' | 'AbovePromptList' | 'BesidePrompt' | 'BesidePromptList' | 'AgentRow' | 'CommandRow' | 'ContextMenu' | 'Pane' | 'Placed' | 'Backdrop' | 'Underlay' | 'UnderlayList';

export type RenderSurface = keyof Elements;

export interface Elements {
    terminal: {
        Box: ElementConstructor<BoxProps>;
        Text: ElementConstructor<TextProps>;
        Button: ElementConstructor<ButtonProps>;
        Input: ElementConstructor<InputProps>;
        Select: ElementConstructor<SelectProps>;
        Link: ElementConstructor<LinkProps>;
        Code: ElementConstructor<CodeProps>;
        Markdown: ElementConstructor<MarkdownProps>;
        Progress: ElementConstructor<ProgressProps>;
        Client: ElementConstructor<ClientProps>;
        Raster: ElementConstructor<RasterProps>;
        Image: ElementConstructor<ImageProps>;
    };
    desktop: {
        Box: ElementConstructor<BoxProps>;
        Text: ElementConstructor<TextProps>;
        Button: ElementConstructor<ButtonProps>;
        Input: ElementConstructor<InputProps>;
        Select: ElementConstructor<SelectProps>;
        Svg: ElementConstructor<SvgProps>;
        Link: ElementConstructor<LinkProps>;
        Code: ElementConstructor<CodeProps>;
        Markdown: ElementConstructor<MarkdownProps>;
        Progress: ElementConstructor<ProgressProps>;
        Client: ElementConstructor<ClientProps>;
        Shader: ElementConstructor<ShaderProps>;
        Image: ElementConstructor<ImageProps>;
    };
    mobile: {
        Box: ElementConstructor<BoxProps>;
        Text: ElementConstructor<TextProps>;
        Button: ElementConstructor<ButtonProps>;
        Input: ElementConstructor<InputProps>;
        Select: ElementConstructor<SelectProps>;
        Svg: ElementConstructor<SvgProps>;
        Link: ElementConstructor<LinkProps>;
        Code: ElementConstructor<CodeProps>;
        Markdown: ElementConstructor<MarkdownProps>;
        Progress: ElementConstructor<ProgressProps>;
        Shader: ElementConstructor<ShaderProps>;
        Image: ElementConstructor<ImageProps>;
    };
    vscode: {
        Box: ElementConstructor<BoxProps>;
        Text: ElementConstructor<TextProps>;
        Button: ElementConstructor<ButtonProps>;
        Input: ElementConstructor<InputProps>;
        Select: ElementConstructor<SelectProps>;
        Svg: ElementConstructor<SvgProps>;
        Link: ElementConstructor<LinkProps>;
        Code: ElementConstructor<CodeProps>;
        Markdown: ElementConstructor<MarkdownProps>;
        Progress: ElementConstructor<ProgressProps>;
        Image: ElementConstructor<ImageProps>;
    };
}

export type ElementConstructor<P> = (props: P & ElementChildren) => RenderElement;

export type ElementChildren = {
    children?: RenderChildren;
};

export type RenderChildren = RenderNode | number | boolean | null | undefined | readonly RenderChildren[];

export type BoxProps = {
    key?: string;
    hover?: BoxHoverProps;
    position?: 'relative' | 'absolute';
    top?: number;
    left?: number;
    right?: number;
    bottom?: number;
    anchor?: 'above';
    flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse';
    flexGrow?: number;
    flexShrink?: number;
    flexWrap?: 'nowrap' | 'wrap' | 'wrap-reverse';
    alignItems?: 'flex-start' | 'center' | 'flex-end' | 'stretch';
    alignSelf?: 'flex-start' | 'center' | 'flex-end' | 'auto';
    justifyContent?: 'flex-start' | 'center' | 'flex-end' | 'space-between' | 'space-around' | 'space-evenly';
    gap?: Space;
    columnGap?: Space;
    rowGap?: Space;
    width?: number | string;
    height?: number | string;
    minWidth?: number | string;
    minHeight?: number | string;
    margin?: Space;
    marginX?: Space;
    marginY?: Space;
    marginTop?: Space;
    marginBottom?: Space;
    marginLeft?: Space;
    marginRight?: Space;
    padding?: Space;
    paddingX?: Space;
    paddingY?: Space;
    paddingTop?: Space;
    paddingBottom?: Space;
    paddingLeft?: Space;
    paddingRight?: Space;
    borderStyle?: string;
    borderColor?: Color;
    borderDimColor?: boolean;
    backgroundColor?: Color;
    overflow?: 'visible' | 'hidden';
    overflowX?: 'visible' | 'scroll';
    overflowY?: 'scroll';
    display?: 'flex' | 'none';
    mono?: boolean;
    blur?: number;
};

export type Space = number | 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export type InputProps = {
    key: string;
    label?: string;
    placeholder?: string;
    value?: string;
    submitLabel?: string;
    rows?: number;
    autoFocus?: true;
    onInput?: (value: string, e: UiInputArgument) => void;
    onSubmit: (value: string, e: UiInputArgument) => void;
};

export type UiInputArgument = {
    plugin: string;
    element: string;
    component: RenderComponent;
    requestId: string;
    surface: RenderSurface;
    kind: 'change' | 'submit';
    value: string;
};

export type Select<T, S> = [
    Extract<T, S>
] extends [
    never
] ? T : Extract<T, S>;

export type SelectProps = {
    key: string;
    label?: string;
    options: readonly SelectOption[];
    value?: string;
    autoFocus?: true;
    onSelect: (value: string, e: UiSelectArgument) => void;
};

export type SelectOption = {
    value: string;
    label?: string;
};

export type UiSelectArgument = {
    plugin: string;
    element: string;
    component: RenderComponent;
    requestId: string;
    surface: RenderSurface;
    value: string;
};

export type LinkProps = {
    href: string;
    label?: string;
};

export type CodeProps = {
    source: string;
    language?: string;
    path?: string;
    startLine?: number;
    format?: 'source' | 'diff';
    wrap?: 'wrap' | 'truncate-end';
};

export type MarkdownProps = {
    key?: string;
    text: string;
    dimColor?: boolean;
    onLinkPress?: ((link: PressedLink, e: UiPressArgument) => void) | ((link: PressedLink, e: UiPressArgument) => Promise<unknown>);
    pressableLinks?: readonly string[];
};

export type PressedLink = {
    href: string;
};

export type ProgressProps = {
    label: string;
    value?: number;
    max?: number;
    valueText?: string;
    color?: Color;
};

export type ClientProps = {
    key: string;
    module: string;
    props?: unknown;
    width?: number | string;
    height?: number | string;
    flexGrow?: number;
    autoFocus?: true;
};

export type RasterProps = {
    key: string;
    columns: number;
    rows: number;
    cells: string;
};

export type ImageProps = {
    key?: string;
    source: ImageSource;
    columns: number;
    rows: number;
    alt: string;
};

export type ImageSource = {
    png: string;
} | {
    rgba: string;
    width: number;
    height: number;
} | {
    file: string;
    format: 'png';
    generation?: number;
} | {
    file: string;
    format: 'rgba' | 'rgb';
    width: number;
    height: number;
    generation?: number;
} | {
    shm: string;
    format: 'rgba' | 'rgb';
    width: number;
    height: number;
    generation?: number;
};

export type SvgProps = {
    source: string;
    alt: string;
    width?: number;
    height?: number;
    isInteractive?: boolean;
};

export type ShaderProps = {
    module: string;
    values?: {
        readonly [name: string]: number;
    };
};

export type MarkdownLeafProps = {
    key?: string;
    text: string;
    dimColor?: boolean;
    pressableLinks?: readonly string[];
};

export type ElementTable<P extends RenderSurface = RenderSurface> = Elements[P];

export type RenderPropsOf = {
    AskUserQuestion: {
        tool: string;
        questions: unknown[];
        metadataSource?: string;
        tool_use_id?: string;
    };
    Ask: {
        tool: string;
        input: unknown;
        tool_use_id: string;
        reason?: string;
        plugin?: string;
    };
    UserMessage: {
        text: string;
        origin: PromptOrigin;
        isExpanded: boolean;
        task?: UserMessageTask;
        from?: UserMessageFrom;
        onScreen?: OnScreen | null;
    };
    AssistantMessage: {
        text: string;
        isFirstOfReply: boolean;
        isSummary?: true;
        onScreen?: OnScreen | null;
    };
    CodeBlock: {
        language: string;
        source: string;
        isClosed: boolean;
    };
    ToolUse: {
        tool_use_id: string;
        tool: string;
        input: unknown;
        isRunning: boolean;
        isErrored: boolean;
        isInterrupted: boolean;
        isExpanded?: boolean;
        output?: unknown;
        onScreen?: OnScreen | null;
    };
    ToolResult: {
        tool_use_id: string;
        tool: string;
        output: unknown;
        isErrored: boolean;
        isExpanded?: boolean;
        onScreen?: OnScreen | null;
    };
    ToolGroup: {
        calls: ReadonlyArray<ToolGroupCall>;
        isActive: boolean;
        isExpanded: boolean;
        isCallsOnly?: boolean;
        onScreen?: OnScreen | null;
    };
    CommandOutput: {
        command: string;
        args: string;
        text: string;
        isErrored: boolean;
        onScreen?: OnScreen | null;
    };
    ToolProgress: {
        tool_use_id: string;
        kind: 'background_hint';
        hint: string;
    };
    Spinner: {
        word: string;
        message: string | null;
        suffix: string;
        mode: 'requesting' | 'responding' | 'thinking' | 'tool-input' | 'tool-use';
    };
    TurnDuration: {
        word: string;
        durationMs: number;
        isExpanded?: boolean;
        waitingFor?: WaitingFor;
        onScreen?: OnScreen | null;
    };
    InfoNotice: {
        text: string;
        command: string | null;
        onScreen?: OnScreen | null;
    };
    Welcome: {
        version: string;
        model: string;
        plan: string;
        cwd: string;
        agent: string | null;
        isLive: boolean;
    };
    SessionMode: {
        modes: readonly string[];
    };
    PromptHint: {
        isDraft: boolean;
        isShellMode?: true;
        isWorking: boolean;
        hint: string;
        tail?: string;
    };
    StatusLine: {
        text: string | null;
        isManaged: boolean;
        isWorking: boolean;
        maxRows: number;
        columns: number;
    };
    Placeholder: {
        text: string | null;
        sessionId: string;
        file: string | null;
    };
    AbovePrompt: {
        hasSurvey: boolean;
        isCollapsed: boolean;
        isWorking: boolean;
        maxRows: number;
        bodyColumns: number;
        scroll: SiteScroll;
        view: SiteView;
    };
    AbovePromptList: {
        rows: readonly AbovePromptRow[];
        hasSurvey: boolean;
        isCollapsed: boolean;
        isWorking: boolean;
        maxRows: number;
        bodyColumns: number;
        scroll: SiteScroll;
        view: SiteView;
    };
    BesidePrompt: {
        maxColumns: number;
        floatRows: number;
        floatColumns: number;
        isWorking: boolean;
        view: SiteView;
    };
    BesidePromptList: {
        plugins: readonly string[];
    };
    AgentRow: AgentInfo & {
        rowIds: string[];
        columns?: number;
        body?: string;
        isHidden: boolean;
    };
    CommandRow: CommandInfo;
    ContextMenu: {
        row?: {
            component: RenderComponent;
            requestId: string;
        };
        link?: {
            href: string;
            text?: string;
        };
        selection?: UiSelection;
        code?: {
            text: string;
            isBlock: boolean;
        };
    };
    Pane: {
        title: string;
        isFocused: boolean;
        isPromptCovered?: true;
        bodyColumns: number;
        placement: 'dock' | 'inline' | 'widget' | 'full';
        anchoredEdges?: readonly ('top' | 'right' | 'bottom' | 'left')[];
        scroll: SiteScroll;
        view: SiteView;
    };
    Placed: {
        id: string;
        plugin: string;
        onScreen?: OnScreen | null;
    };
    Backdrop: {
        scene: string;
        plugin: string;
        glass: {
            blur: number;
            tint?: string;
            opacity: number;
        } | false;
        overrideColorScheme?: 'light' | 'dark';
    };
    Underlay: {
        columns: number;
        rows: number;
        isWorking: boolean;
        view: SiteView;
    };
    UnderlayList: {
        plugins: readonly string[];
    };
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

export type UserMessageTask = {
    id?: string;
    status?: string;
    type?: string;
    toolUseId?: string;
    durationMs?: number;
};

export type UserMessageFrom = {
    name: string;
};

export type OnScreen = {
    first: number;
    last: number;
    of: number;
};

export type ToolGroupCall = {
    tool_use_id?: string;
    tool: string;
    input: unknown;
    isRunning: boolean;
    isErrored: boolean;
    isInterrupted: boolean;
    output?: unknown;
};

export type WaitingFor = {
    agents: ReadonlyArray<WaitingAgent>;
    workflows: number;
};

export type WaitingAgent = {
    id: string;
    agentType: string;
    tool_use_id?: string;
};

export type SiteScroll = {
    offset: number;
    bodyRows: number;
};

export type SiteView = {
    agentId?: string;
    isScrolledBack?: boolean;
};

export type AbovePromptRow = {
    plugin: string;
    tree: RenderElement;
};

export type AgentInfo = {
    id: string;
    teammateId?: string;
    description: string;
    type: string;
    status: AgentStatus;
    parentId?: string;
    spawnedBy?: string;
    name?: string;
    kind: 'local_agent' | 'in_process_teammate';
    taskStatus: 'pending' | 'running' | 'completed' | 'failed' | 'killed' | 'paused';
    label: string;
    startTime: number;
    cwd: string;
    model?: string;
    effort?: ModelEffort | number;
    contextWindowSize?: number;
    tokenCount: number;
    tokenSamples: number[];
    lastRequest?: AgentRequest;
    usage?: TurnUsage[];
    cost?: SessionCost;
    hasRow: boolean;
};

export type AgentStatus = 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed';

export type ModelEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type AgentRequest = {
    at: number;
    model: string;
    effort?: ModelEffort | number;
    cacheTtl?: '5m' | '1h';
};

export type TurnUsage = ModelUsage & {
    ephemeral_5m_input_tokens?: number;
    ephemeral_1h_input_tokens?: number;
    model: string;
};

export type ModelUsage = {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens: number;
    cache_creation_input_tokens: number;
};

export type SessionCost = {
    usd: number;
    hasUnknownPrice?: true;
};

export type CommandInfo = {
    name: string;
    description: string;
    source: CommandSource;
    plugin?: string;
};

export type CommandSource = 'builtin' | 'plugin' | 'user' | 'mcp';

export type UiSelection = {
    text: string;
    requestId?: string;
};

export type ElementName = {
    [P in RenderSurface]: keyof Elements[P];
}[RenderSurface];

export type PaneOpenArgs = {
    id: string;
    title?: string;
    focus?: true;
    closeOnEscape?: true;
    holdToasts?: true;
    backgroundColor?: Color;
    rows?: number;
    columns?: number;
    placement?: 'widget' | 'full';
    wait?: true;
};

export type PaneCloseInput = {
    id: string;
    origin: PaneCloseOrigin;
    value?: unknown;
};

export type PaneCloseOrigin = {
    kind: 'plugin' | 'person' | 'unload';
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

export type PaneCloseArgs = Omit<PaneCloseInput, 'origin'>;

export type UiPane = {
    id: string;
    title: string;
    isShown: boolean;
    isFocused: boolean;
    isPlaced: boolean;
};

export type UiScrollArgs = {
    to: UiScrollTarget;
    in?: string;
    block?: UiScrollBlock;
};

export type UiScrollTarget = {
    requestId: string;
} | {
    key: string;
} | 'start' | 'end';

export type UiScrollBlock = 'start' | 'center' | 'end' | 'nearest';

export type UiScrollResult = {
    deny?: string;
};

export type UiCopyArgs = {
    text: string;
    surface?: RenderSurface;
};

export type UiCopyResult = {
    isCopied: true;
} | {
    isCopied: false;
    reason: 'no-surface' | 'no-clipboard' | 'unanswered' | 'refused';
};

export type UiFocusArgs = {
    requestId: string;
    key: string;
};

export type UiFocusResult = {
    deny?: string;
};

export type ResolveInput<C extends RenderComponent = RenderComponent, P extends RenderSurface = RenderSurface> = P extends RenderSurface ? ResolveInputOf<C, P> : never;

export type ResolveInputOf<C extends RenderComponent, P extends RenderSurface> = {
    surface: P;
    component: C;
};

export type UiOpenResult = {
    isPlaced: true;
    origin?: PaneCloseOrigin;
    value?: unknown;
} | {
    isPlaced: false;
    reason: string;
};

export type ToastOptions = {
    timeoutMs?: number;
    place?: 'bar';
    key?: string;
    priority?: 'low' | 'medium';
};

export type AskOptions = {
    options?: readonly string[];
    header?: string;
    multiSelect?: true;
};

export type UiLogOptions = {
    to?: UiLogSink;
};

export type UiLogSink = 'transcript' | 'debug';

export type InvalidatableEventName = RenderEventName | 'prompt.section' | 'prompt.context' | 'prompt.attachment' | 'tool.describe' | 'tool.list' | 'tool.offer' | 'command.describe' | 'config.describe' | 'ui.offer';

export type RenderEventName = 'ui.render';
export type Frozen<T> = T extends string | ((...args: never[]) => unknown) ? T : T extends readonly unknown[] ? {
    [K in keyof T]: Frozen<T[K]>;
} : T extends object ? {
    readonly [K in keyof T]: Frozen<T[K]>;
} : T;
export type RenderInput<C extends RenderComponent = RenderComponent, P extends RenderSurface = RenderSurface> = C extends RenderComponent ? P extends RenderSurface ? RenderInputOf<C, P> : never : never;

export type RenderInputOf<C extends RenderComponent, P extends RenderSurface> = {
    surface: P;
    component: C;
    requestId: string;
    plugin?: string;
    viewport?: RenderViewport;
    props: RenderPropsOf[C];
};

export type RenderViewport = {
    columns: number;
    rows: number;
    isFullscreen?: boolean;
};