import { ProcessId } from '../ids.js'
import type { SessionData } from '../session/conversation.js'
import type { ClaudeCodeStatus, ProcessStatus, SessionProcess } from '../session/session.js'

export type ToldProcess = { readonly status?: ClaudeCodeStatus; readonly hasBackgroundWork?: boolean }

const processOfWords = { busy: 'running', waiting: 'waiting', idle: 'ready' } as const satisfies Readonly<Record<Exclude<ClaudeCodeStatus, 'shell'>, ProcessStatus>>

export function claudeCodeProcess(words: ClaudeCodeStatus | undefined, told: ToldProcess = {}): Pick<SessionProcess, 'status' | 'hasBackgroundWork'> {
  const hasBackgroundWork = told.hasBackgroundWork === true
  if (words === undefined) return { status: 'starting', hasBackgroundWork }
  if (words !== 'shell') return { status: processOfWords[words], hasBackgroundWork }
  return told.status === 'idle' ? { status: 'ready', hasBackgroundWork: true } : { status: 'running', hasBackgroundWork }
}

export function processStatusOf({ process, status }: SessionData): Pick<SessionProcess, 'status' | 'hasBackgroundWork'> {
  if (process?.status !== undefined) return { status: process.status, hasBackgroundWork: process.hasBackgroundWork === true }
  return claudeCodeProcess(status, process?.hasBackgroundWork === undefined ? {} : { hasBackgroundWork: process.hasBackgroundWork })
}

export function processOf(data: SessionData): SessionProcess | undefined {
  if (data.process === undefined) return undefined
  const { pid, startedAt } = data.process
  const since = data.process.statusSince ?? data.statusSince
  return { id: data.process.id ?? ProcessId.of(pid, startedAt), pid, startedAt, ...processStatusOf(data), ...(since === undefined ? {} : { statusSince: since }), runner: data.process.runner ?? { kind: 'detached' }, isOwned: data.process.isOwned === true }
}
