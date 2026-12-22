import { holdsMetadata, isObject, type Metadata } from '../records.js'
import type { SessionData } from '../session/conversation.js'
import type { SessionPart } from '../session/session.js'
import type { RpcMessage } from './rpc.js'

export const statusFields = ['process', 'waitingFor', 'contextPercent', 'lastTurn', 'openCall', 'activity'] as const satisfies readonly (keyof SessionData)[]

export const copiedParts: readonly SessionPart[] = ['running', 'title', 'metadata', 'visit', 'status', 'deleted']

type Row = Readonly<Record<string, unknown>>

export const withStatus = (row: Row, status: Row): Row => ({ ...Object.fromEntries(Object.entries(row).filter(([key]) => !(statusFields as readonly string[]).includes(key))), ...status })

export function applyChange(rows: Map<string, SessionData>, change: unknown): string | undefined {
  if (!isObject(change) || typeof change['session'] !== 'string') return undefined
  const session = change['session']
  if ([...rows.values()].some((row) => row.branches?.some((branch) => branch === session) === true)) return undefined
  if (change['part'] === 'deleted' || change['data'] === null) rows.delete(session)
  else if (isObject(change['data'])) rows.set(session, change['data'] as SessionData)
  else if (isObject(change['status']) && rows.has(session)) rows.set(session, withStatus(rows.get(session) as Row, change['status']) as SessionData)
  else return undefined
  return session
}

export function sessionsInScope(rows: Iterable<SessionData>, scope: unknown): SessionData[] {
  const given = isObject(scope) ? scope : {}
  const all = [...rows]
  const project = typeof given['project'] === 'string' && given['everyProject'] !== true ? given['project'] : undefined
  const repository = typeof given['repository'] === 'string' ? given['repository'] : all.filter((row) => row.cwd === project && row.repository !== undefined).sort((left, right) => (left.lastAt < right.lastAt ? 1 : -1))[0]?.repository
  const since = typeof given['since'] === 'string' ? given['since'] : ''
  const wanted = isObject(given['metadata']) ? (given['metadata'] as Metadata) : {}
  return all
    .filter((row) => project === undefined || row.project === project || (repository !== undefined && row.repository === repository))
    .filter((row) => row.lastAt >= since && (typeof given['running'] !== 'boolean' || row.isRunning === given['running']) && holdsMetadata(row.metadata, wanted))
    .sort((left, right) => (left.lastAt < right.lastAt ? 1 : left.lastAt > right.lastAt ? -1 : 0))
}

type Told = { readonly id: string; readonly payload: Row; readonly cursor?: string; readonly prior?: string }

const toldOf = (message: RpcMessage): Told | undefined => {
  if (!('method' in message) || 'id' in message || message.method !== '$/on' || !isObject(message.params)) return undefined
  const { id, payload } = message.params
  return typeof id === 'string' && isObject(payload) && typeof payload['session'] === 'string' ? (message.params as Told) : undefined
}

const mergedPayload = (older: Row, newer: Row): Row | undefined => {
  if (isObject(newer['data']) || newer['data'] === null) return newer
  if (!isObject(newer['status'])) return undefined
  if (isObject(older['data'])) return { ...newer, data: withStatus(older['data'], newer['status']) }
  return isObject(older['status']) ? newer : undefined
}

export function isSessionChange(message: RpcMessage): boolean {
  return toldOf(message) !== undefined
}

export function queueChange(queue: RpcMessage[], message: RpcMessage): void {
  const told = toldOf(message)
  const at = told === undefined ? -1 : queue.findLastIndex((each) => toldOf(each)?.id === told.id && toldOf(each)?.payload['session'] === told.payload['session'])
  const older = at === -1 ? undefined : toldOf(queue[at] as RpcMessage)
  const payload = told === undefined || older === undefined ? undefined : mergedPayload(older.payload, told.payload)
  if (told === undefined || older === undefined || payload === undefined) {
    queue.push(message)
    return
  }
  queue.splice(at, 1)
  const linked = (each: Told): Told => {
    if (each.id !== older.id || each.prior === undefined || each.prior !== older.cursor) return each
    const unlinked = Object.fromEntries(Object.entries(each).filter(([key]) => key !== 'prior')) as Told
    return older.prior === undefined ? unlinked : { ...unlinked, prior: older.prior }
  }
  for (const [index, each] of queue.entries()) {
    const queued = toldOf(each)
    if (queued !== undefined) queue[index] = { jsonrpc: '2.0', method: '$/on', params: linked(queued) }
  }
  queue.push({ jsonrpc: '2.0', method: '$/on', params: linked({ ...told, payload }) })
}
