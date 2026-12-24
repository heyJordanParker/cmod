export function manualClock() {
  let at = 0
  const due: { readonly at: number; readonly run: () => void }[] = []
  return {
    now: () => at,
    after: (ms: number, run: () => void) => {
      const timer = { at: at + ms, run }
      due.push(timer)
      if (ms === 0) void Promise.resolve().then(() => due.includes(timer) && (due.splice(due.indexOf(timer), 1), run()))
      return {
        cancel() {
          if (due.includes(timer)) due.splice(due.indexOf(timer), 1)
        },
      }
    },
    pass(ms: number) {
      at += ms
      for (const timer of due.filter((each) => each.at <= at)) {
        due.splice(due.indexOf(timer), 1)
        timer.run()
      }
    },
  }
}
