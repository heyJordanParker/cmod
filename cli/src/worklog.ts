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
