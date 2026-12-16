import type { Args, Caught, EngineInterface, EventResult, Frozen, Next, On, PluginOptions, ToolCallArgs } from 'claude-code'
import type { ModDefinition } from './mod.js'
import type { Options } from './options.js'
import { heldLock, type Claude } from './runtime/claude.js'
import type { RoutedEvent } from './runtime/hooks.js'
import { serveConversations } from './runtime/conversations.js'
import { settledAfterAbort } from './runtime/deadline.js'
import { readDevice } from './runtime/device.js'
import { hotkeyCommand } from './records.js'
import { createLifecycle, readPlugin, type Lifecycle, type ServeCmodPlugin } from './runtime/lifecycle.js'
import { serveParts } from './runtime/parts.js'
import { permissionRoutes, type PermissionRoutes } from './runtime/permission-check.js'
import { cmodStore } from './runtime/programs.js'
import { serveWidgets, type PartsRedrawn } from './runtime/widgets.js'
import { modComponents } from './ui/styles.js'
import { messageOf } from './utils/text.js'

let lifecycle: Lifecycle<object>

let permissionCheck: PermissionRoutes | undefined

let registered: ModDefinition<object> | undefined

export function registeredMod(): ModDefinition<object> | undefined {
  return registered
}

const lockedRetryMs = [100, 300, 600] as const

const timers = globalThis as unknown as { setTimeout(run: () => void, ms: number): unknown }

async function whenUnlocked(write: () => Promise<void>): Promise<void> {
  for (const waitMs of lockedRetryMs) {
    try {
      return await write()
    } catch (error) {
      if (!messageOf(error).includes(heldLock)) throw error
      await new Promise<void>((resolve) => void timers.setTimeout(resolve, waitMs))
    }
  }
  return write()
}

async function startMod($: EngineInterface, eventInput: Frozen<Args<'session.start'>>, passOn: Next<'session.start'>): Promise<EventResult<'session.start'>> {
  const claude: Claude = {
    plugin: { name: $.plugin.name, root: $.plugin.root },
    ui: {
      log: (text, options) => $.ui.log(text, options),
      warn: (_id, text) => $.ui.log(text, { to: 'debug' }),
      notice: (toolUseId, text) => $.ui.notice(toolUseId, text),
      toast: (text, options) => $.ui.toast(text, options),
      invalidate: (event, loop) => (loop === undefined ? $.ui.invalidate(event) : $.ui.invalidate(event, loop)),
      ask: (question, options) => $.ui.ask(question, options),
      open: (pane) => $.ui.open(pane),
      close: (pane) => $.ui.close(pane),
      panes: () => $.ui.panes(),
      scroll: (args) => $.ui.scroll(args),
      copy: (args) => $.ui.copy(args),
      focus: (args) => $.ui.focus(args),
      resolve: (render) => $.ui.resolve(render),
    },
    process: {
      run: (argv, init) => $.process.run(argv, init),
      spawn: (request) => $.process.spawn(request),
      hookEnv: () => $.process.hookEnv(),
    },
    fs: {
      read: (path) => $.fs.read(path),
      write: (path, text) => $.fs.write(path, text),
      list: (path) => $.fs.list(path),
      exists: (path) => $.fs.exists(path),
      stat: (path, options) => $.fs.stat(path, options),
    },
    http: { fetch: (url, init) => $.http.fetch(url, init) },
    settings: { read: (args) => $.settings.read(args) },
    config: { list: () => $.config.list() },
    store: {
      get: (key) => $.store.get(key),
      set: (key, value) => whenUnlocked(() => $.store.set(key, value)),
      delete: (key) => whenUnlocked(() => $.store.delete(key)),
      keys: () => $.store.keys(),
    },
    clock: {
      now: () => $.clock.now(),
      after: (ms, fn) => $.clock.after(ms, fn),
      every: (ms, fn) => $.clock.every(ms, fn),
    },
    session: {
      id: () => $.session.id(),
      root: () => $.session.root(),
      cwd: () => $.session.cwd(),
      model: () => $.session.model(),
      usage: (args) => $.session.usage(args),
      surfaces: () => $.session.surfaces(),
      isInteractive: async () => eventInput.isInteractive,
      version: async () => (await $.session.version()).version,
    info: () => $.session.info(),
      messages: ((args?: Parameters<Claude['session']['messages']>[0]) => (args === undefined ? $.session.messages() : $.session.messages(args))) as Claude['session']['messages'],
      append: (args) => $.session.append(args),
      send: (args) => $.session.send(args),
    },
    prompt: { submit: (args) => $.prompt.submit(args), read: () => $.prompt.read(), fill: (args) => $.prompt.fill(args) },
    turn: { abort: (args) => $.turn.abort(args) },
    model: { complete: (request, options) => $.model.complete(request, options) },
    command: { register: (command) => $.command.register(command), list: () => $.command.list(), run: (args) => $.command.run(args) },
    tool: { register: (tool) => $.tool.register(tool), list: () => $.tool.list(), call: (input: ToolCallArgs) => $.tool.call(input) },
    agent: {
      list: () => $.agent.list(),
      spawn: (args) => $.agent.spawn(args),
      call: (args, options) => $.agent.call(args, options),
    },
    env: {
      home: () => $.env.get('HOME'),
      dataHome: () => $.env.get('XDG_DATA_HOME'),
      cacheHome: () => $.env.get('XDG_CACHE_HOME'),
      configHome: () => $.env.get('CLAUDE_CONFIG_DIR'),
      browser: () => $.env.get('BROWSER'),
      sshConnection: () => $.env.get('SSH_CONNECTION'),
      display: () => $.env.get('DISPLAY'),
      waylandDisplay: () => $.env.get('WAYLAND_DISPLAY'),
      terminal: async () => ({ program: await $.env.get('TERM_PROGRAM'), ghostty: await $.env.get('GHOSTTY_RESOURCES_DIR'), wezterm: await $.env.get('WEZTERM_EXECUTABLE'), kitty: await $.env.get('KITTY_WINDOW_ID') }),
    },
    device: { read: async () => readDevice(claude, await cmodStore(claude)) },
    cmod: { call: (input) => $.cmod.call(input) },
  }
  const [, answer] = await settledAfterAbort(Promise.all([lifecycle.start(claude, readPlugin), passOn(eventInput)]), passOn.signal)
  return answer
}

type PassOn<N extends RoutedEvent> = { readonly event: N; readonly signal: AbortSignal; (e: never): Promise<EventResult<N>> }

function routeToMod<N extends RoutedEvent>(_$: EngineInterface, eventInput: Frozen<Args<N>>, passOn: PassOn<N>): Promise<EventResult<N>> {
  return lifecycle.route(passOn.event, eventInput, (passed: unknown) => passOn(passed as never), passOn.signal)
}

function routeFailure<N extends RoutedEvent>(_$: EngineInterface, eventInput: Frozen<Args<N>>, passOn: PassOn<N> & Caught): Promise<EventResult<N>> {
  return lifecycle.caught(passOn.event, eventInput, (passed: unknown) => passOn(passed as never), passOn)
}

const withCaller = (eventInput: Frozen<Args<'cmod.call'>>, next: Next<'cmod.call'>) => ({ ...eventInput, caller: next.origin.plugin }) as Frozen<Args<'cmod.call'>>

const withoutCaller = (next: Next<'cmod.call'>) => (passed: Frozen<Args<'cmod.call'>>) => next(Object.fromEntries(Object.entries(passed).filter(([key]) => key !== 'caller')) as Args<'cmod.call'>)

async function hideHotkey(_$: EngineInterface, eventInput: Frozen<Args<'command.describe'>>, passOn: Next<'command.describe'>): Promise<EventResult<'command.describe'>> {
  return { ...(await passOn(eventInput)), isHidden: true }
}

function routeCallToMod(_$: EngineInterface, eventInput: Frozen<Args<'cmod.call'>>, passOn: Next<'cmod.call'>): Promise<EventResult<'cmod.call'>> {
  return lifecycle.route('cmod.call', withCaller(eventInput, passOn), withoutCaller(passOn), passOn.signal)
}

function routeCallFailure(_$: EngineInterface, eventInput: Frozen<Args<'cmod.call'>>, passOn: Next<'cmod.call'> & Caught): Promise<EventResult<'cmod.call'>> {
  return lifecycle.caught('cmod.call', withCaller(eventInput, passOn), withoutCaller(passOn), passOn)
}

export const serveCmodPlugin: ServeCmodPlugin = ({ claude, router, store, project, report, clear, tellRefusedPress, parts, markdownIn, markdownDrawing, rowDrawing, tellStylers, replies, redrawParts }) => {
  const conversations = serveConversations({ claude, router, store, project, report, clear, sessionCode: (name) => served.providers(name), ...(replies === undefined ? {} : { replies }) })
  const widgets = serveWidgets({ claude, router, store, report, turnClosedBy: (rowId) => conversations.turnClosedBy(rowId), parts, markdownIn, tellStore: (part) => conversations.tellStore(part), ...(redrawParts === undefined ? {} : { redrawParts }) })
  const served = serveParts({ claude, router, report, tellRefusedPress, widgets, parts, tellStylers, ...(markdownDrawing === undefined ? {} : { markdownDrawing }), ...(rowDrawing === undefined ? {} : { rowDrawing }), tellUi: (event, payload) => conversations.tellUi(event, payload), tellProviders: (names) => conversations.tellProviders(names) })
  conversations.serveUi(served.ui)
  conversations.onTurnClosed((turn) => served.turnClosed(turn))
  return { conversations, widgets, parts: served }
}

export type AddHook = On

export type { PluginOptions }

export function registerMod<State extends object, Declared extends Options>(addHook: AddHook, definition: ModDefinition<State, string, Declared>, options: PluginOptions): void {
  registerHooks(addHook, definition, options)
  addHook('ui.render', { component: modComponents }, routeToMod).catch(routeFailure)
}

export function registerCmodPlugin<State extends object, Declared extends Options>(addHook: AddHook, definition: ModDefinition<State, string, Declared>, options: PluginOptions, drawing: { readonly redrawParts?: (redrawn: PartsRedrawn) => Promise<void> } = {}): void {
  registerHooks(addHook, definition, options, (served) => serveCmodPlugin({ ...served, ...drawing }))
  addHook('ui.render', { component: ['AbovePrompt', 'PromptHint', 'SessionMode', 'Spinner', 'TurnDuration', 'Pane', 'UserMessage', 'AssistantMessage'] }, routeToMod).catch(routeFailure)
  addHook('session.append', routeToMod).catch(routeFailure)
  addHook('session.receive', routeToMod).catch(routeFailure)
  addHook('session.end', routeToMod).catch(routeFailure)
  addHook('agent.spawn', routeToMod).catch(routeFailure)
  addHook('tool.offer', routeToMod).catch(routeFailure)
  addHook('agent.offer', routeToMod).catch(routeFailure)
  addHook('prompt.attachment', routeToMod).catch(routeFailure)
  addHook('turn.start', routeToMod).catch(routeFailure)
  addHook('turn.complete', routeToMod).catch(routeFailure)
}

function registerHooks<State extends object, Declared extends Options>(addHook: On, definition: ModDefinition<State, string, Declared>, options: PluginOptions, serve?: ServeCmodPlugin): void {
  permissionCheck = undefined
  registered = definition
  lifecycle = createLifecycle(definition, () => permissionCheck, options, true, serve)
  addHook('session.start', startMod)
  addHook('classic.Setup', routeToMod).catch(routeFailure)
  addHook('classic.SessionStart', routeToMod).catch(routeFailure)
  addHook('classic.SessionEnd', routeToMod).catch(routeFailure)
  addHook('classic.UserPromptSubmit', routeToMod).catch(routeFailure)
  addHook('classic.UserPromptExpansion', routeToMod).catch(routeFailure)
  addHook('classic.InstructionsLoaded', routeToMod).catch(routeFailure)
  addHook('classic.ConfigChange', routeToMod).catch(routeFailure)
  addHook('classic.DirectoryAdded', routeToMod).catch(routeFailure)
  addHook('classic.PreModelSwitch', routeToMod).catch(routeFailure)
  addHook('classic.PostModelSwitch', routeToMod).catch(routeFailure)
  addHook('classic.PermissionDenied', routeToMod).catch(routeFailure)
  addHook('classic.PostToolUse', routeToMod).catch(routeFailure)
  addHook('classic.PostToolUseFailure', routeToMod).catch(routeFailure)
  addHook('classic.PostToolBatch', routeToMod).catch(routeFailure)
  addHook('classic.MessageDisplay', routeToMod).catch(routeFailure)
  addHook('classic.SubagentStart', routeToMod).catch(routeFailure)
  addHook('classic.SubagentStop', routeToMod).catch(routeFailure)
  addHook('classic.TaskCreated', routeToMod).catch(routeFailure)
  addHook('classic.TaskCompleted', routeToMod).catch(routeFailure)
  addHook('classic.TeammateIdle', routeToMod).catch(routeFailure)
  addHook('classic.Elicitation', routeToMod).catch(routeFailure)
  addHook('classic.ElicitationResult', routeToMod).catch(routeFailure)
  addHook('classic.Notification', routeToMod).catch(routeFailure)
  addHook('classic.PreCompact', routeToMod).catch(routeFailure)
  addHook('classic.PostCompact', routeToMod).catch(routeFailure)
  addHook('classic.Stop', routeToMod).catch(routeFailure)
  addHook('classic.StopFailure', routeToMod).catch(routeFailure)
  addHook('classic.WorktreeCreate', routeToMod).catch(routeFailure)
  addHook('classic.WorktreeRemove', routeToMod).catch(routeFailure)
  addHook('tool.call', routeToMod).catch(routeFailure)
  addHook('tool.list', routeToMod).catch(routeFailure)
  addHook('prompt.submit', routeToMod).catch(routeFailure)
  addHook('prompt.context', routeToMod).catch(routeFailure)
  addHook('command.run', routeToMod).catch(routeFailure)
  addHook('session.measure', routeToMod).catch(routeFailure)
  addHook('skill.prompt', routeToMod).catch(routeFailure)
  addHook('ui.press', routeToMod).catch(routeFailure)
  addHook('ui.scroll', routeToMod).catch(routeFailure)
  addHook('ui.close', routeToMod).catch(routeFailure)
  addHook('cmod.call', { to: definition.name }, routeCallToMod).catch(routeCallFailure)
  addHook('session.compact', routeToMod).catch(routeFailure)
  const hotkeyCommands = Object.keys(definition.hotkeys ?? {}).map((hotkey) => hotkeyCommand(definition.name, hotkey))
  if (hotkeyCommands.length > 0) {
    addHook('command.describe', { command: hotkeyCommands }, hideHotkey).catch(hideHotkey)
  }
}

export function registerPermissionCheck(addHook: AddHook): void {
  permissionCheck = permissionRoutes
  addHook('tool.check', routeToMod).catch(routeFailure)
  addHook('classic.PermissionRequest', routeToMod).catch(routeFailure)
}
