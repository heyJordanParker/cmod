import type { HarnessSession, HarnessUi } from '../harness.js'
import { heldLock } from '../runtime/held.js'
import { messageOf } from '../utils/text.js'

const lockedRetryMs = [100, 300, 600] as const

const timers = globalThis as unknown as { setTimeout(run: () => void, ms: number): unknown }

export async function whenUnlocked(write: () => Promise<void>): Promise<void> {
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

export type ClaudeCodeTable = { readonly session: HarnessSession; readonly ui: HarnessUi }

export type ClaudeCodeSession = ClaudeCodeTable & { bind(table: ClaudeCodeTable): void }

const nouns = ['plugin', 'process', 'fs', 'http', 'settings', 'config', 'store', 'clock', 'session', 'prompt', 'turn', 'model', 'command', 'tool', 'agent', 'env', 'device', 'cmod'] as const satisfies readonly (keyof HarnessSession)[]

function forwarded<T extends object>(read: () => T): T {
  return new Proxy({} as T, {
    get: (_target, key) => {
      const value = read()[key as keyof T]
      return typeof value === 'function' ? value.bind(read()) : value
    },
    has: (_target, key) => key in read(),
    ownKeys: () => Reflect.ownKeys(read()),
    getOwnPropertyDescriptor: (_target, key) => {
      const described = Reflect.getOwnPropertyDescriptor(read(), key)
      return described === undefined ? undefined : { ...described, configurable: true }
    },
  })
}

export function claudeCodeSession(): ClaudeCodeSession {
  let current: ClaudeCodeTable | undefined
  const table = () => {
    if (current === undefined) throw new Error('The mod has no Claude Code session until session.start.')
    return current
  }
  return {
    session: Object.fromEntries(nouns.map((noun) => [noun, forwarded(() => table().session[noun])])) as unknown as HarnessSession,
    ui: forwarded(() => table().ui),
    bind(bound) {
      current = bound
    },
  }
}
