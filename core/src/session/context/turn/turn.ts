import type { RecordPart } from '../../session.js'
import type { Device } from './device.js'
import type { Message } from './message/message.js'
import type { Prompt } from './message/prompt.js'

export const TurnStart = 'turnStart'

export const TurnEnd = 'turnEnd'

export type Turn = RecordPart & {
  readonly prompt: Prompt
  readonly context: number
  readonly openedAt: string
  readonly closedAt?: string
  readonly answer?: string
  readonly reason?: 'answered' | 'stopped' | 'failed'
  readonly failure?: string
  readonly device?: Device
  readonly isAfterRefusal?: true
  messages(): Promise<Message[]>
  stop(): Promise<void>
}
