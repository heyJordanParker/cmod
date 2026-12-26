import { AsyncLocalStorage } from 'node:async_hooks'

export const workLine = (at: Date, text: string): string => `cmod serve: ${at.toISOString()} ${text}\n`

export type StepNote = (step: string, ms: number, detail?: string) => void

export const stepNotes = new AsyncLocalStorage<StepNote>()

export async function timedStep<Result>(step: string, run: () => Promise<Result>): Promise<Result> {
  const note = stepNotes.getStore()
  const startedAt = performance.now()
  try {
    return await run()
  } finally {
    note?.(step, performance.now() - startedAt)
  }
}

const slowCallMs = Number(process.env['CMOD_SLOW_CALL_MS'] ?? 5000)

// Steps run beside each other, so their times can add up to more than the call took.
export async function slowCall<Result>(call: string, run: () => Promise<Result>): Promise<Result> {
  const steps = new Map<string, { ms: number; times: number }>()
  const startedAt = performance.now()
  try {
    return await stepNotes.run((step, ms) => {
      const noted = steps.get(step) ?? { ms: 0, times: 0 }
      steps.set(step, { ms: noted.ms + ms, times: noted.times + 1 })
    }, run)
  } finally {
    const took = performance.now() - startedAt
    if (took > slowCallMs) process.stderr.write(workLine(new Date(), `${call} took ${Math.round(took)} ms: ${[...steps].map(([step, { ms, times }]) => `${step} ${Math.round(ms)} ms${times > 1 ? ` in ${times}` : ''}`).join(', ')}`))
  }
}
