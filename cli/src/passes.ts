export function sharedPass(run: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | undefined
  let next: Promise<void> | undefined
  const start = () => {
    next = undefined
    const pass = run().finally(() => {
      if (running === pass) running = undefined
    })
    running = pass
    return pass
  }
  return () => {
    if (running === undefined) return start()
    next ??= running.then(start, start)
    return next
  }
}

export function waitAtMost(limitMs: number, pass: () => Promise<void>): () => Promise<void> {
  let late: Promise<void> | undefined
  return async () => {
    if (late !== undefined) return
    const asked = pass()
    let timer: Timer | undefined
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        const slow = Promise.allSettled([asked]).then(() => {
          if (late === slow) late = undefined
        })
        late = slow
        resolve()
      }, limitMs)
    })
    await Promise.race([asked, limit]).finally(() => clearTimeout(timer))
  }
}
