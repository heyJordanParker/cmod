import type { SubagentId } from '../ids.js'
import type { Message } from './context/turn/message/message.js'
import type { RecordPart, SubagentOwner } from './session.js'

export const Subagent = 'task'

export const SubagentStart = 'taskStart'

export const SubagentEnd = 'taskEnd'

export type SubagentStatus = 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed'

export type Subagent = RecordPart & {
  readonly id: SubagentId
  readonly title: string
  readonly owner: SubagentOwner
  readonly openedBy: string
  readonly openedAt: string
  readonly closedAt?: string
  readonly status?: SubagentStatus
  readonly name?: string
  readonly spawnedBy?: string
  readonly isBackground?: true
  subagents(): Promise<Subagent[]>
  messages(): Promise<Message[]>
}
