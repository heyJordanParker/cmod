import type { CmodDependencies, EventInput, EventAnswer } from '../harness.js'
import { cmodPluginName, installFix } from '../records.js'
import { messageOf } from '../utils/text.js'
import type { ModSession } from '../harness.js'
import { callDeadline, hookMs } from './deadline.js'
import type { Router } from './router.js'

export { cmodPluginName } from '../records.js'

export const loadedMethod = 'cmod:isLoaded'
export const modPendingStepsMethod = 'cmod:modPendingSteps'
export const modFinishStepsMethod = 'cmod:modFinishSteps'
export const openStepsMethod = 'cmod:openSteps'
export const needsReloadMethod = 'cmod:needsReload'
export const drawStepMethod = 'cmod:drawStep'
export const pressStepMethod = 'cmod:pressStep'
export const closeStepMethod = 'cmod:closeStep'

export async function answerCall(name: string, api: { readonly [method: string]: (input: never) => unknown }, e: EventInput<'cmod.call'>): Promise<EventAnswer<'cmod.call'>> {
  const method = Object.hasOwn(api, e.method) ? api[e.method] : undefined
  if (method === undefined) return { deny: noMethod(name, e.method) }
  try {
    return { value: passable(e.method, await method(e.input as never), '') }
  } catch (error) {
    return { deny: `${name}: ${messageOf(error)}` }
  }
}

export function passable(method: string, value: unknown, path: string): unknown {
  if (typeof value === 'function' || typeof value === 'symbol') throw new Error(`${method} returned a value Claude Code cannot pass between plugins: ${path === '' ? 'the answer' : path} is a ${typeof value}.`)
  if (Array.isArray(value)) return value.map((item, index) => passable(method, item, `${path}[${index}]`))
  if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype) return value
  return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, passable(method, item, path === '' ? field : `${path}.${field}`)]))
}

export function dependencyCalls(claude: ModSession, within: (call: string, task: Promise<unknown>) => Promise<unknown>): CmodDependencies {
  const methodsOf = (to: string) =>
    new Proxy(
      {},
      { get: (_methods, method) => (typeof method === 'string' && method !== 'then' ? (input: unknown) => within(`mod.dependencies.${to}.${method}`, whileInstalling(to, () => claude.cmod.call({ to, method, input }), claude.clock.after, callDeadline.ms)) : undefined) },
    )
  return new Proxy({}, { get: (_dependencies, to) => (typeof to === 'string' && to !== 'then' ? methodsOf(to) : undefined) }) as CmodDependencies
}

export function withBareRefusals(claude: ModSession): ModSession {
  const prefix = `${claude.plugin.name}: $.cmod.call: `
  const call: ModSession['cmod']['call'] = (input) =>
    claude.cmod.call(input).catch((error: unknown) => {
      const message = messageOf(error)
      throw message.startsWith(prefix) ? new Error(message.slice(prefix.length), { cause: error }) : error
    })
  return { ...claude, cmod: { call } }
}

export function timingCalls(claude: ModSession): ModSession {
  const call: ModSession['cmod']['call'] = async (input) => {
    const start = performance.now()
    try {
      return await claude.cmod.call(input)
    } finally {
      claude.ui.log(`${claude.plugin.name}: cmod.call ${input.to}.${input.method} took ${Math.round(performance.now() - start)} ms`, { to: 'debug' })
    }
  }
  return { ...claude, cmod: { call } }
}

export function answeringOwnCalls(claude: ModSession, router: Router): ModSession {
  const name = claude.plugin.name
  const call: ModSession['cmod']['call'] = async (input) => {
    if (input.to !== name) return claude.cmod.call(input)
    const answer = await router.dispatch('cmod.call', { ...input, caller: name }, async () => ({ deny: noMethod(name, input.method) }))
    if (answer.deny !== undefined) throw new Error(answer.deny)
    return answer.value
  }
  return { ...claude, cmod: { call } }
}

export function noMethod(name: string, method: string): string {
  return `${name} has no method ${method}.`
}

export function isNoMethod(name: string, method: string, error: unknown): boolean {
  return messageOf(error).endsWith(noMethod(name, method))
}

export function notInstalled(name: string): string {
  return `${name} is not installed. ${installFix}`
}

export function isNotInstalled(name: string, error: unknown): boolean {
  return messageOf(error).endsWith(notInstalled(name))
}

const installingText = " is installing. Try again when it's ready."

export function stillInstalling(name: string): string {
  return `${name}${installingText}`
}

export function isInstalling(error: unknown): boolean {
  return messageOf(error).endsWith(installingText)
}

export function isStillInstalling(name: string, error: unknown): boolean {
  return messageOf(error).endsWith(stillInstalling(name))
}

export function whileCmodInstalls<Answer>(call: () => Promise<Answer>, after: (ms: number, fire: () => void) => unknown, givesUpMs: number): Promise<Answer> {
  return whileInstalling(cmodPluginName, call, after, givesUpMs)
}

export async function whileInstalling<Answer>(to: string, call: () => Promise<Answer>, after: (ms: number, fire: () => void) => unknown, givesUpMs: number): Promise<Answer> {
  for (let waited = 0; ; waited += installRetryMs) {
    try {
      return await call()
    } catch (error) {
      if (!isStillInstalling(to, error) || waited >= givesUpMs) throw error
      await new Promise<void>((resolve) => after(installRetryMs, resolve))
    }
  }
}

export const installRetryMs = 1000

export function didNotAnswer(name: string): string {
  return `${name} did not answer in time, so Claude Code went on without it.`
}

export const overranHook = `it ran past the ${hookMs / 1000} s Claude Code gives a hook`

export function isUnanswered(error: unknown): boolean {
  const refusals = [stillInstalling(''), didNotAnswer(''), `: ${overranHook}`]
  for (let cause = error; cause !== undefined; cause = cause instanceof Error ? cause.cause : undefined) {
    const message = messageOf(cause)
    if (refusals.some((refusal) => message.endsWith(refusal))) return true
  }
  return false
}
