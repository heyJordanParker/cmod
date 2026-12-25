import { ProcessId } from '../ids.js'
import type { SessionData } from '../session/conversation.js'
import type { Job, ProcessStatus, SessionProcess } from '../session/session.js'

export type ClaudeCodeStatus = 'busy' | 'shell' | 'idle' | 'waiting'

export type ToldWire = Pick<SessionData, 'waitingFor' | 'contextPercent' | 'lastTurn' | 'openCall'> & { readonly status?: ClaudeCodeStatus; readonly hasBackgroundWork?: boolean; readonly jobs?: readonly Job[]; readonly permissionMode?: string
  /** How many times a person or another session has prompted the session since its cmod plugin started. */
  readonly askedTimes?: number
}

export type Told = Omit<ToldWire, 'status'> & { readonly status?: ProcessStatus }

export type ToldProcess = { readonly status?: ClaudeCodeStatus; readonly hasBackgroundWork?: boolean }

const processOfWords = { busy: 'running', waiting: 'waiting', idle: 'ready' } as const satisfies Readonly<Record<Exclude<ClaudeCodeStatus, 'shell'>, ProcessStatus>>

export function claudeCodeProcess(words: ClaudeCodeStatus | undefined, told: ToldProcess = {}): Pick<SessionProcess, 'status' | 'hasBackgroundWork'> {
  const hasBackgroundWork = told.hasBackgroundWork === true
  if (words === undefined) return { status: 'starting', hasBackgroundWork }
  if (words !== 'shell') return { status: processOfWords[words], hasBackgroundWork }
  return told.status === 'idle' ? { status: 'ready', hasBackgroundWork: true } : { status: 'running', hasBackgroundWork: true }
}

export function toldOf({ status, ...rest }: ToldWire): Told {
  return { ...rest, ...(status === undefined ? {} : { status: claudeCodeProcess(status, rest).status }) }
}

export function processOf(data: Pick<SessionData, 'process'>): SessionProcess | undefined {
  if (data.process === undefined) return undefined
  const { pid, startedAt } = data.process
  const jobs = data.process.jobs ?? []
  return {
    id: data.process.id ?? ProcessId.of(pid, startedAt),
    pid,
    startedAt,
    status: data.process.status ?? 'starting',
    ...(data.process.statusSince === undefined ? {} : { statusSince: data.process.statusSince }),
    jobs,
    hasBackgroundWork: jobs.length > 0 || data.process.hasBackgroundWork === true,
    runner: data.process.runner ?? { kind: 'detached' },
    isOwned: data.process.isOwned === true,
  }
}
