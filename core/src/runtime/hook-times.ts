export type HookTime = { calls: number; ownMs: number; chainMs: number }

export type TimedChain = <Chain extends (...args: never[]) => Promise<unknown>>(chain: Chain) => Chain

export function hookTimes(): Readonly<Record<string, HookTime>> {
  return {}
}

export async function recordHook<Result>(_event: string, _now: () => number, run: (timedChain: TimedChain) => Promise<Result>): Promise<Result> {
  return run((chain) => chain)
}
