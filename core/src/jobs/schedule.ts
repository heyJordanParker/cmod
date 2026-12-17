import type { Job } from '../mod.js'
import { onStateChange } from '../runtime/state.js'
import { engineOf } from '../runtime/engine.js'
import type { Subscription } from '../utils/subscription.js'

export type ScheduledPrompt = { readonly cron: string; readonly prompt: string }

const scheduleCounts = new WeakMap<object, number>()

export function schedule<State extends object = Record<never, never>>(entry: ScheduledPrompt | ((state: State) => ScheduledPrompt | undefined)): Job<Subscription, State> {
  if (typeof entry !== 'function') checked(entry)

  return (job) => {
    const { mod } = job
    const { claude, report: reportFailure } = engineOf(mod)
    const order = scheduleCounts.get(mod) ?? 0
    scheduleCounts.set(mod, order + 1)
    const storeKey = `cmod:schedule:${order}`
    const report = (message: string, error: unknown) => reportFailure({ id: storeKey, message: `The schedule ${message}`, error })
    let current: { readonly id: string; readonly wanted: string } | undefined
    let isQueued = false

    const remove = async (id: string) => {
      await claude.tool.call({ tool: 'CronDelete', id }).catch((error: unknown) => report(`could not delete its last cron ${id}`, error))
      await claude.store.delete(storeKey)
    }

    const update = async () => {
      isQueued = false
      let next: ScheduledPrompt | undefined
      try {
        next = typeof entry === 'function' ? entry(mod.state) : entry
        if (next !== undefined) checked(next)
      } catch (error) {
        report('kept its last cron', error)
        return
      }
      const wanted = next === undefined ? undefined : JSON.stringify([next.cron, next.prompt])
      if (wanted === current?.wanted) return
      if (current !== undefined) await remove(current.id)
      current = undefined
      if (next === undefined) return
      const answer = await claude.tool.call({ tool: 'CronCreate', cron: next.cron, prompt: next.prompt, recurring: true })
      if (answer.deny !== undefined) return report('was refused', answer.deny)
      if (answer.isError === true) return report('failed', answer.text ?? 'CronCreate answered an error')
      current = { id: (answer.result as { readonly id: string }).id, wanted: wanted as string }
      await claude.store.set(storeKey, current.id)
    }

    let updates = claude.store
      .get(storeKey)
      .then((left) => (typeof left === 'string' ? remove(left) : undefined))
      .then(update)
      .catch((error: unknown) => report('failed', error))
    const following = onStateChange(mod.state, () => {
      if (isQueued) return
      isQueued = true
      updates = updates.then(update).catch((error: unknown) => report('failed', error))
    })
    job.announce(typeof entry === 'function' ? 'a schedule from its state' : `a schedule at ${entry.cron}`)
    return {
      remove() {
        following.remove()
        updates = updates
          .then(async () => {
            if (current === undefined) return
            const { id } = current
            current = undefined
            await remove(id)
          })
          .catch((error: unknown) => report('failed', error))
      },
    }
  }
}

function checked(entry: ScheduledPrompt): void {
  if (entry.cron.trim() === '') throw new Error('schedule: give it a cron, such as "*/10 * * * *" for every 10 minutes.')
  if (entry.prompt.trim() === '') throw new Error('schedule: give it the prompt Claude gets at each fire.')
}
