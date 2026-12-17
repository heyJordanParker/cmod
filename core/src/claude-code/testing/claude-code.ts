import type { Args, ClassicHookInputs, EventResult } from 'claude-code'
import type { Hook, RoutedEvent } from '../../runtime/hooks.js'

type FilledField = 'session_id' | 'transcript_path' | 'cwd' | 'hook_event_name' | 'tool_use_id'

export type HookInputOf<H extends Hook | 'PreToolUse'> = Omit<ClassicHookInputs[H], FilledField> & Partial<Pick<ClassicHookInputs[H], FilledField & keyof ClassicHookInputs[H]>>

export type ClaudeCode = {
  fire<H extends Hook | 'PreToolUse'>(hook: H, input: HookInputOf<H>, below?: EventResult<`classic.${H}`>, signal?: AbortSignal): Promise<EventResult<`classic.${H}`>>
  fire<N extends RoutedEvent>(event: N, input: Args<N>, below?: EventResult<N>, signal?: AbortSignal): Promise<EventResult<N>>
}

const drivers = new WeakMap<object, ClaudeCode>()

export function keepClaudeCode(tested: object, driver: ClaudeCode): void {
  drivers.set(tested, driver)
}

export function claudeCodeOf(tested: object): ClaudeCode {
  const driver = drivers.get(tested)
  if (driver === undefined) throw new Error('claudeCodeOf takes a mod testMod returned.')
  return driver
}

const stores = new WeakMap<object, Map<string, unknown>>()

export function keepStore(tested: object, store: Map<string, unknown>): void {
  stores.set(tested, store)
}

export function storeOf(tested: object): Map<string, unknown> {
  const store = stores.get(tested)
  if (store === undefined) throw new Error('storeOf takes a mod testMod returned.')
  return store
}
