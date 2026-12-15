type DispatchStorage = { getStore(): Dispatch | undefined; run<Result>(store: Dispatch, run: () => Result): Result; exit<Result>(run: () => Result): Result }

declare const process: { getBuiltinModule(name: 'node:async_hooks'): { readonly AsyncLocalStorage: new () => DispatchStorage } }

export type Dispatch = { readonly event: string; readonly signal: AbortSignal }

const { AsyncLocalStorage } = process.getBuiltinModule('node:async_hooks')

const running = new AsyncLocalStorage()

export function inDispatch<Result>(dispatch: Dispatch, run: () => Result): Result {
  return running.run(dispatch, run)
}

export function ownDispatch<Result>(run: () => Result): Result {
  return running.exit(run)
}

export function abortedWith<Answer>(answer: () => Promise<Answer>, aborted: (event: string) => Answer): Promise<Answer> {
  const dispatch = running.getStore()
  if (dispatch === undefined) return answer()
  if (dispatch.signal.aborted) return Promise.resolve(aborted(dispatch.event))
  return new Promise<Answer>((resolve, reject) => {
    const abort = () => resolve(aborted(dispatch.event))
    dispatch.signal.addEventListener('abort', abort, { once: true })
    answer().then(resolve, reject).finally(() => dispatch.signal.removeEventListener('abort', abort))
  })
}
