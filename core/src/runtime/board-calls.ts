import { agentIdPattern, SessionId } from '../ids.js'
import { listenerMs, listenerRestMs } from './deadline.js'
import { isHeardAt, type Implementation, type Listening } from './interfaces.js'
import { isConnectionGone, RpcError, rpcCodes } from './rpc.js'
import type { SentMatcher } from '../utils/matcher.js'
import { isObject } from '../records.js'
import { messageOf } from '../utils/text.js'

export type BoardListener = { readonly caller?: string; readonly matcher?: SentMatcher }

export type AskedListener = Pick<Listening, 'id' | 'caller' | 'matcher' | 'timeoutMs' | 'onFailure'> & { readonly connection: object; readonly isLive: () => boolean; ask(payload: unknown, signal: AbortSignal): Promise<unknown> }

export const boardCallEvent = 'Call'

const unheard: readonly string[] = ['versions', 'inboxRestoreFollows', 'inboxMarkPosts']

export function boardMethodName(method: string): string {
  if (method === 'tasksBlockedBy') return 'tasks.block'
  const grouped = /^(tasks|inbox)([A-Z])(\w*)$/.exec(method)
  return grouped === null ? method : `${grouped[1]}.${grouped[2]?.toLowerCase()}${grouped[3]}`
}

export function heardBoard({
  implementation,
  listeners,
  kept,
  nameOf,
  now,
  after,
  report,
}: {
  readonly implementation: Implementation
  readonly listeners: (session: SessionId) => readonly AskedListener[]
  readonly kept: (session: SessionId) => readonly BoardListener[]
  readonly nameOf: (session: SessionId) => Promise<string>
  readonly now: () => number
  readonly after: (ms: number, run: () => void) => unknown
  readonly report: (error: unknown) => void
}): { readonly implementation: Implementation; moved(): void } {
  const waiting = new Set<() => void>()
  const restingUntil = new WeakMap<object, Map<string, number>>()
  const met = (isMet: () => boolean, ms: number) => {
    let resolve: (isMet: boolean) => void = () => undefined
    const promise = new Promise<boolean>((settled) => void (resolve = settled))
    const settle = (answer: boolean) => {
      waiting.delete(check)
      resolve(answer)
    }
    const check = () => {
      if (isMet()) settle(true)
    }
    waiting.add(check)
    after(ms, () => settle(false))
    check()
    return { promise, stop: () => settle(false) }
  }

  const starting = async (session: SessionId): Promise<never> => {
    throw new RpcError(rpcCodes.invalidParams, `${await nameOf(session)} is starting. Run it again.`, { code: 'starting', status: 503 })
  }

  const asked = async (listener: AskedListener, payload: unknown, ms: number): Promise<{ readonly answer: unknown } | { readonly error: unknown } | 'gone' | 'late'> => {
    const passed = new AbortController()
    const left = met(() => !listener.isLive(), ms)
    const answer = await Promise.race([
      listener.ask(payload, passed.signal).then(
        (given) => ({ answer: given }),
        (error: unknown) => (isConnectionGone(error) ? ('gone' as const) : { error }),
      ),
      left.promise.then((isGone) => (isGone ? ('gone' as const) : ('late' as const))),
    ])
    left.stop()
    if (answer === 'gone' || answer === 'late') passed.abort()
    return answer
  }

  const decided = async (session: SessionId, method: string, given: readonly unknown[]): Promise<{ readonly args: readonly unknown[] } | { readonly result: unknown }> => {
    const payloadOf = (args: readonly unknown[]) => ({ session, method, args })
    const hears = (listener: BoardListener) => isHeardAt(listener, [], payloadOf(given))
    const wanted = kept(session).filter(hears)
    const lost = new Set<object>()
    const live = () => listeners(session).filter((listener) => hears(listener) && listener.isLive() && !lost.has(listener.connection))
    const isUp = () => {
      const up = live()
      return wanted.every(({ caller }) => up.some((listener) => listener.caller === caller))
    }
    const until = now() + listenerMs
    for (;;) {
      if (!isUp() && !(await met(isUp, Math.max(until - now(), 0)).promise)) return starting(session)
      let args = given
      let isAgain = false
      for (const listener of live()) {
        const isWanted = wanted.some(({ caller }) => caller === listener.caller)
        const canRest = !isWanted && listener.onFailure !== 'refuse'
        if (canRest && (restingUntil.get(listener.connection)?.get(listener.id) ?? 0) > now()) continue
        const ms = isWanted ? Math.min(listener.timeoutMs ?? listenerMs, Math.max(until - now(), 0)) : (listener.timeoutMs ?? listenerMs)
        const heard = await asked(listener, payloadOf(args), ms)
        if (heard === 'gone' && isWanted) {
          lost.add(listener.connection)
          isAgain = true
          break
        }
        if (heard === 'gone') continue
        if (heard === 'late' || 'error' in heard) {
          const failed = heard === 'late' ? `beforeCall passed its ${ms / 1000} s timeout` : messageOf(heard.error)
          report(new Error(`${listener.caller ?? 'a mod'} did not decide ${method}: ${failed}`))
          if (heard === 'late' && isWanted) return starting(session)
          if (!canRest) return refused(method, failed)
          restingUntil.set(listener.connection, (restingUntil.get(listener.connection) ?? new Map<string, number>()).set(listener.id, now() + listenerRestMs))
          continue
        }
        const { answer } = heard
        if (!isObject(answer)) continue
        if (typeof answer['refuse'] === 'string') return refused(method, answer['refuse'])
        if ('result' in answer) return { result: answer['result'] }
        if (Array.isArray(answer['args'])) args = answer['args']
      }
      if (!isAgain) return { args }
    }
  }

  const heard = (name: string, run: (...args: unknown[]) => unknown) => async (as: unknown, ...given: unknown[]) => {
    if (isObject(as) && as['isDeciding'] === true) return run(as['session'], ...given)
    if (typeof as !== 'string' || agentIdPattern.test(as)) return run(as, ...given)
    const decision = await decided(SessionId.parse(as), boardMethodName(name), given)
    return 'result' in decision ? decision.result : run(as, ...decision.args)
  }

  return {
    implementation: Object.fromEntries(Object.entries(implementation).map(([name, run]) => [name, unheard.includes(name) ? run : heard(name, run as (...args: unknown[]) => unknown)])),
    moved: () => {
      for (const check of waiting) check()
    },
  }
}

const refused = (method: string, reason: string): never => {
  throw new RpcError(rpcCodes.invalidParams, `A beforeCall listener refused ${method}: ${reason}`, { code: 'refused', status: 403 })
}
