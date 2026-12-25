import type { JsonValue } from './records.js'

export type Attributes = Readonly<Record<string, JsonValue>>

export type Request = {
  readonly model: string
  readonly kind: 'turn' | 'subagent' | 'compaction' | 'other' | 'mod'
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheCreation: number
  readonly costUsd: number | null
  readonly durationMs: number | null
}
