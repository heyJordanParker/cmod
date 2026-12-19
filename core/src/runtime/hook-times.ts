export type HookTime = { calls: number; ownMs: number; chainMs: number }

export type TimedChain = <Chain extends (...args: never[]) => Promise<unknown>>(chain: Chain) => Chain

const times = new Map<string, HookTime>()

export function hookTimes(): Readonly<Record<string, HookTime>> {
  return Object.fromEntries([...times].map(([event, time]) => [event, { ...time }]))
}

export async function recordHook<Result>(event: string, now: () => number, run: (timedChain: TimedChain) => Promise<Result>): Promise<Result> {
  const time = times.get(event) ?? { calls: 0, ownMs: 0, chainMs: 0 }
  times.set(event, time)
  const started = now()
  let chained = 0
  try {
    return await run(
      <Chain extends (...args: never[]) => Promise<unknown>>(chain: Chain) =>
        Object.assign(async (...args: never[]) => {
          const begun = now()
          try {
            return await chain(...args)
          } finally {
            chained += now() - begun
          }
        }, chain),
    )
  } finally {
    time.calls += 1
    time.chainMs += chained
    time.ownMs += now() - started - chained
  }
}
