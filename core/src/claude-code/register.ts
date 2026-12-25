import type { Args, Caught, Chunk, EngineInterface, EventResult, Frozen, Next, On, PluginOptions, StreamNext, ToolCallArgs } from 'claude-code'
import { hotkeyCommand } from '../records.js'
import { createModRuntime, harnessEventOf, type ByteRange, type HarnessSession, type HarnessUi, type ModRuntime, type ReadFile } from '../harness.js'
import type { ModDefinition } from '../mod.js'
import type { Options } from '../options.js'
import type { RoutedEvent } from '../harness.js'
import { permissionRoutes, type PermissionRoutes } from '../runtime/permission-check.js'
import { recordHook } from '../runtime/hook-times.js'
import { serveCmodPlugin } from '../runtime/serve-cmod-plugin.js'
import type { ServeCmodPlugin } from '../runtime/lifecycle.js'
import type { PartsRedrawn } from '../runtime/widgets.js'
import { modComponents } from '../ui/styles.js'
import { readDevice } from '../runtime/device.js'
import { cmodStore } from '../runtime/programs.js'
import { claudeCodeSession, whenUnlocked, type ClaudeCodeSession, type ClaudeCodeTable } from './session.js'

let runtime: ModRuntime

let bound: ClaudeCodeSession

let permissionCheck: PermissionRoutes | undefined

const registeredKey = Symbol.for('cmodjs.core.registeredMod')

type RegisteredHolder = { [registeredKey]?: ModDefinition<object> }

export function registeredMod(): ModDefinition<object> | undefined {
  return (globalThis as RegisteredHolder)[registeredKey]
}

type PassOn<N extends RoutedEvent> = { readonly event: N; readonly signal: AbortSignal; (e: never): Promise<EventResult<N>> }

type Handled = (variant: RoutedEvent, input: unknown, next: unknown) => Promise<unknown>

type FailureHandled = { failed(variant: RoutedEvent, input: unknown, next: unknown): Promise<unknown> }

const handlerOf = (event: RoutedEvent) => runtime[harnessEventOf(event)] as unknown as Handled & FailureHandled

function claudeCodeOf($: EngineInterface, isInteractive: boolean | undefined): ClaudeCodeTable {
  const session: HarnessSession = {
    plugin: { name: $.plugin.name, root: $.plugin.root },
    process: {
      run: (argv, init) => $.process.run(argv, init),
      spawn: (request) => $.process.spawn(request),
      hookEnv: () => $.process.hookEnv(),
    },
    fs: {
      read: ((path: string, range?: ByteRange) => (range === undefined ? $.fs.read(path) : $.fs.read(path, range))) as ReadFile,
      write: (path, text) => $.fs.write(path, text),
      rename: (from, to) => $.fs.rename(from, to),
      list: (path) => $.fs.list(path),
      exists: (path) => $.fs.exists(path),
      stat: (path, options) => $.fs.stat(path, options),
    },
    http: { fetch: (url, init) => $.http.fetch(url, init as never), stream: (url, init, options) => $.http.stream(url, init as never, options) as never },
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
      isInteractive: async () => isInteractive ?? true,
      version: async () => (await $.session.version()).version,
      info: () => $.session.info(),
      messages: (async (args?: object) => {
        const read: unknown = args === undefined ? await $.session.messages() : await $.session.messages(args as never)
        if (!Array.isArray(read)) throw new Error(`Claude Code did not give the session's messages: ${String((read as { deny?: unknown }).deny)}`)
        return read
      }) as never,
      append: (args) => $.session.append(args),
      send: (args) => $.session.send(args),
    },
    prompt: { submit: (args) => $.prompt.submit(args), read: () => $.prompt.read(), fill: (args) => $.prompt.fill(args) },
    turn: { abort: (args) => $.turn.abort(args as never) },
    model: { complete: (request, options) => $.model.complete(request as never, options) },
    command: { register: (command) => $.command.register(command), list: () => $.command.list(), run: (args) => $.command.run(args) },
    tool: { register: (tool) => $.tool.register(tool as never), list: () => $.tool.list(), call: (input) => $.tool.call(input as ToolCallArgs) },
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
    device: { read: async () => readDevice(session, await cmodStore({ ...session, ui })) },
    cmod: { call: (input) => $.cmod.call(input) },
  }
  const ui: HarnessUi = {
    log: (text, options) => $.ui.log(text, options),
    warn: (_id, text) => $.ui.log(text, { to: 'debug' }),
    notice: (toolUseId, text) => $.ui.notice(toolUseId, text),
    toast: (text, options) => $.ui.toast(text, options),
    invalidate: (event, loop) => (loop === undefined ? $.ui.invalidate(event as never) : $.ui.invalidate(event as never, loop)),
    ask: (question, options) => $.ui.ask(question, options),
    open: (pane) => $.ui.open(pane),
    close: (pane) => $.ui.close(pane),
    panes: () => $.ui.panes(),
    scroll: (args) => $.ui.scroll(args),
    copy: (args) => $.ui.copy(args),
    focus: (args) => $.ui.focus(args),
    resolve: (render) => $.ui.resolve(render as never),
  }
  return { session, ui }
}

function startMod($: EngineInterface, eventInput: Frozen<Args<'session.start'>>, passOn: Next<'session.start'>): Promise<EventResult<'session.start'>> {
  bound.bind(claudeCodeOf($, (eventInput as { readonly isInteractive?: boolean }).isInteractive))
  return handlerOf('session.start')('session.start', eventInput, passOn) as Promise<EventResult<'session.start'>>
}

function routeToMod<N extends RoutedEvent>(_$: EngineInterface, eventInput: Frozen<Args<N>>, passOn: PassOn<N>): Promise<EventResult<N>> {
  return recordHook(passOn.event, () => performance.now(), (timed) => handlerOf(passOn.event)(passOn.event, eventInput, timed(passOn))) as Promise<EventResult<N>>
}

/** The hook above that names no plugin hears only the presses on what this plugin drew, so this one hears every mod's and only marks the session touched. */
function touchedByPress(_$: EngineInterface, eventInput: Frozen<Args<'ui.press'>>, passOn: PassOn<'ui.press'>): Promise<EventResult<'ui.press'>> {
  runtime.touch()
  return passOn(eventInput as never)
}

function routeFailure<N extends RoutedEvent>(_$: EngineInterface, eventInput: Frozen<Args<N>>, passOn: PassOn<N> & Caught): Promise<EventResult<N>> {
  return handlerOf(passOn.event).failed(passOn.event, eventInput, passOn) as Promise<EventResult<N>>
}

function routeCallToMod(_$: EngineInterface, eventInput: Frozen<Args<'cmod.call'>>, passOn: PassOn<'cmod.call'>): Promise<EventResult<'cmod.call'>> {
  return handlerOf(passOn.event)(passOn.event, eventInput, passOn) as Promise<EventResult<'cmod.call'>>
}

function routeCallFailure(_$: EngineInterface, eventInput: Frozen<Args<'cmod.call'>>, passOn: PassOn<'cmod.call'> & Caught): Promise<EventResult<'cmod.call'>> {
  return handlerOf(passOn.event).failed(passOn.event, eventInput, passOn) as Promise<EventResult<'cmod.call'>>
}

async function* hearStep(_$: EngineInterface, eventInput: Frozen<Args<'turn.step'>>, passOn: StreamNext<'turn.step'>): AsyncGenerator<Chunk<'turn.step'>, EventResult<'turn.step'>> {
  const response = passOn(eventInput)
  const first = await response.next()
  void handlerOf('turn.step')('turn.step', eventInput, async () => undefined)
  if (first.done === true) return first.value
  yield first.value
  return yield* response
}

function hideHotkey(_$: EngineInterface, eventInput: Frozen<Args<'command.describe'>>, passOn: Next<'command.describe'>): Promise<EventResult<'command.describe'>> {
  return handlerOf('command.describe')('command.describe', eventInput, passOn) as Promise<EventResult<'command.describe'>>
}

export type AddHook = On

export type { PluginOptions }

export { serveCmodPlugin }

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
  addHook('turn.step', hearStep)
  addHook('turn.complete', routeToMod).catch(routeFailure)
  addHook('ui.press', { plugin: '*' }, touchedByPress)
}

function registerHooks<State extends object, Declared extends Options>(addHook: On, definition: ModDefinition<State, string, Declared>, options: PluginOptions, serve?: ServeCmodPlugin): void {
  permissionCheck = undefined
  ;(globalThis as RegisteredHolder)[registeredKey] = definition
  bound = claudeCodeSession()
  runtime = createModRuntime(bound.session, definition, bound.ui, { options, permissionRoutes: () => permissionCheck, ...(serve === undefined ? {} : { serve }) })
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
