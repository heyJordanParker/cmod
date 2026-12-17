import type { Args, Caught, EngineInterface, EventResult, Frozen, Next, On, PluginOptions } from 'claude-code'
import { hotkeyCommand } from '../records.js'
import { createModRuntime, harnessEventOf, type ModRuntime } from '../harness.js'
import type { ModDefinition } from '../mod.js'
import type { Options } from '../options.js'
import type { RoutedEvent } from '../harness.js'
import { permissionRoutes, type PermissionRoutes } from '../runtime/permission-check.js'
import { serveCmodPlugin } from '../runtime/serve-cmod-plugin.js'
import type { ServeCmodPlugin } from '../runtime/lifecycle.js'
import type { PartsRedrawn } from '../runtime/widgets.js'
import { modComponents } from '../ui/styles.js'
import { claudeCodeSession, type ClaudeCodeSession } from './session.js'

let runtime: ModRuntime

let bound: ClaudeCodeSession

let permissionCheck: PermissionRoutes | undefined

let registered: ModDefinition<object> | undefined

export function registeredMod(): ModDefinition<object> | undefined {
  return registered
}

type PassOn<N extends RoutedEvent> = { readonly event: N; readonly signal: AbortSignal; (e: never): Promise<EventResult<N>> }

type Handled = (variant: RoutedEvent, input: unknown, next: unknown) => Promise<unknown>

type FailureHandled = { failed(variant: RoutedEvent, input: unknown, next: unknown): Promise<unknown> }

const handlerOf = (event: RoutedEvent) => runtime[harnessEventOf(event)] as unknown as Handled & FailureHandled

function startMod($: EngineInterface, eventInput: Frozen<Args<'session.start'>>, passOn: Next<'session.start'>): Promise<EventResult<'session.start'>> {
  bound.bind($, (eventInput as { readonly isInteractive?: boolean }).isInteractive)
  return handlerOf('session.start')('session.start', eventInput, passOn) as Promise<EventResult<'session.start'>>
}

function routeToMod<N extends RoutedEvent>(_$: EngineInterface, eventInput: Frozen<Args<N>>, passOn: PassOn<N>): Promise<EventResult<N>> {
  return handlerOf(passOn.event)(passOn.event, eventInput, passOn) as Promise<EventResult<N>>
}

function routeFailure<N extends RoutedEvent>(_$: EngineInterface, eventInput: Frozen<Args<N>>, passOn: PassOn<N> & Caught): Promise<EventResult<N>> {
  return handlerOf(passOn.event).failed(passOn.event, eventInput, passOn) as Promise<EventResult<N>>
}

const routeCallToMod = routeToMod

const routeCallFailure = routeFailure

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
  addHook('turn.complete', routeToMod).catch(routeFailure)
}

function registerHooks<State extends object, Declared extends Options>(addHook: On, definition: ModDefinition<State, string, Declared>, options: PluginOptions, serve?: ServeCmodPlugin): void {
  permissionCheck = undefined
  registered = definition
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
